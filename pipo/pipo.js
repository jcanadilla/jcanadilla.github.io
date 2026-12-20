import * as THREE from 'three';

// Pipo, el osito de los cuentos: mascota en realidad aumentada (WebXR) que reconoce
// el suelo, los muebles y las paredes y se mueve por ellos.

const $ = (id) => document.getElementById(id);
const SIZE = 0.2;            // escala del modelo: Pipo mide unos 25 cm
const SLEEP_AFTER = 45;      // segundos sin atención antes de dormirse
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const distXZ = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const sameLevel = (a, b) => Math.abs(a - b) < 0.09;

// ---------------------------------------------------------------- render ---
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.01, 50);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8888aa, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(1, 3, 2);
scene.add(sun);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ----------------------------------------------------------------- audio ---
let actx = null;
function ensureAudio() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
}
function chirp(f0, f1, dur, type = 'sine', vol = 0.15, delay = 0) {
  if (!actx) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}
const sfx = {
  hum() { chirp(330, 440, 0.15, 'sine', 0.14); chirp(440, 330, 0.2, 'sine', 0.12, 0.17); },
  happy() { chirp(600, 1200, 0.15, 'sine', 0.15); chirp(800, 1500, 0.15, 'sine', 0.12, 0.12); },
  eat() { for (let i = 0; i < 4; i++) chirp(220, 150, 0.06, 'triangle', 0.12, i * 0.16); },
  pop() { chirp(300, 900, 0.1, 'sine', 0.15); },
  jump() { chirp(300, 700, 0.2, 'sine', 0.1); },
  kick() { chirp(160, 80, 0.08, 'triangle', 0.2); },
  sniff() { chirp(1800, 1200, 0.04, 'sawtooth', 0.02); chirp(1800, 1200, 0.04, 'sawtooth', 0.02, 0.12); },
};

// ------------------------------------------------------ sprites de texto ---
const emojiCache = new Map();
function emojiTexture(emoji) {
  if (emojiCache.has(emoji)) return emojiCache.get(emoji);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.font = '96px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  emojiCache.set(emoji, tex);
  return tex;
}

const particles = [];
function burst(emoji, pos, n = 3) {
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTexture(emoji), transparent: true, depthWrite: false }));
    s.scale.setScalar(0.06);
    s.position.copy(pos).add(new THREE.Vector3(rand(-0.06, 0.06), rand(0, 0.04), rand(-0.06, 0.06)));
    scene.add(s);
    particles.push({ s, life: 0, max: rand(1.2, 1.8), vy: rand(0.08, 0.14), delay: i * 0.18 });
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (p.delay > 0) { p.delay -= dt; p.s.visible = false; continue; }
    p.s.visible = true;
    p.life += dt;
    p.s.position.y += p.vy * dt;
    p.s.position.x += Math.sin(p.life * 6) * 0.02 * dt;
    p.s.material.opacity = 1 - p.life / p.max;
    if (p.life >= p.max) {
      scene.remove(p.s);
      p.s.material.dispose();
      particles.splice(i, 1);
    }
  }
}

class Bubble {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 160;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: false }));
    this.sprite.scale.set(0.3, 0.094, 1);
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
    this.time = 0;
    scene.add(this.sprite);
  }
  say(text, dur = 2.2) {
    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, 512, 160);
    ctx.font = 'bold 52px system-ui, sans-serif';
    const w = Math.min(500, ctx.measureText(text).width + 60);
    const x = (512 - w) / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.roundRect(x, 10, w, 110, 40);
    ctx.moveTo(240, 118); ctx.lineTo(256, 150); ctx.lineTo(272, 118);
    ctx.fill();
    ctx.fillStyle = '#2a2a3a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 67, 470);
    this.tex.needsUpdate = true;
    this.time = dur;
    this.sprite.visible = true;
  }
  update(dt, anchor) {
    if (this.time <= 0) { this.sprite.visible = false; return; }
    this.time -= dt;
    this.sprite.position.copy(anchor);
    this.sprite.material.opacity = Math.min(1, this.time * 3);
  }
}

// ------------------------------------------------------ mapa del entorno ---
// Guarda los puntos de superficie que va descubriendo la cámara, en celdas
// de 12 cm, y los clasifica en suelo, muebles (superficies horizontales más
// altas que el suelo) y paredes (superficies verticales).
class SurfaceMap {
  constructor() {
    this.cell = 0.12;
    this.cells = new Map();
    this.h = [];
    this.v = [];
    this.floorY = null;
    this.max = 4000;
    const dotGeo = new THREE.SphereGeometry(0.01, 6, 4);
    const dotMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false });
    this.dots = new THREE.InstancedMesh(dotGeo, dotMat, this.max);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    scene.add(this.dots);
  }
  add(p, n) {
    let kind;
    if (n.y > 0.8) kind = 'h';
    else if (Math.abs(n.y) < 0.35) kind = 'v';
    else return;
    const c = this.cell;
    const key = `${kind}${Math.round(p.x / c)},${Math.round(p.y / (kind === 'h' ? 0.06 : c))},${Math.round(p.z / c)}`;
    let e = this.cells.get(key);
    if (!e) {
      if (this.cells.size >= this.max) return;
      e = { pos: p.clone(), n: n.clone().normalize(), kind, hits: 0, i: this.dots.count };
      this.cells.set(key, e);
      (kind === 'h' ? this.h : this.v).push(e);
      this.dots.count++;
    } else {
      e.pos.lerp(p, 0.15);
    }
    e.hits++;
    this.placeDot(e);
  }
  placeDot(e) {
    const m = new THREE.Matrix4().makeTranslation(e.pos.x + e.n.x * 0.004, e.pos.y + e.n.y * 0.004, e.pos.z + e.n.z * 0.004);
    this.dots.setMatrixAt(e.i, m);
    this.dots.instanceMatrix.needsUpdate = true;
  }
  recompute() {
    const ys = this.h.map((e) => e.pos.y).sort((a, b) => a - b);
    this.floorY = null;
    for (let i = 0; i < ys.length; i++) {
      let n = 0, sum = 0;
      for (let j = i; j < ys.length && ys[j] - ys[i] < 0.08; j++) { n++; sum += ys[j]; }
      if (n >= 4) { this.floorY = sum / n; break; }
    }
    if (this.floorY === null && ys.length) this.floorY = ys[0];
    const col = new THREE.Color();
    for (const e of this.cells.values()) {
      if (e.kind === 'v') col.set(0xb06cff);
      else if (this.isFloor(e.pos.y)) col.set(0x4fc3ff);
      else col.set(0xffa040);
      this.dots.setColorAt(e.i, col);
    }
    if (this.dots.instanceColor) this.dots.instanceColor.needsUpdate = true;
  }
  isFloor(y) { return this.floorY === null || y < this.floorY + 0.1; }
  stats() {
    let floor = 0, furniture = 0;
    for (const e of this.h) this.isFloor(e.pos.y) ? floor++ : furniture++;
    return { floor, furniture, walls: this.v.length };
  }
  // Celda horizontal más cercana (en planta) a p y a la misma altura que y.
  nearestH(p, y, maxD = Infinity) {
    let best = null, bd = maxD;
    for (const e of this.h) {
      if (!sameLevel(e.pos.y, y)) continue;
      const d = distXZ(e.pos, p);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  // ¿Se puede ir andando en línea recta de a a b por superficie conocida?
  walkable(a, b) {
    const d = distXZ(a, b);
    const steps = Math.max(1, Math.ceil(d / 0.12));
    const q = new THREE.Vector3();
    for (let i = 1; i <= steps; i++) {
      q.lerpVectors(a, b, i / steps);
      if (!this.nearestH(q, a.y, 0.13)) return false;
      for (const w of this.v) {
        if (w.pos.y > a.y + 0.02 && w.pos.y < a.y + 0.5 && distXZ(w.pos, q) < 0.12) return false;
      }
    }
    return true;
  }
}

// --------------------------------------------------------------- modelo ---
function buildPipoModel() {
  // Pipo, el osito de peluche: de pie sobre dos patas, con bufanda roja.
  const mat = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const fur = mat(0xb5793f), light = mat(0xf1d9b0), black = mat(0x1b1b1b, 0.4), pink = mat(0xff9aa8), scarf = mat(0xd83a3a, 0.7);
  const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sphere = (r, m, s = [1, 1, 1], p = [0, 0, 0]) => {
    const me = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), m);
    me.scale.set(...s);
    me.position.set(...p);
    return me;
  };
  const capsule = (r, l, m, y) => {
    const me = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 14), m);
    me.position.y = y;
    return me;
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.add(sphere(0.34, fur, [1, 1.1, 0.9], [0, 0.55, 0]));
  body.add(sphere(0.24, light, [0.9, 1, 0.5], [0, 0.52, 0.16]));
  const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.065, 12, 32).rotateX(Math.PI / 2), scarf);
  scarfRing.position.y = 0.78;
  body.add(scarfRing);
  const scarfEnd = capsule(0.045, 0.14, scarf, 0);
  scarfEnd.position.set(0.12, 0.64, 0.25);
  scarfEnd.rotation.z = 0.25;
  body.add(scarfEnd);

  const head = new THREE.Group();
  head.position.set(0, 1.07, 0.04);
  body.add(head);
  head.add(sphere(0.34, fur));
  head.add(sphere(0.15, light, [1.15, 0.85, 0.8], [0, -0.09, 0.28]));
  head.add(sphere(0.055, black, [1.4, 1, 1], [0, -0.04, 0.4]));
  const eyes = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(0.13 * sx, 0.05, 0.29);
    eye.add(sphere(0.055, black));
    eye.add(sphere(0.018, shine, [1, 1, 1], [0.017, 0.02, 0.047]));
    head.add(eye);
    eyes.push(eye);
    head.add(sphere(0.055, pink, [1, 0.6, 0.4], [0.22 * sx, -0.08, 0.23]));
  }
  const ears = [];
  for (const sx of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(0.24 * sx, 0.24, -0.02);
    ear.rotation.z = 0.3 * sx;
    ear.add(sphere(0.12, fur, [1, 1, 0.5]));
    ear.add(sphere(0.075, light, [1, 1, 0.4], [0, 0, 0.035]));
    head.add(ear);
    ears.push(ear);
  }
  // legs[0..1] = piernas, legs[2..3] = brazos
  const legs = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0.17 * sx, 0.26, 0);
    leg.add(capsule(0.11, 0.1, fur, -0.12));
    leg.add(sphere(0.075, light, [1, 1, 0.4], [0, -0.17, 0.1]));
    root.add(leg);
    legs.push(leg);
  }
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0.3 * sx, 0.76, 0.02);
    arm.rotation.z = 0.35 * sx;
    arm.add(capsule(0.085, 0.18, fur, -0.15));
    body.add(arm);
    legs.push(arm);
  }
  const tail = new THREE.Group();
  tail.position.set(0, 0.36, -0.28);
  tail.add(sphere(0.08, fur, [1, 1, 1], [0, 0, -0.03]));
  body.add(tail);
  return { root, body, head, eyes, ears, legs, tail };
}

function makeShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.3).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  m.renderOrder = 1;
  return m;
}

// --------------------------------------------------------------- objetos ---
function makeItem(type) {
  const g = new THREE.Group();
  if (type === 'ball') {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 24, 16), new THREE.MeshStandardMaterial({ color: 0xe8413c, roughness: 0.5 }));
    m.position.y = 0.035;
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 8, 24), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    m.add(stripe);
    g.add(m);
    g.userData.spin = m;
  } else {
    // Tarro de miel
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.05, 24), new THREE.MeshStandardMaterial({ color: 0xe6a325, roughness: 0.25 }));
    jar.position.y = 0.025;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 24).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc98a1a, roughness: 0.4 }));
    rim.position.y = 0.05;
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 24), new THREE.MeshStandardMaterial({ color: 0xd94b3d, roughness: 0.8 }));
    lid.position.y = 0.058;
    const drip = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.015, 4, 8), new THREE.MeshStandardMaterial({ color: 0xf0b030, roughness: 0.2 }));
    drip.position.set(0.03, 0.04, 0.01);
    g.add(jar, rim, lid, drip);
    g.rotation.y = rand(0, Math.PI);
  }
  return g;
}

// ----------------------------------------------------------------- Pipo ---
class Pipo {
  constructor(map) {
    this.map = map;
    this.m = buildPipoModel();
    this.root = this.m.root;
    this.root.scale.setScalar(SIZE);
    this.root.visible = false;
    scene.add(this.root);
    this.shadow = makeShadow();
    this.shadow.visible = false;
    scene.add(this.shadow);
    this.bubble = new Bubble();
    this.state = 'hidden';
    this.t = 0;
    this.timer = 0;
    this.plan = [];
    this.onPlanDone = null;
    this.speed = 0.22;
    this.walkPhase = 0;
    this.blink = rand(2, 5);
    this.lastAttention = performance.now() / 1000;
    this.happiness = 0.6;
    this.lookTarget = null;
    this.headYaw = 0;
    this.headPitch = 0;
    this.wag = 1;
    this.shadowY = 0;
  }
  get placed() { return this.state !== 'hidden'; }
  get pos() { return this.root.position; }
  get busyWithItem() { return !!this.itemTask; }
  say(t, d) { this.bubble.say(t, d); }
  attention() { this.lastAttention = performance.now() / 1000; }

  placeAt(p) {
    this.root.position.copy(p);
    this.root.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    this.root.visible = this.shadow.visible = true;
    this.setState('appear', 0.7);
    this.shadowY = p.y;
    this.say('¡Hola! 👋');
    sfx.pop();
    burst('✨', p.clone().add(new THREE.Vector3(0, 0.15, 0)), 4);
    this.attention();
  }

  setState(s, timer = 0) { this.state = s; this.t = 0; this.timer = timer; }

  // Ejecuta una lista de pasos {type: 'walk'|'jump', to, speed}.
  runPlan(steps, done) {
    this.plan = steps.slice();
    this.onPlanDone = done || null;
    this.nextStep();
  }
  nextStep() {
    const step = this.plan.shift();
    if (!step) {
      const done = this.onPlanDone;
      this.onPlanDone = null;
      this.setState('idle', rand(1.5, 3.5));
      if (done) done();
      return;
    }
    if (step.type === 'walk') {
      this.target = step.to.clone();
      this.speed = step.speed || 0.22;
      this.setState('walk');
    } else {
      this.jumpFrom = this.pos.clone();
      this.jumpTo = step.to.clone();
      this.setState('jump', 0.65);
      sfx.jump();
    }
  }
  cancelPlan() { this.plan = []; this.onPlanDone = null; }

  // Busca cómo llegar a un punto: andando, o saltando a otra altura.
  route(target, speed) {
    const map = this.map;
    if (sameLevel(target.y, this.pos.y)) return [{ type: 'walk', to: target, speed }];
    const dy = target.y - this.pos.y;
    if (dy > 0.7 || dy < -1.0) return null;
    let edge = null, ed = Infinity;
    for (const e of map.h) {
      if (!sameLevel(e.pos.y, this.pos.y)) continue;
      const d = distXZ(e.pos, target);
      if (d < ed) { ed = d; edge = e; }
    }
    if (!edge) return null;
    let land = null, ld = 0.7;
    for (const e of map.h) {
      if (!sameLevel(e.pos.y, target.y)) continue;
      const d = distXZ(e.pos, edge.pos);
      if (d < ld && d > 0.1) { ld = d; land = e; }
    }
    if (!land) return null;
    const steps = [];
    if (distXZ(edge.pos, this.pos) > 0.05) steps.push({ type: 'walk', to: edge.pos, speed });
    steps.push({ type: 'jump', to: land.pos });
    if (distXZ(land.pos, target) > 0.05) steps.push({ type: 'walk', to: target, speed });
    return steps;
  }

  // --- decisiones cuando está tranquilo ---
  decide(userPos) {
    const now = performance.now() / 1000;
    if (now - this.lastAttention > SLEEP_AFTER) {
      this.setState('sleep');
      this.say('Zzz… 😴', 2);
      return;
    }
    if (userPos && distXZ(userPos, this.pos) < 1.0 && Math.random() < 0.35) {
      this.lookTarget = userPos.clone();
      this.wag = 3;
      this.setState('look', rand(2, 3.5));
      if (Math.random() < 0.5) { this.say(pick(['¿Jugamos? 🎾', '¡Hola! 💛', '¿Tienes miel? 🍯'])); sfx.hum(); }
      return;
    }
    const onFurniture = !this.map.isFloor(this.pos.y);
    const r = Math.random();
    if (onFurniture && r < 0.35 && this.tryJump(-1)) return;
    if (!onFurniture && r < 0.2 && this.tryJump(1)) return;
    if (r < 0.45 && this.tryWall()) return;
    if (r < 0.85 && this.tryWander()) return;
    // Se queda mirando alrededor
    this.lookTarget = this.pos.clone().add(new THREE.Vector3(rand(-1, 1), rand(0, 0.5), rand(-1, 1)));
    this.setState('look', rand(1.5, 3));
  }
  tryWander() {
    const cands = this.map.h.filter((e) => sameLevel(e.pos.y, this.pos.y) && distXZ(e.pos, this.pos) > 0.3 && distXZ(e.pos, this.pos) < 2.0);
    for (let i = 0; i < 12 && cands.length; i++) {
      const c = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
      if (this.map.walkable(this.pos, c.pos)) {
        this.runPlan([{ type: 'walk', to: c.pos, speed: 0.2 }]);
        return true;
      }
    }
    return false;
  }
  tryWall() {
    const walls = this.map.v.filter((w) => w.pos.y > this.pos.y && w.pos.y < this.pos.y + 0.6 && distXZ(w.pos, this.pos) < 2.0);
    for (let i = 0; i < 8 && walls.length; i++) {
      const w = walls.splice(Math.floor(Math.random() * walls.length), 1)[0];
      const n = new THREE.Vector3(w.n.x, 0, w.n.z).normalize();
      const spot = w.pos.clone().addScaledVector(n, 0.2);
      spot.y = this.pos.y;
      if (distXZ(spot, this.pos) < 0.15) continue;
      if (!this.map.nearestH(spot, this.pos.y, 0.15) || !this.map.walkable(this.pos, spot)) continue;
      this.runPlan([{ type: 'walk', to: spot, speed: 0.2 }], () => {
        this.lookTarget = w.pos.clone();
        this.setState('sniff', 2);
        this.say(pick(['Snif, snif 👃', '¿Qué hay aquí? 🧐', 'Una pared 🧱']));
        sfx.sniff();
      });
      return true;
    }
    return false;
  }
  tryJump(dir) {
    const y = this.pos.y;
    const cands = this.map.h.filter((e) => {
      const dy = e.pos.y - y;
      const ok = dir > 0 ? dy > 0.12 && dy < 0.65 : dy < -0.12 && dy > -1.0;
      return ok && distXZ(e.pos, this.pos) < 1.6;
    });
    for (let i = 0; i < 6 && cands.length; i++) {
      const c = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
      const steps = this.route(c.pos, 0.25);
      if (!steps) continue;
      const walk = steps.find((s) => s.type === 'walk');
      if (walk && steps[0] === walk && !this.map.walkable(this.pos, walk.to)) continue;
      this.runPlan(steps, () => {
        this.say(dir > 0 ? pick(['¡Hop! 🛋️', '¡Qué alto! 😎', '¡Arriba!']) : '¡Al suelo! 🐾');
      });
      return true;
    }
    return false;
  }

  // --- interacciones ---
  pet() {
    this.attention();
    if (this.state === 'sleep') {
      this.say('¡Ya estoy despierto! 😊');
    } else {
      this.say(pick(['¡Me encanta! 💛', '¡Qué gustito! 🥰', '¡Más, más!']));
    }
    this.cancelPlan();
    this.itemTask = null;
    this.happiness = Math.min(1, this.happiness + 0.08);
    this.lookTarget = camera.position.clone();
    this.setState('happy', 1.3);
    sfx.happy();
    burst('💛', this.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), 4);
  }
  call(userPos) {
    this.attention();
    if (this.state === 'sleep') this.say('¿Eh? 🥱');
    this.cancelPlan();
    this.itemTask = null;
    const dir = new THREE.Vector3(userPos.x - this.pos.x, 0, userPos.z - this.pos.z);
    const d = dir.length();
    if (d < 0.6) { this.pet(); return; }
    dir.normalize();
    const spot = new THREE.Vector3(userPos.x, this.pos.y, userPos.z).addScaledVector(dir, -0.45);
    const near = this.map.nearestH(spot, this.pos.y, 0.6);
    const goal = near ? near.pos.clone() : spot;
    sfx.hum();
    this.say('¡Voy! 🧸');
    this.runPlan([{ type: 'walk', to: goal, speed: 0.45 }], () => {
      this.lookTarget = camera.position.clone();
      this.wag = 4;
      this.setState('look', 3);
      this.say('¡Aquí estoy! 🧸');
      sfx.hum();
    });
  }
  goForItem(item) {
    this.attention();
    this.cancelPlan();
    const steps = this.route(item.pos, 0.45);
    if (!steps) {
      this.lookTarget = item.pos.clone();
      this.setState('look', 2.5);
      this.say('¡No llego! 🥺');
      this.itemTask = null;
      return;
    }
    // se para justo antes del objeto
    const last = steps[steps.length - 1];
    if (last.type === 'walk') {
      const back = new THREE.Vector3().subVectors(steps.length > 1 ? steps[steps.length - 2].to : this.pos, last.to).setY(0);
      if (back.lengthSq() > 1e-6) last.to = last.to.clone().addScaledVector(back.normalize(), 0.09);
    }
    this.itemTask = item;
    if (this.state === 'sleep') this.say('¿Eh? 👀');
    else this.say(item.type === 'ball' ? '¡Pelota! 🎾' : '¡Miel! 🍯');
    this.runPlan(steps, () => this.reachItem(item));
  }
  reachItem(item) {
    if (this.itemTask !== item || !item.alive) return;
    this.lookTarget = item.pos.clone();
    if (item.type === 'treat') {
      this.setState('eat', 1.6);
      sfx.eat();
    } else {
      const dir = new THREE.Vector3().subVectors(item.pos, this.pos).setY(0);
      if (dir.lengthSq() < 1e-6) dir.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y));
      item.vel.copy(dir.normalize().multiplyScalar(rand(0.8, 1.3)));
      item.kicks++;
      sfx.kick();
      this.setState('happy', 0.8);
      this.happiness = Math.min(1, this.happiness + 0.04);
    }
  }

  // --- animación y movimiento por fotograma ---
  update(dt, userPos) {
    if (!this.placed) return;
    const m = this.m;
    this.t += dt;
    let legSwing = 0, bob = 0, squash = 1, bodyLow = 0;

    switch (this.state) {
      case 'appear': {
        const u = Math.min(1, this.t / this.timer);
        const s = u < 0.7 ? (u / 0.7) * 1.15 : 1.15 - 0.15 * ((u - 0.7) / 0.3);
        this.root.scale.setScalar(SIZE * Math.max(0.01, s));
        if (u >= 1) { this.root.scale.setScalar(SIZE); this.setState('idle', 1.5); }
        break;
      }
      case 'idle':
        bob = Math.sin(this.t * 2.5) * 0.01;
        this.timer -= dt;
        if (this.timer <= 0) this.decide(userPos);
        break;
      case 'look':
        bob = Math.sin(this.t * 2.5) * 0.01;
        this.timer -= dt;
        if (this.timer <= 0) { this.lookTarget = null; this.wag = 1; this.setState('idle', rand(1, 3)); }
        break;
      case 'walk': {
        const to = this.target;
        const d = distXZ(to, this.pos);
        const want = Math.atan2(to.x - this.pos.x, to.z - this.pos.z);
        this.turnTo(want, dt * 6);
        const facing = Math.abs(angleDiff(want, this.root.rotation.y)) < 0.6;
        if (facing) {
          const step = Math.min(d, this.speed * dt);
          if (d > 1e-4) {
            this.pos.x += ((to.x - this.pos.x) / d) * step;
            this.pos.z += ((to.z - this.pos.z) / d) * step;
          }
          this.pos.y += (to.y - this.pos.y) * Math.min(1, dt * 8);
          this.walkPhase += dt * this.speed * 55;
          legSwing = Math.sin(this.walkPhase) * 0.6;
          bob = Math.abs(Math.sin(this.walkPhase)) * 0.025;
        }
        if (d < 0.02) this.nextStep();
        break;
      }
      case 'jump': {
        const u = Math.min(1, this.t / this.timer);
        const a = this.jumpFrom, b = this.jumpTo;
        this.turnTo(Math.atan2(b.x - a.x, b.z - a.z), dt * 10);
        this.pos.lerpVectors(a, b, u);
        this.pos.y += Math.sin(Math.PI * u) * (0.1 + Math.abs(b.y - a.y) * 0.5) + (b.y > a.y ? (b.y - a.y) * (Math.sin(Math.PI * u * 0.5) - u) : 0);
        this.shadowY = u < 0.5 ? a.y : b.y;
        legSwing = -0.7;
        squash = 1 + Math.sin(Math.PI * u) * 0.1;
        if (u >= 1) { this.pos.copy(b); this.shadowY = b.y; this.nextStep(); }
        break;
      }
      case 'sniff':
        bodyLow = 0.01;
        this.headPitch += (0.45 + Math.sin(this.t * 20) * 0.08 - this.headPitch) * Math.min(1, dt * 10);
        this.timer -= dt;
        if (this.timer <= 0) { this.lookTarget = null; this.setState('idle', rand(1, 2)); }
        break;
      case 'eat':
        bodyLow = 0.01;
        this.timer -= dt;
        if (this.itemTask && this.timer < 0.8 && this.itemTask.alive) {
          this.itemTask.remove();
          burst('💛', this.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), 3);
          this.say('¡Qué rica la miel! 😋');
          this.happiness = Math.min(1, this.happiness + 0.1);
        }
        if (this.timer <= 0) { this.itemTask = null; this.lookTarget = null; this.setState('idle', 1.5); sfx.happy(); }
        break;
      case 'happy':
        bob = Math.abs(Math.sin(this.t * 9)) * 0.05;
        this.wag = 4;
        this.timer -= dt;
        if (this.timer <= 0) { this.wag = 1; this.lookTarget = null; this.setState('idle', rand(1, 2)); }
        break;
      case 'sleep':
        bodyLow = 0.025;
        this.wag = 0.1;
        this.timer -= dt;
        if (this.timer <= 0) { this.timer = 2.2; burst('💤', this.pos.clone().add(new THREE.Vector3(0.05, 0.22, 0)), 1); }
        break;
    }

    // Pelota: Pipo la persigue mientras rueda, hasta 3 patadas.
    const item = this.itemTask;
    if (item && item.type === 'ball' && item.alive && ['idle', 'look'].includes(this.state) && item.vel.lengthSq() < 0.0004) {
      if (item.kicks < 3) this.goForItem(item);
      else { this.itemTask = null; this.say('¡Qué divertido! 😄'); }
    }

    // Cabeza: mira al objetivo (o al usuario si está cerca).
    let look = this.lookTarget;
    if (!look && userPos && this.state === 'idle' && distXZ(userPos, this.pos) < 1.5) look = userPos;
    let yawT = 0, pitchT = this.state === 'sleep' ? 0.5 : 0;
    if (look && this.state !== 'sleep') {
      const local = this.root.worldToLocal(look.clone());
      local.sub(m.head.position);
      yawT = THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -0.9, 0.9);
      pitchT = THREE.MathUtils.clamp(-Math.atan2(local.y, Math.hypot(local.x, local.z)), -0.6, 0.5);
      if (Math.abs(Math.atan2(local.x, local.z)) > 1.4 && this.state === 'look') {
        this.turnTo(Math.atan2(look.x - this.pos.x, look.z - this.pos.z), dt * 3);
      }
    }
    if (this.state !== 'sniff') this.headPitch += (pitchT - this.headPitch) * Math.min(1, dt * 6);
    this.headYaw += (yawT - this.headYaw) * Math.min(1, dt * 6);
    m.head.rotation.set(this.headPitch, this.headYaw, this.state === 'look' ? Math.sin(this.t * 1.5) * 0.15 : 0);

    // Patas, cuerpo, cola, orejas y ojos
    m.legs.forEach((leg, i) => {
      const arm = i >= 2;
      let rx;
      if (this.state === 'sleep') rx = arm ? -0.3 : -1.4;
      else if (this.state === 'jump') rx = arm ? -2.6 : 0.3;
      else if (this.state === 'happy') rx = arm ? -2.3 + Math.sin(this.t * 12 + i) * 0.3 : 0;
      else if (this.state === 'eat' && arm) rx = -1.2 + Math.sin(this.t * 10) * 0.2;
      else rx = legSwing * ((i === 0 || i === 3) ? 1 : -1) * (arm ? 0.8 : 1);
      leg.rotation.x = rx;
      if (!arm) leg.position.y = (this.state === 'sleep' ? 0.14 : 0.26) + bob / SIZE;
    });
    m.body.rotation.z = this.state === 'walk' ? Math.sin(this.walkPhase) * 0.06 : 0;
    m.body.position.y = bob / SIZE - bodyLow / SIZE;
    m.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    this.wag += (1 - this.wag) * dt * 0.5;
    m.tail.rotation.y = Math.sin(this.t * (6 + this.wag * 4)) * 0.4 * this.wag;
    m.ears.forEach((e, i) => {
      const sx = i === 0 ? -1 : 1;
      e.rotation.z = (0.3 + (this.state === 'walk' ? Math.sin(this.walkPhase) * 0.08 : 0) + (this.state === 'happy' ? Math.sin(this.t * 14) * 0.15 : 0)) * sx;
    });
    this.blink -= dt;
    let eyeY = 1;
    if (this.state === 'sleep') eyeY = 0.12;
    else if (this.state === 'happy' || this.state === 'eat') eyeY = 0.35;
    else if (this.blink < 0.12) eyeY = 0.15;
    if (this.blink < 0) this.blink = rand(2, 5);
    m.eyes.forEach((e) => { e.scale.y += (eyeY - e.scale.y) * Math.min(1, dt * 20); e.children[1].visible = e.scale.y > 0.5; });

    if (this.state !== 'jump') this.shadowY = this.pos.y;
    const h = Math.max(0, this.pos.y - this.shadowY);
    this.shadow.position.set(this.pos.x, this.shadowY + 0.003, this.pos.z);
    this.shadow.rotation.y = this.root.rotation.y;
    this.shadow.scale.setScalar(Math.max(0.4, 1 - h * 2));

    this.happiness = Math.max(0, this.happiness - dt * 0.002);
    this.bubble.update(dt, this.pos.clone().add(new THREE.Vector3(0, SIZE * 1.85, 0)));
  }
  turnTo(yaw, k) {
    this.root.rotation.y += angleDiff(yaw, this.root.rotation.y) * Math.min(1, k);
  }
}
function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------- miel / pelota ---
class Item {
  constructor(type, pos, map) {
    this.type = type;
    this.map = map;
    this.mesh = makeItem(type);
    this.pos = this.mesh.position;
    this.pos.copy(pos);
    this.vel = new THREE.Vector3();
    this.kicks = 0;
    this.alive = true;
    scene.add(this.mesh);
  }
  update(dt) {
    if (this.type !== 'ball' || this.vel.lengthSq() < 1e-6) return;
    const next = this.pos.clone().addScaledVector(this.vel, dt);
    const ground = this.map.nearestH(next, this.pos.y, 0.15);
    const wall = this.map.v.some((w) => w.pos.y > this.pos.y && w.pos.y < this.pos.y + 0.3 && distXZ(w.pos, next) < 0.08);
    if (!ground || wall) {
      this.vel.multiplyScalar(-0.5);
    } else {
      this.pos.x = next.x;
      this.pos.z = next.z;
      this.pos.y += (ground.pos.y - this.pos.y) * Math.min(1, dt * 10);
      const spin = this.mesh.userData.spin;
      spin.rotation.x += (this.vel.z / 0.035) * dt;
      spin.rotation.z -= (this.vel.x / 0.035) * dt;
    }
    this.vel.multiplyScalar(Math.pow(0.25, dt));
    if (this.vel.lengthSq() < 0.0004) this.vel.set(0, 0, 0);
  }
  remove() {
    this.alive = false;
    scene.remove(this.mesh);
  }
}

// --------------------------------------------------------------- partida ---
const map = new SurfaceMap();
const pipo = new Pipo(map);
let item = null;
let mode = 'treat';
let mapVisible = true;
let running = false;
let isAR = false;

const reticle = new THREE.Mesh(
  new THREE.RingGeometry(0.035, 0.045, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }),
);
reticle.matrixAutoUpdate = false;
reticle.visible = false;
scene.add(reticle);

function setMode(m) {
  mode = m;
  $('modeTreat').classList.toggle('active', m === 'treat');
  $('modeBall').classList.toggle('active', m === 'ball');
}
$('modeTreat').addEventListener('click', () => setMode('treat'));
$('modeBall').addEventListener('click', () => setMode('ball'));
$('modeCall').addEventListener('click', () => {
  if (pipo.placed) pipo.call(camera.position.clone());
});
$('stats').addEventListener('click', () => {
  mapVisible = !mapVisible;
  map.dots.visible = mapVisible;
});
// Que los toques en los botones no cuenten como toques en la escena AR.
for (const id of ['hud', 'actions']) $(id).addEventListener('beforexrselect', (e) => e.preventDefault());

const pipoRay = new THREE.Ray();
function handleTap(origin, dir, hit) {
  ensureAudio();
  pipoRay.set(origin, dir);
  if (pipo.placed) {
    const center = pipo.pos.clone().add(new THREE.Vector3(0, SIZE * 0.6, 0));
    if (pipoRay.intersectsSphere(new THREE.Sphere(center, SIZE * 0.75))) { pipo.pet(); return; }
  }
  if (!hit) return;
  if (hit.normal.y < 0.8) {
    if (pipo.placed) pipo.say('Eso es una pared 🧱');
    return;
  }
  if (!pipo.placed) {
    map.add(hit.point, hit.normal);
    pipo.placeAt(hit.point);
    return;
  }
  if (item) item.remove();
  item = new Item(mode, hit.point, map);
  map.add(hit.point, hit.normal);
  sfx.pop();
  pipo.goForItem(item);
}

function updateHud() {
  const s = map.stats();
  $('stats').innerHTML = `🟦 Suelo ${s.floor}<br>🟧 Muebles ${s.furniture}<br>🟪 Paredes ${s.walls}<br>💛 ${Math.round(pipo.happiness * 100)}%`;
  let hint;
  if (!pipo.placed) {
    hint = isAR && s.floor < 5
      ? 'Mueve el móvil despacio apuntando al suelo para que Pipo reconozca tu casa 👀'
      : 'Toca el suelo donde quieras que aparezca Pipo';
  } else if (pipo.state === 'sleep') {
    hint = 'Pipo está dormido. Tócalo para despertarlo';
  } else {
    hint = 'Toca una superficie para dejar miel o la pelota · Toca a Pipo para hacerle mimos';
  }
  $('hint').textContent = hint;
}

// ------------------------------------------------------------ modo AR ---
let refSpace = null;
let hitSources = [];
let transientSource = null;
let lastTransient = null;
const planeSeen = new Map();
const mtx = new THREE.Matrix4();

function poseToHit(pose) {
  mtx.fromArray(pose.transform.matrix);
  const point = new THREE.Vector3().setFromMatrixPosition(mtx);
  const normal = UP.clone().transformDirection(mtx);
  return { point, normal };
}

async function startAR() {
  ensureAudio();
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'],
    optionalFeatures: ['dom-overlay', 'plane-detection', 'anchors'],
    domOverlay: { root: $('overlay') },
  });
  isAR = true;
  scene.background = null;
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);
  refSpace = renderer.xr.getReferenceSpace();
  const viewer = await session.requestReferenceSpace('viewer');

  // Varios rayos en abanico desde la cámara para explorar el entorno.
  const dirs = [[0, 0]];
  for (const a of [0.3, 0.55]) for (let k = 0; k < 8; k++) dirs.push([a, (k / 8) * Math.PI * 2]);
  for (const [a, b] of dirs) {
    try {
      const ray = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: Math.sin(a) * Math.cos(b), y: Math.sin(a) * Math.sin(b), z: -Math.cos(a), w: 0 });
      hitSources.push(await session.requestHitTestSource({ space: viewer, offsetRay: ray }));
    } catch (e) { /* algunos navegadores limitan el número de rayos */ }
  }
  try {
    transientSource = await session.requestHitTestSourceForTransientInput({ profile: 'generic-touchscreen' });
  } catch (e) { transientSource = null; }

  session.addEventListener('select', (ev) => {
    const pose = ev.frame.getPose(ev.inputSource.targetRaySpace, refSpace);
    if (!pose) return;
    mtx.fromArray(pose.transform.matrix);
    const origin = new THREE.Vector3().setFromMatrixPosition(mtx);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(mtx);
    let hit = null;
    try {
      if (transientSource) {
        for (const r of ev.frame.getHitTestResultsForTransientInput(transientSource)) {
          if (r.results.length) { hit = poseToHit(r.results[0].getPose(refSpace)); break; }
        }
      }
    } catch (e) { /* usamos el último resultado guardado */ }
    if (!hit) hit = lastTransient;
    handleTap(origin, dir, hit);
  });
  session.addEventListener('end', () => location.reload());
  start();
}

function onXRFrame(frame) {
  hitSources.forEach((src, i) => {
    const res = frame.getHitTestResults(src);
    if (!res.length) { if (i === 0) reticle.visible = false; return; }
    const pose = res[0].getPose(refSpace);
    const h = poseToHit(pose);
    map.add(h.point, h.normal);
    if (i === 0) {
      reticle.visible = true;
      reticle.matrix.fromArray(pose.transform.matrix);
    }
  });
  if (transientSource) {
    for (const r of frame.getHitTestResultsForTransientInput(transientSource)) {
      if (r.results.length) lastTransient = poseToHit(r.results[0].getPose(refSpace));
    }
  }
  // Si el navegador detecta planos, los añadimos al mapa (más fiable).
  if (frame.detectedPlanes) {
    for (const plane of frame.detectedPlanes) {
      if (planeSeen.get(plane) === plane.lastChangedTime) continue;
      planeSeen.set(plane, plane.lastChangedTime);
      const pose = frame.getPose(plane.planeSpace, refSpace);
      if (pose) addPlane(plane.polygon, pose);
    }
  }
}

function addPlane(polygon, pose) {
  mtx.fromArray(pose.transform.matrix);
  const normal = UP.clone().transformDirection(mtx);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of polygon) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const step = 0.12;
  let n = 0;
  for (let x = minX; x <= maxX && n < 400; x += step) {
    for (let z = minZ; z <= maxZ && n < 400; z += step) {
      if (!insidePolygon(x, z, polygon)) continue;
      map.add(new THREE.Vector3(x, 0, z).applyMatrix4(mtx), normal);
      n++;
    }
  }
}
function insidePolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// ------------------------------------------------- sala de prueba (sin AR) ---
// Para probar en el ordenador: una habitación virtual con suelo, sofá,
// mesa baja y paredes, que Pipo "descubre" poco a poco igual que en AR.
let previewSamples = [];
const roomMeshes = [];
function buildPreviewRoom() {
  scene.background = new THREE.Color(0x2b3352);
  const add = (geo, color, pos) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    m.position.set(...pos);
    scene.add(m);
    roomMeshes.push(m);
    return m;
  };
  add(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), 0xc9b79c, [0, 0, 0]);
  add(new THREE.PlaneGeometry(4, 2.4), 0xe8e4dc, [0, 1.2, -2]);
  add(new THREE.PlaneGeometry(4, 2.4).rotateY(Math.PI / 2), 0xdedad2, [-2, 1.2, 0]);
  add(new THREE.BoxGeometry(1.4, 0.42, 0.7), 0x5b7bb5, [0.9, 0.21, -1.5]);
  add(new THREE.BoxGeometry(1.4, 0.4, 0.18), 0x4d6aa0, [0.9, 0.62, -1.76]);
  add(new THREE.BoxGeometry(0.6, 0.32, 0.6), 0x8a6142, [-0.9, 0.16, -0.7]);

  // Puntos que se irán "viendo" con el tiempo
  const s = [];
  const blocked = (x, z) => (x > 0.15 && x < 1.65 && z > -1.9 && z < -1.1) || (x > -1.25 && x < -0.55 && z > -1.05 && z < -0.35);
  for (let x = -1.9; x <= 1.9; x += 0.1) for (let z = -1.9; z <= 1.9; z += 0.1) {
    if (!blocked(x, z)) s.push([x, 0, z, 0, 1, 0]);
  }
  for (let x = 0.25; x <= 1.55; x += 0.1) for (let z = -1.6; z <= -1.2; z += 0.1) s.push([x, 0.42, z, 0, 1, 0]);
  for (let x = -1.15; x <= -0.65; x += 0.1) for (let z = -0.95; z <= -0.45; z += 0.1) s.push([x, 0.32, z, 0, 1, 0]);
  for (let x = -1.9; x <= 1.9; x += 0.12) for (let y = 0.05; y <= 0.8; y += 0.12) s.push([x, y, -2, 0, 0, 1]);
  for (let z = -1.9; z <= 1.9; z += 0.12) for (let y = 0.05; y <= 0.8; y += 0.12) s.push([-2, y, z, 1, 0, 0]);
  previewSamples = s.sort(() => Math.random() - 0.5);
}

const orbit = { yaw: 0.35, pitch: 0.5, dist: 3.2, target: new THREE.Vector3(0, 0.2, -0.6) };
function updateOrbitCamera() {
  const t = orbit.target;
  camera.position.set(
    t.x + Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist,
    t.y + Math.sin(orbit.pitch) * orbit.dist,
    t.z + Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist,
  );
  camera.lookAt(t);
}

function startPreview() {
  ensureAudio();
  buildPreviewRoom();
  updateOrbitCamera();
  const el = renderer.domElement;
  let down = null;
  el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, moved: false }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.hypot(dx, dy) > 6) down.moved = true;
    if (down.moved) {
      orbit.yaw -= dx * 0.005;
      orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.005, 0.1, 1.3);
      down.x = e.clientX; down.y = e.clientY;
      updateOrbitCamera();
    }
  });
  el.addEventListener('pointerup', (e) => {
    if (down && !down.moved) {
      const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      const hits = rc.intersectObjects(roomMeshes);
      let hit = null;
      if (hits.length) {
        const h = hits[0];
        hit = { point: h.point.clone(), normal: h.face.normal.clone().transformDirection(h.object.matrixWorld) };
      }
      handleTap(rc.ray.origin.clone(), rc.ray.direction.clone(), hit);
    }
    down = null;
  });
  el.addEventListener('wheel', (e) => {
    orbit.dist = THREE.MathUtils.clamp(orbit.dist + e.deltaY * 0.002, 1.2, 6);
    updateOrbitCamera();
  }, { passive: true });
  start();
}

// ----------------------------------------------------------------- bucle ---
const clock = new THREE.Clock();
let recomputeTimer = 0;
let hudTimer = 0;
function start() {
  running = true;
  document.body.classList.add('running');
  clock.start();
  renderer.setAnimationLoop((time, frame) => {
    const dt = Math.min(0.05, clock.getDelta());
    if (frame && refSpace) onXRFrame(frame);
    if (!isAR) {
      for (let i = 0; i < 40 && previewSamples.length; i++) {
        const [x, y, z, nx, ny, nz] = previewSamples.pop();
        map.add(new THREE.Vector3(x, y, z), new THREE.Vector3(nx, ny, nz));
      }
    }
    recomputeTimer -= dt;
    if (recomputeTimer <= 0) { map.recompute(); recomputeTimer = 0.5; }
    const userPos = camera.position.clone();
    pipo.update(dt, userPos);
    if (item) {
      item.update(dt);
      if (!item.alive) item = null;
    }
    updateParticles(dt);
    hudTimer -= dt;
    if (hudTimer <= 0) { updateHud(); hudTimer = 0.3; }
    renderer.render(scene, camera);
  });
}

// --------------------------------------------------------------- arranque ---
$('startPreview').addEventListener('click', startPreview);
$('startAR').addEventListener('click', () => {
  startAR().catch((e) => {
    $('status').textContent = 'No se pudo iniciar la realidad aumentada: ' + e.message;
  });
});
(async () => {
  let ok = false;
  try { ok = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch (e) { ok = false; }
  if (ok) {
    $('startAR').hidden = false;
    $('status').textContent = 'Tu móvil admite realidad aumentada ✨';
  } else {
    $('status').textContent = window.isSecureContext
      ? 'Este navegador no admite realidad aumentada. En Android, ábrelo con Chrome y con «Servicios de Google Play para RA» instalado.'
      : 'La realidad aumentada necesita una conexión segura (https).';
  }
})();

// Acceso para depurar desde la consola
window.pipoDebug = { pipo, map, scene, camera };

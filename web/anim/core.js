// Modelo de datos del animador: fotogramas clave por hueso (posicion, rotacion, escala) y por capa de forma (peso).
// La exportacion y la importacion de clips usan las clases de animacion de three.js (KeyframeTrack / AnimationClip).
import * as THREE from 'three';

export const EASES = { linear: 'Lineal', smooth: 'Suave', step: 'Escalón' };
export const CHANNELS = { p: 'position', q: 'quaternion', s: 'scale' };
const EPS = 1e-4;

// capas (grupos de huesos) del animador
export const GROUPS = [
  { id: 'piezas', name: 'Piezas (nariz, ojos, cejas...)', color: '#ff9ecd', test: /^pieza_/ },
  { id: 'cabeza', name: 'Cabeza', color: '#7fb8ff', test: /^(root|head)$/ },
  { id: 'cejas', name: 'Cejas', color: '#ffd166', test: /^brow_/ },
  { id: 'ojos', name: 'Ojos', color: '#7ee0a0', test: /^eye_/ },
  { id: 'boca', name: 'Boca y labios', color: '#ff8fa3', test: /^(mouth|lip_|corner_)/ },
  { id: 'mandibula', name: 'Mandíbula y lengua', color: '#f4a261', test: /^(jaw|tongue)/ },
  { id: 'orejas', name: 'Orejas', color: '#c3a6ff', test: /^(ear_|etip_)/ },
  { id: 'pelo', name: 'Bigote y pelo', color: '#aab2c0', test: /^(mus|hair_)/ },
];
export const groupOf = (bone) => GROUPS.find((g) => g.test.test(bone)) || GROUPS[GROUPS.length - 1];

let GROUP_COUNT = 0;                       // grupos de vertices soldados del modelo (los fija el sistema de vertices)
export const setGroupCount = (n) => { GROUP_COUNT = n; };
export const getGroupCount = () => GROUP_COUNT;

const smoothstep = (u) => u * u * (3 - 2 * u);
const shapeEase = (e, u) => (e === 'step' ? 0 : e === 'smooth' ? smoothstep(u) : u);
const sameTime = (a, b) => Math.abs(a - b) < EPS;

let shapeSeq = 1;
export function newShape(name) {
  return { id: 's' + (shapeSeq++) + '_' + Math.random().toString(36).slice(2, 6), name: name || 'Forma ' + (shapeSeq - 1), w: 0, keys: [], mute: false, delta: new Float32Array(GROUP_COUNT * 3) };
}

export class Project {
  constructor() {
    this.name = 'Expresión nueva';
    this.duration = 2;
    this.fps = 30;
    this.loop = true;
    this.bones = new Map();                // hueso -> [{ t, p, q, s, e }] ordenado por t; p/q/s son null cuando la clave no los lleva
    this.shapes = [];                      // capas de forma (deformacion de vertices): { id, name, w, keys:[{t,w,e}], mute, delta }
    this.version = 0;
    this._cache = new Map();
  }
  touch() { this.version++; }
  clear() { this.bones.clear(); this.shapes = []; this.touch(); }

  // ---- claves de hueso ----
  keysOf(bone, create) {
    let a = this.bones.get(bone);
    if (!a && create) { a = []; this.bones.set(bone, a); }
    return a;
  }
  // pone (o actualiza) la clave de un hueso en t; data = { p?, q?, s? } con arreglos de numeros
  setKey(bone, t, data, ease) {
    const keys = this.keysOf(bone, true);
    let k = keys.find((x) => sameTime(x.t, t));
    if (!k) { k = { t, p: null, q: null, s: null, e: ease || 'linear' }; keys.push(k); keys.sort((a, b) => a.t - b.t); }
    for (const ch of ['p', 'q', 's']) if (data[ch]) k[ch] = Array.from(data[ch]);
    if (ease) k.e = ease;
    if (t > this.duration) this.duration = t;
    this.touch();
    return k;
  }
  removeKey(bone, key) {
    const a = this.bones.get(bone); if (!a) return;
    const i = a.indexOf(key); if (i >= 0) a.splice(i, 1);
    if (!a.length) this.bones.delete(bone);
    this.touch();
  }
  sortKeys(bone) { const a = this.bones.get(bone); if (a) a.sort((x, y) => x.t - y.t); this.touch(); }

  chan(bone, ch) {
    const id = bone + '|' + ch;
    let c = this._cache.get(id);
    if (!c || c.v !== this.version) {
      c = { v: this.version, a: (this.bones.get(bone) || []).filter((k) => k[ch]) };
      this._cache.set(id, c);
    }
    return c.a;
  }
  // evalua un canal de un hueso en t y lo escribe en out; false si no hay claves de ese canal
  evalChan(bone, ch, t, out) {
    const a = this.chan(bone, ch);
    const n = a.length;
    if (!n) return false;
    if (t <= a[0].t || n === 1) { copy(out, a[0][ch]); return true; }
    if (t >= a[n - 1].t) { copy(out, a[n - 1][ch]); return true; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m].t <= t) lo = m; else hi = m; }
    const k0 = a[lo], k1 = a[hi];
    let u = (t - k0.t) / (k1.t - k0.t);
    u = shapeEase(k0.e, u);
    if (ch === 'q') { THREE.Quaternion.slerpFlat(out, 0, k0.q, 0, k1.q, 0, u); return true; }
    for (let i = 0; i < 3; i++) out[i] = k0[ch][i] + (k1[ch][i] - k0[ch][i]) * u;
    return true;
  }

  // ---- capas de forma ----
  shapeById(id) { return this.shapes.find((s) => s.id === id); }
  shapeWeight(sh, t) {
    const a = sh.keys;
    if (!a.length) return sh.w;
    if (t <= a[0].t || a.length === 1) return a[0].w;
    if (t >= a[a.length - 1].t) return a[a.length - 1].w;
    let lo = 0, hi = a.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m].t <= t) lo = m; else hi = m; }
    const u = shapeEase(a[lo].e, (t - a[lo].t) / (a[hi].t - a[lo].t));
    return a[lo].w + (a[hi].w - a[lo].w) * u;
  }
  setShapeKey(sh, t, w, ease) {
    let k = sh.keys.find((x) => sameTime(x.t, t));
    if (!k) { k = { t, w, e: ease || 'linear' }; sh.keys.push(k); sh.keys.sort((a, b) => a.t - b.t); } else { k.w = w; if (ease) k.e = ease; }
    if (t > this.duration) this.duration = t;
    this.touch();
    return k;
  }
  removeShapeKey(sh, key) { const i = sh.keys.indexOf(key); if (i >= 0) sh.keys.splice(i, 1); this.touch(); }

  // ---- (de)serializacion ----
  toJSON(withDeltas = true) {
    const bones = {};
    for (const [b, keys] of this.bones) bones[b] = keys.map((k) => ({ t: r6(k.t), p: k.p && k.p.map(r6), q: k.q && k.q.map(r6), s: k.s && k.s.map(r6), e: k.e }));
    return {
      format: 'simi-animador', version: 1, name: this.name, duration: this.duration, fps: this.fps, loop: this.loop, bones,
      groups: GROUP_COUNT,
      shapes: this.shapes.map((s) => ({ id: s.id, name: s.name, w: s.w, mute: s.mute, keys: s.keys.map((k) => ({ t: r6(k.t), w: r6(k.w), e: k.e })), delta: withDeltas ? sparse(s.delta) : undefined })),
    };
  }
  static fromJSON(j) {
    const p = new Project();
    p.name = j.name || 'Sin título';
    p.duration = Number(j.duration) || 2; p.fps = Number(j.fps) || 30; p.loop = j.loop !== false;
    for (const [b, keys] of Object.entries(j.bones || {})) {
      p.bones.set(b, keys.map((k) => ({ t: k.t, p: k.p || null, q: k.q || null, s: k.s || null, e: k.e || 'linear' })).sort((a, c) => a.t - c.t));
    }
    const okGroups = !j.groups || j.groups === GROUP_COUNT;
    for (const s of j.shapes || []) {
      const sh = newShape(s.name); sh.id = s.id || sh.id; sh.w = s.w || 0; sh.mute = !!s.mute;
      sh.keys = (s.keys || []).map((k) => ({ t: k.t, w: k.w, e: k.e || 'linear' }));
      if (s.delta && okGroups) unsparse(s.delta, sh.delta);
      p.shapes.push(sh);
    }
    p.warn = okGroups ? '' : 'Las formas de vértices no coinciden con este modelo (distinto número de vértices): se cargaron sin deformación.';
    return p;
  }

  // ---- clips de three.js ----
  toClip() {
    const tracks = [];
    for (const [bone, keys] of this.bones) {
      for (const ch of ['p', 'q', 's']) {
        const arr = keys.filter((k) => k[ch]);
        if (!arr.length) continue;
        const Cls = ch === 'q' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
        const interp = arr.every((k) => k.e === 'step') ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
        tracks.push(new Cls(bone + '.' + CHANNELS[ch], arr.map((k) => k.t), arr.flatMap((k) => k[ch]), interp));
      }
    }
    for (const s of this.shapes) if (s.keys.length) tracks.push(new THREE.NumberKeyframeTrack('forma.' + s.name, s.keys.map((k) => k.t), s.keys.map((k) => k.w)));
    return new THREE.AnimationClip(this.name, this.duration, tracks);
  }
  // Carga un clip de three.js (GLB): descarta los canales que nunca salen del reposo y las claves que una recta ya describe.
  importClip(clip, rest, { offset = 0, prune = true } = {}) {
    for (const tr of clip.tracks) {
      const m = /^(.+)\.(position|quaternion|scale)$/.exec(tr.name);
      if (!m || !rest.has(m[1])) continue;
      const ch = m[2] === 'position' ? 'p' : m[2] === 'quaternion' ? 'q' : 's';
      const size = ch === 'q' ? 4 : 3, rv = rest.get(m[1])[ch];
      const vals = [];
      for (let i = 0; i < tr.times.length; i++) vals.push(Array.from(tr.values.slice(i * size, (i + 1) * size)));
      const ease = tr.getInterpolation() === THREE.InterpolateDiscrete ? 'step' : 'linear';
      let idx = vals.map((_, i) => i);
      if (prune) {
        if (vals.every((v) => near(ch, v, rv))) continue;                           // nunca sale del reposo
        if (vals.every((v) => near(ch, v, vals[0]))) idx = [0, vals.length - 1];     // constante: pose sostenida
        else idx = idx.filter((i) => i === 0 || i === vals.length - 1 || !collinear(ch, tr.times, vals, i));
      }
      for (const i of idx) this.setKey(m[1], tr.times[i] + offset, { [ch]: vals[i] }, ease);
    }
    this.duration = Math.max(this.duration, clip.duration + offset);
    this.touch();
  }
}

const r6 = (x) => Math.round(x * 1e6) / 1e6;
function copy(dst, src) { for (let i = 0; i < src.length; i++) dst[i] = src[i]; }
function near(ch, a, b) {
  let d = 0; for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
  if (ch === 'q') { let dot = 0; for (let i = 0; i < 4; i++) dot += a[i] * b[i]; return Math.abs(dot) > 1 - 1e-7; }
  return d < 1e-5;
}
function collinear(ch, times, vals, i) {
  const u = (times[i] - times[i - 1]) / (times[i + 1] - times[i - 1]);
  const a = vals[i - 1], b = vals[i + 1], c = vals[i];
  if (ch === 'q') {
    const out = [0, 0, 0, 0]; THREE.Quaternion.slerpFlat(out, 0, a, 0, b, 0, u);
    let dot = 0; for (let k = 0; k < 4; k++) dot += out[k] * c[k];
    return Math.abs(dot) > 1 - 1e-8;
  }
  for (let k = 0; k < 3; k++) if (Math.abs(a[k] + (b[k] - a[k]) * u - c[k]) > 1e-5) return false;
  return true;
}
function sparse(d) {
  const o = [];
  for (let g = 0; g < d.length / 3; g++) {
    const x = d[3 * g], y = d[3 * g + 1], z = d[3 * g + 2];
    if (Math.abs(x) + Math.abs(y) + Math.abs(z) > 1e-7) o.push(g, r6(x), r6(y), r6(z));
  }
  return o;
}
function unsparse(a, d) { for (let i = 0; i + 3 < a.length; i += 4) { const g = a[i]; if (3 * g + 2 < d.length) { d[3 * g] = a[i + 1]; d[3 * g + 1] = a[i + 2]; d[3 * g + 2] = a[i + 3]; } } }

// ---------- poses y galeria ----------
// pose = Map hueso -> { p, q, s } (arreglos). Las poses base salen del primer fotograma de los clips del GLB.
export function poseOfClip(clip) {
  const pose = new Map();
  for (const tr of clip.tracks) {
    const m = /^(.+)\.(position|quaternion|scale)$/.exec(tr.name);
    if (!m) continue;
    const ch = m[2] === 'position' ? 'p' : m[2] === 'quaternion' ? 'q' : 's';
    const size = ch === 'q' ? 4 : 3;
    if (!pose.has(m[1])) pose.set(m[1], {});
    pose.get(m[1])[ch] = Array.from(tr.values.slice(0, size));
  }
  return pose;
}

const _a = new THREE.Quaternion(), _b = new THREE.Quaternion(), _c = new THREE.Quaternion(), _e = new THREE.Euler(), _id = new THREE.Quaternion();
// mezcla de poses: reposo + suma ponderada de las diferencias de cada pose; ex = extras por hueso { rx, ry, rz, px, py, pz, sx, sy, sz }
export function blendPose(rest, poses, mix, ex = {}) {
  const out = new Map();
  for (const [bone, r] of rest) {
    const o = { p: r.p.slice(), q: r.q.slice(), s: r.s.slice() };
    _a.fromArray(r.q);
    for (const [name, w] of Object.entries(mix || {})) {
      const ps = poses[name] && poses[name].get(bone);
      if (!ps || !w) continue;
      if (ps.p) for (let i = 0; i < 3; i++) o.p[i] += (ps.p[i] - r.p[i]) * w;
      if (ps.s) for (let i = 0; i < 3; i++) o.s[i] += (ps.s[i] - r.s[i]) * w;
      if (ps.q) {
        _b.fromArray(r.q).invert().multiply(_c.fromArray(ps.q));          // giro local respecto al reposo
        _b.slerp(_id, 1 - w);                                              // la fraccion w de ese giro
        _a.multiply(_b);
      }
    }
    const x = ex[bone];
    if (x) {
      if (x.rx || x.ry || x.rz) _a.multiply(_b.setFromEuler(_e.set(x.rx || 0, x.ry || 0, x.rz || 0, 'XYZ')));
      o.p[0] += x.px || 0; o.p[1] += x.py || 0; o.p[2] += x.pz || 0;
      const sy = x.sy === 'blink' ? (poses.__blink === undefined ? 0.1 : poses.__blink) : x.sy;   // cierre del parpadeo: lo fija el animador
      o.s[0] *= x.sx === undefined ? 1 : x.sx; o.s[1] *= sy === undefined ? 1 : sy; o.s[2] *= x.sz === undefined ? 1 : x.sz;
    }
    o.q = _a.toArray();
    out.set(bone, o);
  }
  return out;
}

// pasa una lista de cuadros { t, mix, ex, e } a claves: solo los canales que se apartan del reposo en algun cuadro
export function keysFromSpec(project, rest, poses, frames, offset = 0) {
  const per = frames.map((f) => blendPose(rest, poses, f.mix, f.ex));
  for (const [bone, r] of rest) {
    for (const ch of ['p', 'q', 's']) {
      if (!per.some((m) => !near(ch, m.get(bone)[ch], r[ch]))) continue;
      frames.forEach((f, i) => project.setKey(bone, f.t + offset, { [ch]: per[i].get(bone)[ch] }, f.e || 'smooth'));
    }
  }
  project.duration = Math.max(project.duration, ...frames.map((f) => f.t + offset));
  project.touch();
}

// Expresiones animadas de la galeria. mix: pesos de las poses base; ex: extras por hueso (rotacion en rad, desplazamiento, escala).
// Los huesos del ojo cierran con 'blink' (se resuelve con la escala minima del parpadeo del clip idle).
const A = (rx) => ({ rx });
export const ANIMATED = [
  { id: 'sonrisa', name: 'Sonrisa que aparece', desc: 'De neutro a feliz con suavidad.', duration: 1.4, thumb: 1.2, frames: [
    { t: 0, mix: {} }, { t: 0.7, mix: { feliz: 0.7 } }, { t: 1.4, mix: { feliz: 0.85 } }] },
  { id: 'risa', name: 'Risa', desc: 'Feliz con la mandíbula rebotando y la cabeza.', duration: 1.6, thumb: 0.5, frames: [
    { t: 0, mix: { feliz: 0.8 } }, { t: 0.2, mix: { feliz: 1 }, ex: { jaw: A(0.2), head: A(-0.03) } }, { t: 0.4, mix: { feliz: 1 }, ex: { jaw: A(0.02), head: A(0.02) } },
    { t: 0.6, mix: { feliz: 1 }, ex: { jaw: A(0.22), head: A(-0.035) } }, { t: 0.8, mix: { feliz: 1 }, ex: { jaw: A(0.03), head: A(0.02) } },
    { t: 1.0, mix: { feliz: 1 }, ex: { jaw: A(0.2), head: A(-0.03) } }, { t: 1.2, mix: { feliz: 0.95 }, ex: { jaw: A(0.04) } }, { t: 1.6, mix: { feliz: 0.8 } }] },
  { id: 'alivio', name: 'Sorpresa y alivio', desc: 'Salta la sorpresa y se relaja en sonrisa.', duration: 2.6, thumb: 0.6, frames: [
    { t: 0, mix: {}, e: 'step' }, { t: 0.15, mix: { sorpresa: 1 }, e: 'smooth' }, { t: 1.0, mix: { sorpresa: 1 } }, { t: 1.8, mix: { sorpresa: 0.2, feliz: 0.7 } }, { t: 2.6, mix: { feliz: 0.6 } }] },
  { id: 'duda', name: 'Duda', desc: 'Pensativo con una ceja que sube y la cabeza ladeada.', duration: 2.4, thumb: 1.2, frames: [
    { t: 0, mix: {} }, { t: 0.6, mix: { pensativo: 1 }, ex: { brow_L: { py: 0.03 }, head: { rz: 0.06 } } },
    { t: 1.5, mix: { pensativo: 1 }, ex: { brow_L: { py: 0.045 }, head: { rz: -0.05 } } }, { t: 2.4, mix: { pensativo: 0.9 }, ex: { brow_L: { py: 0.03 }, head: { rz: 0.05 } } }] },
  { id: 'enojo', name: 'Enojo creciente', desc: 'De molesto a furioso con un temblor.', duration: 2.2, thumb: 2.0, frames: [
    { t: 0, mix: {} }, { t: 0.9, mix: { enojado: 0.5 } }, { t: 1.4, mix: { enojado: 1 }, ex: { head: { rz: 0.015 } } }, { t: 1.6, mix: { enojado: 1 }, ex: { head: { rz: -0.015 } } },
    { t: 1.8, mix: { enojado: 1 }, ex: { head: { rz: 0.015 } } }, { t: 2.2, mix: { enojado: 1 } }] },
  { id: 'susto', name: 'Susto', desc: 'Miedo repentino y recuperación.', duration: 1.8, thumb: 0.35, frames: [
    { t: 0, mix: {}, e: 'step' }, { t: 0.1, mix: { miedo: 1 }, ex: { head: A(-0.06), brow_L: { py: 0.02 }, brow_R: { py: 0.02 } }, e: 'smooth' },
    { t: 0.9, mix: { miedo: 0.85 }, ex: { head: A(-0.03) } }, { t: 1.8, mix: { miedo: 0.2 } }] },
  { id: 'guino', name: 'Guiño pícaro', desc: 'Guiña y sonríe de lado.', duration: 1.4, thumb: 0.5, frames: [
    { t: 0, mix: {} }, { t: 0.15, mix: { guino: 1, feliz: 0.3 }, ex: { eye_L: { sy: 'blink' } }, e: 'step' }, { t: 0.7, mix: { guino: 1, feliz: 0.3 } }, { t: 1.2, mix: { feliz: 0.3 } }, { t: 1.4, mix: { feliz: 0.2 } }] },
  { id: 'llanto', name: 'Tristeza temblorosa', desc: 'Triste con el labio inferior temblando.', duration: 2.4, thumb: 1.2, frames: [
    { t: 0, mix: { triste: 0.5 } }, { t: 0.5, mix: { triste: 1 } }, { t: 0.7, mix: { triste: 1 }, ex: { lip_D: { py: -0.006 }, jaw: A(0.025) } }, { t: 0.9, mix: { triste: 1 }, ex: { lip_D: { py: 0.003 } } },
    { t: 1.1, mix: { triste: 1 }, ex: { lip_D: { py: -0.007 }, jaw: A(0.03) } }, { t: 1.3, mix: { triste: 1 }, ex: { lip_D: { py: 0.003 } } }, { t: 1.5, mix: { triste: 1 }, ex: { lip_D: { py: -0.006 }, jaw: A(0.025) } }, { t: 2.4, mix: { triste: 0.8 } }] },
  { id: 'rechazo', name: 'Asco y rechazo', desc: 'Echa la cabeza atrás con cara de asco.', duration: 1.8, thumb: 0.8, frames: [
    { t: 0, mix: {} }, { t: 0.4, mix: { asco: 1 }, ex: { head: A(-0.07) } }, { t: 1.2, mix: { asco: 1 }, ex: { head: A(-0.07) } }, { t: 1.8, mix: { asco: 0.4 } }] },
  { id: 'si', name: 'Asentir', desc: 'Dice que sí con la cabeza.', duration: 1.4, thumb: 0.35, frames: [
    { t: 0, mix: { feliz: 0.4 } }, { t: 0.2, mix: { feliz: 0.4 }, ex: { head: A(0.1) } }, { t: 0.45, mix: { feliz: 0.4 }, ex: { head: A(-0.03) } }, { t: 0.7, mix: { feliz: 0.4 }, ex: { head: A(0.1) } }, { t: 1.0, mix: { feliz: 0.4 }, ex: { head: A(-0.02) } }, { t: 1.4, mix: { feliz: 0.4 } }] },
  { id: 'no', name: 'Negar', desc: 'Dice que no girando la cabeza.', duration: 1.6, thumb: 0.3, frames: [
    { t: 0, mix: { pensativo: 0.3 } }, { t: 0.2, mix: { pensativo: 0.3 }, ex: { head: { ry: 0.14 } } }, { t: 0.55, mix: { pensativo: 0.3 }, ex: { head: { ry: -0.14 } } }, { t: 0.9, mix: { pensativo: 0.3 }, ex: { head: { ry: 0.12 } } }, { t: 1.25, mix: { pensativo: 0.3 }, ex: { head: { ry: -0.1 } } }, { t: 1.6, mix: { pensativo: 0.3 } }] },
  { id: 'parpadeo', name: 'Parpadeo', desc: 'Un parpadeo rápido.', duration: 0.5, thumb: 0.2, blink: true, frames: [
    { t: 0, mix: {} }, { t: 0.15, mix: {}, ex: { eye_L: { sy: 'blink' }, eye_R: { sy: 'blink' } } }, { t: 0.3, mix: {} }, { t: 0.5, mix: {} }] },
];

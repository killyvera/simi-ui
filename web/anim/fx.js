// Ajustes sobre los fotogramas de la boca: desfase, apertura, suavizado y simplificacion de claves.
import * as THREE from 'three';

export const MOUTH_BONES = ['jaw', 'tongue', 'mouth', 'lip_U', 'lip_UL', 'lip_UR', 'lip_D', 'lip_DL', 'lip_DR', 'corner_L', 'corner_R'];
export const GESTURE_BONES = ['brow_L', 'brow_R', 'head'];
// canal que mueve el lipsync en cada hueso
export const LIP_CHANNEL = { jaw: 'q', tongue: 'q', mouth: 's', head: 'q' };
export const lipChannel = (b) => LIP_CHANNEL[b] || 'p';

const inRange = (k, from) => from === undefined || k.t >= from - 1e-4;

export function shiftKeys(project, bones, dt, from) {
  let n = 0;
  for (const b of bones) {
    const keys = project.keysOf(b);
    if (!keys) continue;
    for (const k of keys) if (inRange(k, from)) { k.t = Math.max(0, Math.round((k.t + dt) * project.fps) / project.fps); n++; }
    keys.sort((a, c) => a.t - c.t);
  }
  const last = Math.max(0, ...bones.flatMap((b) => (project.keysOf(b) || []).map((k) => k.t)));
  if (last > project.duration) project.duration = last;
  project.touch();
  return n;
}

const _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _d = new THREE.Quaternion(), _a = new THREE.Vector3(1, 0, 0);
// escala la apertura: el angulo de jaw y tongue respecto al reposo, y la separacion de la boca, los labios y las comisuras
export function scaleOpen(project, bones, rest, f, from) {
  let n = 0;
  for (const b of bones) {
    const keys = project.keysOf(b), r = rest.get(b);
    if (!keys || !r) continue;
    for (const k of keys) {
      if (!inRange(k, from)) continue;
      if (k.q && (b === 'jaw' || b === 'tongue')) {
        _r.fromArray(r.q); _q.fromArray(k.q);
        _d.copy(_r).invert().multiply(_q);
        const s = _d.w < 0 ? -1 : 1, ang = 2 * Math.atan2(s * _d.x, s * _d.w);
        k.q = _r.multiply(_d.setFromAxisAngle(_a, ang * f)).toArray(); n++;
      }
      if (k.s && b === 'mouth') { k.s = k.s.map((v, i) => r.s[i] + (v - r.s[i]) * f); n++; }
      if (k.p && b !== 'jaw' && b !== 'tongue' && b !== 'mouth') { k.p = k.p.map((v, i) => r.p[i] + (v - r.p[i]) * f); n++; }
    }
  }
  project.touch();
  return n;
}

// filtro [1 2 1]/4 sobre cada canal (los cuaterniones se alinean de signo y se normalizan)
export function smoothKeys(project, bones, iters = 1, from) {
  let n = 0;
  for (const b of bones) {
    const keys = project.keysOf(b);
    if (!keys) continue;
    for (const ch of ['p', 'q', 's']) {
      const arr = keys.filter((k) => k[ch]);
      if (arr.length < 3) continue;
      for (let it = 0; it < iters; it++) {
        const src = arr.map((k) => k[ch].slice());
        if (ch === 'q') for (let i = 1; i < src.length; i++) { let d = 0; for (let c = 0; c < 4; c++) d += src[i][c] * src[i - 1][c]; if (d < 0) src[i] = src[i].map((v) => -v); }
        for (let i = 1; i < arr.length - 1; i++) {
          if (!inRange(arr[i], from)) continue;
          const v = src[i].map((x, c) => 0.25 * src[i - 1][c] + 0.5 * x + 0.25 * src[i + 1][c]);
          if (ch === 'q') { const l = Math.hypot(...v) || 1; arr[i][ch] = v.map((x) => x / l); } else arr[i][ch] = v;
          n++;
        }
      }
    }
  }
  project.touch();
  return n;
}

// quita las claves que una recta entre sus vecinas ya describe (por canal); borra las claves que se quedan sin canales
export function simplifyKeys(project, bones, from) {
  let removed = 0;
  const tol = { p: 2e-4, s: 2e-3 };
  for (const b of bones) {
    const keys = project.keysOf(b);
    if (!keys) continue;
    for (const ch of ['p', 'q', 's']) {
      const arr = keys.filter((k) => k[ch]);
      if (arr.length < 3) continue;
      let last = 0;
      for (let i = 1; i < arr.length - 1; i++) {
        if (!inRange(arr[i], from)) { last = i; continue; }
        const a = arr[last], c = arr[i + 1], k = arr[i], u = (k.t - a.t) / (c.t - a.t);
        let ok;
        if (ch === 'q') {
          const out = [0, 0, 0, 0]; THREE.Quaternion.slerpFlat(out, 0, a.q, 0, c.q, 0, u);
          let d = 0; for (let j = 0; j < 4; j++) d += out[j] * k.q[j];
          ok = Math.abs(d) > 1 - 2e-6;
        } else ok = k[ch].every((v, j) => Math.abs(a[ch][j] + (c[ch][j] - a[ch][j]) * u - v) < tol[ch]);
        if (ok) { k[ch] = null; removed++; } else last = i;
      }
    }
    for (const k of keys.slice()) if (!k.p && !k.q && !k.s) project.removeKey(b, k);
  }
  project.touch();
  return removed;
}

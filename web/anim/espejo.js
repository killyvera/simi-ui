// Espejo de poses para partes simetricas: los huesos de un lado (sufijo _L o _R) pasan al otro como imagen en el plano X = 0.
// La pose se espeja como delta local respecto al reposo del hueso origen y se aplica al reposo del destino, asi funciona
// aunque los huesos de cada lado no tengan los mismos ejes locales.
import * as THREE from 'three';

const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);   // reflexion en X = 0 (es su propia inversa)
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

// lado de un hueso: 'L', 'R' o null si no es simetrico (root, head, jaw...)
export function sideOf(name) {
  const m = name.match(/(^|_)([LR])(?=_|$)/);
  return m ? m[2] : null;
}

// nombre del hueso del otro lado: brow_L -> brow_R, brow_L_in -> brow_R_in; null si no es simetrico
export function partnerName(name) {
  const m = name.match(/(^|_)([LR])(?=_|$)/);
  if (!m) return null;
  const other = m[2] === 'L' ? 'R' : 'L';
  return name.slice(0, m.index) + m[1] + other + name.slice(m.index + m[0].length);
}

// t = { p: [x,y,z], q: [x,y,z,w], s: [x,y,z] } (transformacion local)
function toMatrix(t) {
  return new THREE.Matrix4().compose(_p.fromArray(t.p), _q.fromArray(t.q), _s.fromArray(t.s));
}

// pose local del destino: Rdst * S * (Rsrc^-1 * Psrc) * S, con R = reposo y P = pose del origen
export function mirrorPose(restSrc, restDst, posedSrc) {
  const delta = toMatrix(restSrc).invert().multiply(toMatrix(posedSrc));
  const out = toMatrix(restDst).multiply(MIRROR.clone().multiply(delta).multiply(MIRROR));
  out.decompose(_p, _q, _s);
  return { p: _p.toArray(), q: _q.toArray(), s: _s.toArray() };
}

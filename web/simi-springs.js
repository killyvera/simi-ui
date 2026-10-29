// simi-springs.js: movimiento secundario de Simi (fisica): muelle-amortiguador en los lobulos del bigote, los pelitos y las puntas de
// las orejas. Lo usan la home (simi-lite.js) y el animador (index.html), con la misma tabla SPRING_DEFS: lo que se afina ahi se ve aqui.
//
// Cada muelle lee el movimiento de un punto conductor (la boca para los lobulos, el propio pivote para los pelitos, la oreja para
// las puntas), pasa su aceleracion al sistema del hueso y lo balancea alrededor de su raiz. Los huesos son piezas rigidas: la forma
// nunca se estira. El giro se SUMA encima de lo que escribio el mixer; para que no se acumule cuadro a cuadro, antes de mixer.update
// se devuelve cada hueso a lo que el mixer escribio la ultima vez (restore) y despues se guarda lo nuevo (save).
//
//   const springs = createSprings(model);
//   cada cuadro: springs.restore(); mixer.update(dt); springs.save(); ...mover la cabeza...; springs.update(dt, gain);
//   springs.reset() apaga los muelles (vuelven a cero sin saltar al reactivarse).
import * as THREE from 'three';

export const SPRING_DEFS = [
  // frame null: los lobulos reaccionan al movimiento de la boca en el mundo, asi que el balanceo de la cabeza tambien tira de las puntas
  // max 0.06 rad deja la punta exterior de un lobulo (~0.34 m de largo) dentro de ~2 cm de recorrido
  { bone: 'mus_L', drive: 'mouth', frame: null, k: 22, c: 3.5, gain: 0.22, max: 0.06 },
  { bone: 'mus_R', drive: 'mouth', frame: null, k: 22, c: 3.5, gain: 0.22, max: 0.06 },
  // lp: paso bajo de primer orden (Hz) sobre la aceleracion del conductor. Al hablar la cabeza cabecea a ~2.4 Hz y dejaria los pelitos
  // clavados en el tope; el paso bajo y la k mas blanda los mantienen moviendose sin saturar.
  { bone: 'hair_L_1', drive: 'hair_L_1', frame: null, k: 15, c: 5, gain: 1.8, max: 0.22, lp: 0.5 },
  { bone: 'hair_L_2', drive: 'hair_L_2', frame: null, k: 15, c: 5, gain: 1.8, max: 0.22, lp: 0.5 },
  { bone: 'hair_L_3', drive: 'hair_L_3', frame: null, k: 15, c: 5, gain: 1.8, max: 0.22, lp: 0.5 },
  { bone: 'hair_R_1', drive: 'hair_R_1', frame: null, k: 15, c: 5, gain: 1.8, max: 0.22, lp: 0.5 },
  { bone: 'hair_R_2', drive: 'hair_R_2', frame: null, k: 15, c: 5, gain: 1.8, max: 0.22, lp: 0.5 },
  { bone: 'hair_R_3', drive: 'hair_R_3', frame: null, k: 15, c: 5, gain: 1.8, max: 0.22, lp: 0.5 },
  { bone: 'etip_L', drive: 'ear_L', frame: null, k: 30, c: 4, gain: 1.2, max: 0.15 },
  { bone: 'etip_R', drive: 'ear_R', frame: null, k: 30, c: 4, gain: 1.2, max: 0.15 },
];

const clampTo = (v, m) => Math.max(-m, Math.min(m, v));

/** Muelles sobre los huesos de `model` que existan en `defs` (los que falten se omiten). */
export function createSprings(model, defs = SPRING_DEFS) {
  const head = model.getObjectByName('head');
  const _pos = new THREE.Vector3(), _vel = new THREE.Vector3(), _acc = new THREE.Vector3(), _q = new THREE.Quaternion();
  const _dq = new THREE.Quaternion(), _e = new THREE.Euler();
  const springs = defs.map((d) => {
    const b = model.getObjectByName(d.bone), drv = model.getObjectByName(d.drive);
    if (!b || !drv) return null;
    return { ...d, b, drv, mq: b.quaternion.clone(), prevPos: new THREE.Vector3(), prevVel: new THREE.Vector3(), primed: false,
             ax: 0, az: 0, vx: 0, vz: 0, fx: 0, fz: 0 };
  }).filter(Boolean);

  function samplePosition(s, out) {
    s.drv.getWorldPosition(out);
    if (s.frame === 'head' && head) head.worldToLocal(out);
    return out;
  }

  return {
    /** Huesos con muelle (unicos). */
    bones: [...new Set(springs.map((s) => s.b))],
    /** Antes de mixer.update: cada hueso vuelve a lo que el mixer escribio el cuadro anterior, sin el muelle encima. */
    restore() { for (const s of springs) s.b.quaternion.copy(s.mq); },
    /** Despues de mixer.update: se guarda lo que escribio el mixer. */
    save() { for (const s of springs) s.mq.copy(s.b.quaternion); },
    /** Avanza los muelles y suma su giro a los huesos. gain escala la respuesta (1 = la de la tabla). */
    update(dt, gain = 1) {
      const h = Math.min(Math.max(dt, 1 / 120), 1 / 30);
      for (const s of springs) {
        samplePosition(s, _pos);
        if (!s.primed) { s.prevPos.copy(_pos); s.primed = true; }
        _vel.copy(_pos).sub(s.prevPos).divideScalar(h);
        _acc.copy(_vel).sub(s.prevVel).divideScalar(h);
        s.prevPos.copy(_pos); s.prevVel.copy(_vel);
        s.b.getWorldQuaternion(_q).invert();
        _acc.applyQuaternion(_q);   // la aceleracion vista desde el hueso
        let inX = _acc.x, inZ = _acc.z;
        if (s.lp) {                 // paso bajo opcional sobre el conductor (ver SPRING_DEFS)
          const a = 1 - Math.exp(-h * 2 * Math.PI * s.lp);
          s.fx += (_acc.x - s.fx) * a; s.fz += (_acc.z - s.fz) * a;
          inX = s.fx; inZ = s.fz;
        }
        const g = s.gain * gain;
        const tx = -inZ * g, tz = inX * g;
        s.vx += (-s.k * (s.ax - tx) - s.c * s.vx) * h; s.ax += s.vx * h;
        s.vz += (-s.k * (s.az - tz) - s.c * s.vz) * h; s.az += s.vz * h;
        s.ax = clampTo(s.ax, s.max); s.az = clampTo(s.az, s.max);
        _dq.setFromEuler(_e.set(s.ax, 0, s.az));
        s.b.quaternion.multiply(_dq);
      }
    },
    /** Apaga los muelles: estado a cero y sin memoria del conductor (al reactivarse no dan un salto). */
    reset() { for (const s of springs) { s.ax = s.az = s.vx = s.vz = s.fx = s.fz = 0; s.prevVel.set(0, 0, 0); s.primed = false; } },
  };
}

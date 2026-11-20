// simi-lod.js: decimacion de Simi (prueba apagable: avatarLod en ui-mode.js, 1 = modelo completo por defecto).
// Reduce la cantidad de triangulos de cada malla a una fraccion del original (0.5, 0.3, 0.1) con meshoptimizer. Solo cambia el
// INDICE (que triangulos se dibujan): los vertices quedan igual, asi que huesos, pesos, morph targets, normales, UV y colores
// siguen intactos y las animaciones funcionan igual. Lo usan simi-lite.js (loadSimi con lod < 1) y la vista previa
// lod-preview.html.
import * as THREE from 'three';

const MESHOPT = 'https://unpkg.com/meshoptimizer@0.22.0/meshopt_simplifier.module.js';
export const LOD_LEVELS = [1, 0.5, 0.3, 0.1];
// errores relativos (al tamano de la malla) que se prueban en orden hasta llegar a la fraccion pedida: primero el menor (mejor
// forma); si con ese el simplificador se detiene antes, se le permite un poco mas
const ERRORS = [0.01, 0.03, 0.08, 0.2, 1];

let simplifierP = null;
const simplifier = () => (simplifierP ||= import(MESHOPT).then(async (m) => { await m.MeshoptSimplifier.ready; return m.MeshoptSimplifier; }));

/** Triangulos (indices / 3) que pide la fraccion `ratio` de `count` indices, multiplo de 3 y al menos uno. */
export const targetIndexCount = (count, ratio) => Math.max(3, Math.floor((count * ratio) / 3) * 3);

/** Prepara en sitio varios niveles de decimacion de todas las mallas de `root` y devuelve un control para cambiar entre ellos:
 *  { set(ratio), current, tris: { [ratio]: triangulos }, ms }. ratio 1 (el original) siempre existe. Cada nivel es solo otro
 *  INDICE sobre los mismos vertices, asi que cambiar de nivel es cambiar un puntero: no recompila shaders ni recalcula nada (la
 *  primera vez que se dibuja un nivel se sube su indice a la GPU, unos KB; home.js los dibuja todos al arrancar). */
export async function buildLods(root, ratios) {
  const t0 = performance.now();
  const S = await simplifier();
  const geos = new Map();   // geometria -> { 1: indice original, [ratio]: indice decimado }
  root.traverse((o) => { if (o.isMesh && o.geometry?.attributes.position && !geos.has(o.geometry)) geos.set(o.geometry, null); });
  const tris = { 1: 0 };
  for (const geo of geos.keys()) {
    const pos = geo.attributes.position, n = pos.count;
    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { positions[i * 3] = pos.getX(i); positions[i * 3 + 1] = pos.getY(i); positions[i * 3 + 2] = pos.getZ(i); }
    const indices = geo.index ? Uint32Array.from(geo.index.array) : Uint32Array.from({ length: n }, (_, i) => i);
    const levels = { 1: geo.index || new THREE.BufferAttribute(indices, 1) };
    tris[1] += indices.length / 3;
    for (const ratio of ratios) {
      if (!(ratio < 1)) continue;
      const target = targetIndexCount(indices.length, ratio);
      let best = indices;
      for (const err of ERRORS) {
        const [out] = S.simplify(indices, positions, 3, target, err, []);
        best = out;
        if (out.length <= target * 1.1) break;   // llego (con 10 % de holgura): no se permite mas error
      }
      levels[ratio] = new THREE.BufferAttribute(best, 1);
      tris[ratio] = (tris[ratio] || 0) + best.length / 3;
    }
    geo.clearGroups();
    geos.set(geo, levels);
  }
  const ctl = {
    current: 1, tris, ms: performance.now() - t0,
    set(ratio) {
      if (ratio === ctl.current) return;
      for (const [geo, levels] of geos) geo.setIndex(levels[ratio] || levels[1]);
      ctl.current = ratio;
    },
  };
  return ctl;
}

/** Decima en sitio todas las mallas de `root` a `ratio` de sus triangulos (un solo nivel fijo). Devuelve { before, after, ms }. */
export async function decimate(root, ratio) {
  if (!(ratio < 1)) return { before: 0, after: 0, ms: 0 };
  const ctl = await buildLods(root, [ratio]);
  ctl.set(ratio);
  return { before: ctl.tris[1], after: ctl.tris[ratio], ms: ctl.ms };
}

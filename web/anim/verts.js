// Edicion de vertices al estilo Blender: seleccion (clic, caja, pincel), edicion proporcional (tecla O), G/S/R con falloff,
// pinceles de mover, suavizar e inflar, simetria X y edicion numerica de un vertice.
//
// Los vertices que estan en el mismo sitio (costuras de UV, borde entre primitivas) se sueldan en un "grupo" y se mueven juntos.
// Cada capa de forma guarda un desplazamiento por grupo en el espacio de reposo (como una shape key); la malla que se ve es
//   reposo + suma de (peso de cada capa x su desplazamiento)
// y los huesos la deforman despues, igual que con las shape keys del GLB. Se edita sobre la pose que se ve: el movimiento en
// pantalla se pasa al espacio de reposo con la inversa de la matriz de skinning de cada vertice.
import * as THREE from 'three';
import { setGroupCount } from './core.js';

export const FALLOFFS = { smooth: 'Suave', sphere: 'Esfera', root: 'Raíz', linear: 'Lineal', sharp: 'Punta', const: 'Constante' };
export function falloff(type, x) {
  if (x >= 1) return 0;
  const u = 1 - Math.max(0, x);
  switch (type) {
    case 'sphere': return Math.sqrt(Math.max(0, 1 - x * x));
    case 'root': return Math.sqrt(u);
    case 'linear': return u;
    case 'sharp': return u * u;
    case 'const': return 1;
    default: return u * u * (3 - 2 * u);
  }
}

const KEYQ = 2e4;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3();
const _m4 = new THREE.Matrix4(), _acc = new THREE.Matrix4(), _m3 = new THREE.Matrix3();

export class VertexSystem {
  constructor() {
    this.meshes = [];
    this.G = 0;
    this.rev = 0;                  // sube con cada cambio de un desplazamiento (la malla se reconstruye)
    this.mirrorX = false;
    this.sel = null;
    this.op = null;
    this.preview = null;           // pesos de la edicion proporcional que se dibujan (Float32Array por grupo)
    this._sig = '';
  }

  // ---- construccion ----
  build(model) {
    const meshes = [];
    model.traverse((o) => { if (o.isSkinnedMesh && !o.userData.wireTwin && o.geometry.attributes.skinIndex) meshes.push(o); });
    this.meshes = meshes.map((mesh, i) => {
      const g = mesh.geometry;
      return { mesh, name: mesh.name || 'malla' + i, edit: /^(cabeza_3|boca_interior|cejas_|nariz)/.test(mesh.name), orig: g.attributes.position.array.slice(), origN: g.attributes.normal ? g.attributes.normal.array.slice() : null, gOf: null };
    });
    const keyOf = new Map(), reps = [], members = [];
    this.meshes.forEach((M, mi) => {
      const pos = M.mesh.geometry.attributes.position;
      M.gOf = new Int32Array(pos.count);
      for (let vi = 0; vi < pos.count; vi++) {
        const k = Math.round(pos.getX(vi) * KEYQ) + ',' + Math.round(pos.getY(vi) * KEYQ) + ',' + Math.round(pos.getZ(vi) * KEYQ);
        let g = keyOf.get(k);
        if (g === undefined) { g = reps.length; keyOf.set(k, g); reps.push([mi, vi]); members.push([]); }
        M.gOf[vi] = g; members[g].push(mi, vi);
      }
    });
    const G = reps.length;
    this.G = G; setGroupCount(G);
    this.gMesh = Int32Array.from(reps, (r) => r[0]);
    this.gVert = Int32Array.from(reps, (r) => r[1]);
    this.members = members.map((m) => Int32Array.from(m));
    this.base = new Float32Array(G * 3);
    for (let g = 0; g < G; g++) {
      const p = this.meshes[this.gMesh[g]].mesh.geometry.attributes.position;
      this.base[3 * g] = this.meshes[this.gMesh[g]].orig[3 * this.gVert[g]];
      this.base[3 * g + 1] = this.meshes[this.gMesh[g]].orig[3 * this.gVert[g] + 1];
      this.base[3 * g + 2] = this.meshes[this.gMesh[g]].orig[3 * this.gVert[g] + 2];
      void p;
    }
    // triangulos y adyacencia entre grupos
    const tris = [], triMesh = [], adj = Array.from({ length: G }, () => new Set());
    this.meshes.forEach((M, mi) => {
      const g = M.mesh.geometry, idx = g.index, n = idx ? idx.count : g.attributes.position.count;
      for (let t = 0; t + 2 < n; t += 3) {
        const a = M.gOf[idx ? idx.getX(t) : t], b = M.gOf[idx ? idx.getX(t + 1) : t + 1], c = M.gOf[idx ? idx.getX(t + 2) : t + 2];
        if (a === b || b === c || a === c) continue;
        tris.push(a, b, c); triMesh.push(mi);
        adj[a].add(b); adj[a].add(c); adj[b].add(a); adj[b].add(c); adj[c].add(a); adj[c].add(b);
      }
    });
    this.tris = Int32Array.from(tris); this.triMesh = Uint8Array.from(triMesh);
    this.adj = adj.map((s) => Int32Array.from(s));
    // simetria en X: el grupo cuya posicion es la reflejada
    const rk = (x, y, z) => Math.round(x * KEYQ) + ',' + Math.round(y * KEYQ) + ',' + Math.round(z * KEYQ);
    const byPos = new Map();
    for (let g = 0; g < G; g++) byPos.set(rk(this.base[3 * g], this.base[3 * g + 1], this.base[3 * g + 2]), g);
    this.mirror = new Int32Array(G).fill(-1);
    for (let g = 0; g < G; g++) {
      const m = byPos.get(rk(-this.base[3 * g] + 0, this.base[3 * g + 1], this.base[3 * g + 2]));
      if (m !== undefined) this.mirror[g] = m;
    }
    this.sel = new Uint8Array(G);
    this.posed = new Float32Array(G * 3);
    this.pnrm = new Float32Array(G * 3);
    this.scr = new Float32Array(G * 2);
    this.zv = new Float32Array(G);
    this.vis = new Uint8Array(G);
    this.gHidden = new Uint8Array(G);
    this._aff = new Uint8Array(G);
    this._tot = new Float32Array(G * 3);
    this.buildOverlay(model);
  }

  buildOverlay(model) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.G * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.G * 3), 3));
    const mat = new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true, toneMapped: false });
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n gl_Position.z -= 0.0015 * gl_Position.w;'); };
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false; this.points.visible = false; this.points.renderOrder = 10;
    this.pointsMat = mat;
    // malla (triangulos) que sigue la pose, como en index.html
    this.wireMat = new THREE.MeshBasicMaterial({ color: 0x1d1f22, wireframe: true, transparent: true, opacity: 0.22, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.twins = [];
    for (const M of this.meshes) {
      const m = M.mesh, t = new THREE.SkinnedMesh(m.geometry, this.wireMat);
      t.morphTargetInfluences = m.morphTargetInfluences; t.morphTargetDictionary = m.morphTargetDictionary;
      t.bind(m.skeleton, m.bindMatrix); t.frustumCulled = false; t.userData.wireTwin = true; t.visible = false;
      m.parent.add(t); this.twins.push({ t, m });
    }
    void model;
  }

  setWire(on) { this.wireOn = on; }
  syncWire() { this.twins.forEach((w, i) => { w.t.visible = !!this.wireOn && w.m.visible && this.meshes[i].edit; }); }
  setEdit(name, on) {
    for (const M of this.meshes) if (M.name === name) M.edit = on;
    if (this.sel) for (let g = 0; g < this.G; g++) if (!this.meshes[this.gMesh[g]].edit) this.sel[g] = 0;
  }
  setXray(on) { this.pointsMat.depthTest = !on; this.xray = on; this.pointsMat.needsUpdate = true; }

  // ---- mezcla de capas ----
  // shapes: capas del proyecto; weightOf(shape) -> peso. Escribe la malla de reposo editada en cada geometria.
  apply(shapes, weightOf, force) {
    let sig = this.rev + '#';
    const act = [];
    for (const s of shapes) { const w = s.mute ? 0 : weightOf(s); if (w) { act.push([s, w]); sig += s.id + ':' + w.toFixed(4) + '|'; } }
    if (!force && sig === this._sig) return false;
    this._sig = sig;
    const G = this.G, T = this._tot;
    T.fill(0);
    for (const [s, w] of act) { const d = s.delta; for (let i = 0; i < G * 3; i++) T[i] += d[i] * w; }
    const aff = this._aff, prev = aff.slice();
    aff.fill(0);
    for (let g = 0; g < G; g++) if (T[3 * g] || T[3 * g + 1] || T[3 * g + 2]) aff[g] = 1;
    for (let g = 0; g < G; g++) if (aff[g] === 1) for (const n of this.adj[g]) if (!aff[n]) aff[n] = 2;
    for (const M of this.meshes) {
      const pos = M.mesh.geometry.attributes.position, a = pos.array;
      for (let vi = 0; vi < pos.count; vi++) {
        const g = M.gOf[vi];
        a[3 * vi] = M.orig[3 * vi] + T[3 * g]; a[3 * vi + 1] = M.orig[3 * vi + 1] + T[3 * g + 1]; a[3 * vi + 2] = M.orig[3 * vi + 2] + T[3 * g + 2];
      }
      pos.needsUpdate = true;
    }
    // normales: las zonas tocadas se recalculan (suma de caras en cada grupo); el resto conserva las del modelo
    const N = new Float32Array(G * 3);
    for (let t = 0; t < this.tris.length; t += 3) {
      const a = this.tris[t], b = this.tris[t + 1], c = this.tris[t + 2];
      if (!aff[a] && !aff[b] && !aff[c]) continue;
      const pa = this.base, ax = pa[3 * a] + T[3 * a], ay = pa[3 * a + 1] + T[3 * a + 1], az = pa[3 * a + 2] + T[3 * a + 2];
      const ux = pa[3 * b] + T[3 * b] - ax, uy = pa[3 * b + 1] + T[3 * b + 1] - ay, uz = pa[3 * b + 2] + T[3 * b + 2] - az;
      const vx = pa[3 * c] + T[3 * c] - ax, vy = pa[3 * c + 1] + T[3 * c + 1] - ay, vz = pa[3 * c + 2] + T[3 * c + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const g of [a, b, c]) { N[3 * g] += nx; N[3 * g + 1] += ny; N[3 * g + 2] += nz; }
    }
    for (let g = 0; g < G; g++) {
      if (!aff[g] && !prev[g]) continue;
      const mem = this.members[g];
      for (let k = 0; k < mem.length; k += 2) {
        const M = this.meshes[mem[k]], na = M.mesh.geometry.attributes.normal;
        if (!na) continue;
        const vi = mem[k + 1];
        if (aff[g]) {
          const l = Math.hypot(N[3 * g], N[3 * g + 1], N[3 * g + 2]) || 1;
          na.setXYZ(vi, N[3 * g] / l, N[3 * g + 1] / l, N[3 * g + 2] / l);
        } else if (M.origN) na.setXYZ(vi, M.origN[3 * vi], M.origN[3 * vi + 1], M.origN[3 * vi + 2]);
        na.needsUpdate = true;
      }
    }
    return true;
  }
  bump() { this.rev++; }

  // ---- pose que se ve ----
  refreshPosed(camera, W, H) {
    const G = this.G, posed = this.posed;
    for (let g = 0; g < G; g++) {
      const M = this.meshes[this.gMesh[g]], m = M.mesh, vi = this.gVert[g];
      this.gHidden[g] = m.visible && M.edit ? 0 : 1;   // no se usa: malla oculta o no editable
      _v.fromBufferAttribute(m.geometry.attributes.position, vi);
      const mph = m.geometry.morphAttributes.position;
      if (mph && m.morphTargetInfluences) {
        for (let k = 0; k < mph.length; k++) {
          const inf = m.morphTargetInfluences[k];
          if (inf) { _v.x += inf * mph[k].getX(vi); _v.y += inf * mph[k].getY(vi); _v.z += inf * mph[k].getZ(vi); }
        }
      }
      m.applyBoneTransform(vi, _v);
      _v.applyMatrix4(m.matrixWorld);
      posed[3 * g] = _v.x; posed[3 * g + 1] = _v.y; posed[3 * g + 2] = _v.z;
    }
    // normales de la pose (suma de caras) y pantalla
    this.pnrm.fill(0);
    for (let t = 0; t < this.tris.length; t += 3) {
      const a = this.tris[t], b = this.tris[t + 1], c = this.tris[t + 2];
      const ux = posed[3 * b] - posed[3 * a], uy = posed[3 * b + 1] - posed[3 * a + 1], uz = posed[3 * b + 2] - posed[3 * a + 2];
      const vx = posed[3 * c] - posed[3 * a], vy = posed[3 * c + 1] - posed[3 * a + 1], vz = posed[3 * c + 2] - posed[3 * a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const g of [a, b, c]) { this.pnrm[3 * g] += nx; this.pnrm[3 * g + 1] += ny; this.pnrm[3 * g + 2] += nz; }
    }
    for (let g = 0; g < G; g++) {
      const l = Math.hypot(this.pnrm[3 * g], this.pnrm[3 * g + 1], this.pnrm[3 * g + 2]) || 1;
      this.pnrm[3 * g] /= l; this.pnrm[3 * g + 1] /= l; this.pnrm[3 * g + 2] /= l;
    }
    camera.updateMatrixWorld();
    const e = camera.matrixWorldInverse.elements;
    for (let g = 0; g < G; g++) {
      _v.set(posed[3 * g], posed[3 * g + 1], posed[3 * g + 2]).project(camera);
      this.scr[2 * g] = (_v.x * 0.5 + 0.5) * W; this.scr[2 * g + 1] = (0.5 - _v.y * 0.5) * H;
      this.zv[g] = -(e[2] * posed[3 * g] + e[6] * posed[3 * g + 1] + e[10] * posed[3 * g + 2] + e[14]);
    }
  }

  // Visibilidad por z-buffer de software: rasteriza los triangulos visibles a baja resolucion y compara la profundidad de cada vertice.
  computeVisible(camera, W, H) {
    const w = 256, h = Math.max(8, Math.round(w * H / W)), buf = new Float32Array(w * h);
    const sx = w / W, sy = h / H, scr = this.scr, zv = this.zv;
    for (let t = 0; t < this.tris.length; t += 3) {
      if (!this.meshes[this.triMesh[t / 3]].mesh.visible) continue;
      const a = this.tris[t], b = this.tris[t + 1], c = this.tris[t + 2];
      if (zv[a] <= 0 || zv[b] <= 0 || zv[c] <= 0) continue;
      const ax = scr[2 * a] * sx, ay = scr[2 * a + 1] * sy, bx = scr[2 * b] * sx, by = scr[2 * b + 1] * sy, cx = scr[2 * c] * sx, cy = scr[2 * c + 1] * sy;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      const ia = 1 / zv[a], ib = 1 / zv[b], ic = 1 / zv[c];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const l0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const l1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const l2 = 1 - l0 - l1;
        if (l0 < -0.02 || l1 < -0.02 || l2 < -0.02) continue;
        const iz = l0 * ia + l1 * ib + l2 * ic;
        if (iz > buf[y * w + x]) buf[y * w + x] = iz;
      }
    }
    for (let g = 0; g < this.G; g++) {
      const px = Math.round(scr[2 * g] * sx), py = Math.round(scr[2 * g + 1] * sy);
      let best = 0;
      if (zv[g] > 0 && !this.gHidden[g] && px >= 0 && py >= 0 && px < w && py < h) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = px + dx, y = py + dy;
          if (x >= 0 && y >= 0 && x < w && y < h && buf[y * w + x] > best) best = buf[y * w + x];
        }
        this.vis[g] = (1 / zv[g]) >= best * 0.985 ? 1 : 0;
      } else this.vis[g] = 0;
    }
  }

  // ---- seleccion ----
  clearSel() { this.sel.fill(0); }
  selectAll() { for (let g = 0; g < this.G; g++) this.sel[g] = this.gHidden[g] ? 0 : 1; }
  invertSel() { for (let g = 0; g < this.G; g++) this.sel[g] = this.gHidden[g] ? 0 : 1 - this.sel[g]; }
  selCount() { let n = 0; for (let g = 0; g < this.G; g++) n += this.sel[g]; return n; }
  selList() { const l = []; for (let g = 0; g < this.G; g++) if (this.sel[g]) l.push(g); return l; }
  grow() { const add = []; for (let g = 0; g < this.G; g++) if (this.sel[g]) for (const n of this.adj[g]) if (!this.sel[n] && !this.gHidden[n]) add.push(n); for (const n of add) this.sel[n] = 1; }
  shrink() { const rm = []; for (let g = 0; g < this.G; g++) if (this.sel[g]) for (const n of this.adj[g]) if (!this.sel[n]) { rm.push(g); break; } for (const g of rm) this.sel[g] = 0; }
  // grupo visible mas cercano al puntero (px) dentro de maxPx; -1 si no hay
  nearest(x, y, maxPx = 14, xray = false) {
    let best = -1, bd = maxPx * maxPx;
    for (let g = 0; g < this.G; g++) {
      if (this.gHidden[g] || (!xray && !this.vis[g])) continue;
      const dx = this.scr[2 * g] - x, dy = this.scr[2 * g + 1] - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }
  box(x0, y0, x1, y1, mode, xray) {   // mode: 'set' | 'add' | 'sub'
    const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
    if (mode === 'set') this.sel.fill(0);
    for (let g = 0; g < this.G; g++) {
      if (this.gHidden[g] || (!xray && !this.vis[g])) continue;
      const x = this.scr[2 * g], y = this.scr[2 * g + 1];
      if (x >= lx && x <= hx && y >= ly && y <= hy) this.sel[g] = mode === 'sub' ? 0 : 1;
    }
  }
  circle(x, y, r, remove, xray) {
    const r2 = r * r;
    for (let g = 0; g < this.G; g++) {
      if (this.gHidden[g] || (!xray && !this.vis[g])) continue;
      const dx = this.scr[2 * g] - x, dy = this.scr[2 * g + 1] - y;
      if (dx * dx + dy * dy <= r2) this.sel[g] = remove ? 0 : 1;
    }
  }
  centroid(list) {
    const c = new THREE.Vector3();
    for (const g of list) c.add(_v.set(this.posed[3 * g], this.posed[3 * g + 1], this.posed[3 * g + 2]));
    return list.length ? c.multiplyScalar(1 / list.length) : c;
  }

  // ---- conversion de un desplazamiento en pantalla (mundo) al espacio de reposo del grupo ----
  // T = (matrixWorld * bindInverse * sum(w * boneMatrix) * bind)^-1, su parte lineal 3x3
  _toRest(g, out) {
    const M = this.meshes[this.gMesh[g]].mesh, vi = this.gVert[g], geo = M.geometry;
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, sk = M.skeleton;
    _acc.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(vi, k);
      if (!w) continue;
      const bi = si.getComponent(vi, k);
      _m4.multiplyMatrices(sk.bones[bi].matrixWorld, sk.boneInverses[bi]);
      for (let e = 0; e < 16; e++) _acc.elements[e] += _m4.elements[e] * w;
    }
    _m4.multiplyMatrices(M.bindMatrixInverse, _acc).multiply(M.bindMatrix);
    _m4.premultiply(M.matrixWorld);
    _m3.setFromMatrix4(_m4);
    if (Math.abs(_m3.determinant()) < 1e-9) { _m3.identity(); }
    _m3.invert();
    out.copy(_m3);
    return out;
  }

  // ---- operaciones modales (G, S, R) y gizmo ----
  // pesos de edicion proporcional: 1 en lo seleccionado, falloff(distancia al seleccionado mas cercano / radio) en el resto
  weightsFromSelection(list, { proportional, radius, type }) {
    const w = new Float32Array(this.G);
    for (const g of list) w[g] = 1;
    if (!proportional || !list.length) return w;
    const pts = list.length > 400 ? list.filter((_, i) => i % Math.ceil(list.length / 400) === 0) : list;
    const r2 = radius * radius, P = this.posed;
    for (let g = 0; g < this.G; g++) {
      if (w[g] || this.gHidden[g]) continue;
      let best = Infinity;
      for (const s of pts) {
        const dx = P[3 * g] - P[3 * s], dy = P[3 * g + 1] - P[3 * s + 1], dz = P[3 * g + 2] - P[3 * s + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      if (best < r2) w[g] = falloff(type, Math.sqrt(best) / radius);
    }
    return w;
  }
  weightsFromPoint(point, radius, type, facing) {
    const w = new Float32Array(this.G), P = this.posed;
    for (let g = 0; g < this.G; g++) {
      if (this.gHidden[g] || !this.vis[g]) continue;
      const d = Math.hypot(P[3 * g] - point.x, P[3 * g + 1] - point.y, P[3 * g + 2] - point.z);
      if (d >= radius) continue;
      if (facing && this.pnrm[3 * g] * facing.x + this.pnrm[3 * g + 1] * facing.y + this.pnrm[3 * g + 2] * facing.z < 0.1) continue;
      w[g] = falloff(type, d / radius);
    }
    return w;
  }

  beginOp(kind, shape, weights, pivot) {
    const idx = [];
    for (let g = 0; g < this.G; g++) if (weights[g] > 1e-4) idx.push(g);
    if (!idx.length) return false;
    const T = new Float32Array(idx.length * 9), tmp = new THREE.Matrix3();
    idx.forEach((g, i) => { this._toRest(g, tmp); T.set(tmp.elements, i * 9); });
    this.op = { kind, shape, idx, w: idx.map((g) => weights[g]), T, d0: shape.delta.slice(), start: idx.map((g) => new THREE.Vector3(this.posed[3 * g], this.posed[3 * g + 1], this.posed[3 * g + 2])), pivot: pivot ? pivot.clone() : null };
    this.preview = weights;
    return true;
  }
  _setDelta(shape, g, dx, dy, dz, d0) {
    const d = shape.delta;
    if (this.mirrorX && this.mirror[g] === g) dx = 0;
    d[3 * g] = d0[3 * g] + dx; d[3 * g + 1] = d0[3 * g + 1] + dy; d[3 * g + 2] = d0[3 * g + 2] + dz;
    if (this.mirrorX) {
      const m = this.mirror[g];
      if (m >= 0 && m !== g) { d[3 * m] = d0[3 * m] - dx; d[3 * m + 1] = d0[3 * m + 1] + dy; d[3 * m + 2] = d0[3 * m + 2] + dz; }
    }
  }
  // targets: funcion (i, start, w) -> Vector3 con la posicion final en el mundo
  _applyTargets(fn) {
    const op = this.op;
    if (!op) return;
    const e = new THREE.Matrix3();
    op.idx.forEach((g, i) => {
      const tgt = fn(i, op.start[i], op.w[i]);
      _w.copy(tgt).sub(op.start[i]);
      e.fromArray(op.T, i * 9);
      _n.copy(_w).applyMatrix3(e);
      this._setDelta(op.shape, g, _n.x, _n.y, _n.z, op.d0);
    });
    this.rev++;
  }
  move(vec, axisMask) {
    const v = vec.clone();
    if (axisMask) { v.x *= axisMask[0]; v.y *= axisMask[1]; v.z *= axisMask[2]; }
    this._applyTargets((i, s, w) => _w.copy(s).addScaledVector(v, w).clone());
  }
  scale(factor, axisMask) {
    const p = this.op.pivot, m = axisMask || [1, 1, 1];
    this._applyTargets((i, s, w) => {
      const f = 1 + (factor - 1) * w;
      return new THREE.Vector3(p.x + (s.x - p.x) * (m[0] ? f : 1), p.y + (s.y - p.y) * (m[1] ? f : 1), p.z + (s.z - p.z) * (m[2] ? f : 1));
    });
  }
  rotate(angle, axis) {
    const p = this.op.pivot, q = new THREE.Quaternion();
    this._applyTargets((i, s, w) => {
      q.setFromAxisAngle(axis, angle * w);
      return _v.copy(s).sub(p).applyQuaternion(q).add(p).clone();
    });
  }
  endOp(cancel) {
    const op = this.op;
    if (op && cancel) { op.shape.delta.set(op.d0); this.rev++; }
    this.op = null; this.preview = null;
    return !!op && !cancel;
  }

  // paso de pincel de suavizar / inflar: se aplica sobre la pose actual de cada grupo (hay que llamar a refreshPosed entre pasos)
  brushStep(tool, shape, weights, strength, invert) {
    const idx = [];
    for (let g = 0; g < this.G; g++) if (weights[g] > 1e-4) idx.push(g);
    if (!idx.length) return 0;
    const P = this.posed, tmp = new THREE.Matrix3();
    const moves = idx.map((g) => {
      const w = weights[g] * strength;
      if (tool === 'smooth') {
        const nb = this.adj[g]; if (!nb.length) return null;
        let ax = 0, ay = 0, az = 0;
        for (const n of nb) { ax += P[3 * n]; ay += P[3 * n + 1]; az += P[3 * n + 2]; }
        ax /= nb.length; ay /= nb.length; az /= nb.length;
        return [(ax - P[3 * g]) * w * 0.6, (ay - P[3 * g + 1]) * w * 0.6, (az - P[3 * g + 2]) * w * 0.6];
      }
      const s = w * (invert ? -1 : 1) * 0.004;
      return [this.pnrm[3 * g] * s, this.pnrm[3 * g + 1] * s, this.pnrm[3 * g + 2] * s];
    });
    idx.forEach((g, i) => {
      const mv = moves[i]; if (!mv) return;
      this._toRest(g, tmp);
      _n.set(mv[0], mv[1], mv[2]).applyMatrix3(tmp);
      this._addDelta(shape, g, _n.x, _n.y, _n.z);
    });
    this.rev++;
    return idx.length;
  }
  // suma al desplazamiento actual (los pasos de pincel son incrementales)
  _addDelta(shape, g, dx, dy, dz) {
    const d = shape.delta;
    if (this.mirrorX && this.mirror[g] === g) dx = 0;
    d[3 * g] += dx; d[3 * g + 1] += dy; d[3 * g + 2] += dz;
    const m = this.mirror[g];
    if (this.mirrorX && m >= 0 && m !== g) { d[3 * m] -= dx; d[3 * m + 1] += dy; d[3 * m + 2] += dz; }
  }
  smoothSelected(shape, iters = 1, strength = 0.5) {
    const w = new Float32Array(this.G);
    for (const g of this.selList()) w[g] = 1;
    for (let i = 0; i < iters; i++) {
      if (this.refreshPosedHook) this.refreshPosedHook();
      this.brushStep('smooth', shape, w, strength, false);
    }
  }

  // ---- un vertice a la vez ----
  single() { const l = this.selList(); return l.length === 1 ? l[0] : -1; }
  getDelta(shape, g) { return [shape.delta[3 * g], shape.delta[3 * g + 1], shape.delta[3 * g + 2]]; }
  setDelta(shape, g, x, y, z) { const d = shape.delta; d[3 * g] = x; d[3 * g + 1] = y; d[3 * g + 2] = z; if (this.mirrorX) { const m = this.mirror[g]; if (m >= 0 && m !== g) { d[3 * m] = -x; d[3 * m + 1] = y; d[3 * m + 2] = z; } } this.rev++; }
  resetSelection(shape) {
    for (const g of this.selList()) { shape.delta[3 * g] = shape.delta[3 * g + 1] = shape.delta[3 * g + 2] = 0; const m = this.mirror[g]; if (this.mirrorX && m >= 0) { shape.delta[3 * m] = shape.delta[3 * m + 1] = shape.delta[3 * m + 2] = 0; } }
    this.rev++;
  }

  // ---- dibujo de los puntos ----
  updatePoints(show) {
    this.points.visible = show;
    if (!show) return;
    const pos = this.points.geometry.attributes.position, col = this.points.geometry.attributes.color;
    for (let g = 0; g < this.G; g++) {
      if (this.gHidden[g]) { pos.setXYZ(g, 0, -1000, 0); continue; }
      pos.setXYZ(g, this.posed[3 * g], this.posed[3 * g + 1], this.posed[3 * g + 2]);
      const pv = this.preview ? this.preview[g] : 0;
      if (this.sel[g]) col.setXYZ(g, 1, 0.55, 0.1);
      else if (pv > 0) col.setXYZ(g, 0.15 + 0.85 * pv, 0.15 + 0.7 * pv, 0.15 + 0.1 * pv);
      else col.setXYZ(g, 0.16, 0.17, 0.2);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    this.pointsMat.size = this.pointSize || 4;
  }
}

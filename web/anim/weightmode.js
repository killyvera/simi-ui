// Modo de pesos de hueso: un pincel que reparte la influencia de los huesos sobre los vertices de la piel (skinIndex / skinWeight).
// Sumar: el hueso elegido gana influencia en los vertices bajo el pincel. Quitar (Mayus): la pierde. Cada vertice usa hasta 4 huesos
// y sus pesos siempre suman 1. El mapa de calor muestra cuanto pesa el hueso elegido en cada vertice.
// Exportar GLB guarda la malla con los pesos nuevos. Las capas de forma y las expresiones del proyecto no van en ese archivo.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { falloff } from './verts.js';

export function initWeightMode(app) {
  const $ = (id) => document.getElementById(id);
  const { canvas, camera, controls, scene } = app;
  const OWN = THREE.MOUSE;
  const st = { bone: 'brow_L', R: 0.03, strength: 0.25, heat: true };
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const _p = new THREE.Vector3(), _c = new THREE.Color();
  let meshes = [], original = [], total = 0, stroke = null, dirtyHeat = true, heatAcc = 0;
  let points = null, ring = null;

  // ---- construccion ----
  function build() {
    meshes = [];
    app.model.traverse((o) => { if (o.isSkinnedMesh && !o.userData.wireTwin && o.geometry.attributes.skinIndex) meshes.push(o); });
    original = meshes.map((m) => ({ si: m.geometry.attributes.skinIndex.array.slice(), sw: m.geometry.attributes.skinWeight.array.slice() }));
    total = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const names = [...new Set(meshes.flatMap((m) => m.skeleton.bones.map((b) => b.name)))].sort();
    const sel = $('pesoHueso');
    sel.textContent = '';
    for (const n of names) sel.add(new Option(n, n));
    if (names.includes(st.bone)) sel.value = st.bone; else st.bone = names[0];

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(total * 3), 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(total * 3), 3));
    points = new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: true, size: 4, sizeAttenuation: false }));
    points.frustumCulled = false; points.visible = false;
    scene.add(points);
    ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, depthTest: false }));
    ring.renderOrder = 5; ring.visible = false;
    scene.add(ring);
  }

  // posicion del vertice vi de la malla m, ya deformada por los huesos y en el mundo
  function posedWorld(m, vi, out) {
    out.fromBufferAttribute(m.geometry.attributes.position, vi);
    m.applyBoneTransform(vi, out);
    return out.applyMatrix4(m.matrixWorld);
  }

  // ---- pesos ----
  // suma k (negativo: quita) al hueso bi del vertice vi. Si el vertice no usa ese hueso y se suma, ocupa un hueco libre o
  // reemplaza el de menor peso. Los pesos se normalizan para que sumen 1. Devuelve false si no cambia nada.
  function paintVertex(m, vi, bi, k) {
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    const b = [si.getX(vi), si.getY(vi), si.getZ(vi), si.getW(vi)];
    const w = [sw.getX(vi), sw.getY(vi), sw.getZ(vi), sw.getW(vi)];
    let j = b.findIndex((x, t) => x === bi && w[t] > 0);
    if (j >= 0) w[j] = Math.max(0, w[j] + k);
    else if (k > 0) {
      j = w.findIndex((x) => x <= 0);
      if (j < 0) { j = 0; for (let t = 1; t < 4; t++) if (w[t] < w[j]) j = t; }
      b[j] = bi; w[j] = k;
    } else return false;
    const s = w[0] + w[1] + w[2] + w[3];
    if (s <= 1e-6) return false;            // ningun vertice se queda sin hueso
    for (let t = 0; t < 4; t++) w[t] /= s;
    si.setXYZW(vi, b[0], b[1], b[2], b[3]);
    sw.setXYZW(vi, w[0], w[1], w[2], w[3]);
    return true;
  }

  // reparte el pincel en los vertices a menos de R del punto del golpe; remove: quita la influencia
  function paint(hit, remove) {
    const f = remove ? -1 : 1;
    let n = 0;
    for (const m of meshes) {
      const bi = m.skeleton.bones.findIndex((b) => b.name === st.bone);
      if (bi < 0) continue;
      const cnt = m.geometry.attributes.position.count;
      for (let vi = 0; vi < cnt; vi++) {
        posedWorld(m, vi, _p);
        const d = _p.distanceTo(hit.point);
        if (d >= st.R) continue;
        if (paintVertex(m, vi, bi, f * st.strength * falloff('smooth', d / st.R))) n++;
      }
    }
    if (n) {
      dirtyHeat = true;
      for (const m of meshes) { m.geometry.attributes.skinIndex.needsUpdate = true; m.geometry.attributes.skinWeight.needsUpdate = true; }
      $('pesoInfo').textContent = (remove ? 'Quitado de ' : 'Sumado a ') + n + ' vértices (' + st.bone + ').';
    }
    return n;
  }

  function restore() {
    meshes.forEach((m, i) => {
      m.geometry.attributes.skinIndex.array.set(original[i].si);
      m.geometry.attributes.skinWeight.array.set(original[i].sw);
      m.geometry.attributes.skinIndex.needsUpdate = true; m.geometry.attributes.skinWeight.needsUpdate = true;
    });
    dirtyHeat = true;
  }

  // ---- mapa de calor: azul = el hueso no pesa, rojo = pesa casi todo ----
  function heatColor(t) {
    if (t < 0.01) return _c.setRGB(0.25, 0.25, 0.25);
    return _c.setHSL((1 - Math.min(1, t)) * 0.66, 1, 0.5);
  }
  function refreshHeat() {
    const pos = points.geometry.attributes.position, col = points.geometry.attributes.color;
    let o = 0;
    for (const m of meshes) {
      const bi = m.skeleton.bones.findIndex((b) => b.name === st.bone);
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
      const cnt = m.geometry.attributes.position.count;
      for (let vi = 0; vi < cnt; vi++, o++) {
        posedWorld(m, vi, _p);
        pos.setXYZ(o, _p.x, _p.y, _p.z);
        let t = 0;
        if (bi >= 0) for (let k = 0; k < 4; k++) if (si.getComponent(vi, k) === bi) t += sw.getComponent(vi, k);
        const c = heatColor(t);
        col.setXYZ(o, c.r, c.g, c.b);
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  }

  // ---- cursor del pincel ----
  function moveRing(h) {
    if (!h) { ring.visible = false; return; }
    ring.visible = true;
    ring.position.copy(h.point);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.normalW);
    ring.scale.setScalar(st.R);
  }

  // ---- raton ----
  function hitSkin(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const h = raycaster.intersectObjects(meshes.filter((m) => m.visible), false)[0];
    if (!h) return null;
    h.normalW = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    return h;
  }
  function onDown(e) {
    if (app.mode !== 'peso' || e.button !== 0) return;
    const h = hitSkin(e);
    if (!h) return;
    stroke = { remove: e.shiftKey };
    canvas.setPointerCapture(e.pointerId);
    paint(h, stroke.remove);
    moveRing(h);
  }
  function onMove(e) {
    if (app.mode !== 'peso') return;
    const h = hitSkin(e);
    moveRing(h);
    if (stroke && h) paint(h, stroke.remove);
  }
  function onUp(e) {
    if (!stroke) return;
    stroke = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointerleave', () => { if (!stroke) moveRing(null); });

  // ---- exportar: el GLB con los pesos nuevos (sin los huesos de vista de malla) ----
  function exportGLB() {
    const root = app.model;
    const twins = [];
    root.traverse((o) => { if (o.userData.wireTwin && o.parent) twins.push([o, o.parent]); });
    for (const [o] of twins) o.removeFromParent();
    // las mallas con pieza usan huesos proxy (fuera de la escena): el GLB guarda el esqueleto original y luego se vuelve a los proxy
    for (const pz of app.piezas) pz.mesh.skeleton = pz.skelOrig;
    const back = () => { for (const [o, p] of twins) p.add(o); for (const pz of app.piezas) pz.mesh.skeleton = pz.skelProxy; };
    new GLTFExporter().parse(root, (glb) => {
      back();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
      a.download = 'head_rigged_pesos.glb';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      app.say('GLB exportado con los pesos nuevos.');
    }, (err) => { back(); app.say('No se pudo exportar el GLB: ' + err.message); },
    { binary: true, animations: app.clips });
  }

  // ---- panel ----
  $('pesoHueso').onchange = (e) => { st.bone = e.target.value; dirtyHeat = true; };
  $('pesoR').oninput = (e) => { st.R = Number(e.target.value); $('pesoRv').textContent = st.R.toFixed(3); };
  $('pesoS').oninput = (e) => { st.strength = Number(e.target.value); $('pesoSv').textContent = st.strength.toFixed(2); };
  $('pesoHeat').onchange = (e) => { st.heat = e.target.checked; points.visible = st.heat && app.mode === 'peso'; dirtyHeat = true; };
  $('pesoReset').onclick = () => { restore(); $('pesoInfo').textContent = 'Pesos restablecidos a los del GLB cargado.'; };
  $('pesoExport').onclick = exportGLB;

  // ---- ciclo ----
  function enter() {
    app.togglePlay(false);
    controls.mouseButtons = { LEFT: null, MIDDLE: OWN.ROTATE, RIGHT: OWN.PAN };
    points.visible = st.heat; dirtyHeat = true;
    app.say('Modo pesos: pinta sobre la malla para sumar influencia del hueso elegido; Mayús la quita.');
  }
  function leave() {
    stroke = null;
    points.visible = false; moveRing(null);
    controls.mouseButtons = { LEFT: OWN.ROTATE, MIDDLE: OWN.DOLLY, RIGHT: OWN.PAN };
  }
  function frame(dt) {
    if (app.mode !== 'peso') return;
    heatAcc += dt;
    if (st.heat && (dirtyHeat || heatAcc > 0.25)) { heatAcc = 0; dirtyHeat = false; refreshHeat(); }
  }

  build();
  return { enter, leave, frame, restore };
}

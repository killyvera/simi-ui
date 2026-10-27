// Animador de expresiones: linea de tiempo con capas, gizmo de huesos, fotogramas clave, galeria, lipsync y edicion de vertices.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Project, GROUPS, groupOf, ANIMATED, poseOfClip, blendPose, keysFromSpec, newShape } from './anim/core.js';
import { simulate, sampleLip, applyLip, MouthShapes } from './anim/lipsync.js';
import { Timeline } from './anim/timeline.js';
import { VertexSystem } from './anim/verts.js';
import { initVertexMode } from './anim/vertmode.js';
import { initWeightMode } from './anim/weightmode.js';
import { partnerName, sideOf, mirrorPose } from './anim/espejo.js';
import { MOUTH_BONES, GESTURE_BONES, lipChannel, shiftKeys, scaleOpen, smoothKeys, simplifyKeys } from './anim/fx.js';

const $ = (id) => document.getElementById(id);
// ?modelo=head_rigged_nuevo carga web/model/head_rigged_nuevo.glb (para probar un modelo sin reemplazar el oficial)
const _mq = new URLSearchParams(location.search).get('modelo');
const MODEL_URL = 'model/' + (_mq && /^[\w-]+$/.test(_mq) ? _mq : 'head_rigged') + '.glb';
const view = $('view');
const EXPR_KEYS = ['feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino', 'neutro'];
const MOUTH_KEYS = ['boca_o', 'boca_cerrada', 'sonrisa_cerrada', 'boca_larga', 'boca_corta'];
const BASE_LABELS = { feliz: 'Feliz', triste: 'Triste', enojado: 'Enojado', sorpresa: 'Sorpresa', miedo: 'Miedo', asco: 'Asco', pensativo: 'Pensativo', guino: 'Guiño',
  boca_o: 'O chica', boca_cerrada: 'Labios cerrados', sonrisa_cerrada: 'Sonrisa cerrada', boca_larga: 'Boca larga', boca_corta: 'Boca corta', hablar: 'Hablar', idle: 'Reposo con parpadeo' };
const HOME = { pos: new THREE.Vector3(0, 0.75, 2.6), target: new THREE.Vector3(0, 0.45, 0) };
const LIB_KEY = 'simi-animador-galeria';

// ---------- estado compartido ----------
export const app = {
  project: new Project(),
  time: 0, playing: false, mode: 'pose',
  selBones: new Set(), activeBone: null, activeShape: null,
  override: new Map(),          // hueso -> { p, q, s } tocado con el gizmo en este cuadro y sin clave todavia
  rows: [], collapsed: new Set(['pelo', 'orejas']), hidden: new Set(), locked: new Set(), muted: new Set(),
  autoKey: true, anchor: true, onlyKeys: false, chans: { p: true, q: true, s: true }, defaultEase: 'smooth',
  lip: null,                    // vista previa en vivo del lipsync { sim, t0 }
  clipboard: null,
  vs: null, model: null, ready: false,
  onSelect() { onSelectionChanged(); },
  onEdit(label) { commit(label); },
  onScrub() { markDirty(); },
  selectRow(row, e) { selectRow(row, e); },
  insertAt(row, t) { insertAtRow(row, t); },
  setTime(t) { setTime(t); },
};
const say = (t) => { $('status').textContent = t; };
app.say = say;

// ---------- escena (misma camara y luces que index.html) ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
view.prepend(renderer.domElement);
const canvas = renderer.domElement;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
camera.position.copy(HOME.pos);
scene.add(camera);
const controls = new OrbitControls(camera, canvas);
controls.target.copy(HOME.target);
controls.enableDamping = true;
controls.minDistance = 0.25; controls.maxDistance = 6;
controls.update();
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a4c, 1.1));
const keyL = new THREE.DirectionalLight(0xffffff, 1.9); keyL.position.set(-1.2, 1.6, 2.5); camera.add(keyL);
const fillL = new THREE.DirectionalLight(0xffffff, 0.8); fillL.position.set(2, 0.4, 2); camera.add(fillL);
keyL.target.position.copy(HOME.target); fillL.target.position.copy(HOME.target);
scene.add(keyL.target, fillL.target);
function resize() {
  const w = view.clientWidth, h = Math.max(view.clientHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);
resize();
Object.assign(app, { THREE, scene, camera, renderer, canvas, view, controls });

// ---------- modelo ----------
const boneObj = new Map(), restObj = new Map(), rest = new Map(), poses = {};
const baseXf = new Map();       // pose del hueso antes del lipsync en vivo y de las shape keys: de ahi salen las claves
let rig = null, mouth = null, handles = [], handleGroup = new THREE.Group(), showHandles = true;
scene.add(handleGroup);
const _t3 = [0, 0, 0], _t4 = [0, 0, 0, 0];
Object.assign(app, { boneObj, rest, poses });

const SKIN = { piel: 0xf0b48a, cavidad: 0xc85d66, bigote: 0xf4f1ec, cejas: 0xefebe4, ojo: 0x050506, cabello: 0x000000, boca: 0xb4626c, lengua: 0xa04a58 };
function applyMaterials() {
  model_traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const c = SKIN[o.material.name];
    if (c === undefined) return;
    if (o.material.name === 'piel' && !o.geometry.attributes.color) o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count * 3).fill(1), 3));   // el interior de la boca es COLOR_0
    o.material = new THREE.MeshPhysicalMaterial({ name: o.material.name, vertexColors: o.material.name === 'piel', color: c, roughness: o.material.name === 'ojo' ? 0.12 : 0.5, clearcoat: o.material.name === 'piel' ? 0.15 : 0, side: THREE.FrontSide });
  });
}
const model_traverse = (fn) => app.model.traverse(fn);
function weldNormals() {   // las normales de cabeza_3 en el mismo punto se promedian (igual que index.html)
  const sum = new Map(), metas = [];
  model_traverse((o) => { if (o.isMesh && /cabeza_3/.test(o.name) && o.geometry.attributes.normal) metas.push(o); });
  const key = (a, i) => Math.round(a.getX(i) * 20000) + ',' + Math.round(a.getY(i) * 20000) + ',' + Math.round(a.getZ(i) * 20000);
  for (const o of metas) { const p = o.geometry.attributes.position, n = o.geometry.attributes.normal; for (let i = 0; i < p.count; i++) { const k = key(p, i), s = sum.get(k) || [0, 0, 0]; s[0] += n.getX(i); s[1] += n.getY(i); s[2] += n.getZ(i); sum.set(k, s); } }
  for (const o of metas) { const p = o.geometry.attributes.position, n = o.geometry.attributes.normal; for (let i = 0; i < p.count; i++) { const s = sum.get(key(p, i)), l = Math.hypot(s[0], s[1], s[2]) || 1; n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); } n.needsUpdate = true; }
}

new GLTFLoader().load(MODEL_URL, (gltf) => {
  const model = gltf.scene;
  app.model = model;
  scene.add(model);
  model.traverse((o) => {
    if (o.isBone) { boneObj.set(o.name, o); restObj.set(o.name, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }); rest.set(o.name, { p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray() }); baseXf.set(o.name, { p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }); }
    if (o.isMesh && ['cabeza_1', 'cabeza_2'].includes(o.name.replace(/_\d+$/, ''))) o.visible = false;
  });
  for (const clip of gltf.animations) poses[clip.name] = poseOfClip(clip);
  const idle = gltf.animations.find((c) => c.name === 'idle');
  if (idle) {   // cierre del parpadeo: la escala Y minima del ojo en el clip idle, respecto al reposo
    const tr = idle.tracks.find((t) => t.name === 'eye_L.scale');
    if (tr) { let mn = 1; for (let i = 1; i < tr.values.length; i += 3) mn = Math.min(mn, tr.values[i]); poses.__blink = Math.max(0.02, mn / rest.get('eye_L').s[1]); }
  }
  app.clips = gltf.animations;
  applyMaterials(); weldNormals();
  // piezas: cada malla con piel (nariz, ojos, cejas...) tiene un nodo pieza_<nombre> con su pivote en su centro. Sus claves la mueven,
  // giran y escalan como a un objeto. La malla sigue cargando la piel de sus huesos: el cambio del nodo se aplica encima, con una copia
  // del esqueleto cuyos huesos son proxies (ver updatePiezas)
  app.piezas = [];
  model.updateMatrixWorld(true);
  const mallas = [];
  model.traverse((o) => { if (o.isSkinnedMesh && !o.userData.wireTwin && o.visible) mallas.push(o); });
  for (const m of mallas) {
    const nodo = new THREE.Object3D(); nodo.name = 'pieza_' + m.name;
    nodo.position.copy(model.worldToLocal(new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3())));
    model.add(nodo); nodo.updateMatrix();
    const skelOrig = m.skeleton, src = skelOrig.bones.slice(), proxies = src.map((b) => { const q = new THREE.Bone(); q.name = b.name; return q; });
    m.skeleton = new THREE.Skeleton(proxies, skelOrig.boneInverses);
    app.piezas.push({ nodo, mesh: m, rest0: nodo.matrix.clone(), src, proxies, skelOrig, skelProxy: m.skeleton });
    boneObj.set(nodo.name, nodo);
    restObj.set(nodo.name, { p: nodo.position.clone(), q: nodo.quaternion.clone(), s: nodo.scale.clone() });
    rest.set(nodo.name, { p: nodo.position.toArray(), q: nodo.quaternion.toArray(), s: nodo.scale.toArray() });
    baseXf.set(nodo.name, { p: nodo.position.toArray(), q: nodo.quaternion.toArray(), s: nodo.scale.toArray() });
  }
  updatePiezas();   // las matrices de los huesos proxy existen desde ya: las miniaturas se generan antes del primer cuadro
  rig = { bone: (n) => boneObj.get(n), rest: (n) => restObj.get(n), names: [...boneObj.keys()] };
  mouth = new MouthShapes(model, rig);
  app.vs = new VertexSystem();
  app.vs.build(model);
  scene.add(app.vs.points);
  buildHandles();
  app.ready = true;
  app.vm = initVertexMode(app);
  app.wm = initWeightMode(app);
  buildEspejoUI();
  setProject(new Project(), null, true);
  buildGalleries();
  $('topInfo').textContent = boneObj.size + ' huesos · ' + app.vs.G + ' vértices';
  say('Listo. Elige un punto del modelo, mueve el gizmo y pulsa K (o deja la auto-clave) para crear fotogramas.');
}, undefined, (err) => say('No se pudo cargar el modelo (' + err.message + '). Abre la página con: node serve.js'));

// ---------- evaluacion de la pose ----------
function evalPose(prj, t, useOverride = true) {
  for (const [n, b] of boneObj) { const r = restObj.get(n); b.position.copy(r.p); b.quaternion.copy(r.q); b.scale.copy(r.s); }
  for (const n of prj.bones.keys()) {
    const b = boneObj.get(n);
    if (!b || app.muted.has(groupOf(n).id)) continue;
    if (prj.evalChan(n, 'p', t, _t3)) b.position.fromArray(_t3);
    if (prj.evalChan(n, 'q', t, _t4)) b.quaternion.fromArray(_t4);
    if (prj.evalChan(n, 's', t, _t3)) b.scale.fromArray(_t3);
  }
  if (useOverride) for (const [n, o] of app.override) {
    const b = boneObj.get(n); if (!b) continue;
    if (o.p) b.position.fromArray(o.p);
    if (o.q) b.quaternion.fromArray(o.q);
    if (o.s) b.scale.fromArray(o.s);
  }
  for (const n of ['eye_L', 'eye_R']) { const b = boneObj.get(n); if (b) b.scale.y = b.scale.y < 0.55 ? 0.1 : Math.max(1, b.scale.y); }   // ojos: nunca entreabiertos
  for (const [n, b] of boneObj) { const x = baseXf.get(n); b.position.toArray(x.p); b.quaternion.toArray(x.q); b.scale.toArray(x.s); }
}
const weightOf = (s) => (app.mode === 'vert' && s === app.activeShape ? 1 : app.project.shapeWeight(s, app.time));
app.weightOf = weightOf;
// valor de un canal de un hueso en t (claves o reposo), sin tocar el modelo
function valueAt(bone, ch, t) {
  const out = ch === 'q' ? [0, 0, 0, 0] : [0, 0, 0];
  return app.project.evalChan(bone, ch, t, out) ? out : rest.get(bone)[ch].slice();
}
const sameVal = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

// ---------- puntos de los huesos y gizmo ----------
function buildHandles() {
  const geo = new THREE.SphereGeometry(1, 12, 8);
  for (const [name] of boneObj) {
    const g = groupOf(name);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: g.color, depthTest: false, transparent: true, opacity: 0.9, toneMapped: false }));
    m.renderOrder = 30; m.userData.bone = name;
    handleGroup.add(m); handles.push(m);
  }
}
const _hp = new THREE.Vector3();
function updateHandles() {
  const vis = showHandles && app.mode === 'pose';
  handleGroup.visible = vis;
  if (!vis) return;
  for (const h of handles) {
    const n = h.userData.bone, b = boneObj.get(n), g = groupOf(n);
    h.visible = !app.hidden.has(g.id);
    b.getWorldPosition(_hp); h.position.copy(_hp);
    const sel = app.selBones.has(n), keyed = app.project.bones.has(n);
    h.scale.setScalar(camera.position.distanceTo(_hp) * (sel ? 0.0095 : 0.0062));
    h.material.color.set(sel ? '#ffffff' : app.locked.has(g.id) ? '#777777' : keyed ? '#ffffff' : g.color);
    h.material.opacity = sel ? 1 : keyed ? 0.95 : 0.65;
  }
}

const gizmo = new TransformControls(camera, canvas);
gizmo.setSize(0.75);
scene.add(gizmo);
gizmo.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; if (!e.value) onGizmoEnd(); else { gizmoDragging = true; if (gizmo.object === multiPivot) beginMulti(); } });
let gizmoDragging = false;

// Varios huesos a la vez: el gizmo va en un pivote en el centro de la seleccion y su movimiento se aplica a cada hueso.
// Si un hueso seleccionado tiene un ancestro seleccionado, solo se mueve el ancestro (el hijo lo sigue por la jerarquia).
const multiPivot = new THREE.Object3D();
scene.add(multiPivot);
let multi = null;
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _mp = new THREE.Vector3();
function placePivot() {
  _mp.set(0, 0, 0);
  for (const n of app.selBones) { boneObj.get(n).getWorldPosition(_hp); _mp.add(_hp); }
  multiPivot.position.copy(_mp.multiplyScalar(1 / Math.max(1, app.selBones.size)));
  multiPivot.quaternion.identity(); multiPivot.scale.set(1, 1, 1);
  multiPivot.updateMatrixWorld(true);
}
function beginMulti() {
  multi = { pivot0: multiPivot.matrixWorld.clone(), bones: [], start: new Map() };
  for (const n of app.selBones) {
    const b = boneObj.get(n);
    let top = true;
    for (let p = b.parent; p; p = p.parent) if (app.selBones.has(p.name)) { top = false; break; }
    if (!top) continue;
    b.updateWorldMatrix(true, false);
    multi.bones.push(b); multi.start.set(b, b.matrixWorld.clone());
  }
}
function applyMulti() {
  if (!multi) return;
  multiPivot.updateMatrixWorld(true);
  _m1.copy(multiPivot.matrixWorld).multiply(_m3.copy(multi.pivot0).invert());   // movimiento del pivote
  const chans = { p: true, q: gizmo.mode === 'rotate', s: gizmo.mode === 'scale' };
  for (const b of multi.bones) {
    _m2.multiplyMatrices(_m1, multi.start.get(b));
    if (b.parent) { b.parent.updateWorldMatrix(true, false); _m2.premultiply(_m3.copy(b.parent.matrixWorld).invert()); }
    _m2.decompose(b.position, b.quaternion, b.scale);
    const o = { p: b.position.toArray(), q: b.quaternion.toArray(), s: b.scale.toArray() };
    app.override.set(b.name, o);
    if (app.autoKey) insertKeys([b.name], chans, app.time, o);
  }
  markDirty(); refreshObj(true);
}
gizmo.addEventListener('objectChange', () => {
  const b = gizmo.object;
  if (!b) return;
  if (b === multiPivot) { applyMulti(); return; }
  const o = { p: b.position.toArray(), q: b.quaternion.toArray(), s: b.scale.toArray() };
  app.override.set(b.name, o);
  if (app.autoKey) {
    const ch = gizmo.mode === 'translate' ? 'p' : gizmo.mode === 'rotate' ? 'q' : 's';
    insertKeys([b.name], { [ch]: true }, app.time, o);
  }
  markDirty(); refreshObj(true);
});
function onGizmoEnd() {
  if (!gizmoDragging) return;
  gizmoDragging = false; multi = null;
  if (app.autoKey) app.override.clear();
  commit('Mover hueso');
}
function setGizmoMode(m) {
  gizmo.setMode(m);
  $('gMove').classList.toggle('on', m === 'translate'); $('gRot').classList.toggle('on', m === 'rotate'); $('gScale').classList.toggle('on', m === 'scale');
}
$('gMove').onclick = () => setGizmoMode('translate'); $('gRot').onclick = () => setGizmoMode('rotate'); $('gScale').onclick = () => setGizmoMode('scale');
$('gSpace').onclick = (e) => { const local = gizmo.space === 'world'; gizmo.setSpace(local ? 'local' : 'world'); e.currentTarget.textContent = 'Ejes: ' + (local ? 'locales' : 'mundo'); };
$('gHandles').onclick = (e) => { showHandles = !showHandles; e.currentTarget.classList.toggle('on', showHandles); };

$('vReset').onclick = () => { camera.position.copy(HOME.pos); controls.target.copy(HOME.target); controls.update(); };
$('vFace').onclick = () => { camera.position.set(0, 0.5, 1.25); controls.target.set(0, 0.42, 0); controls.update(); };

// ---------- seleccion de objetos ----------
function selectBones(names, add) {
  const list = names.filter((n) => boneObj.has(n) && !app.locked.has(groupOf(n).id));
  if (!add) app.selBones.clear();
  for (const n of list) { if (add && app.selBones.has(n) && list.length === 1) app.selBones.delete(n); else app.selBones.add(n); }
  app.activeBone = app.selBones.has(list[list.length - 1]) ? list[list.length - 1] : [...app.selBones].pop() || null;
  onSelectionChanged();
}
function selectRow(row, e) {
  const add = e && (e.shiftKey || e.ctrlKey || e.metaKey);
  if (row.type === 'bone') selectBones([row.bone], add);
  else if (row.type === 'group') selectBones(row.bones, add);
}
function onSelectionChanged() {
  if (app.mode === 'pose' && app.selBones.size > 1) { placePivot(); gizmo.attach(multiPivot); }
  else if (app.mode === 'pose' && app.activeBone && app.selBones.has(app.activeBone)) gizmo.attach(boneObj.get(app.activeBone)); else gizmo.detach();
  renderLabels(); refreshObj(true); refreshKeyPanel(); markDirty();
}
// clic en un punto del modelo
let press = null;
canvas.addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY, t: performance.now(), b: e.button }; });
canvas.addEventListener('pointerup', (e) => {
  const p = press; press = null;
  if (app.mode !== 'pose' || !p || p.b !== 0 || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5 || performance.now() - p.t > 600 || gizmo.axis) return;
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, camera);
  const hit = rc.intersectObjects(handles.filter((h) => h.visible), false)[0];
  if (hit) selectBones([hit.object.userData.bone], e.shiftKey);
  else {
    // sin punto de control: clic sobre una malla selecciona su pieza (nariz, ojo, ceja...)
    const malla = rc.intersectObjects(app.piezas.map((pz) => pz.mesh).filter((m) => m.visible), false)[0];
    if (malla) selectBones(['pieza_' + malla.object.name], e.shiftKey);
    else if (!e.shiftKey) { app.selBones.clear(); app.activeBone = null; onSelectionChanged(); }
  }
});

// ---------- claves ----------
function boneNow(name) { const x = baseXf.get(name); return { p: x.p.slice(), q: x.q.slice(), s: x.s.slice() }; }
// inserta claves de los canales pedidos; src: valores a usar (por defecto la pose actual del hueso)
function insertKeys(names, chans, t, src) {
  const prj = app.project;
  for (const n of names) {
    const cur = src && names.length === 1 ? src : boneNow(n), data = {};
    for (const ch of ['p', 'q', 's']) {
      if (!chans[ch]) continue;
      if (app.anchor && t > 1e-4 && !prj.chan(n, ch).length) prj.setKey(n, 0, { [ch]: rest.get(n)[ch] }, app.defaultEase);   // ancla en el reposo
      data[ch] = cur[ch];
    }
    prj.setKey(n, t, data, app.defaultEase);
  }
  renderLabelsSoon(); markDirty();
}
function keySelected() {
  if (app.mode === 'vert') {
    const sh = app.activeShape; if (!sh) return say('No hay capa de forma activa.');
    shapeKeyAt(sh, app.time, sh.keys.length ? app.project.shapeWeight(sh, app.time) : sh.w);
    commit('Clave de forma'); return;
  }
  const names = [...app.selBones];
  if (!names.length) return say('Selecciona un hueso (punto del modelo o fila de la línea de tiempo) y pulsa K.');
  insertKeys(names, app.chans, app.time);
  for (const n of names) app.override.delete(n);
  commit('Insertar clave');
  say('Clave en ' + names.length + ' hueso(s) en ' + app.time.toFixed(2) + ' s.');
}
function shapeKeyAt(sh, t, w) {
  if (!sh.keys.length && t > 1e-4) app.project.setShapeKey(sh, 0, sh.w, app.defaultEase);
  app.project.setShapeKey(sh, t, w, app.defaultEase);
  renderLabelsSoon(); markDirty();
}
app.shapeKeyAt = shapeKeyAt;
function insertAtRow(row, t) {
  const prj = app.project;
  if (row.type === 'bone' || row.type === 'group') {
    for (const n of row.type === 'bone' ? [row.bone] : row.bones) {
      const data = {};
      for (const ch of ['p', 'q', 's']) if (app.chans[ch]) data[ch] = valueAt(n, ch, t);
      prj.setKey(n, t, data, app.defaultEase);
    }
  } else if (row.type === 'shape') shapeKeyAt(row.shape, t, prj.shapeWeight(row.shape, t));
  else return;
  commit('Insertar clave'); renderLabels();
}
function deleteKeys() {
  const sel = timeline.selectedKeys();
  if (!sel.length) return say('No hay fotogramas seleccionados.');
  for (const s of sel) { if (s.kind === 'bone') app.project.removeKey(s.owner, s.key); else app.project.removeShapeKey(s.owner, s.key); }
  timeline.clearSel(); commit('Borrar claves'); onSelectionChanged();
}
function copyKeys() {
  const sel = timeline.selectedKeys();
  if (!sel.length) return;
  const t0 = Math.min(...sel.map((s) => s.key.t));
  app.clipboard = sel.map((s) => ({ kind: s.kind, owner: s.kind === 'bone' ? s.owner : s.owner.id, rel: s.key.t - t0, key: JSON.parse(JSON.stringify(s.key)) }));
  say(sel.length + ' fotogramas copiados.');
}
function pasteKeys(at = app.time) {
  if (!app.clipboard) return say('No hay nada copiado.');
  const prj = app.project;
  for (const c of app.clipboard) {
    const t = Math.round((at + c.rel) * prj.fps) / prj.fps;
    if (c.kind === 'bone') prj.setKey(c.owner, t, { p: c.key.p, q: c.key.q, s: c.key.s }, c.key.e);
    else { const sh = prj.shapeById(c.owner); if (sh) prj.setShapeKey(sh, t, c.key.w, c.key.e); }
  }
  commit('Pegar claves'); renderLabels();
}
app.copyKeys = copyKeys; app.pasteKeys = pasteKeys;

// pose de los huesos seleccionados: se copia la pose del cuadro actual (sin depender de los rombos) y se pega como claves en otro cuadro
function copyPose() {
  const names = [...app.selBones].filter((n) => boneObj.has(n));
  if (!names.length) return say('Selecciona los huesos o piezas cuya pose quieres copiar.');
  app.poseClip = { from: app.time, bones: names.map((n) => ({ name: n, ...boneNow(n) })) };
  $('poseInfo').textContent = 'Copiada la pose de ' + names.length + (names.length === 1 ? ' hueso' : ' huesos') + ' del cuadro ' + app.time.toFixed(2) + ' s.';
  say($('poseInfo').textContent);
}
function pastePose() {
  const clip = app.poseClip;
  if (!clip) return say('No hay pose copiada.');
  let n = 0;
  for (const b of clip.bones) {
    if (!boneObj.has(b.name)) continue;
    insertKeys([b.name], { p: true, q: true, s: true }, app.time, { p: b.p, q: b.q, s: b.s });
    app.override.delete(b.name); n++;
  }
  commit('Pegar pose');
  $('poseInfo').textContent = 'Pose pegada en ' + n + (n === 1 ? ' hueso' : ' huesos') + ', cuadro ' + app.time.toFixed(2) + ' s.';
  say($('poseInfo').textContent);
}
$('poseCopy').onclick = copyPose;
$('posePaste').onclick = pastePose;

// ---------- filas y capas ----------
function buildRows() {
  const rows = [];
  for (const g of GROUPS) {
    const bones = [...boneObj.keys()].filter((n) => groupOf(n) === g);
    if (!bones.length) continue;
    rows.push({ type: 'group', id: 'g:' + g.id, group: g, label: g.name, color: g.color, bones });
    if (!app.collapsed.has(g.id)) for (const n of bones) if (!app.onlyKeys || app.project.bones.has(n)) rows.push({ type: 'bone', id: 'b:' + n, bone: n, label: n, color: g.color, group: g });
  }
  rows.push({ type: 'shapes', id: 'shapes', label: 'Formas (vértices)', color: '#e9c46a' });
  if (!app.collapsed.has('shapes')) for (const sh of app.project.shapes) rows.push({ type: 'shape', id: 's:' + sh.id, shape: sh, label: sh.name, color: '#e9c46a' });
  app.rows = rows;
}
let labelTimer = 0;
function renderLabelsSoon() { if (!labelTimer) labelTimer = setTimeout(() => { labelTimer = 0; renderLabels(); }, 60); }
function renderLabels() {
  buildRows();
  const box = $('tlLabels'); box.textContent = '';
  const prj = app.project;
  for (const r of app.rows) {
    const d = document.createElement('div'); d.className = 'lrow ' + r.type;
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = r.label;
    if (r.type === 'group' || r.type === 'shapes') {
      const id = r.type === 'group' ? r.group.id : 'shapes';
      const tg = document.createElement('span'); tg.className = 'tg'; tg.textContent = app.collapsed.has(id) ? '▸' : '▾';
      tg.onclick = (e) => { e.stopPropagation(); app.collapsed.has(id) ? app.collapsed.delete(id) : app.collapsed.add(id); renderLabels(); timeline.resize(); };
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
      d.append(tg, dot, nm);
      if (r.type === 'group') {
        const mk = (txt, title, on, fn) => { const b = document.createElement('button'); b.className = 'ic' + (on ? '' : ' off'); b.textContent = txt; b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); renderLabels(); markDirty(); }; return b; };
        const gid = r.group.id;
        d.append(mk('👁', 'Mostrar u ocultar los puntos de esta capa', !app.hidden.has(gid), () => { app.hidden.has(gid) ? app.hidden.delete(gid) : app.hidden.add(gid); }),
          mk('🔒', 'Bloquear: no se puede seleccionar', app.locked.has(gid), () => { app.locked.has(gid) ? app.locked.delete(gid) : (app.locked.add(gid), r.bones.forEach((b) => app.selBones.delete(b)), onSelectionChanged()); }),
          mk('M', 'Silenciar: ignora las claves de esta capa', app.muted.has(gid), () => { app.muted.has(gid) ? app.muted.delete(gid) : app.muted.add(gid); }));
        d.querySelectorAll('.ic')[1].classList.toggle('off', !app.locked.has(gid));
        d.querySelectorAll('.ic')[2].classList.toggle('off', !app.muted.has(gid));
        d.onclick = (e) => selectRow(r, e);
        if (r.bones.some((b) => app.selBones.has(b))) d.classList.add('sel');
      } else d.onclick = () => { app.collapsed.has('shapes') ? app.collapsed.delete('shapes') : app.collapsed.add('shapes'); renderLabels(); timeline.resize(); };
    } else if (r.type === 'bone') {
      d.classList.add('indent');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
      d.append(dot, nm);
      if (prj.bones.has(r.bone)) { const h = document.createElement('span'); h.className = 'has'; d.append(h); }
      if (app.selBones.has(r.bone)) d.classList.add('sel');
      d.onclick = (e) => selectRow(r, e);
    } else if (r.type === 'shape') {
      d.classList.add('indent');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = r.color;
      d.append(dot, nm);
      if (app.activeShape === r.shape) d.classList.add('sel');
      d.onclick = () => { app.activeShape = r.shape; renderLabels(); app.vm && app.vm.refreshPanel(); markDirty(); };
    }
    box.append(d);
  }
  timeline.resize();
}
app.renderLabels = renderLabels;

// ---------- linea de tiempo ----------
const timeline = new Timeline({ canvas: $('tlCanvas'), ruler: $('tlRuler'), viewport: $('tlScroll'), right: $('tlRight') }, app);
app.timeline = timeline;
let dirty = true;
function markDirty() { dirty = true; }
app.markDirty = markDirty;

function setTime(t, keepOverride) {
  app.time = Math.min(app.project.duration, Math.max(0, t));
  if (!keepOverride && app.override.size) app.override.clear();
  markDirty(); syncTimeFields();
}
function syncTimeFields() {
  const f = Math.round(app.time * app.project.fps);
  if (document.activeElement !== $('tTime')) $('tTime').value = app.time.toFixed(2);
  $('tFrame').textContent = 'cuadro ' + f;
}
$('tTime').onchange = (e) => setTime(Number(e.target.value) || 0);
$('tDur').onchange = (e) => { app.project.duration = Math.max(0.1, Number(e.target.value) || 2); app.project.touch(); timeline.fit(); commit('Duración'); };
$('tFps').onchange = (e) => { app.project.fps = Number(e.target.value); syncTimeFields(); commit('FPS'); };
$('tLoop').onchange = (e) => { app.project.loop = e.target.checked; };
$('tPlay').onclick = () => togglePlay();
$('tStart').onclick = () => setTime(0);
$('tEnd').onclick = () => setTime(app.project.duration);
$('tPrev').onclick = () => setTime(app.time - 1 / app.project.fps);
$('tNext').onclick = () => setTime(app.time + 1 / app.project.fps);
$('tFit').onclick = () => timeline.fit();
$('tKey').onclick = () => keySelected();
$('tDel').onclick = () => deleteKeys();
$('tAuto').onclick = (e) => { app.autoKey = !app.autoKey; e.currentTarget.classList.toggle('on', app.autoKey); };
$('tAnchor').onchange = (e) => { app.anchor = e.target.checked; };
$('tOnly').onchange = (e) => { app.onlyKeys = e.target.checked; renderLabels(); };
for (const [id, ch] of [['chP', 'p'], ['chR', 'q'], ['chS', 's']]) $(id).onclick = (e) => { app.chans[ch] = !app.chans[ch]; e.currentTarget.classList.toggle('on', app.chans[ch]); };
$('tEase').onchange = (e) => {
  const v = e.target.value; e.target.value = '';
  if (!v) return;
  const sel = timeline.selectedKeys();
  if (!sel.length) { app.defaultEase = v; return say('Interpolación por defecto de las claves nuevas: ' + v + '.'); }
  for (const s of sel) s.key.e = v;
  app.project.touch(); commit('Interpolación'); markDirty();
};
function togglePlay(on) {
  app.playing = on === undefined ? !app.playing : on;
  if (app.playing && app.time >= app.project.duration - 1e-4) setTime(0);
  $('tPlay').textContent = app.playing ? '⏸ Pausa' : '▶ Reproducir';
  $('tPlay').classList.toggle('on', app.playing);
}
app.togglePlay = togglePlay;
$('tlSplit').addEventListener('pointerdown', (e) => {
  const el = $('tlSplit'); el.setPointerCapture(e.pointerId);
  const mv = (ev) => { const h = Math.min(window.innerHeight - 200, Math.max(150, window.innerHeight - ev.clientY)); document.documentElement.style.setProperty('--tlh', h + 'px'); };
  const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); timeline.resize(); };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
});

// ---------- panel de objeto y de claves ----------
const fields = [...document.querySelectorAll('[data-f]')];
function refreshObj(force) {
  const n = app.activeBone;
  $('objName').textContent = n ? n + ' · ' + groupOf(n).name + (app.selBones.size > 1 ? ' (+' + (app.selBones.size - 1) + ' más)' : '') : 'Ninguno. Haz clic en un punto del modelo o en una capa de la línea de tiempo.';
  $('objFields').hidden = !n;
  if (!n) return;
  if (!force && fields.includes(document.activeElement)) return;
  const x = baseXf.get(n), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(x.q), 'XYZ');
  const vals = { p0: x.p[0], p1: x.p[1], p2: x.p[2], r0: e.x * 57.29578, r1: e.y * 57.29578, r2: e.z * 57.29578, s0: x.s[0], s1: x.s[1], s2: x.s[2] };
  for (const f of fields) { const v = vals[f.dataset.f]; f.value = Math.abs(v) < 1e-9 ? '0' : String(Math.round(v * 10000) / 10000); }
}
for (const f of fields) f.onchange = () => {
  const n = app.activeBone; if (!n) return;
  const g = (k) => Number(fields.find((x) => x.dataset.f === k).value) || 0;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(g('r0') / 57.29578, g('r1') / 57.29578, g('r2') / 57.29578, 'XYZ'));
  const o = { p: [g('p0'), g('p1'), g('p2')], q: q.toArray(), s: [g('s0'), g('s1'), g('s2')] };
  const ch = f.dataset.f[0] === 'p' ? 'p' : f.dataset.f[0] === 'r' ? 'q' : 's';
  app.override.set(n, o);
  if (app.autoKey) { insertKeys([n], { [ch]: true }, app.time, o); app.override.delete(n); }
  commit('Editar hueso'); markDirty();
};
$('objReset').onclick = () => {
  const n = app.activeBone; if (!n) return;
  const o = { p: rest.get(n).p.slice(), q: rest.get(n).q.slice(), s: rest.get(n).s.slice() };
  app.override.set(n, o);
  if (app.autoKey) { insertKeys([n], { p: true, q: true, s: true }, app.time, o); app.override.delete(n); }
  commit('Reposo del hueso'); markDirty();
};
$('objKey').onclick = keySelected;

function refreshKeyPanel() {
  const sel = timeline.selectedKeys();
  $('keyInfo').textContent = sel.length ? sel.length + ' fotograma(s) seleccionado(s).' : 'Ninguno. Haz clic en un rombo de la línea de tiempo (Mayús suma, arrastra para caja).';
  $('keyFields').hidden = !sel.length;
  if (sel.length) { $('keyTime').value = sel[0].key.t.toFixed(3); $('keyEase').value = sel[0].key.e || 'linear'; }
}
$('keyTime').onchange = (e) => {
  const sel = timeline.selectedKeys(); if (!sel.length) return;
  const dt = Math.max(0, Number(e.target.value) || 0) - sel[0].key.t;
  for (const s of sel) s.key.t = Math.max(0, s.key.t + dt);
  const p = app.project; for (const [b] of p.bones) p.sortKeys(b); p.shapes.forEach((s) => s.keys.sort((a, c) => a.t - c.t)); p.touch(); commit('Mover fotogramas'); markDirty();
};
$('keyEase').onchange = (e) => { for (const s of timeline.selectedKeys()) s.key.e = e.target.value; app.project.touch(); commit('Interpolación'); markDirty(); };
$('keyDel').onclick = deleteKeys;
$('keyDup').onclick = () => { copyKeys(); pasteKeys(); };

// ---------- historial ----------
const hist = { stack: [], i: -1 };
function snapshot() { return { json: JSON.stringify(app.project.toJSON(false)), deltas: app.project.shapes.map((s) => s.delta.slice()), active: app.activeShape ? app.project.shapes.indexOf(app.activeShape) : -1 }; }
function commit(label) {
  if (!app.ready) return;
  hist.stack.length = hist.i + 1;
  hist.stack.push({ label, ...snapshot() });
  if (hist.stack.length > 60) hist.stack.shift();
  hist.i = hist.stack.length - 1;
  updateUndoButtons(); markDirty(); renderLabelsSoon();
}
function restore(h) {
  const p = Project.fromJSON(JSON.parse(h.json));
  p.shapes.forEach((s, i) => { if (h.deltas[i]) s.delta.set(h.deltas[i]); });
  app.project = p;
  app.activeShape = p.shapes[h.active] || p.shapes[0] || null;
  app.override.clear(); timeline.clearSel(); app.vs.bump();
  syncProjectFields(); onSelectionChanged(); app.vm && app.vm.refreshPanel();
}
function undo() { if (hist.i > 0) { hist.i--; restore(hist.stack[hist.i]); updateUndoButtons(); say('Deshacer: ' + hist.stack[hist.i + 1].label); } }
function redo() { if (hist.i < hist.stack.length - 1) { hist.i++; restore(hist.stack[hist.i]); updateUndoButtons(); say('Rehacer: ' + hist.stack[hist.i].label); } }
function updateUndoButtons() { $('btnUndo').disabled = hist.i <= 0; $('btnRedo').disabled = hist.i >= hist.stack.length - 1; }
$('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
app.commit = commit;

// ---------- proyecto ----------
function syncProjectFields() {
  const p = app.project;
  $('projName').value = p.name; $('tDur').value = String(p.duration); $('tFps').value = String(p.fps); $('tLoop').checked = p.loop;
  app.time = Math.min(app.time, p.duration);
  syncTimeFields(); renderLabels(); timeline.fit(); markDirty();
}
function setProject(p, label, reset) {
  app.project = p;
  app.activeShape = p.shapes[0] || null;
  app.time = 0; app.override.clear(); timeline.clearSel(); app.vs.bump();
  if (reset) { hist.stack = []; hist.i = -1; }
  syncProjectFields(); onSelectionChanged();
  commit(label || 'Proyecto');
  app.vm && app.vm.refreshPanel();
  if (p.warn) say(p.warn);
}
$('projName').onchange = (e) => { app.project.name = e.target.value.trim() || 'Sin título'; };
$('btnNew').onclick = () => { if (confirm('¿Empezar un proyecto vacío? Lo actual se pierde (puedes deshacer).')) { const p = new Project(); setProject(p, 'Nuevo'); } };
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const fileName = () => app.project.name.replace(/[^\w\-áéíóúñÁÉÍÓÚÑ ]+/g, '_').trim().replace(/\s+/g, '_') || 'expresion';
$('btnSave').onclick = () => { download(fileName() + '.simi.json', JSON.stringify(app.project.toJSON(true))); say('Proyecto exportado.'); };
$('btnClip').onclick = () => { download(fileName() + '.clip.json', JSON.stringify(THREE.AnimationClip.toJSON(app.project.toClip()))); say('Clip de three.js exportado (AnimationClip.toJSON).'); };
$('btnLoad').onclick = () => $('fileLoad').click();
$('fileLoad').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { const j = JSON.parse(await f.text()); if (j.format !== 'simi-animador') throw new Error('no es un proyecto del animador'); setProject(Project.fromJSON(j), 'Importar'); say('Proyecto «' + app.project.name + '» cargado.'); }
  catch (err) { say('No se pudo importar: ' + err.message); }
};

// ---------- galeria ----------
function projectFromItem(item) {
  const p = new Project();
  p.name = item.name; p.fps = 30;
  if (item.clip) { p.importClip(item.clip, rest); p.duration = Math.max(0.5, item.clip.duration); }
  else if (item.frames) { keysFromSpec(p, rest, poses, item.frames); p.duration = item.duration; }
  else if (item.json) return Project.fromJSON(item.json);
  return p;
}
function thumbOf(prj, t) {
  const sv = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov, aspect: camera.aspect, tgt: controls.target.clone() };
  const hv = handleGroup.visible, pv = app.vs.points.visible, wv = app.vs.twins.map((w) => w.t.visible);
  handleGroup.visible = false; app.vs.points.visible = false; app.vs.twins.forEach((w) => { w.t.visible = false; });
  evalPose(prj, t, false);
  mouth.update(null);
  app.model.updateMatrixWorld(true);
  updatePiezas();
  app.vs.apply(prj.shapes, (s) => prj.shapeWeight(s, t), true);
  camera.fov = 26; camera.aspect = 1.25; camera.position.set(0, 0.52, 1.5); camera.lookAt(0, 0.47, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  renderer.setSize(250, 200, false);
  renderer.render(scene, camera);
  const url = canvas.toDataURL('image/jpeg', 0.82);
  camera.position.copy(sv.pos); camera.quaternion.copy(sv.quat); camera.fov = sv.fov; camera.aspect = sv.aspect; camera.updateProjectionMatrix();
  handleGroup.visible = hv; app.vs.points.visible = pv; app.vs.twins.forEach((w, i) => { w.t.visible = wv[i]; });
  resize();
  app.vs.apply(app.project.shapes, weightOf, true);
  return url;
}
let library = [];
function card(item, kind) {
  const c = document.createElement('div'); c.className = 'card';
  const img = document.createElement('img'); img.alt = item.name; img.src = item.thumb || '';
  const info = document.createElement('div'); info.className = 'info';
  info.innerHTML = '<div class="nm"></div><div class="ds"></div>';
  info.firstChild.textContent = item.name; info.lastChild.textContent = item.desc || '';
  if (kind === 'mine' && item.produccion) {   // tu version que queda como default de produccion
    c.dataset.prod = item.produccion;
    const pr = document.createElement('div'); pr.className = 'ds'; pr.style.color = 'var(--ok)';
    pr.textContent = 'Default de producción: ' + item.produccion; info.append(pr);
  }
  const bt = document.createElement('div'); bt.className = 'bt';
  const load = document.createElement('button'); load.textContent = 'Cargar';
  load.onclick = () => { const p = projectFromItem(item); setProject(p, 'Cargar ' + item.name); togglePlay(true); say('«' + item.name + '» cargada y en reproducción.'); };
  const ins = document.createElement('button'); ins.textContent = 'Insertar';
  ins.onclick = () => insertProject(projectFromItem(item), app.time, item.name);
  bt.append(load, ins);
  if (kind === 'mine') {
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '✕'; del.title = 'Quitar de mi galería';
    del.onclick = () => { if (confirm('¿Quitar «' + item.name + '» de tu galería?')) { library = library.filter((x) => x.id !== item.id); saveLibrary(); renderMine(); } };
    bt.append(del);
  }
  c.append(img, info, bt);
  return c;
}
// agrega las claves de otro proyecto a partir de t0 (sin borrar lo que ya hay)
function insertProject(src, t0, name) {
  const prj = app.project;
  for (const [b, keys] of src.bones) for (const k of keys) prj.setKey(b, Math.round((k.t + t0) * prj.fps) / prj.fps, { p: k.p, q: k.q, s: k.s }, k.e);
  for (const s of src.shapes) { const ns = newShape(s.name); ns.delta.set(s.delta); ns.w = s.w; ns.keys = s.keys.map((k) => ({ ...k, t: k.t + t0 })); prj.shapes.push(ns); }
  prj.duration = Math.max(prj.duration, src.duration + t0);
  prj.touch(); app.vs.bump(); syncProjectFields(); commit('Insertar ' + name);
  say('«' + name + '» insertada en ' + t0.toFixed(2) + ' s.');
}
// ---------- uso desde Home ----------
const baseCards = new Map();    // nombre de clip -> tarjeta de la galeria base
let usedByClip = new Map();
function applyUsage() {
  for (const [clip, c] of baseCards) {
    c.querySelector('.use')?.remove();
    const list = usedByClip.get(clip);
    c.dataset.used = list ? '1' : '';
    if (!list) continue;
    const d = document.createElement('details'); d.className = 'use';
    d.innerHTML = '<summary></summary><ul></ul>';
    d.firstChild.textContent = 'En uso · ' + list.length + (list.length === 1 ? ' lugar' : ' lugares');
    for (const u of list) {
      const li = document.createElement('li');
      li.innerHTML = '<b></b> — <span></span>';
      li.firstChild.textContent = (u.seccion ? u.seccion + ' · ' : '') + u.file + ':' + u.line;
      li.lastChild.textContent = u.how;
      li.title = u.text;
      d.lastChild.append(li);
    }
    c.insertBefore(d, c.querySelector('.bt'));
  }
  filterUsed();
}
function filterUsed() {
  const only = $('onlyUsed').checked;
  const mine = new Set(library.map((x) => x.name.toLowerCase()));
  // con el filtro: el original sigue visible mientras produccion lo use (aunque hayas guardado tu version con el mismo nombre)
  for (const [n, c] of builtin) c.hidden = only ? c.dataset.used !== '1' : mine.has(n);
  for (const c of $('galAnim').children) c.hidden = only;      // las animadas no estan en produccion
  for (const c of $('galMine').children) c.hidden = only && !c.dataset.prod;   // tus versiones solo si son default de produccion
  for (const [h, box] of [['hAnim', 'galAnim'], ['hMine', 'galMine'], ['hBase', 'galBase']]) $(h).hidden = only && ![...$(box).children].some((c) => !c.hidden);
  $('mineEmpty').hidden = only || library.length > 0;
}
$('onlyUsed').onchange = filterUsed;
// Usos en produccion: web/model/usos-produccion.json (lo genera scripts/usos_produccion.py desde origin/main, en todas las secciones:
// Home, Sentiment, visor, demo, chat, voz, reportes). Una animacion «en uso» es un clip del modelo que produccion reproduce.
async function loadUsage() {
  let doc = { clips: {} };
  try { const r = await fetch('model/usos-produccion.json', { cache: 'no-store' }); if (r.ok) doc = await r.json(); } catch (e) { /* sin archivo: sin usos */ }
  usedByClip = new Map(Object.entries(doc.clips || {}).filter(([, l]) => l.length));
  const n = [...baseCards.keys()].filter((k) => usedByClip.has(k)).length;
  $('usedInfo').textContent = n + ' de ' + baseCards.size + ' animaciones del modelo están en producción' + (doc.ref ? ' (' + doc.ref + ', ' + doc.generado + ')' : '') + '. Las de «Animadas» y «Mis expresiones» no están en producción.';
  applyUsage();
}
const builtin = new Map();   // nombre -> tarjeta de la galeria base; se oculta si guardas una propia con ese nombre
function buildGalleries() {
  const anim = $('galAnim'), base = $('galBase');
  for (const it of ANIMATED) {
    const prj = projectFromItem(it);
    it.thumb = thumbOf(prj, it.thumb !== undefined && typeof it.thumb === 'number' ? it.thumb : 0);
    const c = card(it, 'anim'); builtin.set(it.name.toLowerCase(), c); anim.append(c);
  }
  for (const clip of app.clips) {
    if (clip.name.startsWith('v_')) continue;
    const it = { id: 'base_' + clip.name, name: BASE_LABELS[clip.name] || clip.name, desc: 'Pose del modelo (clip «' + clip.name + '»).', clip };
    it.thumb = thumbOf(projectFromItem(it), 0);
    const c = card(it, 'base'); builtin.set(it.name.toLowerCase(), c); base.append(c); baseCards.set(clip.name, c);
  }
  loadLibrary().then(renderMine).then(loadUsage);
}
function renderMine() {
  const box = $('galMine'); box.textContent = '';
  for (const it of library) {
    if (!it.thumb) { try { it.thumb = thumbOf(Project.fromJSON(it.json), it.thumbT || 0); } catch (e) { it.thumb = ''; } }
    box.append(card(it, 'mine'));
  }
  $('mineEmpty').hidden = library.length > 0;
  const mine = new Set(library.map((x) => x.name.toLowerCase()));
  filterUsed();
}
async function loadLibrary() {
  try { const r = await fetch('/api/expresiones', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); library = (j.items || []).filter((x) => x && x.json); return; } } catch (e) { /* sin servidor: localStorage */ }
  try { library = JSON.parse(localStorage.getItem(LIB_KEY) || '[]'); } catch (e) { library = []; }
}
async function saveLibrary() {
  const items = library.map(({ thumb, ...rest2 }) => rest2);
  try { localStorage.setItem(LIB_KEY, JSON.stringify(items)); } catch (e) { /* lleno */ }
  try {
    const r = await fetch('/api/expresiones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
    if (r.ok) return 'servidor';
  } catch (e) { /* sin servidor */ }
  return 'navegador';
}
// al guardar se pregunta si la expresion queda como default de produccion; devuelve la expresion elegida, '' si solo galeria, null si cancela
function preguntarProduccion(nombre) {
  return new Promise((resolve) => {
    const d = $('prodDlg');
    $('prodQ').textContent = '¿Usar «' + nombre + '» como default para producción?';
    $('prodExpr').value = '';
    const cerrar = (v) => { d.close(); resolve(v); };
    $('prodOk').onclick = () => cerrar($('prodExpr').value);
    $('prodCancel').onclick = () => cerrar(null);
    d.addEventListener('close', () => resolve(null), { once: true });
    d.showModal();
  });
}
// escribe el clip actual como produccion de esa expresion (web/model/produccion.json). Sin las piezas: el GLB no tiene esos nodos
async function publicarProduccion(expr) {
  const clip = app.project.toClip();
  clip.name = expr;
  clip.tracks = clip.tracks.filter((t) => !t.name.startsWith('pieza_'));
  if (!clip.tracks.length) { say('Esta animación no tiene claves: no se publica como producción.'); return false; }
  try {
    const r = await fetch('/api/produccion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expr, clip: THREE.AnimationClip.toJSON(clip) }) });
    if (r.ok) return true;
    say('No se publicó como producción: ' + ((await r.json().catch(() => ({}))).error || r.status));
  } catch (e) { say('No se publicó como producción: sin servidor.'); }
  return false;
}
$('btnLib').onclick = async () => {
  const json = app.project.toJSON(true);
  let t = 0, best = -1;   // miniatura: el cuadro con la boca/cejas mas lejos del reposo
  for (let i = 0; i <= 12; i++) { const tt = app.project.duration * i / 12; let s = 0; for (const b of app.project.bones.keys()) for (const ch of ['p', 'q', 's']) { const v = valueAt(b, ch, tt), r = rest.get(b)[ch]; for (let j = 0; j < v.length; j++) s += Math.abs(v[j] - r[j]); } if (s > best) { best = s; t = tt; } }
  const item = { id: 'u' + Date.now().toString(36), name: app.project.name, desc: 'Guardada ' + new Date().toLocaleDateString(), json, thumbT: t, thumb: thumbOf(app.project, t) };
  const prod = await preguntarProduccion(item.name);
  if (prod === null) return say('Guardado cancelado.');
  if (prod && !(await publicarProduccion(prod))) return;
  if (prod) item.produccion = prod;
  const same = library.findIndex((x) => x.name.toLowerCase() === item.name.toLowerCase());
  if (same >= 0) {
    if (!confirm('Ya existe «' + library[same].name + '» en tu galería. ¿Sobrescribirla?')) return;
    item.id = library[same].id; library[same] = item;
  } else {
    if (builtin.has(item.name.toLowerCase()) && !confirm('«' + item.name + '» es una expresión incluida. Se guardará tu versión y la original se ocultará. ¿Continuar?')) return;
    library.unshift(item);
  }
  const where = await saveLibrary();
  renderMine();
  say('«' + item.name + '» guardada en tu galería (' + (where === 'servidor' ? 'archivo web/model/expresiones.json' : 'este navegador') + ').' + (prod ? ' Default de producción para «' + prod + '»: web/model/produccion.json.' : ''));
};

// ---------- lipsync ----------
const lipEls = { text: $('lipText'), start: $('lipStart'), rate: $('lipRate'), gain: $('lipGain'), gest: $('lipGest'), tags: $('lipTags') };
for (const [id, out] of [['lipRate', 'lipRateV'], ['lipGain', 'lipGainV'], ['fxShift', 'fxShiftV'], ['fxOpen', 'fxOpenV']]) $(id).addEventListener('input', (e) => { $(out).textContent = Number(e.target.value).toFixed(2); });
function lipSim() {
  const raw = lipEls.text.value;
  const parsed = window.Emotive.parseEmotiveText(raw, EXPR_KEYS, MOUTH_KEYS);
  const segs = lipEls.tags.checked ? parsed.segments : [{ expr: 'neutro', intensity: 1, text: raw.replace(/\[[^\]]*\]/g, '') }];
  $('lipInfo').textContent = parsed.warnings.join(' · ');
  return simulate(segs, { rate: Number(lipEls.rate.value), gain: Number(lipEls.gain.value), fps: 60 });
}
$('lipPrev').onclick = () => {
  const sim = lipSim();
  if (!sim.dur) return say('No hay texto que se pueda pronunciar.');
  const t0 = Number(lipEls.start.value) || 0;
  app.lip = { sim, t0, gestures: lipEls.gest.checked };
  if (t0 + sim.dur > app.project.duration) { app.project.duration = Math.ceil((t0 + sim.dur) * 10) / 10; app.project.touch(); syncProjectFields(); }
  setTime(t0); togglePlay(true);
  say('Vista previa del lipsync (' + sim.dur.toFixed(1) + ' s). «Hornear» lo convierte en fotogramas y aplica las etiquetas de expresión.');
};
$('lipClear').onclick = () => { app.lip = null; markDirty(); };
function applyMarks(marks, t0) {
  const prj = app.project, fps = prj.fps, snapT = (t) => Math.max(0, Math.round(t * fps) / fps);
  for (const mk of marks) {
    if (mk.expr === 'neutro' && mk.t === 0 && !prj.bones.size) continue;
    const tNew = snapT(t0 + mk.t), tPrev = snapT(tNew - 0.25);
    const target = blendPose(rest, poses, mk.expr === 'neutro' ? {} : { [mk.expr]: mk.intensity });
    for (const [bone, tg] of target) {
      for (const ch of ['p', 'q', 's']) {
        const r = rest.get(bone)[ch];
        if (sameVal(tg[ch], r) && !prj.chan(bone, ch).length) continue;
        if (tNew - tPrev > 1e-4) prj.setKey(bone, tPrev, { [ch]: valueAt(bone, ch, tPrev) }, 'smooth');
        prj.setKey(bone, tNew, { [ch]: tg[ch] }, 'smooth');
      }
    }
  }
}
$('lipBake').onclick = () => {
  const sim = lipSim();
  if (!sim.dur) return say('No hay texto que se pueda pronunciar.');
  const prj = app.project, fps = prj.fps, t0 = Math.round((Number(lipEls.start.value) || 0) * fps) / fps, gest = lipEls.gest.checked;
  if (lipEls.tags.checked) applyMarks(sim.marks, t0);
  const bones = gest ? [...MOUTH_BONES, ...GESTURE_BONES] : MOUTH_BONES, n = Math.ceil(sim.dur * fps) + 1, tEnd = t0 + (n - 1) / fps;
  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fps;
    evalPose(prj, t, false);
    applyLip(rig, sampleLip(sim, i / fps), { gestures: gest });
    frames.push(bones.map((b) => { const o = boneObj.get(b); const ch = lipChannel(b); return ch === 'p' ? o.position.toArray() : ch === 'q' ? o.quaternion.toArray() : o.scale.toArray(); }));
  }
  for (const b of bones) {   // los fotogramas de esos canales dentro del rango se reemplazan
    const ch = lipChannel(b), keys = prj.keysOf(b);
    if (keys) for (const k of keys.slice()) if (k.t >= t0 - 1e-4 && k.t <= tEnd + 1e-4) { k[ch] = null; if (!k.p && !k.q && !k.s) prj.removeKey(b, k); }
  }
  frames.forEach((row, i) => row.forEach((v, j) => prj.setKey(bones[j], t0 + i / fps, { [lipChannel(bones[j])]: v }, 'linear')));
  const removed = simplifyKeys(prj, bones, t0);
  prj.duration = Math.max(prj.duration, tEnd);
  app.lip = null; prj.touch(); syncProjectFields(); commit('Hornear lipsync');
  say('Lipsync horneado: ' + sim.dur.toFixed(1) + ' s, ' + removed + ' fotogramas redundantes quitados. Ajusta con «Acomodar la boca».');
};
const fxFrom = () => ($('fxRange').checked ? app.time : undefined);
$('fxShiftGo').onclick = () => { const dt = Number($('fxShift').value); const n = shiftKeys(app.project, [...MOUTH_BONES, ...GESTURE_BONES.slice(0, 2)], dt, fxFrom()); $('fxShift').value = 0; $('fxShiftV').textContent = '0.00'; syncProjectFields(); commit('Desfase de boca'); say(n + ' fotogramas movidos ' + dt.toFixed(2) + ' s.'); };
$('fxOpenGo').onclick = () => { const f = Number($('fxOpen').value); const n = scaleOpen(app.project, MOUTH_BONES, rest, f, fxFrom()); $('fxOpen').value = 1; $('fxOpenV').textContent = '1.00'; commit('Apertura de boca'); markDirty(); say('Apertura × ' + f.toFixed(2) + ' en ' + n + ' canales.'); };
$('fxSmooth').onclick = () => { const n = smoothKeys(app.project, MOUTH_BONES, 1, fxFrom()); commit('Suavizar boca'); markDirty(); say(n + ' valores suavizados.'); };
$('fxSimplify').onclick = () => { const n = simplifyKeys(app.project, MOUTH_BONES, fxFrom()); syncProjectFields(); commit('Simplificar boca'); say(n + ' canales redundantes quitados.'); };

// ---------- espejo ----------
// pares (origen -> destino) de una parte: dir 'LR' toma el lado izquierdo como origen, 'RL' el derecho
function mirrorPairs(gid, dir) {
  const from = dir === 'LR' ? 'L' : 'R';
  const pairs = [];
  for (const n of boneObj.keys()) {
    if (sideOf(n) !== from || groupOf(n).id !== gid) continue;
    const other = partnerName(n);
    if (boneObj.has(other)) pairs.push({ src: n, dst: other });
  }
  return pairs;
}
function buildEspejoUI() {
  const sel = $('espPart'); sel.textContent = '';
  for (const g of GROUPS) if (mirrorPairs(g.id, 'LR').length) sel.add(new Option(g.name, g.id));
  $('espInfo').textContent = sel.options.length ? '' : 'No hay huesos simétricos en el modelo.';
}
const espejoPart = () => ({ gid: $('espPart').value, dir: $('espDir').value });
// copia la pose actual del lado origen al cuadro actual del lado contrario
function espejarCuadro() {
  const { gid, dir } = espejoPart();
  const pairs = mirrorPairs(gid, dir);
  if (!pairs.length) return say('No hay huesos simétricos en esa parte.');
  const t = app.time;
  for (const { src, dst } of pairs) {
    insertKeys([dst], { p: true, q: true, s: true }, t, mirrorPose(rest.get(src), rest.get(dst), boneNow(src)));
    app.override.delete(dst);
  }
  commit('Espejo de cuadro');
  say('Pose espejada en ' + pairs.length + ' huesos, cuadro ' + t.toFixed(2) + ' s.');
}
// reescribe el lado contrario en cada cuadro donde el lado origen tiene claves (y en el reposo)
function espejarAnimacion() {
  const { gid, dir } = espejoPart();
  const pairs = mirrorPairs(gid, dir);
  if (!pairs.length) return say('No hay huesos simétricos en esa parte.');
  const prj = app.project;
  let n = 0;
  for (const { src, dst } of pairs) {
    const keys = prj.keysOf(src) || [];
    if (!keys.length) continue;
    const times = [...new Set([0, ...keys.map((k) => k.t)])].sort((a, b) => a - b);
    for (const t of times) {
      const posed = { p: valueAt(src, 'p', t), q: valueAt(src, 'q', t), s: valueAt(src, 's', t) };
      const k = keys.find((x) => Math.abs(x.t - t) < 1e-4);
      prj.setKey(dst, t, mirrorPose(rest.get(src), rest.get(dst), posed), k ? k.e : app.defaultEase);
      n++;
    }
  }
  if (!n) return say('Esa parte no tiene claves en el lado de origen.');
  commit('Espejo de animación');
  say('Animación espejada: ' + n + ' claves en el lado contrario.');
}
$('espFrame').onclick = espejarCuadro;
$('espAll').onclick = espejarAnimacion;

// ---------- modos y pestanas ----------
function setMode(m) {
  if (app.mode === m || !app.ready) return;
  const prev = app.mode;
  app.mode = m;
  $('modePose').classList.toggle('on', m === 'pose'); $('modeVert').classList.toggle('on', m === 'vert');
  $('poseTools').hidden = m !== 'pose';
  if (prev === 'vert') app.vm.leave();
  if (prev === 'peso') app.wm.leave();
  if (m === 'vert') { gizmo.detach(); showTab('vert'); app.vm.enter(); }
  else if (m === 'peso') { gizmo.detach(); showTab('peso'); app.wm.enter(); }
  else { if (app.activeBone) onSelectionChanged(); showTab('obj'); }
  markDirty();
}
app.setMode = setMode;
$('modePose').onclick = () => setMode('pose'); $('modeVert').onclick = () => setMode('vert'); $('vEnter').onclick = () => setMode(app.mode === 'vert' ? 'pose' : 'vert');
function showTab(t) {
  document.querySelectorAll('#tabsR button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  $('panObj').hidden = t !== 'obj'; $('panVert').hidden = t !== 'vert'; $('panLip').hidden = t !== 'lip'; $('panPeso').hidden = t !== 'peso';
}
// la pestana Pesos entra al modo pesos; salir de el vuelve a la pose
document.querySelectorAll('#tabsR button').forEach((b) => {
  b.onclick = () => {
    if (b.dataset.tab === 'peso') setMode('peso');
    else { if (app.mode === 'peso') setMode('pose'); showTab(b.dataset.tab); }
  };
});
document.addEventListener('click', (e) => { if (e.target.closest('button')) e.target.closest('button').blur(); });

// ---------- teclado ----------
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') { if (e.key === 'Escape') e.target.blur(); return; }
  if (!app.ready) return;
  if (app.vm.key(e)) return;
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (ctrl && k === 'y') { e.preventDefault(); redo(); }
  else if (ctrl && k === 'c') { copyKeys(); }
  else if (ctrl && k === 'v') { e.preventDefault(); pasteKeys(); }
  else if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'k' || k === 'i') keySelected();
  else if (k === 'delete' || k === 'backspace') deleteKeys();
  else if (k === 'arrowleft') setTime(app.time - (e.shiftKey ? 10 : 1) / app.project.fps);
  else if (k === 'arrowright') setTime(app.time + (e.shiftKey ? 10 : 1) / app.project.fps);
  else if (k === 'home') setTime(0);
  else if (k === 'end') setTime(app.project.duration);
  else if (k === 'tab') { e.preventDefault(); setMode(app.mode === 'pose' ? 'vert' : 'pose'); }
  else if (app.mode === 'pose' && k === 'g') setGizmoMode('translate');
  else if (app.mode === 'pose' && k === 'r') setGizmoMode('rotate');
  else if (app.mode === 'pose' && k === 's') setGizmoMode('scale');
});

// ---------- bucle ----------
const clock = new THREE.Clock();
let uiAcc = 0, lastRev = -1;
// aplica el cambio de cada pieza a sus huesos proxy: en reposo la malla queda igual y despues se mueve rigidamente con su nodo
function updatePiezas() {
  const objM = app.model.matrixWorld, objInv = objM.clone().invert();
  for (const pz of app.piezas) {
    pz.nodo.updateMatrix();
    const cambio = pz.nodo.matrix.clone().multiply(pz.rest0.clone().invert());
    const mundo = objM.clone().multiply(cambio).multiply(objInv);
    pz.proxies.forEach((q, i) => q.matrixWorld.multiplyMatrices(mundo, pz.src[i].matrixWorld));
    pz.mesh.skeleton.update();
  }
}
function frame(dt) {
  if (!app.ready) { controls.update(); renderer.render(scene, camera); return; }
  if (app.playing) {
    const p = app.project;
    let t = app.time + dt;
    if (t >= p.duration) { if (p.loop) t = t % Math.max(p.duration, 1e-3); else { t = p.duration; togglePlay(false); } }
    app.time = t; app.override.clear(); syncTimeFields(); dirty = true;
  }
  evalPose(app.project, app.time);
  const lf = app.lip ? sampleLip(app.lip.sim, app.time - app.lip.t0) : null;
  if (lf) applyLip(rig, lf, { gestures: app.lip.gestures });
  mouth.update(lf);
  app.model.updateMatrixWorld(true);
  updatePiezas();
  app.vs.apply(app.project.shapes, weightOf);
  app.vm.frame(dt);
  app.wm.frame(dt);
  if (app.mode === 'pose' && gizmo.object === multiPivot && !gizmoDragging) placePivot();
  updateHandles();
  uiAcc += dt;
  if (uiAcc > 0.15) { uiAcc = 0; if (app.mode === 'pose') refreshObj(false); }
  if (dirty || app.playing) { dirty = false; timeline.draw(); }
  controls.update();
  renderer.render(scene, camera);
  void lastRev;
}
function tick() { frame(Math.min(0.1, clock.getDelta())); requestAnimationFrame(tick); }
tick();

// gancho para pruebas
window.animador = { app, evalPose, insertKeys, setTime, commit, undo, redo, bakeLip: () => $('lipBake').click(), setMode, boneNow };

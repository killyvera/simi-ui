// Modo de edicion de vertices: herramientas, operaciones modales G/S/R, edicion proporcional (O), pinceles y panel.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { FALLOFFS } from './verts.js';
import { newShape } from './core.js';

export function initVertexMode(app) {
  const $ = (id) => document.getElementById(id);
  const { vs, view, canvas, camera, controls, scene } = app;
  const st = { tool: 'select', prop: false, R: 0.04, strength: 0.5, circR: 32, fall: 'smooth', xray: false, gizmo: true };
  let modal = null, stroke = null, box = null;
  const ptr = { x: 0, y: 0, inside: false };
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const OWN = THREE.MOUSE;

  // ---- utilidades ----
  const size = () => { const r = canvas.getBoundingClientRect(); return { W: r.width, H: r.height, r }; };
  const local = (e) => { const { r } = size(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function prepare() { const { W, H } = size(); app.model.updateMatrixWorld(true); vs.refreshPosed(camera, W, H); vs.computeVisible(camera, W, H); }
  function rayAt(x, y) { const { W, H } = size(); ndc.set((x / W) * 2 - 1, -(y / H) * 2 + 1); raycaster.setFromCamera(ndc, camera); return raycaster; }
  function hitMesh(x, y) {
    const targets = vs.meshes.map((M) => M.mesh).filter((m) => m.visible);
    const h = rayAt(x, y).intersectObjects(targets, false)[0];
    if (!h) return null;
    h.normalW = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    return h;
  }
  const shape = () => app.activeShape;
  function ensureShape() {
    if (!app.activeShape) {
      const sh = newShape('Forma ' + (app.project.shapes.length + 1)); sh.w = 1;
      app.project.shapes.push(sh); app.activeShape = sh; app.project.touch(); app.renderLabels(); app.commit('Nueva capa'); refreshPanel();
    }
    return app.activeShape;
  }
  const hud = (t) => { $('hud').hidden = !t; if (t) $('hud').textContent = t; };
  const say = app.say;

  // ---- panel ----
  const fallSel = $('falloff');
  for (const [k, v] of Object.entries(FALLOFFS)) fallSel.add(new Option(v, k));
  fallSel.onchange = () => { st.fall = fallSel.value; if (modal) restartModal(); };
  const bind = (id, out, fn, digits = 3) => $(id).addEventListener('input', (e) => { const v = Number(e.target.value); fn(v); $(out).textContent = v.toFixed(digits); });
  bind('brushR', 'brushRv', (v) => { st.R = v; if (modal) restartModal(); });
  bind('brushS', 'brushSv', (v) => { st.strength = v; }, 2);
  bind('circR', 'circRv', (v) => { st.circR = v; }, 0);
  function setR(v) { st.R = Math.min(0.2, Math.max(0.004, v)); $('brushR').value = st.R; $('brushRv').textContent = st.R.toFixed(3); }

  // partes: ver (visibilidad) y editar (sus vertices se pueden seleccionar y mover)
  function buildParts() {
    const box3 = $('partsList'); box3.textContent = '';
    const names = [...new Set(vs.meshes.map((M) => M.name))].sort();
    for (const n of names) {
      const ms = vs.meshes.filter((M) => M.name === n);
      const row = document.createElement('div'); row.className = 'row'; row.style.margin = '1px 0';
      const see = document.createElement('input'); see.type = 'checkbox'; see.checked = ms[0].mesh.visible; see.title = 'Ver';
      see.onchange = () => { ms.forEach((M) => { M.mesh.visible = see.checked; }); };
      const ed = document.createElement('input'); ed.type = 'checkbox'; ed.checked = ms[0].edit; ed.title = 'Editar sus vértices';
      ed.onchange = () => { vs.setEdit(n, ed.checked); refreshSel(); };
      const lab = document.createElement('span'); lab.className = 'grow'; lab.textContent = n.replace(/_mesh$/, '').replaceAll('_', ' ');
      row.append(see, ed, lab); box3.append(row);
    }
    const hd = document.createElement('div'); hd.className = 'muted'; hd.textContent = 'ver · editar'; box3.prepend(hd);
  }
  function refreshPanel() {
    const box2 = $('shapeList'); box2.textContent = '';
    for (const sh of app.project.shapes) {
      const row = document.createElement('div'); row.className = 'shape' + (sh === app.activeShape ? ' act' : '');
      const rad = document.createElement('input'); rad.type = 'radio'; rad.name = 'shapeAct'; rad.checked = sh === app.activeShape; rad.title = 'Capa activa: lo que edites va aquí';
      rad.onclick = () => { app.activeShape = sh; refreshPanel(); app.renderLabels(); };
      const nm = document.createElement('input'); nm.type = 'text'; nm.value = sh.name;
      nm.onchange = () => { sh.name = nm.value.trim() || sh.name; app.renderLabels(); app.commit('Renombrar capa'); };
      const ky = document.createElement('button'); ky.textContent = '◆'; ky.title = 'Clave del peso en el cabezal';
      ky.onclick = () => { app.shapeKeyAt(sh, app.time, app.project.shapeWeight(sh, app.time)); app.commit('Clave de forma'); };
      const del = document.createElement('button'); del.textContent = '✕'; del.title = 'Borrar la capa';
      del.onclick = () => {
        if (!confirm('¿Borrar la capa «' + sh.name + '»?')) return;
        app.project.shapes = app.project.shapes.filter((x) => x !== sh); app.project.touch();
        if (app.activeShape === sh) app.activeShape = app.project.shapes[0] || null;
        vs.bump(); app.commit('Borrar capa'); refreshPanel(); app.renderLabels();
      };
      const w = document.createElement('div'); w.className = 'w rrow'; w.style.margin = '0';
      const lab = document.createElement('span'); lab.textContent = 'Peso';
      const rg = document.createElement('input'); rg.type = 'range'; rg.min = 0; rg.max = 1.5; rg.step = 0.01; rg.value = app.project.shapeWeight(sh, app.time);
      const out = document.createElement('output'); out.textContent = Number(rg.value).toFixed(2);
      rg.oninput = () => {
        const v = Number(rg.value); out.textContent = v.toFixed(2);
        if (sh.keys.length) app.project.setShapeKey(sh, app.time, v, app.defaultEase); else sh.w = v;
        vs.bump(); app.markDirty();
      };
      rg.onchange = () => app.commit('Peso de forma');
      w.append(lab, rg, out);
      const mt = document.createElement('label'); mt.className = 'muted'; mt.style.gridColumn = '1 / -1';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !sh.mute;
      cb.onchange = () => { sh.mute = !cb.checked; vs.bump(); app.commit('Capa visible'); };
      mt.append(cb, document.createTextNode(' visible'));
      row.append(rad, nm, ky, del, w, mt);
      box2.append(row);
    }
    if (!app.project.shapes.length) box2.innerHTML = '<p class="muted">Sin capas. Se crea una al editar vértices.</p>';
    refreshSel();
  }
  function refreshSel() {
    const n = vs.selCount();
    $('selInfo').textContent = n + ' vértice' + (n === 1 ? '' : 's') + ' seleccionado' + (n === 1 ? '' : 's') + (st.prop ? ' · proporcional ' + st.R.toFixed(3) : '') + (vs.mirrorX ? ' · simetría X' : '') + '.';
    const g = vs.single(), sh = shape();
    $('oneVtx').hidden = g < 0 || !sh;
    if (g >= 0 && sh) {
      const d = vs.getDelta(sh, g);
      document.querySelectorAll('[data-v]').forEach((f) => { if (document.activeElement !== f) f.value = String(Math.round(d[Number(f.dataset.v)] * 1e5) / 1e5); });
      $('oneBase').textContent = 'Posición base: ' + [0, 1, 2].map((i) => vs.base[3 * g + i].toFixed(4)).join(', ') + ' · vértice ' + g;
    }
  }
  document.querySelectorAll('[data-v]').forEach((f) => {
    f.onchange = () => {
      const g = vs.single(), sh = shape(); if (g < 0 || !sh) return;
      const v = [0, 1, 2].map((i) => Number(document.querySelector('[data-v="' + i + '"]').value) || 0);
      vs.setDelta(sh, g, v[0], v[1], v[2]); app.commit('Vértice'); app.markDirty();
    };
  });
  $('shapeAdd').onclick = () => {
    const sh = newShape('Forma ' + (app.project.shapes.length + 1)); sh.w = 1;
    app.project.shapes.push(sh); app.activeShape = sh; app.project.touch(); app.commit('Nueva capa'); refreshPanel(); app.renderLabels();
  };
  $('selAll').onclick = () => { prepare(); vs.selectAll(); refreshSel(); };
  $('selNone').onclick = () => { vs.clearSel(); refreshSel(); };
  $('selInv').onclick = () => { prepare(); vs.invertSel(); refreshSel(); };
  $('selGrow').onclick = () => { vs.grow(); refreshSel(); };
  $('selShrink').onclick = () => { vs.shrink(); refreshSel(); };
  $('selReset').onclick = () => { const sh = ensureShape(); if (!vs.selCount()) return say('No hay vértices seleccionados.'); vs.resetSelection(sh); app.commit('Restablecer vértices'); say('Vértices restablecidos en la capa «' + sh.name + '».'); refreshSel(); };
  $('selSmooth').onclick = () => {
    const sh = ensureShape(); if (!vs.selCount()) return say('No hay vértices seleccionados.');
    vs.refreshPosedHook = () => { prepare(); };
    for (let i = 0; i < 3; i++) { vs.refreshPosedHook(); vs.brushStep('smooth', sh, selWeights(), 0.6, false); vs.apply(app.project.shapes, app.weightOf, true); }
    vs.refreshPosedHook = null; app.commit('Suavizar vértices');
  };
  function selWeights() { const w = new Float32Array(vs.G); for (const g of vs.selList()) w[g] = 1; return w; }
  $('vGizmo').onchange = (e) => { st.gizmo = e.target.checked; };

  // ---- botones del visor ----
  function setTool(t) {
    st.tool = t; endStroke(true);
    document.querySelectorAll('#vertTools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    $('circleCur').hidden = t !== 'circle'; ring.visible = false;
    canvas.style.cursor = t === 'select' ? 'crosshair' : 'none';
    say({ select: 'Seleccionar: clic en un vértice, o arrastra una caja. Mayús suma. Alt + arrastrar orbita.', circle: 'Pincel de selección: pinta sobre los vértices. Mayús quita.',
      grab: 'Pincel mover: arrastra sobre la piel.', smooth: 'Pincel suavizar: mantén pulsado sobre la piel.', inflate: 'Pincel inflar: mantén pulsado (Ctrl desinfla).' }[t]);
  }
  document.querySelectorAll('#vertTools [data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
  function setProp(on) {
    st.prop = on; $('vProp').classList.toggle('on', on);
    say(on ? 'Edición proporcional activada (O): los vértices cercanos siguen al seleccionado. Rueda = radio.' : 'Edición proporcional desactivada (O): solo se mueve lo seleccionado.');
    if (modal) restartModal(); refreshSel();
  }
  $('vProp').onclick = () => setProp(!st.prop);
  $('vMirror').onclick = (e) => { vs.mirrorX = !vs.mirrorX; e.currentTarget.classList.toggle('on', vs.mirrorX); refreshSel(); };
  $('vWire').onclick = (e) => { vs.setWire(!vs.wireOn); e.currentTarget.classList.toggle('on', vs.wireOn); };
  $('vXray').onclick = (e) => { st.xray = !st.xray; vs.setXray(st.xray); e.currentTarget.classList.toggle('on', st.xray); };

  // aro del pincel sobre la piel
  const ringGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 65 }, (_, i) => new THREE.Vector3(Math.cos(i / 64 * Math.PI * 2), Math.sin(i / 64 * Math.PI * 2), 0)));
  const ring = new THREE.Line(ringGeo, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, toneMapped: false }));
  ring.renderOrder = 40; ring.visible = false; scene.add(ring);
  let hover = false;

  // ---- gizmo para la seleccion ----
  const pivot = new THREE.Object3D(); scene.add(pivot);
  const vg = new TransformControls(camera, canvas); vg.setSize(0.7); vg.setSpace('world'); scene.add(vg);
  let vgStart = null;
  vg.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
    if (e.value) {
      prepare();
      const list = vs.selList(); if (!list.length) return;
      vgStart = pivot.position.clone();
      vs.beginOp('move', ensureShape(), vs.weightsFromSelection(list, { proportional: st.prop, radius: st.R, type: st.fall }), vgStart);
    } else if (vgStart) { vgStart = null; if (vs.endOp(false)) app.commit('Mover vértices'); }
  });
  vg.addEventListener('objectChange', () => { if (vgStart && vs.op) vs.move(pivot.position.clone().sub(vgStart)); });

  // ---- operaciones modales G / S / R ----
  const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  function projectToScreen(v) { const { W, H } = size(); const p = v.clone().project(camera); return { x: (p.x * 0.5 + 0.5) * W, y: (0.5 - p.y * 0.5) * H }; }
  function planePoint(x, y) {
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(dir, modal.pivot);
    const out = new THREE.Vector3();
    return rayAt(x, y).ray.intersectPlane(plane, out) ? out : null;
  }
  function startModal(kind) {
    if (!vs.selCount()) return say('Selecciona vértices primero (clic, caja o pincel).');
    const sh = ensureShape();
    prepare();
    const list = vs.selList(), pv = vs.centroid(list);
    const weights = vs.weightsFromSelection(list, { proportional: st.prop, radius: st.R, type: st.fall });
    if (!vs.beginOp(kind === 'g' ? 'move' : kind === 's' ? 'scale' : 'rotate', sh, weights, pv)) return;
    vg.detach();
    const sc = projectToScreen(pv);
    modal = { kind, pivot: pv, axis: null, sx: ptr.x, sy: ptr.y, sc, d0: Math.max(8, Math.hypot(ptr.x - sc.x, ptr.y - sc.y)), a0: Math.atan2(ptr.y - sc.y, ptr.x - sc.x), start: null, list };
    modal.start = planePoint(ptr.x, ptr.y);
    hudModal(); updateModal();
  }
  function hudModal() {
    const name = { g: 'Mover', s: 'Escalar', r: 'Rotar' }[modal.kind];
    hud(name + (modal.axis ? ' en ' + modal.axis.toUpperCase() : '') + (st.prop ? ' · proporcional ' + st.R.toFixed(3) + ' (rueda)' : '') + ' — clic o Intro confirma, Esc cancela, X/Y/Z fija el eje');
  }
  function updateModal() {
    if (!modal || !vs.op) return;
    const mask = modal.axis ? AXES[modal.axis] : null;
    if (modal.kind === 'g') {
      const cur = planePoint(ptr.x, ptr.y);
      if (cur && modal.start) vs.move(cur.sub(modal.start), mask);
    } else if (modal.kind === 's') {
      const f = Math.max(0.02, Math.hypot(ptr.x - modal.sc.x, ptr.y - modal.sc.y) / modal.d0);
      vs.scale(f, mask);
    } else {
      const a = Math.atan2(ptr.y - modal.sc.y, ptr.x - modal.sc.x) - modal.a0;
      const axis = mask ? new THREE.Vector3(...mask) : camera.getWorldDirection(new THREE.Vector3()).negate();
      vs.rotate(mask ? a : -a, axis);
    }
  }
  function restartModal() {
    if (!modal) return;
    const { kind, axis } = modal, p = { x: ptr.x, y: ptr.y };
    vs.endOp(true); const keep = modal; modal = null;
    startModal(kind);
    if (modal) { modal.axis = axis; modal.sx = keep.sx; modal.sy = keep.sy; modal.sc = keep.sc; modal.d0 = keep.d0; modal.a0 = keep.a0; modal.start = keep.start; modal.pivot = keep.pivot; hudModal(); updateModal(); }
    void p;
  }
  function endModal(cancel) {
    if (!modal) return;
    const kind = modal.kind;
    const ok = vs.endOp(cancel);
    modal = null; hud('');
    if (ok) { app.commit({ g: 'Mover vértices', s: 'Escalar vértices', r: 'Rotar vértices' }[kind]); }
    else if (cancel) say('Operación cancelada.');
    refreshSel();
  }

  // ---- pinceles ----
  function endStroke(cancel) {
    if (!stroke) return;
    const s = stroke; stroke = null;
    if (s.kind === 'grab') { const ok = vs.endOp(cancel); if (ok) app.commit('Pincel mover'); }
    else if (s.kind === 'smooth' || s.kind === 'inflate') { if (!cancel && s.did) app.commit(s.kind === 'smooth' ? 'Pincel suavizar' : 'Pincel inflar'); }
    else if (s.kind === 'circle') refreshSel();
    if (box) { box = null; $('selBox').remove(); }
  }
  function stepBrush() {
    if (!stroke || (stroke.kind !== 'smooth' && stroke.kind !== 'inflate')) return;
    const h = hitMesh(ptr.x, ptr.y);
    if (!h) return;
    const w = vs.weightsFromPoint(h.point, st.R, st.fall, h.normalW);
    if (vs.brushStep(stroke.kind, ensureShape(), w, st.strength * (stroke.kind === 'smooth' ? 0.6 : 1), stroke.invert)) stroke.did = true;
  }
  function onDown(e) {
    if (app.mode !== 'vert' || e.target !== canvas) return;
    controls.mouseButtons = { LEFT: e.altKey ? OWN.ROTATE : null, MIDDLE: OWN.ROTATE, RIGHT: OWN.PAN };
    const p = local(e); ptr.x = p.x; ptr.y = p.y;
    if (modal) { e.preventDefault(); e.stopPropagation(); endModal(e.button === 2); return; }
    if (e.button !== 0 || e.altKey || vg.axis) return;
    canvas.setPointerCapture(e.pointerId);
    prepare();
    if (st.tool === 'select') {
      const g = vs.nearest(p.x, p.y, 14, st.xray);
      if (g >= 0) {
        if (e.shiftKey || e.ctrlKey) vs.sel[g] = vs.sel[g] ? 0 : 1; else { vs.clearSel(); vs.sel[g] = 1; }
        stroke = { kind: 'click' }; refreshSel();
      } else {
        box = { x0: p.x, y0: p.y, add: e.shiftKey };
        const d = document.createElement('div'); d.id = 'selBox'; view.append(d);
        stroke = { kind: 'box' };
      }
    } else if (st.tool === 'circle') {
      stroke = { kind: 'circle', remove: e.shiftKey };
      vs.circle(p.x, p.y, st.circR, stroke.remove, st.xray); refreshSel();
    } else if (st.tool === 'grab') {
      const h = hitMesh(p.x, p.y); if (!h) return;
      const sh = ensureShape();
      const w = vs.weightsFromPoint(h.point, st.R, st.fall, h.normalW);
      if (!vs.beginOp('move', sh, w, h.point)) return;
      modal = null;
      stroke = { kind: 'grab', start: h.point.clone(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), h.point) };
    } else {
      stroke = { kind: st.tool, invert: e.ctrlKey, did: false };
    }
  }
  function onMove(e) {
    const p = local(e); ptr.x = p.x; ptr.y = p.y; ptr.inside = true; hover = true;
    if (app.mode !== 'vert') return;
    if (modal) { updateModal(); return; }
    if (!stroke) return;
    if (stroke.kind === 'box') {
      const d = $('selBox'), b = box;
      d.style.left = Math.min(b.x0, p.x) + 'px'; d.style.top = Math.min(b.y0, p.y) + 'px'; d.style.width = Math.abs(p.x - b.x0) + 'px'; d.style.height = Math.abs(p.y - b.y0) + 'px';
    } else if (stroke.kind === 'circle') { vs.circle(p.x, p.y, st.circR, e.shiftKey || stroke.remove, st.xray); refreshSel(); }
    else if (stroke.kind === 'grab' && vs.op) {
      const out = new THREE.Vector3();
      if (rayAt(p.x, p.y).ray.intersectPlane(stroke.plane, out)) vs.move(out.sub(stroke.start));
    }
  }
  function onUp(e) {
    if (app.mode !== 'vert' || !stroke) return;
    if (stroke.kind === 'box') {
      const p = local(e);
      if (Math.abs(p.x - box.x0) > 3 || Math.abs(p.y - box.y0) > 3) { prepare(); vs.box(box.x0, box.y0, p.x, p.y, box.add ? 'add' : 'set', st.xray); }
      else if (!box.add) vs.clearSel();
      refreshSel();
    }
    endStroke(false);
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }
  view.addEventListener('pointerdown', onDown, true);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointerleave', () => { ptr.inside = false; hover = false; ring.visible = false; $('circleCur').hidden = true; });
  canvas.addEventListener('pointerenter', () => { if (st.tool === 'circle') $('circleCur').hidden = false; });
  canvas.addEventListener('contextmenu', (e) => { if (app.mode === 'vert') e.preventDefault(); });
  canvas.addEventListener('wheel', (e) => {
    if (app.mode !== 'vert') return;
    if (modal && st.prop) { e.preventDefault(); e.stopPropagation(); setR(st.R * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); restartModal(); hudModal(); }
    else if (e.shiftKey && (st.tool === 'grab' || st.tool === 'smooth' || st.tool === 'inflate')) { e.preventDefault(); e.stopPropagation(); setR(st.R * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }
  }, { capture: true, passive: false });

  // ---- teclado ----
  function key(e) {
    if (app.mode !== 'vert') return false;
    const k = e.key.toLowerCase();
    if (modal) {
      e.preventDefault();
      if (k === 'escape') endModal(true);
      else if (k === 'enter') endModal(false);
      else if (AXES[k]) { modal.axis = modal.axis === k ? null : k; hudModal(); updateModal(); }
      return true;
    }
    if (e.ctrlKey || e.metaKey) {
      if (k === 'i') { prepare(); vs.invertSel(); refreshSel(); return true; }
      if (k === '+' || k === '=' || e.code === 'NumpadAdd') { vs.grow(); refreshSel(); return true; }
      if (k === '-' || e.code === 'NumpadSubtract') { vs.shrink(); refreshSel(); return true; }
      return false;
    }
    if (k === 'o') { setProp(!st.prop); return true; }
    if (k === 'a') { prepare(); e.altKey ? vs.clearSel() : vs.selectAll(); refreshSel(); return true; }
    if (k === 'g' || k === 's' || k === 'r') { startModal(k); return true; }
    if (k === 'escape') { vs.clearSel(); refreshSel(); return true; }
    if (k === 'c') { setTool('circle'); return true; }
    if ('12345'.includes(k) && k.length === 1) { setTool(['select', 'circle', 'grab', 'smooth', 'inflate'][Number(k) - 1]); return true; }
    if (k === '[') { setR(st.R / 1.15); return true; }
    if (k === ']') { setR(st.R * 1.15); return true; }
    return false;
  }

  // ---- ciclo ----
  function enter() {
    ensureShape();
    app.togglePlay(false);
    vs.setWire(true); $('vWire').classList.add('on');
    $('vertTools').hidden = false; $('vertTools2').hidden = false;
    controls.mouseButtons = { LEFT: null, MIDDLE: OWN.ROTATE, RIGHT: OWN.PAN };
    setTool(st.tool);
    buildParts(); refreshPanel();
    say('Modo vértices sobre la pose del cuadro actual. La capa activa es «' + app.activeShape.name + '». Tab vuelve a pose.');
  }
  function leave() {
    endModal(true); endStroke(true); vg.detach();
    $('vertTools').hidden = true; $('vertTools2').hidden = true; hud('');
    vs.setWire(false); vs.points.visible = false; ring.visible = false; $('circleCur').hidden = true; canvas.style.cursor = '';
    controls.mouseButtons = { LEFT: OWN.ROTATE, MIDDLE: OWN.DOLLY, RIGHT: OWN.PAN };
    const sh = app.activeShape;
    if (sh && !sh.keys.length && sh.w === 0) say('La capa «' + sh.name + '» tiene peso 0: ajusta el peso o ponle fotogramas para verla.');
  }
  let infoAcc = 0;
  function frame(dt) {
    vs.syncWire();
    if (app.mode !== 'vert') { vs.points.visible = false; vg.detach(); return; }
    const { W, H } = size();
    vs.refreshPosed(camera, W, H);
    if (stroke) stepBrush();
    vs.pointSize = Math.min(6, Math.max(2, 3.6 * (2.6 / camera.position.distanceTo(controls.target)) * (H / 800)));
    vs.updatePoints(true);
    // gizmo en el centro de la seleccion
    const n = vs.selCount();
    if (st.gizmo && n && !modal && !stroke && (st.tool === 'select' || st.tool === 'circle')) {
      if (!vgStart) pivot.position.copy(vs.centroid(vs.selList()));
      if (vg.object !== pivot) vg.attach(pivot);
    } else if (vg.object && !vgStart) vg.detach();
    // aro del pincel / circulo de seleccion
    const brushy = st.tool === 'grab' || st.tool === 'smooth' || st.tool === 'inflate';
    if (hover && ptr.inside && brushy && !modal && !stroke) {
      const h = hitMesh(ptr.x, ptr.y);
      ring.visible = !!h;
      if (h) { ring.position.copy(h.point); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.normalW); ring.scale.setScalar(st.R); }
    } else if (stroke && brushy && stroke.kind !== 'grab') { /* el aro sigue donde estaba */ } else if (!brushy) ring.visible = false;
    if (st.tool === 'circle') { const c = $('circleCur'); c.hidden = !(hover && ptr.inside); c.style.left = ptr.x + 'px'; c.style.top = ptr.y + 'px'; c.style.width = c.style.height = st.circR * 2 + 'px'; }
    infoAcc += dt; if (infoAcc > 0.25) { infoAcc = 0; refreshSel(); }
  }
  return { enter, leave, frame, key, refreshPanel, state: st };
}

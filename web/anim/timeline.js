// Linea de tiempo: regla con cabezal, una fila por capa/hueso/forma, rombos de fotogramas clave que se seleccionan,
// se arrastran en el tiempo (con ajuste a cuadros) y se borran. Dibuja en un canvas; las etiquetas son DOM.
export const ROW_H = 24;

export class Timeline {
  // els: { canvas, ruler, viewport (zona con scroll vertical), right (columna del canvas) }; app: { project, time, setTime(t), rows (arreglo), selBones:Set, onEdit(label), onSelect() }
  constructor(els, app) {
    this.els = els; this.app = app;
    this.view0 = 0; this.pps = 200;           // inicio visible (s) y pixeles por segundo
    this.sel = new Map();                      // clave -> { kind, owner, row }
    this.drag = null; this.box = null;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.ctx = els.canvas.getContext('2d'); this.rctx = els.ruler.getContext('2d');
    this._bind();
    const ro = new ResizeObserver(() => this.resize()); ro.observe(els.viewport); ro.observe(els.right);
  }
  get project() { return this.app.project; }
  fit() { const w = this.width || 600; this.view0 = 0; this.pps = Math.max(20, (w - 30) / Math.max(0.2, this.project.duration)); this.draw(); }
  resize() {
    const e = this.els, w = Math.max(100, e.right.clientWidth);
    this.width = w; this.rowsH = Math.max(this.app.rows.length * ROW_H, e.viewport.clientHeight - 2);
    e.canvas.width = w * this.dpr; e.canvas.height = this.rowsH * this.dpr; e.canvas.style.width = w + 'px'; e.canvas.style.height = this.rowsH + 'px';
    e.ruler.width = w * this.dpr; e.ruler.height = 28 * this.dpr; e.ruler.style.width = w + 'px'; e.ruler.style.height = '28px';
    this.draw();
  }
  tx(t) { return (t - this.view0) * this.pps; }
  xt(x) { return x / this.pps + this.view0; }
  snap(t) { const f = this.project.fps; return Math.max(0, Math.round(t * f) / f); }

  // ---- seleccion de claves ----
  clearSel() { this.sel.clear(); }
  selectedKeys() { return [...this.sel.entries()].map(([key, v]) => ({ key, ...v })); }
  rowKeys(row) {
    const p = this.project;
    if (row.type === 'bone') return (p.bones.get(row.bone) || []).map((key) => ({ key, kind: 'bone', owner: row.bone, row }));
    if (row.type === 'shape') return row.shape.keys.map((key) => ({ key, kind: 'shape', owner: row.shape, row }));
    if (row.type === 'group') {
      const out = [];
      for (const b of row.bones) for (const key of p.bones.get(b) || []) out.push({ key, kind: 'bone', owner: b, row });
      return out;
    }
    if (row.type === 'shapes') {
      const out = [];
      for (const s of p.shapes) for (const key of s.keys) out.push({ key, kind: 'shape', owner: s, row });
      return out;
    }
    return [];
  }

  // ---- dibujo ----
  draw() {
    if (!this.width) return;
    const { ctx, rctx, dpr } = this, W = this.width, p = this.project, css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, this.rowsH); rctx.clearRect(0, 0, W, 28);
    const rows = this.app.rows;
    // filas
    rows.forEach((r, i) => {
      const y = i * ROW_H;
      ctx.fillStyle = r.type === 'group' || r.type === 'shapes' ? col('--row-group') : (i % 2 ? col('--row-a') : col('--row-b'));
      ctx.fillRect(0, y, W, ROW_H);
      if (r.type === 'bone' && this.app.selBones.has(r.bone)) { ctx.fillStyle = col('--row-sel'); ctx.fillRect(0, y, W, ROW_H); }
      if (r.type === 'shape' && this.app.activeShape === r.shape) { ctx.fillStyle = col('--row-sel'); ctx.fillRect(0, y, W, ROW_H); }
    });
    // rejilla: segundos y cuadros. El paso es el menor que deja al menos 56 px entre marcas con texto
    const fps = p.fps, cands = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 30, 60];
    const step = cands.find((c) => c * this.pps >= 56) || 60;
    const sub = step > 1 / fps + 1e-9 ? step / (step >= 1 ? 5 : 5) : 0;
    const t0 = Math.floor(this.view0 / step) * step;
    rctx.font = '10px system-ui'; rctx.fillStyle = col('--muted'); rctx.textBaseline = 'top';
    for (let t = t0; this.tx(t) < W; t += step) {
      const x = Math.round(this.tx(t)) + 0.5;
      const major = Math.abs(t - Math.round(t)) < 1e-6;
      ctx.strokeStyle = major ? col('--grid-major') : col('--grid');
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.rowsH); ctx.stroke();
      rctx.strokeStyle = col('--grid-major'); rctx.beginPath(); rctx.moveTo(x, 16); rctx.lineTo(x, 28); rctx.stroke();
      rctx.fillText(step < 1 ? (Math.abs(t - Math.round(t)) < 1e-6 ? Math.round(t) + ' s' : Math.round(t * fps) + ' f') : Math.round(t) + ' s', x + 3, 3);
      if (sub) for (let k = 1; k < 5; k++) { const xs = Math.round(this.tx(t + sub * k)) + 0.5; rctx.beginPath(); rctx.moveTo(xs, 22); rctx.lineTo(xs, 28); rctx.stroke(); }
    }
    // fuera de la duracion
    const xe = this.tx(p.duration);
    if (xe < W) { ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(Math.max(0, xe), 0, W - Math.max(0, xe), this.rowsH); rctx.fillStyle = 'rgba(0,0,0,.28)'; rctx.fillRect(Math.max(0, xe), 0, W - Math.max(0, xe), 28); }
    // claves
    rows.forEach((r, i) => {
      const y = i * ROW_H + ROW_H / 2;
      const seen = [];
      for (const k of this.rowKeys(r)) {
        const x = this.tx(k.key.t);
        if (x < -8 || x > W + 8) continue;
        const sel = this.sel.has(k.key);
        if (r.type === 'group' || r.type === 'shapes') {          // resumen: una marca por instante
          if (seen.some((s) => Math.abs(s.x - x) < 0.5)) { if (sel) seen.find((s) => Math.abs(s.x - x) < 0.5).sel = true; continue; }
          seen.push({ x, sel, e: k.key.e });
          continue;
        }
        this.diamond(x, y, r.color, sel, k.key.e, 6);
      }
      for (const s of seen) this.diamond(s.x, y, r.color, s.sel, s.e, 5, true);
    });
    // cuadro de seleccion
    if (this.box) { const b = this.box; ctx.fillStyle = 'rgba(240,138,82,.15)'; ctx.strokeStyle = col('--accent'); ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); }
    // cabezal
    const xh = this.tx(this.app.time);
    ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(xh, 0); ctx.lineTo(xh, this.rowsH); ctx.stroke(); ctx.lineWidth = 1;
    rctx.fillStyle = '#ff4d4d'; rctx.beginPath(); rctx.moveTo(xh - 6, 13); rctx.lineTo(xh + 6, 13); rctx.lineTo(xh, 27); rctx.closePath(); rctx.fill();
    rctx.strokeStyle = '#ff4d4d'; rctx.beginPath(); rctx.moveTo(xh, 13); rctx.lineTo(xh, 28); rctx.stroke();
    // cuadro actual en el cabezal
    rctx.fillStyle = col('--ink'); rctx.textBaseline = 'top';
  }
  diamond(x, y, color, sel, ease, r, summary) {
    const c = this.ctx;
    c.beginPath();
    if (ease === 'step') c.rect(x - r + 1, y - r + 1, 2 * r - 2, 2 * r - 2);
    else if (ease === 'smooth') c.arc(x, y, r - 0.5, 0, Math.PI * 2);
    else { c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); }
    c.fillStyle = sel ? '#fff' : color; c.globalAlpha = summary && !sel ? 0.75 : 1; c.fill(); c.globalAlpha = 1;
    c.lineWidth = sel ? 2 : 1; c.strokeStyle = sel ? '#f08a52' : 'rgba(0,0,0,.55)'; c.stroke(); c.lineWidth = 1;
  }

  // ---- interaccion ----
  _pos(e, el) { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  hit(x, y) {
    const i = Math.floor(y / ROW_H), row = this.app.rows[i];
    if (!row) return { row: null };
    let best = null, bd = 8;
    for (const k of this.rowKeys(row)) {
      const d = Math.abs(this.tx(k.key.t) - x);
      if (d < bd) { bd = d; best = k; }
    }
    return { row, i, k: best };
  }
  // las claves que comparten instante con k en una fila resumen (grupo) se mueven juntas
  group(k) {
    const row = k.row;
    if (row.type !== 'group' && row.type !== 'shapes') return [k];
    return this.rowKeys(row).filter((o) => Math.abs(o.key.t - k.key.t) < 1e-4);
  }
  _bind() {
    const { canvas, ruler, viewport: scroller } = this.els, app = this.app;
    const scrub = (e) => { const { x } = this._pos(e, ruler); app.setTime(this.snap(this.xt(x))); };
    ruler.addEventListener('pointerdown', (e) => { ruler.setPointerCapture(e.pointerId); this.scrubbing = true; scrub(e); });
    ruler.addEventListener('pointermove', (e) => { if (this.scrubbing) scrub(e); });
    ruler.addEventListener('pointerup', () => { this.scrubbing = false; });

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const { x, y } = this._pos(e, canvas), h = this.hit(x, y);
      if (h.k) {
        const grp = this.group(h.k);
        const already = this.sel.has(h.k.key);
        if (e.shiftKey) { if (already) grp.forEach((g) => this.sel.delete(g.key)); else grp.forEach((g) => this.sel.set(g.key, g)); }
        else if (!already) { this.sel.clear(); grp.forEach((g) => this.sel.set(g.key, g)); }
        if (h.row && h.row.type === 'bone') { app.selBones.clear(); app.selBones.add(h.row.bone); }
        if (h.row && h.row.type === 'shape') app.activeShape = h.row.shape;
        this.drag = { x0: x, t0: this.xt(x), items: [...this.sel.values()].map((v) => ({ v, t: v.key.t })), moved: false };
        app.onSelect();
      } else {
        if (!e.shiftKey) this.sel.clear();
        this.box = { x0: x, y0: y, x1: x, y1: y, add: e.shiftKey };
        if (h.row && (h.row.type === 'bone' || h.row.type === 'group')) { app.selectRow(h.row, e); }
        if (h.row && h.row.type === 'shape') app.activeShape = h.row.shape;
        app.onSelect();
      }
      this.draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      const { x, y } = this._pos(e, canvas);
      if (this.drag) {
        const d = this.drag, dt = this.snap(this.xt(x)) - this.snap(d.t0);
        if (!d.moved && Math.abs(x - d.x0) < 3) return;
        d.moved = true;
        for (const it of d.items) it.v.key.t = Math.max(0, Math.round((it.t + dt) * this.project.fps) / this.project.fps);
        this.project.touch(); app.onScrub && app.onScrub();
        this.draw();
      } else if (this.box) {
        const b = this.box; b.x1 = x; b.y1 = y;
        this.draw();
      }
    });
    const end = () => {
      if (this.drag) {
        const d = this.drag; this.drag = null;
        if (d.moved) {
          const p = this.project;
          for (const [b] of p.bones) p.sortKeys(b);
          for (const s of p.shapes) { s.keys.sort((a, c) => a.t - c.t); }
          const last = Math.max(0, ...d.items.map((it) => it.v.key.t)); if (last > p.duration) p.duration = last;
          p.touch(); app.onEdit('Mover fotogramas');
        }
      }
      if (this.box) {
        const b = this.box; this.box = null;
        if (Math.abs(b.x1 - b.x0) > 3 || Math.abs(b.y1 - b.y0) > 3) {
          const lx = Math.min(b.x0, b.x1), hx = Math.max(b.x0, b.x1), ly = Math.min(b.y0, b.y1), hy = Math.max(b.y0, b.y1);
          app.rows.forEach((r, i) => {
            const y = i * ROW_H + ROW_H / 2;
            if (y < ly || y > hy) return;
            for (const k of this.rowKeys(r)) { const x = this.tx(k.key.t); if (x >= lx && x <= hx) this.sel.set(k.key, k); }
          });
          app.onSelect();
        }
      }
      this.draw();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('dblclick', (e) => {
      const { x, y } = this._pos(e, canvas), h = this.hit(x, y);
      if (h.row && !h.k) app.insertAt(h.row, this.snap(this.xt(x)));
    });
    scroller.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.altKey) {
        e.preventDefault();
        const { x } = this._pos(e, canvas), t = this.xt(x);
        this.pps = Math.min(3000, Math.max(15, this.pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        this.view0 = Math.max(0, t - x / this.pps);
        this.draw();
      } else if (e.shiftKey) {
        e.preventDefault();
        this.view0 = Math.max(0, this.view0 + (e.deltaY || e.deltaX) / this.pps);
        this.draw();
      }
    }, { passive: false });
  }
}

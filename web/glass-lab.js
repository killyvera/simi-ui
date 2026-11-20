// glass-lab.js: Laboratorio óptico del tema "Vidrio líquido" (panel flotante, como el de la demo de referencia).
// Ajusta en vivo el motor de liquid-glass.js: modo de renderizado (óptica real / blur plano), física (menisco / esfera con
// Snell 3D), refracción, grosor del menisco, índice de refracción, aberración cromática, desenfoque óptico y reflejo Fresnel.
// Los valores se recuerdan en este navegador. Se abre desde Configuración > Tema (solo con el tema glass).
import { getOptics, setOptics, resetOptics, OPTICS_LIMITS, iorName, lensMapData } from './liquid-glass.js';

let lab = null;
let fpsRaf = 0;

const SLIDERS = [
  { k: 'refraction', name: 'Refracción', fmt: (v) => `${v}` },
  { k: 'bevel', name: 'Grosor del menisco', fmt: (v) => `${v} px`, only: 'meniscus' },
  { k: 'ior', name: 'Índice de refracción (IOR)', fmt: (v) => `${v.toFixed(2)} · ${iorName(v)}`, only: 'sphere' },
  { k: 'chroma', name: 'Aberración cromática', fmt: (v) => `${v} %` },
  { k: 'blur', name: 'Desenfoque óptico', fmt: (v) => `${v.toFixed(1)} px` },
  { k: 'fresnel', name: 'Reflejo Fresnel', fmt: (v) => `${v} %` },
];

function seg(label, key, options) {
  const wrap = document.createElement('div');
  wrap.className = 'lab-field';
  wrap.innerHTML = `<div class="lab-lbl"><span></span><output></output></div><div class="lab-seg" role="radiogroup"></div>`;
  wrap.querySelector('span').textContent = label;
  const g = wrap.querySelector('.lab-seg');
  g.setAttribute('aria-label', label);
  for (const [id, name] of options) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.v = id; b.setAttribute('role', 'radio'); b.textContent = name;
    b.addEventListener('click', () => setOptics({ [key]: id }));
    g.appendChild(b);
  }
  return wrap;
}

function slider({ k, name }) {
  const [min, max, step] = OPTICS_LIMITS[k];
  const wrap = document.createElement('label');
  wrap.className = 'lab-field';
  wrap.dataset.k = k;
  wrap.innerHTML = `<div class="lab-lbl"><span></span><output></output></div><input type="range">`;
  wrap.querySelector('span').textContent = name;
  const input = wrap.querySelector('input');
  Object.assign(input, { min, max, step });
  input.addEventListener('input', () => setOptics({ [k]: Number(input.value) }));
  return wrap;
}

/** Vista del mapa de desplazamiento (R = X, G = Y) con los parámetros actuales, en una tarjeta de muestra. */
function drawMap(canvas) {
  const o = getOptics();
  const w = canvas.width, h = canvas.height;
  const chroma = o.chroma / 100;
  const data = lensMapData(w, h, 18, o.bevel * (w / 340), Math.max(1, o.refraction * (1 + chroma)), o.physics, o.ior);
  canvas.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
}

function build() {
  lab = document.createElement('aside');
  lab.className = 'lg-lab';
  lab.setAttribute('aria-label', 'Laboratorio óptico');
  lab.innerHTML = `
    <header class="lab-head" title="Arrastra para mover">
      <i class="ti ti-flask" aria-hidden="true"></i>
      <div class="lab-ttl"><b>Laboratorio óptico</b><small class="lab-fps">— fps</small></div>
      <button type="button" class="lab-ic lab-min" aria-label="Contraer" aria-expanded="true"><i class="ti ti-chevron-down" aria-hidden="true"></i></button>
      <button type="button" class="lab-ic lab-x" aria-label="Cerrar laboratorio"><i class="ti ti-x" aria-hidden="true"></i></button>
    </header>
    <div class="lab-body"></div>
    <footer class="lab-foot"><button type="button" class="lab-reset">Restablecer óptica</button><span class="lab-badge"></span></footer>`;
  const body = lab.querySelector('.lab-body');
  const mode = seg('Modo de renderizado', 'mode', [['liquid', 'Óptica real'], ['classic', 'Blur plano']]);
  const phys = seg('Física de refracción', 'physics', [['meniscus', 'Menisco'], ['sphere', 'Esfera 3D']]);
  body.append(mode, phys);
  const sliders = SLIDERS.map((d) => { const el = slider(d); body.appendChild(el); return { d, el }; });
  const dbg = document.createElement('details');
  dbg.className = 'lab-map';
  dbg.innerHTML = '<summary>Mapa de desplazamiento (R = X, G = Y)</summary><canvas width="170" height="110"></canvas><p>Gris = sin desplazamiento. Clamping dentro de [2, W−3] para el canal con más dispersión.</p>';
  body.appendChild(dbg);
  const canvas = dbg.querySelector('canvas');
  dbg.addEventListener('toggle', () => dbg.open && drawMap(canvas));

  const sync = () => {
    const o = getOptics();
    for (const [g, key] of [[mode, 'mode'], [phys, 'physics']]) {
      g.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === o[key]; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    }
    mode.querySelector('output').textContent = o.mode === 'liquid' ? 'Óptica real' : 'Blur plano';
    phys.querySelector('output').textContent = o.physics === 'sphere' ? 'Snell 3D + Schlick' : 'Menisco perimetral';
    for (const { d, el } of sliders) {
      el.hidden = !!d.only && d.only !== o.physics;
      const input = el.querySelector('input');
      if (Number(input.value) !== o[d.k]) input.value = o[d.k];
      el.querySelector('output').textContent = d.fmt(o[d.k]);
    }
    body.classList.toggle('lab-off', o.mode === 'classic');
    phys.classList.toggle('lab-dim', o.mode === 'classic');
    lab.querySelector('.lab-badge').textContent = o.mode === 'classic' ? 'Blur plano 16 px' : `${o.physics === 'sphere' ? 'Esfera' : 'Menisco'} · SDF 1:1 · clamping`;
    if (dbg.open) drawMap(canvas);
  };
  sync();
  addEventListener('opticschange', sync);
  lab.__sync = sync;

  lab.querySelector('.lab-x').addEventListener('click', closeLab);
  lab.querySelector('.lab-reset').addEventListener('click', resetOptics);
  const min = lab.querySelector('.lab-min');
  min.addEventListener('click', () => {
    const c = lab.classList.toggle('collapsed');
    min.setAttribute('aria-expanded', String(!c));
    min.setAttribute('aria-label', c ? 'Expandir' : 'Contraer');
  });
  drag(lab, lab.querySelector('.lab-head'));
  document.body.appendChild(lab);
  fps(lab.querySelector('.lab-fps'));
}

/** Arrastre con Pointer Events y translate3d (compositor, 60 fps), sin salir de la ventana. */
function drag(el, handle) {
  let x = 0, y = 0, sx = 0, sy = 0, ox = 0, oy = 0, on = false;
  const place = (nx, ny) => {
    const r = el.getBoundingClientRect();
    const baseL = r.left - x, baseT = r.top - y;   // posicion sin desplazamiento
    x = Math.max(-baseL, Math.min(innerWidth - r.width - baseL, nx));
    y = Math.max(-baseT, Math.min(innerHeight - r.height - baseT, ny));
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  };
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    on = true; sx = e.clientX; sy = e.clientY; ox = x; oy = y;
    handle.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
  });
  handle.addEventListener('pointermove', (e) => { if (on) place(ox + e.clientX - sx, oy + e.clientY - sy); });
  const stop = (e) => { if (!on) return; on = false; el.classList.remove('dragging'); try { handle.releasePointerCapture(e.pointerId); } catch (err) { /* ya liberado */ } };
  handle.addEventListener('pointerup', stop);
  handle.addEventListener('pointercancel', stop);
  addEventListener('resize', () => lab && place(x, y));
}

/** Medidor de cuadros por segundo mientras el laboratorio esta abierto (para ver el costo de cada ajuste). */
function fps(out) {
  let frames = 0, t0 = performance.now();
  const tick = (now) => {
    frames++;
    if (now - t0 >= 500) { out.textContent = `${Math.round((frames * 1000) / (now - t0))} fps`; frames = 0; t0 = now; }
    fpsRaf = requestAnimationFrame(tick);
  };
  fpsRaf = requestAnimationFrame(tick);
}

export function openLab() {
  if (lab) { lab.classList.remove('collapsed'); return; }
  build();
  dispatchEvent(new CustomEvent('labchange', { detail: true }));
}
export function closeLab() {
  if (!lab) return;
  removeEventListener('opticschange', lab.__sync);
  cancelAnimationFrame(fpsRaf);
  lab.remove();
  lab = null;
  dispatchEvent(new CustomEvent('labchange', { detail: false }));
}
export const isLabOpen = () => !!lab;

// el laboratorio solo existe con el tema glass
addEventListener('themechange', () => { if (document.documentElement.dataset.theme !== 'glass') closeLab(); });

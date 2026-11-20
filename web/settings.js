// settings.js: panel de Configuracion en la mitad derecha (mismo patron que Resumen: Simi se hace a un lado).
// Es una lista de SECCIONES: para agregar otra opcion basta un objeto { id, title, render(host) } en SECTIONS.
import { THEMES, MODES, getTheme, setTheme, getModePref, getMode, setMode } from './themes.js';
import { HOMES, getHome, setHome } from './home-layouts.js';
import { getPane } from './stage.js';
import { canInstall, isInstalled, onInstallChange, promptInstall } from './pwa.js';
import { UI_MODES, UI_PARTS, PART_CHOICES, getUiMode, setUiMode, getPart, setPart, resolve, canRender3D } from './ui-mode.js';

const SECTIONS = [
  { id: 'theme', title: 'Tema', icon: 'ti ti-palette', render(host) {
    const list = document.createElement('div');
    list.className = 'opts';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Tema');
    for (const t of THEMES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'opt'; b.dataset.t = t.id; b.setAttribute('role', 'radio');
      b.innerHTML = `<span class="sw"></span><span class="tx"><b></b><small></small></span><i class="ti ti-circle-check ck" aria-hidden="true"></i>`;
      b.querySelector('b').textContent = t.name;
      b.querySelector('small').textContent = t.desc;
      b.addEventListener('click', () => setTheme(t.id));
      list.appendChild(b);
    }
    const sync = () => list.querySelectorAll('.opt').forEach((b) => { const on = b.dataset.t === getTheme(); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    sync();
    addEventListener('themechange', sync);
    host.appendChild(list);
    // tema glass: laboratorio optico para ajustar a mano la refraccion, el menisco, la aberracion cromatica, etc.
    const lab = document.createElement('button');
    lab.type = 'button'; lab.className = 'opt cfg-lab';
    lab.innerHTML = '<i class="ti ti-flask ico" aria-hidden="true"></i><span class="tx"><b>Laboratorio óptico</b><small>Refracción, menisco, esfera 3D, aberración cromática, desenfoque y Fresnel</small></span><i class="ti ti-external-link ck" aria-hidden="true"></i>';
    lab.addEventListener('click', async () => (await import('./glass-lab.js')).openLab());
    const labSync = () => { lab.hidden = getTheme() !== 'glass'; };
    labSync();
    addEventListener('themechange', labSync);
    host.appendChild(lab);
  } },
  { id: 'mode', title: 'Modo', icon: 'ti ti-sun-moon', render(host) {
    const list = document.createElement('div');
    list.className = 'opts';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Modo');
    for (const m of MODES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'opt'; b.dataset.m = m.id; b.setAttribute('role', 'radio');
      b.innerHTML = `<i class="${m.icon} ico" aria-hidden="true"></i><span class="tx"><b></b><small></small></span><i class="ti ti-circle-check ck" aria-hidden="true"></i>`;
      b.querySelector('b').textContent = m.name;
      b.querySelector('small').textContent = m.desc;
      b.addEventListener('click', () => setMode(m.id));
      list.appendChild(b);
    }
    // en Automatico se dice cual modo aplica ahora mismo
    const sync = () => list.querySelectorAll('.opt').forEach((b) => {
      const on = b.dataset.m === getModePref();
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
      if (b.dataset.m === 'auto') b.querySelector('small').textContent = `Sigue al dispositivo: ahora ${getMode() === 'dark' ? 'Oscuro' : 'Claro'}`;
    });
    sync();
    addEventListener('modechange', sync);
    host.appendChild(list);
  } },
  { id: 'home', title: 'Diseño del inicio', icon: 'ti ti-layout-dashboard', render(host) {
    const list = document.createElement('div');
    list.className = 'opts';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Diseño del inicio');
    for (const h of HOMES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'opt'; b.dataset.h = h.id; b.setAttribute('role', 'radio');
      b.innerHTML = `<span class="sw"></span><span class="tx"><b></b><small></small></span><i class="ti ti-circle-check ck" aria-hidden="true"></i>`;
      b.querySelector('b').textContent = h.name;
      b.querySelector('small').textContent = h.desc;
      b.addEventListener('click', () => setHome(h.id));
      list.appendChild(b);
    }
    const sync = () => list.querySelectorAll('.opt').forEach((b) => { const on = b.dataset.h === getHome(); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    sync();
    addEventListener('homechange', sync);
    host.appendChild(list);
  } },
  // 2D o 3D: ajuste global y, en Avanzado, por tipo de pieza (ui-mode.js)
  { id: 'ui', title: 'Interfaz 3D', icon: 'ti ti-cube', render(host) {
    const list = document.createElement('div');
    list.className = 'opts';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Interfaz 3D');
    for (const m of UI_MODES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'opt'; b.dataset.m = m.id; b.setAttribute('role', 'radio');
      b.innerHTML = `<i class="${m.icon} ico" aria-hidden="true"></i><span class="tx"><b></b><small></small></span><i class="ti ti-circle-check ck" aria-hidden="true"></i>`;
      b.querySelector('b').textContent = m.name;
      b.querySelector('small').textContent = m.desc;
      b.addEventListener('click', () => setUiMode(m.id));
      list.appendChild(b);
    }
    host.appendChild(list);
    if (!canRender3D()) {
      const p = document.createElement('p');
      p.className = 'cfg-note';
      p.innerHTML = '<i class="ti ti-alert-triangle" aria-hidden="true"></i> Este dispositivo no dibuja WebGL: los iconos y el celular salen planos aunque elijas 3D.';
      host.appendChild(p);
    }
    const adv = document.createElement('details');
    adv.className = 'cfg-adv';
    adv.innerHTML = '<summary><i class="ti ti-adjustments" aria-hidden="true"></i> Avanzado: por tipo de pieza <i class="ti ti-chevron-down cv" aria-hidden="true"></i></summary>';
    const rows = [];
    for (const p of UI_PARTS) {
      const row = document.createElement('div');
      row.className = 'cfg-row';
      row.innerHTML = `<i class="${p.icon}" aria-hidden="true"></i><span class="tx"><b></b><small></small></span><div class="seg" role="radiogroup"></div>`;
      row.querySelector('b').textContent = p.name;
      row.querySelector('small').textContent = p.desc;
      const seg = row.querySelector('.seg');
      seg.setAttribute('aria-label', p.name);
      for (const c of PART_CHOICES) {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.c = c.id; b.setAttribute('role', 'radio'); b.textContent = c.name;
        b.addEventListener('click', () => setPart(p.id, c.id));
        seg.appendChild(b);
      }
      adv.appendChild(row);
      rows.push({ p, row, seg });
    }
    host.appendChild(adv);
    const sync = () => {
      list.querySelectorAll('.opt').forEach((b) => { const on = b.dataset.m === getUiMode(); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
      for (const { p, row, seg } of rows) {
        const now = resolve(p.id), want = getPart(p.id);
        row.dataset.now = now;
        seg.querySelectorAll('button').forEach((b) => {
          const on = b.dataset.c === want;
          b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
          // Auto muestra lo que resulta (sigue al global y al WebGL del dispositivo)
          if (b.dataset.c === 'auto') b.textContent = 'Auto · ' + now.toUpperCase();
        });
      }
    };
    sync();
    addEventListener('uichange', sync);
  } },
  { id: 'app', title: 'Aplicación', icon: 'ti ti-download', render(host) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt';
    btn.innerHTML = '<i class="ti ti-download" aria-hidden="true"></i><span class="tx"><b></b><small></small></span>';
    const title = btn.querySelector('b');
    const note = btn.querySelector('small');
    const sync = () => {
      if (!btn.isConnected) return;
      if (isInstalled()) {
        title.textContent = 'App instalada';
        note.textContent = 'Ya está en este dispositivo';
        btn.disabled = true;
        return;
      }
      const ok = canInstall();
      title.textContent = 'Instalar app';
      note.textContent = ok ? 'Agrégala a la pantalla de inicio' : 'El navegador no ofrece instalar desde aquí';
      btn.disabled = !ok;
    };
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const outcome = await promptInstall();
      if (outcome !== 'accepted') sync();
    });
    onInstallChange(sync);
    host.appendChild(btn);
  } },
];

export function createSettings(simi, { onLayout = () => {} } = {}) {
  const pane = getPane();
  let win = null, isOpen = false;

  function build() {
    win = document.createElement('section');
    win.className = 'win settingsWin';
    win.innerHTML = '<header><div><h2>Configuración</h2><p>Personaliza a Dr. Simi</p></div><button type="button" class="x" aria-label="Cerrar configuración"><i class="ti ti-x" aria-hidden="true"></i></button></header><div class="winBody"></div>';
    const body = win.querySelector('.winBody');
    for (const s of SECTIONS) {
      const sec = document.createElement('section');
      sec.className = 'cfg';
      sec.innerHTML = `<h3><i class="${s.icon}" aria-hidden="true"></i> ${s.title}</h3>`;
      s.render(sec);
      body.appendChild(sec);
    }
    win.querySelector('.x').addEventListener('click', close);
    pane.appendChild(win);
    requestAnimationFrame(() => win && win.classList.add('open'));
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    build();
    simi.expr('feliz', 1.2);
    onLayout('side');
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    simi.expr('neutro');
    if (win) win.remove();
    win = null;
    onLayout('center');
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open, close, toggle: () => (isOpen ? close() : open()), get isOpen() { return isOpen; } };
}

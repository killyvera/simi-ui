// settings.js: panel de Configuracion en la mitad derecha (mismo patron que Resumen: Simi se hace a un lado).
// Es una lista de SECCIONES: para agregar otra opcion basta un objeto { id, title, render(host) } en SECTIONS.
import { THEMES, getTheme, setTheme } from './themes.js';
import { getPane } from './stage.js';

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

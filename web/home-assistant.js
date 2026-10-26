// home-assistant.js: inicio "Asistente" a pantalla completa, sin menu orbital. La marca y el estado van en texto plano arriba;
// la barra de consulta es una pieza de cristal 3D suelta (mismo lenguaje que la card de colorimetria del mapa, .cl-card) que se
// inclina con el puntero; los accesos son iconos 3D (icon3d.js) con su nombre debajo. Simi se dibuja en el hueco central: su
// canvas va por encima (z 30 contra 29).
//
//   const home = createAssistantHome({ items, onSelect, onAsk, onListen });   items: [{ id, label, icon, faces?, faceColors? }]
//   home.show() / home.hide()   home.slot() -> DOMRect del hueco de Simi   home.el
//   home.reveal({ onAvatar(k) })  cuando Simi ya cargo: espera los iconos y hace la entrada; onAvatar(1) = presenta a Simi
//                                 con animacion, onAvatar(0) = mostrarla sin animacion
import { createIcons3D } from './icon3d.js';

export function createAssistantHome({ items = [], onSelect = () => {}, onAsk = () => {}, onListen = () => {} } = {}) {
  const el = document.createElement('section');
  el.className = 'ahome';
  el.setAttribute('aria-label', 'Inicio de Dr. Simi AI Assistant');
  el.innerHTML = `
    <header class="ah-top">
      <div class="ah-brand"><img src="/icons/icon.svg" alt="" width="28" height="28"><div><b>Dr. Simi</b><small>AI Assistant</small></div></div>
      <div class="ah-status"><span class="ah-dot" aria-hidden="true"></span><span>En línea</span>
        <button type="button" class="ah-gear" aria-label="Configuración"><i class="ti ti-settings" aria-hidden="true"></i></button></div>
    </header>
    <div class="ah-stage">
      <div class="ah-avatar" aria-hidden="true"><i class="ah-pedestal"></i></div>
      <h1>Hola, soy Dr. Simi</h1>
      <p class="ah-sub">Estoy aquí para ayudarte a analizar, explorar y encontrar información relevante.</p>
    </div>
    <div class="ah-tilt ah-ask-tilt"><form class="ah-3d ah-ask" style="--i:2" autocomplete="off">
      <button type="button" class="ah-mic" aria-label="Hablar con Dr. Simi"><i class="ti ti-microphone" aria-hidden="true"></i></button>
      <input name="q" maxlength="500" placeholder="Habla o escribe tu consulta…" aria-label="Habla o escribe tu consulta">
      <button class="ah-send" aria-label="Enviar"><i class="ti ti-send" aria-hidden="true"></i></button>
    </form></div>
    <nav class="ah-tiles" aria-label="Funciones"></nav>`;
  const tiles = el.querySelector('.ah-tiles');
  const tileEls = items.map((it, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ah-tile'; b.style.setProperty('--i', i);
    b.innerHTML = `<span class="ah-ic"><i class="${it.icon}" aria-hidden="true"></i></span><span class="ah-lb"></span>`;
    b.querySelector('.ah-lb').textContent = it.label;
    b.addEventListener('click', () => { icons?.pulse(i); onSelect(it.id); });
    tiles.appendChild(b);
    return b;
  });
  el.querySelector('.ah-gear').addEventListener('click', () => onSelect('settings'));
  el.querySelector('.ah-mic').addEventListener('click', () => onListen());
  const form = el.querySelector('.ah-ask');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = form.q.value.trim();
    if (!t) return;
    form.q.value = '';
    onAsk(t);
  });

  // cada pieza se inclina hacia el puntero y el brillo la sigue, igual que .cl-card
  for (const node of el.querySelectorAll('.ah-3d')) {
    node.addEventListener('pointermove', (e) => {
      const r = node.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      node.style.setProperty('--ry', (x * 18).toFixed(2) + 'deg');
      node.style.setProperty('--rx', (-y * 16).toFixed(2) + 'deg');
      node.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
    });
    node.addEventListener('pointerleave', () => {
      node.style.removeProperty('--ry');
      node.style.removeProperty('--rx');
      node.style.removeProperty('--mx');
    });
  }

  el.setAttribute('inert', '');
  document.body.appendChild(el);
  const slotEl = el.querySelector('.ah-avatar');
  let on = false;

  // iconos de los accesos en 3D; si no hay WebGL o no carga el SVG se quedan los iconos de la fuente
  const canvas = document.createElement('canvas');
  canvas.className = 'ah-icons3d';
  canvas.setAttribute('aria-hidden', 'true');
  el.prepend(canvas);
  let icons = null, iconsReady = Promise.resolve(false);
  try {
    icons = createIcons3D(canvas, tileEls.map((b, i) => ({
      el: b.querySelector('.ah-ic'),
      name: items[i].icon.replace(/^ti ti-/, ''),
      names: items[i].faces, colors: items[i].faceColors,   // un acceso puede ser un icono que cambia de carita (Sentiment)
      hover: () => b.matches(':hover') || b.matches(':focus-visible'),
    })));
    iconsReady = icons.ready.then(() => { el.classList.add('icons3d'); return true; }, () => { icons.stop(); icons = null; return false; });
  } catch (e) { icons = null; }

  // Entrada con ritmo (segundos desde que todo esta cargado). Los mismos tiempos los usa el CSS de .intro (--t*).
  const T = { avatar: 0.1, title: 0.65, sub: 0.82, ask: 1.0, icons: 1.25, header: 1.75, end: 2.8 };
  for (const [k, v] of Object.entries(T)) el.style.setProperty('--t-' + k, v + 's');
  let ready = false, introTimer = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timeout = (ms) => new Promise((ok) => setTimeout(() => ok(false), ms));

  /** Espera a que carguen los iconos 3D (con tope) y, si el inicio esta visible, presenta todo en secuencia. */
  async function reveal({ onAvatar = () => {} } = {}) {
    if (ready) return;
    const ok = await Promise.race([iconsReady, timeout(4000)]);
    if (!ok) { el.classList.add('icons-flat'); icons?.stop(); icons = null; }
    ready = true;
    if (!on) { el.classList.add('ready'); onAvatar(0); return; }
    el.classList.add('ready', 'intro');
    icons?.start(reduced ? null : { delay: T.icons, stagger: 0.11, dur: 0.9 });
    setTimeout(() => onAvatar(reduced ? 0 : 1), T.avatar * 1000);
    introTimer = setTimeout(() => el.classList.remove('intro'), T.end * 1000);
  }

  return {
    el, reveal,
    show() {
      if (on) return;
      on = true; el.classList.add('on'); el.removeAttribute('inert');
      if (ready) icons?.start();
    },
    hide() {
      if (!on) return;
      on = false; el.classList.remove('on', 'intro'); clearTimeout(introTimer); el.setAttribute('inert', '');
      setTimeout(() => { if (!on) icons?.stop(); }, 500);
    },
    slot: () => slotEl.getBoundingClientRect(),
    get isShown() { return on; },
  };
}

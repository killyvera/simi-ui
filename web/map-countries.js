// Selector de país del globo: carrusel en bucle de cards con bandera (flagcdn). Al pasar el último vuelve a salir el primero.
// Pensado para touch en pantalla grande: tocar un país vecino o deslizar con el dedo.

const FLAG = (iso, w) => `https://flagcdn.com/w${w}/${iso.toLowerCase()}.png`;
const SWIPE = 40;

/** countries: [{ iso, name, count }], en el orden en que se muestran. onSelect(country) al elegir otro país. */
export function createCountryPicker(countries, onSelect) {
  const el = document.createElement('nav');
  el.className = 'country-picker';
  el.setAttribute('aria-label', 'Elegir país');
  el.innerHTML = '<div class="cp-track" role="listbox" aria-label="Países con unidades"></div>';
  const track = el.querySelector('.cp-track');
  const n = countries.length;
  let active = 0;

  const wrap = (i) => ((i % n) + n) % n;
  // vecinos a cada lado del activo, sin repetir país cuando hay pocos
  const offsets = () => {
    const k = Math.min(2, Math.floor((n - 1) / 2));
    const list = [];
    for (let o = -k; o <= k; o++) list.push(o);
    if (n > 1 && n % 2 === 0 && n <= 4) list.push(k + 1);
    return list;
  };

  const render = (dir = 0) => {
    track.dataset.dir = String(dir);
    track.innerHTML = offsets().map((o) => {
      const c = countries[wrap(active + o)];
      const on = o === 0;
      return `
        <button type="button" class="cp-card${on ? ' on' : ''}" role="option" aria-selected="${on}" data-step="${o}" style="--o:${o};--d:${Math.abs(o)}">
          <img src="${FLAG(c.iso, 160)}" srcset="${FLAG(c.iso, 320)} 2x" alt="" width="80" height="54" loading="eager" decoding="async">
          <span class="cp-name">${c.name}</span>
          <small>${c.count.toLocaleString('es-MX')} unidades</small>
        </button>`;
    }).join('');
  };

  const go = (step) => {
    if (!step || n < 2) return;
    active = wrap(active + step);
    render(Math.sign(step));
    onSelect?.(countries[active]);
  };

  let swipedAt = -Infinity;
  el.addEventListener('click', (e) => {
    if (performance.now() - swipedAt < 400) return;   // el click que sigue a deslizar no elige la card bajo el dedo
    const b = e.target.closest('[data-step]');
    if (b) go(Number(b.dataset.step));
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  });

  let down = null;
  track.addEventListener('pointerdown', (e) => { down = { x: e.clientX, id: e.pointerId }; });
  track.addEventListener('pointerup', (e) => {
    if (!down || down.id !== e.pointerId) return;
    const dx = e.clientX - down.x;
    down = null;
    if (Math.abs(dx) < SWIPE) return;
    swipedAt = performance.now();
    go(dx < 0 ? 1 : -1);
  });
  track.addEventListener('pointercancel', () => { down = null; });

  render();
  return {
    el,
    setActive(iso) {
      const i = countries.findIndex((c) => c.iso === iso);
      if (i < 0 || i === active) return;
      active = i;
      render();
    },
  };
}

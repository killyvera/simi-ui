// Brillo del contorno del país: un trazo SVG difuminado encima del mapa con mix-blend-mode (screen) que simula glow.
// Se proyecta en cada cuadro con map.project, así no hereda los cortes de los tiles vectoriales de Mapbox.
// El contorno sale de Digital Room (scripts/build-country-outline.mjs → web/map/outline-<iso>.json).

const SVG_NS = 'http://www.w3.org/2000/svg';
const FADE_IN = 5.6;    // zoom hasta donde el brillo se ve completo
const FADE_OUT = 6.6;   // zoom donde ya desapareció

export function createOutlineGlow(map, url) {
  const container = map.getContainer();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'country-glow');
  svg.setAttribute('aria-hidden', 'true');
  const wide = document.createElementNS(SVG_NS, 'path');
  wide.setAttribute('class', 'cg-wide');
  const core = document.createElementNS(SVG_NS, 'path');
  core.setAttribute('class', 'cg-core');
  svg.append(wide, core);
  map.getCanvasContainer().insertBefore(svg, map.getCanvas().nextSibling);

  let rings = null;
  let raf = 0;

  const draw = () => {
    raf = 0;
    if (!rings) return;
    // el contorno de Digital Room no es idéntico a la frontera de Mapbox: al acercarse se separa, así que se desvanece
    const fade = Math.min(1, Math.max(0, (FADE_OUT - map.getZoom()) / (FADE_OUT - FADE_IN)));
    svg.style.setProperty('--zf', fade.toFixed(3));
    if (!fade) return;
    const w = container.clientWidth, h = container.clientHeight;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const center = map.getCenter();
    let d = '';
    for (const ring of rings) {
      let pen = false;
      for (const [lng, lat] of ring) {
        if (Math.abs(lng - center.lng) > 90) { pen = false; continue; }   // cara oculta del globo
        const p = map.project([lng, lat]);
        d += (pen ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
        pen = true;
      }
    }
    wide.setAttribute('d', d);
    core.setAttribute('d', d);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };

  let current = '';
  const load = (next) => {
    if (next === current) return;
    current = next;
    rings = null;
    wide.setAttribute('d', '');
    core.setAttribute('d', '');
    fetch(next).then((r) => (r.ok ? r.json() : null)).then((doc) => {
      if (current !== next) return;
      rings = doc?.rings || null;
      schedule();
    }).catch(() => {});
  };
  load(url);
  map.on('move', schedule);
  map.on('resize', schedule);

  return {
    show() { schedule(); svg.classList.add('on'); },
    hide() { svg.classList.remove('on'); },
    load,
  };
}

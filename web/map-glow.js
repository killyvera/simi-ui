// Brillo del contorno del país: un trazo SVG difuminado encima del mapa con mix-blend-mode (screen) que simula glow.
// Se proyecta en cada cuadro con map.project, así no hereda los cortes de los tiles vectoriales de Mapbox.
// El contorno sale de Digital Room (scripts/build-country-outline.mjs → web/map/outline-<iso>.json).
// Solo vive en la vista por país: al alejarse de ese zoom se apaga y no vuelve hasta que se navega a un país.

const SVG_NS = 'http://www.w3.org/2000/svg';
const LEAVE = 0.75;   // cuánto puede variar el zoom de la vista por país antes de apagar el brillo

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
  let armed = false;     // encendido solo mientras seguimos en la vista por país
  let viewZoom = null;   // zoom de esa vista, al momento de encender

  const draw = () => {
    raf = 0;
    if (!rings || !armed) return;
    if (viewZoom != null && Math.abs(map.getZoom() - viewZoom) > LEAVE) {
      armed = false;
      svg.classList.remove('on');
      return;
    }
    svg.style.setProperty('--zf', '1');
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
    show(zoom) {
      viewZoom = zoom ?? map.getZoom();
      if (Math.abs(map.getZoom() - viewZoom) > LEAVE) {
        armed = false;
        svg.classList.remove('on');
        return;
      }
      armed = true;
      svg.classList.add('on');
      schedule();
    },
    hide() { armed = false; svg.classList.remove('on'); },
    load,
    /** Color de colorimetría del país: el trazo ancho y el núcleo toman el mismo tono. */
    setColor(color) { wide.style.stroke = color; core.style.stroke = color; },
    /** Dibuja el mismo brillo sobre un canvas espejo: k y ox/oy llevan coordenadas CSS del globo al canvas. */
    draw(ctx, k, ox, oy) {
      const d = wide.getAttribute('d');
      if (!svg.classList.contains('on') || !d) return;
      const path = new Path2D(d);
      ctx.save();
      ctx.setTransform(k, 0, 0, k, ox, oy);
      ctx.globalCompositeOperation = 'screen';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = wide.style.stroke || '#8fe3ff';
      ctx.filter = 'blur(9px)';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 10;
      ctx.stroke(path);
      ctx.filter = 'blur(2.5px)';
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 3;
      ctx.stroke(path);
      ctx.restore();
    },
  };
}

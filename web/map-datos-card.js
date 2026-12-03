// map-datos-card.js: tarjeta de ventas sobre el mapa. Muestra lo que contestó una pregunta de ventas por voz, venga del atajo SQL
// (voice-datos.js → datosATarjeta) o de n8n (SIMIBOT-UI → netlify/functions/lib/tarjeta-core.mjs): el formato es el mismo.
// Vive en #globe, arriba a la izquierda bajo la ruta del mapa; ✕ la cierra y la siguiente pregunta la reemplaza.
//   cargando(pregunta) → muestra "Consultando…" y devuelve un turno; mostrar(t, turno) pinta la tarjeta si el turno sigue
//   vigente (una respuesta vieja nunca pisa a una nueva); cerrar().
import { tarjetaHtml, cargandoHtml } from './datos-tarjeta-html.js';

let el = null;
let turno = 0;

function montar() {
  const globe = document.getElementById('globe');
  if (!globe) return null;
  if (el) { if (!globe.contains(el)) globe.appendChild(el); return el; }
  el = document.createElement('section');
  el.className = 'datos-card';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Respuesta de ventas');
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  el.addEventListener('click', (e) => { if (e.target.closest('.datos-x')) cerrar(); });
  globe.appendChild(el);
  return el;
}

/** "Consultando…" con lo que se preguntó. Devuelve el turno que mostrar() debe traer. */
export function cargando(pregunta, { lento = false } = {}) {
  const c = montar();
  turno += 1;
  if (!c) return turno;
  c.dataset.estado = 'cargando';
  c.innerHTML = cargandoHtml(pregunta, { lento });
  c.hidden = false;
  return turno;
}

/** Pinta la tarjeta t (formato de tarjeta-core.mjs). Con un turno viejo no hace nada. */
export function mostrar(t, suTurno = turno) {
  if (suTurno !== turno || !t) return false;
  const c = montar();
  if (!c) return false;
  c.dataset.estado = t.ok === false ? 'error' : 'listo';
  c.innerHTML = tarjetaHtml(t);
  c.hidden = false;
  return true;
}

export function cerrar() {
  turno += 1;   // lo que siga en camino ya no se pinta
  if (el) { el.hidden = true; el.innerHTML = ''; }
}

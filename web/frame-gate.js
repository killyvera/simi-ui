// frame-gate.js: reloj de cuadros compartido por los lienzos WebGL (Simi en home.js y los iconos 3D en icon3d.js).
// Cada contexto WebGL que entrega un cuadro nuevo en CADA cuadro de pantalla cuesta mucho GPU (medido en el mapa: Simi a 60 fps
// dejaba el mapa en ~30; a 30 fps, el mapa iba a 46-60). Con un tope (p. ej. 30 fps) todos los lienzos dibujan en los MISMOS
// cuadros, asi uno de cada dos cuadros de pantalla no trae ningun cambio de WebGL ni recalculo de los vidrios.
//
//   if (drawThisFrame(rafTimestamp, 30)) renderer.render(...)
// La animacion debe avanzar con el tiempo real (dt desde el ultimo dibujo), no por cuadro.

let lastTs = NaN, n = 0;

/** true si en este cuadro de pantalla (ts = la marca de requestAnimationFrame) toca dibujar con un tope de `fps`. */
export function drawThisFrame(ts, fps) {
  if (ts !== lastTs) { lastTs = ts; n++; }
  if (!(fps < 60)) return true;
  const every = Math.max(1, Math.round(60 / fps));
  return n % every === 0;
}

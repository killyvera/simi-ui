// simi-video-core.js: partes puras de simi-video.js (sin DOM ni Three), para poder probarlas con node.

/** Clave del clip grabado: el video solo empata con la pantalla, densidad y tema para los que se grabo. Con casco cuenta el modo
 *  claro/oscuro (la galaxia del visor cambia con el); sin casco el modo no cambia nada del modelo. */
export function videoKey({ w, h, dpr, helmet, mode, version, lod = 1, bake = false }) {
  return `${w}x${h}@${dpr}/${helmet ? 'casco-' + mode : 'sin'}/v${version}${lod < 1 ? '/lod' + lod : ''}${bake ? '/bake' : ''}`;
}

/** Cuadrado (px CSS) alineado a pixeles de dispositivo que contiene el circulo (cx, cy, r). */
export function faceBox({ cx, cy, r, dpr }) {
  const x0 = Math.floor((cx - r) * dpr), y0 = Math.floor((cy - r) * dpr);
  const side = Math.max(Math.ceil((cx + r) * dpr) - x0, Math.ceil((cy + r) * dpr) - y0);
  return { x: x0 / dpr, y: y0 / dpr, w: side / dpr, h: side / dpr };
}

/** Simi puede mostrarse en video: esta en su sitio del mapa, en reposo, sin que nadie la toque ni hable, y hay clip para la clave. */
export function canShowVideo(st) {
  return !!(st.mapCorner && st.hasClip && st.settled && !st.userOff && !st.drag && !st.intro && !st.settle && !st.menuBusy && !st.active && !st.sentiment);
}

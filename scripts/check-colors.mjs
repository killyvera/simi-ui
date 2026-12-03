/**
 * Verificador de colores fijos en los archivos de web/ ya migrados a tokens (MIGRATED): busca #rgb, #rrggbb, #rrggbbaa, las
 * funciones de color (rgb, rgba, hsl, hsla, hwb, lab, lch, oklab, oklch, color(<espacio> ...), sin importar mayusculas) y los
 * nombres de color (red, white...) como valor de una propiedad de color (color, background*, border*, outline*, fill, stroke,
 * box-shadow, text-shadow, caret-color, accent-color, text-decoration-color; las de mascara no). Ignora comentarios, colores
 * dentro de data: URLs, la sintaxis relativa que parte de un token (oklab(from var(--x) ...) o de currentColor) y las lineas con
 * un comentario "check-colors: allow <motivo>" (el motivo es obligatorio). Un fallback en var(--x, #fff) si cuenta.
 * No revisa los colores numericos de three.js (0xrrggbb): avatar y escena quedan fuera del sistema de temas (ver docs/temas.md).
 * Uso: node scripts/check-colors.mjs [archivo ...]   (sin argumentos revisa MIGRATED; sale con codigo 1 si hay hallazgos)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

// Rutas relativas a web/ sin colores fijos: todos los CSS y JS que carga la app (lo que lista app-files.js, menos lo exento en ALLOW
// y la libreria de terceros vendor/fuse) mas el service worker. Si agregas un modulo o un estilo a la app, anotalo aqui
// (un test lo exige). Las paginas del rig 3D y sus scripts quedan fuera.
export const MIGRATED = [
  // estilos
  'boot.css', 'ui.css', 'ui2.css', 'deck.css', 'summary.css', 'viz.css', 'glass.css', 'themes.css', 'home-assistant.css',
  'sentiment.css', 'sentiment-phone.css', 'sentiment-feed.css',
  // arranque y estructura
  'boot.js', 'boot-progress.js', 'assets.js', 'app-files.js', 'pwa.js', 'sw.js', 'home.js', 'home-layouts.js', 'themes.js', 'theme-tokens.js', 'ui-mode.js', 'settings.js',
  // inicio, chat, escena y personaje
  'home-assistant.js', 'icon3d.js', 'radial-menu.js', 'stage.js', 'simi-lite.js', 'simi-springs.js', 'simi-gaze.js', 'simi-input.js', 'simi-interaction-log.js', 'simi-scale.js',
  'helmet.js', 'voice.js', 'voice-nlu.js', 'voice-nlu-corpus.js', 'voice-clips.js', 'voice-speech.js', 'voice-fuzzy.js', 'voice-lexicon.js', 'voice-nlu-train.js', 'voice-nlu-datos.js', 'voice-datos.js', 'datos-tarjeta-html.js', 'map-datos-card.js', 'map-hold-menu.js', 'chat.js', 'chat-data.js',
  // paneles: resumen, KPI, estrategias, graficas, reporte, sentiment
  'deck.js', 'kpi.js', 'kpi-data.js', 'summary.js', 'strategies.js', 'viz.js', 'report-data.js', 'money.js', 'report-panel.js', 'report-sections.js', 'report-map.js', 'street-map.js', 'warmup.js',
  'sentiment.js', 'sentiment-phone.js', 'sentiment-feed.js', 'sentiment-fx.js',
  // mapa
  'map-theme.js', 'map-core.js', 'map-countries.js', 'map-entidades.js', 'map-municipios.js', 'map-unidades.js', 'map-glow.js', 'map-proteccion.js', 'map-buscador.js', 'map-touch.js', 'simi-video.js', 'simi-video-core.js', 'webm-retime.js', 'simi-lod.js', 'simi-bake.js', 'stage-look.js', 'frame-gate.js',
  // modo ExE diagnosticos
  'exe.css', 'exe-mode.js', 'exe-api.js', 'exe-state.js', 'exe-virality.js', 'exe-layers.js', 'exe-card.js', 'exe-legend.js', 'exe-muni-match.js', 'exe-points.js',
  // tema Vidrio liquido
  'liquid-glass.css', 'liquid-glass.js', 'glass-lab.js',
  // control remoto en la pantalla
  'remote-bridge.css', 'remote-bridge.js',
  // control remoto en el celular (no es parte de la home)
  'remote/remote.css', 'remote/remote.js', 'remote/remote-format.js', 'remote/remote-touchpad.js', 'remote/remote-recorder.js', 'remote/remote-glass.js', 'lens-map.js',
];

// Archivos exentos (rutas relativas a web/). Los SVG embebidos en data: URLs se exentan por contenido, no por archivo.
export const ALLOW = [
  { file: 'tokens.css', reason: 'Define las paletas de los temas; es la unica fuente de colores.' },
  { file: 'sentiment-data.js', reason: 'Datos de colorimetria de sentimiento; no cambian por modo.' },
  { file: 'map-competencia.js', reason: 'Datos de colores por cadena competidora; no cambian por modo.' },
  { file: 'index.html', reason: 'Pagina del rig 3D con su propia paleta fija.' },
  { file: 'editor.html', reason: 'Pagina del rig 3D con su propia paleta fija.' },
  { file: 'animador.html', reason: 'Pagina del rig 3D con su propia paleta fija.' },
  { file: 'demo-avatar.html', reason: 'Pagina del rig 3D con su propia paleta fija.' },
];

const COLOR_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\bcolor\(\s*(?:srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65|from)\b/gi;
// sintaxis de color relativa que parte de un token o de currentColor: no introduce un color nuevo
const RELATIVE_RE = /^[a-z]+\(\s*from\s+(?:var\(|currentcolor\b)/i;
// propiedades CSS que llevan color (las de mascara no: su negro/blanco es opacidad, no color)
const COLOR_PROP_RE = /(?<![\w-])(color|background(?:-color)?|border(?:-[a-z-]+)?|outline(?:-[a-z-]+)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration-color)\s*:\s*['"]?([^;{}'"`\n]*)/gi;
// nombres de color de CSS (sin transparent ni currentColor, que no son un color fijo)
const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
  'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
  'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
  'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
  'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey ' +
  'lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
  'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
  'olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
  'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow ' +
  'springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));
// marca de excepcion en la misma linea: // check-colors: allow <motivo>  o  /* check-colors: allow <motivo> */ (sin motivo no vale)
const ALLOW_MARK_RE = /(?:\/\/|\/\*)\s*check-colors:\s*allow\s+[^\s*]/;

// Reemplaza comentarios por espacios (conserva saltos de linea) respetando cadenas, para no confundir "http://" con un comentario.
function stripComments(src, kind) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (kind === 'js' && c === '/' && d === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      out += ' '.repeat(j - i);
      i = j;
    } else if (c === '"' || c === "'" || (kind === 'js' && c === '`')) {
      let j = i + 1;
      while (j < n && src[j] !== c && !(c !== '`' && src[j] === '\n')) j += src[j] === '\\' ? 2 : 1;
      j = Math.min(j + 1, n);
      out += src.slice(i, j);
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// Rangos [ini, fin) de cada data: URL (para no contar los colores de SVG embebidos).
function dataUrlRanges(src) {
  const ranges = [];
  const re = /data:[a-zA-Z]+\/[a-zA-Z0-9.+-]+/g;
  let m;
  while ((m = re.exec(src))) {
    const q = src[m.index - 1];
    let end;
    if (q === '"' || q === "'" || q === '`') {
      end = src.indexOf(q, m.index);
      // salta comillas escapadas
      while (end > 0 && src[end - 1] === '\\') end = src.indexOf(q, end + 1);
    } else {
      const sp = /[)\s]/.exec(src.slice(m.index));
      end = sp ? m.index + sp.index : -1;
    }
    if (end < 0) end = src.length;
    ranges.push([m.index, end]);
    re.lastIndex = end;
  }
  return ranges;
}

export function findColors(src, kind) {
  const clean = stripComments(src, kind);
  const skip = dataUrlRanges(clean);
  const lines = src.split('\n');
  const found = [];
  const add = (index, text) => {
    if (skip.some(([a, b]) => index >= a && index < b)) return;
    const line = clean.slice(0, index).split('\n').length;
    if (ALLOW_MARK_RE.test(lines[line - 1] || '')) return;   // la marca vive en un comentario: se busca en la linea original
    found.push({ index, line, text });
  };
  let m;
  COLOR_RE.lastIndex = 0;
  while ((m = COLOR_RE.exec(clean))) {
    if (m[0].endsWith('(') && RELATIVE_RE.test(clean.slice(m.index, m.index + 200))) continue;
    add(m.index, m[0]);
  }
  COLOR_PROP_RE.lastIndex = 0;
  while ((m = COLOR_PROP_RE.exec(clean))) {
    const start = m.index + m[0].length - m[2].length;
    for (const w of m[2].matchAll(/[\w-]+/g)) if (NAMED.has(w[0].toLowerCase())) add(start + w.index, w[0]);
  }
  return found.sort((a, b) => a.index - b.index).map(({ line, text }) => ({ line, text }));
}

function run(argv) {
  const files = argv.length ? argv.map((f) => path.resolve(f)) : MIGRATED.map((f) => path.join(WEB, f));
  const allowed = new Set(ALLOW.map((a) => path.join(WEB, a.file)));
  let total = 0;
  for (const file of files) {
    if (allowed.has(file)) continue;
    const kind = path.extname(file) === '.css' ? 'css' : 'js';
    const src = fs.readFileSync(file, 'utf8');
    for (const h of findColors(src, kind)) {
      console.log(`${path.relative(process.cwd(), file)}:${h.line}  ${h.text}`);
      total++;
    }
  }
  if (total) console.log(`\n${total} color(es) fijo(s) fuera de tokens.css`);
  return total ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(run(process.argv.slice(2)));

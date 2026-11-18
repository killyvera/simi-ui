/**
 * Verificador de colores fijos: busca #rgb, #rrggbb, #rrggbbaa, rgb(, rgba(, hsl( y hsla( en los archivos de web/ ya migrados
 * a tokens (MIGRATED). Ignora comentarios y colores dentro de data: URLs. Un fallback en var(--x, #fff) si cuenta.
 * Uso: node scripts/check-colors.mjs [archivo ...]   (sin argumentos revisa MIGRATED; sale con codigo 1 si hay hallazgos)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

// Rutas relativas a web/ que ya no deben tener colores fijos. Crece en cada task de migracion.
export const MIGRATED = [
  'ui.css', 'ui2.css', 'glass.css', 'themes.css', 'boot.css',
  'deck.css', 'summary.css', 'viz.css', 'home-assistant.css', 'sentiment.css', 'sentiment-feed.css', 'sentiment-phone.css',
  'viz.js', 'radial-menu.js', 'home.js', 'icon3d.js', 'sentiment-fx.js', 'helmet.js', 'voice.js',
  'theme-tokens.js', 'chat-data.js', 'report-sections.js',
  // mapa (Task 7). map-entidades.js entra con la ficha (Task 8): sus etiquetas ya usan tokens, sus estilos en linea aun no
  'map-theme.js', 'stage.js', 'map-municipios.js', 'map-unidades.js', 'map-glow.js', 'map-proteccion.js', 'map-core.js', 'report-map.js',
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

const COLOR_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?)\(/g;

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
  const found = [];
  let m;
  COLOR_RE.lastIndex = 0;
  while ((m = COLOR_RE.exec(clean))) {
    if (skip.some(([a, b]) => m.index >= a && m.index < b)) continue;
    const line = clean.slice(0, m.index).split('\n').length;
    const text = m[0];
    found.push({ line, text });
  }
  return found;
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

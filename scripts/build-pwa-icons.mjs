/**
 * Íconos de la PWA: la carita del pin de Digital Room (z_Ico_blue.svg sin el cuerpo del pin) sobre fondo azul espacial.
 * Uso: node scripts/build-pwa-icons.mjs   → web/icons/*.svg y *.png (los PNG con Chrome/Edge headless)
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'web', 'icons');
const pin = fs.readFileSync(path.join(root, 'web', 'map', 'icons', 'z_Ico_blue.svg'), 'utf8');
const face = (pin.match(/<path\b[^>]*\/>/g) || []).filter((p) => !/id="svg_1"/.test(p)).join('\n');

// caja de la carita dentro del pin (unidades del SVG original 36x50)
const FACE = { x: 2.6, y: 8.2, w: 26.4, h: 25.6 };

function iconSvg(size, { safe }) {
  const area = size * (safe ? 0.58 : 0.74);
  const k = area / Math.max(FACE.w, FACE.h);
  const tx = (size - FACE.w * k) / 2 - FACE.x * k;
  const ty = (size - FACE.h * k) / 2 - FACE.y * k + size * 0.015;
  const r = safe ? 0 : size * 0.22;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="75%">
      <stop offset="0" stop-color="#1f6fd6"/>
      <stop offset=".55" stop-color="#0b2a6b"/>
      <stop offset="1" stop-color="#050a1c"/>
    </radialGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#7fd8ff" stop-opacity=".45"/>
      <stop offset="1" stop-color="#7fd8ff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${r}" fill="url(#bg)"/>
  <circle cx="${size / 2}" cy="${size * 0.52}" r="${area * 0.62}" fill="url(#halo)"/>
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${k.toFixed(4)})">
${face.replace(/stroke="null"/g, '')}
  </g>
</svg>
`;
}

const browser = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && fs.existsSync(p));

fs.mkdirSync(outDir, { recursive: true });
const jobs = [
  ['icon.svg', 512, { safe: false }],
  ['icon-192.png', 192, { safe: false }],
  ['icon-512.png', 512, { safe: false }],
  ['maskable-512.png', 512, { safe: true }],
  ['apple-touch-icon.png', 180, { safe: true }],
];
for (const [name, size, opts] of jobs) {
  const svg = iconSvg(size, opts);
  if (name.endsWith('.svg')) { fs.writeFileSync(path.join(outDir, name), svg); continue; }
  if (!browser) { console.warn('sin Chrome/Edge: no se genera', name); continue; }
  const tmp = path.join(outDir, '_' + name.replace('.png', '.html'));
  fs.writeFileSync(tmp, `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
    `--window-size=${size},${size}`, `--screenshot=${path.join(outDir, name)}`, 'file:///' + tmp.replace(/\\/g, '/'),
  ], { stdio: 'ignore' });
  fs.unlinkSync(tmp);
}
console.log('iconos →', outDir, fs.readdirSync(outDir).join(', '));

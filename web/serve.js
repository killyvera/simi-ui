// Servidor estático mínimo para el visor. Uso: node serve.js  (luego abre http://localhost:8080)
// Escucha solo en 127.0.0.1: ningún otro equipo de la red puede leer ni escribir.
// Claves locales (token de Mapbox, clave de IA): en un archivo .env en la raíz del proyecto (copia .env.example); no se sube a git.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { createHub, CHECK_MS } = require('../server/remote-hub.js');
const { createTranscriber } = require('../server/remote-transcribe.js');

const root = __dirname;
// .env de la raíz: KEY=valor por línea (# comenta). Solo rellena lo que no venga ya del entorno; sin archivo no pasa nada.
try {
  for (const line of fs.readFileSync(path.join(root, '..', '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (!m || line.trimStart().startsWith('#')) continue;
    const v = m[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    if (v && !process.env[m[1]]) process.env[m[1]] = v;
  }
} catch (e) { /* sin .env */ }
// --https (o HTTPS=1): sirve por https con un certificado propio en .certs/ (se genera solo con openssl y no se sube a git).
// Hace falta para el micrófono desde otros equipos: Chrome solo lo da en localhost o https. El certificado no es de una autoridad,
// así que cada equipo ve una advertencia la primera vez ("Configuración avanzada → Continuar").
const HTTPS = process.argv.includes('--https') || process.env.HTTPS === '1';
const port = Number(process.env.PORT) || (HTTPS ? 8443 : 8080);
// Por defecto solo escucha en este equipo. Con --lan (o LAN=1) escucha en toda la red local para compartir la demo: la home, el
// chat y el token del mapa quedan accesibles desde otros equipos, pero las escrituras (editor de caras y expresiones) siguen siendo
// solo locales. OJO: el microfono (modo de voz) solo funciona en contextos seguros (localhost o https): para la red usa --lan --https.
const LAN = process.argv.includes('--lan') || process.env.LAN === '1';
const HOST = process.env.HOST || (LAN ? '0.0.0.0' : '127.0.0.1');
const lanIps = LAN ? Object.values(require('os').networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address) : [];
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.mjs': 'text/javascript; charset=utf-8',
};

// face overrides of the face editor (web/editor.html): {"faces": {"bx,by,bz": "material"}} in scripts/face_overrides.json
const FACE_FILE = path.join(root, '..', 'scripts', 'face_overrides.json');
const MAX_BODY = 1024 * 1024;
// the API answers only to this server's own pages (a page from another site, or a DNS-rebinding name, is refused)
// REMOTE_HOST (la dirección que el QR del control remoto le da al celular) también cuenta como propia
const ownHosts = ['localhost', '127.0.0.1', ...lanIps, ...(process.env.REMOTE_HOST ? [process.env.REMOTE_HOST] : [])];
const ALLOWED_HOSTS = new Set(ownHosts.map((h) => h + ':' + port));
const SCHEME = HTTPS ? 'https' : 'http';
const ALLOWED_ORIGINS = new Set(ownHosts.map((h) => SCHEME + '://' + h + ':' + port));

/** Llave y certificado para --https: .certs/simi-ui.{key,crt}, válidos para localhost, 127.0.0.1 y las IPs de la red local.
 * Si cambia la IP del equipo (otra red), se vuelven a generar. */
function tlsOptions() {
  const dir = path.join(root, '..', '.certs');
  const keyFile = path.join(dir, 'simi-ui.key');
  const crtFile = path.join(dir, 'simi-ui.crt');
  const ipsFile = path.join(dir, 'simi-ui.ips');
  const ips = ['127.0.0.1', ...lanIps].join(',');
  const vigente = fs.existsSync(keyFile) && fs.existsSync(crtFile) && fs.existsSync(ipsFile) && fs.readFileSync(ipsFile, 'utf8') === ips;
  if (!vigente) {
    fs.mkdirSync(dir, { recursive: true });
    const san = ['DNS:localhost', ...ips.split(',').map((ip) => 'IP:' + ip)].join(',');
    const candidatos = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\ucrt64\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe'];
    const { execFileSync } = require('child_process');
    let hecho = false;
    for (const bin of candidatos) {
      try {
        execFileSync(bin, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825', '-subj', '/CN=Simi UI local',
          '-addext', 'subjectAltName=' + san, '-keyout', keyFile, '-out', crtFile], { stdio: 'ignore' });
        hecho = true; break;
      } catch (e) { /* siguiente openssl */ }
    }
    if (!hecho) { console.error('No encontré openssl para generar el certificado de --https (viene con Git para Windows).'); process.exit(1); }
    fs.writeFileSync(ipsFile, ips);
  }
  return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(crtFile) };
}

const sendJson = (res, code, obj, headers) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ...headers });
  res.end(JSON.stringify(obj));
};

// a faces map: a plain object whose values are all strings
const isFaceMap = (f) => f !== null && typeof f === 'object' && !Array.isArray(f)
  && Object.keys(f).every((k) => typeof f[k] === 'string');

function readFaces(res) {
  fs.readFile(FACE_FILE, 'utf8', (err, text) => {
    if (err && err.code === 'ENOENT') return sendJson(res, 200, { faces: {} });
    if (err) return sendJson(res, 500, { ok: false, error: err.message });
    if (!text.trim()) return sendJson(res, 200, { faces: {} });
    let doc;
    try { doc = JSON.parse(text); } catch (e) { return sendJson(res, 500, { ok: false, error: 'face_overrides.json no es JSON válido' }); }
    // a malformed file is reported, not shown as empty: the editor then refuses to save over it
    if (!doc || !isFaceMap(doc.faces)) return sendJson(res, 500, { ok: false, error: 'face_overrides.json no tiene un objeto faces de texto a texto' });
    sendJson(res, 200, { faces: doc.faces });
  });
}

function saveFaces(req, res) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    return sendJson(res, 415, { ok: false, error: 'hace falta Content-Type application/json' });
  }
  const chunks = [];
  let size = 0, tooBig = false;
  req.on('data', (c) => {
    if (tooBig) return;
    size += c.length;
    if (size > MAX_BODY) { tooBig = true; return sendJson(res, 413, { ok: false, error: 'demasiado grande' }); }
    chunks.push(c);
  });
  req.on('end', () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: 'el cuerpo no es JSON' }); }
    const faces = body && body.faces;
    if (!isFaceMap(faces)) return sendJson(res, 400, { ok: false, error: 'faces debe ser un objeto de texto a texto' });
    fs.writeFile(FACE_FILE, JSON.stringify({ faces }, null, 2) + '\n', 'utf8', (err) => {
      if (err) return sendJson(res, 500, { ok: false, error: err.message });
      sendJson(res, 200, { ok: true, count: Object.keys(faces).length });
    });
  });
}

// biblioteca de expresiones del animador (web/animador.html): {"items":[...]} en web/model/expresiones.json
const LIB_FILE = path.join(root, 'model', 'expresiones.json');
const MAX_LIB = 16 * 1024 * 1024;
function readLib(res) {
  fs.readFile(LIB_FILE, 'utf8', (err, text) => {
    if (err && err.code === 'ENOENT') return sendJson(res, 200, { items: [] });
    if (err) return sendJson(res, 500, { ok: false, error: err.message });
    try { const doc = JSON.parse(text); sendJson(res, 200, { items: Array.isArray(doc.items) ? doc.items : [] }); }
    catch (e) { sendJson(res, 500, { ok: false, error: 'expresiones.json no es JSON válido' }); }
  });
}
function saveLib(req, res) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return sendJson(res, 415, { ok: false, error: 'hace falta Content-Type application/json' });
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    if (tooBig) return;
    size += c.length;
    if (size > MAX_LIB) { tooBig = true; return sendJson(res, 413, { ok: false, error: 'demasiado grande' }); }
    chunks.push(c);
  });
  req.on('end', () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: 'el cuerpo no es JSON' }); }
    const items = body && body.items;
    const ok = Array.isArray(items) && items.every((it) => it && typeof it.id === 'string' && typeof it.name === 'string' && it.json && typeof it.json === 'object');
    if (!ok) return sendJson(res, 400, { ok: false, error: 'items debe ser una lista de { id, name, json }' });
    fs.writeFile(LIB_FILE, JSON.stringify({ items }) + '\n', 'utf8', (err) => {
      if (err) return sendJson(res, 500, { ok: false, error: err.message });
      sendJson(res, 200, { ok: true, count: items.length });
    });
  });
}

// expresiones de produccion (web/model/produccion.json): { "expresiones": { "<nombre>": clip } }. Home y Sentiment las usan en lugar
// del clip del GLB con ese nombre. Las escribe el animador al guardar, eligiendo la expresion.
const PROD_FILE = path.join(root, 'model', 'produccion.json');
const PROD_EXPRS = ['feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino'];
function readProd(res) {
  fs.readFile(PROD_FILE, 'utf8', (err, text) => {
    if (err && err.code === 'ENOENT') return sendJson(res, 200, { expresiones: {} });
    if (err) return sendJson(res, 500, { ok: false, error: err.message });
    try { const doc = JSON.parse(text); sendJson(res, 200, { expresiones: doc.expresiones && typeof doc.expresiones === 'object' ? doc.expresiones : {} }); }
    catch (e) { sendJson(res, 500, { ok: false, error: 'produccion.json no es JSON válido' }); }
  });
}
function saveProd(req, res) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return sendJson(res, 415, { ok: false, error: 'hace falta Content-Type application/json' });
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    if (tooBig) return;
    size += c.length;
    if (size > MAX_LIB) { tooBig = true; return sendJson(res, 413, { ok: false, error: 'demasiado grande' }); }
    chunks.push(c);
  });
  req.on('end', () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: 'el cuerpo no es JSON' }); }
    const expr = body && body.expr, clip = body && body.clip;
    if (!PROD_EXPRS.includes(expr) || !clip || typeof clip !== 'object' || !Array.isArray(clip.tracks)) {
      return sendJson(res, 400, { ok: false, error: 'hace falta expr (' + PROD_EXPRS.join(', ') + ') y clip con tracks' });
    }
    fs.readFile(PROD_FILE, 'utf8', (err, text) => {
      let doc = { expresiones: {} };
      if (err && err.code !== 'ENOENT') return sendJson(res, 500, { ok: false, error: err.message });
      if (!err) { try { doc = JSON.parse(text); } catch (e) { return sendJson(res, 500, { ok: false, error: 'produccion.json no es JSON válido' }); } }
      doc.expresiones = doc.expresiones && typeof doc.expresiones === 'object' ? doc.expresiones : {};
      doc.expresiones[expr] = clip;
      fs.writeFile(PROD_FILE, JSON.stringify(doc) + '\n', 'utf8', (e2) => {
        if (e2) return sendJson(res, 500, { ok: false, error: e2.message });
        sendJson(res, 200, { ok: true, expr });
      });
    });
  });
}

// token PUBLICO de Mapbox (pk.): variable MAPBOX_TOKEN (o el .env de la raíz), o el .env de tools/geojson.io
function mapToken() {
  if (process.env.MAPBOX_TOKEN) return process.env.MAPBOX_TOKEN;
  try {
    const env = fs.readFileSync(path.join(root, '..', 'tools', 'geojson.io', '.env'), 'utf8');
    const m = env.match(/^VITE_PUBLIC_MAPBOX_TOKEN=(pk\.\S+)/m);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

// chat con IA: la clave ANTHROPIC_API_KEY vive solo en el servidor. Sin clave, respuestas simuladas.
const CHAT_MODEL = process.env.CHAT_MODEL || 'claude-haiku-5-5';
const SYSTEM = 'Eres Dr. Simi, un agente 3D simpático. Responde en español, en 1 a 3 frases cortas. '
  + 'Empieza con una etiqueta de emoción entre corchetes: [feliz], [triste], [enojado], [sorpresa], [miedo], [asco], [pensativo] o [guino].';
const SIMULATED = ['[feliz] ¡Hola! Estoy en modo simulado, pero me alegra charlar contigo.', '[pensativo] Hmm, buena pregunta. Con una clave de IA podría contestarte de verdad.', '[guino] Pídeme que te enseñe el mapa desde el menú.'];
let simN = 0;

function chat(req, res) {
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY) { tooBig = true; sendJson(res, 413, { ok: false, error: 'cuerpo demasiado grande' }); req.destroy(); }
    else chunks.push(c);
  });
  req.on('end', async () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { error: 'el cuerpo no es JSON' }); }
    const msgs = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
    const ok = msgs.length && msgs.every((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length <= 2000);
    if (!ok) return sendJson(res, 400, { error: 'messages inválido' });
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) return sendJson(res, 200, { reply: SIMULATED[simN++ % SIMULATED.length], simulated: true });
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: CHAT_MODEL, max_tokens: 300, system: typeof body.context === 'string' && body.context ? SYSTEM + ' Cuando hablen de unidades, metas o cumplimiento, usa solo estas cifras y no inventes otras. ' + body.context.slice(0, 1500) : SYSTEM, messages: msgs }),
      });
      const data = await r.json();
      if (!r.ok) return sendJson(res, 502, { error: (data.error && data.error.message) || ('API ' + r.status) });
      sendJson(res, 200, { reply: data.content.map((b) => b.text || '').join('') });
    } catch (e) { sendJson(res, 502, { error: e.message }); }
  });
}

// Sentiment (titulares de Google Noticias + tendencias): la lógica es la misma de la función de Netlify. Es un módulo ESM, así que se
// importa la primera vez que alguien lo pide; el servidor sigue siendo CommonJS.
let sentimientoCore;
async function sentimiento(req, res) {
  try {
    sentimientoCore = sentimientoCore || await import(pathToFileURL(path.join(root, '..', 'netlify', 'functions', 'lib', 'sentimiento-core.mjs')).href);
    const raw = new URL(req.url, 'http://localhost').searchParams.get('q');
    let q;
    if (raw !== null && raw !== '') {
      q = sentimientoCore.sanitizeQuery(raw);
      if (!q) return sendJson(res, 400, { error: 'consulta inválida: usa de 2 a 60 letras, números, espacios o . , - &' });
    }
    const data = await sentimientoCore.getSentiment({ q });
    if (!data) return sendJson(res, 502, { error: 'sin datos' });
    // mismas cabeceras que la función de Netlify, con max-age corto para ver los cambios al desarrollar
    // una copia vieja o sin todas sus imágenes se reintenta pronto (el núcleo la guarda 2 minutos)
    const incomplete = data.stale === true || (data.sources && data.sources.images !== 'ok');
    sendJson(res, 200, data, { 'Cache-Control': incomplete ? 'public, max-age=30' : 'public, max-age=60, stale-while-revalidate=3600' });
  } catch (e) {
    if (e && e.code === 'RATE_LIMIT') return sendJson(res, 429, { error: 'demasiadas consultas, intenta en un momento' }, { 'Retry-After': String(e.retryAfter || 60) });
    sendJson(res, 502, { error: 'sin datos' });
  }
}

// ExE diagnósticos: { q, params } → SQL armado en lib/exe-core.mjs → webhook n8n (N8N_EXE_URL). El SQL nunca viene del navegador.
let exeCore;
function exe(req, res) {
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > 8 * 1024) { tooBig = true; sendJson(res, 413, { error: 'cuerpo demasiado grande' }); req.destroy(); }
    else chunks.push(c);
  });
  req.on('end', async () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { error: 'el cuerpo no es JSON' }); }
    if (!body || typeof body.q !== 'string') return sendJson(res, 400, { error: 'falta q' });
    try {
      exeCore = exeCore || await import(pathToFileURL(path.join(root, '..', 'netlify', 'functions', 'lib', 'exe-core.mjs')).href);
      const { rows } = await exeCore.runExeQuery(body.q, body.params || {}, { url: exeCore.exeWebhookUrl() });   // N8N_EXE_URL o el de desarrollo
      sendJson(res, 200, { rows }, { 'Cache-Control': 'no-store' });
    } catch (e) {
      const status = e && (e.status === 400 || e.status === 504) ? e.status : 502;
      if (status !== 400) console.error('[exe]', body.q, (e && e.message) || e);
      sendJson(res, status, { error: status === 400 ? e.message : 'sin datos' });
    }
  });
}

// Control remoto (celular -> mapa en la pantalla grande): rutas /api/remote/*. La lógica vive en server/remote-hub.js.
// Solo con --lan / LAN=1: sin red local el celular no podría llegar, así que todo /api/remote/* y /remote/ responden 404
// (home.js ve el 404 de /api/remote/status y no carga el puente ni la tarjeta del QR).
const hub = createHub();
const REMOTE_MAX_BODY = 16 * 1024;
const REMOTE_MAX_AUDIO = 2097152;   // 2 MB de audio como máximo
const REMOTE_AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'];
const transcriber = createTranscriber({ url: process.env.REMOTE_WHISPER_URL, timeoutMs: Number(process.env.REMOTE_WHISPER_TIMEOUT_MS) || undefined });
const SCREEN_NAME = (process.env.REMOTE_SCREEN_NAME || '').trim().slice(0, 40).trim() || 'Mapa Presidencia';
const PAIR_MAX_FAILS = 5, PAIR_WINDOW_MS = 60000;
const pairFails = new Map();   // ip -> marcas de tiempo de intentos fallidos
// true si la IP ya agotó sus intentos fallidos en la ventana (poda las marcas viejas)
function pairBlocked(ip) {
  const recent = (pairFails.get(ip) || []).filter((t) => Date.now() - t < PAIR_WINDOW_MS);
  if (recent.length) pairFails.set(ip, recent); else pairFails.delete(ip);
  return recent.length >= PAIR_MAX_FAILS;
}
const relayStatus = { no_autorizado: 401, tipo_no_permitido: 400, mensaje_invalido: 400 };

function readRemoteBody(req, res, cb) {
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    if (tooBig) return;
    size += c.length;
    if (size > REMOTE_MAX_BODY) { tooBig = true; sendJson(res, 400, { error: 'cuerpo demasiado grande' }, { 'Connection': 'close' }); res.on('finish', () => req.destroy()); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { error: 'el cuerpo no es JSON' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return sendJson(res, 400, { error: 'el cuerpo debe ser un objeto' });
    cb(body);
  });
}

// Transcripción: cuerpo binario (no JSON) con el audio del celular; token de celular en Authorization: Bearer.
// Todas las validaciones van antes de tocar el motor; el audio solo viaja al motor local.
function remoteTranscribe(req, res) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const a = m && hub.auth(m[1]);
  if (!a || a.role !== 'phone') return sendJson(res, 401, { error: 'no_autorizado' });
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!REMOTE_AUDIO_TYPES.includes(mime)) return sendJson(res, 415, { error: 'tipo_no_admitido' });
  const tooBig = () => { sendJson(res, 413, { error: 'audio_demasiado_grande' }, { 'Connection': 'close' }); res.on('finish', () => req.destroy()); };
  if (Number(req.headers['content-length']) > REMOTE_MAX_AUDIO) return tooBig();
  const chunks = []; let size = 0, over = false;
  req.on('data', (c) => {
    if (over) return;
    size += c.length;
    if (size > REMOTE_MAX_AUDIO) { over = true; return tooBig(); }
    chunks.push(c);
  });
  req.on('end', async () => {
    if (over) return;
    if (!size) return sendJson(res, 400, { error: 'audio_vacio' });
    if (!transcriber.available) return sendJson(res, 501, { error: 'no_disponible' });
    try {
      const r = await transcriber.transcribe(Buffer.concat(chunks), mime);
      sendJson(res, 200, { ok: true, texto: r.texto });
    } catch (e) {
      console.error('[transcribe]', (e && e.message) || e);
      sendJson(res, 502, { error: 'motor_fallo' });
    }
  });
}

function remoteApi(req, res, urlPath) {
  if (!LAN) return sendJson(res, 404, { error: 'no existe' });
  if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
  if (req.method === 'POST' && req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
    return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
  }
  const route = urlPath.slice('/api/remote/'.length);
  const wantMethod = route === 'status' || route === 'events' ? 'GET' : 'POST';
  if (!['status', 'events', 'screen', 'code', 'pair', 'send', 'beat', 'leave', 'transcribe'].includes(route)) return sendJson(res, 404, { error: 'no existe' });
  if (req.method !== wantMethod) return sendJson(res, 405, { error: 'método no permitido' });
  if (route === 'status') return sendJson(res, 200, { ok: true, v: 1, screenName: SCREEN_NAME });
  if (route === 'transcribe') return remoteTranscribe(req, res);
  if (route === 'events') {
    const token = new URL(req.url, 'http://localhost').searchParams.get('token') || '';
    if (!hub.auth(token)) return sendJson(res, 401, { error: 'no_autorizado' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': ok\n\n');
    // el tercer argumento cierra este SSE si otra conexión con el mismo papel lo desplaza (recarga o toma de control)
    const detach = hub.attach(token, (env) => { res.write('data: ' + JSON.stringify(env) + '\n\n'); }, () => res.end());
    if (!detach) return res.end();
    req.on('close', detach);
    return;
  }
  if ((route === 'screen' || route === 'code') && !isLoopback(req)) return sendJson(res, 403, { error: 'solo desde este equipo' });
  if (route === 'pair') {
    if (pairBlocked(req.socket.remoteAddress)) return sendJson(res, 429, { error: 'demasiados_intentos' }, { 'Retry-After': '60' });
  }
  readRemoteBody(req, res, (body) => {
    if (route === 'screen') {
      const r = hub.openScreen(typeof body.screenToken === 'string' ? body.screenToken : undefined);
      return sendJson(res, 200, { ...r, phoneUrl: SCHEME + '://' + (process.env.REMOTE_HOST || lanIps[0] || 'localhost') + ':' + port + '/remote/' });
    }
    if (route === 'code') {
      const r = typeof body.screenToken === 'string' ? hub.newCode(body.screenToken) : null;
      return r ? sendJson(res, 200, r) : sendJson(res, 401, { error: 'no_autorizado' });
    }
    if (route === 'pair') {
      // se repite aquí: los cuerpos pueden llegar tarde y el chequeo de arriba no vio los fallos de las demás conexiones
      if (pairBlocked(req.socket.remoteAddress)) return sendJson(res, 429, { error: 'demasiados_intentos' }, { 'Retry-After': '60' });
      const r = hub.pair(typeof body.code === 'string' ? body.code : '');
      if (r.ok) return sendJson(res, 200, { roomId: r.roomId, phoneToken: r.phoneToken, expiresAt: r.expiresAt });
      const ip = req.socket.remoteAddress;
      pairFails.set(ip, [...(pairFails.get(ip) || []), Date.now()]);
      return sendJson(res, 400, { error: r.error });
    }
    if (route === 'beat') {   // latido del celular (cada 1,5 s): solo señal de vida, no se reenvía
      const r = hub.beat(typeof body.token === 'string' ? body.token : '');
      return r.ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 401, { error: r.error });
    }
    if (route === 'leave') {   // el celular cierra la conexión a propósito
      const r = hub.leave(typeof body.token === 'string' ? body.token : '');
      return r.ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 401, { error: r.error });
    }
    const r = hub.relay(typeof body.token === 'string' ? body.token : '', body.msg);
    return r.ok ? sendJson(res, 200, { ok: true }) : sendJson(res, relayStatus[r.error] || 400, { error: r.error });
  });
}

// Consultas de venta por voz: { q, params } → SQL armado en lib/datos-core.mjs → webhook n8n de ExE. El SQL nunca viene del navegador.
// Preguntas de ventas por voz que el atajo no contesta: { pregunta, sessionId } → flujo n8n SIMIBOT-UI → tarjeta (lib/simibot-core.mjs).
let simibotCore;
function simibot(req, res) {
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > 4 * 1024) { tooBig = true; sendJson(res, 413, { error: 'cuerpo demasiado grande' }); req.destroy(); }
    else chunks.push(c);
  });
  req.on('end', async () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { error: 'el cuerpo no es JSON' }); }
    try {
      simibotCore = simibotCore || await import(pathToFileURL(path.join(root, '..', 'netlify', 'functions', 'lib', 'simibot-core.mjs')).href);
      sendJson(res, 200, await simibotCore.askSimibot(body), { 'Cache-Control': 'no-store' });
    } catch (e) {
      const status = e && [400, 504].includes(e.status) ? e.status : 502;
      if (status !== 400) console.error('[simibot]', (e && e.message) || e);
      sendJson(res, status, { error: status === 400 ? e.message : 'sin respuesta' });
    }
  });
}

let datosCore;
function datos(req, res) {
  const chunks = []; let size = 0, tooBig = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > 4 * 1024) { tooBig = true; sendJson(res, 413, { error: 'cuerpo demasiado grande' }); req.destroy(); }
    else chunks.push(c);
  });
  req.on('end', async () => {
    if (tooBig) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return sendJson(res, 400, { error: 'el cuerpo no es JSON' }); }
    if (!body || typeof body.q !== 'string') return sendJson(res, 400, { error: 'falta q' });
    try {
      exeCore = exeCore || await import(pathToFileURL(path.join(root, '..', 'netlify', 'functions', 'lib', 'exe-core.mjs')).href);
      datosCore = datosCore || await import(pathToFileURL(path.join(root, '..', 'netlify', 'functions', 'lib', 'datos-core.mjs')).href);
      const out = await datosCore.runDatosQuery(body.q, body.params || {}, { url: exeCore.exeWebhookUrl() });
      sendJson(res, 200, out, { 'Cache-Control': 'no-store' });
    } catch (e) {
      const status = e && (e.status === 400 || e.status === 504) ? e.status : 502;
      if (status !== 400) console.error('[datos]', body.q, (e && e.message) || e);
      sendJson(res, status, { error: status === 400 ? e.message : 'sin datos' });
    }
  });
}

const createServer = HTTPS ? (h) => require('https').createServer(tlsOptions(), h) : (h) => http.createServer(h);
createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (urlPath.includes('\0')) {               // a NUL byte is never a file name (fs would throw)
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (urlPath.startsWith('/api/remote/')) return remoteApi(req, res, urlPath);
  if (urlPath === '/remote' || urlPath.startsWith('/remote/')) {
    if (!LAN) { res.writeHead(404); return res.end('Not found'); }
    if (urlPath === '/remote') { res.writeHead(301, { Location: '/remote/' + new URL(req.url, 'http://localhost').search }); return res.end(); }
    if (urlPath === '/remote/') urlPath = '/remote/index.html';
  }
  if (urlPath === '/api/face-overrides') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method === 'GET') return readFaces(res);
    if (req.method === 'POST') {
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'solo desde este equipo' });
      if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
        return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
      }
      return saveFaces(req, res);
    }
    return sendJson(res, 405, { ok: false, error: 'método no permitido' });
  }
  if (urlPath === '/api/produccion') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method === 'GET') return readProd(res);
    if (req.method === 'POST') {
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'solo desde este equipo' });
      if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
      return saveProd(req, res);
    }
    return sendJson(res, 405, { ok: false, error: 'método no permitido' });
  }
  if (urlPath === '/api/expresiones') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method === 'GET') return readLib(res);
    if (req.method === 'POST') {
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, error: 'solo desde este equipo' });
      if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
      return saveLib(req, res);
    }
    return sendJson(res, 405, { ok: false, error: 'método no permitido' });
  }
  if (urlPath === '/api/map-token') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    return sendJson(res, 200, { token: mapToken() });
  }
  if (urlPath === '/api/chat') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'método no permitido' });
    if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
      return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
    }
    return chat(req, res);
  }
  if (urlPath === '/api/sentimiento') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'método no permitido' });
    if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
      return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
    }
    return sentimiento(req, res);
  }
  if (urlPath === '/api/simibot') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'método no permitido' });
    if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
      return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
    }
    return simibot(req, res);
  }
  if (urlPath === '/api/datos') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'método no permitido' });
    if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
      return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
    }
    return datos(req, res);
  }
  if (urlPath === '/api/exe') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'método no permitido' });
    if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
      return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
    }
    return exe(req, res);
  }
  const file = path.join(root, urlPath === '/' ? 'home.html' : urlPath);
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found');
    }
    // no cache: the browser must fetch the current page and model after each rebuild or edit
    res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(port, HOST, () => {
  setInterval(() => hub.ping(), 1500);
  setInterval(() => hub.checkSilence(), CHECK_MS);
  console.log('Visor en ' + SCHEME + '://localhost:' + port);
  for (const ip of lanIps) console.log('Red local: ' + SCHEME + '://' + ip + ':' + port);
});

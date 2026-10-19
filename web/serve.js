// Servidor estático mínimo para el visor. Uso: node serve.js  (luego abre http://localhost:8080)
// Escucha solo en 127.0.0.1: ningún otro equipo de la red puede leer ni escribir.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const port = Number(process.env.PORT) || 8080;
const HOST = '127.0.0.1';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
};

// face overrides of the face editor (web/editor.html): {"faces": {"bx,by,bz": "material"}} in scripts/face_overrides.json
const FACE_FILE = path.join(root, '..', 'scripts', 'face_overrides.json');
const MAX_BODY = 1024 * 1024;
// the API answers only to this server's own pages (a page from another site, or a DNS-rebinding name, is refused)
const ALLOWED_HOSTS = new Set(['localhost:' + port, '127.0.0.1:' + port]);
const ALLOWED_ORIGINS = new Set(['http://localhost:' + port, 'http://127.0.0.1:' + port]);

const sendJson = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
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

http.createServer((req, res) => {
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
  if (urlPath === '/api/face-overrides') {
    if (!ALLOWED_HOSTS.has(req.headers.host)) return sendJson(res, 403, { ok: false, error: 'host no permitido' });
    if (req.method === 'GET') return readFaces(res);
    if (req.method === 'POST') {
      if (req.headers.origin !== undefined && !ALLOWED_ORIGINS.has(req.headers.origin)) {
        return sendJson(res, 403, { ok: false, error: 'origen no permitido' });
      }
      return saveFaces(req, res);
    }
    return sendJson(res, 405, { ok: false, error: 'método no permitido' });
  }
  const file = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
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
}).listen(port, HOST, () => console.log('Visor en http://localhost:' + port));

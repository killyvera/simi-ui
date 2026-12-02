import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PORT = 18931;
const serveJs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'serve.js');
let child;

function req(method, url, { body, host = 'localhost:' + PORT } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port: PORT, method, path: url, headers: { Host: host, ...(data !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json; try { json = JSON.parse(text); } catch (_) { /* no json */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    r.on('error', reject);
    if (data !== null) r.write(data);
    r.end();
  });
}

// Abre un SSE y devuelve { status, next(): Promise<sobre>, close() }
function sse(token) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method: 'GET', path: '/api/remote/events?token=' + encodeURIComponent(token), headers: { Host: 'localhost:' + PORT } }, (res) => {
      let buf = '';
      const queue = [];
      const waiters = [];
      res.setEncoding('utf8');
      res.on('data', (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const line = block.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const env = JSON.parse(line.slice(6));
          if (waiters.length) waiters.shift()(env); else queue.push(env);
        }
      });
      resolve({
        status: res.statusCode, headers: res.headers,
        next: () => new Promise((ok) => { if (queue.length) ok(queue.shift()); else waiters.push(ok); }),
        close: () => r.destroy(),
      });
      if (res.statusCode !== 200) res.resume();
    });
    r.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
    r.end();
  });
}

before(async () => {
  child = spawn(process.execPath, [serveJs], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('el servidor no arrancó')), 8000);
    child.stdout.on('data', (d) => { if (String(d).includes('Visor en')) { clearTimeout(t); resolve(); } });
    child.on('exit', () => reject(new Error('el servidor salió')));
  });
});
after(() => { if (child) child.kill(); });

test('status responde v1', async () => {
  const r = await req('GET', '/api/remote/status');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, v: 1 });
});

test('screen + pair + events + send de punta a punta', async () => {
  const s = await req('POST', '/api/remote/screen', { body: {} });
  assert.equal(s.status, 200);
  assert.match(s.json.code, /^\d{6}$/);
  assert.match(s.json.phoneUrl, /^http:\/\/.+:18931\/remote\/$/);
  const screen = await sse(s.json.screenToken);
  assert.equal(screen.status, 200);
  assert.match(screen.headers['content-type'], /text\/event-stream/);
  try {
    const p = await req('POST', '/api/remote/pair', { body: { code: s.json.code } });
    assert.equal(p.status, 200);
    assert.ok(p.json.phoneToken);
    const t0 = Date.now();
    const sent = await req('POST', '/api/remote/send', { body: { token: p.json.phoneToken, msg: { v: 1, type: 'query', payload: { text: 'jalisco' } } } });
    assert.equal(sent.status, 200);
    assert.deepEqual(sent.json, { ok: true });
    let env;
    do { env = await screen.next(); } while (env.type !== 'query');
    assert.equal(env.payload.text, 'jalisco');
    assert.ok(Date.now() - t0 < 1000);
  } finally { screen.close(); }
});

test('events con token inválido → 401', async () => {
  const e = await sse('nope');
  assert.equal(e.status, 401);
  e.close();
});

test('send con cuerpo no JSON → 400; 17 KB → 400; query de 501 → 400; el servidor sigue vivo', async () => {
  const s = await req('POST', '/api/remote/screen', { body: {} });
  const p = await req('POST', '/api/remote/pair', { body: { code: s.json.code } });
  assert.equal((await req('POST', '/api/remote/send', { body: 'esto no es json' })).status, 400);
  assert.equal((await req('POST', '/api/remote/send', { body: JSON.stringify({ token: p.json.phoneToken, msg: { v: 1, type: 'query', payload: { text: 'x'.repeat(17 * 1024) } } }) })).status, 400);
  const q = await req('POST', '/api/remote/send', { body: { token: p.json.phoneToken, msg: { v: 1, type: 'query', payload: { text: 'a'.repeat(501) } } } });
  assert.equal(q.status, 400);
  assert.equal((await req('POST', '/api/remote/send', { body: { token: 'malo', msg: { v: 1, type: 'nav', payload: {} } } })).status, 401);
  assert.equal((await req('GET', '/api/remote/status')).status, 200);
});

test('Host ajeno → 403', async () => {
  const r = await req('GET', '/api/remote/status', { host: 'evil.example:18931' });
  assert.equal(r.status, 403);
});

test('GET /remote/ → 200 text/html', async () => {
  const r = await req('GET', '/remote/');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /text\/html/);
});

test('pair: cuerpos retenidos y liberados juntos no esquivan el límite (carrera)', async () => {
  const body = JSON.stringify({ code: '000001' });
  const N = 8;
  // todas las conexiones envían cabeceras (con Content-Length) y retienen el cuerpo hasta que todas están abiertas
  const socks = await Promise.all(Array.from({ length: N }, () => new Promise((resolve, reject) => {
    const s = net.connect(PORT, '127.0.0.1', () => {
      s.write(['POST /api/remote/pair HTTP/1.1', 'Host: localhost:' + PORT, 'Content-Type: application/json', 'Content-Length: ' + Buffer.byteLength(body), 'Connection: close', '', ''].join('\r\n'));
      resolve(s);
    });
    s.on('error', reject);
  })));
  await new Promise((r) => setTimeout(r, 200));   // las cabeceras ya pasaron el primer chequeo
  const statuses = await Promise.all(socks.map((s) => new Promise((resolve) => {
    let buf = '';
    s.on('data', (c) => { buf += c; });
    s.on('close', () => resolve(Number((buf.match(/^HTTP\/1\.1 (\d+)/) || [])[1])));
    s.write(body);
  })));
  const n429 = statuses.filter((x) => x === 429).length;
  const failures = statuses.filter((x) => x === 400).length;
  assert.ok(n429 >= 1, 'al menos uno debe recibir 429: ' + statuses);
  assert.ok(failures <= 5, 'como mucho 5 intentos fallidos llegan al hub: ' + statuses);
});

test('pair: pasado el límite de 5 fallos en 60 s, el siguiente intento → 429', async () => {
  // la prueba anterior ya gastó los 5 intentos fallidos de esta IP (comparten ventana)
  const r = await req('POST', '/api/remote/pair', { body: { code: '000000' } });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'demasiados_intentos');
});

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

function req(method, url, { body, host = 'localhost:' + PORT, headers = {}, port = PORT } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: host, ...headers, ...(data !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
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

// arranca serve.js y espera a que escuche
function startServer(env) {
  const c = spawn(process.execPath, [serveJs], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('el servidor no arrancó')), 8000);
    c.stdout.on('data', (d) => { if (String(d).includes('Visor en')) { clearTimeout(t); resolve(c); } });
    c.on('exit', () => reject(new Error('el servidor salió')));
  });
}

// el control remoto solo existe con LAN=1; HOST=127.0.0.1 para que la prueba no abra el puerto a la red
before(async () => {
  child = await startServer({ PORT: String(PORT), LAN: '1', HOST: '127.0.0.1', REMOTE_HOST: 'pantalla.test' });
});
after(() => { if (child) child.kill(); });

test('sin LAN: /api/remote/* y /remote/ → 404', async () => {
  const PORT2 = PORT + 1;
  const c = await startServer({ PORT: String(PORT2), LAN: '0', HOST: '127.0.0.1' });
  try {
    const host = 'localhost:' + PORT2;
    assert.equal((await req('GET', '/api/remote/status', { port: PORT2, host })).status, 404);
    assert.equal((await req('POST', '/api/remote/screen', { port: PORT2, host, body: {} })).status, 404);
    assert.equal((await req('GET', '/remote/', { port: PORT2, host })).status, 404);
    assert.equal((await req('GET', '/remote', { port: PORT2, host })).status, 404);
  } finally { c.kill(); }
});

test('GET /remote → 301 a /remote/ (conserva la consulta)', async () => {
  const r = await req('GET', '/remote?code=123456');
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, '/remote/?code=123456');
});

test('REMOTE_HOST cuenta como host y origen propios', async () => {
  assert.equal((await req('GET', '/api/remote/status', { host: 'pantalla.test:' + PORT })).status, 200);
  const r = await req('POST', '/api/remote/send', { host: 'pantalla.test:' + PORT, headers: { Origin: 'http://pantalla.test:' + PORT }, body: { token: 'malo', msg: { v: 1, type: 'nav', payload: {} } } });
  assert.equal(r.status, 401);   // pasó el filtro de origen; el token es lo que falla
});

test('POST con Origin ajeno → 403', async () => {
  const r = await req('POST', '/api/remote/send', { headers: { Origin: 'http://evil.example' }, body: { token: 'x', msg: { v: 1, type: 'nav', payload: {} } } });
  assert.equal(r.status, 403);
});

test('code: 200 con screenToken válido, 401 con uno malo; celular con tipo de pantalla → 400; beat', async () => {
  const s = await req('POST', '/api/remote/screen', { body: {} });
  const c = await req('POST', '/api/remote/code', { body: { screenToken: s.json.screenToken } });
  assert.equal(c.status, 200);
  assert.match(c.json.code, /^\d{6}$/);
  assert.equal((await req('POST', '/api/remote/code', { body: { screenToken: 'malo' } })).status, 401);
  const p = await req('POST', '/api/remote/pair', { body: { code: c.json.code } });
  assert.equal(p.status, 200);
  const ack = await req('POST', '/api/remote/send', { body: { token: p.json.phoneToken, msg: { v: 1, type: 'ack', payload: { ref: 'x' } } } });
  assert.equal(ack.status, 400);
  assert.equal(ack.json.error, 'tipo_no_permitido');
  assert.equal((await req('POST', '/api/remote/beat', { body: { token: p.json.phoneToken } })).status, 200);
  assert.equal((await req('POST', '/api/remote/beat', { body: { token: 'malo' } })).status, 401);
});

test('leave: 200 con el token del celular, después ese token ya no late (401)', async () => {
  const s = await req('POST', '/api/remote/screen', { body: {} });
  const p = await req('POST', '/api/remote/pair', { body: { code: s.json.code } });
  assert.equal((await req('POST', '/api/remote/leave', { body: { token: p.json.phoneToken } })).status, 200);
  assert.equal((await req('POST', '/api/remote/beat', { body: { token: p.json.phoneToken } })).status, 401);
  assert.equal((await req('POST', '/api/remote/leave', { body: { token: 'malo' } })).status, 401);
});

test('status responde v1', async () => {
  const r = await req('GET', '/api/remote/status');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, v: 1, screenName: 'Mapa Presidencia' });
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

// --- nombre de pantalla y transcripción ---
function fakeWhisper(reply = { text: 'hola mundo' }) {
  const calls = [];
  const srv = http.createServer((rq, rs) => {
    const ch = [];
    rq.on('data', (c) => ch.push(c));
    rq.on('end', () => {
      calls.push({ type: rq.headers['content-type'], body: Buffer.concat(ch) });
      if (reply === null) { rs.writeHead(500); return rs.end('x'); }
      rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(reply));
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ calls, port: srv.address().port, close: () => srv.close() })));
}
// raw: POST binario con Content-Type propio y token Bearer opcional
function rawPost(port, urlPath, { body, type, token }) {
  return new Promise((resolve, reject) => {
    const h = { Host: 'localhost:' + port, 'Content-Length': body.length };
    if (type) h['Content-Type'] = type;
    if (token) h.Authorization = 'Bearer ' + token;
    const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: urlPath, headers: h }, (res) => {
      const ch = []; res.on('data', (c) => ch.push(c));
      res.on('end', () => { const text = Buffer.concat(ch).toString('utf8'); let json; try { json = JSON.parse(text); } catch (_) { /* no json */ } resolve({ status: res.statusCode, json }); });
    });
    r.on('error', (e) => (e.code === 'ECONNRESET' || e.code === 'EPIPE') ? resolve({ status: 'reset' }) : reject(e));
    r.end(body);
  });
}
async function pareado(port) {
  const host = 'localhost:' + port;
  const s = await req('POST', '/api/remote/screen', { port, host, body: {} });
  const p = await req('POST', '/api/remote/pair', { port, host, body: { code: s.json.code } });
  return p.json.phoneToken;
}

test('status: screenName por defecto, personalizado y recortado a 40', async () => {
  assert.equal((await req('GET', '/api/remote/status')).json.screenName, 'Mapa Presidencia');
  const largo = 'A'.repeat(60);
  const c = await startServer({ PORT: String(PORT + 2), LAN: '1', HOST: '127.0.0.1', REMOTE_SCREEN_NAME: largo });
  try {
    const r = await req('GET', '/api/remote/status', { port: PORT + 2, host: 'localhost:' + (PORT + 2) });
    assert.equal(r.json.screenName, 'A'.repeat(40));
  } finally { c.kill(); }
});

test('transcribe sin motor → 501 (con audio válido)', async () => {
  const P = PORT + 6;   // servidor propio: el principal ya agotó los intentos de emparejar de la IP
  const c = await startServer({ PORT: String(P), LAN: '1', HOST: '127.0.0.1' });
  try {
    const r = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([1, 2, 3]), type: 'audio/webm', token: await pareado(P) });
    assert.equal(r.status, 501);
    assert.equal(r.json.error, 'no_disponible');
  } finally { c.kill(); }
});

test('transcribe con motor: 200 { texto }, ignora ;codecs=, y los errores no llaman al motor', async () => {
  const w = await fakeWhisper();
  const P = PORT + 3;
  const c = await startServer({ PORT: String(P), LAN: '1', HOST: '127.0.0.1', REMOTE_WHISPER_URL: 'http://127.0.0.1:' + w.port + '/asr' });
  try {
    const tok = await pareado(P);
    const ok = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([9, 8, 7]), type: 'audio/webm;codecs=opus', token: tok });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json, { ok: true, texto: 'hola mundo' });
    assert.equal(w.calls.length, 1);
    assert.deepEqual([...w.calls[0].body], [9, 8, 7]);
    assert.equal(w.calls[0].type, 'audio/webm');

    const antes = w.calls.length;
    const grande = await rawPost(P, '/api/remote/transcribe', { body: Buffer.alloc(2097153, 1), type: 'audio/webm', token: tok });
    assert.ok(grande.status === 413 || grande.status === 'reset');
    if (grande.status === 413) assert.equal(grande.json.error, 'audio_demasiado_grande');
    assert.equal((await rawPost(P, '/api/remote/transcribe', { body: Buffer.alloc(2097152, 1), type: 'audio/webm', token: tok })).status, 200);   // el límite exacto pasa
    const llamadasTrasLimite = w.calls.length;
    assert.equal(llamadasTrasLimite, antes + 1);
    const t = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([1]), type: 'text/plain', token: tok });
    assert.equal(t.status, 415); assert.equal(t.json.error, 'tipo_no_admitido');
    const v = await rawPost(P, '/api/remote/transcribe', { body: Buffer.alloc(0), type: 'audio/webm', token: tok });
    assert.equal(v.status, 400); assert.equal(v.json.error, 'audio_vacio');
    const sin = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([1]), type: 'audio/webm' });
    assert.equal(sin.status, 401);
    const malo = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([1]), type: 'audio/webm', token: 'malo' });
    assert.equal(malo.status, 401);
    assert.equal(w.calls.length, llamadasTrasLimite);   // ningún error llegó al motor
  } finally { c.kill(); w.close(); }
});

test('transcribe: el motor falla → 502 motor_fallo; URL externa → sin motor (501)', async () => {
  const w = await fakeWhisper(null);
  const P = PORT + 4;
  const c = await startServer({ PORT: String(P), LAN: '1', HOST: '127.0.0.1', REMOTE_WHISPER_URL: 'http://127.0.0.1:' + w.port });
  const P2 = PORT + 5;
  const c2 = await startServer({ PORT: String(P2), LAN: '1', HOST: '127.0.0.1', REMOTE_WHISPER_URL: 'https://api.openai.com/v1/audio' });
  try {
    const r = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([1]), type: 'audio/mpeg', token: await pareado(P) });
    assert.equal(r.status, 502); assert.equal(r.json.error, 'motor_fallo');
    const r2 = await rawPost(P2, '/api/remote/transcribe', { body: Buffer.from([1]), type: 'audio/mpeg', token: await pareado(P2) });
    assert.equal(r2.status, 501);
  } finally { c.kill(); c2.kill(); w.close(); }
});

test('transcribe: motor colgado → 502 motor_fallo (REMOTE_WHISPER_TIMEOUT_MS)', async () => {
  const colgado = http.createServer(() => { /* nunca responde */ });
  await new Promise((ok) => colgado.listen(0, '127.0.0.1', ok));
  const P = PORT + 7;
  const c = await startServer({ PORT: String(P), LAN: '1', HOST: '127.0.0.1', REMOTE_WHISPER_URL: 'http://127.0.0.1:' + colgado.address().port, REMOTE_WHISPER_TIMEOUT_MS: '200' });
  try {
    const r = await rawPost(P, '/api/remote/transcribe', { body: Buffer.from([1]), type: 'audio/webm', token: await pareado(P) });
    assert.equal(r.status, 502); assert.equal(r.json.error, 'motor_fallo');
  } finally { c.kill(); colgado.closeAllConnections(); colgado.close(); }
});

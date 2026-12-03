'use strict';
// Transcripción de voz del control remoto: el audio del celular solo viaja a un motor LOCAL (REMOTE_WHISPER_URL).
// Sin red propia en las pruebas: se inyecta `fetch`.

// true si el host de la URL es propio: loopback, 10/8, 172.16/12, 192.168/16 o *.local
function isLocalUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch (_) { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function createTranscriber({ url, fetch: doFetch, timeoutMs = 30000 } = {}) {
  const f = doFetch || (typeof fetch === 'function' ? fetch : null);
  const available = !!(url && f && isLocalUrl(url));
  async function transcribe(buffer, mime) {
    if (!available) throw new Error('no_disponible');
    // límite de tiempo (también para leer la respuesta) y sin redirecciones: el audio no debe salir del motor local
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error('motor_timeout')), timeoutMs);
    let data;
    try {
      const res = await f(url, { method: 'POST', headers: { 'Content-Type': mime }, body: buffer, redirect: 'error', signal: ac.signal });
      if (!res.ok) throw new Error('motor_http_' + res.status);
      data = await res.json();
    } finally { clearTimeout(timer); }
    if (!data || typeof data.text !== 'string') throw new Error('motor_respuesta_invalida');
    return { texto: data.text.trim() };
  }
  return { available, transcribe };
}

module.exports = { createTranscriber, isLocalUrl };

// Grabadora de audio del celular para el micrófono del control remoto. Módulo ES sin DOM.
// Todo se inyecta (MediaRecorder, getUserMedia, reloj) para poder probarla con dobles.
export const MAX_MS = 30000;
// preferencia de formato: el primero que el navegador sepa grabar
const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];

export function createRecorder({
  MediaRecorder: MR = (typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined),
  getUserMedia = (c) => navigator.mediaDevices.getUserMedia(c),
  now = () => Date.now(),
  setTimeout: setT = (...a) => setTimeout(...a),
  clearTimeout: clearT = (...a) => clearTimeout(...a),
  maxMs = MAX_MS,
  onLimite = () => {},         // se llegó al tope: quien llama pide stop() para recoger el audio
  onInterrumpida = () => {},   // el sistema cortó la grabación (permiso retirado, micrófono ocupado): se descartó
} = {}) {
  let stream = null;
  let rec = null;
  let chunks = [];
  let timer = null;
  let startedAt = 0;
  let stopping = null;   // promesa de stop() en curso o ya terminado y sin recoger
  let resolveStop = null;
  let discard = false;
  let gen = 0;           // distingue una grabación de la siguiente (eventos tardíos de la anterior se ignoran)

  const api = {
    estado: 'inactivo',   // 'inactivo' | 'grabando'
    get elapsedMs() { return api.estado === 'grabando' ? now() - startedAt : 0; },
  };

  function release() {
    if (timer != null) { clearT(timer); timer = null; }
    if (stream) {
      for (const t of stream.getTracks()) { try { t.onended = null; t.stop(); } catch { /* ya parada */ } }
      stream = null;
    }
  }

  function finish(blob) {
    release();
    rec = null;
    chunks = [];
    api.estado = 'inactivo';
    const r = resolveStop;
    resolveStop = null;
    if (r) r(blob);
  }

  api.start = async () => {
    if (api.estado === 'grabando') return { ok: true };
    if (!MR) return { ok: false, error: 'no_soportado' };
    let s;
    try { s = await getUserMedia({ audio: true }); }
    catch (e) {
      return { ok: false, error: e && e.name === 'NotFoundError' ? 'sin_microfono' : 'permiso' };
    }
    const my = ++gen;
    try {
      const mimeType = typeof MR.isTypeSupported === 'function' ? MIMES.find((m) => MR.isTypeSupported(m)) : undefined;
      rec = mimeType ? new MR(s, { mimeType }) : new MR(s);
    } catch {
      for (const t of s.getTracks()) { try { t.stop(); } catch { /* nada */ } }
      return { ok: false, error: 'no_soportado' };
    }
    stream = s;
    chunks = [];
    discard = false;
    stopping = null;
    const mine = rec;
    mine.ondataavailable = (e) => { if (gen === my && e && e.data && e.data.size > 0) chunks.push(e.data); };
    mine.onstop = () => {
      if (gen !== my) return;
      if (resolveStop || discard) {
        const blob = discard || !chunks.length ? null : new Blob(chunks, { type: mine.mimeType || mimeType || 'audio/webm' });
        finish(blob && blob.size > 0 ? blob : null);
      } else {
        // paró sin que lo pidiéramos (permiso retirado, micrófono tomado por otra app)
        finish(null);
        onInterrumpida();
      }
    };
    mine.onerror = () => { if (gen === my && api.estado === 'grabando' && !resolveStop) { discard = true; try { mine.stop(); } catch { finish(null); onInterrumpida(); } } };
    for (const t of s.getTracks()) t.onended = () => { if (gen === my && api.estado === 'grabando' && !resolveStop) { discard = true; try { mine.stop(); } catch { finish(null); } onInterrumpida(); } };
    try { mine.start(); }
    catch { release(); rec = null; return { ok: false, error: 'no_soportado' }; }
    startedAt = now();
    api.estado = 'grabando';
    timer = setT(() => { timer = null; if (api.estado === 'grabando') { api.stop(); onLimite(); } }, maxMs);
    return { ok: true };
  };

  // Detiene y entrega el audio (Blob) o null si no había nada. Repetirlo devuelve la misma promesa.
  api.stop = () => {
    if (stopping) return stopping;
    if (api.estado !== 'grabando' || !rec) return Promise.resolve(null);
    stopping = new Promise((resolve) => { resolveStop = resolve; });
    if (timer != null) { clearT(timer); timer = null; }
    try { rec.stop(); } catch { finish(null); }
    return stopping;
  };

  // Descarta lo grabado y suelta el micrófono sin entregar nada.
  api.cancel = () => {
    if (api.estado !== 'grabando' || !rec) { release(); return null; }
    discard = true;
    const r = rec;
    try { if (r.state !== 'inactive') r.stop(); } catch { /* nada */ }
    finish(null);   // no espera al evento stop: el micrófono se suelta ya
    gen++;
    return null;
  };

  return api;
}

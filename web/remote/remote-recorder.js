// Grabadora de audio del celular para el micrófono del control remoto. Módulo ES sin DOM.
// Todo se inyecta (MediaRecorder, getUserMedia, reloj) para poder probarla con dobles.
export const MAX_MS = 30000;
// a partir de este tiempo con el dedo puesto, soltar detiene la grabación (mantener); antes, sigue grabando (toque)
export const HOLD_MS = 500;
// preferencia de formato: el primero que el navegador sepa grabar
const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];

// Al soltar el botón: 'detener' si se mantuvo apretado ≥ HOLD_MS; 'seguir' si fue un toque (el siguiente toque detiene).
export function alSoltar(heldMs, holdMs = HOLD_MS) {
  return Number.isFinite(heldMs) && heldMs >= holdMs ? 'detener' : 'seguir';
}

export function createRecorder({
  MediaRecorder: MR = (typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined),
  getUserMedia = (c) => navigator.mediaDevices.getUserMedia(c),
  now = () => Date.now(),
  setTimeout: setT = (...a) => setTimeout(...a),
  clearTimeout: clearT = (...a) => clearTimeout(...a),
  maxMs = MAX_MS,
  onLimite = () => {},         // se llegó al tope: quien llama pide stop() para recoger el audio
  onInterrumpida = () => {},   // el sistema cortó la grabación (permiso retirado, micrófono ocupado, error): se descartó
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
  let starting = null;   // promesa de start() mientras el navegador pide permiso
  let cancelReq = false;

  const api = {
    estado: 'inactivo',   // 'inactivo' | 'iniciando' | 'grabando'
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

  // Corte que no pidió nadie (error del grabador, pista terminada, parada del sistema): se descarta y se avisa.
  function interrumpir(my) {
    if (gen !== my || api.estado !== 'grabando' || resolveStop) return;
    const r = rec;
    gen++;   // el evento stop que sigue ya no cuenta
    try { if (r && r.state !== 'inactive') r.stop(); } catch { /* nada */ }
    finish(null);
    onInterrumpida();
  }

  function begin() {
    return (async () => {
      let s;
      try { s = await getUserMedia({ audio: true }); }
      catch (e) {
        return { ok: false, error: e && e.name === 'NotFoundError' ? 'sin_microfono' : 'permiso' };
      }
      if (cancelReq) {   // se canceló mientras el navegador pedía permiso
        for (const t of s.getTracks()) { try { t.stop(); } catch { /* nada */ } }
        return { ok: false, error: 'cancelado' };
      }
      const my = ++gen;
      let mimeType;
      let mine;
      try {
        mimeType = typeof MR.isTypeSupported === 'function' ? MIMES.find((m) => MR.isTypeSupported(m)) : undefined;
        mine = mimeType ? new MR(s, { mimeType }) : new MR(s);
      } catch {
        for (const t of s.getTracks()) { try { t.stop(); } catch { /* nada */ } }
        return { ok: false, error: 'no_soportado' };
      }
      stream = s;
      rec = mine;
      chunks = [];
      discard = false;
      stopping = null;
      mine.ondataavailable = (e) => { if (gen === my && e && e.data && e.data.size > 0) chunks.push(e.data); };
      mine.onstop = () => {
        if (gen !== my) return;
        if (resolveStop || discard) {
          const blob = discard || !chunks.length ? null : new Blob(chunks, { type: mine.mimeType || mimeType || 'audio/webm' });
          finish(blob && blob.size > 0 ? blob : null);
        } else {
          interrumpir(my);   // paró sin que lo pidiéramos
        }
      };
      mine.onerror = () => interrumpir(my);
      for (const t of s.getTracks()) t.onended = () => interrumpir(my);
      try { mine.start(); }
      catch { release(); rec = null; return { ok: false, error: 'no_soportado' }; }
      startedAt = now();
      api.estado = 'grabando';
      timer = setT(() => { timer = null; if (api.estado === 'grabando') { api.stop(); onLimite(); } }, maxMs);
      return { ok: true };
    })();
  }

  // Un segundo start() mientras el primero espera el permiso comparte su resultado (no abre otro micrófono).
  api.start = () => {
    if (api.estado === 'grabando') return Promise.resolve({ ok: true });
    if (starting) return starting;
    if (!MR) return Promise.resolve({ ok: false, error: 'no_soportado' });
    cancelReq = false;
    api.estado = 'iniciando';
    starting = begin().then((r) => {
      starting = null;
      if (api.estado === 'iniciando') api.estado = 'inactivo';
      return r;
    });
    return starting;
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
    if (starting) cancelReq = true;
    if (api.estado !== 'grabando' || !rec) { if (!starting) release(); return null; }
    discard = true;
    const r = rec;
    gen++;   // el evento stop de esta grabación ya no cuenta
    try { if (r.state !== 'inactive') r.stop(); } catch { /* nada */ }
    finish(null);   // no espera al evento stop: el micrófono se suelta ya
    return null;
  };

  return api;
}

// assets.js: registro compartido de datos (JSON, texto, binarios). Quien pida la misma URL recibe la MISMA promesa, asi la
// pantalla de carga (boot.js) descarga una vez y los modulos (modelo, mapa, reportes, buscador) reutilizan lo ya descargado
// sin volver a pedirlo ni a analizarlo. Descarga con progreso por bytes, vigilancia de red parada y reintentos.
//
//   const geo = await getJson('/map/unidades.geojson');              // comparte la descarga del arranque
//   const buf = await getBuffer('/model/head_rigged.glb', { onProgress: (loaded, total) => ... });
//   const svg = await getText(url);

const shared = new Map();   // clave url|as -> promesa del dato ya analizado

/** Error con la URL y el estado HTTP, para el registro de la pantalla de carga. */
export class AssetError extends Error {
  constructor(url, msg, status, cause) { super(msg, cause ? { cause } : undefined); this.name = 'AssetError'; this.url = url; this.status = status; }
  /** true si la red no llego al servidor (servidor apagado, sin conexion). */
  get offline() { return this.status === 0 && !this.message.startsWith('HTTP'); }
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Descarga una URL y la analiza como `as` ('json' | 'text' | 'buffer'). onProgress(loadedBytes, totalBytes|null) avisa por trozo.
 * Si la red se queda muda `stallMs` sin traer nada se aborta y se reintenta (`retries` veces, con espera creciente).
 */
export async function fetchTracked(url, { as = 'json', onProgress, retries = 2, stallMs = 20000, init } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    let stall = 0;
    const arm = () => { clearTimeout(stall); stall = setTimeout(() => ctl.abort(new AssetError(url, 'la red no responde')), stallMs); };
    try {
      arm();
      const res = await fetch(url, { ...init, signal: ctl.signal });
      if (!res.ok) throw new AssetError(url, 'HTTP ' + res.status, res.status);
      // Content-Length es el tamano COMPRIMIDO; los bytes que llegan ya vienen descomprimidos. Solo sirve de total si no hay compresion.
      const encoded = res.headers.get('content-encoding');
      const len = Number(res.headers.get('content-length'));
      const total = !encoded && Number.isFinite(len) && len > 0 ? len : null;
      let bytes;
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let loaded = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); loaded += value.byteLength; arm();
          onProgress?.(loaded, total);
        }
        bytes = new Uint8Array(loaded);
        let o = 0;
        for (const c of chunks) { bytes.set(c, o); o += c.byteLength; }
      } else {
        bytes = new Uint8Array(await res.arrayBuffer());
        onProgress?.(bytes.byteLength, bytes.byteLength);
      }
      clearTimeout(stall);
      if (as === 'buffer') return bytes.buffer;
      const text = new TextDecoder().decode(bytes);
      if (as === 'text') return text;
      try { return JSON.parse(text); } catch (e) { throw new AssetError(url, 'no es JSON válido'); }
    } catch (e) {
      clearTimeout(stall);
      lastErr = ctl.signal.aborted && ctl.signal.reason instanceof AssetError ? ctl.signal.reason : e;
      // "Failed to fetch" no dice nada: la red no llego al servidor (servidor apagado, sin conexion) o el service worker no tenia copia
      if (lastErr instanceof TypeError) lastErr = new AssetError(url, navigator.onLine === false ? 'sin conexión' : 'el servidor no responde', 0, lastErr);
      // un 404 o un JSON roto no se arreglan reintentando; una red caida o un 5xx, quiza si
      const status = lastErr?.status;
      if ((status && status < 500) || lastErr?.message === 'no es JSON válido') break;
      if (attempt < retries) await sleep(600 * (attempt + 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new AssetError(url, String(lastErr));
}

const keyOf = (url, as) => new URL(url, location.href).href + '|' + as;
function sharedFetch(url, as, opts) {
  const key = keyOf(url, as);
  if (shared.has(key)) {
    const p = shared.get(key);
    // quien llega despues tambien quiere progreso: con el dato ya listo se le avisa al terminar
    if (opts?.onProgress) p.then(() => opts.onProgress(1, 1), () => {});
    return p;
  }
  const p = fetchTracked(url, { ...opts, as });
  shared.set(key, p);
  p.catch(() => { if (shared.get(key) === p) shared.delete(key); });   // un fallo no se queda pegado: la siguiente llamada reintenta
  return p;
}

/** JSON compartido: una descarga y un analisis por URL para toda la app. */
export const getJson = (url, opts) => sharedFetch(url, 'json', opts);
/** Texto compartido (SVG de iconos). */
export const getText = (url, opts) => sharedFetch(url, 'text', opts);
/** Binario compartido (modelo GLB). */
export const getBuffer = (url, opts) => sharedFetch(url, 'buffer', opts);
/** true si esa URL ya se pidio (lista o en camino). */
export const isLoaded = (url, as = 'json') => shared.has(keyOf(url, as));

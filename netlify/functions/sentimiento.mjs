// Sentiment: titulares de Google Noticias y tendencias de México leídos con un léxico en español. Sin clave ni costo.
// La lógica vive en lib/sentimiento-core.mjs (la comparte web/serve.js); aquí solo va el protocolo HTTP.
import { getSentiment, sanitizeQuery } from './lib/sentimiento-core.mjs';

const CACHE = 'public, max-age=120, s-maxage=900, stale-while-revalidate=3600';
const CACHE_STALE = 'public, max-age=30, s-maxage=60';   // una copia vieja no debe quedarse 15 minutos en el CDN
const NO_STORE = { 'Cache-Control': 'no-store' };
// una copia vieja, o a la que le faltaron imágenes (plazo agotado, paso de Google apagado), se reintenta pronto: el núcleo la guarda 2 minutos
const incomplete = (d) => d.stale === true || (d.sources && d.sources.images !== 'ok');

export default async (req) => {
  if (req.method !== 'GET') return Response.json({ error: 'método no permitido' }, { status: 405, headers: NO_STORE });
  const raw = new URL(req.url).searchParams.get('q');
  let q;
  if (raw !== null && raw !== '') {
    q = sanitizeQuery(raw);
    if (!q) return Response.json({ error: 'consulta inválida: usa de 2 a 60 letras, números, espacios o . , - &' }, { status: 400, headers: NO_STORE });
  }
  try {
    const data = await getSentiment({ q });
    if (!data) return Response.json({ error: 'sin datos' }, { status: 502, headers: NO_STORE });
    return Response.json(data, { headers: { 'Cache-Control': incomplete(data) ? CACHE_STALE : CACHE } });
  } catch (e) {
    // demasiadas consultas libres nuevas por minuto: se avisa cuándo reintentar y no se guarda en caché
    if (e && e.code === 'RATE_LIMIT') return Response.json({ error: 'demasiadas consultas, intenta en un momento' }, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(e.retryAfter || 60) } });
    return Response.json({ error: 'sin datos' }, { status: 502, headers: NO_STORE });
  }
};

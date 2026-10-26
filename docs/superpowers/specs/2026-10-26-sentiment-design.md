# Sentiment: la sala de emociones de Dr. Simi

Fecha: 2026-10-26. Estado: propuesta creativa construida (el usuario pidió "una propuesta, más que algo terminado; sé creativo").

## Objetivo

Una sección nueva, **Sentiment**, con su propio icono 3D, pensada para una **pantalla grande** (16:9, sala de juntas o pared de una sucursal):
muestra qué se dice y qué se siente en línea sobre **Dr. Simi** y **Farmacias Similares** y qué es tendencia en las búsquedas de México.
La forma de presentarlo es lo importante: tarjetas de cristal, componentes 3D, cifras enormes y la carita 3D de Simi que **cambia de
expresión sola** según la emoción de lo que está en pantalla, en una **pasarela automática** de titulares.

## Fuera de alcance (a propósito)

- Redes sociales (X, Facebook, Instagram, TikTok, Reddit): sin API abierta y gratuita estable. Se probó Reddit (403) y Bluesky (403).
- Análisis con IA de cada titular. El análisis es un léxico en español, determinista y sin costo. Queda como mejora (ver "Siguientes pasos").
- Búsquedas por marca en Google Trends: no hay API abierta. "Top de búsquedas" son las **tendencias diarias de México** (RSS público) y
  se marca cuáles se relacionan con salud, farmacias o las marcas.

## Fuentes (abiertas, gratuitas, sin clave)

| Fuente | Qué da | Verificada el 2026-10-26 |
|---|---|---|
| Google Noticias RSS `news.google.com/rss/search?q=…&hl=es-419&gl=MX&ceid=MX:es-419` | Titulares recientes con medio, fecha y enlace (≈ 50–60 por consulta a 30 días) | 200, ≈ 30 KB |
| Google Tendencias RSS `trends.google.com/trending/rss?geo=MX` | Top diario de búsquedas de México con tráfico aproximado y notas asociadas | 200, 10 elementos |
| GDELT DOC 2.0 | Tono de noticias | Descartada: 429 (1 consulta por 5 s) y respuesta vacía |
| Wikipedia pageviews | Interés | Descartada: cifras de 2 a 10 visitas al día, no sirven |

Ninguna tiene CORS: se consumen desde una **función de servidor** (`/api/sentimiento`), igual que `/api/chat`.

## Contrato de datos (`GET /api/sentimiento`)

Un solo JSON, el mismo en el servidor local (`web/serve.js`), en Netlify y en el respaldo `web/map/sentimiento-demo.json`.

```
{
  version: 1,
  source: 'live' | 'demo',
  generatedAt: ISO,                // cuándo se armó
  capturedAt?: ISO,                // solo en demo: cuándo se tomó la foto
  stale?: true,                    // se sirvió de caché porque Google falló
  geo: 'MX',
  topics: Topic[],                 // en este orden: drsimi, similares, sector
  trends: { geo, fetchedAt: ISO, items: Trend[] } | null,
  sources: { news: 'ok'|'error', trends: 'ok'|'error' }
}
Topic = {
  id: 'drsimi'|'similares'|'sector'|'custom',
  label: string,                   // 'Dr. Simi' · 'Farmacias Similares' · 'Farmacias en México' · (custom: la consulta)
  query: string,
  windowDays: 30,
  n: number,                       // titulares únicos analizados
  score: number|null,              // sentimiento NETO -100..100 = round(100 * (positivos - negativos) / n); null si n = 0
  mood: 'muy_negativo'|'negativo'|'mixto'|'positivo'|'muy_positivo',
                                   // score >= 40 muy_positivo · >= 15 positivo · > -15 mixto · > -40 negativo · si no muy_negativo
  recent: { n, score|null },       // últimos 7 días
  prev:   { n, score|null },       // días 8 a 30
  delta: number|null,              // recent.score - prev.score; null si falta alguno o alguno tiene n < 3
  dominant: EmotionId,             // emoción con más titulares, sin contar 'neutral'; 'neutral' si no hay ninguna
  emotions: { alegria, confianza, sorpresa, tristeza, miedo, enojo, asco, neutral: number },   // CONTEOS; suman n
  series: { d: 'YYYY-MM-DD', n: number, score: number|null }[],   // últimos 14 días, ascendente, con los días sin notas (n 0, score null)
  headlines: Headline[]            // más nuevos primero, máx. 30
}
Headline = { id, title /* sin " - Medio" */, source, url, ts: ISO, polarity: -1..1 (2 decimales), emotion: EmotionId, intensity: 0..1 }
Trend = { rank, term, traffic: number|null, trafficLabel: string /* '2 mil+' */, ts: ISO, picture: string|null, pictureSource: string|null,
          polarity, emotion, intensity, related: boolean, news: { title, source, url }[] /* máx. 3 */ }
EmotionId = 'alegria' | 'confianza' | 'sorpresa' | 'tristeza' | 'miedo' | 'enojo' | 'asco' | 'neutral'
```

Reglas (heredan las del contrato de Resumen):
1. **Dato ausente es `null`** y se pinta "—"; nunca un 0 inventado. Sin titulares no se dibuja la gráfica.
2. **Sentimiento neto** = % de titulares positivos − % de negativos, sobre todos los titulares (los neutros cuentan en la base). Es la métrica
   habitual de escucha social y se explica en pantalla.
3. La pantalla dice siempre de dónde sale: "Titulares de Google Noticias, últimos 30 días; lectura automática, orientativa".
4. `?q=término` (2–60 caracteres, texto limpio) devuelve el mismo JSON con `topics: [custom]` y `trends: null`. Es el "pregúntale a Simi".
5. Caché en memoria 15 min; `Cache-Control: public, max-age=120, s-maxage=900, stale-while-revalidate=3600`. Si Google falla y hay caché vieja, se
   sirve con `stale: true`; si no hay nada, 502 `{ error }` y el cliente usa el respaldo demo.

## Mapa emoción → Simi

Simi tiene 8 expresiones (`feliz, triste, enojado, sorpresa, miedo, asco, pensativo, guino`) y `neutro`. Las 7 emociones más la neutral usan todas:

| Emoción | Expresión de Simi | Color | Icono (Tabler) |
|---|---|---|---|
| alegría | `feliz` | `#ffd24a` oro | `mood-happy` |
| confianza | `guino` | `#4ee6a1` menta | `mood-smile-beam` |
| sorpresa | `sorpresa` | `#5ad7ff` cielo | `mood-surprised` |
| tristeza | `triste` | `#6c8cff` índigo | `mood-sad` |
| miedo | `miedo` | `#b57cff` violeta | `mood-nervous` |
| enojo | `enojado` | `#ff5d6c` rojo | `mood-angry` |
| asco | `asco` | `#b4d63c` lima | `mood-sick` |
| neutral | `pensativo` | `#9fb3d1` gris azul | `mood-neutral` |

## Diseño visual (pantalla grande, 16:9, todo en unidades `--u`)

```
┌ Sentiment · icono 3D · "Qué se siente sobre Dr. Simi y Farmacias Similares"   ● En vivo · hace 3 min   ⏸ ⟳ ✕ ┐
│  SIMI (grande, su canvas)  │  PASARELA 3D de titulares (auto)          │  TOP DE BÚSQUEDAS (México)        │
│  aura + partículas         │  ‹ carta ›  la activa grande, las demás   │  10 filas: posición, término,     │
│  "Se siente: Alegría"      │  de perfil; barra de avance; filtros      │  barra de tráfico, esfera de ánimo│
├────────────────────────────┼────────────────────────────────────────────┤  la fila activa muestra su nota   │
│  EMOCIONES: 7 columnas 3D  │  PULSO: 3 orbes (Dr. Simi, Similares,     │                                   │
│  (clic = filtra y Simi la  │  Sector) con cifra neta enorme, delta y   │                                   │
│  actúa)                    │  minigráfica de 14 días                   │                                   │
└────────────────────────────┴────────────────────────────────────────────┴───────────────────────────────────┘
```

- **Pasarela automática**: cartas de cristal en perspectiva (coverflow CSS 3D). Cada 8 s avanza; al llegar una carta al centro
  **Simi cambia de expresión, dice una frase corta con la boca y el ambiente cambia de color** (aura, partículas). Pausa al tocar; ←/→ navegan.
  Orden variado: se alternan emociones para que la cara cambie seguido.
- **Orbe de pulso** (three.js): esfera de plasma cuyo color y agitación salen del sentimiento neto, con 7 satélites que orbitan,
  su tamaño es la parte de cada emoción. Cifra neta enorme encima.
- **Columnas de emociones** (three.js): barras de vidrio con tapa redonda que crecen con muelle; la dominante brilla.
- **Partículas por emoción** (canvas 2D): confeti dorado (alegría), anillos (confianza), destellos (sorpresa), gotas (tristeza),
  parpadeo (miedo), brasas (enojo), burbujas verdes (asco), polvo (neutral).
- **Icono 3D propio**: `icon3d.js` aprende a **cambiar de carita** (`names` + `colors`): feliz → sorprendida → triste → enojada → guiño → corazón,
  con un aplastamiento al cambiar y el color de la emoción.
- Sin WebGL: orbes y columnas se dibujan en CSS. Con `prefers-reduced-motion`: sin autoavance, sin partículas, sin rebotes.
- Vertical o móvil: una columna con Simi arriba y las tarjetas debajo con desplazamiento.

## Integración

- `home.html`: acceso en el inicio Asistente (5º icono), en el menú orbital, `?open=sentiment`, panel único (cierra el mapa), Simi se coloca en su hueco
  (`sentiment.slot()`), mismo patrón que el inicio Asistente.
- `sw.js`: versión nueva (la siguiente a la de `main` al integrar) y archivos nuevos en `PRECACHE`.
- Netlify: `netlify/functions/sentimiento.mjs` + redirect `/api/sentimiento` en `netlify.toml`. Servidor local: ruta en `web/serve.js`.

## Archivos

Nuevos: `netlify/functions/lib/sentimiento-core.mjs`, `netlify/functions/sentimiento.mjs`, `scripts/check-sentimiento.mjs`, `scripts/build-sentiment-demo.mjs`,
`web/map/sentimiento-demo.json`, `web/sentiment.js`, `web/sentiment.css`, `web/sentiment-data.js`, `web/sentiment-3d.js`, `web/sentiment-fx.js`,
`docs/sentiment.md`. Modificados: `web/home.html`, `web/home-assistant.js/.css`, `web/icon3d.js`, `web/glass.css`, `web/sw.js`, `web/serve.js`, `netlify.toml`.

## Verificación

- `node scripts/check-sentimiento.mjs` (léxico, puntaje neto, deduplicación, saneo de `q`, forma del contrato); con `--live` también prueba Google.
- Navegador: consola sin errores, pasarela cambia la expresión de Simi, orbes y columnas se ven, respaldo demo sin red, 1920×1080, 1366×768 y móvil.

## Siguientes pasos (no incluidos)

1. Clasificar los titulares con IA cuando exista `ANTHROPIC_API_KEY` (el léxico queda como respaldo).
2. Serie histórica propia (guardar la lectura diaria) para tendencias de meses.
3. Una fuente de redes sociales con API de pago o permiso explícito.
4. Voz: que Simi lea el titular en voz alta con `speechSynthesis` (hoy solo mueve la boca).

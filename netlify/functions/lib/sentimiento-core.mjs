// Núcleo de Sentiment: baja titulares de Google Noticias y las tendencias de México, los lee con un léxico en español
// (determinista, sin IA ni costo) y arma el JSON del contrato de docs/superpowers/specs/2026-10-26-sentiment-design.md.
// Además busca la imagen de cada nota (sección "imágenes": resuelve el enlace de Google, lee solo el <head> de la página del medio
// con un GET anti-SSRF y saca og:image / twitter:image / JSON-LD); nunca bloquea ni rompe la respuesta.
// Sin dependencias: solo fetch, Intl y los módulos nativos de Node (https, dns, zlib). Lo usan la función de Netlify y web/serve.js.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

export const EMOTIONS = ['alegria', 'confianza', 'sorpresa', 'tristeza', 'miedo', 'enojo', 'asco', 'neutral'];

const GEO = 'MX';
const TZ = 'America/Mexico_City';
const WINDOW_DAYS = 30;
const RECENT_DAYS = 7;
const SERIES_DAYS = 14;
const MAX_HEADLINES = 30;
const MAX_TRENDS = 10;
const MAX_TITLE = 500;                  // un titular más largo es basura: se recorta antes de analizarlo
const MAX_BODY = 3e6;                   // un RSS real pesa ~100 KB
const MAX_URL = 2000;                   // topes de lo que llega de fuera: nada del JSON de salida crece con una respuesta hostil
const MAX_SOURCE = 80;
const MAX_ITEMS = 300;                  // un RSS real trae ~100 titulares por consulta
const POS = 0.15;                       // un titular es positivo si polarity >= 0.15 y negativo si <= -0.15
const FETCH_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 15 * 60 * 1000;
const PARTIAL_TTL_MS = 2 * 60 * 1000;   // lo incompleto se reintenta pronto
const STALE_MAX_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 10;                   // consultas libres en caché (la principal no cuenta): no pueden inflar la memoria ni expulsar a 'main'
const QUERY_RATE_MAX = 5;               // consultas libres NUEVAS (que salen a Google) por ventana y por instancia
const QUERY_RATE_WINDOW_MS = 60 * 1000;
const UA = 'Mozilla/5.0 (compatible; SimiSentiment/1.0)';
// el host es fijo: la consulta del usuario solo viaja dentro de encodeURIComponent en el parámetro q
const NEWS_BASE = 'https://news.google.com/rss/search';
const TRENDS_URL = 'https://trends.google.com/trending/rss?geo=' + GEO;
const HOSTS = new Set(['news.google.com', 'trends.google.com']);

// imágenes (ver la sección "imágenes"): todos los topes de lo que se pide a terceros
const IMG_PER_TOPIC = 12;               // notas por tema a las que se les busca imagen
const IMG_WORKERS = 12;                 // trabajadores simultáneos (compartidos entre consultas)
const IMG_BUDGET_MS = 4500;             // plazo total del enriquecimiento: lo que no llegó se responde sin imagen
const IMG_REQUEST_MS = 9000;            // la función de Netlify corta a los ~10 s: RSS + imágenes no pasan de aquí
const IMG_MIN_BUDGET_MS = 600;          // con menos plazo que esto ni se intenta
const IMG_ARTICLE_MS = 2500;            // máximo por nota (resolver + página)
const IMG_STEP_MS = 2000;               // máximo por petición
const IMG_PAGE_BYTES = 300 * 1024;      // de la página del medio se lee hasta </head> o hasta aquí (p50 32 KB, p90 ~160 KB)
const IMG_GOOGLE_BYTES = 1.5e6;         // la página de Google pesa ~600 KB y la firma va al final
const IMG_REPEAT_MAX = 3;               // una misma imagen en 3 o más notas es la genérica del sitio
const IMG_TTL_OK = 24 * 3600e3;         // la foto de una nota no cambia
const IMG_TTL_NONE = 30 * 60e3;         // 403, tiempo agotado o sin metadatos: los WAF casi no cambian
const IMG_TTL_RESOLVE = 5 * 60e3;       // el paso de Google falló
const IMG_CACHE_MAX = 500;
const BREAKER_FAILS = 5;                // fallos seguidos del paso de Google que lo apagan...
const BREAKER_MS = 5 * 60e3;            // ...este tiempo
const MAX_REDIRECTS = 4;

const TOPICS = [
  { id: 'drsimi', label: 'Dr. Simi', query: '"Dr. Simi"' },
  { id: 'similares', label: 'Farmacias Similares', query: '"Farmacias Similares"' },
  { id: 'sector', label: 'Farmacias en México', query: 'farmacias México' },
];

// ───────────────────────────── texto ─────────────────────────────

/** minúsculas y sin acentos (la ñ queda como n): así el léxico y los titulares se comparan igual */
export const normalize = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// invisibles, controles (menos tab y saltos, que son espacio) y marcas bidi (U+202E invierte el texto que sigue): no sirven en un titular
const ZERO_WIDTH = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const round2 = (x) => { const r = Math.round(x * 100) / 100; return r === 0 ? 0 : r; };   // sin -0
const toMs = (now) => (now instanceof Date ? now.getTime() : Number.isFinite(now) ? now : Date.now());

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', copy: '©',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
};
// una sola pasada: "&amp;lt;" queda como "&lt;" y no como "<"
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) return String.fromCodePoint(cp);
      return '';
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}

/** contenido de una etiqueta XML a texto limpio: CDATA literal, entidades decodificadas, sin marcas HTML ni espacios raros */
function xmlText(raw) {
  if (raw == null) return '';
  let out = '', pos = 0;
  for (;;) {                                                       // con indexOf y no con regex: un CDATA sin cerrar no puede volverse cuadrático
    const i = raw.indexOf('<![CDATA[', pos);
    const j = i < 0 ? -1 : raw.indexOf(']]>', i + 9);
    if (j < 0) break;
    out += decodeEntities(raw.slice(pos, i)) + raw.slice(i + 9, j);   // el CDATA no se decodifica: es literal
    pos = j + 3;
  }
  out += decodeEntities(raw.slice(pos));
  // Primero los invisibles (si no, "<​img" se vuelve etiqueta al quitarlos), luego las etiquetas. Quitar una etiqueta anidada
  // ("<img<b> src=x onerror=1>") puede dejar otra viva, y una sin cerrar nunca se quita: todo "<" que pueda abrir una etiqueta
  // (seguido de letra, / ! ?) se vuelve espacio. Un "<3" o un "5 < 10" no abren nada y se quedan.
  return out.replace(ZERO_WIDTH, '').replace(/<\/?[a-z][^<>]*>/gi, ' ').replace(/<(?=[a-z/!?])/gi, ' ').replace(/\s+/g, ' ').trim();
}

// El XML se recorre con indexOf (lineal): lo que llega de fuera puede venir roto o gigante y no debe trabar el servidor.
const isTagEnd = (c) => c === '>' || c === ' ' || c === '\t' || c === '\n' || c === '\r';
function getTag(block, name) {
  const open = '<' + name;
  for (let from = 0; ;) {
    const i = block.indexOf(open, from);
    if (i < 0) return null;
    if (isTagEnd(block[i + open.length])) {                        // no confundir <title> con <titles> ni con <title/>
      const gt = block.indexOf('>', i + open.length);
      if (gt < 0) return null;
      const end = block.indexOf('</' + name + '>', gt + 1);
      return end < 0 ? null : block.slice(gt + 1, end);
    }
    from = i + open.length;
  }
}
function* tagBlocks(xml, name) {
  const open = '<' + name, close = '</' + name + '>';
  for (let pos = 0; ;) {
    const i = xml.indexOf(open, pos);
    if (i < 0) return;
    if (!isTagEnd(xml[i + open.length])) { pos = i + open.length; continue; }
    const gt = xml.indexOf('>', i + open.length);
    const end = gt < 0 ? -1 : xml.indexOf(close, gt + 1);
    if (end < 0) return;
    yield xml.slice(gt + 1, end);
    pos = end + close.length;
  }
}
const getText = (block, name, max) => { const t = xmlText(getTag(block, name)); return max ? t.slice(0, max) : t; };

// los enlaces vienen de fuera: solo http(s) y de tamaño razonable (un enlace real de Google Noticias mide ~800; más de MAX_URL es basura)
function safeHttp(u) {
  try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') && x.href.length <= MAX_URL ? x.href : ''; } catch (e) { return ''; }
}

/** https de una URL de fuera (relativa contra base): http se sube a https; otro esquema, credenciales o más de MAX_URL → '' */
export function safeHttps(u, base) {
  try {
    const x = new URL(String(u).trim(), base);
    if ((x.protocol !== 'https:' && x.protocol !== 'http:') || x.username || x.password) return '';
    x.protocol = 'https:';
    return x.href.length <= MAX_URL ? x.href : '';
  } catch (e) { return ''; }
}

/** dominio sin "www." de una URL, para armar el logo del medio en el cliente; null si no es un nombre de dominio */
export function hostOf(u) {
  try {
    const h = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
    return h.length <= 100 && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h) && !net.isIP(h) ? h : null;
  } catch (e) { return null; }
}

// valor de un atributo de la primera etiqueta <name ...> (solo se mira la etiqueta de apertura, acotada)
function tagAttr(block, name, attr) {
  const open = '<' + name;
  for (let from = 0; ;) {
    const i = block.indexOf(open, from);
    if (i < 0) return '';
    if (isTagEnd(block[i + open.length])) {
      const gt = block.indexOf('>', i + open.length);
      if (gt < 0 || gt - i > 2000) return '';
      const m = new RegExp('\\b' + attr + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(block.slice(i, gt));
      return m ? decodeEntities(m[1] != null ? m[1] : m[2]) : '';
    }
    from = i + open.length;
  }
}

// ───────────────────────────── léxico ─────────────────────────────
// Cada fila: [emoción, polaridad, peso, palabras]. Las que acaban en * son raíces (prefijo); las demás, palabra exacta; el _ une las
// palabras de una frase. Todo se escribe con acentos para leerlo bien y se normaliza al cargar. La polaridad es el signo (±1) o una
// fracción para la sorpresa, que a veces suma y a veces no. Peso 0 = "no puntúa" (marcas y falsos amigos): sirve de tope contra una
// raíz más corta. Se ajustó a mano con titulares reales de Google Noticias (salud, farmacias, negocios y consumo de México).
const LEX = [
  // ── alegría (positiva)
  ['alegria', 1, 0.85, 'alegr* feliz* felices felicid* felicit* celebr* festej* euforia* alborozo júbilo ovacion* maravill* encant* ternura sonri* sonreír risa risas hilarant* delicios* excelente* sensacional* estupend* inolvidable* adorable* adorables triunf* campeón* victori* éxito*'],
  ['alegria', 1, 0.7, 'fiesta* festiv* premia premian premio premios premiado premiada premiados premiadas premiar premiaron galardón* gratis gratuit* descuent* regal* divert* divierte divierten diversión disfrut* orgull* bonit* hermos* genial* fantástic* espectacul* mágic* amor amores amoroso amorosa cariñ* emocion* esperanza* optimis* entusias* aplaud* vitore* conquist* convivi* abraz* colecci* cumpleaños aniversari* bienvenid* ganador ganadora ganadores ganadoras ganga gangas sabros* perfect* bendici* gracias sin_costo sin_cargo dos_por_uno 2x1 3x2'],
  ['alegria', 1, 0.6, 'satisfech* satisfacci* rebaj* cupon* obsequi* ofertas peluche* simipeluche* simipop* ilusion* logr* lanz* estren* inaugur* festival* star_wars ganancia* supera superan superaron hace_historia content* gusta gustan gustaron gustó gustar'],
  ['alegria', 1, 0.5, 'récord regres* auge prospera* florec* despega* gana ganan ganar ganaron ganando gano postre* waffle* disfraz* concierto* baila* bailan perrit* gatit* cachorro* amistad amig* popular* populares popularidad compart* bono bonos sorteo* sortea* rifa destac* sobresal* buen_fin hot_sale black_friday día_de_muertos día_de_los_muertos navidad navideñ* posada* aguinaldo'],
  ['alegria', 1, 0.4, 'halloween botarga* llavero* calabaza* yoda chewbacca disney pan_de_muerto altar_de_muertos catrina* obtien* obtuv*'],
  ['alegria', 1, 0.3, 'oferta'],

  // ── confianza (positiva)
  ['confianza', 1, 0.75, 'líder* confia* confiab* certific* garant* ahorr* accesib* asequib* eficaz eficaces eficacia eficien* efectiva efectivas efectividad respald* prestigi*'],
  ['confianza', 1, 0.6, 'alianza* aliad* apoy* ayud* calidad proteg* protecc* segura seguras reconocimiento* reconoce_a reconocen_a reconocio_a reconocieron_a respet* admir* querid* favorit* preferid* fortalec* recomend* recomiend* benefici* solucion* resuel* cumplimiento comprometid* compromis* donativo* donacion* donaciones dona donara donaran donaria donan donó donaron donar donando donado donada donados rescat* higien* saludable* sanar curacion trayectoria experiencia'],
  ['confianza', 1, 0.5, 'mejor* impuls* recuper* rehabilit* renov* renuev* innov* moderniz* solid* estable estables estabilidad estabiliza estabilizar prefier* prefer* elige eligen eligio elegir elegido opta optan optar optaron rentabl* positiv* progres* avanz* avance avances alivi* tranquil* crecimiento crecimientos solidari* voluntari* agradec* amable* amables simpati* distingu* confort comod* cuida cuidan cuidar cuidamos valios* avala* avalan'],
  ['confianza', 1, 0.4, 'reconoc* brinda brindan brindo calma expan* invers* invert* inviert* rápid* ampli* barat* autentic* legit* integridad colabor* aprueb* aprob* autoriza* acuerdo* convenio* inclusi* sostenib* sustentab* bajo_costo bajos_precios precios_bajos precio_justo precio_accesible'],
  ['confianza', 1, 0.35, 'seguridad entrega entregan entrego'],
  ['confianza', 1, 0.3, 'seguro abre abren abrirá abrirán abrió abrieron abrir apertura aperturas abast*'],

  // ── sorpresa (a veces suma, a veces no: el segundo número es cuánto)
  ['sorpresa', 0.3, 0.7, 'sorpres* sorprend* increíble* asombr* impresion* milagr* sensación boquiabiert* estupefact* wow'],
  ['sorpresa', 0.2, 0.55, 'viral* viraliz* inédit* novedad* novedos* debut* debuta* primicia* descubr* revolucion* reinvent* locura millonari* fortuna* por_primera_vez primera_vez'],
  ['sorpresa', 0, 0.65, 'inesperad* insólit* repentin* súbit* imprevist* misteri* extrañ* curios* secreto* secretos impensable* inimaginable* inexplicable* peculiar* raro rara raros raras rareza revela revelan revelación revelo revelar giro captan captaron capto de_pronto nunca_antes sin_precedentes'],
  ['sorpresa', -0.2, 0.5, 'desconcert* confund*'],

  // ── tristeza (negativa)
  ['tristeza', -1, 0.9, 'muere mueren murió murieron morir muerte muertes muerto muertos muerta muertas fallec* luto deceso* defunc* quiebra* bancarrota tragedi* trist* desgraci* orfandad pierde_la_vida pierden_la_vida perdió_la_vida perdieron_la_vida sin_vida fatal* mortal* mortalidad'],
  ['tristeza', -1, 0.8, 'lament* llor* llanto* sufr* duelo crisis desplom* fracas* hambre* desemple* viud* soledad hundimiento'],
  ['tristeza', -1, 0.7, 'decepci* sin_medicamentos sin_medicinas sin_medicamento sin_insumos sin_abasto'],
  ['tristeza', -1, 0.65, 'pérdida* perdi* pierd* despid* recort* pobre* derrot* herid* damnificad* víctima* deterior* declive* empeor* peor* peores pésim* abandon* adiós'],
  ['tristeza', -1, 0.6, 'obsolet* lesion* en_coma sin_stock se_queda_sin se_quedan_sin queda_sin quedan_sin'],
  ['tristeza', -1, 0.55, 'problema* insuficien* deficit* deuda*'],
  ['tristeza', -1, 0.55, 'cierra cierran cierre cierres cerró cerraron cerrar cerrará cerrarán cerrado cerrada cerrados cerradas caída caidas carencia* accident* mala malo malas malos retras* queda_fuera quedan_fuera suspend* suspensi* cancel*'],
  ['tristeza', -1, 0.5, 'dificultad* decae decaen'],
  ['tristeza', -1, 0.45, 'cae caen cayó caerá mal fall* enferm* disminu* descenso malest*'],
  ['tristeza', -1, 0.35, 'enfermedad* dolor dolores doloroso dolorosa olvido'],

  // ── miedo (negativa)
  ['miedo', -1, 0.9, 'desabast* dengue pánic* miedo* terror* pavor* espant* horror* chikungunya'],
  ['miedo', -1, 0.8, 'alerta* alarm* brote* contagi* peligr* amenaz* emergenci* temor* colapso* colapsa* epidemi* escas* secuestr* violenc* violent* balacera* tiroteo* extors* asalt* explosi* incendi* terremoto* guerra* crimen* criminal* delincuen* homicid* asesin* masacre* narco* cartel_de_sinaloa cartel_de_jalisco cartel_jalisco cartel_del_golfo cartel_del_noreste cartel_de_tijuana cartel_de_juarez cartel_del_pacifico cartel_de_los_beltran sobredosis envenen* apocalip* letal*'],
  ['miedo', -1, 0.8, 'ataque ataques desastre* catastrofe*'],
  ['miedo', -1, 0.7, 'caos hospitaliz* internad* infarto* temblor temblores'],
  ['miedo', -1, 0.7, 'riesg* arriesg* advier* advert* advirt* preocup* inquiet* angusti* ansied* inseguridad insegur* incertidumbre vulnerab* grave* infecc* pandemi* virus intoxic* adicci* sismo* huracán* inundaci* tormenta* sequía volcan* supervolcan* magma erupci* sarampión viruela zika malaria paludismo horribl* terribl*'],
  ['miedo', -1, 0.6, 'teme temen temer'],
  ['miedo', -1, 0.5, 'sobrecarg*'],
  ['miedo', -1, 0.55, 'desconfi* sospech* cáncer* covid* coronavirus tuberculosis adversa adversas adverso adversos peligrosa peligrosas detien* detenid* detencion* arrest* prisión carcel* sentenc* tensión estres* estrés nervios* retiran retiraron nociv*'],
  ['miedo', -1, 0.45, 'falta faltan faltante* influenza obesidad inestab* volatil* precari* saturad* saturación inflaci* secundario secundarios duda dudas dudoso dudosa vacío vacios vacias vacia'],

  // ── enojo (negativa)
  ['enojo', -1, 0.9, 'escándalo* fraud* estaf* corrup* indign* furi* enoj* maltrat* soborn* desfalco* traicion* traidor*'],
  ['enojo', -1, 0.8, 'sabotaj* denunc* clausur* acusa* acusan acusaci* acusad* abus* rabia* enfad* insult* discrimin* acoso acosan acosar acosado acosada negligen* ilegal* ilícit* ira iracund* engañ* mentira* miente mienten mentiroso ofens* agravi* vergonzos* infame cínic*'],
  ['enojo', -1, 0.7, 'conflict* inconform* descontento* hurto* quej* multa* sanción* protest* polémic* atac* agresi* robo robos roban robaron robar roba ladron* demanda_contra demanda_colectiva demanda_penal demanda_millonaria presenta_demanda presentan_demanda interpone_demanda interponen_demanda delito* coraje molest* demandar* demandado demandada demandan hart* grosero* groseria* mercado_negro saque* destroz* vandal* irregular* infracci*'],
  ['enojo', -1, 0.6, 'crític* reclam* exig* confront* disput* pleito* litig* boicot* huelga* bloqueo* bloquea* manifestaci* manifestant* culpa* cuestiona cuestionan cuestionaron cuestionar cuestionado cuestionada cuestionamiento cuestionamientos tergivers* sobrecost* inflad* desvi* ineficien* incompeten* deficien* falso falsa falsos falsas pelea* pelean peleas golpe* golpiza* riña bronca* burla* carestía encarec* polariz* discord* ridícul* vergüenza rechaz* enfrentamiento* prohib* inhabilit* revoc*'],
  ['enojo', -1, 0.45, 'exhib* demandas caro caros investigan investigado investigada indagan indagatoria enfrenta enfrentan decomis*'],

  // ── asco (negativa)
  ['asco', -1, 0.9, 'asco* asquer* repugn* puaj náusea* vómit* podrid* insalubr* antihigien* hediond* fétid* apesta* cucarach* gusano* mugre* inmund* cochin*'],
  ['asco', -1, 0.8, 'contamin* tóxic* caduc* adulter* falsific* apócrif* plaga* sucio sucia sucios sucias suciedad rata ratas rancio rancia descompuest*'],
  ['asco', -1, 0.65, 'vencid* expirad* remarcad* remarcaban remarcan remarcar piojo* pulga* chinche* basura* hongo* moho heces diarrea* infecto* pirata* piratería'],

  // ── inglés mínimo: las tendencias a veces traen notas en inglés
  ['tristeza', -1, 0.9, 'dies dead death killed'],
  ['alegria', 1, 0.7, 'wins win happy celebrates best love launch'],
  ['miedo', -1, 0.75, 'outbreak warning danger war'],
  ['miedo', -1, 0.8, 'kills crash earthquake hurricane shooting explosion injured'],     // "killed" ya puntúa en la fila de tristeza
  ['enojo', -1, 0.8, 'scandal fraud attack'],
  ['sorpresa', 0, 0.6, 'surprise unexpected shock'],

  // ── neutras: marcas, nombres propios y frases que NO son sentimiento (peso 0; cortan una raíz más corta)
  ['neutral', 0, 0, 'dr_simi doctor_simi doctora_simi dra_simi farmacias_similares farmacia_similares farmacia_similar similares simi farmacia* del_ahorro farmacias_del_ahorro farmacia_del_ahorro'],
  // nombres propios y palabras que una raíz atrapa por error (Mejoral por "mejor*", Hermosillo por "hermos*", Kevin Hart por "hart*"...); las exactas ganan a la raíz
  ['neutral', 0, 0, 'fundacion* hermosillo ciudad_victoria cerveza_victoria santa_victoria vista_alegre mejoral mejoralito hart fallon atacama lanzarote exhibicion exhibiciones saque enganche amigdalitis amigdalas'],
  ['neutral', 0, 0, 'quién_gana_más gana_más ganan_más gana_menos ganan_menos cuánto_gana cuánto_ganan quién_gana se_gana gana_dinero ganar_dinero ganar_más'],
  ['neutral', 0, 0, 'cierra_el_año cierran_el_año cierre_del_año cierre_de_año cierra_el_mes cierre_del_mes cierre_de_mes cierra_el_trimestre cierre_del_trimestre cierre_del_ejercicio cierre_de_ejercicio cierre_de_campaña cierre_de_ventas '
    + 'cierra_con cierran_con cierra_2025 cierra_2026 cierra_2027 cierra_enero cierra_febrero cierra_marzo cierra_abril cierra_mayo cierra_junio cierra_julio cierra_agosto '
    + 'cierra_septiembre cierra_octubre cierra_noviembre cierra_diciembre cierra_semestre cierra_primer cierra_segundo cierra_tercer cierra_cuarto cierra_gira cierra_su_gira '
    + 'cierra_calles cierran_calles'],
  ['neutral', 0, 0, 'sin_embargo nuevo_león sin_duda seguro_social seguro_popular seguro_médico seguros_médicos seguro_de_gastos_médicos seguridad_social seguridad_pública secretaría_de_seguridad no_solo campeonato campeonatos enfermer*'],
];

const EXACT = new Map();
const PREFIX = new Map();
const PHRASES = [];
const LEX_DUPS = [];
let MAX_PREFIX = 0;
for (const [e, p, w, words] of LEX) {
  for (const raw of words.trim().split(/\s+/)) {
    const star = raw.endsWith('*');
    const key = normalize(raw.replace(/\*$/, ''));
    const entry = { e, p, w };
    if (star) {
      if (key.length < 3) throw new Error('raíz demasiado corta en el léxico: ' + raw);
      if (PREFIX.has(key)) LEX_DUPS.push(raw);
      PREFIX.set(key, entry);
      MAX_PREFIX = Math.max(MAX_PREFIX, key.length);
    } else {
      if (EXACT.has(key)) LEX_DUPS.push(raw);
      EXACT.set(key, entry);
      if (key.includes('_')) PHRASES.push(key.replace(/_/g, ' '));
    }
  }
}
// las frases (varias palabras) se pegan con _ antes de partir en palabras; la más larga gana
PHRASES.sort((a, b) => b.length - a.length);
const PHRASE_RE = PHRASES.length
  ? new RegExp('(?<![a-z0-9_])(?:' + PHRASES.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![a-z0-9_])', 'g')
  : null;

export function lexiconStats() {
  return { exact: EXACT.size, prefixes: PREFIX.size, phrases: PHRASES.length, total: EXACT.size + PREFIX.size, duplicates: LEX_DUPS.slice() };
}

// "no/sin/nunca/ni/tampoco" (y verbos de frenar algo malo) dentro de las 2 palabras previas invierten el sentido y lo bajan a la mitad;
// los negadores fuertes (STRONG) llegan a 3 palabras: "sin casos de dengue", "no se registran contagios"
const NEGATORS = new Set(('no sin nunca ni tampoco jamas cero nadie ningun ninguna ninguno ningunos ningunas '
  + 'frustra frustran frustro frustrado frustrada '
  + 'evita evitan evitar evito evitara evitaran evitando descarta descartan descartar descarto desmiente desmienten '
  + 'combate combaten combatir combatiendo combatio frena frenan frenar previene previenen prevenir prevencion '
  + 'contra libre libres elimina eliminan eliminar').split(' '));
const STRONG = new Set(['no', 'sin', 'cero', 'libre']);
const INTENSIFIERS = new Set(('muy gran grande grandes masivo masiva masivos masivas enorme enormes brutal brutales historico historica historicos '
  + 'historicas severo severa severos severas extremo extrema extremos extremas tremendo tremenda record millones miles cientos mega super '
  + 'sumamente altamente increiblemente').split(' '));
// estos también intensifican si van justo después: "descuentos masivos", "contagios récord"
const POST_INTENSIFIERS = new Set(('masivo masiva masivos masivas enorme enormes brutal brutales historico historica historicos historicas severo severa '
  + 'severos severas extremo extrema extremos extremas tremendo tremenda record').split(' '));
const LINKS = new Set(['de', 'del', 'por', 'en']);
const ARTICLES = new Set(['el', 'la', 'los', 'las', 'un', 'una']);
// lo contrario de cada emoción cuando algo se niega: "sin desabasto" deja de ser miedo y pasa a tranquilidad
const FLIP = { alegria: 'tristeza', confianza: 'miedo', tristeza: 'confianza', miedo: 'confianza', enojo: 'confianza', asco: 'confianza', sorpresa: 'sorpresa' };
// siglas en mayúsculas que no son "gritos"
const ACRONYMS = new Set(['IMSS', 'ISSSTE', 'INAPAM', 'CDMX', 'EDOMEX', 'COFEPRIS', 'PEMEX', 'UNAM', 'SSA', 'FGR', 'VIDEO', 'SHEINBAUM', 'INFOBAE']);

function tokenize(text) {
  let s = normalize(text).replace(ZERO_WIDTH, '');
  s = s.replace(/\b(dr|dra|sr|sra|lic|ing|prof)\./g, '$1');       // "Dr. Simi" no es un fin de frase
  s = s.replace(/(\d)[.,](?=\d)/g, '$1');                         // 27.2 y 1,000 son un solo número
  // los signos cortan la frase: la negación no cruza una coma ni un dos puntos
  s = s.replace(/[,;:!?¡¿|()[\]{}"“”«»‘’'`´…\u2013\u2014]|\.(?=\s|$)|\s[-/]+\s/g, ' | ');
  s = s.replace(/[^a-z0-9|]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (PHRASE_RE) s = s.replace(PHRASE_RE, (m) => m.replace(/ /g, '_'));
  return s ? s.split(' ') : [];
}

function lookup(tok) {
  const hit = EXACT.get(tok);
  if (hit) return hit;
  for (let k = Math.min(tok.length, MAX_PREFIX); k >= 3; k--) {
    const e = PREFIX.get(tok.slice(0, k));
    if (e) return e;
  }
  return null;
}

// "¡!" y MAYÚSCULAS sueltas dan un poco más de intensidad (un titular entero en mayúsculas no cuenta)
function shout(text) {
  let b = Math.min(0.16, 0.08 * (text.match(/!/g) || []).length);
  const words = text.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}/g) || [];
  const caps = words.filter((w) => w.length >= 5 && w === w.toUpperCase() && w !== w.toLowerCase() && !ACRONYMS.has(w));
  if (caps.length && caps.length / words.length < 0.6) b += 0.06;
  return b;
}

/** lectura cruda de un texto: suma de polaridad, fuerza por emoción y fuerza total (antes de redondear) */
function scan(text) {
  const raw = { pol: 0, S: 0, shout: 0, emo: Object.fromEntries(EMOTIONS.map((k) => [k, 0])) };
  if (typeof text !== 'string' || !text.trim()) return raw;
  const toks = tokenize(text);
  let carry = -1;
  for (let i = 0; i < toks.length; i++) {
    const e = lookup(toks[i]);
    if (!e || !e.w) continue;
    let { p, w } = e, emo = e.e, neg = i === carry, boost = false;
    for (let j = i - 1; j >= 0 && j >= i - 3; j--) {
      const u = toks[j];
      if (u === '|') break;
      if (NEGATORS.has(u) && (j >= i - 2 || STRONG.has(u))) neg = true;
      if (j >= i - 2 && INTENSIFIERS.has(u)) boost = true;
    }
    if (POST_INTENSIFIERS.has(toks[i + 1])) boost = true;
    if (boost) w = Math.min(1, w * 1.35);
    if (neg) {
      w *= 0.5; p = -p; emo = FLIP[emo] || emo;
      // "no hay riesgo DE contagio POR EL virus": la negación sigue a lo que cuelga con de/del/por/en; salta el artículo salvo tras "en"
      // ("nadie murió en el accidente": el accidente es el lugar, no lo negado)
      if (LINKS.has(toks[i + 1])) carry = i + 2 + (toks[i + 1] !== 'en' && ARTICLES.has(toks[i + 2]) ? 1 : 0);
    }
    raw.pol += p * w;
    raw.emo[emo] += w;
    raw.S += w;
  }
  if (raw.S > 0) raw.shout = shout(text);
  return raw;
}

function finish(raw) {
  if (!(raw.S > 0)) return { polarity: 0, emotion: 'neutral', intensity: 0 };
  const polarity = round2(Math.tanh(raw.pol));
  // la emoción debe ir en el sentido de la polaridad; sorpresa cabe en cualquiera
  const cand = polarity >= POS ? ['alegria', 'confianza', 'sorpresa']
    : polarity <= -POS ? ['tristeza', 'miedo', 'enojo', 'asco', 'sorpresa']
      : EMOTIONS.filter((k) => k !== 'neutral');
  // con polaridad clara siempre hay emoción; con polaridad pareja, solo si alguna pesa lo suficiente
  let emotion = 'neutral', best = polarity >= POS || polarity <= -POS ? 0 : 0.2;
  for (const k of cand) if (raw.emo[k] > best) { best = raw.emo[k]; emotion = k; }
  const intensity = round2(Math.min(1, 0.92 * (1 - Math.exp(-0.85 * raw.S)) + raw.shout));
  return { polarity, emotion, intensity };
}

/** @returns {{ polarity: number, emotion: string, intensity: number }} polaridad -1..1, una de las 8 emociones, intensidad 0..1 */
export function analyzeText(text) { return finish(scan(text)); }

// varias frases de una misma cosa (el término de una tendencia y los títulos de sus notas): se promedian sus lecturas
function analyzeMany(texts) {
  const parts = texts.map(scan);
  const n = Math.max(1, parts.length);
  const raw = { pol: 0, S: 0, shout: 0, emo: Object.fromEntries(EMOTIONS.map((k) => [k, 0])) };
  for (const r of parts) {
    raw.pol += r.pol / n; raw.S += r.S / n; raw.shout += r.shout / n;
    for (const k of EMOTIONS) raw.emo[k] += r.emo[k] / n;
  }
  return finish(raw);
}

// ───────────────────────────── fechas (día en zona México) ─────────────────────────────

let dayFmt;
try { dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch (e) { dayFmt = null; }
/** número de día (días desde 1970) del instante en America/Mexico_City */
function dayNum(ms) {
  if (dayFmt) {
    const o = {};
    for (const p of dayFmt.formatToParts(ms)) o[p.type] = p.value;
    return Math.floor(Date.UTC(+o.year, +o.month - 1, +o.day) / 864e5);
  }
  return Math.floor((ms - 6 * 3600e3) / 864e5);                    // sin ICU: México no tiene horario de verano desde 2022 (UTC-6)
}
const dayStr = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

// ───────────────────────────── titulares ─────────────────────────────

/** título sin acentos, sin signos y sin el sufijo " - Medio" para detectar duplicados */
export function normalizeTitle(title, source) {
  return normalize(stripSource(title, source)).replace(/[^a-z0-9]+/g, ' ').trim();
}

function stripSource(title, source) {
  const t = String(title || '').trim();
  if (!source) return t;
  const suf = ' - ' + source;
  if (t.length > suf.length && normalize(t.slice(-suf.length)) === normalize(suf)) return t.slice(0, -suf.length).trim();
  return t;
}

// Google pone "Titular - Medio": el medio sale de <source>; si falta, del último " - "
function splitTitle(raw, src) {
  const t = raw.trim();
  if (src) return { title: stripSource(t, src), source: src };
  const i = t.lastIndexOf(' - ');
  if (i > 0 && t.length - i - 3 >= 2 && t.length - i - 3 <= 60) return { title: t.slice(0, i).trim(), source: t.slice(i + 3).trim() };
  return { title: t, source: 'Google Noticias' };
}

/** @returns {{ title: string, source: string, url: string, ts: string, host: string|null }[]} items de un RSS de Google Noticias, en el orden del feed */
export function parseNewsRss(xml) {
  const out = [];
  let scanned = 0;
  for (const b of tagBlocks(String(xml || ''), 'item')) {
    if (out.length >= MAX_ITEMS || ++scanned > MAX_ITEMS * 4) break;          // los items sin título o sin fecha tampoco pueden alargar el trabajo sin fin
    const rawTitle = getText(b, 'title', MAX_TITLE);
    const ts = Date.parse(getText(b, 'pubDate', 100));
    if (!rawTitle || !Number.isFinite(ts)) continue;
    const { title, source } = splitTitle(rawTitle, getText(b, 'source', MAX_SOURCE));
    if (!title) continue;
    // <source url="https://medio.com"> es la portada del medio: sirve para el logo aunque la nota no traiga imagen
    out.push({ title, source, url: safeHttp(getText(b, 'link')), ts: new Date(ts).toISOString(), host: hostOf(tagAttr(b, 'source', 'url')) });
  }
  return out;
}

const hash36 = (s) => {                                            // FNV-1a de 32 bits: id corto y estable de un titular
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36).padStart(7, '0');
};

/** sentimiento neto -100..100 sobre todos los titulares (los neutros cuentan en la base); null si no hay */
export function netScore(rows) {
  const n = rows.length;
  if (!n) return null;
  let pos = 0, neg = 0;
  for (const r of rows) { if (r.polarity >= POS) pos++; else if (r.polarity <= -POS) neg++; }
  const s = Math.round(100 * (pos - neg) / n);
  return s === 0 ? 0 : s;
}

/** score >= 40 muy_positivo · >= 15 positivo · > -15 mixto · > -40 negativo · si no muy_negativo. Sin dato (null) queda 'mixto' */
export function moodOf(score) {
  if (score == null) return 'mixto';
  if (score >= 40) return 'muy_positivo';
  if (score >= 15) return 'positivo';
  if (score > -15) return 'mixto';
  if (score > -40) return 'negativo';
  return 'muy_negativo';
}

/**
 * Arma un tema del contrato a partir de los items de parseNewsRss: ventana de 30 días, sin duplicados, con la lectura de cada
 * titular, las cifras netas (todo, últimos 7 días, días 8 a 30), los conteos por emoción y la serie de 14 días.
 */
export function buildTopic({ id, label, query, items = [], now = new Date() }) {
  const nowMs = toMs(now);
  const today = dayNum(nowMs);
  const seen = new Map();
  for (const it of items) {
    if (!it || !it.title) continue;
    const tsMs = Date.parse(it.ts);
    if (!Number.isFinite(tsMs)) continue;
    let age = today - dayNum(tsMs);
    if (age < 0) { if (tsMs - nowMs > 864e5) continue; age = 0; }  // una fecha un poco en el futuro es de hoy; muy futura, error del feed
    if (age >= WINDOW_DAYS) continue;
    const key = normalizeTitle(it.title, it.source);
    if (!key) continue;
    const prev = seen.get(key);
    if (!prev || tsMs > prev.tsMs) seen.set(key, { it, key, tsMs, age });
  }
  const used = new Set();
  const rows = [];
  for (const { it, key, tsMs, age } of seen.values()) {
    const title = stripSource(it.title, it.source);
    const a = analyzeText(title);
    let hid = hash36(key);
    while (used.has(hid)) hid += 'x';
    used.add(hid);
    rows.push({ id: hid, title, source: it.source || 'Google Noticias', url: safeHttp(it.url), ts: new Date(tsMs).toISOString(), age, ...a, tsMs, host: typeof it.host === 'string' && it.host ? it.host : null });
  }
  const emotions = Object.fromEntries(EMOTIONS.map((k) => [k, 0]));
  const weight = Object.fromEntries(EMOTIONS.map((k) => [k, 0]));
  for (const r of rows) { emotions[r.emotion]++; weight[r.emotion] += r.intensity; }
  let dominant = 'neutral', top = 0;
  for (const k of EMOTIONS) {
    if (k === 'neutral' || !emotions[k]) continue;
    if (emotions[k] > top || (emotions[k] === top && weight[k] > weight[dominant])) { top = emotions[k]; dominant = k; }
  }
  const part = (list) => ({ n: list.length, score: netScore(list) });
  const recent = part(rows.filter((r) => r.age < RECENT_DAYS));
  const prev = part(rows.filter((r) => r.age >= RECENT_DAYS));
  const score = netScore(rows);
  const series = [];
  for (let k = SERIES_DAYS - 1; k >= 0; k--) series.push({ d: dayStr(today - k), ...part(rows.filter((r) => r.age === k)) });
  rows.sort((a, b) => b.tsMs - a.tsMs || (a.id < b.id ? -1 : 1));
  return {
    id, label, query, windowDays: WINDOW_DAYS,
    n: rows.length, score, mood: moodOf(score),
    recent, prev,
    delta: recent.score != null && prev.score != null && recent.n >= 3 && prev.n >= 3 ? recent.score - prev.score : null,
    dominant, emotions, series,
    // image y canonical nacen en null: los llena el enriquecimiento (enrichImages) si alcanza; host viene del feed
    headlines: rows.slice(0, MAX_HEADLINES).map(({ id: hid, title, source, url, ts, polarity, emotion, intensity, host }) => (
      { id: hid, title, source, url, ts, polarity, emotion, intensity, image: null, host, canonical: null })),
  };
}

// ───────────────────────────── tendencias ─────────────────────────────

/** "100+" → 100, "2000+" → 2000, "20K+" → 20000, "1M+" → 1000000; null si no se entiende */
export function parseTraffic(s) {
  const t = String(s == null ? '' : s).trim();
  if (t.length > 20) return null;                                  // un tráfico real mide 2 a 8 caracteres; acota también el trabajo de la expresión
  const m = /^(\d[\d.,]*)\s*([kKmM])?\+?$/.exec(t);
  if (!m) return null;
  const v = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(v)) return null;
  const mult = m[2] ? (m[2].toLowerCase() === 'k' ? 1e3 : 1e6) : 1;
  return Math.round(v * mult);
}

/** 100 → '100+', 2000 → '2 mil+', 20000 → '20 mil+', 1000000 → '1 M+'; sin dato '—' */
export function trafficLabel(n) {
  if (!Number.isFinite(n) || n <= 0) return '—';
  const f = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  if (n >= 1e6 || Math.round(n / 100) >= 1e4) return f(n / 1e6) + ' M+';     // 999 999 se dice "1 M", no "1000 mil"
  if (n >= 1e3) return f(n / 1e3) + ' mil+';
  return Math.round(n) + '+';
}

// ¿se relaciona con salud, farmacias o las marcas? Sobre texto ya normalizado y con borde de palabra al inicio: "simi" no es "asimilar" ni
// "simio", "salud" no es "saludó", "hospital" no es "hospitalidad" y una receta de cocina no es una receta médica ("simi" atrapa Simipops y Simipeluches)
const RELATED_RE = /(?<![a-z])(?:farmaci|medic(?:o|a|i|ament)|salud(?![a-z])|simi(?:(?:pop|peluch|pet|casa|fest)[a-z]*)?(?![a-z])|doctor(?:a)?[ _]simi|vacun|dengue|hospital(?!idad)|imss|issste|cofepris|receta[ _]medica|enfermedad|clinica|desabasto)/;

/**
 * @param {string} xml RSS de tendencias diarias
 * @param {Date|number} [now] solo para la fecha de un item sin pubDate
 * @returns {object[]} hasta 10 Trend del contrato
 */
export function parseTrendsRss(xml, now = new Date()) {
  const out = [];
  for (const b of tagBlocks(String(xml || ''), 'item')) {
    if (out.length >= MAX_TRENDS) break;
    const term = getText(b, 'title').slice(0, MAX_TITLE);
    if (!term) continue;
    const news = [];
    for (const nb of tagBlocks(b, 'ht:news_item')) {
      if (news.length >= 3) break;
      const title = getText(nb, 'ht:news_item_title').slice(0, MAX_TITLE);
      if (!title) continue;
      const nurl = safeHttp(getText(nb, 'ht:news_item_url'));
      news.push({
        title, source: getText(nb, 'ht:news_item_source', MAX_SOURCE), url: nurl,
        image: safeHttps(getText(nb, 'ht:news_item_picture')) || null,      // miniatura de Google (~275x183): no escalar a pantalla completa
        host: nurl ? hostOf(nurl) : null,
      });
    }
    const traffic = parseTraffic(getText(b, 'ht:approx_traffic'));
    const ts = Date.parse(getText(b, 'pubDate'));
    const a = analyzeMany([term, ...news.map((x) => x.title)]);
    out.push({
      rank: out.length + 1,
      term,
      traffic,
      trafficLabel: trafficLabel(traffic),
      ts: new Date(Number.isFinite(ts) ? ts : toMs(now)).toISOString(),
      picture: safeHttp(getText(b, 'ht:picture')) || null,
      pictureSource: getText(b, 'ht:picture_source', MAX_SOURCE) || null,
      ...a,
      related: RELATED_RE.test(normalize([term, ...news.map((x) => x.title)].join(' '))),
      news,
    });
  }
  return out;
}

// ───────────────────────────── consulta del usuario ─────────────────────────────

/**
 * Consulta libre (?q=): 2 a 60 caracteres, solo letras (con acentos y ñ), números, espacios y . , - & ' ; null si no vale.
 * Nada de control, comillas, dos puntos ni barras: no hay forma de colar operadores de Google ni una URL.
 */
export function sanitizeQuery(q) {
  if (typeof q !== 'string') return null;
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(q)) return null;   // saltos de línea y tabuladores incluidos
  const s = q.normalize('NFC').trim().replace(/ {2,}/g, ' ');
  if (s.length < 2 || s.length > 60) return null;
  if (!/^[A-Za-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F .,&'-]+$/.test(s)) return null;
  if (!/[A-Za-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u017F]/.test(s)) return null;   // solo signos no es una consulta
  if (/(^|\s)-/.test(s)) return null;                                      // "-palabra" es el operador de exclusión de Google
  return s;
}

// ───────────────────────────── red y caché ─────────────────────────────

// Forma de URL de las fuentes comprobadas ("+" por espacio y "when:" sin codificar). Ojo: Google devuelve entre ~35 y ~65 titulares por
// consulta y la cifra cambia con la forma exacta de la URL y con el rato; n es lo que llegó, no un conteo total.
export const newsUrl = (query) => NEWS_BASE + '?q=' + encodeURIComponent(query).replace(/%20/g, '+') + '+when:' + WINDOW_DAYS + 'd&hl=es-419&gl=MX&ceid=MX:es-419';

// suelta la conexión de una respuesta que no se va a leer
const drop = (res) => { try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(() => {}); } catch (e) { /* ya estaba cerrada */ } };

// El tope de MAX_BODY se aplica MIENTRAS llega el cuerpo (y con content-length, antes de leerlo): se corta el stream al pasarlo en vez de
// guardar la respuesta entera en memoria y medirla después. El timeout de fetch también cubre esta lectura.
async function readBody(res) {
  const len = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : 0);
  if (len > MAX_BODY) { drop(res); throw new Error('respuesta demasiado grande'); }
  if (!res.body || typeof res.body.getReader !== 'function') {       // una respuesta sin stream (un fetch simulado): no hay nada que cortar
    const text = await res.text();
    if (text.length > MAX_BODY) throw new Error('respuesta demasiado grande');
    return text;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let bytes = 0, out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MAX_BODY) { await reader.cancel().catch(() => {}); throw new Error('respuesta demasiado grande'); }
    out += dec.decode(value, { stream: true });
  }
  return out + dec.decode();
}

async function fetchText(url, fetchImpl) {
  if (!HOSTS.has(new URL(url).host)) throw new Error('host no permitido');
  const res = await fetchImpl(url, {
    headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: 'manual',                                              // HOSTS solo vale para la URL inicial: un 3xx hacia otro host es un fallo, no un salto
  });
  if (!res.ok) { drop(res); throw new Error('HTTP ' + res.status); }
  const text = await readBody(res);
  if (!/<rss[\s>]|<feed[\s>]/i.test(text.slice(0, 3000))) throw new Error('la respuesta no es un RSS');
  return text;
}

const cache = new Map();      // clave → { at: cuándo se guardó, born: cuándo se bajó de Google, data, partial }
const inflight = new Map();   // clave → promesa: una ráfaga de visitas pide a Google una sola vez
let queryStarts = [];         // instantes en que se pidió a Google una consulta libre nueva (para el límite por minuto)
export function clearCache() { cache.clear(); inflight.clear(); queryStarts = []; clearImageCache(); }

function remember(key, entry) {
  cache.delete(key);
  cache.set(key, entry);
  // 'main' no cuenta ni se expulsa: 40 consultas libres no pueden borrar la copia que sirve de respaldo cuando Google falla
  const free = [...cache.keys()].filter((k) => k !== 'main');
  for (let i = 0; i < free.length - CACHE_MAX; i++) cache.delete(free[i]);
}

// Cada consulta libre nueva cuesta una petición a Google: se limita por instancia para no quemar la cuota ni el bloqueo de la IP.
// Lo que sale de caché o se comparte con una petición en curso no gasta turno.
function takeQueryTurn(nowMs) {
  queryStarts = queryStarts.filter((t) => nowMs - t < QUERY_RATE_WINDOW_MS);
  if (queryStarts.length >= QUERY_RATE_MAX) {
    const wait = Math.max(1, Math.ceil((queryStarts[0] + QUERY_RATE_WINDOW_MS - nowMs) / 1000));
    throw Object.assign(new Error('demasiadas consultas nuevas'), { code: 'RATE_LIMIT', retryAfter: wait });
  }
  queryStarts.push(nowMs);
}

// ───────────────────────────── imágenes ─────────────────────────────
// Google Noticias no trae imágenes y su enlace no se decodifica a mano. Por cada nota: (1) la llamada interna batchexecute de Google
// devuelve la URL real del medio; (2) se lee solo el <head> de esa página con safeGet (anti-SSRF); (3) se elige og:image / twitter:image /
// JSON-LD. El servidor solo copia la URL de la imagen: no la baja ni la re-aloja (el navegador la carga con referrerpolicy="no-referrer").
// Todo va en try/catch y con plazo: cada titular nace con image:null y la respuesta nunca espera más de IMG_BUDGET_MS por esto.

// ── anti-SSRF: las URLs de las notas vienen de un tercero, así que antes de conectar se valida la URL y, ya en el socket, TODAS las
// direcciones a las que resuelve el nombre; la conexión usa esas mismas direcciones (sin una segunda resolución que un atacante cambie).

function ipv4ToInt(s) {
  const p = s.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) { if (!/^\d{1,3}$/.test(x) || +x > 255) return null; n = n * 256 + +x; }
  return n;
}
// rangos de IPv4 que no son internet pública: [inicio, tamaño]. Se revisan a mano y NO con net.BlockList: BlockList trata toda IPv4 como
// ::ffff:a.b.c.d, así que una regla ::ffff:0:0/96 marca internet entero como privado (y sin ella se cuelan las IPv4-mapeadas).
const V4_BLOCKED = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), 2 ** (32 - bits)]);

function parseIPv6(str) {
  let s = str;
  if (s.includes('%')) return null;                                 // zona (fe80::1%eth0): nunca es una dirección pública
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);                  // cola IPv4 (::ffff:1.2.3.4)
  if (m) {
    const n = ipv4ToInt(m[2]);
    if (n == null) return null;
    s = m[1] + (n >>> 16).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  if (parts.length === 1 ? head.length !== 8 : head.length + tail.length > 7) return null;
  const fill = parts.length === 2 ? Array(8 - head.length - tail.length).fill('0') : [];
  const g = [...head, ...fill, ...tail].map((h) => (/^[0-9a-f]{1,4}$/i.test(h) ? parseInt(h, 16) : NaN));
  return g.length === 8 && g.every(Number.isFinite) ? g : null;
}

/** ¿es una dirección de internet pública (la única a la que se conecta el servidor)? Cualquier cosa rara → false */
export function isPublicIp(ip) {
  const s = String(ip == null ? '' : ip).trim();
  const fam = net.isIP(s);
  if (fam === 4) {
    const n = ipv4ToInt(s);
    return n != null && !V4_BLOCKED.some(([base, size]) => n >= base && n < base + size);
  }
  if (fam === 6) {
    const g = parseIPv6(s);
    if (!g) return false;
    // IPv4 mapeada (::ffff:a.b.c.d): vale lo que valga esa IPv4
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPublicIp((g[6] >> 8) + '.' + (g[6] & 255) + '.' + (g[7] >> 8) + '.' + (g[7] & 255));
    if ((g[0] & 0xe000) !== 0x2000) return false;                   // solo 2000::/3: fuera ::, ::1, fc00::/7, fe80::/10, ff00::/8, 64:ff9b::/96...
    if (g[0] === 0x2001 && (g[1] < 0x200 || g[1] === 0x0db8)) return false;   // 2001::/23 (Teredo, protocolos) y documentación
    if (g[0] === 0x2002) return false;                              // 6to4: lleva una IPv4 adentro
    if (g[0] === 0x3fff && g[1] < 0x1000) return false;            // 3fff::/20, documentación
    return true;
  }
  return false;
}

const INTERNAL_HOST = /\.(?:local|localhost|internal|lan|localdomain|home|corp|intranet|invalid|onion|arpa)$/;

/** ¿por qué NO se puede pedir esta URL? null si se puede. Solo mira la URL (el DNS se valida al conectar): sync y sin red */
export function urlProblem(input) {
  if (typeof input !== 'string' || input.length > MAX_URL) return 'no es texto o es demasiado larga';
  let u;
  try { u = new URL(input); } catch (e) { return 'URL inválida'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'esquema no permitido';
  if (u.username || u.password) return 'lleva credenciales';
  if (u.port !== '' && u.port !== '80' && u.port !== '443') return 'puerto no permitido';
  const h = u.hostname;                                              // el parser ya normalizó 2130706433, 0x7f.1, 017700000001... a 127.0.0.1
  if (!h || h.length > 253) return 'host vacío o demasiado largo';
  if (h.includes(':') || net.isIP(h.replace(/^\[|\]$/g, ''))) return 'IP literal';
  if (h.endsWith('.')) return 'host con punto final';
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h)) return 'nombre de host no válido (sin punto o con caracteres raros)';
  if (/^\d+$/.test(h.slice(h.lastIndexOf('.') + 1))) return 'IP disfrazada';
  if (INTERNAL_HOST.test(h)) return 'host interno';
  return null;
}

const netErr = (code, msg) => Object.assign(new Error(msg), { code });

// puntos de enganche SOLO para las pruebas (DNS y transporte falsos); el resto de las comprobaciones sigue siendo la real
export const _net = { dnsLookup: dns.lookup, http: http.request, https: https.request };

// Resolución con validación: pide TODAS las direcciones y rechaza el nombre si CUALQUIERA no es pública. Solo se recuerdan (30 s) las respuestas
// ya validadas: en una carga en frío news.google.com se pide 70 veces y getaddrinfo sale del mismo hilo (4 por defecto) que descomprime las páginas.
// Las peticiones simultáneas por el mismo nombre comparten una sola resolución. Un nombre rechazado o con error no se recuerda.
const DNS_TTL_MS = 30e3, DNS_MAX = 100;
const dnsCache = new Map();               // nombre → { until, addrs } (solo respuestas validadas)
const dnsWaiting = new Map();             // nombre → [callbacks] de la resolución en curso
export function clearDnsCache() { dnsCache.clear(); dnsWaiting.clear(); }
function resolvePublic(hostname, cb) {
  const hit = dnsCache.get(hostname);
  if (hit && hit.until > Date.now()) return process.nextTick(cb, null, hit.addrs);
  const waiting = dnsWaiting.get(hostname);
  if (waiting) { waiting.push(cb); return; }
  dnsWaiting.set(hostname, [cb]);
  _net.dnsLookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
    const cbs = dnsWaiting.get(hostname) || [];
    dnsWaiting.delete(hostname);
    let out;
    if (err) out = [err];
    else if (!Array.isArray(addrs) || !addrs.length) out = [netErr('BLOCKED', 'sin direcciones para ' + hostname)];
    else if (addrs.some((a) => !a || !isPublicIp(a.address))) out = [netErr('BLOCKED', 'dirección no pública para ' + hostname)];
    else {
      const safe = addrs.map((a) => ({ address: a.address, family: a.family })).sort((a, b) => a.family - b.family);   // IPv4 primero: sin ruta IPv6 no se pierde el primer intento
      dnsCache.delete(hostname);
      dnsCache.set(hostname, { until: Date.now() + DNS_TTL_MS, addrs: safe });
      while (dnsCache.size > DNS_MAX) dnsCache.delete(dnsCache.keys().next().value);
      out = [null, safe];
    }
    for (const f of cbs) f(...out);
  });
}

// lookup del socket: entrega al socket esas mismas direcciones ya validadas (no hay una segunda resolución que un atacante pueda cambiar)
function guardedLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  resolvePublic(hostname, (err, addrs) => {
    if (err) return cb(err);
    const want = options && (options.family === 4 || options.family === 6) ? addrs.filter((a) => a.family === options.family) : addrs;
    if (!want.length) return cb(netErr('BLOCKED', 'sin direcciones de esa familia para ' + hostname));
    if (options && options.all) cb(null, want.map((a) => ({ address: a.address, family: a.family })));
    else cb(null, want[0].address, want[0].family);
  });
}

const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)\b/;
const REDIRECT = new Set([301, 302, 303, 307, 308]);

// Una sola petición, sin seguir redirecciones. Devuelve { redirect } o { status, type, text, bytes, stop }. El tope de bytes cuenta DESPUÉS de
// descomprimir (una bomba gzip de 50 KB no puede llenar la memoria) y se corta en cuanto `until` lo pida o se llegue al tope. `until(ventana)`
// recibe solo el trozo nuevo más una cola de 400 caracteres del anterior: buscar en todo lo acumulado vuelve cuadrática una página de 600 KB.
function requestOnce(u, o) {
  return new Promise((resolve, reject) => {
    let settled = false, req = null, res = null, dec = null;
    const timer = setTimeout(() => done(netErr('TIMEOUT', 'plazo agotado')), o.timeoutMs);
    function done(err, val) {
      if (settled) return;
      settled = true; clearTimeout(timer);
      for (const x of [dec, res, req]) { try { if (x) x.destroy(); } catch (e) { /* ya estaba cerrado */ } }
      if (err) reject(err); else resolve(val);
    }
    const headers = { ...o.headers };
    if (o.body != null) headers['content-length'] = String(Buffer.byteLength(o.body));
    try {
      req = (u.protocol === 'https:' ? _net.https : _net.http)({
        protocol: u.protocol, hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search,
        method: o.method, headers, lookup: guardedLookup, agent: false,       // agent:false = sin reuso de sockets: nada queda abierto entre peticiones
      });
    } catch (e) { return done(e); }
    req.on('error', done);
    req.on('response', (r) => {
      res = r;
      const status = r.statusCode || 0;
      if (REDIRECT.has(status)) { r.resume(); return done(null, { redirect: String(r.headers.location || ''), status }); }
      if (status < 200 || status >= 300) return done(netErr('HTTP', 'HTTP ' + status));
      const type = String(r.headers['content-type'] || '').toLowerCase().trim();
      if (o.accept && type && !o.accept.test(type)) return done(netErr('TYPE', 'tipo no permitido: ' + type.slice(0, 60)));
      const enc = String(r.headers['content-encoding'] || 'identity').toLowerCase().trim();
      let stream = r;
      if (enc === 'gzip' || enc === 'x-gzip') stream = dec = r.pipe(zlib.createGunzip());
      else if (enc === 'br') stream = dec = r.pipe(zlib.createBrotliDecompress());
      else if (enc === 'deflate') stream = dec = r.pipe(zlib.createInflate());
      else if (enc !== 'identity' && enc !== '') return done(netErr('TYPE', 'codificación no soportada'));
      let decoder;
      try { const cs = /charset\s*=\s*["']?([\w.:-]+)/.exec(type); decoder = new TextDecoder(cs ? cs[1] : 'utf-8'); } catch (e) { decoder = new TextDecoder(); }
      let text = '', bytes = 0, tail = '';
      const finish = (stop) => ({ status, type, text: text + (stop === 'end' ? decoder.decode() : ''), bytes, stop });
      stream.on('data', (buf) => {
        try {
          bytes += buf.length;
          const piece = decoder.decode(buf, { stream: true });
          text += piece;
          if (o.until) {
            const win = tail + piece;
            tail = win.length > 400 ? win.slice(-400) : win;
            if (o.until(win)) return done(null, finish('until'));
          }
          if (bytes >= o.maxBytes) return done(null, finish('limit'));
        } catch (e) { done(e); }                                    // un error dentro de un manejador de eventos tumbaría el proceso
      });
      stream.on('end', () => done(null, finish('end')));
      stream.on('error', done);
      r.on('error', done);
      r.on('close', () => { if (!r.complete) done(netErr('NET', 'conexión cerrada antes de terminar')); });
    });
    req.end(o.body);
  });
}

/**
 * GET (o POST) seguro: valida la URL antes de conectar, solo puertos 80/443, DNS validado en el socket, redirecciones manuales revalidadas
 * (máximo 4; un POST no se redirige), plazo total, tope de bytes tras descomprimir y solo los tipos de contenido pedidos en `accept`.
 * @returns {Promise<{ status: number, url: string, type: string, text: string, bytes: number, stop: 'end'|'until'|'limit' }>}
 * @throws con .code = BLOCKED | REDIRECTS | HTTP | TYPE | TIMEOUT | NET
 */
export async function safeGet(input, o = {}) {
  const opt = { method: 'GET', timeoutMs: IMG_STEP_MS, maxBytes: IMG_PAGE_BYTES, maxRedirects: MAX_REDIRECTS, accept: HTML_TYPE, ...o };
  const endAt = Math.min(Date.now() + opt.timeoutMs, opt.deadlineAt == null ? Infinity : opt.deadlineAt);
  const headers = {
    'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'accept-language': 'es-MX,es;q=0.9,en;q=0.5',
    'accept-encoding': 'gzip, deflate, br', ...(o.headers || {}),
  };                                                                // sin cookies ni cabeceras del visitante: UA fijo
  let current = String(input);
  for (let hop = 0; ; hop++) {
    const why = urlProblem(current);
    if (why) throw netErr('BLOCKED', 'URL bloqueada: ' + why);
    const timeoutMs = endAt - Date.now();
    if (timeoutMs <= 0) throw netErr('TIMEOUT', 'plazo agotado');
    const u = new URL(current);
    const r = await requestOnce(u, { ...opt, headers, timeoutMs });
    if (r.redirect === undefined) return { status: r.status, url: u.href, type: r.type, text: r.text, bytes: r.bytes, stop: r.stop };
    if (hop >= opt.maxRedirects) throw netErr('REDIRECTS', 'demasiadas redirecciones');
    if (opt.method !== 'GET') throw netErr('REDIRECTS', 'no se sigue una redirección de un POST');
    if (!r.redirect) throw netErr('NET', 'redirección sin destino');
    try { current = new URL(r.redirect, u).href; } catch (e) { throw netErr('NET', 'destino de redirección inválido'); }   // la siguiente vuelta lo revalida entero
  }
}

// ── extracción de la imagen de la página del medio

// atributos de una etiqueta (lo que va entre el nombre y el ">"), a mano y en una sola pasada: lo que llega de fuera no puede volver
// cuadrático a un analizador hecho con expresiones regulares anidadas
const isWs = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
function attrsOf(tag) {
  const o = Object.create(null);
  const n = tag.length;
  for (let i = 0; i < n;) {
    while (i < n && (isWs(tag[i]) || tag[i] === '/')) i++;
    const s = i;
    while (i < n && !isWs(tag[i]) && tag[i] !== '=' && tag[i] !== '/') i++;
    const name = tag.slice(s, i).toLowerCase();
    while (i < n && isWs(tag[i])) i++;
    let val = '';
    if (tag[i] === '=') {
      i++;
      while (i < n && isWs(tag[i])) i++;
      if (tag[i] === '"' || tag[i] === "'") {
        const end = tag.indexOf(tag[i], i + 1);
        val = tag.slice(i + 1, end < 0 ? n : end);
        i = end < 0 ? n : end + 1;
      } else {
        const v = i;
        while (i < n && !isWs(tag[i])) i++;
        val = tag.slice(v, i);
      }
    }
    if (name && !(name in o)) o[name] = decodeEntities(val);
  }
  return o;
}
const dim = (v) => { const n = typeof v === 'number' ? v : /^\s*\d{1,5}\s*(?:px)?\s*$/i.test(String(v)) ? parseInt(v, 10) : NaN; return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };
// nombres que delatan un logo o una imagen de relleno ("logo" solo como palabra: "catalogo" y "dialogo" son titulares reales)
const BAD_IMAGE = /(?:^|[^a-z])logos?(?![a-z])|favicon|sprite|placeholder|no-?image|default-og|share-default/;

function cleanImageUrl(raw, base) {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || s.length > MAX_URL || /^data:/i.test(s)) return '';
  const url = safeHttps(s, base);
  if (!url) return '';
  const x = new URL(url);
  if (/\.(?:svg|ico|gif)$/i.test(x.pathname)) return '';
  let name = x.pathname + x.search;
  try { name = decodeURIComponent(name); } catch (e) { /* se queda codificado */ }
  return BAD_IMAGE.test(name.toLowerCase()) ? '' : url;
}

const LD_ARTICLE = /article|posting|report|webpage|itempage/i;
// imágenes de un bloque JSON-LD: solo de nodos de nota o página (el logo de una Organization no cuenta)
function ldImages(doc) {
  const out = [];
  let nodes = 0;
  const one = (v, credit) => {
    if (typeof v === 'string') out.push({ raw: v, w: null, h: null, credit });
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const raw = typeof v.url === 'string' ? v.url : typeof v.contentUrl === 'string' ? v.contentUrl : null;
      const c = typeof v.creditText === 'string' ? xmlText(v.creditText).slice(0, MAX_SOURCE) : credit;
      if (raw) out.push({ raw, w: dim(v.width && typeof v.width === 'object' ? v.width.value : v.width), h: dim(v.height && typeof v.height === 'object' ? v.height.value : v.height), credit: c || null });
    }
  };
  const walk = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 5 || ++nodes > 400) return;
    if (Array.isArray(n)) { for (const x of n.slice(0, 50)) walk(x, depth + 1); return; }
    const t = [].concat(n['@type'] || []).join(' ');
    if (n.image && (!t || LD_ARTICLE.test(t))) for (const v of [].concat(n.image).slice(0, 5)) one(v, null);
    if (n['@graph']) walk(n['@graph'], depth + 1);
    if (n.mainEntity) walk(n.mainEntity, depth + 1);
    if (n.mainEntityOfPage && typeof n.mainEntityOfPage === 'object') walk(n.mainEntityOfPage, depth + 1);
  };
  walk(doc, 0);
  return out;
}

/**
 * La imagen de una nota a partir del HTML de su página (basta hasta </head>): og:image > og:image:secure_url > twitter:image > image_src > JSON-LD.
 * Descarta data:, svg/ico/gif, logos, medidas declaradas chicas (ancho < 300 o alto < 150). Las relativas se resuelven contra pageUrl y http sube a https.
 * @returns {{ url: string, width: number|null, height: number|null, source: 'og'|'twitter'|'ld', credit: string|null }|null}
 */
export function extractImage(html, pageUrl) {
  if (typeof html !== 'string' || !html) return null;
  const og = [], tw = [], rel = [], ld = [];
  let n = 0;
  for (const m of html.matchAll(/<meta\b/gi)) {
    if (++n > 600) break;                                           // un <head> hostil con miles de <meta ...
    const chunk = html.slice(m.index, m.index + 2001);
    const gt = chunk.indexOf('>');
    if (gt < 0) continue;
    const a = attrsOf(chunk.slice(5, gt));
    const key = String(a.property || a.name || a.itemprop || '').trim().toLowerCase();
    const val = String(a.content || '').trim();
    if (!key || !val) continue;
    const last = og[og.length - 1];
    if (key === 'og:image' || key === 'og:image:url') og.push({ urls: [val], w: null, h: null });
    else if (key === 'og:image:secure_url') { if (last && last.urls.length === 1) last.urls.push(val); else og.push({ urls: [val], w: null, h: null }); }
    else if (key === 'og:image:width' && last) last.w = dim(val);
    else if (key === 'og:image:height' && last) last.h = dim(val);
    else if (key === 'twitter:image' || key === 'twitter:image:src') tw.push(val);
  }
  n = 0;
  for (const m of html.matchAll(/<link\b/gi)) {
    if (++n > 300) break;
    const chunk = html.slice(m.index, m.index + 2001);
    const gt = chunk.indexOf('>');
    if (gt < 0) continue;
    const a = attrsOf(chunk.slice(5, gt));
    if (/(?:^|\s)image_src(?:\s|$)/i.test(a.rel || '') && a.href) rel.push(a.href.trim());
  }
  n = 0;
  let blocks = 0;
  for (const m of html.matchAll(/<script\b[^>]{0,300}>/gi)) {
    if (++n > 200 || blocks >= 4) break;
    if (!/ld\+json/i.test(m[0])) continue;
    const from = m.index + m[0].length;
    const end = html.slice(from, from + 200001).search(/<\/script\s*>/i);
    if (end < 0) continue;
    blocks++;
    try { ld.push(...ldImages(JSON.parse(html.slice(from, from + end)))); } catch (e) { /* JSON-LD roto: es común y no es un error */ }
  }
  const cands = [
    ...og.flatMap((g) => g.urls.map((raw) => ({ raw, w: g.w, h: g.h, source: 'og' }))),
    ...tw.map((raw) => ({ raw, w: null, h: null, source: 'twitter' })),
    ...rel.map((raw) => ({ raw, w: null, h: null, source: 'og' })),
    ...ld.map((x) => ({ ...x, source: 'ld' })),
  ];
  for (const c of cands) {
    if ((c.w != null && c.w < 300) || (c.h != null && c.h < 150)) continue;
    const url = cleanImageUrl(c.raw, pageUrl);
    if (url) return { url, width: c.w, height: c.h, source: c.source, credit: c.credit || null };
  }
  return null;
}

// ── paso de Google: del enlace news.google.com/rss/articles/<id> a la URL real del medio

const SG_RE = /data-n-a-sg="([A-Za-z0-9_-]{1,200})"/;
const TS_RE = /data-n-a-ts="(\d{1,15})"/;

/** URL https de la nota en el medio, o lanza error. Endpoint interno de Google sin documentar (ya cambió una vez): por eso hay cortacircuitos */
export async function resolveGoogleArticle(id, { deadlineAt } = {}) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{20,1500}$/.test(id)) throw new Error('id de artículo inválido');
  // la firma (data-n-a-sg / data-n-a-ts) va al FINAL de ~600 KB: se lee hasta tenerla y no más
  let sg = null, ts = null;
  await safeGet('https://news.google.com/rss/articles/' + id + '?hl=en-US&gl=US&ceid=US:en', {
    deadlineAt, maxBytes: IMG_GOOGLE_BYTES,
    until: (w) => { sg = sg || SG_RE.exec(w); ts = ts || TS_RE.exec(w); return !!(sg && ts); },
  });
  if (!sg || !ts) throw new Error('la página de Google no trae la firma (¿cambió el formato?)');
  const inner = JSON.stringify(['garturlreq', [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(ts[1]), sg[1]]);
  const r = await safeGet('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'POST', body: 'f.req=' + encodeURIComponent(JSON.stringify([[['Fbv4je', inner, null, 'generic']]])),
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' }, accept: null, deadlineAt, maxBytes: 100e3,
  });
  return parseGartUrl(r.text);
}

/** la URL de la respuesta de batchexecute: )]}' y líneas con longitudes y JSON; la que importa es ["garturlres", "https://..."] */
export function parseGartUrl(text) {
  for (const line of String(text || '').split('\n')) {
    if (!line.startsWith('[[')) continue;
    let rows;
    try { rows = JSON.parse(line); } catch (e) { continue; }
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(row) || row[0] !== 'wrb.fr' || typeof row[2] !== 'string') continue;
      let inner;
      try { inner = JSON.parse(row[2]); } catch (e) { continue; }
      const url = Array.isArray(inner) && inner[0] === 'garturlres' ? safeHttps(inner[1]) : '';
      if (url) return url;
    }
  }
  throw new Error('la respuesta de Google no trae garturlres');
}

const HEAD_END = /<\/head\s*>/i;
/** la página del medio leída solo hasta </head> (o hasta IMG_PAGE_BYTES): { text, url } con la URL final tras las redirecciones */
export function fetchPageHead(url, { deadlineAt } = {}) {
  return safeGet(url, { deadlineAt, maxBytes: IMG_PAGE_BYTES, until: (w) => HEAD_END.test(w) });
}

// ── caché por nota, cortacircuitos y trabajadores

const imgCache = new Map();               // clave de la nota → { until, value: { canonical, image } }; el orden de inserción es el LRU
let breaker = { fails: 0, openUntil: 0 };
export function clearImageCache() { imgCache.clear(); breaker = { fails: 0, openUntil: 0 }; clearDnsCache(); }
export const imageCacheSize = () => imgCache.size;
export const breakerState = () => ({ ...breaker });

function imgGet(key, nowMs) {
  const e = imgCache.get(key);
  if (!e) return null;
  imgCache.delete(key);
  if (nowMs >= e.until) return null;
  imgCache.set(key, e);                   // lo que se usa seguido no se expulsa
  return e.value;
}
function imgPut(key, value, ttl, nowMs) {
  imgCache.delete(key);
  imgCache.set(key, { until: nowMs + ttl, value });
  while (imgCache.size > IMG_CACHE_MAX) imgCache.delete(imgCache.keys().next().value);
}

function makeGate(n) {                    // semáforo: las consultas simultáneas (principal + ?q=) comparten los mismos 12 trabajadores
  let free = n;
  const waiters = [];
  return {
    acquire: () => (free > 0 ? (free--, Promise.resolve()) : new Promise((r) => waiters.push(r))),
    release: () => { const w = waiters.shift(); if (w) w(); else free++; },
  };
}
const imgGate = makeGate(IMG_WORKERS);

const withTimeout = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(netErr('TIMEOUT', 'plazo agotado')), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

// clave de la nota: el id del enlace de Google (se resuelve a la URL real) o, si el feed trajera un enlace directo, la URL misma
function articleOf(url) {
  if (!url) return null;
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.hostname === 'news.google.com') {
    const m = /^\/(?:rss\/)?articles\/([A-Za-z0-9_-]{20,1500})$/.exec(u.pathname);
    return m ? { key: m[1], id: m[1], url } : null;
  }
  return { key: 'u:' + u.href, id: null, url: u.href };
}

// qué imágenes y dónde: estadística sobre los titulares ya armados (las primeras `perTopic` de cada tema son las que se intentan)
function imageStats(topics, perTopic) {
  let enriched = 0, total = 0;
  for (const t of topics) for (const h of t.headlines.slice(0, perTopic)) { if (!h.url) continue; total++; if (h.image) enriched++; }
  return { enriched, total };
}

/** configuración efectiva del enriquecimiento, o null si no corresponde. Con un fetchImpl de pruebas se omite salvo que se pida con `images` */
function imageConfig(images, fetchImpl) {
  if (images === false || (images === undefined && fetchImpl !== globalThis.fetch)) return null;
  const o = images && typeof images === 'object' ? images : {};
  return {
    perTopic: o.perTopic || IMG_PER_TOPIC, workers: Math.min(o.workers || IMG_WORKERS, IMG_WORKERS), budgetMs: o.budgetMs || IMG_BUDGET_MS,
    requestBudgetMs: o.requestBudgetMs || IMG_REQUEST_MS, articleMs: o.articleMs || IMG_ARTICLE_MS,
    deps: { resolve: resolveGoogleArticle, page: fetchPageHead, ...(o.deps || {}) },
  };
}

/**
 * Llena image / canonical / host de los titulares (las primeras `perTopic` de cada tema) MUTANDO los objetos. Nunca lanza ni espera más del
 * plazo: lo que no alcanzó queda en image:null y no se cachea como fallo (se reintenta en la siguiente petición).
 * @returns {Promise<{ status: 'ok'|'partial'|'error'|'skipped', retry: boolean, ran: boolean, ms: number }>}
 */
export async function enrichImages(topics, cfg, nowMs = Date.now(), spentMs = 0) {
  const t0 = Date.now();
  const out = (status, retry, ran) => ({ status, retry, ran, ms: ran ? Date.now() - t0 : 0 });
  if (!cfg) return out('skipped', false, false);
  try {
    const left = cfg.requestBudgetMs - spentMs;                     // lo que queda de la petición (el RSS ya gastó su parte)
    const budget = Math.min(cfg.budgetMs, left);
    const arts = new Map();                                         // clave → { id, url, ts, hs: [titulares que la usan] }
    for (const t of topics) {
      for (const h of t.headlines.slice(0, cfg.perTopic)) {
        const a = articleOf(h.url);
        if (!a) continue;
        let e = arts.get(a.key);
        if (!e) arts.set(a.key, e = { ...a, ts: 0, hs: [] });
        e.hs.push(h);
        e.ts = Math.max(e.ts, Date.parse(h.ts) || 0);
      }
    }
    if (!arts.size) return out('skipped', false, false);
    const results = new Map();                                      // clave → { canonical, image } de lo que sí llegó a tiempo
    const queue = [];
    let cachedFail = 0;
    for (const e of arts.values()) {
      const v = imgGet(e.key, nowMs);
      if (v) { results.set(e.key, v); if (v.failed) cachedFail++; } else queue.push(e);
    }
    queue.sort((a, b) => b.ts - a.ts);                              // las notas más nuevas primero
    let status = 'ok', retry = false, ran = true;
    if (queue.length) {
      if (left < IMG_MIN_BUDGET_MS) { status = 'skipped'; retry = true; ran = results.size > 0; }      // casi sin plazo: solo lo que ya estaba en caché
      else {
        const st = { failed: 0, resolved: 0, ran: 0, skipped: 0, closed: false };
        const worker = async (a) => {
          if (a.id && breaker.openUntil > nowMs) { st.skipped++; return; }
          const ctx = { deadlineAt: Date.now() + cfg.articleMs };
          let canonical = null, ttl = IMG_TTL_NONE, image = null, failed = false;
          if (a.id) {
            try {
              canonical = safeHttps(await withTimeout(cfg.deps.resolve(a.id, ctx), cfg.articleMs)) || null;
              if (!canonical) throw new Error('el paso de Google no devolvió una URL');
              breaker.fails = 0; st.resolved++;
            } catch (e) {
              st.failed++;
              // un tiempo agotado es lentitud de la red (o de ese momento), no que Google haya cambiado o nos limite: no cuenta para el cortacircuitos
              if ((!e || e.code !== 'TIMEOUT') && ++breaker.fails >= BREAKER_FAILS) breaker.openUntil = nowMs + BREAKER_MS;
              canonical = null; ttl = IMG_TTL_RESOLVE; failed = true;
            }
          } else canonical = safeHttps(a.url) || null;
          if (canonical || !a.id) {
            try {
              const page = await withTimeout(cfg.deps.page(a.id ? canonical : a.url, ctx), cfg.articleMs);
              const html = typeof page === 'string' ? page : page && page.text;
              image = extractImage(html, (page && page.url) || canonical || a.url);
              ttl = image ? IMG_TTL_OK : IMG_TTL_NONE;
            } catch (e) { image = null; ttl = e && e.code === 'TIMEOUT' ? IMG_TTL_RESOLVE : IMG_TTL_NONE; }   // plazo agotado (la nota comparte uno solo con el paso de Google): es lentitud de ese momento, se reintenta en 5 min y no en 30
          }
          const value = { canonical, image, ...(failed ? { failed: true } : {}) };   // failed: el paso de Google falló (se recuerda 5 min)
          imgPut(a.key, value, ttl, nowMs);                         // un resultado tardío no se pierde: la próxima petición lo encuentra
          if (!st.closed) { results.set(a.key, value); st.ran++; }
        };
        let next = 0;
        const loop = async () => {
          for (;;) {
            const a = queue[next++];
            if (!a || st.closed) return;
            await imgGate.acquire();
            try { if (!st.closed) await worker(a); } catch (e) { /* un trabajador nunca tumba al resto */ } finally { imgGate.release(); }
          }
        };
        let timer;
        const deadline = new Promise((r) => { timer = setTimeout(r, budget); });
        await Promise.race([Promise.all(Array.from({ length: Math.min(cfg.workers, queue.length) }, loop)), deadline]);
        clearTimeout(timer);
        st.closed = true;
        if (st.failed > 0 && st.resolved === 0) { status = 'error'; retry = true; }            // Google no devolvió ni una: ¿cambió el formato?
        else if (st.skipped === queue.length) { status = 'skipped'; retry = true; }             // cortacircuitos abierto
        else if (st.ran + st.skipped < queue.length) { status = 'partial'; retry = true; }      // el plazo se agotó con notas sin intentar
        else if (st.skipped > 0) { status = 'partial'; retry = true; }
      }
    }
    // un fallo del paso de Google que sigue en caché no se anuncia como "ok": el JSON se guarda poco y se reintenta al vencer
    if (cachedFail) { retry = true; if (status === 'ok') status = cachedFail === arts.size ? 'error' : 'partial'; }
    // una misma imagen en 3 o más notas es la genérica del sitio, no la de la nota
    const uses = new Map();
    for (const v of results.values()) if (v.image) uses.set(v.image.url, (uses.get(v.image.url) || 0) + 1);
    for (const [key, v] of results) {
      const e = arts.get(key);
      const image = v.image && uses.get(v.image.url) < IMG_REPEAT_MAX ? v.image : null;
      for (const h of e.hs) {
        if (image) h.image = { ...image };
        if (v.canonical) h.canonical = v.canonical;
        if (!h.host && v.canonical) h.host = hostOf(v.canonical);
      }
    }
    return out(status, retry, ran);
  } catch (e) {
    return out('error', true, true);                                // un error propio nunca llega a la respuesta
  }
}

/**
 * El JSON del contrato de Sentiment. Sin q: los tres temas fijos y las tendencias, pedidos en paralelo. Con q: un solo tema 'custom'.
 * Si una parte falla queda vacía (o con su copia vieja, marcando stale) y sources.<x> = 'error'. Si todo falla devuelve la copia vieja
 * con stale:true o null cuando no hay nada. `noCache` pide en vivo sin tocar la caché (para generar el respaldo demo).
 * `images`: false apaga la búsqueda de imágenes; un objeto { perTopic, budgetMs, requestBudgetMs, workers, articleMs, deps } la ajusta (el respaldo demo
 * usa más notas y más plazo). Sin indicar nada se busca cuando `fetchImpl` es el fetch real; con uno de pruebas se omite (sources.images = 'skipped').
 * @returns {Promise<object|null>}
 */
export async function getSentiment({ q, now = new Date(), fetchImpl = fetch, noCache = false, images } = {}) {
  let query = null;
  if (q != null) {
    query = sanitizeQuery(q);
    if (!query) throw Object.assign(new Error('consulta inválida'), { code: 'BAD_QUERY' });
  }
  // la clave NO quita acentos ni la ñ (normalize sí lo hace): Google distingue "año" de "ano" y "Peña" de "pena"
  const key = query ? 'q:' + query.toLowerCase() : 'main';
  const nowMs = toMs(now);
  if (!noCache) {
    const hit = cache.get(key);
    if (hit && nowMs - hit.at < (hit.partial ? PARTIAL_TTL_MS : CACHE_TTL_MS)) {
      if (query) { cache.delete(key); cache.set(key, hit); }      // LRU: lo que se pide seguido no se expulsa
      return structuredClone(hit.data);
    }
    if (inflight.has(key)) { const r = await inflight.get(key); return r ? structuredClone(r) : null; }
    if (query) takeQueryTurn(nowMs);
  }
  const job = build(query, key, nowMs, fetchImpl, noCache, imageConfig(images, fetchImpl));
  if (!noCache) inflight.set(key, job.finally(() => inflight.delete(key)).catch(() => null));
  const data = await job;
  return data ? structuredClone(data) : null;
}

async function build(query, key, nowMs, fetchImpl, noCache, imgCfg) {
  const t0 = Date.now();
  const defs = query ? [{ id: 'custom', label: query, query }] : TOPICS;
  const jobs = defs.map((d) => fetchText(newsUrl(d.query), fetchImpl).then(parseNewsRss));
  if (!query) jobs.push(fetchText(TRENDS_URL, fetchImpl).then((x) => parseTrendsRss(x, nowMs)));
  const res = await Promise.allSettled(jobs);
  const newsRes = res.slice(0, defs.length);
  const trendsRes = query ? null : res[defs.length];

  const old = noCache ? null : cache.get(key);
  const oldData = old && nowMs - old.born < STALE_MAX_MS ? old.data : null;
  // Un RSS válido pero vacío (Google cambia el formato o bloquea "suave") no es una lectura: si había copia buena de ese tema, o si los tres
  // salen vacíos a la vez, cuenta como fallo y no pisa la copia buena. Un tema que de verdad no tiene notas (sin copia previa) queda en n = 0.
  const newsEmpty = newsRes.map((r) => r.status === 'fulfilled' && !r.value.length);
  const allEmpty = defs.length > 1 && newsEmpty.every(Boolean);
  const hadNews = (id) => !!oldData && oldData.topics.some((t) => t.id === id && t.n > 0);
  const newsBad = newsRes.map((r, i) => r.status === 'rejected' || (newsEmpty[i] && (allEmpty || hadNews(defs[i].id))));
  const trendsEmpty = !!trendsRes && trendsRes.status === 'fulfilled' && !trendsRes.value.length;
  const hadTrends = !!oldData && !!oldData.trends && oldData.trends.items.length > 0;
  const trendsFailed = trendsRes ? trendsRes.status === 'rejected' || (trendsEmpty && (allEmpty || hadTrends)) : false;
  const newsFailed = newsBad.filter(Boolean).length;
  if (newsFailed === defs.length && (query || trendsFailed)) {
    // Google no respondió en nada: lo último que teníamos (o nada). Se recuerda unos minutos para no golpear a Google caído en cada visita.
    if (!oldData) return null;
    const st = { ...structuredClone(oldData), stale: true, sources: { news: 'error', trends: query ? oldData.sources.trends : 'error', images: oldData.sources.images || 'skipped' } };
    remember(key, { at: nowMs, born: old.born, data: st, partial: true });
    return st;
  }

  let stale = false;
  const topics = defs.map((d, i) => {
    if (!newsBad[i]) return buildTopic({ ...d, items: newsRes[i].value, now: nowMs });
    const prev = oldData && oldData.topics.find((t) => t.id === d.id && t.n > 0);
    if (prev) { stale = true; return structuredClone(prev); }
    return buildTopic({ ...d, items: [], now: nowMs });
  });
  let trends = null;
  if (trendsRes) {
    if (!trendsFailed) trends = { geo: GEO, fetchedAt: new Date(nowMs).toISOString(), items: trendsRes.value };
    else if (oldData && oldData.trends) { stale = true; trends = structuredClone(oldData.trends); }
  }
  // las imágenes se buscan al final y con plazo; un tema que viene de la copia vieja ya las trae. Nunca lanza.
  const img = await enrichImages(topics.filter((_, i) => !newsBad[i]), imgCfg, nowMs, Date.now() - t0);
  const data = {
    version: 1,
    source: 'live',
    generatedAt: new Date(nowMs).toISOString(),
    ...(stale ? { stale: true } : {}),
    geo: GEO,
    topics,
    trends,
    // con ?q no se piden tendencias: 'ok' con trends:null quiere decir "no se pidieron"
    sources: { news: newsFailed ? 'error' : 'ok', trends: trendsFailed ? 'error' : 'ok', images: img.status },
    // titulares con imagen frente a los que se intentaron, y cuánto tardó el enriquecimiento (diagnóstico)
    imagesMeta: img.ran ? { ...imageStats(topics, imgCfg.perTopic), ms: img.ms } : { enriched: 0, total: 0, ms: 0 },
  };
  // born: cuándo salió de Google lo más viejo que lleva dentro (una copia con partes viejas no se rejuvenece)
  // lo incompleto o vacío se guarda poco tiempo (PARTIAL_TTL_MS): se reintenta pronto en vez de quedarse 15 min
  const partial = newsFailed > 0 || trendsFailed || newsEmpty.some(Boolean) || trendsEmpty || img.retry;
  if (!noCache) remember(key, { at: nowMs, born: stale ? old.born : nowMs, data, partial });
  return data;
}

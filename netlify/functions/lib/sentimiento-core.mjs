// Núcleo de Sentiment: baja titulares de Google Noticias y las tendencias de México, los lee con un léxico en español
// (determinista, sin IA ni costo) y arma el JSON del contrato de docs/superpowers/specs/2026-10-26-sentiment-design.md.
// Sin dependencias: solo fetch y Intl de Node. Lo usan la función de Netlify y web/serve.js.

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

/** @returns {{ title: string, source: string, url: string, ts: string }[]} items de un RSS de Google Noticias, en el orden del feed */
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
    out.push({ title, source, url: safeHttp(getText(b, 'link')), ts: new Date(ts).toISOString() });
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
    rows.push({ id: hid, title, source: it.source || 'Google Noticias', url: safeHttp(it.url), ts: new Date(tsMs).toISOString(), age, ...a, tsMs });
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
    headlines: rows.slice(0, MAX_HEADLINES).map(({ id: hid, title, source, url, ts, polarity, emotion, intensity }) => ({ id: hid, title, source, url, ts, polarity, emotion, intensity })),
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
      news.push({ title, source: getText(nb, 'ht:news_item_source', MAX_SOURCE), url: safeHttp(getText(nb, 'ht:news_item_url')) });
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
export function clearCache() { cache.clear(); inflight.clear(); queryStarts = []; }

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

/**
 * El JSON del contrato de Sentiment. Sin q: los tres temas fijos y las tendencias, pedidos en paralelo. Con q: un solo tema 'custom'.
 * Si una parte falla queda vacía (o con su copia vieja, marcando stale) y sources.<x> = 'error'. Si todo falla devuelve la copia vieja
 * con stale:true o null cuando no hay nada. `noCache` pide en vivo sin tocar la caché (para generar el respaldo demo).
 * @returns {Promise<object|null>}
 */
export async function getSentiment({ q, now = new Date(), fetchImpl = fetch, noCache = false } = {}) {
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
  const job = build(query, key, nowMs, fetchImpl, noCache);
  if (!noCache) inflight.set(key, job.finally(() => inflight.delete(key)).catch(() => null));
  const data = await job;
  return data ? structuredClone(data) : null;
}

async function build(query, key, nowMs, fetchImpl, noCache) {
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
    const st = { ...structuredClone(oldData), stale: true, sources: { news: 'error', trends: query ? oldData.sources.trends : 'error' } };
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
  const data = {
    version: 1,
    source: 'live',
    generatedAt: new Date(nowMs).toISOString(),
    ...(stale ? { stale: true } : {}),
    geo: GEO,
    topics,
    trends,
    // con ?q no se piden tendencias: 'ok' con trends:null quiere decir "no se pidieron"
    sources: { news: newsFailed ? 'error' : 'ok', trends: trendsFailed ? 'error' : 'ok' },
  };
  // born: cuándo salió de Google lo más viejo que lleva dentro (una copia con partes viejas no se rejuvenece)
  // lo incompleto o vacío se guarda poco tiempo (PARTIAL_TTL_MS): se reintenta pronto en vez de quedarse 15 min
  const partial = newsFailed > 0 || trendsFailed || newsEmpty.some(Boolean) || trendsEmpty;
  if (!noCache) remember(key, { at: nowMs, born: stale ? old.born : nowMs, data, partial });
  return data;
}

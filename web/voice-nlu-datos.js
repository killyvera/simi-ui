// voice-nlu-datos.js: frases de entrenamiento de las CONSULTAS DE DATOS por voz (venta, cuotas, top, rentabilidad…). Solo datos,
// como voice-nlu-corpus.js. Salen de las peticiones reales a SimiBot por WhatsApp (public.n8n_chat_histories, 3,473 mensajes
// hasta el 1 dic 2026), reescritas como se DICEN: sin abreviaturas de teclado ("vta", "dame la vent5") y con las formas
// habladas ("ese ese ese", "simi café", "estados unidos").
//
// El mapa no ejecuta datos.* (voice-nlu.js solo actúa con mapa.*). understand() las devuelve con sus piezas (negocio, desglose,
// periodo…) en `datos`, y el atajo voice-datos.js contesta las que puede (venta, desglose, top, cuota, comparar contra el mes
// anterior) con SQL directo por /api/datos; las demás siguen al chat. Preguntas reales de evaluación:
// scripts/tests/fixtures/nlu-whatsapp.json (node scripts/nlu-eval.mjs).
//
// %lugar% = un estado, una ciudad, una unidad o un producto; se quita al entrenar (la intención la dan los verbos).

/** Combina formas de pedir con lo que se pide: x(['dame', 'dime'], ['la venta']) → ['dame la venta', 'dime la venta']. */
const x = (pre, núcleos) => pre.flatMap((p) => núcleos.map((n) => `${p} ${n}`.trim()));

const PIDE = ['', 'dame', 'dime', 'me das', 'muéstrame', 'quiero ver', 'cuál es', 'pásame', 'oye simi dame', 'me dices'];
const PIDE_CORTO = ['', 'dame', 'dime', 'muéstrame', 'cuál es'];

export const DATOS_INTENTS = {
  // una cifra: la venta (proyectada / acumulada) de todo, de un negocio, un país, un lugar, una unidad o un producto
  'datos.venta': [
    ...x(PIDE, ['la venta', 'la venta del mes', 'la venta de hoy', 'la venta de ayer', 'la venta proyectada', 'la proyección',
      'la venta acumulada', 'el acumulado', 'la proyección del mes', 'la venta de méxico', 'la venta de colombia', 'la venta de chile']),
    ...x(PIDE_CORTO, ['la venta de simipet', 'la venta del café', 'la venta de simi café', 'la venta de café simi', 'la venta de simi combi',
      'la venta de ese ese ese', 'la venta de sistemas de salud', 'la venta de simi lab', 'la venta de estados unidos',
      'la venta de usa', 'la venta internacional', 'la venta de franquicias', 'la venta de sucursales', 'la venta de similandia',
      'la venta de red fría', 'la venta de %lugar%', 'la venta de la unidad %lugar%', 'la venta de la farmacia %lugar%',
      'la venta del producto %lugar%', 'la venta del código %lugar%', 'la venta en piezas', 'la venta en dólares',
      'la proyección de simipet', 'la proyección del café', 'la proyección de estados unidos', 'el acumulado y la proyección',
      'la venta de %lugar% de noviembre', 'la venta del mes pasado', 'la venta de octubre', 'la venta del periodo actual']),
    'cuánto vendimos', 'cuánto vendimos hoy', 'cuánto vendimos ayer', 'cuánto vendimos este mes', 'cuánto vendimos el mes pasado',
    'cuánto llevamos de venta', 'cuánto llevamos vendido', 'cuánto vamos de venta', 'cómo va la venta', 'cómo vamos de venta',
    'cómo vamos este mes', 'cómo va la venta de hoy', 'cuánto vamos a cerrar el mes', 'con cuánto cerramos el mes',
    'cuánto vendió %lugar%', 'cuánto vende el café', 'cuánto vendió simipet', 'cuánto lleva colombia', 'cuánto lleva chile',
    'cuánto se vendió de %lugar%', 'cuánto hemos vendido de %lugar%', 'cuánto vendió franquicias ayer', 'cómo va simipet',
    'cómo va el café', 'cómo va la venta de simi combi', 'cómo va estados unidos', 'cómo va la venta de %lugar%',
    'cuánto vendimos en estados unidos', 'cuánto vendimos en colombia', 'cuánto vendimos en piezas', 'cuál es la proyección de octubre',
    'cuál es la proyección de noviembre', 'qué proyección tenemos', 'qué proyección tenemos este mes', 'venta proyectada de méxico',
    'venta acumulada y proyectada', 'venta de simipet', 'venta del café', 'venta de ese ese ese', 'venta de usa', 'venta de %lugar%',
    'dame un resumen de simi café', 'dame un resumen de la venta', 'resumen de la venta de hoy', 'cuánto llevamos al día de ayer', 
    'dame un resumen de simipet', 'el resumen de simi combi', 'resumen del café', 'dame simipet', 'dame el café', 'dame simipet de hoy', 'la venta de simicafé', 'resumen de simicafé',
    'la proyección de octubre 2026', 'la venta de noviembre 2026', 'cuánta venta hubo en septiembre 2026', 'cuánto vendió el café en octubre', 'dame ese ese ese',
    'dame sistemas de salud', 'simipet de hoy', 'el café de ayer', 'la venta de sss', 'sss del mes',
  ],
  // la venta abierta en renglones: por estado, país, canal, división, línea, familia, unidad, producto, mes…
  'datos.venta_desglose': [
    ...x(PIDE_CORTO, ['la venta por estado', 'la venta por país', 'la venta por canal', 'la venta por división', 'la venta por línea',
      'la venta por familia', 'la venta por unidad', 'la venta por producto', 'la venta por mes', 'la venta por periodo',
      'la venta por día', 'la venta por semana', 'la venta por dirección', 'la venta por presentación', 'la venta por cafetería',
      'la venta de estados unidos por canal', 'la venta de usa por canal', 'la venta por canal de estados unidos',
      'la venta del café por unidad', 'la venta de simipet por unidad', 'la venta de similandia por unidad',
      'la venta proyectada por estado', 'la venta proyectada por país', 'la venta de %lugar% por producto',
      'la venta por producto de la familia %lugar%', 'la venta de ese ese ese por estudio', 'la venta por tipo de estudio',
      'la proyección por estado', 'la proyección por país', 'la venta de este año por mes', 'la venta de los últimos meses',
      'el histórico de venta por mes', 'la venta por piezas por país', 'la venta por consultas de simipet']),
    'cuánto vendió cada estado', 'cuánto vendió cada país', 'cuánto vendió cada canal', 'cuánto vende cada unidad del café',
    'cómo va la venta por estado', 'cómo va cada país', 'desglósalo por producto', 'desglósalo por estado', 'ábrelo por canal',
    'ábrelo por mes', 'separa la venta por división', 'venta por estado', 'venta por país', 'venta por canal', 'venta por línea',
    'venta por mes', 'venta por unidad', 'la tendencia de venta de los últimos cuatro meses', 'la tendencia de %lugar% de enero a julio',
  ],
  // los primeros: unidades, productos, estados, diagnósticos que más venden o más crecen
  'datos.top': [
    ...x(PIDE_CORTO, ['el top de unidades', 'el top cinco de unidades', 'el top diez de unidades', 'el top de productos',
      'el top cinco de productos', 'el top de estados', 'el top cinco de estados', 'el top diez', 'el top veinte',
      'las unidades que más venden', 'los productos más vendidos', 'los estados que más venden', 'las farmacias que más venden',
      'el ranking de unidades', 'el ranking de productos', 'el ranking de estados', 'las mejores unidades', 'las mejores farmacias',
      'las unidades con mayor crecimiento', 'las farmacias con mayor crecimiento', 'el top de unidades de %lugar%',
      'el top de productos de %lugar%', 'el top de estudios de simi lab']),
    'cuál es la unidad que más vende', 'cuál es el producto más vendido', 'qué estado vende más', 'qué producto vende más',
    'cuáles son las cinco unidades que más venden', 'cuáles son los diez productos más vendidos', 'quién vende más',
    'qué farmacia vende más', 'qué cafetería vende más', 'cuál es el producto más vendido por país', 'top unidades', 'top productos',
    'top estados', 'top cinco', 'dónde están las farmacias con mayor crecimiento', 'qué unidades crecen más', 'el top diez de unidades por venta',
    'el top de productos por venta', 'los cinco estados que más venden', 'top de estados por venta',
  ],
  // contra otro periodo: mes anterior, año anterior, crecimiento, variación
  'datos.comparar': [
    ...x(['', 'dame', 'muéstrame', 'hazme'], ['el comparativo contra el mes anterior', 'el comparativo contra el año anterior',
      'el crecimiento año contra año', 'el crecimiento contra el mes anterior', 'el crecimiento de %lugar%', 'la variación contra el mes anterior',
      'la variación contra el año pasado', 'el crecimiento por estado', 'el crecimiento por línea', 'el crecimiento a mismas tiendas',
      'el crecimiento mes contra mes', 'el crecimiento de colombia', 'el crecimiento de simi lab año contra año']),
    'compara contra el mes anterior', 'compara contra el año anterior', 'compáralo con el mes pasado', 'compáralo con el año pasado',
    'compara la venta de méxico contra el mes anterior', 'compara %lugar% contra %lugar%', 'compara simi café contra simi combi',
    'contra el mes anterior', 'contra el año pasado', 'versus el año anterior', 'cuánto crecimos', 'cuánto crecimos este mes',
    'cuánto crecimos contra el año pasado', 'cuánto crecemos en porcentaje', 'cuánto creció colombia', 'cuánto creció %lugar%',
    'qué porcentaje de incremento tenemos', 'qué incremento tenemos este mes', 'estamos creciendo', 'cómo vamos contra el año pasado',
    'cómo vamos contra el mes pasado', 'cuál es la diferencia contra el mes anterior', 'compara todos los meses', 'versus el mes anterior',
    'versus el año pasado', 'vs el año anterior', 'contra el periodo anterior', 'comparado con el mes pasado',
  ],
  // cuotas, metas y su cumplimiento
  'datos.cuota': [
    ...x(PIDE_CORTO, ['la cuota', 'la meta', 'las cuotas del mes', 'las cuotas administrativas', 'las cuotas de este mes',
      'la cuota alcanzada', 'el cumplimiento de la meta', 'el cumplimiento de la cuota', 'las cuotas de fuerza de ventas',
      'la meta del mes', 'la meta anual', 'las cuotas alcanzadas por mes']),
    'en qué cuota vamos', 'qué cuota alcanzamos', 'qué cuota alcanzó méxico este mes', 'qué cuota se cumplió el mes anterior',
    'con qué cuota vamos a cerrar el mes', 'con qué cuota cerramos', 'cuánto nos falta para la meta', 'cuánto falta para la siguiente cuota',
    'cómo va la meta', 'cómo vamos con la meta', 'cómo vamos con la cuota', 'ya llegamos a la meta', 'llegamos a la cuota',
    'cuál es el cumplimiento', 'se cumplió la meta', 'se cumplieron las metas diarias', 'cuánto llevamos de la meta',
    'vamos a llegar a la cuota alta', 'en qué nivel de cuota vamos', 'se cumplió la meta diaria', 'se cumplieron las metas de estos días',
    'se han cumplido las metas del mes', 'cómo vamos con las metas diarias',
  ],
  // venta del año: real más estimada contra la meta anual
  'datos.anual': [
    ...x(PIDE_CORTO, ['la venta anual', 'la venta estimada del año', 'la venta anual y estimada', 'la proyección del año',
      'la venta anual de méxico', 'la venta anual de chile', 'la venta del año', 'la venta de todo el año', 'la venta de este año']),
    'cuánto vamos a vender este año', 'cuánto vamos a cerrar el año', 'cómo cerramos el año', 'cómo va el año',
    'qué proyección tenemos para el año', 'cuánto llevamos en el año', 'cuánto vendimos en el año', 'la venta del año contra la meta anual', 
    'la proyección anual de 2026', 'cuánto vamos a vender en todo 2026', 'cómo cerramos el año 2026', 'la venta estimada del año 2026',
  ],
  'datos.rentabilidad': [
    ...x(PIDE_CORTO, ['la rentabilidad', 'la rentabilidad del mes', 'la rentabilidad por división', 'la rentabilidad por dirección',
      'la rentabilidad por mes', 'la rentabilidad de %lugar%', 'la rentabilidad de la unidad %lugar%', 'el margen',
      'el margen de las cafeterías', 'el margen de %lugar%', 'la utilidad', 'la rentabilidad del periodo actual']),
    'cuánto ganamos', 'cuánto ganamos este mes', 'qué tan rentable es %lugar%', 'qué margen tiene %lugar%',
    'cuál es el producto que más ganancia deja', 'cuánto deja de ganancia %lugar%', 'qué unidades son más rentables',
  ],
  // tickets, notas y promedios por nota
  'datos.ticket': [
    ...x(PIDE_CORTO, ['el ticket promedio', 'el ticket promedio de méxico', 'el ticket promedio del café', 'el promedio por nota',
      'el promedio por nota de %lugar%', 'el número de tickets', 'los tickets del mes', 'los tickets de ayer', 'el número de notas',
      'el promedio de consultas por consultorio', 'el número de consultas de simipet']),
    'número de tickets', 'número de tickets por día', 'el número de tickets de hoy', 'cuántos tickets llevamos', 'cuántos tickets hubo ayer', 'cuántos tickets por día', 'cuántas notas llevamos',
    'cuánto compra cada cliente', 'de cuánto es el ticket promedio', 'cuántos clientes atendimos', 'cuántas consultas llevamos',
  ],
  // un producto: precio, existencias, ofertas, ficha
  'datos.producto': [
    'cuánto cuesta %lugar%', 'cuánto cuesta el paracetamol', 'cuánto cuestan tres piezas de amoxicilina', 'qué precio tiene %lugar%',
    'precio de %lugar%', 'precio del ibuprofeno', 'hay %lugar%', 'hay losartán', 'tenemos %lugar%', 'tenemos existencias de %lugar%',
    'cuántas piezas hay de %lugar%', 'el inventario de %lugar%', 'hay existencias de paracetamol', 'dame las ofertas de %lugar%',
    'qué ofertas hay de %lugar%', 'la ficha del producto %lugar%', 'dame la ficha del producto con clave %lugar%',
    'precio de venta de %lugar% por presentación', 'cuánto cuesta y hay existencias', 'qué presentaciones hay de %lugar%',
  ],
  // diagnósticos y casos (ExE)
  'datos.diagnosticos': [
    ...x(PIDE_CORTO, ['el top de diagnósticos', 'los diagnósticos más frecuentes', 'los diagnósticos de %lugar%',
      'los casos de %lugar%', 'los casos de faringitis', 'los diagnósticos por estado', 'los diagnósticos exe', 'las consultas exe',
      'el total de casos de enfermedades', 'el top cinco de diagnósticos de ciudad de méxico']),
    'cuántos casos hay de %lugar%', 'en qué estados hay más casos de %lugar%', 'cuántos casos de covid tenemos',
    'qué enfermedades hay más', 'cuál es el diagnóstico más común', 'cómo viene el diagnóstico de %lugar%',
    'cuántos casos de diarrea hay', 'diagnósticos más frecuentes por estado', 'dónde hay más casos de faringitis',
    'en qué estados se ven más casos', 'qué estados tienen más casos de %lugar%',
  ],
  // lo último, en gráfica (seguimiento)
  'datos.grafica': [
    'grafícalo', 'en gráfica', 'dámelo en gráfica', 'muéstramelo en gráfica', 'hazme una gráfica', 'hazme una gráfica de la venta',
    'ponlo en gráfica', 'en gráfica de barras', 'en gráfica de pastel', 'una gráfica de la venta por mes', 'una gráfica por estado',
    'dame el gráfico', 'quiero verlo en gráfica', 'hazme un gráfico de barras', 'la gráfica del comparativo', 'muéstrame la gráfica',
  ],
  // lo último, como archivo (seguimiento)
  'datos.exportar': [
    'en excel', 'dámelo en excel', 'genera un excel', 'genera el excel', 'pásalo a excel', 'expórtalo a excel', 'mándamelo en excel',
    'en csv', 'dámelo en csv', 'genera un csv', 'exporta la tabla', 'descárgalo', 'hazme un excel de la venta',
  ],
  // cambia una pieza de la pregunta anterior: otro periodo, otro país, otro negocio, otra medida
  'datos.refinar': [
    'del mes anterior', 'del mes pasado', 'de ayer', 'de hoy', 'del periodo anterior', 'del mes actual', 'de octubre', 'de septiembre',
    'y de colombia', 'solo de colombia', 'y de chile', 'y de méxico', 'solo de méxico', 'y de estados unidos', 'solo de franquicias', 
    'de chile', 'de méxico', 'de estados unidos', 'de simipet', 'del café', 'de franquicias', 'de %lugar%',
    'y de simipet', 'y del café', 'ahora de %lugar%', 'y de %lugar%', 'ahora sin méxico', 'en piezas', 'en pesos', 'en dólares',
    'ahora por estado', 'ahora por canal', 'ahora por producto', 'ahora por mes', 'por semana', 'con su porcentaje',
    'acumulado y proyectado', 'y el año pasado', 'y la de febrero', 'ahora el top diez', 'solo los primeros cinco',
  ],
};

/** Lo que NO es una consulta de datos y va al LLM: saludos, ayuda, procedimientos, preguntas de conocimiento. */
export const DATOS_NONE = [
  'hola', 'hola cómo estás', 'buenos días', 'hola doctor simi', 'gracias', 'qué día es hoy', 'intenta nuevamente', 'revisa otra vez',
  'sí', 'no contestaste', 'quién eres', 'cómo me llamo', 'me llamo ana y trabajo en la sucursal centro',
  'se calentó el refri de medicinas qué hago', 'a qué temperatura se guardan las insulinas', 'cuántos días tiene un cliente para devolver un producto',
  'puedo hacer una devolución con receta retenida', 'para qué sirve la luteína', 'cómo se toma la luteína', 'para qué se usa este medicamento',
  'quién ganó el partido de ayer', 'qué es importe proyectado', 'cómo estimaste esa venta', 'qué es el kpi de ticket promedio',
];

/**
 * Piezas de la consulta (entidades de opción de NLP.js): opción → formas dichas. understand() las devuelve en `datos`.
 * Los países (MX, CL, CO) y los estados ya son entidades del mapa (voice-nlu-train.js); aquí va lo propio de los datos.
 */
export const DATOS_ENTIDADES = {
  negocio: {
    SIMIPET: ['simipet', 'simi pet', 'simi pets'],
    SIMICAFE: ['simicafé', 'simicafe', 'simi café', 'simi cafe', 'café simi', 'cafe simi', 'el café', 'cafeterías', 'cafeteria'],
    SIMICOMBI: ['simicombi', 'simi combi', 'la combi'],
    SSS: ['sss', 'ese ese ese', 's s s', 'sistemas de salud', 'simi lab', 'similab'],
    SIMILANDIA: ['similandia', 'simi landia', 'similandias'],
    FRANQUICIAS: ['franquicias', 'franquicia'],
    SUCURSALES: ['sucursales'],
    RED_FRIA: ['red fría', 'red fria'],
    USA: ['estados unidos', 'usa', 'eua', 'e u a', 'u s a'],
    INTERNACIONAL: ['internacional', 'el extranjero'],
  },
  desglose: {
    estado: ['por estado', 'cada estado', 'por estados'],
    pais: ['por país', 'por pais', 'cada país', 'por países'],
    canal: ['por canal', 'cada canal', 'por canales'],
    division: ['por división', 'por division'],
    direccion: ['por dirección', 'por direccion'],
    linea: ['por línea', 'por linea'],
    familia: ['por familia'],
    unidad: ['por unidad', 'cada unidad', 'por farmacia', 'por cafetería', 'por sucursal'],
    producto: ['por producto', 'por presentación', 'por presentacion'],
    mes: ['por mes', 'por periodo', 'cada mes', 'mes a mes'],
    semana: ['por semana'],
    dia: ['por día', 'por dia', 'por día de la semana'],
    estudio: ['por estudio', 'por tipo de estudio', 'por subestudio'],
  },
  periodo: {
    hoy: ['hoy', 'el día de hoy'],
    ayer: ['ayer', 'al día de ayer'],
    mes_actual: ['este mes', 'del mes', 'mes actual', 'periodo actual', 'en curso'],
    mes_anterior: ['mes anterior', 'mes pasado', 'periodo anterior'],
    anio_actual: ['este año', 'del año', 'en el año', 'todo el año'],
    anio_anterior: ['año anterior', 'año pasado', 'año contra año'],
    enero: ['enero'], febrero: ['febrero'], marzo: ['marzo'], abril: ['abril'], mayo: ['mayo'], junio: ['junio'], julio: ['julio'],
    agosto: ['agosto'], septiembre: ['septiembre'], octubre: ['octubre'], noviembre: ['noviembre'], diciembre: ['diciembre'],
  },
  canal: {
    CVS: ['cvs', 'c v s'], SHOPIFY: ['shopify'], AMAZON: ['amazon'], EVENTO: ['evento', 'eventos'],
  },
  medida: {
    proyectada: ['proyectada', 'proyección', 'proyeccion', 'proyectado'],
    acumulada: ['acumulada', 'acumulado', 'real al corte'],
    piezas: ['piezas', 'en piezas', 'unidades vendidas'],
    dolares: ['dólares', 'dolares', 'usd'],
    porcentaje: ['porcentaje', 'por ciento'],
  },
};

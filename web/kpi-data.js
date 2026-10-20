// kpi-data.js: datos ILUSTRATIVOS para la demo de KPI y el resumen. No provienen de ningun sistema real.
export const PERIOD = 'Octubre 2026';

// delta: variacion vs. mes anterior (%, o puntos en NPS); good = 'up' o 'down' (en tiempo de respuesta bajar es bueno)
export const KPIS = [
  { id: 'ventas', label: 'Ventas', icon: 'ti ti-cash', value: 48.7, prefix: '$', suffix: ' M', dec: 1, delta: 12.4, good: 'up',
    series: [31, 33, 32, 36, 38, 37, 41, 43, 42, 46, 47, 48.7], words: ['ventas', 'ingresos', 'dinero', 'facturacion', 'revenue'],
    say: 'Las ventas del mes suben doce punto cuatro por ciento y llegan a cuarenta y ocho punto siete millones de pesos.' },
  { id: 'clientes', label: 'Clientes activos', icon: 'ti ti-users', value: 12840, dec: 0, delta: 6.1, good: 'up',
    series: [10.9, 11.1, 11.4, 11.6, 11.9, 12.0, 12.1, 12.3, 12.4, 12.6, 12.7, 12.84], words: ['cliente', 'usuarios', 'cuentas', 'base'],
    say: 'Tenemos doce mil ochocientos cuarenta clientes activos, seis por ciento más que el mes pasado.' },
  { id: 'nps', label: 'NPS', icon: 'ti ti-mood-smile', value: 68, dec: 0, suffix: ' pts', delta: 4, good: 'up', deltaUnit: ' pts',
    series: [58, 59, 61, 60, 62, 63, 64, 65, 65, 66, 67, 68], words: ['nps', 'satisfaccion', 'recomendacion', 'lealtad', 'experiencia'],
    say: 'El NPS está en sesenta y ocho puntos, cuatro más que el mes anterior. Los clientes nos recomiendan más.' },
  { id: 'conversion', label: 'Conversión', icon: 'ti ti-target-arrow', value: 3.8, dec: 1, suffix: '%', delta: 0.6, good: 'up', deltaUnit: ' pp',
    series: [2.9, 3.0, 3.1, 3.0, 3.2, 3.3, 3.4, 3.4, 3.5, 3.6, 3.7, 3.8], words: ['conversion', 'convertir', 'embudo', 'funnel'],
    say: 'La conversión llega a tres punto ocho por ciento, seis décimas más que antes.' },
  { id: 'tiempo', label: 'Tiempo de respuesta', icon: 'ti ti-bolt', value: 2.4, dec: 1, suffix: ' min', delta: -18, good: 'down',
    series: [3.8, 3.7, 3.5, 3.4, 3.3, 3.1, 3.0, 2.9, 2.8, 2.7, 2.5, 2.4], words: ['tiempo', 'respuesta', 'rapidez', 'velocidad', 'sla', 'atencion'],
    say: 'Respondemos en dos punto cuatro minutos en promedio, dieciocho por ciento más rápido.' },
  { id: 'tickets', label: 'Tickets resueltos', icon: 'ti ti-ticket', value: 94.2, dec: 1, suffix: '%', delta: 2.3, good: 'up',
    series: [88, 89, 89.5, 90, 91, 91.5, 92, 92.6, 93, 93.4, 93.8, 94.2], words: ['ticket', 'soporte', 'incidencias', 'resueltos', 'casos'],
    say: 'Resolvemos el noventa y cuatro por ciento de los tickets en el primer contacto.' },
];

// ventas por region (millones de pesos)
export const REGIONS = [
  { name: 'CDMX', v: 14.2, d: 15 }, { name: 'Nuevo León', v: 9.8, d: 11 }, { name: 'Jalisco', v: 7.9, d: 9 },
  { name: 'Estado de México', v: 6.1, d: 8 }, { name: 'Baja California', v: 4.3, d: 14 }, { name: 'Yucatán', v: 3.4, d: 19 }, { name: 'Puebla', v: 3.0, d: 5 },
];

export const REPORT = {
  title: 'Resumen ejecutivo',
  lead: 'Octubre cierra como el mejor mes del año: crecemos en ventas, clientes y satisfacción al mismo tiempo, y respondemos más rápido que nunca. El impulso viene del centro y del norte del país, con Yucatán como la región de mayor aceleración.',
  findings: [
    ['Ventas de $48.7 M', 'suben 12.4% frente a septiembre; CDMX y Nuevo León aportan casi la mitad del total.'],
    ['NPS de 68 puntos', 'récord del año (+4), impulsado por la mejora en tiempos de atención.'],
    ['Conversión de 3.8%', 'sube 0.6 pp tras simplificar el proceso de alta en línea.'],
    ['Respuesta en 2.4 min', '18% más rápida; el 94.2% de los tickets se resuelve en el primer contacto.'],
  ],
  risks: [
    ['Concentración regional', 'CDMX y Nuevo León suman el 49% de las ventas; una desaceleración ahí pesaría en el total.', 'Medio'],
    ['Capacidad de soporte', 'el volumen crece más rápido que el equipo; el tiempo de respuesta podría revertirse en noviembre.', 'Alto'],
    ['Estacionalidad', 'el cierre de año eleva la demanda y el costo de adquisición.', 'Bajo'],
  ],
  actions: [
    'Reforzar el equipo de soporte con 6 agentes antes del 15 de noviembre.',
    'Replicar en Yucatán y Puebla la campaña que funcionó en el norte.',
    'Automatizar con Simi las 10 consultas más frecuentes para liberar tiempo al equipo.',
    'Lanzar una encuesta corta posterior al contacto para sostener el NPS.',
  ],
  next: [
    ['Contratación de soporte', 'Operaciones', '15 nov'],
    ['Campaña Yucatán y Puebla', 'Mercadotecnia', '22 nov'],
    ['Piloto de respuestas con Simi', 'Tecnología', '30 nov'],
    ['Revisión de metas de cierre de año', 'Dirección', '5 dic'],
  ],
};

export function fmt(k, v = k.value) {
  const n = v.toLocaleString('es-MX', { minimumFractionDigits: k.dec, maximumFractionDigits: k.dec });
  return (k.prefix || '') + n + (k.suffix || '');
}
export const fmtDelta = (k) => {
  const d = k.delta, unit = k.deltaUnit || '%';
  return (d > 0 ? '+' : '') + d.toLocaleString('es-MX') + unit;
};
// una variacion es buena si va en el sentido que conviene al KPI
export const isGood = (k) => (k.good === 'up') === (k.delta > 0);

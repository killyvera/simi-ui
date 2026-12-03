// voice-nlu-corpus.js: frases de entrenamiento del control del mapa por voz (voice-nlu.js). Solo datos: para enseñarle a Simi
// una forma nueva de pedir algo, se agrega aquí la frase a su intención; no hay que tocar el código.
// Los nombres concretos (Jalisco, la unidad 206, un contacto…) NO van en las frases: se escriben con un comodín (%lugar%), y
// voice-nlu.js sustituye cada comodín por nombres reales de los datos al entrenar. Lo que se diga después del verbo se busca en
// el índice del buscador del mapa (map-buscador.js), que tolera errores de escritura y de dictado.

/** Intención → frases de ejemplo (español de México). %lugar% = un estado, una ciudad o un país. */
export const INTENTS = {
  // un lugar cualquiera: estado, municipio, ciudad o país (se decide con lo que se encuentre)
  'mapa.mostrar': [
    'muéstrame %lugar%', 'muestra %lugar%', 'enséñame %lugar%', 'llévame a %lugar%', 've a %lugar%', 'vamos a %lugar%',
    'quiero ver %lugar%', 'abre %lugar%', 'busca %lugar%', 'dónde está %lugar%', 'pon %lugar%', 'mira %lugar%',
    'vete a %lugar%', 'vámonos a %lugar%', 'ubica %lugar%', 'acércate a %lugar%', 'ponme %lugar%', 'llévame al estado de %lugar%',
    'muéstrame el estado de %lugar%', 've al estado de %lugar%', 'muéstrame la ciudad de %lugar%', 'muéstrame el municipio de %lugar%',
    // Chile (regiones) y Colombia (departamentos), y los países
    'muéstrame la región de %lugar%', 'muéstrame la región del %lugar%', 've a la región de %lugar%', 'llévame a la región de %lugar%',
    'muéstrame el departamento de %lugar%', 've al departamento de %lugar%', 'llévame al departamento de %lugar%',
    'muéstrame el país %lugar%', 'cámbiate a %lugar%', 'cambia a %lugar%', 'pásate a %lugar%',
    // el tipo de lugar dicho: "ciudad X" o "estado X" es un lugar aunque X también sea el nombre de una unidad
    'ciudad %lugar%', 'la ciudad %lugar%', 'en la ciudad %lugar%', 'municipio %lugar%', 'el municipio %lugar%', 'alcaldía %lugar%',
    'estado %lugar%', 'el estado %lugar%', 'en el estado %lugar%', 'entidad %lugar%', 'la entidad %lugar%',
  ],
  // una farmacia (unidad) por su clave o su nombre
  'mapa.unidad': [
    'muéstrame la unidad %lugar%', 'abre la unidad %lugar%', 'llévame a la unidad %lugar%', 'busca la unidad %lugar%',
    'muéstrame la farmacia %lugar%', 'abre la farmacia %lugar%', 'dónde está la farmacia %lugar%', 'llévame a la farmacia %lugar%',
    'muéstrame la sucursal %lugar%', 'abre la sucursal %lugar%', 've a la sucursal %lugar%', 'busca la sucursal %lugar%',
    'quiero ver la unidad %lugar%', 'la unidad número %lugar%', 'farmacia número %lugar%', 'sucursal %lugar%',
    // un nombre con número y sin palabra de unidad: "insurgentes 1" es la unidad 1 de ese nombre
    '%lugar% 1', '%lugar% 2', '%lugar% 3', '%lugar% 5', '%lugar% 7', '%lugar% 10', 'unidad %lugar%', 'farmacia %lugar%',
  ],
  // las unidades de una razón social, juntas
  'mapa.agrupar_razon': [
    'agrupa por razón social %lugar%', 'unidades de la razón social %lugar%', 'muéstrame la razón social %lugar%',
    'farmacias de la razón social %lugar%', 'agrupa las unidades de la razón social %lugar%', 'filtra por razón social %lugar%',
    'razón social %lugar%', 'las sucursales de la razón social %lugar%', 'qué unidades tiene la razón social %lugar%',
    'muéstrame la empresa %lugar%', 'unidades de la empresa %lugar%',
  ],
  // las unidades de un contacto (franquiciatario), juntas
  'mapa.agrupar_contacto': [
    'agrupa por contacto %lugar%', 'unidades del contacto %lugar%', 'muéstrame el contacto %lugar%', 'farmacias del contacto %lugar%',
    'agrupa las unidades del contacto %lugar%', 'filtra por contacto %lugar%', 'contacto %lugar%', 'qué unidades tiene el contacto %lugar%',
    'las farmacias del franquiciatario %lugar%', 'unidades del franquiciatario %lugar%', 'muéstrame al dueño %lugar%',
    'las sucursales de %lugar% como contacto',
  ],
  // volver a ver todo el país enfocado
  'mapa.pais': [
    'regresa al país', 'vuelve al país', 'muéstrame todo el país', 'vista general', 'todo el país', 'regresa al inicio del mapa',
    'quita la selección', 'vista completa', 'regresa a la vista general', 'sal del estado', 'ver todo', 'muéstrame todo',
    'deselecciona', 'limpia el mapa', 'vuelve a la vista de país',
  ],
  // cierra el buscador del mapa y con él su filtro (las unidades filtradas)
  'mapa.cerrar_buscador': [
    'cierra el buscador', 'quita el buscador', 'cierra la búsqueda', 'quita la búsqueda', 'quita el filtro', 'quita los filtros',
    'limpia la búsqueda', 'borra la búsqueda', 'ya no filtres', 'cancela la búsqueda', 'cierra el filtro', 'sin filtro',
  ],
  'mapa.acercar': [
    'acércate', 'acerca', 'más cerca', 'haz zoom', 'zoom in', 'acerca el mapa', 'aumenta el zoom', 'amplía', 'amplía el mapa',
    'acércate más', 'un poco más cerca',
  ],
  'mapa.alejar': [
    'aléjate', 'aleja', 'más lejos', 'zoom out', 'aleja el mapa', 'reduce el zoom', 'aléjate más', 'un poco más lejos', 'quita zoom',
  ],
  'mapa.encuadrar': [
    'centra el mapa', 'centra', 'encuadra', 'reencuadra', 'acomoda la vista', 'centra la vista', 'ajusta la vista', 'recentra',
  ],
  'mapa.abrir': [
    'abre el mapa', 'muéstrame el mapa', 'quiero ver el mapa', 'enséñame el mapa', 'pon el mapa', 'abre el globo', 'el mapa',
    'abre el mapa de ventas',
  ],
  'mapa.cerrar': [
    'cierra el mapa', 'quita el mapa', 'sal del mapa', 'cierra el globo', 'ya no quiero ver el mapa', 'esconde el mapa',
    'regresa al inicio', 'oculta el mapa', 'cerrar el mapa', 'cerrar mapa', 'deja de mostrar el mapa', 'ya no muestres el mapa',
  ],
  // lo que no es un comando del mapa: sigue al chat como siempre
  None: [
    // las consultas de datos (venta, cuota, top…) tienen sus propias intenciones datos.*: voice-nlu-datos.js
    'qué hora es', 'cómo estás', 'hola simi', 'cuéntame un chiste', 'gracias',
    'qué es el kpi de ticket promedio', 'quién eres', 'dame un resumen', 'qué estrategias recomiendas',
    'explícame el reporte', 'buenos días',
  ],
};

/** Apodos y formas habladas de los estados (la clave es el nombre como viene en entidades.geojson). */
export const ESTADO_ALIAS = {
  'ESTADO DE MEXICO': ['edomex', 'edo mex', 'estado de méxico', 'méxico estado', 'el estado de méxico'],
  'CIUDAD DE MEXICO': ['cdmx', 'ciudad de méxico', 'df', 'de efe', 'distrito federal', 'la capital', 'chilangolandia'],
  'NUEVO LEON': ['nl', 'nuevo león', 'monterrey nuevo león'],
  'SAN LUIS POTOSI': ['slp', 'san luis potosí', 'san luis'],
  'BAJA CALIFORNIA': ['bc', 'baja california norte', 'baja'],
  'BAJA CALIFORNIA SUR': ['bcs', 'baja sur'],
  'QUINTANA ROO': ['qroo', 'q roo', 'quintana'],
  'QUERETARO': ['querétaro', 'qro'],
  'MICHOACAN': ['michoacán', 'mich'],
  'YUCATAN': ['yucatán', 'yuca'],
  'VERACRUZ': ['veracruz de ignacio de la llave'],   // sin "ver": "quiero ver monterrey" se volvía Veracruz
  'COAHUILA': ['coah', 'coahuila de zaragoza'],
  'AGUASCALIENTES': ['ags', 'aguas'],
  'GUANAJUATO': ['gto'],
  'TAMAULIPAS': ['tamps'],
  'CHIHUAHUA': ['chih'],
  'RM SANTIAGO': ['santiago', 'región metropolitana', 'santiago de chile'],
  'V DE VALPARAISO': ['valparaíso', 'valparaiso'],
  'VIII BIOBIO': ['biobío', 'bío bío'],
  'IX LA ARAUCANIA': ['araucanía', 'la araucanía'],
  'XVI DE ÑUBLE': ['ñuble', 'nuble'],
  'XV ARICA Y P': ['arica', 'arica y parinacota'],
  'VI DE OHIGGINS': ["o'higgins", 'ohiggins'],
  'BOGOTA': ['bogotá'],
  'BOYACÁ': ['boyaca'],
};

/** Países (iso de paises.json) y cómo se dicen. */
export const PAIS_ALIAS = {
  MX: ['méxico', 'mexico', 'la república', 'república mexicana', 'todo méxico'],
  CL: ['chile'],
  CO: ['colombia'],
};

/** Palabras que no son parte del nombre buscado: se quitan antes de buscar lo que queda en el índice del mapa. */
export const FILLER = [
  'simi', 'doctor simi', 'dr simi', 'oye', 'por favor', 'porfa', 'porfavor', 'ahora', 'este', 'esta',
  'muéstrame', 'muestrame', 'muestra', 'enséñame', 'enseñame', 'llévame', 'llevame', 'lleva', 've', 'vete', 'vamos', 'vámonos', 'vamonos',
  'quiero', 'ver', 'abre', 'abrir', 'busca', 'buscar', 'búscame', 'buscame', 'dónde', 'donde', 'está', 'esta', 'pon', 'ponme', 'mira',
  'ubica', 'acércate', 'acercate', 'agrupa', 'agrúpame', 'filtra', 'qué', 'que', 'tiene', 'cuáles', 'cuales', 'son',
  'a', 'al', 'el', 'la', 'los', 'las', 'de', 'del', 'en', 'por', 'con', 'mi', 'me', 'y', 'como',
  'unidad', 'unidades', 'farmacia', 'farmacias', 'sucursal', 'sucursales', 'número', 'numero', 'clave',
  'razón', 'razon', 'social', 'empresa', 'contacto', 'franquiciatario', 'dueño', 'dueno',
  'estado', 'municipio', 'ciudad', 'país', 'pais', 'mapa', 'región', 'region', 'departamento', 'provincia', 'comuna', 'alcaldía', 'alcaldia',
  'drogueria', 'droguería', 'droguerias', 'tienda', 'la', 'número',
];

// ---------------------------------------------------------------- léxico hablado (voice-lexicon.js)
// Cómo se DICEN los nombres de los datos. voice-lexicon.js arma con esto las formas habladas de cada razón social, contacto,
// unidad, ciudad y municipio. Para corregir un nombre que Simi no entiende, se agrega aquí su forma; no hay que tocar el código.

/** Estado abreviado al final del nombre de una unidad ("74229-MERIDA 81, YUC"). Solo se expande en esa posición. */
export const ESTADO_ABREV = {
  AGS: 'aguascalientes', BC: 'baja california', BCS: 'baja california sur', CMP: 'campeche', CHS: 'chiapas', CHI: 'chihuahua',
  COA: 'coahuila', COL: 'colima', DGO: 'durango', GTO: 'guanajuato', GRO: 'guerrero', HGO: 'hidalgo', JAL: 'jalisco',
  MEX: 'estado de mexico', MCH: 'michoacan', MICH: 'michoacan', MOR: 'morelos', NAY: 'nayarit', NL: 'nuevo leon', OAX: 'oaxaca',
  PUE: 'puebla', QRO: 'queretaro', QR: 'quintana roo', SLP: 'san luis potosi', SIN: 'sinaloa', SON: 'sonora', TAB: 'tabasco',
  TMS: 'tamaulipas', TLX: 'tlaxcala', VER: 'veracruz', YUC: 'yucatan', ZAC: 'zacatecas', CDMX: 'ciudad de mexico',
  'G.A.M.': 'gustavo a madero', GAM: 'gustavo a madero', NEZA: 'nezahualcoyotl', 'B.C.': 'baja california', 'N.L.': 'nuevo leon',
  'S.L.P.': 'san luis potosi',
};

/** Abreviaturas en cualquier parte de un nombre (con su punto, como vienen en los datos) → cómo se dicen. */
export const ABREVIATURAS = {
  'g.a.m.': 'gustavo a madero', 'a. obregon': 'alvaro obregon', 'v. carranza': 'venustiano carranza', 'b.j.': 'benito juarez',
  'cd.': 'ciudad', 'av.': 'avenida', 'sta.': 'santa', 'sto.': 'santo', 'gral.': 'general', 'prof.': 'profesor', 'dr.': 'doctor',
  'clzd.': 'calzada', 'hda.': 'hacienda', 'secc.': 'seccion', '2da.': 'segunda', '1ra.': 'primera', '3ra.': 'tercera',
  'pte.': 'poniente', 'ote.': 'oriente', 'nte.': 'norte', 'u.h.': 'unidad habitacional', 'u.h': 'unidad habitacional',
  'ma.': 'maria', 'fco.': 'francisco', 'sta': 'santa', 'cd': 'ciudad', 'h&h': 'hache y hache', 'ver.': 'veracruz',
  'mex.': 'mexico', 'mich.': 'michoacan', 'hgo.': 'hidalgo', 'n.l.': 'nuevo leon', 's.l.p.': 'san luis potosi', 'b.c.': 'baja california',
};

/** Palabras extranjeras (o escritas a la inglesa) → como las escribe el dictado en español. */
export const EXTRANJERAS = {
  pharma: 'farma', mall: 'mol', business: 'bisnes', murphy: 'morfi', kennedy: 'kenedi', jimmy: 'yimi', nelly: 'neli', ammy: 'ami',
  mery: 'meri', freddy: 'fredi', fredy: 'fredi', jenny: 'yeni', nancy: 'nansi', cynthia: 'sintia', jackeline: 'yaquelin',
  jonathan: 'yonatan', sanity: 'saniti', hank: 'jank', erick: 'erik', martha: 'marta', esther: 'ester', mathias: 'matias',
  elizabeth: 'elisabet', lizbeth: 'lisbet', yessenia: 'yesenia', vanessa: 'vanesa', rossana: 'rosana', karla: 'carla',
  erika: 'erica', mark: 'marc', franklin: 'franklin', aidee: 'aide', center: 'center', plaza: 'plaza', store: 'stor',
};

/** Formas extra a mano para nombres concretos (nombre como viene en los datos → cómo lo dice la gente). */
export const ALIAS_NOMBRES = {
  'FARMACIAS SIHAMO, S.A. DE C.V.': ['si amo'],
  'FARMACIAS DEL DR. SIMI': ['doctor simi'],
};

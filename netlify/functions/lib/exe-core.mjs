// Núcleo EXE (diagnósticos de consultas_exe y vistas v_diagnosticos_*): arma en el servidor el SQL que antes armaba el
// navegador en exeEstadoModal.js / exeDataPreload.js / helpers.js (ExeMvHelpers) y lo manda al webhook /exe de n8n.
// El navegador NUNCA manda SQL: manda { q: '<nombre>', params: {...} }; aquí se valida cada parámetro contra una lista
// blanca estricta y se construye el texto con los mismos FROM, columnas, GROUP BY, ORDER BY y LIMIT que el legado.
// Sin dependencias: solo fetch (Node 18+).
//
// Alcance: con params.estado = un estado → "uno" (exeModalState.estadoScope = 'uno'); sin estado → "todo el país",
// que en SQL es `exe_estado_key(estadoinegi) IN (<los 32 estados>)` como buildExePaisGeoFilter del legado.
//
// MV vs raw: cada consulta aplica la misma regla del legado (canUseExeMv*). Se puede forzar con params.source
// ('mv' | 'raw'); forzar desactiva los respaldos. Si la consulta usó la MV y falla o viene vacía (según el caso),
// runExeQuery repite con la variante raw igual que el legado (EXE_QUERIES[nombre].fallbacks).
// La MV solo vale para el periodo materializado más reciente (config.mvLatestPeriodo / config.mvPeriodos); si no vienen
// en config, runExeQuery los descubre una vez (MAX de v_diagnosticos_por_estado + exe_periodos_disponibles) y los cachea.
//
// Parámetros comunes: periodo (YYYYMM entero), estado (uno de ESTADOS_MX), municipio, diagnostico, term, sexo
// (HOMBRE|MUJER|INTERSEXUAL), rango_edad (0-17|18-25|26-35|36-50|50+), limit, source, pais, tratamiento, modo.
//
// Consulta                    params (* = obligatorio)                                   columnas                                         MV / raw
// periodosCatalogo            estado                                                     periodo                                          catálogo exe_periodos_disponibles / exe_periodos_por_estado
// periodosMvMax               estado                                                     periodo                                          MAX(periodo) de v_diagnosticos_por_estado
// periodosLista               estado                                                     periodo                                          raw consultas_exe (o tabla agregada si config lo activa)
// maxPeriodo                  estado                                                     periodo                                          raw
// diagnosticosList            estado, periodo, source                                    diagnostico, casos, [municipios_afectados], periodo  MV (estado o nacional) → raw si falla o vacía
// diagnosticosSearch          term*, estado, periodo, source                             diagnostico, casos, [municipios_afectados]       MV → raw si falla
// diagnosticosCatalog         periodo*, estado                                           diagnostico, casos, [municipios_afectados]       solo MV (null si no aplica)
// diagnosticosPreloadEstado   estado*, periodo, source                                   diagnostico, casos, periodo, [municipios_afectados]  MV (allowlist) → raw si falla
// diagnosticosPreloadTodos    periodo, source                                            rows (json_agg: estado_key, diagnostico, casos, periodo)  solo MV (null si no aplica)
// estadosVirality             diagnostico*, periodo, sexo, rango_edad, source            estadoinegi, casos                               MV → raw si falla o vacía (siempre país)
// estadosPerfil               diagnostico*, estado, periodo, sexo, rango_edad, limit, source  estadoinegi, total                          MV perfil / raw, sin respaldo
// municipios                  estado*, diagnostico*, periodo, sexo, rango_edad, limit(5), source  municipio_key, municipioinegi, total   MV → raw si vacía
// municipiosMap               estado*, diagnostico*, periodo, sexo, rango_edad, source   municipio_key, municipioinegi, total (+ shape_id, municipio_label, geometry con config.mapaMunicipiosDb)  MV → raw si vacía
// detalleDiagnostico          diagnostico*, estado, periodo, source                      total_casos + (MV) municipios_afectados | (raw) total_unidades  MV → raw si falla
// detalleUnidades             diagnostico*, estado, periodo, source                      total_unidades (raw además total_casos)          MV → raw si falla
// tratamientos                diagnostico*, estado, periodo, source                      tratamiento, casos                               MV → raw si falla
// ventasProductoPrincipal     tratamiento*, periodo*, pais                               importe, piezas, skus                            ventas_productos (null si el tratamiento no se puede leer)
// edades                      diagnostico*, estado, periodo, sexo, source                rango_edad, total                                MV perfil → raw si falla
// sexo                        diagnostico*, estado, periodo, rango_edad, source          sexopaciente, total                              MV perfil → raw si falla
// perfilSexoEdad              diagnostico*, estado, periodo, sexo, rango_edad, source    sexopaciente, rango_edad, total                  solo MV (null → usar edades + sexo)
// casosFiltrados              diagnostico*, estado, periodo, sexo, rango_edad, source    total_casos                                      MV perfil / raw, sin respaldo
// incidenciasUnidad           diagnostico*, estado, periodo, sexo, rango_edad, municipio, source  cveunidad, total                     MV (estado, sin municipio) → raw si falla o vacía
// incidenciasCpUnidad         diagnostico*, estado, periodo, sexo, rango_edad, municipio, modo, source  codigo_postal, cveunidad, total  MV → raw si falla o vacía; modo 'heatmap' = raw del mapa de calor
// incidenciasCp               diagnostico*, estado, periodo, sexo, rango_edad, municipio  codigo_postal, total, lat, lng                raw; null si consultas_exe no tiene coordenadas
// diagHeatmap                 diagnostico*, estado, periodo, sexo, rango_edad, municipio  codigo_postal, total, lat, lng                raw; null si consultas_exe no tiene coordenadas

export const EXE_WEBHOOK_URL_DEV = 'https://containern8nappdev.ashysky-b62e797e.southcentralus.azurecontainerapps.io/webhook/exe';

// Los 32 estados tal como los nombra la capa de estados del legado (JSON_Edo.json, Pais = MEXICO), en el orden de
// getEstadosListForPais (localeCompare 'es'); ese orden se respeta en el IN (...) del filtro país.
export const ESTADOS_MX = [
    'AGUASCALIENTES', 'BAJA CALIFORNIA', 'BAJA CALIFORNIA SUR', 'CAMPECHE', 'CHIAPAS', 'CHIHUAHUA',
    'CIUDAD DE MEXICO', 'COAHUILA', 'COLIMA', 'DURANGO', 'ESTADO DE MEXICO', 'GUANAJUATO', 'GUERRERO', 'HIDALGO',
    'JALISCO', 'MICHOACAN', 'MORELOS', 'NAYARIT', 'NUEVO LEON', 'OAXACA', 'PUEBLA', 'QUERETARO', 'QUINTANA ROO',
    'SAN LUIS POTOSI', 'SINALOA', 'SONORA', 'TABASCO', 'TAMAULIPAS', 'TLAXCALA', 'VERACRUZ', 'YUCATAN', 'ZACATECAS'
];
// valores reales de sexopaciente (DOC_VISTAS_MV_FRONT.md §1); el UI filtra con la etiqueta de la fila
export const SEXOS = ['HOMBRE', 'MUJER', 'INTERSEXUAL'];
// EXE_RANGOS_EDAD del legado
export const RANGOS_EDAD = ['0-17', '18-25', '26-35', '36-50', '50+'];
export const PAISES = ['MEXICO', 'COLOMBIA', 'CHILE'];

// Banderas de DigitalRoom_MapaDev.html (window.EXE_*); se sobreescriben con el objeto config.
export const EXE_DEFAULT_CONFIG = Object.freeze({
    useMvAnalytics: true,            // EXE_USE_MV_ANALYTICS
    useDbEstadoKeyFn: true,          // EXE_USE_DB_ESTADO_KEY_FN
    useDbMuniNormalizeFn: false,     // EXE_USE_DB_MUNI_NORMALIZE_FN
    listDataSource: 'raw',           // EXE_LIST_DATA_SOURCE
    enableAggregateTables: false,    // EXE_ENABLE_AGGREGATE_TABLES
    mvAvailable: false,              // EXE_MV_AVAILABLE (mv_exe_casos_municipio)
    mapaMunicipiosDb: false,         // EXE_MAPA_MUNICIPIOS_DB
    incidenciaCpSql: null,           // EXE_INCIDENCIA_CP_SQL (SQL de confianza, solo del servidor)
    incidenciaLatSql: null,          // EXE_INCIDENCIA_LAT_SQL
    incidenciaLngSql: null,          // EXE_INCIDENCIA_LNG_SQL
    consultasExeHasCoords: null,     // EXE_CONSULTAS_EXE_HAS_COORDS (true | false | null = no definido)
    mvPeriodos: null,                // allowlist de periodos MV (ExeMvHelpers.getPeriodosAllowlist)
    mvLatestPeriodo: null,           // periodo materializado (ExeMvHelpers.getLatestPeriodo)
    mvAllPeriodsMaterialized: false, // EXE_MV_ALL_PERIODS_MATERIALIZED
    mvUnavailable: false,            // ExeMvHelpers.isUnavailable()
    now: null                        // Date fija para pruebas (periodo calendario)
});

export function resolveExeConfig(config) {
    return Object.assign({}, EXE_DEFAULT_CONFIG, config || {});
}

// ---------------------------------------------------------------------------------------------------------------
// utilidades portadas tal cual
// ---------------------------------------------------------------------------------------------------------------

export function escapeSqlLiteral(value) {
    return String(value || '').replace(/'/g, "''");
}

export function normalizeEstadoKey(name) {
    return String(name || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .trim()
        .replace(/\s+/g, ' ');
}

// ExeGeoBoundaries.normalizeMunicipioKey (la que usa el navegador cuando el mapa está cargado)
export function normalizeMunicipioKey(name) {
    return normalizeEstadoKey(name)
        .replace(/,.*$/, '')
        .replace(/\s+MUNICIPIO$/i, '')
        .replace(/\s+MPIO\.?$/i, '')
        .replace(/\./g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizePaisKey(pais) {
    return String(pais || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
}

/** Periodo calendario actual YYYYMM, en hora de México (el navegador del legado vivía ahí). */
export function getCalendarioPeriodoActual(config) {
    const now = (config && config.now) ? new Date(config.now) : new Date();
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' })
        .formatToParts(now);
    const y = Number(parts.find((p) => p.type === 'year').value);
    const m = Number(parts.find((p) => p.type === 'month').value);
    return y * 100 + m;
}

// ---------------------------------------------------------------------------------------------------------------
// validación de parámetros (lista blanca por consulta)
// ---------------------------------------------------------------------------------------------------------------

const ESTADO_BY_KEY = new Map(ESTADOS_MX.map((e) => [normalizeEstadoKey(e), e]));
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
const MUNICIPIO_RE = /^[\p{L}\p{M}0-9 .,'()\-]{1,120}$/u;
const LIMIT_MAX = 500;

function badParam(key, why) {
    return key + ': ' + why;
}

const PARAM_RULES = {
    periodo(v) {
        const n = typeof v === 'string' && /^\d{6}$/.test(v.trim()) ? Number(v.trim()) : v;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 200001 || n > 209912 || n % 100 < 1 || n % 100 > 12) {
            return { error: 'periodo inválido (YYYYMM)' };
        }
        return { value: n };
    },
    estado(v) {
        if (typeof v !== 'string' || v.length > 60 || CONTROL_RE.test(v)) return { error: 'estado inválido' };
        const canon = ESTADO_BY_KEY.get(normalizeEstadoKey(v));
        return canon ? { value: canon } : { error: 'estado desconocido' };
    },
    municipio(v) {
        // el guion se admite (Tlaquepaque-...), pero no "--": ningún nombre real lo lleva
        if (typeof v !== 'string' || !MUNICIPIO_RE.test(v) || !v.trim() || v.includes('--')) return { error: 'municipio inválido' };
        return { value: v.trim() };
    },
    diagnostico(v) {
        if (typeof v !== 'string' || !v.trim() || v.length > 200 || CONTROL_RE.test(v)) return { error: 'diagnostico inválido' };
        return { value: v };
    },
    tratamiento(v) {
        if (typeof v !== 'string' || !v.trim() || v.length > 200 || CONTROL_RE.test(v)) return { error: 'tratamiento inválido' };
        return { value: v };
    },
    term(v) {
        if (typeof v !== 'string' || CONTROL_RE.test(v)) return { error: 'term inválido' };
        const t = v.trim();
        if (t.length < 2 || t.length > 60) return { error: 'term debe tener 2-60 caracteres' };
        return { value: t };
    },
    sexo(v) {
        const s = typeof v === 'string' ? normalizeEstadoKey(v) : '';
        return SEXOS.includes(s) ? { value: s } : { error: 'sexo inválido' };
    },
    rango_edad(v) {
        const s = typeof v === 'string' ? v.trim() : '';
        return RANGOS_EDAD.includes(s) ? { value: s } : { error: 'rango_edad inválido' };
    },
    limit(v) {
        const n = typeof v === 'string' && /^\d{1,4}$/.test(v) ? Number(v) : v;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > LIMIT_MAX) return { error: 'limit fuera de rango (1-' + LIMIT_MAX + ')' };
        return { value: n };
    },
    source(v) {
        return v === 'mv' || v === 'raw' ? { value: v } : { error: "source debe ser 'mv' o 'raw'" };
    },
    pais(v) {
        const s = typeof v === 'string' ? normalizePaisKey(v) : '';
        return PAISES.includes(s) ? { value: s } : { error: 'pais inválido' };
    },
    modo(v) {
        return v === 'heatmap' ? { value: v } : { error: "modo solo admite 'heatmap'" };
    }
};

// ---------------------------------------------------------------------------------------------------------------
// fragmentos SQL comunes (estado, país, periodo, municipio, filtros demográficos)
// ---------------------------------------------------------------------------------------------------------------

function buildExeTranslateSql(sqlExpr) {
    const from = 'ÁÉÍÓÚ' +
        'ÀÈÌÒÙ' +
        'ÄËÏÖÜ' +
        'ÑÂÊÎÔÛÃÕÇ';
    return "translate(" + sqlExpr + ", '" + from + "', 'AEIOUAEIOUAEIOUNAEIOUAOC')";
}

/** Clave estatal en SQL: public.exe_estado_key (índices) o translate(upper(trim())) si la función está apagada. */
function buildExeEstadoKeySql(columnName, c) {
    const col = columnName || 'estadoinegi';
    if (typeof c.useDbEstadoKeyFn === 'boolean' && !c.useDbEstadoKeyFn) {
        return buildExeTranslateSql('upper(trim(' + col + '))');
    }
    return 'public.exe_estado_key(' + col + ')';
}

function buildExeEstadoMatchCond(estadoNombre, columnName, c) {
    const estadoKey = normalizeEstadoKey(estadoNombre);
    if (!estadoKey) return '1=0';
    return buildExeEstadoKeySql(columnName, c) + " = '" + escapeSqlLiteral(estadoKey) + "'";
}

/** Todo el país: IN con los 32 estados (viralidad y alcance nacional). */
function buildExePaisGeoFilter(c) {
    const inParts = ESTADOS_MX.map((e) => "'" + escapeSqlLiteral(normalizeEstadoKey(e)) + "'");
    const cond = buildExeEstadoKeySql('estadoinegi', c) + ' IN (' + inParts.join(',') + ')';
    return { where: cond, periodo: '(SELECT MAX(periodo) FROM public.consultas_exe WHERE ' + cond + ')' };
}

function buildExeGeoFilter(estadoNombre, c) {
    if (estadoNombre) {
        const cond = buildExeEstadoMatchCond(estadoNombre, 'estadoinegi', c);
        return { where: cond, periodo: '(SELECT MAX(periodo) FROM public.consultas_exe WHERE ' + cond + ')' };
    }
    return buildExePaisGeoFilter(c);
}

function validPeriodo(periodo) {
    const per = Number(periodo);
    return !isNaN(per) && per > 0 ? per : null;
}

function resolvePeriodoSql(estadoNombre, periodo, c) {
    const per = validPeriodo(periodo);
    if (per) return String(per);
    return '(SELECT MAX(periodo) FROM public.consultas_exe WHERE ' + buildExeGeoFilter(estadoNombre, c).where + ')';
}

// --- periodos MV (ExeMvHelpers) ---

function getMvAllowlist(c) {
    if (Array.isArray(c.mvPeriodos) && c.mvPeriodos.length) {
        return c.mvPeriodos.map(Number).filter((p) => !isNaN(p) && p > 0);
    }
    const latest = Number(c.mvLatestPeriodo);
    return latest > 0 ? [latest] : [];
}

function getMvLatest(c) {
    const latest = Number(c.mvLatestPeriodo);
    if (latest > 0) return latest;
    const list = getMvAllowlist(c);
    return list.length ? Math.max(...list) : null;
}

/** canUseExeMvForPeriodo: MV encendida, periodo en allowlist y materializado (= el más reciente). */
export function canUseExeMvForPeriodo(periodo, config) {
    const c = resolveExeConfig(config);
    if (c.useMvAnalytics !== true || c.mvUnavailable) return false;
    const p = Number(periodo);
    if (isNaN(p) || p <= 0) return false;
    if (getMvAllowlist(c).indexOf(p) < 0) return false;
    if (c.mvAllPeriodsMaterialized === true) return true;
    const latest = getMvLatest(c);
    return latest ? p === latest : true;
}

/** ExeMvHelpers.canUseForPreload: solo allowlist (sin exigir el periodo materializado). */
function canUseMvPreload(periodo, c) {
    if (c.useMvAnalytics !== true || c.mvUnavailable) return false;
    const p = Number(periodo);
    if (isNaN(p) || p <= 0) return false;
    const list = getMvAllowlist(c);
    if (!list.length) {
        const latest = getMvLatest(c);
        return latest != null && p === latest;
    }
    return list.indexOf(p) >= 0;
}

function resolveMvPeriodoSql(periodo, c) {
    const per = validPeriodo(periodo);
    if (per) return String(per);
    const latest = getMvLatest(c);
    if (latest) return String(latest);
    const allowed = getMvAllowlist(c);
    return allowed.length ? String(allowed[0]) : String(getCalendarioPeriodoActual(c));
}

/** ExeMvHelpers.resolveDefaultPeriodo() sin preferido (lo usa el preload). */
function resolvePreloadPeriodo(c) {
    if (c.useMvAnalytics === true && !c.mvUnavailable) {
        const latest = getMvLatest(c);
        if (latest) return latest;
    }
    return getCalendarioPeriodoActual(c);
}

// reglas de elección MV del legado (estado presente = scope 'uno')
const mvRules = {
    estado: (p, c) => !!p.estado && canUseExeMvForPeriodo(p.periodo, c),           // canUseExeMvAnalytics
    nacional: (p, c) => !p.estado && canUseExeMvForPeriodo(p.periodo, c),          // canUseExeMvAnalyticsNacional
    perfil: (p, c) => canUseExeMvForPeriodo(p.periodo, c),                         // canUseExeMvPerfilDemografico
    virality: (p, c) => canUseExeMvForPeriodo(p.periodo, c),                       // canUseExeMvViralityMap
    incidencias: (p, c) => !!p.estado && canUseExeMvForPeriodo(p.periodo, c) &&    // canUseExeMvIncidencias
        !shouldUseRawIncidenciasForSelectedMunicipio(p.estado, p.municipio)
};

// --- filtros demográficos ---

function buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad) {
    let sql = '';
    if (filtroSexo) sql += " AND UPPER(TRIM(sexopaciente)) = UPPER(TRIM('" + escapeSqlLiteral(filtroSexo) + "'))";
    if (filtroEdad) sql += " AND rango_edad = '" + escapeSqlLiteral(filtroEdad) + "'";
    return sql;
}

function buildEdadWhereSql(rangoEdad) {
    if (!rangoEdad) return '';
    const base = ' AND fechanacimientopaciente IS NOT NULL AND EXTRACT(YEAR FROM AGE(CURRENT_DATE, fechanacimientopaciente))::int';
    switch (rangoEdad) {
        case '0-17': return base + ' BETWEEN 0 AND 17';
        case '18-25': return base + ' BETWEEN 18 AND 25';
        case '26-35': return base + ' BETWEEN 26 AND 35';
        case '36-50': return base + ' BETWEEN 36 AND 50';
        case '50+': return base + ' >= 51';
        default: return '';
    }
}

function buildFiltrosExtraWhere(filtroSexo, filtroEdad) {
    let sql = '';
    if (filtroSexo) sql += " AND UPPER(TRIM(sexopaciente)) = UPPER(TRIM('" + escapeSqlLiteral(filtroSexo) + "'))";
    return sql + buildEdadWhereSql(filtroEdad);
}

// --- municipios ---

function buildExeMuniBasePartSql(columnName) {
    const col = columnName || 'municipioinegi';
    const splitUpper = 'upper(trim(regexp_replace(split_part(COALESCE(' + col + "::text, ''), ',', 1), " +
        "'\\.', '', 'g')))";
    return buildExeTranslateSql(splitUpper);
}

function shouldUseInlineMuniKeySql(preferInline, c) {
    if (preferInline === true) return true;
    return typeof c.useDbMuniNormalizeFn === 'boolean' && !c.useDbMuniNormalizeFn;
}

function buildMuniKeySqlExpr(columnName, preferInline, c) {
    const col = columnName || 'municipioinegi';
    if (shouldUseInlineMuniKeySql(preferInline, c)) return buildExeMuniBasePartSql(col);
    return 'public.exe_normalize_muni(' + col + '::text)';
}

/** Homónimo: el municipio se llama igual que su estado (p. ej. Puebla, Puebla). */
export function isMuniHomonymOfEstado(municipioNombre, estadoNombre) {
    if (!municipioNombre || !estadoNombre) return false;
    return normalizeEstadoKey(municipioNombre) === normalizeEstadoKey(estadoNombre);
}

function shouldUseRawIncidenciasForSelectedMunicipio(estado, municipio) {
    if (!municipio || !estado) return false;
    return !isMuniHomonymOfEstado(municipio, estado);
}

/**
 * Filtro por municipio seleccionado. El legado resolvía la clave contra las filas del mapa ya cargadas
 * (resolveMunicipioSqlKey); aquí se usa la clave normalizada del nombre, que es su valor por omisión.
 */
function buildMunicipioSeleccionadoWhere(estadoNombre, municipioNombre, c) {
    if (!municipioNombre || !estadoNombre) return '';
    if (isMuniHomonymOfEstado(municipioNombre, estadoNombre)) return '';
    const muniKey = normalizeMunicipioKey(municipioNombre);
    if (!muniKey) return '';
    return ' AND ' + buildMuniKeySqlExpr('municipioinegi', undefined, c) + " = '" + escapeSqlLiteral(muniKey) + "'";
}

// ---------------------------------------------------------------------------------------------------------------
// constructores portados (mismos nombres que en el legado; parámetros explícitos en lugar de exeModalState/window)
// ---------------------------------------------------------------------------------------------------------------

// --- periodos ---

function buildPeriodosCatalogQuery(estado, c) {
    if (estado) {
        return "SELECT periodo FROM public.exe_periodos_por_estado" +
            " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
            " ORDER BY periodo DESC" +
            " LIMIT 36";
    }
    return "SELECT periodo FROM public.exe_periodos_disponibles" +
        " ORDER BY periodo DESC" +
        " LIMIT 36";
}

function buildPeriodosCatalogMvMaxQuery(estado, c) {
    if (estado) {
        return 'SELECT MAX(periodo)::bigint AS periodo' +
            ' FROM public.v_diagnosticos_por_estado' +
            ' WHERE ' + buildExeEstadoMatchCond(estado, 'estadoinegi', c);
    }
    return 'SELECT MAX(periodo)::bigint AS periodo FROM public.v_diagnosticos_por_estado';
}

/** getExeListDataSource: solo tablas agregadas propias, apagadas por omisión. */
function getExeListDataSource(c) {
    if (c.enableAggregateTables !== true) return 'raw';
    if (typeof c.listDataSource === 'string') {
        if (c.listDataSource === 'mv' && c.mvAvailable === true) return 'mv';
        if (c.listDataSource === 'casos') return 'casos';
        return 'raw';
    }
    return 'raw';
}

function getExeAggregateTable(source) {
    if (source === 'mv') return 'public.mv_exe_casos_municipio';
    if (source === 'casos') return 'public.exe_casos_municipio';
    return 'public.consultas_exe';
}

function buildExeAggregateGeoFilter(estado, aggregateTable) {
    let cond;
    if (estado) {
        cond = "estado_key = '" + escapeSqlLiteral(String(estado).trim().toUpperCase()) + "'";
    } else {
        const inParts = ESTADOS_MX.map((e) => "'" + escapeSqlLiteral(String(e).trim().toUpperCase()) + "'");
        cond = 'estado_key IN (' + inParts.join(',') + ')';
    }
    return { where: cond, periodo: '(SELECT MAX(periodo) FROM ' + aggregateTable + ' WHERE ' + cond + ')' };
}

function buildPeriodosListQuery(estado, source, c) {
    if (source === 'mv' || source === 'casos') {
        const aggTable = getExeAggregateTable(source);
        const geoAgg = buildExeAggregateGeoFilter(estado, aggTable);
        return "SELECT DISTINCT periodo" +
            " FROM " + aggTable +
            " WHERE " + geoAgg.where +
            " ORDER BY periodo DESC" +
            " LIMIT 36";
    }
    const geo = buildExeGeoFilter(estado, c);
    const table = 'public.consultas_exe';
    return "SELECT DISTINCT periodo" +
        " FROM " + table +
        " WHERE " + geo.where +
        "   AND periodo >= (" +
        "     SELECT MAX(periodo) - 100 FROM " + table +
        "     WHERE " + geo.where +
        "   )" +
        " ORDER BY periodo DESC" +
        " LIMIT 36";
}

function buildMaxPeriodoQuery(estado, c) {
    return "SELECT MAX(periodo) AS periodo" +
        " FROM public.consultas_exe" +
        " WHERE " + buildExeGeoFilter(estado, c).where;
}

// --- lista / búsqueda / catálogo de diagnósticos ---

function buildDiagnosticosListQuery(estado, periodo, c) {
    // fetchDiagnosticosListFromRaw siempre pide source 'raw'
    const geo = buildExeGeoFilter(estado, c);
    const per = validPeriodo(periodo);
    const periodoSql = per ? String(per) : geo.periodo;
    return "SELECT" +
        "  diagnostico," +
        "  SUM(ocurrencias)::bigint AS casos," +
        "  MAX(periodo) AS periodo" +
        " FROM public.consultas_exe" +
        " WHERE " + geo.where +
        "   AND periodo = " + periodoSql +
        " GROUP BY diagnostico" +
        " ORDER BY casos DESC" +
        " LIMIT 250";
}

function buildDiagnosticosListMvQuery(estado, periodo, c) {
    return "SELECT diagnostico, total_consultas::bigint AS casos," +
        " municipios_afectados, periodo" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        " ORDER BY total_consultas DESC" +
        " LIMIT 250";
}

function buildDiagnosticosListNacionalMvQuery(periodo, c) {
    return "SELECT diagnostico, SUM(total_consultas)::bigint AS casos," +
        " MAX(periodo) AS periodo" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE periodo = " + resolveMvPeriodoSql(periodo, c) +
        " GROUP BY diagnostico" +
        " ORDER BY SUM(total_consultas) DESC" +
        " LIMIT 250";
}

/**
 * Filtro de búsqueda de diagnóstico. Desvío intencional del legado (ILIKE simple): sin acentos de los dos lados, así
 * "infección" encuentra "INFECCION" y "niño" sigue encontrando "NIÑO" (la Ñ se compara como N en ambos).
 */
export function likeTerm(term) {
    const plain = String(term || '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const termSql = escapeSqlLiteral(plain);
    return termSql ? ' AND ' + buildExeTranslateSql('UPPER(diagnostico)') + " LIKE '%" + termSql + "%'" : '';
}

function buildDiagnosticosSearchQuery(estado, periodo, term, c) {
    const geo = buildExeGeoFilter(estado, c);
    let per = Number(periodo);
    if (isNaN(per)) per = 0;
    return "SELECT diagnostico, SUM(ocurrencias)::bigint AS casos" +
        " FROM public.consultas_exe" +
        " WHERE " + geo.where +
        "   AND periodo = " + per +
        likeTerm(term) +
        " GROUP BY diagnostico" +
        " ORDER BY casos DESC" +
        " LIMIT 40";
}

function buildDiagnosticosSearchMvQuery(estado, periodo, term, c) {
    return "SELECT diagnostico, total_consultas::bigint AS casos, municipios_afectados" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        likeTerm(term) +
        " ORDER BY total_consultas DESC" +
        " LIMIT 40";
}

function buildDiagnosticosSearchNacionalMvQuery(periodo, term, c) {
    return "SELECT diagnostico, SUM(total_consultas)::bigint AS casos" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE periodo = " + resolveMvPeriodoSql(periodo, c) +
        likeTerm(term) +
        " GROUP BY diagnostico" +
        " ORDER BY SUM(total_consultas) DESC" +
        " LIMIT 40";
}

const DIAG_CATALOG_LIMIT = 800;

function buildDiagnosticosCatalogMvQuery(estado, periodo, c) {
    return "SELECT diagnostico, total_consultas::bigint AS casos, municipios_afectados" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        " ORDER BY total_consultas DESC" +
        " LIMIT " + DIAG_CATALOG_LIMIT;
}

function buildDiagnosticosCatalogNacionalMvQuery(periodo, c) {
    return "SELECT diagnostico, SUM(total_consultas)::bigint AS casos" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE periodo = " + resolveMvPeriodoSql(periodo, c) +
        " GROUP BY diagnostico" +
        " ORDER BY SUM(total_consultas) DESC" +
        " LIMIT " + DIAG_CATALOG_LIMIT;
}

// --- precarga (exeDataPreload.js) ---

const TOP_N_ESTADO = 120;

function buildDiagnosticosEstadoRawQuery(estado, periodo, c) {
    const cond = buildExeEstadoMatchCond(estado, 'estadoinegi', c);
    const per = validPeriodo(periodo);
    const periodoSql = per ? String(per) : "(SELECT MAX(periodo) FROM public.consultas_exe WHERE " + cond + ")";
    return "SELECT diagnostico, SUM(ocurrencias)::bigint AS casos, MAX(periodo) AS periodo" +
        " FROM public.consultas_exe" +
        " WHERE " + cond +
        "   AND periodo = " + periodoSql +
        " GROUP BY diagnostico" +
        " ORDER BY casos DESC" +
        " LIMIT " + TOP_N_ESTADO;
}

function buildDiagnosticosEstadoMvQuery(estado, periodo, c) {
    const per = validPeriodo(periodo);
    const periodoSql = per ? String(per) : String(resolvePreloadPeriodo(c));
    return "SELECT diagnostico, total_consultas::bigint AS casos, periodo, municipios_afectados" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + periodoSql +
        " ORDER BY total_consultas DESC" +
        " LIMIT " + TOP_N_ESTADO;
}

function buildDiagnosticosTodosEstadosMvQuery(periodo, c) {
    const per = validPeriodo(periodo);
    const periodoSql = per ? String(per) : String(resolvePreloadPeriodo(c));
    const keySql = buildExeEstadoKeySql('estadoinegi', c);
    return "SELECT COALESCE(json_agg(x), '[]'::json) AS rows FROM (" +
        " SELECT " + keySql + " AS estado_key, diagnostico," +
        " total_consultas::bigint AS casos, periodo" +
        " FROM (" +
        "  SELECT estadoinegi, diagnostico, total_consultas, periodo," +
        "   ROW_NUMBER() OVER (PARTITION BY " + keySql +
        " ORDER BY total_consultas DESC) AS rn" +
        "  FROM public.v_diagnosticos_por_estado" +
        "  WHERE periodo = " + periodoSql +
        " ) t WHERE rn <= " + TOP_N_ESTADO +
        ") x";
}

// --- viralidad por estados (siempre escala país) ---

function buildEstadosViralityMvQuery(periodo, diagnostico, filtroSexo, filtroEdad, c) {
    const diag = escapeSqlLiteral(diagnostico);
    const perSql = resolveMvPeriodoSql(periodo, c);
    const geo = buildExePaisGeoFilter(c);
    if (filtroSexo || filtroEdad) {
        return "SELECT estadoinegi, SUM(total_consultas)::bigint AS casos" +
            " FROM public.v_diagnosticos_por_sexo_edad" +
            " WHERE " + geo.where +
            "   AND periodo = " + perSql +
            "   AND diagnostico = '" + diag + "'" +
            buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad) +
            " GROUP BY estadoinegi" +
            " ORDER BY casos DESC";
    }
    return "SELECT estadoinegi, total_consultas::bigint AS casos" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE " + geo.where +
        "   AND periodo = " + perSql +
        "   AND diagnostico = '" + diag + "'" +
        " ORDER BY total_consultas DESC";
}

function buildEstadosViralityRawQuery(periodo, diagnostico, filtroSexo, filtroEdad, c) {
    const diag = escapeSqlLiteral(diagnostico);
    const per = validPeriodo(periodo);
    const periodoSql = per
        ? String(per)
        : "(SELECT MAX(periodo) FROM public.consultas_exe WHERE diagnostico = '" + diag + "')";
    const geo = buildExePaisGeoFilter(c);
    const scopeSql = geo.where && geo.where !== '1=0' ? geo.where + ' AND ' : '';
    return "SELECT estadoinegi, SUM(ocurrencias)::bigint AS casos" +
        " FROM public.consultas_exe" +
        " WHERE " + scopeSql +
        " periodo = " + periodoSql +
        "   AND diagnostico = '" + diag + "'" +
        buildFiltrosExtraWhere(filtroSexo, filtroEdad) +
        " GROUP BY estadoinegi" +
        " ORDER BY casos DESC";
}

// --- perfil demográfico ---

const EDAD_CASE_SQL =
    "  CASE" +
    "    WHEN edad BETWEEN 0 AND 17 THEN '0-17'" +
    "    WHEN edad BETWEEN 18 AND 25 THEN '18-25'" +
    "    WHEN edad BETWEEN 26 AND 35 THEN '26-35'" +
    "    WHEN edad BETWEEN 36 AND 50 THEN '36-50'" +
    "    ELSE '50+'" +
    "  END AS rango_edad,";

function buildEstadosPerfilMvQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, limit, c) {
    const geo = buildExeGeoFilter(estado, c);
    const diag = escapeSqlLiteral(diagnostico);
    const perSql = resolveMvPeriodoSql(periodo, c);
    let sql;
    if (filtroSexo || filtroEdad) {
        sql = "SELECT estadoinegi, SUM(total_consultas)::bigint AS total" +
            " FROM public.v_diagnosticos_por_sexo_edad" +
            " WHERE " + geo.where +
            "   AND periodo = " + perSql +
            "   AND diagnostico = '" + diag + "'" +
            buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad) +
            "   AND estadoinegi IS NOT NULL AND TRIM(estadoinegi) <> ''" +
            " GROUP BY estadoinegi" +
            " ORDER BY total DESC";
    } else {
        sql = "SELECT estadoinegi, total_consultas::bigint AS total" +
            " FROM public.v_diagnosticos_por_estado" +
            " WHERE " + geo.where +
            "   AND periodo = " + perSql +
            "   AND diagnostico = '" + diag + "'" +
            "   AND estadoinegi IS NOT NULL AND TRIM(estadoinegi) <> ''" +
            " ORDER BY total_consultas DESC";
    }
    if (limit != null && limit > 0) sql += " LIMIT " + Number(limit);
    return sql;
}

function buildEstadosPerfilRawQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, limit, c) {
    const geo = buildExeGeoFilter(estado, c);
    let sql = "SELECT estadoinegi, SUM(ocurrencias)::bigint AS total" +
        " FROM public.consultas_exe" +
        " WHERE " + geo.where +
        "   AND periodo = " + resolvePeriodoSql(estado, periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildFiltrosExtraWhere(filtroSexo, filtroEdad) +
        "   AND estadoinegi IS NOT NULL AND TRIM(estadoinegi) <> ''" +
        " GROUP BY estadoinegi" +
        " ORDER BY total DESC";
    if (limit != null && limit > 0) sql += " LIMIT " + Number(limit);
    return sql;
}

function buildEdadesMvQuery(estado, periodo, diagnostico, filtroSexoCruzado, c) {
    return "SELECT rango_edad, SUM(total_consultas)::bigint AS total" +
        " FROM public.v_diagnosticos_por_sexo_edad" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildExeMvFiltroDemograficoWhere(filtroSexoCruzado, null) +
        "   AND rango_edad <> 'Sin dato'" +
        " GROUP BY rango_edad" +
        " ORDER BY rango_edad";
}

function buildEdadesRawQuery(estado, periodo, diagnostico, filtroSexoCruzado, c) {
    const cruceSexo = filtroSexoCruzado ? buildFiltrosExtraWhere(filtroSexoCruzado, null) : '';
    return "SELECT" +
        EDAD_CASE_SQL +
        "  SUM(ocurrencias)::bigint AS total" +
        " FROM (" +
        "  SELECT EXTRACT(YEAR FROM AGE(CURRENT_DATE, fechanacimientopaciente))::int AS edad," +
        "         ocurrencias" +
        "  FROM public.consultas_exe" +
        "  WHERE fechanacimientopaciente IS NOT NULL" +
        "    AND " + buildExeGeoFilter(estado, c).where +
        "    AND periodo = " + resolvePeriodoSql(estado, periodo, c) +
        "    AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        cruceSexo +
        ") t" +
        " GROUP BY 1" +
        " ORDER BY 1";
}

function buildSexoMvQuery(estado, periodo, diagnostico, filtroEdadCruzado, c) {
    return "SELECT sexopaciente, SUM(total_consultas)::bigint AS total" +
        " FROM public.v_diagnosticos_por_sexo_edad" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildExeMvFiltroDemograficoWhere(null, filtroEdadCruzado) +
        "   AND sexopaciente IS NOT NULL AND TRIM(sexopaciente) <> ''" +
        " GROUP BY sexopaciente" +
        " ORDER BY total DESC";
}

function buildSexoRawQuery(estado, periodo, diagnostico, filtroEdadCruzado, c) {
    const cruceEdad = filtroEdadCruzado ? buildFiltrosExtraWhere(null, filtroEdadCruzado) : '';
    return "SELECT sexopaciente, SUM(ocurrencias)::bigint AS total" +
        " FROM public.consultas_exe" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + resolvePeriodoSql(estado, periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        cruceEdad +
        "   AND sexopaciente IS NOT NULL AND TRIM(sexopaciente) <> ''" +
        " GROUP BY sexopaciente" +
        " ORDER BY total DESC";
}

function buildPerfilSexoEdadMvQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, c) {
    return "SELECT sexopaciente, rango_edad, total_consultas::bigint AS total" +
        " FROM public.v_diagnosticos_por_sexo_edad" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad) +
        "   AND rango_edad <> 'Sin dato'" +
        " ORDER BY rango_edad, sexopaciente";
}

function buildCasosFiltradosMvQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, c) {
    return 'SELECT SUM(total_consultas)::bigint AS total_casos' +
        ' FROM public.v_diagnosticos_por_sexo_edad' +
        ' WHERE ' + buildExeGeoFilter(estado, c).where +
        '   AND periodo = ' + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad);
}

function buildCasosFiltradosRawQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, c) {
    return "SELECT SUM(ocurrencias)::bigint AS total_casos" +
        " FROM public.consultas_exe" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + resolvePeriodoSql(estado, periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildFiltrosExtraWhere(filtroSexo, filtroEdad);
}

// --- municipios ---

function buildMunicipiosMapRawQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, limit, preferInline, c) {
    let sql =
        'SELECT ' + buildMuniKeySqlExpr('municipioinegi', preferInline, c) + ' AS municipio_key, ' +
        'MAX(municipioinegi) AS municipioinegi, SUM(ocurrencias)::bigint AS total' +
        ' FROM public.consultas_exe' +
        ' WHERE ' + buildExeGeoFilter(estado, c).where +
        '   AND periodo = ' + resolvePeriodoSql(estado, periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildFiltrosExtraWhere(filtroSexo, filtroEdad) +
        "   AND municipioinegi IS NOT NULL AND TRIM(municipioinegi) <> ''" +
        ' GROUP BY 1' +
        ' ORDER BY total DESC';
    if (limit != null && limit > 0) sql += ' LIMIT ' + Number(limit);
    return sql;
}

function buildMunicipiosMapMvQuery(estado, periodo, diagnostico, filtroSexo, filtroEdad, limit, preferInline, c) {
    let sql =
        'SELECT ' + buildMuniKeySqlExpr('municipioinegi', preferInline, c) + ' AS municipio_key, ' +
        'MAX(municipioinegi) AS municipioinegi, SUM(total_consultas)::bigint AS total' +
        ' FROM public.v_diagnosticos_por_municipio' +
        ' WHERE ' + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        '   AND periodo = ' + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad) +
        "   AND municipioinegi IS NOT NULL AND TRIM(municipioinegi) <> ''" +
        ' GROUP BY 1' +
        ' ORDER BY total DESC';
    if (limit != null && limit > 0) sql += ' LIMIT ' + Number(limit);
    return sql;
}

function buildMunicipiosCasosSubquery(estadoConsultasKey, periodo, estado, diag, filtros, c) {
    return 'SELECT ' + buildMuniKeySqlExpr('municipioinegi', undefined, c) + ' AS municipio_key, ' +
        'SUM(ocurrencias)::bigint AS total, MAX(municipioinegi) AS municipioinegi ' +
        'FROM public.consultas_exe ' +
        'WHERE ' + buildExeEstadoKeySql('estadoinegi', c) + ' = ' + estadoConsultasKey + ' ' +
        '  AND periodo = ' + resolvePeriodoSql(estado, periodo, c) + " AND diagnostico = '" + diag + "'" +
        (filtros || '') +
        "  AND municipioinegi IS NOT NULL AND TRIM(municipioinegi) <> '' " +
        'GROUP BY 1';
}

function buildMunicipiosCasosSubqueryMv(estado, periodo, diag, filtroSexo, filtroEdad, c) {
    return 'SELECT ' + buildMuniKeySqlExpr('municipioinegi', undefined, c) + ' AS municipio_key, ' +
        'SUM(total_consultas)::bigint AS total, MAX(municipioinegi) AS municipioinegi ' +
        'FROM public.v_diagnosticos_por_municipio ' +
        'WHERE ' + buildExeEstadoMatchCond(estado, 'estadoinegi', c) + ' ' +
        '  AND periodo = ' + resolveMvPeriodoSql(periodo, c) + " AND diagnostico = '" + diag + "'" +
        buildExeMvFiltroDemograficoWhere(filtroSexo, filtroEdad) +
        "  AND municipioinegi IS NOT NULL AND TRIM(municipioinegi) <> '' " +
        'GROUP BY 1';
}

/** PostGIS (EXE_MAPA_MUNICIPIOS_DB): geometría de exe_municipio_geo + casos por municipio. */
function buildMunicipiosMapDbQuery(estadoNombre, periodo, diagnostico, filtroSexo, filtroEdad, useMv, c) {
    const estado = escapeSqlLiteral(String(estadoNombre || '').trim().toUpperCase());
    const diag = escapeSqlLiteral(diagnostico);
    const filtros = buildFiltrosExtraWhere(filtroSexo, filtroEdad);
    const estadoGeoWhere =
        "(g.estado_key = '" + estado + "' OR EXISTS (" +
        "SELECT 1 FROM public.exe_estado_alias a " +
        "WHERE a.estado_key_geo = g.estado_key AND a.estado_key_sql = '" + estado + "'))";
    const estadoConsultasKey =
        "COALESCE((SELECT a.estado_key_sql FROM public.exe_estado_alias a " +
        "WHERE a.estado_key_geo = '" + estado + "' LIMIT 1), '" + estado + "')";
    const casosSub = useMv
        ? buildMunicipiosCasosSubqueryMv(estadoNombre, periodo, diag, filtroSexo, filtroEdad, c)
        : buildMunicipiosCasosSubquery(estadoConsultasKey, periodo, estadoNombre, diag, filtros, c);
    return 'SELECT g.shape_id, g.municipio_key, g.municipio_label, ' +
        'COALESCE(g.municipio_inegi, c.municipioinegi) AS municipioinegi, ' +
        'COALESCE(c.total, 0)::bigint AS total, ' +
        'g.geometry_json AS geometry ' +
        'FROM public.exe_municipio_geo g ' +
        'LEFT JOIN (' + casosSub + ') c ON (' +
        'c.municipio_key = g.municipio_key OR ' +
        'c.municipio_key = ' + buildMuniKeySqlExpr('g.municipio_inegi', undefined, c) +
        ') ' +
        'WHERE ' + estadoGeoWhere + ' ' +
        'ORDER BY total DESC, g.municipio_label ASC';
}

// --- detalle, tratamientos y ventas ---

function buildDetalleDiagnosticoQuery(estado, periodo, diagnostico, c) {
    let per = Number(periodo);
    if (isNaN(per)) per = 0;
    return "SELECT" +
        "  SUM(ocurrencias)::bigint AS total_casos," +
        "  COUNT(DISTINCT cveunidad)::bigint AS total_unidades" +
        " FROM public.consultas_exe" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + per +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'";
}

function buildDetalleDiagnosticoMvQuery(estado, periodo, diagnostico, c) {
    return "SELECT total_consultas::bigint AS total_casos, municipios_afectados" +
        " FROM public.v_diagnosticos_por_estado" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'";
}

function buildDetalleUnidadesMvQuery(estado, periodo, diagnostico, c) {
    return "SELECT COUNT(DISTINCT cveunidad)::bigint AS total_unidades" +
        " FROM public.v_diagnosticos_por_unidad_cp" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        "   AND cveunidad IS NOT NULL AND TRIM(cveunidad::text) <> ''";
}

function buildTratamientosMvQuery(estado, periodo, diagnostico, c) {
    return "SELECT tratamiento, SUM(total_consultas)::bigint AS casos" +
        " FROM public.v_tratamientos" +
        " WHERE " + buildExeEstadoMatchCond(estado, 'estadoinegi', c) +
        "   AND periodo = " + resolveMvPeriodoSql(periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        " GROUP BY tratamiento" +
        " ORDER BY casos DESC" +
        " LIMIT 8";
}

function buildTratamientosQuery(estado, periodo, diagnostico, c) {
    let per = Number(periodo);
    if (isNaN(per)) per = 0;
    return "SELECT tratamiento, SUM(ocurrencias)::bigint AS casos" +
        " FROM public.consultas_exe" +
        " WHERE " + buildExeGeoFilter(estado, c).where +
        "   AND periodo = " + per +
        "   AND diagnostico = '" + escapeSqlLiteral(diagnostico) + "'" +
        " GROUP BY tratamiento" +
        " ORDER BY casos DESC" +
        " LIMIT 8";
}

/** Sufijos de forma farmacéutica en consultas_exe.tratamiento (más largos primero). */
const EXE_TRATAMIENTO_FORMA_SUFFIXES = [
    'SOLUCION INYECTABLE', 'SOLUCION OFTALMICA', 'SOLUCION', 'SUSPENSION', 'COMPRIMIDOS', 'CAPSULAS',
    'TABLETAS', 'JARABE', 'CREMA', 'GEL', 'OVULOS', 'SUPOSITORIOS'
];

function ventasPaisCodeFromActivo(paisActivo) {
    const k = normalizePaisKey(paisActivo);
    if (k.indexOf('COL') >= 0) return 'COL';
    if (k.indexOf('CHL') >= 0 || k.indexOf('CHI') >= 0) return 'CHL';
    return 'MEX';
}

export function parseTratamientoParaVenta(tratamiento) {
    const raw = String(tratamiento || '').trim().toUpperCase();
    if (!raw || raw === 'DESCONOCIDA') return null;
    let forma = '';
    let principio = raw;
    EXE_TRATAMIENTO_FORMA_SUFFIXES.some((suffix) => {
        if (principio.length <= suffix.length) return false;
        if (principio.slice(-suffix.length) !== suffix) return false;
        forma = suffix;
        principio = principio.slice(0, -suffix.length).trim();
        return true;
    });
    if (!forma) {
        const parts = principio.split(/\s+/);
        forma = parts.pop() || '';
        principio = parts.join(' ').trim();
    }
    if (!principio) return null;
    return { principio, forma };
}

export function buildFormaProductoSql(forma) {
    const f = String(forma || '').trim().toUpperCase();
    if (!f) return '1=1';
    if (f.indexOf('CAPSUL') >= 0) {
        return "(upper(vp.producto) LIKE '%CAP%' OR upper(coalesce(vp.presentacion,'')) LIKE '%CAPSUL%')";
    }
    if (f.indexOf('TABLET') >= 0 || f.indexOf('COMPRIMID') >= 0) {
        return "(upper(vp.producto) LIKE '%TAB%' OR upper(vp.producto) LIKE '%COMP%' OR upper(coalesce(vp.presentacion,'')) LIKE '%TABLET%' OR upper(coalesce(vp.presentacion,'')) LIKE '%COMPRIMID%')";
    }
    if (f.indexOf('SUSP') >= 0) {
        return "(upper(vp.producto) LIKE '%SUSP%' OR upper(coalesce(vp.presentacion,'')) LIKE '%SUSP%')";
    }
    if (f.indexOf('INYECT') >= 0 || f.indexOf('INY') >= 0) {
        return "(upper(vp.producto) LIKE '%INY%' OR upper(vp.producto) LIKE '%INYECT%')";
    }
    if (f.indexOf('JARAB') >= 0) return "upper(vp.producto) LIKE '%JARAB%'";
    if (f.indexOf('CREMA') >= 0) {
        return "(upper(vp.producto) LIKE '%CREMA%' OR upper(coalesce(vp.presentacion,'')) LIKE '%CREMA%')";
    }
    if (f.indexOf('GEL') >= 0) return "upper(vp.producto) LIKE '%GEL%'";
    return "upper(vp.producto) LIKE '%" + escapeSqlLiteral(f.slice(0, 6)) + "%'";
}

export function buildPrincipioProductoSql(principio) {
    const p = String(principio || '').trim().toUpperCase();
    if (!p) return '1=0';
    if (p.indexOf('/') >= 0) {
        return p.split('/').map((segment) => {
            const seg = segment.trim();
            if (!seg) return '';
            const token = seg.indexOf('CLAVULANICO') >= 0 ? 'CLAVUL'
                : seg.indexOf('ACIDO') >= 0 && seg.indexOf('CLAVUL') >= 0 ? 'CLAVUL'
                    : seg.split(/\s+/)[0];
            return "upper(vp.producto) LIKE '%" + escapeSqlLiteral(token) + "%'";
        }).filter(Boolean).join(' AND ');
    }
    return "upper(vp.producto) LIKE '" + escapeSqlLiteral(p.split(/\s+/)[0]) + "%'";
}

function buildVentasProductoPrincipalQuery(tratamiento, periodo, paisActivo) {
    const parsed = parseTratamientoParaVenta(tratamiento);
    if (!parsed) return null;
    const per = validPeriodo(periodo);
    if (!per) return null;
    const pais = escapeSqlLiteral(ventasPaisCodeFromActivo(paisActivo));
    return "SELECT SUM(vp.impproy::numeric) AS importe," +
        " SUM(vp.pzaproy::numeric) AS piezas," +
        " COUNT(DISTINCT vp.cveproducto)::bigint AS skus" +
        " FROM public.ventas_productos vp" +
        " WHERE vp.periodo = " + per +
        " AND vp.pais = '" + pais + "'" +
        " AND " + buildPrincipioProductoSql(parsed.principio) +
        " AND " + buildFormaProductoSql(parsed.forma);
}

// --- incidencias (unidad médica / código postal / mapa de calor) ---

function getExeIncidenciaCpSqlExpr(c) {
    if (c.incidenciaCpSql) return String(c.incidenciaCpSql);
    return "NULLIF(TRIM(codigopostal::text), '')";
}

/** consultas_exe no trae latitud/longitud: sin config explícita no hay consulta de coordenadas directas. */
function canQueryConsultasExeDirectCoords(c) {
    if (c.consultasExeHasCoords === false) return false;
    if (c.incidenciaLatSql && c.incidenciaLngSql) return true;
    return c.consultasExeHasCoords === true;
}

function getExeIncidenciaLatSql(c) {
    if (c.incidenciaLatSql) return String(c.incidenciaLatSql);
    if (!canQueryConsultasExeDirectCoords(c)) return null;
    return 'NULLIF(latitud::double precision, 0)';
}

function getExeIncidenciaLngSql(c) {
    if (c.incidenciaLngSql) return String(c.incidenciaLngSql);
    if (!canQueryConsultasExeDirectCoords(c)) return null;
    return 'NULLIF(longitud::double precision, 0)';
}

function buildIncidenciasBaseWhere(p, c) {
    const geo = buildExeGeoFilter(p.estado, c);
    const muniScope = p.estado && p.municipio ? buildMunicipioSeleccionadoWhere(p.estado, p.municipio, c) : '';
    return ' FROM public.consultas_exe' +
        ' WHERE ' + geo.where +
        '   AND periodo = ' + resolvePeriodoSql(p.estado, p.periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(p.diagnostico) + "'" +
        buildFiltrosExtraWhere(p.sexo, p.rango_edad) +
        muniScope;
}

function buildIncidenciasMvBaseWhere(p, c) {
    return ' FROM public.v_diagnosticos_por_unidad_cp' +
        ' WHERE ' + buildExeEstadoMatchCond(p.estado, 'estadoinegi', c) +
        '   AND periodo = ' + resolveMvPeriodoSql(p.periodo, c) +
        "   AND diagnostico = '" + escapeSqlLiteral(p.diagnostico) + "'" +
        buildExeMvFiltroDemograficoWhere(p.sexo, p.rango_edad);
}

function buildIncidenciasUnidadMvQuery(p, c) {
    return 'SELECT TRIM(cveunidad::text) AS cveunidad, SUM(total_consultas)::bigint AS total' +
        buildIncidenciasMvBaseWhere(p, c) +
        "   AND cveunidad IS NOT NULL AND TRIM(cveunidad::text) <> ''" +
        ' GROUP BY 1 ORDER BY total DESC LIMIT 800';
}

function buildIncidenciasUnidadRawQuery(p, c) {
    return 'SELECT TRIM(cveunidad::text) AS cveunidad, COUNT(*)::bigint AS total' +
        buildIncidenciasBaseWhere(p, c) +
        "   AND cveunidad IS NOT NULL AND TRIM(cveunidad::text) <> ''" +
        ' GROUP BY 1 ORDER BY total DESC LIMIT 800';
}

function buildIncidenciasCpByUnidadMvQuery(p, c) {
    return "SELECT NULLIF(TRIM(codigopostal::text), '') AS codigo_postal," +
        ' TRIM(cveunidad::text) AS cveunidad, SUM(total_consultas)::bigint AS total' +
        buildIncidenciasMvBaseWhere(p, c) +
        "   AND codigopostal IS NOT NULL AND TRIM(codigopostal::text) <> ''" +
        "   AND cveunidad IS NOT NULL AND TRIM(cveunidad::text) <> ''" +
        ' GROUP BY 1, 2 ORDER BY 1, total DESC LIMIT 3000';
}

function buildIncidenciasCpByUnidadQuery(p, c, options) {
    const opts = options || {};
    const cpExpr = getExeIncidenciaCpSqlExpr(c);
    // orderByTotal: heatmap país; ordenar por CP + LIMIT dejaba sin calor a los estados del norte
    const orderSql = opts.orderByTotal ? ' ORDER BY total DESC' : ' ORDER BY 1, total DESC';
    const limit = opts.limit != null ? Number(opts.limit) : 3000;
    return 'SELECT ' + cpExpr + ' AS codigo_postal,' +
        ' TRIM(cveunidad::text) AS cveunidad,' +
        ' COUNT(*)::bigint AS total' +
        buildIncidenciasBaseWhere(p, c) +
        '   AND ' + cpExpr + ' IS NOT NULL' +
        "   AND cveunidad IS NOT NULL AND TRIM(cveunidad::text) <> ''" +
        ' GROUP BY 1, 2' + orderSql + ' LIMIT ' + limit;
}

/** Opciones del catálogo CP×unidad que usa el mapa de calor (fetchDiagHeatmapRows). */
function heatmapCatalogOptions(p) {
    const esPais = !p.estado;
    return { orderByTotal: esPais, limit: esPais ? 2500 : 1200 };
}

function buildIncidenciasCpQuery(p, c) {
    const cpExpr = getExeIncidenciaCpSqlExpr(c);
    const latExpr = getExeIncidenciaLatSql(c);
    const lngExpr = getExeIncidenciaLngSql(c);
    if (!latExpr || !lngExpr) return null;
    return 'SELECT ' + cpExpr + ' AS codigo_postal,' +
        ' COUNT(*)::bigint AS total,' +
        ' AVG(' + latExpr + ') AS lat,' +
        ' AVG(' + lngExpr + ') AS lng' +
        buildIncidenciasBaseWhere(p, c) +
        '   AND ' + cpExpr + ' IS NOT NULL' +
        ' GROUP BY 1 ORDER BY total DESC LIMIT 500';
}

function buildDiagHeatmapQuery(p, c) {
    const cpExpr = getExeIncidenciaCpSqlExpr(c);
    const latExpr = getExeIncidenciaLatSql(c);
    const lngExpr = getExeIncidenciaLngSql(c);
    if (!latExpr || !lngExpr) return null;
    const limit = p.estado ? 500 : 1500;
    return 'SELECT ' + cpExpr + ' AS codigo_postal,' +
        ' COUNT(*)::bigint AS total,' +
        ' AVG(' + latExpr + ') AS lat,' +
        ' AVG(' + lngExpr + ') AS lng' +
        buildIncidenciasBaseWhere(p, c) +
        '   AND ' + cpExpr + ' IS NOT NULL' +
        '   AND ' + latExpr + ' IS NOT NULL' +
        '   AND ' + lngExpr + ' IS NOT NULL' +
        ' GROUP BY 1 ORDER BY total DESC LIMIT ' + limit;
}

// ---------------------------------------------------------------------------------------------------------------
// catálogo de consultas
// ---------------------------------------------------------------------------------------------------------------
// Cada entrada: { params, required, usesMv(p, c), build(p, c) → sql | null, fallbacks: [{ on, build }] }.
// usesMv aplica la regla del legado (o params.source si viene). build devuelve null cuando el legado no consultaba.
// fallbacks se recorren en orden tras la consulta principal: cada uno corre si el resultado anterior cumple `on`
// ('error' = falló, 'empty' = 0 filas, 'any' = cualquiera de las dos) y su build no devuelve null. Si params.source
// viene forzado, no hay respaldos.

const P_DIAG = ['estado', 'periodo', 'diagnostico', 'source'];
const P_DEMO = ['estado', 'periodo', 'diagnostico', 'sexo', 'rango_edad', 'source'];
const P_INC = ['estado', 'periodo', 'diagnostico', 'sexo', 'rango_edad', 'municipio', 'source'];

function pickMv(rule) {
    return (p, c) => (p.source === 'mv' ? true : p.source === 'raw' ? false : rule(p, c));
}

function def(spec) {
    return Object.assign({ required: [], fallbacks: [], usesMv: () => false, mv: !!spec.usesMv }, spec);
}

function mvOrRaw(usesMv, mvBuild, rawBuild) {
    return (p, c) => (usesMv(p, c) ? mvBuild(p, c) : rawBuild(p, c));
}

// --- definición de cada consulta ---

const usesMvDiagList = pickMv((p, c) => (p.estado ? mvRules.estado(p, c) : mvRules.nacional(p, c)));
const diagListMv = (p, c) => (p.estado
    ? buildDiagnosticosListMvQuery(p.estado, p.periodo, c)
    : buildDiagnosticosListNacionalMvQuery(p.periodo, c));
const diagListRaw = (p, c) => buildDiagnosticosListQuery(p.estado, p.periodo, c);

const usesMvSearch = usesMvDiagList;
const searchMv = (p, c) => (p.estado
    ? buildDiagnosticosSearchMvQuery(p.estado, p.periodo, p.term, c)
    : buildDiagnosticosSearchNacionalMvQuery(p.periodo, p.term, c));
const searchRaw = (p, c) => buildDiagnosticosSearchQuery(p.estado, p.periodo, p.term, c);

const usesMvPerfil = pickMv(mvRules.perfil);
const usesMvEstado = pickMv(mvRules.estado);
const usesMvVirality = pickMv(mvRules.virality);
const usesMvInc = pickMv(mvRules.incidencias);
const usesMvMuni = pickMv(mvRules.estado);
const usesMvPreload = pickMv((p, c) => canUseMvPreload(p.periodo, c));

const viralityRaw = (p, c) => buildEstadosViralityRawQuery(p.periodo, p.diagnostico, p.sexo, p.rango_edad, c);
const edadesRaw = (p, c) => buildEdadesRawQuery(p.estado, p.periodo, p.diagnostico, p.sexo, c);
const sexoRaw = (p, c) => buildSexoRawQuery(p.estado, p.periodo, p.diagnostico, p.rango_edad, c);
const detalleRaw = (p, c) => buildDetalleDiagnosticoQuery(p.estado, p.periodo, p.diagnostico, c);
const tratamientosRaw = (p, c) => buildTratamientosQuery(p.estado, p.periodo, p.diagnostico, c);
const muniRaw = (limit) => (p, c) => buildMunicipiosMapRawQuery(
    p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, limit(p), undefined, c);
const muniMap = (limit) => (p, c) => (usesMvMuni(p, c)
    ? buildMunicipiosMapMvQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, limit(p), undefined, c)
    : muniRaw(limit)(p, c));
const incUnidadRaw = (p, c) => buildIncidenciasUnidadRawQuery(p, c);
const incCpUnidadRaw = (p, c) => buildIncidenciasCpByUnidadQuery(p, c);

// respaldo raw del legado: solo si la principal usó la MV y source no viene forzado
const fallbackRaw = (on, usesMv, rawBuild) => ({
    on,
    build: (p, c) => (!p.source && usesMv(p, c) ? rawBuild(p, c) : null)
});

export const EXE_QUERIES = {
    periodosCatalogo: def({
        params: ['estado'],
        build: (p, c) => buildPeriodosCatalogQuery(p.estado, c)
    }),
    periodosMvMax: def({
        params: ['estado'],
        build: (p, c) => buildPeriodosCatalogMvMaxQuery(p.estado, c)
    }),
    periodosLista: def({
        params: ['estado'],
        build: (p, c) => buildPeriodosListQuery(p.estado, getExeListDataSource(c), c),
        // fetchPeriodosList: si la tabla agregada 'mv' falla o viene vacía → consultas_exe
        fallbacks: [{
            on: 'any',
            build: (p, c) => (getExeListDataSource(c) === 'mv' ? buildPeriodosListQuery(p.estado, 'raw', c) : null)
        }]
    }),
    maxPeriodo: def({
        params: ['estado'],
        build: (p, c) => buildMaxPeriodoQuery(p.estado, c)
    }),
    diagnosticosList: def({
        params: ['estado', 'periodo', 'source'],
        usesMv: usesMvDiagList,
        build: mvOrRaw(usesMvDiagList, diagListMv, diagListRaw),
        fallbacks: [fallbackRaw('any', usesMvDiagList, diagListRaw)]
    }),
    diagnosticosSearch: def({
        params: ['estado', 'periodo', 'term', 'source'],
        required: ['term'],
        usesMv: usesMvSearch,
        build: mvOrRaw(usesMvSearch, searchMv, searchRaw),
        fallbacks: [fallbackRaw('error', usesMvSearch, searchRaw)]
    }),
    diagnosticosCatalog: def({
        params: ['estado', 'periodo', 'source'],
        required: ['periodo'],
        usesMv: usesMvDiagList,
        // ensureDiagnosticosCatalog: solo MV; sin MV el legado se queda con la lista local
        build: (p, c) => (usesMvDiagList(p, c)
            ? (p.estado
                ? buildDiagnosticosCatalogMvQuery(p.estado, p.periodo, c)
                : buildDiagnosticosCatalogNacionalMvQuery(p.periodo, c))
            : null)
    }),
    diagnosticosPreloadEstado: def({
        params: ['estado', 'periodo', 'source'],
        required: ['estado'],
        usesMv: usesMvPreload,
        build: mvOrRaw(usesMvPreload,
            (p, c) => buildDiagnosticosEstadoMvQuery(p.estado, p.periodo, c),
            (p, c) => buildDiagnosticosEstadoRawQuery(p.estado, p.periodo, c)),
        fallbacks: [fallbackRaw('error', usesMvPreload, (p, c) => buildDiagnosticosEstadoRawQuery(p.estado, p.periodo, c))]
    }),
    diagnosticosPreloadTodos: def({
        params: ['periodo', 'source'],
        usesMv: usesMvPreload,
        // lote MV de todos los estados; si no aplica, el legado consulta estado por estado (diagnosticosPreloadEstado)
        build: (p, c) => (usesMvPreload(p, c) ? buildDiagnosticosTodosEstadosMvQuery(p.periodo, c) : null)
    }),
    estadosVirality: def({
        params: ['periodo', 'diagnostico', 'sexo', 'rango_edad', 'source'],
        required: ['diagnostico'],
        usesMv: usesMvVirality,
        build: mvOrRaw(usesMvVirality,
            (p, c) => buildEstadosViralityMvQuery(p.periodo, p.diagnostico, p.sexo, p.rango_edad, c),
            viralityRaw),
        fallbacks: [fallbackRaw('any', usesMvVirality, viralityRaw)]
    }),
    estadosPerfil: def({
        params: ['estado', 'periodo', 'diagnostico', 'sexo', 'rango_edad', 'limit', 'source'],
        required: ['diagnostico'],
        usesMv: usesMvPerfil,
        build: mvOrRaw(usesMvPerfil,
            (p, c) => buildEstadosPerfilMvQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, p.limit, c),
            (p, c) => buildEstadosPerfilRawQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, p.limit, c))
    }),
    municipios: def({
        params: ['estado', 'periodo', 'diagnostico', 'sexo', 'rango_edad', 'limit', 'source'],
        required: ['estado', 'diagnostico'],
        usesMv: usesMvMuni,
        build: muniMap((p) => (p.limit != null ? p.limit : 5)),
        // fetchExeMunicipiosGroupedRows: MV vacía → consultas_exe
        fallbacks: [fallbackRaw('empty', usesMvMuni, muniRaw((p) => (p.limit != null ? p.limit : 5)))]
    }),
    municipiosMap: def({
        params: ['estado', 'periodo', 'diagnostico', 'sexo', 'rango_edad', 'source'],
        required: ['estado', 'diagnostico'],
        usesMv: usesMvMuni,
        build: (p, c) => (c.mapaMunicipiosDb === true
            ? buildMunicipiosMapDbQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, usesMvMuni(p, c), c)
            : muniMap(() => null)(p, c)),
        fallbacks: [
            // modo PostGIS: si falla o viene vacío, filas agrupadas (MV o raw) como fetchLegacyMunicipiosRows
            { on: 'any', build: (p, c) => (c.mapaMunicipiosDb === true && !p.source ? muniMap(() => null)(p, c) : null) },
            fallbackRaw('empty', usesMvMuni, muniRaw(() => null))
        ]
    }),
    detalleDiagnostico: def({
        params: P_DIAG,
        required: ['diagnostico'],
        usesMv: usesMvEstado,
        build: mvOrRaw(usesMvEstado, (p, c) => buildDetalleDiagnosticoMvQuery(p.estado, p.periodo, p.diagnostico, c), detalleRaw),
        fallbacks: [fallbackRaw('error', usesMvEstado, detalleRaw)]
    }),
    detalleUnidades: def({
        params: P_DIAG,
        required: ['diagnostico'],
        usesMv: usesMvEstado,
        // en raw el total de unidades sale de la misma consulta de detalle (COUNT(DISTINCT cveunidad))
        build: mvOrRaw(usesMvEstado, (p, c) => buildDetalleUnidadesMvQuery(p.estado, p.periodo, p.diagnostico, c), detalleRaw),
        fallbacks: [fallbackRaw('error', usesMvEstado, detalleRaw)]
    }),
    tratamientos: def({
        params: P_DIAG,
        required: ['diagnostico'],
        usesMv: usesMvEstado,
        build: mvOrRaw(usesMvEstado, (p, c) => buildTratamientosMvQuery(p.estado, p.periodo, p.diagnostico, c), tratamientosRaw),
        fallbacks: [fallbackRaw('error', usesMvEstado, tratamientosRaw)]
    }),
    ventasProductoPrincipal: def({
        params: ['tratamiento', 'periodo', 'pais'],
        required: ['tratamiento', 'periodo'],
        build: (p) => buildVentasProductoPrincipalQuery(p.tratamiento, p.periodo, p.pais || 'MEXICO')
    }),
    edades: def({
        params: ['estado', 'periodo', 'diagnostico', 'sexo', 'source'],
        required: ['diagnostico'],
        usesMv: usesMvPerfil,
        build: mvOrRaw(usesMvPerfil, (p, c) => buildEdadesMvQuery(p.estado, p.periodo, p.diagnostico, p.sexo, c), edadesRaw),
        fallbacks: [fallbackRaw('error', usesMvPerfil, edadesRaw)]
    }),
    sexo: def({
        params: ['estado', 'periodo', 'diagnostico', 'rango_edad', 'source'],
        required: ['diagnostico'],
        usesMv: usesMvPerfil,
        build: mvOrRaw(usesMvPerfil, (p, c) => buildSexoMvQuery(p.estado, p.periodo, p.diagnostico, p.rango_edad, c), sexoRaw),
        fallbacks: [fallbackRaw('error', usesMvPerfil, sexoRaw)]
    }),
    perfilSexoEdad: def({
        params: P_DEMO,
        required: ['diagnostico'],
        usesMv: usesMvPerfil,
        // solo MV; si no aplica (null) o falla, el legado pide edades + sexo por separado
        build: (p, c) => (usesMvPerfil(p, c)
            ? buildPerfilSexoEdadMvQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, c)
            : null)
    }),
    casosFiltrados: def({
        params: P_DEMO,
        required: ['diagnostico'],
        usesMv: usesMvPerfil,
        build: mvOrRaw(usesMvPerfil,
            (p, c) => buildCasosFiltradosMvQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, c),
            (p, c) => buildCasosFiltradosRawQuery(p.estado, p.periodo, p.diagnostico, p.sexo, p.rango_edad, c))
    }),
    incidenciasUnidad: def({
        params: P_INC,
        required: ['diagnostico'],
        usesMv: usesMvInc,
        build: mvOrRaw(usesMvInc, buildIncidenciasUnidadMvQuery, incUnidadRaw),
        fallbacks: [fallbackRaw('any', usesMvInc, incUnidadRaw)]
    }),
    incidenciasCpUnidad: def({
        params: P_INC.concat('modo'),
        required: ['diagnostico'],
        usesMv: (p, c) => p.modo !== 'heatmap' && usesMvInc(p, c),
        build: (p, c) => {
            if (p.modo === 'heatmap') return buildIncidenciasCpByUnidadQuery(p, c, heatmapCatalogOptions(p));
            return usesMvInc(p, c) ? buildIncidenciasCpByUnidadMvQuery(p, c) : incCpUnidadRaw(p, c);
        },
        fallbacks: [fallbackRaw('any', (p, c) => p.modo !== 'heatmap' && usesMvInc(p, c), incCpUnidadRaw)]
    }),
    incidenciasCp: def({
        params: P_INC.filter((k) => k !== 'source'),
        required: ['diagnostico'],
        build: (p, c) => buildIncidenciasCpQuery(p, c)
    }),
    diagHeatmap: def({
        params: P_INC.filter((k) => k !== 'source'),
        required: ['diagnostico'],
        build: (p, c) => buildDiagHeatmapQuery(p, c)
    })
};

/** Arma el SQL de una consulta ya validada (atajo para pruebas y diagnóstico). */
export function buildExeSql(name, params, config) {
    const d = EXE_QUERIES[name];
    if (!d) throw new Error('consulta desconocida: ' + name);
    return d.build(params || {}, resolveExeConfig(config));
}

// ---------------------------------------------------------------------------------------------------------------
// validación
// ---------------------------------------------------------------------------------------------------------------

/**
 * Lista blanca por consulta: claves desconocidas se rechazan; null / undefined / '' cuentan como ausentes.
 * Devuelve { ok: true, params } con valores ya normalizados (estado canónico, sexo en mayúsculas, números).
 */
export function sanitizeExeParams(name, raw) {
    if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(EXE_QUERIES, name)) {
        return { ok: false, error: 'consulta desconocida' };
    }
    if (raw == null) raw = {};
    if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'params debe ser un objeto' };
    const d = EXE_QUERIES[name];
    const params = {};
    for (const key of Object.keys(raw)) {
        if (!d.params.includes(key)) return { ok: false, error: badParam(key, 'parámetro no permitido') };
        const v = raw[key];
        if (v === null || v === undefined || v === '') continue;
        const r = PARAM_RULES[key](v);
        if (r.error) return { ok: false, error: badParam(key, r.error) };
        params[key] = r.value;
    }
    for (const key of d.required) {
        if (params[key] === undefined) return { ok: false, error: badParam(key, 'obligatorio') };
    }
    if (params.municipio && !params.estado) return { ok: false, error: badParam('municipio', 'requiere estado') };
    return { ok: true, params };
}

// ---------------------------------------------------------------------------------------------------------------
// transporte (fetchExeQuery del legado)
// ---------------------------------------------------------------------------------------------------------------

/** Desenvuelve la respuesta del webhook: arreglo directo o dentro de output / data / rows / items / result. */
export function unwrapExeRows(payload) {
    if (!payload) return [];
    if (Array.isArray(payload)) return payload;
    if (typeof payload === 'string') {
        try { return unwrapExeRows(JSON.parse(payload)); } catch (_) { return []; }
    }
    if (typeof payload !== 'object') return [];
    if (Array.isArray(payload.output)) return payload.output;
    if (Array.isArray(payload.data)) return payload.data;
    if (Array.isArray(payload.rows)) return payload.rows;
    if (Array.isArray(payload.items)) return payload.items;
    if (payload.output && typeof payload.output === 'string') {
        try { return unwrapExeRows(JSON.parse(payload.output)); } catch (_) { /* sigue */ }
    }
    if (payload.data && typeof payload.data === 'string') {
        try { return unwrapExeRows(JSON.parse(payload.data)); } catch (_) { /* sigue */ }
    }
    if (payload.result) return unwrapExeRows(payload.result);
    return [];
}

/** n8n responde 200 con el texto del error de Postgres: se detecta igual que extractExeQueryFailure. */
function extractExeQueryFailure(raw, data) {
    const parts = [];
    if (typeof raw === 'string' && raw.trim()) parts.push(raw.trim());
    if (data && typeof data === 'object') {
        if (data.error) parts.push(String(data.error));
        if (data.message) parts.push(String(data.message));
        if (data.code) parts.push(String(data.code));
    }
    const text = parts.join(' ').trim();
    if (!text) return null;
    const lower = text.toLowerCase();
    if (lower.indexOf('failed query') >= 0 ||
        lower.indexOf('does not exist') >= 0 ||
        lower.indexOf('no existe') >= 0 ||
        (lower.indexOf('relation') >= 0 && lower.indexOf('exist') >= 0) ||
        lower.indexOf('syntax error') >= 0 ||
        lower.indexOf('permission denied') >= 0) {
        return upstreamError(text.length > 600 ? text.slice(0, 600) + '…' : text);
    }
    return null;
}

function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

function upstreamError(message) {
    return httpError(502, message);
}

/** POST { query } al webhook (text/plain evita el preflight, igual que el legado) y devuelve las filas. */
export async function postExeQuery(sql, { url, fetchImpl, timeoutMs } = {}) {
    const doFetch = fetchImpl || globalThis.fetch;
    if (!url) throw httpError(500, 'falta la URL del webhook EXE');
    const ms = timeoutMs || 90000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    let res;
    let raw;
    try {
        res = await doFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ query: sql }),
            signal: controller.signal
        });
        raw = await res.text();
    } catch (err) {
        if (err && err.name === 'AbortError') throw httpError(504, 'Tiempo de espera agotado al consultar datos (' + ms + ' ms)');
        throw upstreamError('webhook EXE inaccesible: ' + ((err && err.message) || err));
    } finally {
        clearTimeout(timer);
    }
    if (!res.ok) throw upstreamError('HTTP ' + res.status + ': ' + String(raw || res.statusText || '').slice(0, 300));
    let data = null;
    if (raw) {
        try { data = JSON.parse(raw); } catch (_) { data = raw; }
    }
    const fail = extractExeQueryFailure(raw, data);
    if (fail) throw fail;
    const rows = unwrapExeRows(data != null ? data : []);
    if (rows.length === 1 && rows[0] && rows[0].success === true) return [];
    return rows;
}

// ---------------------------------------------------------------------------------------------------------------
// periodos MV y disponibilidad (estado del módulo, por instancia)
// ---------------------------------------------------------------------------------------------------------------

const MV_PERIODOS_TTL_MS = 30 * 60 * 1000;     // MV_PERIODOS_CACHE_TTL del legado
const MV_UNAVAILABLE_TTL_MS = 10 * 60 * 1000;  // el legado apagaba la MV hasta recargar; aquí se reintenta a los 10 min
const MV_BOOTSTRAP_TIMEOUT_MS = 45000;

const mvState = { latest: null, allowlist: null, ts: 0, pending: null, unavailableUntil: 0 };

/** Solo para pruebas: olvida periodos descubiertos y la marca de MV no disponible. */
export function resetExeCoreState() {
    mvState.latest = null;
    mvState.allowlist = null;
    mvState.ts = 0;
    mvState.pending = null;
    mvState.unavailableUntil = 0;
}

function isMvMissingError(err) {
    const msg = String((err && err.message) || err || '').toLowerCase();
    return msg.indexOf('v_diagnosticos_') >= 0 ||
        msg.indexOf('v_tratamientos') >= 0 ||
        msg.indexOf('v_cobertura_geografica') >= 0 ||
        msg.indexOf('does not exist') >= 0 ||
        msg.indexOf('no existe') >= 0 ||
        (msg.indexOf('relation') >= 0 && msg.indexOf('exist') >= 0);
}

/** bootstrapMvPeriodos: MAX(periodo) de la MV + catálogo exe_periodos_disponibles; si falla, el mes calendario. */
async function discoverMvPeriodos(transport, c) {
    if (mvState.allowlist && Date.now() - mvState.ts < MV_PERIODOS_TTL_MS) return mvState;
    if (!mvState.pending) {
        const t = Object.assign({}, transport, { timeoutMs: Math.min(transport.timeoutMs || MV_BOOTSTRAP_TIMEOUT_MS, MV_BOOTSTRAP_TIMEOUT_MS) });
        mvState.pending = Promise.all([
            postExeQuery(buildPeriodosCatalogMvMaxQuery(null, c), t),
            postExeQuery(buildPeriodosCatalogQuery(null, c), t)
        ]).then(([mvRows, catalogRows]) => {
            let mvMax = mvRows.length && mvRows[0].periodo != null ? Number(mvRows[0].periodo) : null;
            if (isNaN(mvMax)) mvMax = null;
            let allowlist = catalogRows.map((r) => Number(r.periodo)).filter((p) => !isNaN(p) && p > 0);
            if (mvMax && allowlist.indexOf(mvMax) < 0) allowlist.unshift(mvMax);
            allowlist.sort((a, b) => b - a);
            mvState.latest = mvMax || allowlist[0] || getCalendarioPeriodoActual(c);
            mvState.allowlist = allowlist.length ? allowlist : [mvState.latest];
            mvState.ts = Date.now();
        }).catch(() => {
            // webhook frío o caído: se usa el mes calendario, pero solo 1 minuto (no los 30 del caso bueno)
            const cal = getCalendarioPeriodoActual(c);
            mvState.latest = cal;
            mvState.allowlist = [cal];
            mvState.ts = Date.now() - MV_PERIODOS_TTL_MS + 60 * 1000;
        }).then(() => {
            mvState.pending = null;
        });
    }
    await mvState.pending;
    return mvState;
}

// ---------------------------------------------------------------------------------------------------------------
// ejecución
// ---------------------------------------------------------------------------------------------------------------

/** Webhook n8n de ExE: el de N8N_EXE_URL o, sin ella, el contenedor de desarrollo (el mismo que usa Digital Room). */
export const EXE_WEBHOOK_DEFAULT = 'https://containern8nappdev.ashysky-b62e797e.southcentralus.azurecontainerapps.io/webhook/exe';
export const exeWebhookUrl = (env = process.env) => (env.N8N_EXE_URL || '').trim() || EXE_WEBHOOK_DEFAULT;

/**
 * Valida, arma el SQL, lo manda al webhook y aplica los respaldos MV → raw del legado.
 * Devuelve { rows, source: 'mv' | 'raw' | null, fallback: boolean }; si la consulta no aplica (build → null),
 * { rows: [], source: null, skipped: true }. Errores con .status: 400 parámetros, 502 webhook.
 */
export async function runExeQuery(name, rawParams, { url, fetchImpl, timeoutMs, config } = {}) {
    const checked = sanitizeExeParams(name, rawParams);
    if (!checked.ok) throw httpError(400, checked.error);
    const params = checked.params;
    const d = EXE_QUERIES[name];
    const transport = { url, fetchImpl, timeoutMs };
    const c = resolveExeConfig(config);
    if (Date.now() < mvState.unavailableUntil) c.mvUnavailable = true;
    // sin periodo, el legado siempre mandaba el del panel (el último disponible); aquí se completa igual para que el SQL crudo no salga con periodo = 0
    const takesPeriodo = Array.isArray(d.params) && d.params.indexOf('periodo') >= 0;
    const missingPeriodo = takesPeriodo && !(Number(params.periodo) > 0);
    const known = (Array.isArray(c.mvPeriodos) && c.mvPeriodos.length) || Number(c.mvLatestPeriodo) > 0;
    const needsPeriodos = !known && (missingPeriodo || (c.useMvAnalytics === true && !c.mvUnavailable && d.mv));
    if (needsPeriodos) {
        const st = await discoverMvPeriodos(transport, c);
        c.mvLatestPeriodo = st.latest;
        c.mvPeriodos = st.allowlist;
    }
    if (missingPeriodo && Number(c.mvLatestPeriodo) > 0) params.periodo = Number(c.mvLatestPeriodo);

    const sql = d.build(params, c);
    if (!sql) return { rows: [], source: null, fallback: false, skipped: true };
    const primaryMv = d.usesMv(params, c);
    let result = await attempt(sql, transport);
    let source = primaryMv ? 'mv' : 'raw';
    let usedFallback = false;
    if (result.error && primaryMv && isMvMissingError(result.error)) {
        mvState.unavailableUntil = Date.now() + MV_UNAVAILABLE_TTL_MS;
    }
    for (const fb of d.fallbacks) {
        const isEmpty = !result.error && !result.rows.length;
        const trigger = (result.error && (fb.on === 'error' || fb.on === 'any')) ||
            (isEmpty && (fb.on === 'empty' || fb.on === 'any'));
        if (!trigger) continue;
        const fbSql = fb.build(params, c);
        if (!fbSql || fbSql === sql) continue;
        result = await attempt(fbSql, transport);
        source = /FROM\s+public\.v_/i.test(fbSql) ? 'mv' : 'raw';
        usedFallback = true;
    }
    if (result.error) throw result.error;
    return { rows: result.rows, source, fallback: usedFallback };
}


async function attempt(sql, transport) {
    try {
        return { rows: await postExeQuery(sql, transport) };
    } catch (err) {
        if (!err.status) err.status = 502;
        return { error: err };
    }
}

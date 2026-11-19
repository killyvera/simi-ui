// Paridad SQL EXE: carga los constructores del legado (exeEstadoModal.js, exeDataPreload.js, exeGeoBoundaries.js,
// JSON_Edo.json) en un sandbox vm con exeModalState/window simulados, arma las mismas consultas con
// netlify/functions/lib/exe-core.mjs y compara el texto. Con --write guarda la foto que usan las pruebas
// (scripts/tests/fixtures/exe-core-legacy-sql.json), así las pruebas no necesitan Z:.
// Uso: node scripts/check-exe-parity.mjs [carpeta-legado] [--write]     (carpeta por omisión: Z:\)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { EXE_QUERIES, buildExeSql, sanitizeExeParams } from '../netlify/functions/lib/exe-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const DIR = args.find((a) => !a.startsWith('--')) || 'Z:\\';
const SNAPSHOT = path.join(HERE, 'tests', 'fixtures', 'exe-core-legacy-sql.json');

// --- extracción de funciones por nombre (salta cadenas, comentarios y regex) ---

function extractFunction(src, name) {
    const re = new RegExp('\\bfunction ' + name + '\\s*\\(');
    const m = re.exec(src);
    if (!m) throw new Error('no encontré function ' + name);
    let i = src.indexOf('{', m.index);
    let depth = 0;
    let prev = '';
    for (; i < src.length; i++) {
        const ch = src[i];
        if (ch === '"' || ch === "'" || ch === '`') {
            const q = ch;
            for (i++; i < src.length && src[i] !== q; i++) if (src[i] === '\\') i++;
            prev = q;
            continue;
        }
        if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
        if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 1; continue; }
        if (ch === '/' && /[(,=:[!&|?{};+]/.test(prev)) {
            let inClass = false;
            for (i++; i < src.length; i++) {
                if (src[i] === '\\') { i++; continue; }
                if (src[i] === '[') inClass = true;
                else if (src[i] === ']') inClass = false;
                else if (src[i] === '/' && !inClass) break;
            }
            prev = '/';
            continue;
        }
        if (ch === '{') depth++;
        if (ch === '}') {
            depth--;
            if (depth === 0) return src.slice(m.index, i + 1);
        }
        if (!/\s/.test(ch)) prev = ch;
    }
    throw new Error('llaves sin cerrar en ' + name);
}

const MODAL_FNS = [
    'escapeSqlLiteral', 'normalizeEstadoKey', 'normalizePaisKey', 'getEstadosListForPais', 'getCalendarioPeriodoActual',
    'getExeSqlAccentMap', 'buildExeTranslateSql', 'buildExeEstadoKeySql', 'buildExeEstadoMatchCond',
    'buildExePaisGeoFilter', 'buildExeGeoFilter', 'resolveEstadoNombreForQueries', 'resolvePeriodoSql',
    'getExeMvPeriodosAllowlist', 'mvPeriodoIsMaterialized', 'canUseExeMvForPeriodo', 'canUseExeMvAnalytics',
    'canUseExeMvAnalyticsNacional', 'canUseExeMvPerfilDemografico', 'canUseExeMvViralityMap', 'resolveMvPeriodoSql',
    'hasExePerfilCrossFilters', 'buildExeMvFiltroDemograficoWhere', 'buildEdadWhereSql', 'buildFiltrosExtraWhere',
    'getExeListDataSource', 'isExeAggregateSource', 'getExeAggregateTable', 'buildExeAggregateGeoFilter',
    'buildPeriodosCatalogQuery', 'buildPeriodosCatalogMvMaxQuery', 'buildPeriodosListQuery', 'buildMaxPeriodoQuery',
    'buildDiagnosticosListQuery', 'buildDiagnosticosListMvQuery', 'buildDiagnosticosListNacionalMvQuery',
    'buildDiagnosticosSearchQuery', 'buildDiagnosticosSearchMvQuery', 'buildDiagnosticosSearchNacionalMvQuery',
    'buildDiagnosticosCatalogMvQuery', 'buildDiagnosticosCatalogNacionalMvQuery',
    'buildEstadosViralityMvQuery', 'buildEstadosViralityRawQuery', 'buildEstadosViralityQuery',
    'buildEstadosPerfilMvQuery', 'buildEstadosPerfilQuery', 'buildEdadesMvQuery', 'buildEdadesQuery',
    'buildSexoMvQuery', 'buildSexoQuery', 'buildPerfilSexoEdadMvQuery', 'buildCasosFiltradosQuery',
    'normalizeMunicipioKeyLocal', 'buildExeMuniBasePartSql', 'shouldUseInlineMuniKeySql', 'buildMuniKeySqlExpr',
    'resolveMunicipioSqlKey', 'isMuniHomonymOfEstado', 'buildMunicipioSeleccionadoWhere',
    'buildMunicipiosMapRawQuery', 'buildMunicipiosMapQuery', 'buildMunicipiosQuery', 'useExeMunicipiosDb',
    'buildMunicipiosCasosSubquery', 'buildMunicipiosCasosSubqueryMv', 'buildMunicipiosMapDbGeometrySelect',
    'buildMunicipiosMapDbQuery', 'buildMunicipiosMapQueryForFetch',
    'buildDetalleDiagnosticoQuery', 'buildDetalleDiagnosticoMvQuery', 'buildDetalleUnidadesMvQuery',
    'buildTratamientosMvQuery', 'buildTratamientosQuery', 'ventasPaisCodeFromActivo', 'parseTratamientoParaVenta',
    'buildFormaProductoSql', 'buildPrincipioProductoSql', 'buildVentasProductoPrincipalQuery',
    'getExeIncidenciaCpSqlExpr', 'canQueryConsultasExeDirectCoords', 'getExeIncidenciaLatSql', 'getExeIncidenciaLngSql',
    'buildIncidenciasBaseWhere', 'shouldUseRawIncidenciasForSelectedMunicipio', 'canUseExeMvIncidencias',
    'buildIncidenciasMvBaseWhere', 'buildIncidenciasUnidadMvQuery', 'buildIncidenciasCpByUnidadMvQuery',
    'buildIncidenciasUnidadRawQuery', 'buildIncidenciasUnidadQuery', 'buildIncidenciasCpQuery', 'buildDiagHeatmapQuery',
    'buildIncidenciasCpByUnidadQuery'
];
const MODAL_VARS = [
    'var DIAG_CATALOG_LIMIT = 800;',
    "var EXE_RANGOS_EDAD = ['0-17', '18-25', '26-35', '36-50', '50+'];",
    "var EXE_TRATAMIENTO_FORMA_SUFFIXES = ['SOLUCION INYECTABLE','SOLUCION OFTALMICA','SOLUCION','SUSPENSION','COMPRIMIDOS','CAPSULAS','TABLETAS','JARABE','CREMA','GEL','OVULOS','SUPOSITORIOS'];",
    'var exeMvAnalyticsDisabled = false;',
    'var exeMuniNormalizeFnBroken = false;',
    'var exeListDataSourcePref = null;',
    'function exeLog() {}',
    'function getMunicipiosMapRowsForEstado() { return []; }'
];
const PRELOAD_FNS = [
    'escapeSqlLiteral', 'normalizeEstadoKeyPreload', 'buildEstadoKeySqlPreload', 'buildEstadoMatchCondPreload',
    'getCalendarioPeriodoActual', 'resolvePreloadPeriodo', 'canUseMvPreload', 'logPreloadSource',
    'buildDiagnosticosEstadoRawQuery', 'buildDiagnosticosEstadoMvQuery', 'buildDiagnosticosTodosEstadosMvQuery',
    'buildDiagnosticosEstadoQuery'
];

function loadLegacy() {
    const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
    const modal = read('exeEstadoModal.js');
    const preload = read('exeDataPreload.js');
    const geo = read('exeGeoBoundaries.js');
    const edo = JSON.parse(read('JSON_Edo.json'));
    const ctx = { console, geojsonFeatures: edo.features, window: {}, exeModalState: {} };
    ctx.window.ExeGeoBoundaries = vm.runInNewContext(
        '(function(){' + extractFunction(geo, 'normalizeKey') + extractFunction(geo, 'normalizeMunicipioKey') +
        'return { normalizeMunicipioKey: normalizeMunicipioKey };})()');
    vm.createContext(ctx);
    vm.runInContext(MODAL_VARS.join('\n') + '\n' + MODAL_FNS.map((n) => extractFunction(modal, n)).join('\n'), ctx);
    const pre = { global: ctx.window, console };
    vm.createContext(pre);
    vm.runInContext('var TOP_N_ESTADO = 120; function log() {}\n' + PRELOAD_FNS.map((n) => extractFunction(preload, n)).join('\n'), pre);
    return { ctx, pre };
}

// --- simula el estado del navegador para una consulta ---

const DEFAULTS = {
    useMvAnalytics: true, useDbEstadoKeyFn: true, useDbMuniNormalizeFn: false, listDataSource: 'raw',
    enableAggregateTables: false, mapaMunicipiosDb: false
};

function setupLegacy(L, params, config) {
    const c = Object.assign({}, DEFAULTS, config);
    const w = L.ctx.window;
    for (const k of Object.keys(w)) if (k !== 'ExeGeoBoundaries') delete w[k];
    Object.assign(w, {
        EXE_USE_MV_ANALYTICS: c.useMvAnalytics,
        EXE_USE_DB_ESTADO_KEY_FN: c.useDbEstadoKeyFn,
        EXE_USE_DB_MUNI_NORMALIZE_FN: c.useDbMuniNormalizeFn,
        EXE_LIST_DATA_SOURCE: c.listDataSource,
        EXE_ENABLE_AGGREGATE_TABLES: c.enableAggregateTables,
        EXE_MAPA_MUNICIPIOS_DB: c.mapaMunicipiosDb
    });
    if (c.mvAvailable) w.EXE_MV_AVAILABLE = true;
    if (c.mvAllPeriodsMaterialized) w.EXE_MV_ALL_PERIODS_MATERIALIZED = true;
    if (c.consultasExeHasCoords != null) w.EXE_CONSULTAS_EXE_HAS_COORDS = c.consultasExeHasCoords;
    if (c.incidenciaCpSql) w.EXE_INCIDENCIA_CP_SQL = c.incidenciaCpSql;
    if (c.incidenciaLatSql) w.EXE_INCIDENCIA_LAT_SQL = c.incidenciaLatSql;
    if (c.incidenciaLngSql) w.EXE_INCIDENCIA_LNG_SQL = c.incidenciaLngSql;
    const allow = c.mvPeriodos || (c.mvLatestPeriodo ? [c.mvLatestPeriodo] : []);
    const latest = c.mvLatestPeriodo || (allow.length ? Math.max(...allow) : null);
    w.ExeMvHelpers = {
        isUnavailable: () => false,
        isEnabled: () => c.useMvAnalytics === true,
        getPeriodosAllowlist: () => allow.slice(),
        getLatestPeriodo: () => latest,
        resolveDefaultPeriodo: () => (c.useMvAnalytics && latest) || L.ctx.getCalendarioPeriodoActual(),
        canUseForPreload: (p) => {
            if (!c.useMvAnalytics) return false;
            const n = Number(p);
            if (isNaN(n) || n <= 0) return false;
            return allow.length ? allow.indexOf(n) >= 0 : latest != null && n === latest;
        },
        logQuerySource: () => {}
    };
    L.ctx.exeModalState = {
        estadoScope: params.estado ? 'uno' : 'todos',
        estado: params.estado || null,
        selectedMuniGeo: params.municipio || null,
        paisActivo: 'MEXICO',
        periodo: null
    };
}

function legacySql(L, name, p, config) {
    setupLegacy(L, p, config);
    const g = L.ctx;
    const e = p.estado || null;
    const per = p.periodo != null ? p.periodo : null;
    const raw = p.source === 'raw';
    const mv = p.source === 'mv';
    switch (name) {
        case 'periodosCatalogo': return g.buildPeriodosCatalogQuery(e);
        case 'periodosMvMax': return g.buildPeriodosCatalogMvMaxQuery(e);
        case 'periodosLista': return g.buildPeriodosListQuery(e);
        case 'maxPeriodo': return g.buildMaxPeriodoQuery(e);
        case 'diagnosticosList':
            if (!raw && (mv || g.canUseExeMvAnalytics(e, per)) && e) return g.buildDiagnosticosListMvQuery(e, per);
            if (!raw && (mv || g.canUseExeMvAnalyticsNacional(per)) && !e) return g.buildDiagnosticosListNacionalMvQuery(per);
            return g.buildDiagnosticosListQuery(e, 'raw', per);
        case 'diagnosticosSearch':
            if (!raw && (mv || g.canUseExeMvAnalytics(e, per)) && e) return g.buildDiagnosticosSearchMvQuery(e, per, p.term);
            if (!raw && !e && (mv || g.canUseExeMvAnalyticsNacional(per))) return g.buildDiagnosticosSearchNacionalMvQuery(per, p.term);
            return g.buildDiagnosticosSearchQuery(e, per, p.term);
        case 'diagnosticosCatalog': {
            const canMv = !raw && (mv || (e ? g.canUseExeMvAnalytics(e, per) : g.canUseExeMvAnalyticsNacional(per)));
            if (!canMv) return null;
            return e ? g.buildDiagnosticosCatalogMvQuery(e, per) : g.buildDiagnosticosCatalogNacionalMvQuery(per);
        }
        case 'diagnosticosPreloadEstado':
            if (raw) return L.pre.buildDiagnosticosEstadoRawQuery(e, per);
            if (mv) return L.pre.buildDiagnosticosEstadoMvQuery(e, per);
            return L.pre.buildDiagnosticosEstadoQuery(e, per);
        case 'diagnosticosPreloadTodos':
            if (raw || !(mv || L.pre.canUseMvPreload(per))) return null;
            return L.pre.buildDiagnosticosTodosEstadosMvQuery(per);
        case 'estadosVirality':
            if (raw) return g.buildEstadosViralityRawQuery(per, p.diagnostico, p.sexo, p.rango_edad);
            if (mv) return g.buildEstadosViralityMvQuery(per, p.diagnostico, p.sexo, p.rango_edad);
            return g.buildEstadosViralityQuery(per, p.diagnostico, p.sexo, p.rango_edad);
        case 'estadosPerfil':
            return g.buildEstadosPerfilQuery(e, per, p.diagnostico, p.sexo, p.rango_edad, p.limit);
        case 'municipios':
            if (raw) return g.buildMunicipiosMapRawQuery(e, per, p.diagnostico, p.sexo, p.rango_edad, p.limit || 5);
            return g.buildMunicipiosMapQuery(e, per, p.diagnostico, p.sexo, p.rango_edad, p.limit || 5);
        case 'municipiosMap':
            if (raw) return g.buildMunicipiosMapRawQuery(e, per, p.diagnostico, p.sexo, p.rango_edad, null);
            return g.buildMunicipiosMapQueryForFetch(e, per, p.diagnostico, p.sexo, p.rango_edad, null);
        case 'detalleDiagnostico':
            return !raw && g.canUseExeMvAnalytics(e, per)
                ? g.buildDetalleDiagnosticoMvQuery(e, per, p.diagnostico)
                : g.buildDetalleDiagnosticoQuery(e, per, p.diagnostico);
        case 'detalleUnidades':
            return !raw && g.canUseExeMvAnalytics(e, per)
                ? g.buildDetalleUnidadesMvQuery(e, per, p.diagnostico)
                : g.buildDetalleDiagnosticoQuery(e, per, p.diagnostico);
        case 'tratamientos':
            return !raw && g.canUseExeMvAnalytics(e, per)
                ? g.buildTratamientosMvQuery(e, per, p.diagnostico)
                : g.buildTratamientosQuery(e, per, p.diagnostico);
        case 'ventasProductoPrincipal':
            return g.buildVentasProductoPrincipalQuery(p.tratamiento, per, p.pais || 'MEXICO');
        case 'edades':
            if (raw) { L.ctx.window.EXE_USE_MV_ANALYTICS = false; delete L.ctx.window.ExeMvHelpers; }
            return g.buildEdadesQuery(e, per, p.diagnostico, p.sexo);
        case 'sexo':
            if (raw) { L.ctx.window.EXE_USE_MV_ANALYTICS = false; delete L.ctx.window.ExeMvHelpers; }
            return g.buildSexoQuery(e, per, p.diagnostico, p.rango_edad);
        case 'perfilSexoEdad':
            return !raw && g.canUseExeMvPerfilDemografico(e, per)
                ? g.buildPerfilSexoEdadMvQuery(e, per, p.diagnostico, p.sexo, p.rango_edad) : null;
        case 'casosFiltrados':
            return g.buildCasosFiltradosQuery(e, per, p.diagnostico, p.sexo, p.rango_edad);
        case 'incidenciasUnidad':
            if (raw) return g.buildIncidenciasUnidadRawQuery(e, per, p.diagnostico, p.sexo, p.rango_edad);
            return g.buildIncidenciasUnidadQuery(e, per, p.diagnostico, p.sexo, p.rango_edad);
        case 'incidenciasCpUnidad':
            if (p.modo === 'heatmap') {
                return g.buildIncidenciasCpByUnidadQuery(e, per, p.diagnostico, p.sexo, p.rango_edad,
                    { orderByTotal: !e, limit: !e ? 2500 : 1200 });
            }
            return !raw && g.canUseExeMvIncidencias(e, per)
                ? g.buildIncidenciasCpByUnidadMvQuery(e, per, p.diagnostico, p.sexo, p.rango_edad)
                : g.buildIncidenciasCpByUnidadQuery(e, per, p.diagnostico, p.sexo, p.rango_edad);
        case 'incidenciasCp': return g.buildIncidenciasCpQuery(e, per, p.diagnostico, p.sexo, p.rango_edad);
        case 'diagHeatmap': return g.buildDiagHeatmapQuery(e, per, p.diagnostico, p.sexo, p.rango_edad);
        default: throw new Error('sin mapeo legado: ' + name);
    }
}

// --- casos ---

const LATEST = 202606;
const OLD = 202511;
const MV_CFG = { mvLatestPeriodo: LATEST, mvPeriodos: [LATEST, 202605, OLD] };
const DIAG = "FARINGITIS AGUDA, NO ESPECIFICADA";
const DIAG_Q = "INFECCION 'RARA'; --";

function buildCases() {
    const cases = [];
    const add = (name, params, config) => cases.push({ name, params, config: Object.assign({}, MV_CFG, config || {}) });
    const scopes = [{}, { estado: 'PUEBLA' }, { estado: 'ESTADO DE MEXICO' }];
    const periodos = [{ periodo: LATEST }, { periodo: OLD }, {}];
    for (const s of scopes.slice(0, 2)) {
        for (const q of ['periodosCatalogo', 'periodosMvMax', 'periodosLista', 'maxPeriodo']) add(q, s);
        add('periodosLista', s, { enableAggregateTables: true, listDataSource: 'casos' });
        add('periodosCatalogo', s, { useDbEstadoKeyFn: false });
    }
    for (const s of scopes) {
        for (const per of periodos) {
            const b = Object.assign({}, s, per);
            add('diagnosticosList', b);
            add('diagnosticosSearch', Object.assign({ term: "faring'itis" }, b));
            if (per.periodo) add('diagnosticosCatalog', b);
            if (s.estado) add('diagnosticosPreloadEstado', b);
            const d = Object.assign({ diagnostico: DIAG }, b);
            add('detalleDiagnostico', d);
            add('detalleUnidades', d);
            add('tratamientos', d);
            add('edades', d);
            add('sexo', d);
            add('perfilSexoEdad', d);
            add('casosFiltrados', d);
            add('estadosPerfil', d);
            add('incidenciasUnidad', d);
            add('incidenciasCpUnidad', d);
            add('incidenciasCpUnidad', Object.assign({ modo: 'heatmap' }, d));
            if (s.estado) {
                add('municipios', d);
                add('municipiosMap', d);
                add('municipiosMap', d, { mapaMunicipiosDb: true });
            }
        }
        const f = Object.assign({ diagnostico: DIAG_Q, periodo: LATEST, sexo: 'MUJER', rango_edad: '18-25' }, s);
        const fo = Object.assign({}, f, { periodo: OLD });
        for (const x of [f, fo]) {
            add('casosFiltrados', x);
            add('estadosPerfil', Object.assign({ limit: 5 }, x));
            add('edades', { estado: x.estado, periodo: x.periodo, diagnostico: x.diagnostico, sexo: 'HOMBRE' });
            add('sexo', { estado: x.estado, periodo: x.periodo, diagnostico: x.diagnostico, rango_edad: '50+' });
            add('incidenciasUnidad', x);
            add('incidenciasCpUnidad', x);
            add('incidenciasCp', x, { consultasExeHasCoords: true });
            add('diagHeatmap', x, { consultasExeHasCoords: true });
            add('diagHeatmap', x);
            if (s.estado) {
                add('municipios', Object.assign({ limit: 10 }, x), { useDbMuniNormalizeFn: true });
                add('municipiosMap', x, { mapaMunicipiosDb: true, useDbEstadoKeyFn: false });
            }
        }
    }
    for (const per of [LATEST, OLD, undefined]) {
        add('estadosVirality', { periodo: per, diagnostico: DIAG });
        add('estadosVirality', { periodo: per, diagnostico: DIAG_Q, sexo: 'INTERSEXUAL' });
        add('diagnosticosPreloadTodos', { periodo: per });
    }
    // municipio seleccionado (normal y homónimo del estado)
    for (const muni of ['Heroica Puebla de Zaragoza', 'Puebla', "San Pedro Cholula, Mpio."]) {
        const x = { estado: 'PUEBLA', periodo: LATEST, diagnostico: DIAG, municipio: muni };
        add('incidenciasUnidad', x);
        add('incidenciasCpUnidad', x);
        add('incidenciasCpUnidad', Object.assign({ modo: 'heatmap' }, x));
        add('diagHeatmap', x, { consultasExeHasCoords: true });
        add('incidenciasUnidad', x, { useDbMuniNormalizeFn: true });
    }
    // fuentes forzadas (= la variante del respaldo)
    for (const q of ['diagnosticosList', 'diagnosticosSearch', 'detalleDiagnostico', 'tratamientos', 'edades', 'sexo',
        'estadosVirality', 'incidenciasUnidad', 'incidenciasCpUnidad', 'municipios', 'municipiosMap', 'diagnosticosPreloadEstado']) {
        for (const e of [undefined, 'PUEBLA']) {
            if (['municipios', 'municipiosMap', 'diagnosticosPreloadEstado'].includes(q) && !e) continue;
            const all = { estado: e, periodo: LATEST, diagnostico: DIAG, term: 'gri', source: 'raw' };
            add(q, Object.fromEntries(Object.entries(all).filter(([k]) => EXE_QUERIES[q].params.includes(k))));
        }
    }
    add('diagnosticosList', { estado: 'PUEBLA', periodo: OLD, source: 'mv' });
    add('diagnosticosList', { periodo: OLD }, { useMvAnalytics: false });
    add('diagnosticosList', { estado: 'PUEBLA', periodo: OLD }, { mvAllPeriodsMaterialized: true });
    for (const t of ['AMOXICILINA CAPSULAS', 'AMOXICILINA / ACIDO CLAVULANICO SUSPENSION', 'PARACETAMOL TABLETAS',
        "DICLOFENACO SOLUCION INYECTABLE", 'IBUPROFENO', 'DESCONOCIDA', "O'NEIL GOTAS"]) {
        add('ventasProductoPrincipal', { tratamiento: t, periodo: LATEST });
        add('ventasProductoPrincipal', { tratamiento: t, periodo: LATEST, pais: 'COLOMBIA' });
    }
    return cases;
}

function clean(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
    return out;
}

const legacy = loadLegacy();
const results = [];
let bad = 0;
for (const cs of buildCases()) {
    const params = clean(cs.params);
    const checked = sanitizeExeParams(cs.name, params);
    if (!checked.ok) throw new Error(cs.name + ' params inválidos: ' + checked.error + ' ' + JSON.stringify(params));
    const expected = legacySql(legacy, cs.name, checked.params, cs.config);
    const got = buildExeSql(cs.name, checked.params, cs.config);
    if ((expected || null) !== (got || null)) {
        bad += 1;
        console.log('DIFERENTE', cs.name, JSON.stringify(params), JSON.stringify(cs.config));
        console.log('  legado:', expected);
        console.log('  nuevo :', got);
    }
    results.push({ name: cs.name, params, config: cs.config, sql: expected || null });
}
console.log(results.length + ' casos, ' + bad + ' diferencias');
if (WRITE && !bad) {
    fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
    fs.writeFileSync(SNAPSHOT, JSON.stringify(results, null, 1) + '\n');
    console.log('foto escrita en ' + path.relative(process.cwd(), SNAPSHOT));
}
process.exit(bad ? 1 : 0);

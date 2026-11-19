// Núcleo EXE: el SQL que arma el servidor es idéntico al del legado, los parámetros pasan por lista blanca,
// la respuesta del webhook se desenvuelve igual y runExeQuery aplica los respaldos MV → raw.
// La foto fixtures/exe-core-legacy-sql.json sale de scripts/check-exe-parity.mjs (corre los constructores del
// legado en un sandbox vm); estas pruebas no necesitan Z:.
// Ejecutar: node --test scripts/tests/exe-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    EXE_QUERIES, ESTADOS_MX, buildExeSql, sanitizeExeParams, unwrapExeRows, runExeQuery, resetExeCoreState,
    escapeSqlLiteral, likeTerm
} from '../../netlify/functions/lib/exe-core.mjs';

const SNAPSHOT = JSON.parse(fs.readFileSync(new URL('./fixtures/exe-core-legacy-sql.json', import.meta.url), 'utf8'));
const MV_CFG = { mvLatestPeriodo: 202606, mvPeriodos: [202606, 202605, 202511] };
const DIAG = 'FARINGITIS AGUDA, NO ESPECIFICADA';

// --- paridad con el legado ---

test('la foto del legado cubre todas las consultas', () => {
    const names = new Set(SNAPSHOT.map((c) => c.name));
    for (const name of Object.keys(EXE_QUERIES)) assert.ok(names.has(name), 'sin casos: ' + name);
    assert.ok(SNAPSHOT.length > 200);
});

for (const [i, cs] of SNAPSHOT.entries()) {
    test('paridad legado #' + i + ' ' + cs.name + ' ' + JSON.stringify(cs.params), () => {
        const checked = sanitizeExeParams(cs.name, cs.params);
        assert.ok(checked.ok, checked.error);
        // único desvío intencional: la búsqueda ignora acentos (likeTerm); el resto del SQL es idéntico al legado
        const expected = cs.params.term != null
            ? cs.sql.replace(/ AND diagnostico ILIKE '%(?:[^']|'')*%'/, likeTerm(cs.params.term))
            : cs.sql;
        assert.equal(buildExeSql(cs.name, checked.params, cs.config), expected);
    });
}

test('búsqueda sin acentos: el término y la columna se comparan sin tildes y en mayúsculas', () => {
    assert.equal(likeTerm('  infección '), " AND translate(UPPER(diagnostico), 'ÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÑÂÊÎÔÛÃÕÇ', 'AEIOUAEIOUAEIOUNAEIOUAOC') LIKE '%INFECCION%'");
    assert.match(likeTerm('niño'), /LIKE '%NINO%'/);
    assert.match(likeTerm("o'brien"), /LIKE '%O''BRIEN%'/);
    assert.equal(likeTerm('  '), '');
});

test('MV vs raw: el periodo materializado va a la vista, uno histórico a consultas_exe', () => {
    const mv = buildExeSql('diagnosticosList', { estado: 'PUEBLA', periodo: 202606 }, MV_CFG);
    const raw = buildExeSql('diagnosticosList', { estado: 'PUEBLA', periodo: 202511 }, MV_CFG);
    assert.match(mv, /FROM public\.v_diagnosticos_por_estado/);
    assert.match(raw, /FROM public\.consultas_exe/);
    // municipio no homónimo: incidencias a raw aunque el periodo sea MV
    const inc = buildExeSql('incidenciasUnidad',
        { estado: 'PUEBLA', periodo: 202606, diagnostico: DIAG, municipio: 'Atlixco' }, MV_CFG);
    assert.match(inc, /FROM public\.consultas_exe/);
    assert.match(inc, /= 'ATLIXCO'/);
});

// --- validación e inyección ---

test('sanitize: estado sin acentos ni mayúsculas se normaliza al canónico', () => {
    assert.equal(ESTADOS_MX.length, 32);
    const r = sanitizeExeParams('diagnosticosList', { estado: '  nuevo   león ', periodo: '202606' });
    assert.deepEqual(r, { ok: true, params: { estado: 'NUEVO LEON', periodo: 202606 } });
    assert.equal(sanitizeExeParams('diagnosticosList', { estado: 'Querétaro' }).params.estado, 'QUERETARO');
    assert.equal(sanitizeExeParams('edades', { diagnostico: DIAG, sexo: 'mujer' }).params.sexo, 'MUJER');
    assert.deepEqual(sanitizeExeParams('maxPeriodo', { estado: null }), { ok: true, params: {} });
});

const REJECT = [
    ['consulta desconocida', 'dropTable', {}],
    ['nombre heredado', '__proto__', {}],
    ['clave desconocida', 'diagnosticosList', { periodo: 202606, sql: 'SELECT 1' }],
    ['clave de otra consulta', 'diagnosticosList', { diagnostico: DIAG }],
    ['estado desconocido', 'diagnosticosList', { estado: 'TEXAS' }],
    ['estado con comilla', 'diagnosticosList', { estado: "PUEBLA' OR 1=1 --" }],
    ['periodo fuera de rango', 'diagnosticosList', { periodo: 199912 }],
    ['periodo mes 13', 'diagnosticosList', { periodo: 202613 }],
    ['periodo con SQL', 'diagnosticosList', { periodo: '202606; DROP TABLE x' }],
    ['periodo decimal', 'diagnosticosList', { periodo: 202606.5 }],
    ['municipio con ;', 'incidenciasUnidad', { estado: 'PUEBLA', diagnostico: DIAG, municipio: 'Atlixco; DROP' }],
    ['municipio con --', 'incidenciasUnidad', { estado: 'PUEBLA', diagnostico: DIAG, municipio: 'Atlixco -- x' }],
    ['municipio sin estado', 'incidenciasUnidad', { diagnostico: DIAG, municipio: 'Atlixco' }],
    ['diagnostico con control', 'tratamientos', { diagnostico: 'GRIPE\u0000' }],
    ['diagnostico largo', 'tratamientos', { diagnostico: 'X'.repeat(201) }],
    ['diagnostico no texto', 'tratamientos', { diagnostico: { $ne: 1 } }],
    ['falta diagnostico', 'tratamientos', { periodo: 202606 }],
    ['term corto', 'diagnosticosSearch', { term: 'a' }],
    ['term largo', 'diagnosticosSearch', { term: 'a'.repeat(61) }],
    ['sexo fuera de enum', 'edades', { diagnostico: DIAG, sexo: "F' OR '1'='1" }],
    ['rango_edad fuera de enum', 'sexo', { diagnostico: DIAG, rango_edad: '99+' }],
    ['limit fuera de rango', 'municipios', { estado: 'PUEBLA', diagnostico: DIAG, limit: 100000 }],
    ['limit no entero', 'municipios', { estado: 'PUEBLA', diagnostico: DIAG, limit: '5 OR 1' }],
    ['source inválido', 'diagnosticosList', { source: 'sql' }],
    ['params arreglo', 'diagnosticosList', [1, 2]]
];
for (const [label, name, raw] of REJECT) {
    test('sanitize rechaza: ' + label, () => {
        const r = sanitizeExeParams(name, raw);
        assert.equal(r.ok, false);
        assert.equal(typeof r.error, 'string');
    });
}

test('literales con comillas, ; y -- quedan escapados dentro de la cadena', () => {
    assert.equal(escapeSqlLiteral("O'NEIL"), "O''NEIL");
    const diag = "GRIPE'); DROP TABLE consultas_exe; --";
    const sql = buildExeSql('tratamientos', sanitizeExeParams('tratamientos', { diagnostico: diag }).params, MV_CFG);
    assert.ok(sql.includes("diagnostico = 'GRIPE''); DROP TABLE consultas_exe; --'"));
    const search = buildExeSql('diagnosticosSearch',
        sanitizeExeParams('diagnosticosSearch', { term: "x' OR 1=1 --" }).params, MV_CFG);
    assert.ok(search.includes("LIKE '%X'' OR 1=1 --%'"));
    // sin comillas sueltas: cada ' de los literales viene en pareja
    const muni = buildExeSql('incidenciasUnidad', sanitizeExeParams('incidenciasUnidad',
        { estado: 'PUEBLA', diagnostico: DIAG, municipio: "San Juan d'Arco" }).params, MV_CFG);
    assert.ok(muni.includes("= 'SAN JUAN D''ARCO'"));
});

// --- respuesta del webhook ---

test('unwrapExeRows: formas de respuesta del webhook', () => {
    const rows = [{ a: 1 }];
    assert.deepEqual(unwrapExeRows(rows), rows);
    assert.deepEqual(unwrapExeRows({ output: rows }), rows);
    assert.deepEqual(unwrapExeRows({ data: rows }), rows);
    assert.deepEqual(unwrapExeRows({ rows }), rows);
    assert.deepEqual(unwrapExeRows({ items: rows }), rows);
    assert.deepEqual(unwrapExeRows(JSON.stringify(rows)), rows);
    assert.deepEqual(unwrapExeRows({ output: JSON.stringify({ data: rows }) }), rows);
    assert.deepEqual(unwrapExeRows({ data: JSON.stringify(rows) }), rows);
    assert.deepEqual(unwrapExeRows({ result: { rows } }), rows);
    assert.deepEqual(unwrapExeRows(null), []);
    assert.deepEqual(unwrapExeRows('no es json'), []);
    assert.deepEqual(unwrapExeRows(42), []);
    assert.deepEqual(unwrapExeRows({ otra: 1 }), []);
});

// --- runExeQuery con fetch falso ---

function fakeFetch(handler) {
    const calls = [];
    const impl = async (url, init) => {
        const body = JSON.parse(init.body);
        calls.push({ url, init, query: body.query });
        const out = await handler(body.query, calls.length);
        const status = out && out.status ? out.status : 200;
        const text = typeof out === 'string' ? out : JSON.stringify(out && out.status ? out.body : out);
        return { ok: status >= 200 && status < 300, status, statusText: '', text: async () => text };
    };
    return { impl, calls };
}

const URL_EXE = 'https://n8n.example.test/webhook/exe';

test('runExeQuery: POST {query} text/plain y filas desenvueltas', async () => {
    resetExeCoreState();
    const f = fakeFetch(() => ({ output: [{ diagnostico: 'A', casos: 3 }] }));
    const r = await runExeQuery('diagnosticosList', { estado: 'Puebla', periodo: 202511 },
        { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG });
    assert.deepEqual(r.rows, [{ diagnostico: 'A', casos: 3 }]);
    assert.equal(r.source, 'raw');
    assert.equal(f.calls.length, 1);
    const call = f.calls[0];
    assert.equal(call.url, URL_EXE);
    assert.equal(call.init.method, 'POST');
    assert.equal(call.init.headers['Content-Type'], 'text/plain;charset=UTF-8');
    assert.deepEqual(Object.keys(JSON.parse(call.init.body)), ['query']);
    assert.match(call.query, /FROM public\.consultas_exe/);
});

test('runExeQuery: sin periodo usa el último descubierto, nunca periodo = 0', async () => {
    resetExeCoreState();
    const f = fakeFetch((q) => {
        if (/MAX\(periodo\)/i.test(q)) return [{ periodo: 202611 }];
        if (/exe_periodos/i.test(q)) return [{ periodo: 202611 }, { periodo: 202610 }];
        return [{ tratamiento: 'T', casos: 1 }];
    });
    const r = await runExeQuery('tratamientos', { estado: 'PUEBLA', diagnostico: 'X', source: 'raw' },
        { url: URL_EXE, fetchImpl: f.impl });
    assert.equal(r.rows.length, 1);
    const last = f.calls.at(-1).query;
    assert.match(last, /periodo = 202611/);
    assert.doesNotMatch(last, /periodo = 0\b/);
});

test('runExeQuery: MV vacía → respaldo raw', async () => {
    resetExeCoreState();
    const f = fakeFetch((q) => (/v_diagnosticos_por_estado/.test(q) ? [] : [{ diagnostico: 'B', casos: 1 }]));
    const r = await runExeQuery('diagnosticosList', { estado: 'PUEBLA', periodo: 202606 },
        { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG });
    assert.equal(f.calls.length, 2);
    assert.match(f.calls[0].query, /v_diagnosticos_por_estado/);
    assert.match(f.calls[1].query, /FROM public\.consultas_exe/);
    assert.deepEqual(r, { rows: [{ diagnostico: 'B', casos: 1 }], source: 'raw', fallback: true });
});

test('runExeQuery: MV con error de Postgres (HTTP 200) → raw, y la MV queda apagada un rato', async () => {
    resetExeCoreState();
    const f = fakeFetch((q) => (/v_tratamientos/.test(q)
        ? { message: 'relation "public.v_tratamientos" does not exist' }
        : [{ tratamiento: 'X', casos: 2 }]));
    const opts = { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG };
    const r = await runExeQuery('tratamientos', { estado: 'PUEBLA', periodo: 202606, diagnostico: DIAG }, opts);
    assert.equal(r.source, 'raw');
    assert.equal(r.fallback, true);
    assert.equal(f.calls.length, 2);
    // siguiente consulta MV elegible: ya no intenta la vista
    await runExeQuery('detalleDiagnostico', { estado: 'PUEBLA', periodo: 202606, diagnostico: DIAG }, opts);
    assert.match(f.calls[2].query, /FROM public\.consultas_exe/);
    resetExeCoreState();
});

test('runExeQuery: búsqueda MV vacía NO cae a raw (como el legado)', async () => {
    resetExeCoreState();
    const f = fakeFetch(() => []);
    const r = await runExeQuery('diagnosticosSearch', { estado: 'PUEBLA', periodo: 202606, term: 'gripe' },
        { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG });
    assert.equal(f.calls.length, 1);
    assert.deepEqual(r.rows, []);
});

test('runExeQuery: source forzado no usa respaldo', async () => {
    resetExeCoreState();
    const f = fakeFetch(() => []);
    const r = await runExeQuery('diagnosticosList', { estado: 'PUEBLA', periodo: 202606, source: 'mv' },
        { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG });
    assert.equal(f.calls.length, 1);
    assert.equal(r.source, 'mv');
});

test('runExeQuery: descubre los periodos MV si config no los trae', async () => {
    resetExeCoreState();
    const f = fakeFetch((q) => {
        if (/^SELECT MAX\(periodo\)::bigint AS periodo FROM public\.v_diagnosticos_por_estado$/.test(q)) return [{ periodo: 202606 }];
        if (/exe_periodos_disponibles/.test(q)) return [{ periodo: 202606 }, { periodo: 202605 }];
        return [{ diagnostico: 'C', casos: 9 }];
    });
    const opts = { url: URL_EXE, fetchImpl: f.impl };
    const r = await runExeQuery('diagnosticosList', { periodo: 202606 }, opts);
    assert.equal(r.source, 'mv');
    assert.equal(f.calls.length, 3);
    assert.match(f.calls[2].query, /FROM public\.v_diagnosticos_por_estado WHERE periodo = 202606/);
    // cacheado: la segunda no vuelve a descubrir
    await runExeQuery('diagnosticosList', { periodo: 202605 }, opts);
    assert.equal(f.calls.length, 4);
    assert.match(f.calls[3].query, /FROM public\.consultas_exe/);
    resetExeCoreState();
});

test('runExeQuery: consulta que no aplica no llama al webhook', async () => {
    const f = fakeFetch(() => []);
    const r = await runExeQuery('incidenciasCp', { estado: 'PUEBLA', diagnostico: DIAG },
        { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG });
    assert.deepEqual(r, { rows: [], source: null, fallback: false, skipped: true });
    assert.equal(f.calls.length, 0);
});

test('runExeQuery: 400 con parámetros malos, 502 con el webhook caído', async () => {
    const f = fakeFetch(() => ({ status: 500, body: 'boom' }));
    await assert.rejects(runExeQuery('nope', {}, { url: URL_EXE, fetchImpl: f.impl }), (e) => e.status === 400);
    await assert.rejects(runExeQuery('diagnosticosList', { estado: 'X' }, { url: URL_EXE, fetchImpl: f.impl }),
        (e) => e.status === 400);
    assert.equal(f.calls.length, 0);
    await assert.rejects(runExeQuery('maxPeriodo', {}, { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG }),
        (e) => e.status === 502 && /HTTP 500/.test(e.message));
    const down = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(runExeQuery('maxPeriodo', {}, { url: URL_EXE, fetchImpl: down, config: MV_CFG }),
        (e) => e.status === 502);
});

test('runExeQuery: timeout del webhook → 504', async () => {
    const hang = (url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    await assert.rejects(runExeQuery('maxPeriodo', {}, { url: URL_EXE, fetchImpl: hang, timeoutMs: 20, config: MV_CFG }),
        (e) => e.status === 504);
});

test('runExeQuery: respuesta {success:true} sola cuenta como vacía', async () => {
    const f = fakeFetch(() => [{ success: true }]);
    const r = await runExeQuery('maxPeriodo', {}, { url: URL_EXE, fetchImpl: f.impl, config: MV_CFG });
    assert.deepEqual(r.rows, []);
});

test('webhook: N8N_EXE_URL manda; vacío o sin definir, el contenedor de desarrollo', async () => {
    const { exeWebhookUrl, EXE_WEBHOOK_DEFAULT } = await import('../../netlify/functions/lib/exe-core.mjs');
    assert.equal(exeWebhookUrl({ N8N_EXE_URL: 'https://n8n.example.test/webhook/exe' }), 'https://n8n.example.test/webhook/exe');
    assert.equal(exeWebhookUrl({ N8N_EXE_URL: '  ' }), EXE_WEBHOOK_DEFAULT);
    assert.equal(exeWebhookUrl({}), EXE_WEBHOOK_DEFAULT);
    assert.match(EXE_WEBHOOK_DEFAULT, /^https:\/\/containern8nappdev\..*\/webhook\/exe$/);
});

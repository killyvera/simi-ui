# Tarjeta de ventas en el mapa — plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** una pregunta de ventas por voz en el mapa siempre recibe respuesta hablada + tarjeta, vía atajo SQL o n8n SIMIBOT-UI.
**Architecture:** n8n SIMIBOT-UI envuelve SIMIBOT-PRESIDENCIA y devuelve el contrato de tarjeta; `/api/simibot` lo proxya; el
atajo SQL produce el mismo contrato; `map-datos-card.js` lo pinta en `#globe`.
**Tech Stack:** n8n (MCP, Workflow SDK), Node ESM (serve.js, Netlify functions), JS de navegador sin bundler, node:test.
**Spec:** `docs/superpowers/specs/2026-12-01-tarjeta-ventas-mapa-design.md`

## Global Constraints
- Contrato de tarjeta exactamente como en el spec (`ok, fuente, titulo, periodo, cifra{etiqueta,valor,moneda}, secundarias[], tabla{columnas,filas≤10}, voz, texto, chart`).
- SIMIBOT-PRESIDENCIA no se modifica. sessionId `simibot-ui-<id>`.
- Timeout del proxy 60 s; el navegador nunca llama a n8n directo.
- Monedas: MXN para México; USD para COL, CHL, USA.

## Review Focus
1. Presidencia responde sin tabla markdown (saludo, "no encontré") → tarjeta con `texto` y `voz`, `cifra: null`.
2. n8n tarda >60 s o cae → Simi dice que no pudo, la tarjeta muestra error, el mic sigue usable.
3. Dos preguntas seguidas → la respuesta vieja no pisa a la nueva (token de petición).
4. Tabla con importes "$7,564,000,073 MXN" → `cifra.valor` numérico y moneda correcta.
5. Pregunta con estado ("venta de Jalisco") → va a datos, no vuela el mapa.

---

### Task 1: Formato tarjeta (función pura compartida)
**Files:** Create `netlify/functions/lib/tarjeta-core.mjs`; Test `scripts/tests/tarjeta.test.mjs`
**Produces:** `markdownATarjeta(md: string, voz?: string, chart?: string|null) -> Tarjeta`; `datosATarjeta(plan, r) -> Tarjeta` (desde el resultado del atajo); `parseImporte(s) -> {valor:number, moneda:string}|null`.
- [ ] Tests: tabla de venta → `cifra.valor === 7564000073`, `moneda 'MXN'`; tabla USA por canal → `tabla.filas.length` = canales, total como cifra; markdown sin tabla → `cifra null`, `texto` = md; >10 filas → recorta a 10; `parseImporte('$870,853 USD')`.
- [ ] Implementar; el mismo código va pegado en el nodo Code de n8n (Task 2).
- [ ] `node --test scripts/tests/` pasa.

### Task 2: Workflow n8n SIMIBOT-UI
- [ ] `get_user_preferences`, `get_workflow_sdk_reference`.
- [ ] Crear: Webhook POST `simibot-ui` (responseNode) → HTTP POST `…/webhook/simibot-presidencia` `{chatInput, sessionId}` timeout 90 s → Code "Formato tarjeta" (markdownATarjeta) → Respond JSON.
- [ ] Validar, publicar, probar con "dame la venta de jalisco" y "cómo va simipet"; revisar que el contrato salga lleno.

### Task 3: Proxy `/api/simibot`
**Files:** Create `netlify/functions/simibot.mjs`, `netlify/functions/lib/simibot-core.mjs`; Modify `web/serve.js`, `netlify.toml`
**Produces:** `POST /api/simibot {pregunta:string≤500, sessionId:string} -> Tarjeta`; URL en `N8N_SIMIBOT_UI_URL` (default al webhook prod).
- [ ] Test: pregunta vacía/larga → 400; respuesta sin contrato → `markdownATarjeta` de respaldo.

### Task 4: Tarjeta en el mapa
**Files:** Create `web/map-datos-card.js` (+ estilos en el CSS del mapa); registrar en `web/app-files.js`, `scripts/check-colors.mjs`
**Produces:** `mostrarCargando(pregunta)`, `mostrarTarjeta(t: Tarjeta)`, `mostrarError(msg)`, `cerrarTarjeta()`.
- [ ] Estilo `ent-card`; ✕ cierra; token para que una respuesta vieja no pise la nueva.

### Task 5: Ruteo de voz
**Files:** Modify `web/voice-nlu.js` (run), `web/voice-datos.js`
- [ ] Si alt[0] es `datos.*` → datos primero (antes de mapCommand).
- [ ] `datosCommand`: atajo → `datosATarjeta`; si null → "déjame revisar" + `/api/simibot` → tarjeta + voz.
- [ ] Tests de `voice-datos.test.mjs` siguen pasando.

### Task 6: Verificación en navegador
- [ ] preview: frases de atajo y de n8n muestran tarjeta; consola sin errores; captura.

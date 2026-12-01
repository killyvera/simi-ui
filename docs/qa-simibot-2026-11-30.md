# QA SimiBot — WhatsApp vs Presidencia (30 nov 2026)

> **Corrección (1 dic):** el rótulo USD de Colombia y Chile **no** es error: la regla del negocio (V_COL/V_CHL) fija
> USD. La regla `[MONEDA]` agregada a Presidencia el 30 nov es incorrecta. Los hallazgos de WhatsApp revisados contra el
> registro están en [informe-simibot-whatsapp-2026-12-01.md](informe-simibot-whatsapp-2026-12-01.md).

Fuente: `public.n8n_chat_histories` (Postgres de n8n, el mismo de EXE). 11,533 mensajes, 1,407 sesiones →
5,123 pares pregunta→respuesta: WhatsApp 3,142 · Presidencia 391 · otros canales (Teams/avatar) 1,590.
Valores esperados calculados con SQL directo, periodo vivo **202611**, con las reglas del RAG
(cifra principal = `impproy`, acumulado = `impacum`).

## 1. Batería y resultado en Presidencia (corrida en vivo, 30 nov)

| # | Pregunta | Esperado | Presidencia | |
|---|---|---|---|---|
| 1 | dame la venta | Proy $7,564,000,073 · Acum $6,932,646,076 | igual | ✅ |
| 2 | dame la venta por pais | MEX 7,564,000,073 · CHL 42,534,763 · COL 870,853 | igual | ✅ |
| 3 | dame la venta de colombia | 870,853 · 840,644 | igual | ✅ |
| 4 | dame la venta de chile | 42,534,763 · 37,958,105 | igual | ✅ |
| 5 | dame la venta de usa | CVS 294,915 · SHOPIFY 54,747 · SIMILANDIA 53,128 · EVENTO 29,202 · AMAZON 23,165 | CVS y EVENTO repetidos en 7 renglones sin sumar (CVS $21,445, $9,547…) | ❌ |
| 6 | dame la venta de similandia usa | canal SIMILANDIA USA: $53,128 USD | 5 tiendas SIMILANDIA de **México**, $11,608,250 | ❌ atajo |
| 7 | venta de mexico del mes anterior | 6,805,373,813 | igual | ✅ |
| 8 | compara vs mes anterior | 7,564,000,073 vs 6,805,373,813 · **+11.15 %** | cifras bien, no da el % | ⚠️ |
| 9 | venta por division de mexico | FRANQUICIAS 5,601,402,475 · SUCURSALES 1,962,597,598 | unidades "DIVISION DEL NORTE" $4,547,038 | ❌ atajo |
| 10 | top 5 estados | EDOMEX 760,366,525 · CDMX 737,924,667 · VER · NL · JAL | igual | ✅ |
| 11 | dame la venta de jalisco | $386,609,741 (584 unidades) | 7 unidades con "JALISCO" en el nombre, $7,216,504 | ❌ atajo |
| 12 | top 5 de unidades | SIMILANDIA CENTRO 5,968,623 · TLALPAN 2 · CD. JUAREZ 1 · MIRAMONTES 1 · AV. CENTRAL 1 | "UNIDADES HABITACIONALES, HGO" $352,197 | ❌ atajo |
| 13 | ticket promedio de mexico | $154.27 · 49,030,338 tickets | igual | ✅ |
| 14 | isla de holbox nov y oct | farmacia: oct 511,833 · nov 602,271 | solo noviembre, mezcla café+simipet+farmacia | ❌ atajo |
| 15 | dame la venta de simipet | proy 12,984,757 · acum total 12,541,839 (consultas 1,838,700 · proced 1,030,600 · productos 10,703,139) | rotula "Acumulado" $10,703,139 (solo productos) | ❌ |
| 16 | dame la venta de simicafe | 6 cafeterías, SIMICASA 965,194 … HOLBOX 143,597 | igual | ✅ |
| 17 | dame la venta sss | 66,923,794 | igual | ✅ |
| 18 | que cuota alcanzo mexico este mes | 7,564,000,073 → ALTA (alta 7.4 MM, super 7.7 MM) | ALTA, 98.2 % hacia SUPER | ✅ |
| 19 | top 5 productos | DAPAGLIFLOZINA 75,991,682 · CEFTRIAXONA · GUAIFEN · PINAVERIO · ESPORAS | igual | ✅ |
| 20 | dame la venta de paracetamol | 22 SKUs, $182,427,953 | 3 SKUs, "más de 70 millones" | ⚠️ |
| 21 | venta de peluches en usa | negarse: USA solo por canal | se negó bien | ✅ |
| 22 | venta anual estimada 2026 mexico | ene–nov reales + dic estimado | ene–nov cuadran | ✅ |

**Presidencia: 13 ✅ · 2 ⚠️ · 7 ❌ (59 % correcto).** 5 de los 7 errores son el atajo de lugar.

## 2. WhatsApp vs Presidencia en el histórico (misma pregunta, mismo día)

18 casos. Coinciden en la mayoría ("dame la venta", cuotas, SSS, simipet en junio). Diferencias:

| Día | Pregunta | WhatsApp | Presidencia |
|---|---|---|---|
| 30 nov | dame la venta | **$248,910,000** (#29607) ❌ — minutos antes dio $7,564,000,073 | $7,564,000,073 ✅ |
| 30 nov | dame simipet | desglose completo, acum 12,541,839 ✅ | "Acumulado" 10,703,139 ❌ |
| 4 sep | dame la venta | $6,653,000,057 (mes) ✅ | tabla anual ene–dic ❌ |
| 13 oct | dame la venta | $6,838,000,099 | $6,819,000,133 (horas distintas; revisar) |

## 2b. WhatsApp contra la batería (solo histórico, flujo sin tocar)

WhatsApp no se corrió en vivo. Se tomaron sus respuestas reales más recientes a cada pregunta de la batería. Comparación
exacta solo donde se puede: respuestas de hoy (30 nov) o de meses ya cerrados. En el mes en curso la proyección cambia
día a día; ahí se revisa que el orden de magnitud y la lógica sean correctos.

| Pregunta | Respuesta WhatsApp (fecha, #id) | Verificación | |
|---|---|---|---|
| dame la venta | 30 nov #29631/#29651: 7,564,000,073 · 6,932,646,076 | exacto | ✅ |
| dame la venta | 30 nov #29607: **248,910,000** | debió ser 7,564,000,073 | ❌ |
| venta sss | 30 nov #29603/#29627: 66,923,794 · 62,991,535 · 230,678 estudios | exacto | ✅ |
| simipet | 30 nov #29605/#29629: consultas 1,838,700 · proced 1,030,600 · productos 10,703,139 · acum total 12,541,839 · proy 12,984,757 | exacto y bien rotulado (mejor que Presidencia) | ✅ |
| venta anual estimada 2026 | 30 nov #29655: 84,328,963,161 vs 2025 75,991,398,781 (+11 %) | igual a Presidencia; 2025 exacto | ✅ |
| similandias de octubre | 24 nov #29171: 9,851,630 | exacto (mes cerrado) | ✅ |
| colombia mes anterior (julio) | 14 ago #26383: 816,772 | exacto, pero rotulado **USD** (son pesos colombianos) | ⚠️ |
| venta colombia | 3 nov #28659 **514,507** y #28671 **1,143,492** el mismo día | dos cifras distintas para lo mismo, ambas en "USD" | ❌ |
| venta por estado | 6 nov #28713: total **13,874,481,802**, EDOMEX 1,408,583,447 | casi el doble (el país entero ~7.4 MM ese día): suma duplicada | ❌ |
| venta usa | 3 nov #28669 / 26 nov #29349: un renglón por canal, total = suma | agrega bien por canal (Presidencia hoy no) | ✅ |
| por división (oct) | 26 oct #28525: FRA 5,039,711,472 · SUC 1,761,288,654 | cierre: 5,043,161,353 · 1,762,212,459 (mes vivo, cuadra) | ✅ |
| top unidades de jalisco (sep) | 29 sep #27715: total 352,174,198 | cierre 350,909,334 (mes vivo, cuadra) | ✅ |
| cuota | 4 nov #28677: ALTA, 96.3 % hacia SUPER | lógica correcta | ✅ |
| paracetamol | 14 sep #27423: total 157,444,045 con todas las presentaciones | completo (Presidencia hoy da 3 de 22) | ✅ |
| holbox | 23 nov #28867: SIMIPET Holbox 49,126 · 20,934 | responde solo el negocio pedido | ✅ |

**WhatsApp (histórico): 11 ✅ · 1 ⚠️ · 3 ❌.** Sus errores son de consulta puntual (cifra rara, suma duplicada,
moneda), no de ruteo. Donde Presidencia falla por el atajo de lugar (jalisco, división, unidades, similandia, holbox),
WhatsApp contesta bien porque no tiene ese atajo.

## 3. Causas

1. **Atajo de lugar en Presidencia** (`Termino Lugar` → `Buscar Lugar` → `Inyectar Lugar` → `Es Lugar?` → `Respond Web`).
   Toma toda palabra de ≥ 4 letras que no esté en `STOP`, la busca con ILIKE en `unidad`/`ciudadinegi` y, si hay filas,
   responde sin pasar por el agente. Por eso "division", "jalisco", "unidades", "similandia" se vuelven nombres de
   sucursal. Además siempre usa el periodo actual (ignora "octubre") y no existe en WhatsApp: es la diferencia principal
   entre los dos flujos.
2. **USA sin agregar** (agente): agrupa por `cveunidad` en vez de `canal`; CVS y EVENTO salen repetidos.
3. **SIMIPET**: rotula `impacum` (solo productos) como acumulado total; el total es `total_acum`.
4. **WhatsApp 30 nov**: cifra inventada / de otra tabla en "dame la venta" (revisar ejecución de #29607).
5. **WhatsApp, venta por estado (6 nov)**: total casi al doble; probable JOIN que duplica filas (p. ej. con metas o
   mismas tiendas) antes del SUM.
6. **Moneda**: WhatsApp rotula Colombia y Chile en "USD"; son COP y CLP (Presidencia lo dice bien).
7. Respuestas incompletas: crecimiento sin %, paracetamol con 3 de 22 SKUs (Presidencia).

## 3b. Corrección en Presidencia (30 nov, versión publicada `30058148`)

Solo se tocó SIMIBOT-PRESIDENCIA (`sdbOYWUf3ue224Kw`); WhatsApp sin cambios. Versión previa para revertir: `5c88d93e`.

- **`Termino Lugar`**: el atajo solo se activa con "venta de/del/en <lugar>" (opcionalmente "de <mes en curso>" o
  "este mes"). Si la frase trae otro mes, país, estado, división, unidades, top/ranking, comparativo, producto, cuota,
  SIMIPET/SIMICAFE o canal, va al agente. Probado contra el histórico: "Holbox/Tulum/Polanco de noviembre" siguen usando
  el atajo.
- **Reglas prioritarias del agente**: USA por canal; SIMIPET con Acumulado = `SUM(total_acum)` y desglose; comparativos
  con diferencia y %; producto con todas las presentaciones y total; moneda por país.

Re-corrida de los casos que fallaban:

| # | Pregunta | Ahora | |
|---|---|---|---|
| 5 | venta de usa | 5 canales, uno por renglón (CVS 294,915 · SIMILANDIA 63,672 · SHOPIFY 54,747 · AMAZON 23,165 · EVENTO 20,766) = SQL directo | ✅ |
| 6 | similandia usa | canal SIMILANDIA USD 63,672 | ✅ |
| 8 | compara vs mes anterior | +758.6 M, **11.15 %** | ✅ |
| 9 | por división | FRA 5,602,111,234 · SUC 1,961,888,949 | ✅ |
| 11 | jalisco | 386,598,077 | ✅ |
| 12 | top 5 unidades | SIMILANDIA CENTRO, TLALPAN 2, CD. JUAREZ 1, MIRAMONTES 1, AV. CENTRAL 1 | ✅ |
| 14 | holbox nov y oct | nov 601,801 · oct 511,833 | ✅ |
| 15 | simipet | Acumulado 12,541,839 + consultas/proced/productos | ✅ |
| 20 | paracetamol | top 10 + total todas las presentaciones 181,693,773 | ✅ |

(Las cifras del mes vivo se movieron unos pesos respecto a la mañana; el esperado de USA de la sección 1 estaba
desactualizado, el SQL directo de esta tarde da exactamente lo que responde el bot.)
Control: "dame la venta" y "Colombia" siguen bien (Colombia ahora en COP); "Holbox de noviembre" sigue por el atajo.

**Presidencia después de la corrección: 22 de 22.**

Pendiente en WhatsApp (no se tocó, por instrucción): moneda USD en Colombia/Chile, suma duplicada en venta por estado
y la cifra suelta de "dame la venta" del 30 nov. Las mismas reglas prioritarias se pueden copiar a su agente.

## 4. Cómo repetir

Scripts en el scratchpad de la sesión: `q.mjs` (SELECT por el webhook de EXE), `truth.mjs` (valores esperados),
`run-pr.mjs` (batería contra `/webhook/simibot-presidencia`, formato web: no envía WhatsApp).
WhatsApp no se corrió en vivo: responde por Whapi a un `chat_id` real.

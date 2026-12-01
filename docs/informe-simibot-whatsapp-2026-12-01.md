# Informe SimiBot: hallazgos en el flujo de WhatsApp y cómo se corrigió Presidencia

**Fecha:** 1 dic 2026 · **Para:** responsables del flujo SIMIBOT WHATSAPP (`WhKkpWzgOD6mhBfe`)
**Fuente:** `public.n8n_chat_histories` (Postgres de n8n) y SQL directo a las tablas de venta, periodo vivo **202611**.

El flujo de WhatsApp **no se modificó ni se ejecutó**: responde por Whapi a números reales. Sus hallazgos salen del
registro de conversaciones reales y se confirmaron con SQL. El flujo de Presidencia (`sdbOYWUf3ue224Kw`) sí se corrió en
vivo el 1 dic (23 preguntas, sesiones `digitalroom-qa-mx4zrs2y-*`, registros #30159–#30214) para comparar.

## 1. Resumen

| | Resultado |
|---|---|
| WhatsApp: errores confirmados | **3** (cifra inventada en "dame la venta", total por estado duplicado, total USA sin EVENTO) |
| WhatsApp: sospechas descartadas | 3 (moneda USD, dos cifras de Colombia el 3 nov, canal de Simiwellness) |
| Presidencia hoy (después de su corrección del 30 nov) | 20 ✅ · 3 ⚠️ · 0 ❌ de 23 (la ⚠️ de moneda se corrigió después, ver §6) |

## 2. Errores confirmados en WhatsApp

Los registros se citan por `id` de `n8n_chat_histories` (pregunta → respuesta). Se omiten los teléfonos de las sesiones.

### H1. "Dame la venta" responde una cifra inventada

- **Registro:** #29607 → #29608 (30 nov, 09 h).
- **Respuesta:** "Venta proyectada del periodo Noviembre 2026 **$248,910,000**".
- **Correcto:** $7,564,000,073 proyectado · $6,932,646,076 acumulado. El mismo usuario lo recibió bien en #29601 minutos
  antes y en #29631 después.
- **Por qué es error:** la cifra es redonda a miles y no corresponde a ninguna suma de `ventas_sucursales`. El juez del flujo
  lo detectó: #29609 es un `[REINTENTO] Tu respuesta anterior no ejecuto SQL…` y #29610 ya trae la cifra correcta.
- **A revisar:** si la primera respuesta llegó al usuario antes del reintento. El usuario volvió a preguntar (#29631),
  lo que sugiere que sí.

### H2. "Ventas por estado" suma casi el doble

- **Registro:** #28713 → #28714 (6 nov, 15 h), pregunta "Dam el as ventas por estado".
- **Respuesta:** proyectado **$13,874,481,802**, acumulado **$7,715,601,523**; EDOMEX $1,408,583,447; todos los estados
  con "variación vs año anterior" entre **+111 % y +121 %**.
- **Por qué es error:**
  - El acumulado al 6 de noviembre ($7,716 M) es mayor que el acumulado de **todo** noviembre al cierre
    ($6,938 M, SQL del 1 dic). Es imposible.
  - El proyectado de todo el país terminó en $7,564 M; EDOMEX cerró en $760.5 M (la respuesta da $1,408.6 M, 1.85×).
  - Un crecimiento de +116 % parejo en los 32 estados es otra señal de filas multiplicadas.
- **Causa probable:** el SQL une la venta con otra fuente (año anterior, metas o un catálogo con varias filas por estado o
  unidad) **antes** del `SUM`, y las filas se duplican.
- **Referencia:** Presidencia, misma pregunta el 1 dic (#30183 → #30184): 32 estados que suman $7,564,000,181, igual al
  total del país.

### H3. Total de USA sin el canal EVENTO

En 6 respuestas del 30 nov por la tarde a "venta de USA/Estados Unidos por canal", el total proyectado no es la suma de
su propio desglose en 4 de ellas:

| Registro | Total proyectado publicado | Suma del desglose | Diferencia |
|---|---:|---:|---|
| #30062 | 425,955 | 455,157 | −29,202 = EVENTO |
| #30064 | 425,955 | 455,157 | −29,202 = EVENTO |
| #30070 | 425,955 | 457,266 | −31,311 = EVENTO |
| #30078 | 425,955 | 457,266 | −31,311 = EVENTO |
| #30092 | 457,265 | 457,266 | ✅ |
| #30098 | 436,499 | 457,265 | −20,766 = EVENTO |

- El acumulado ($429,581) **sí** incluye EVENTO, por eso en #30062/#30064/#30070 el acumulado sale mayor que el proyectado.
- Su contexto ya dice que EVENTO "es un canal NORMAL y SI CUENTA en los totales"; el agente no lo aplica de forma estable.

## 3. Sospechas que se revisaron y no son error

| Sospecha | Registro | Conclusión |
|---|---|---|
| Colombia y Chile rotulados en USD | #26384, #30083, #30093 | **No es error.** El contexto del negocio (alcances V_COL y V_CHL) fija "Moneda: USD". En el informe del 30 nov esto se marcó mal como error. |
| Dos cifras distintas de Colombia el 3 nov (514,507 y 1,143,492) | #28660, #28672 | **No confirmable.** Las respuestas son de las 03 h y las 09 h; entre ambas el acumulado pasó de 17,150 a 74,901, o sea que hubo carga de datos y la proyección del día 3 del mes es volátil. |
| Simiwellness en canal EVENTO (#30086) y luego en SIMILANDIA (#30096) | #30086, #30090, #30096 | **No es error del bot.** Esa tarde la tabla se reclasificó: EVENTO 31,311 − 10,545 = 20,766 y SIMILANDIA 53,128 + 10,545 = 63,673. Cada respuesta coincide con los datos de ese momento. Sí es inconsistente que en #30066 dijera que no existe detalle de Simiwellness y luego lo diera. |

## 4. Cómo se corrigió en Presidencia (referencia)

Presidencia tenía errores distintos, casi todos de su **atajo de lugar** (nodos `Termino Lugar` → `Buscar Lugar` →
`Inyectar Lugar` → `Es Lugar?`), que WhatsApp no tiene. Se corrigió el 30 nov (versión publicada `30058148`; versión
previa `5c88d93e`):

1. **Atajo de lugar acotado.** Solo se activa con "venta de/del/en <lugar>" y, opcionalmente, el mes en curso. Si la
   frase trae otro mes, país, estado, división, unidades, top, comparativo, producto, cuota, SIMIPET/SIMICAFE o canal, la
   pregunta va al agente. Antes "jalisco", "division", "unidades" y "similandia usa" se buscaban como nombres de sucursal.
2. **Reglas prioritarias al inicio del prompt del agente** (`SIMIBOT Agent` → `systemMessage`, bloque
   `=== REGLAS PRIORITARIAS ===`). Las que sirven para WhatsApp:

```text
[DEFAULT] Si el usuario pregunta solo "dame la venta" (o "la venta", "venta", "cuanta venta") sin nombrar negocio,
unidad ni pais, responde la venta PROYECTADA de MEXICO del MES EN CURSO (ventas_sucursales, pais MEX). No es la venta
anual. No la interpretes como SIMICAFE, SIMIPET, SSS ni otro negocio.
[USA] En public.ventas_usa agrupa SIEMPRE por canal: un renglon por canal con SUM(impproy) y SUM(imp), mas el total.
Nunca agrupes por cveunidad ni repitas un canal en varios renglones.
[SIMIPET] La columna "Acumulado" SIEMPRE es SUM(total_acum) (consultas + procedimientos + productos). impacum es SOLO
productos.
[COMPARATIVOS] Al comparar dos periodos muestra ambas cifras, la diferencia absoluta y la variacion en %.
[PRODUCTO] La venta de un producto o sustancia suma TODAS las presentaciones que coinciden y da el TOTAL de todas.
```

Resultado de Presidencia antes y después (mismas preguntas):

| Pregunta | Antes (30 nov) | Después (1 dic) |
|---|---|---|
| venta de jalisco | $7.2 M (7 sucursales con "JALISCO" en el nombre) | $386,598,077 ✅ |
| venta por división | sucursales "DIVISION DEL NORTE" | FRA 5,602,111,234 · SUC 1,961,888,949 ✅ |
| top 5 unidades | "UNIDADES HABITACIONALES" | 2391, 231, 37, 56, 71 ✅ (sin nombre, ver ⚠️) |
| holbox nov y oct | solo noviembre, mezclado | nov 601,801 · oct 511,833 ✅ |
| similandia usa | 5 tiendas de México | canal SIMILANDIA 60,879 USD ✅ |
| venta de usa | canales repetidos sin sumar | 5 canales, uno por renglón ✅ |
| simipet | "Acumulado" = solo productos | Acumulado 12,989,124 + desglose ✅ |
| compara vs mes anterior | sin % | +758,626,370 · **+11.15 %** ✅ |
| paracetamol | 3 de 22 presentaciones | top 10 + total 181,693,773 ✅ |

## 5. Sugerencias para WhatsApp

| Hallazgo | Sugerencia |
|---|---|
| H1 | Agregar la regla `[DEFAULT]` de arriba. Además, que el juez bloquee el envío de una respuesta con cifras si no hubo SQL en el turno (hoy reintenta, pero la primera parece haber salido). |
| H2 | Regla: en desgloses por estado o unidad, la suma del desglose debe ser igual al total del país del mismo periodo; si no cuadra, rehacer el SQL. El comparativo contra el año anterior va con `SUM(...) FILTER (WHERE periodo = ...)` sobre la misma tabla, sin `JOIN` que multiplique filas. |
| H3 | Regla `[USA]` de arriba, más: "El total proyectado = suma de TODOS los canales del desglose, incluido EVENTO; el total acumulado se calcula igual." |

## 6. Pendientes en Presidencia (los encontró la corrida del 1 dic)

- ✅ **Moneda de Colombia y Chile (corregido el 1 dic).** En la corrección del 30 nov se agregó la regla `[MONEDA] …
  Colombia en COP, Chile en CLP`, que **contradecía la regla del negocio** (V_COL y V_CHL: "Moneda: USD"): Presidencia
  rotulaba $870,853 **COP** y $42,534,763 **CLP** (#30166, #30170). Se cambió por la regla de abajo (versión publicada
  `82dc793a`; previa `30058148`). Prueba en vivo: Colombia $870,853 USD, Chile $42,534,763 USD, México $7,564,000,183 MXN.

  ```text
  [MONEDA] Rotula cada importe con su moneda al final, por ejemplo "$7,564,000,073 MXN". Mexico en MXN; Colombia, Chile
  y USA en USD (asi vienen ventas_col, ventas_chl y ventas_usa, sin conversion). Nunca uses COP ni CLP.
  ```

  Sirve igual para WhatsApp: hoy ya rotula USD, pero sin regla explícita.
- ⚠️ **"Qué cuota alcanzó México este mes" el 1 de diciembre.** Respondió diciembre "SIN CUOTA" porque el mes de
  calendario ya cambió y aún no hay datos de 202612 (#30205 → #30206). Probablemente WhatsApp hace lo mismo el día 1.
  Conviene que "este mes" use el último periodo con datos.
- ⚠️ **Top 5 unidades** sale solo con la clave (2391, 231…), sin el nombre de la unidad.

## 7. Anexo: valores de referencia (SQL directo, 1 dic, 202611)

| Concepto | Proyección | Acumulado |
|---|---:|---:|
| México | 7,564,000,183 | 6,938,346,925 |
| Colombia (USD) | 870,853 | 840,644 |
| Chile (USD) | 42,534,763 | 37,958,105 |
| USA por canal | CVS 294,915 · SIMILANDIA 60,879 · SHOPIFY 57,127 · AMAZON 23,165 · EVENTO 20,766 | |
| Octubre México (cerrado) | 6,805,373,813 | |
| Jalisco | 386,598,077 | 354,634,541 |
| SIMIPET | 14,860,597 | 12,989,124 (consultas 1,903,650 · proced. 1,069,550 · productos 11,085,474) |
| Paracetamol (22 SKUs) | 182,456,841 | |

Las cifras del mes vivo cambian con cada carga; por eso solo se comparan respuestas contra el SQL del mismo momento o
contra meses cerrados.

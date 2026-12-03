# Tarjeta de ventas en el mapa (voz → datos → tarjeta)

## Para qué
En la sección del mapa, una pregunta de ventas por voz ("dame la venta de Jalisco", "cómo va SimiPet") se contesta
ahí mismo: Simi lo dice y aparece una tarjeta con la cifra y su desglose, sin salir del mapa ni abrir el chat.

## Metas / no metas
- Meta: toda pregunta de ventas recibe respuesta (rápida si es común, completa si no). Nunca "solo entiendo órdenes del mapa".
- Meta: una sola tarjeta para las dos fuentes (atajo SQL y n8n).
- No meta: cambiar el chat de texto, exportar CSV, gráficas nuevas (si n8n manda `chart` se muestra la imagen y ya).
- Anti-meta: dar una cifra equivocada (ej. la nacional cuando preguntaron por una unidad). Ante la duda, n8n.

## Enfoque elegido (opción 1)
Flujo n8n propio **SIMIBOT-UI** que *reutiliza* SIMIBOT-PRESIDENCIA en vez de clonarlo:
`Webhook simibot-ui → HTTP a /webhook/simibot-presidencia → Code "Formato tarjeta" → Respond JSON`.
Las reglas de negocio siguen en un solo lugar. Descartados: clon completo (55 nodos, las reglas se separan) y
pedirle JSON a Presidencia (tocaría su prompt).

## Contrato de la tarjeta (lo devuelve SIMIBOT-UI y también el atajo SQL)
```json
{ "ok": true, "fuente": "n8n|sql", "titulo": "Venta de Jalisco", "periodo": "Noviembre 2026",
  "cifra": { "etiqueta": "Proyección", "valor": 386598077, "moneda": "MXN" },
  "secundarias": [{ "etiqueta": "Acumulado", "valor": 354000000, "moneda": "MXN" }],
  "tabla": { "columnas": ["Estado", "Proyección"], "filas": [["Jalisco", "$386,598,077 MXN"]] },
  "voz": "La venta de Jalisco en noviembre es de 386.6 millones de pesos.",
  "texto": "markdown original de Presidencia (respaldo)", "chart": null }
```
Si el markdown no trae tabla, la tarjeta muestra `texto` resumido y `voz`.

## Piezas
- **n8n**: workflow nuevo SIMIBOT-UI (sessionId `simibot-ui-<id>`). Presidencia queda intacto.
- **Servidor**: `/api/simibot` (serve.js + función Netlify) reenvía `{ pregunta, sessionId }` a `N8N_SIMIBOT_UI_URL`, timeout 60 s.
  El navegador nunca habla directo con n8n.
- **Mapa**: `web/map-datos-card.js` — tarjeta en `#globe` con el estilo de la ficha de entidad (`ent-card`): estado
  "Consultando…", resultado, cerrar con ✕; la reemplaza la siguiente pregunta.
- **Ruteo de voz** (`voice-nlu.js`): si la interpretación más probable es `datos.*`, va a datos aunque otra alternativa
  parezca orden de mapa. Datos = atajo SQL (`planDatos`) y, si devuelve null, SIMIBOT-UI. Simi dice "déjame revisar"
  mientras espera.

## Pendiente (decidido dejarlo así por ahora)
- Identidad: Presidencia entra como el teléfono del CEO para la web; la UI hereda esos permisos.
- Regla EVENTO de USA: se sigue el contexto actual (sin EVENTO en la proyección del mes en curso).

## A criterio del constructor
Diseño fino de la tarjeta, parseo del markdown, mensajes de error/timeout.

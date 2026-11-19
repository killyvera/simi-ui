# Modo ExE diagnósticos

Porte a simi-ui del sistema ExE de Digital Room (`Z:\exeEstadoModal.js`, `exeGeoBoundaries.js`, `exeVirality.js`), completo y con el
estilo del mapa de simi-ui. Rama `modo-exe`. Plan y fases: `docs/superpowers/plans/2026-11-19-modo-exe.md`.

## Cómo se usa

- En el globo, la pestaña **ExE** (debajo del botón de cerrar) entra al modo. Se apagan y se recuerdan las vistas normales
  (unidades, países, estados, competencia) y se ocultan su ficha, su leyenda, el buscador y el selector de país. Volver a tocar la
  pestaña sale del modo y todo regresa como estaba.
- Niveles: **país → estado → municipio → punto** (CP o unidad). Un clic en el mapa baja un nivel; un clic fuera, la flecha o Escape
  suben uno. La ruta de la ficha (México › Estado › Municipio) lleva directo a cualquier nivel de arriba.
- Vistas: en el país, **Estados** (coropleta) o **Calor**; en un estado o municipio, **Municipios**, **CP**, **Unidad** o **Calor**.
- La ficha lleva el diagnóstico (anterior / siguiente y buscador sin acentos), periodo, sexo y edad. En país y estado suma el perfil
  (barras de edad y sexo que filtran al tocarlas), el medicamento, las unidades que atendieron y la venta nacional del producto
  principal.

## Datos

- El navegador nunca manda SQL: pide consultas por nombre (`POST /api/exe` con `{ q, params }`, `web/exe-api.js`). El servidor
  valida cada parámetro con lista blanca y arma el SQL en `netlify/functions/lib/exe-core.mjs`, el mismo texto que los constructores
  de Digital Room (`node scripts/check-exe-parity.mjs` lo compara contra el original). Lo manda al webhook n8n de `N8N_EXE_URL`
  (en `.env` local o en el panel de Netlify; sin ella, el contenedor n8n de desarrollo, `EXE_WEBHOOK_DEFAULT`) y aplica el mismo respaldo vista materializada → `consultas_exe`.
- Único desvío intencional del SQL: la búsqueda de diagnósticos compara sin acentos de los dos lados (`likeTerm`).
- La base no trae coordenadas: la unidad se ubica con `/map/unidades.geojson` (clave con ceros a la izquierda) y el CP en el centro
  de sus farmacias ponderado por casos (`web/exe-points.js`).
- Municipios: filas de la base ↔ polígonos de `/map/municipios.geojson` con las variantes, alias y la regla de prefijo del original
  (`web/exe-muni-match.js`). Si el municipio se llama como su estado, el filtro SQL no aplica y los puntos se recortan con su polígono.

## Colores

- Matriz de viralidad 5×5 (probabilidad = quintil entre entidades; importancia = % del total, relativa con más de 40 entidades),
  porte de `exeVirality.js` en `web/exe-virality.js`. Los 4 colores son tokens de datos: `--data-exe-risk-0..3`, más
  `--data-exe-accent` y `--data-exe-stroke-cp` / `--data-exe-stroke-unidad` (bloque de datos de `tokens.css`, igual en todos los modos).
- Círculos: radio log1p entre el mínimo y el percentil 90 con raíz (5-26 px según el zoom, +2 en CP). Calor: capa `heatmap` de
  Mapbox, peso `casos^0.55 × 1.65`, huella de 4.2 km en un estado y 5.6 km en el país, tope de 700 / 1200 puntos.

## Módulos (`web/`)

| Archivo | Qué hace |
|---|---|
| `exe-mode.js` | Entrar / salir, niveles, vistas y carga de datos. Lo importa `stage.js` al primer clic en la pestaña. |
| `exe-api.js` | `exeQuery(q, params)`: caché 10 min, una petición en vuelo por clave, 3 a la vez, 2 reintentos (no en 400 / 503). |
| `exe-state.js` | Estado único (periodo, diagnóstico, filtros, estado, municipio, vistas) con `onExe`. |
| `exe-layers.js` | Fuentes y capas propias `exe-*` (estados, municipios, círculos, calor); no tocan las capas normales. |
| `exe-card.js`, `exe-legend.js` | Ficha y leyenda con las piezas de la ficha y la leyenda del mapa (`ent-card`, `cl-card`, `cty-*`). |
| `exe-virality.js`, `exe-points.js`, `exe-muni-match.js` | Funciones puras con pruebas en `scripts/tests/`. |
| `exe.css` | Pestaña, ocultar lo normal, controles propios y acomodo de celular (panel abajo, leyenda compacta arriba). |

`stage.js` solo crea la pestaña y entrega a ExE `enter` / `exit` (guardar y restaurar vistas) y el encuadre del país.

## Operación

- Local: `node web/serve.js` (lee el `.env`). Node no recarga solo: tras cambiar `serve.js` o `exe-core.mjs` hay que reiniciarlo.
- El contenedor n8n de desarrollo arranca en frío: la primera consulta del día tarda 30-40 s y mientras despierta responde 404
  "Cannot POST /webhook/exe"; los reintentos lo recuperan.
- La función de Netlify espera 25 s por consulta (`netlify/functions/exe.mjs`).
- Pruebas: `node --test scripts/tests/` y `node scripts/check-colors.mjs`.

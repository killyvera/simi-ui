# Resumen, Estrategias y Chat con datos reales

Resumen, Estrategias y el Chat usan el mismo método de cartas apiladas con riel de iconos 3D y salen del mismo contrato de datos. Ya no hay cifras ilustrativas en estas tres vistas (`kpi-data.js` solo alimenta la demo de KPI).

## Piezas

| Archivo | Qué hace |
|---|---|
| `report-data.js` | Contrato de datos: carga `unidades.geojson`, `entidades.geojson` y `paises-data.json`, calcula todo y formatea (`fmt.*`). País activo compartido (`getScopeIso`, `setScopeIso`). |
| `viz.js` + `viz.css` | Componentes animados: `tile`, `gauge`, `donut`, `bars`, `pareto`, `quad`, `table`, `callout`, `list`. Reciben texto ya formateado y solo animan hacia él. |
| `report-panel.js` | Fábrica del panel (cartas apiladas, riel 3D, selector de país con banderas, recarga al cambiar de país). |
| `report-sections.js` | Cartas de Resumen (6) y Estrategias (6). |
| `chat-data.js` | Cartas del Chat (conversación + 5 temas), intenciones por palabras clave y contexto para la IA. |

## Contrato (reglas que no se negocian)

1. **Cumplimiento = importe proyectado ÷ meta.** El oficial (país, entidad) viene de Digital Room y no se recalcula. El de unidades se calcula solo sobre unidades con meta (`meta > 0`): Σ importe ÷ Σ meta. Pueden diferir y la carta *Composición* lo explica.
2. Dato ausente = `null` y se pinta `—`. Nunca 0 inventado. Sin dato no se dibuja la gráfica.
3. Las gráficas animan hacia el mismo texto del contrato (`countTo` termina en `format(v)`); nada se redondea dos veces.
4. Bandas del mapa (`BANDS`): ≥105, 103, 100, 97 y <97 %.
5. Dinero en la moneda del país (MXN, CLP, COP), sin conversión; desde un millón se muestra en M.
6. Todo porcentaje de unidades dice su base ("de 10 211 con meta").
7. **Dato** y **Sugerencia** se rotulan aparte: lo primero es una cifra del contrato; lo segundo, una regla simple sobre esas cifras.

## Hallazgos de los datos (corte oct 2026)

- México: 10 800 unidades en el mapa contra 10 807 farmacias oficiales; 589 sin meta (5.5 %). Cumplimiento oficial 97.8 %; solo de unidades con meta, 95.1 %.
- Chile: 688 unidades (= farmacias). 60 sin meta. Oficial 95.0 %; unidades con meta 90.3 %. Sucursales 83.1 % contra franquicias 96.0 %.
- Colombia: 74 unidades contra 86 farmacias; las entidades cubren 63.7 % del importe; 27 unidades con departamento vacío o mal escrito (p. ej. `CUDINAMARCA`); sin crecimiento por unidad.
- En los tres países la brecha de las unidades bajo 97 % está repartida: el 10 % de mayor brecha pone ≈ 26 % del total y la mitad se alcanza hacia el 25–28 % de las unidades.
- Verificaciones que corren al armar cada carta de cobertura: las bandas suman las unidades con meta y cada cumplimiento es importe ÷ meta.

## Chat

La conversación es la carta 0 del panel; una pregunta con datos abre su carta (panorama, entidad, unidades, brechas, cobertura) y el resto lo contesta la IA, que recibe un resumen de las cifras y la instrucción de no inventar otras (`context` en `/api/chat`).

## Layout

Con un panel de cartas abierto en pantalla horizontal, `home.html` reparte el ancho en cuatro espacios iguales g: borde, Simi, riel de iconos, carta y borde (`--dock-g`, `--dock-left`). La carta mide ≈ 45 % del ancho y g sale de lo que sobra (`dockLayout()`); la barra de texto del chat se centra bajo Simi sin llegar al riel.

Separación pareja `--sum-gap` entre riel, carta y bordes (más la holgura de inclinación `--sum-tilt`); iconos, banderas y puntos ≥ 44 px y 15 % más grandes que antes. Diseñado para 16:9. A 1920×1080 ninguna de las 18 cartas necesita scroll interno; a 1280×720 solo la carta de entidad del chat rebasa su alto (52 px, con scroll).

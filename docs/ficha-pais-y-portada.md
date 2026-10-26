# Ficha de país y portada del Resumen

Descripción detallada de las dos piezas de país que ve el usuario en Simi: la **ficha de país** del mapa y la **portada** de Resumen. Incluye de dónde sale cada cifra, cómo está armado cada bloque y cómo se compara el render con la propuesta de referencia.

---

## 1. Dónde vive cada pieza

| Pieza | Dónde aparece | Código |
|---|---|---|
| Ficha de país | Panel flotante a la derecha del globo, al elegir un país en la sección Mapa | `createEntidadCard()` → `showCountry()` en `web/map-entidades.js`; estilos en `web/ui.css` (`.ent-card.is-country`, `.cty-*`) |
| Portada | Primera carta de Resumen (icono de mapa en el riel 3D) | `RESUMEN[0]` en `web/report-sections.js`; mapa en `web/report-map.js`; estilos en `web/summary.css` (`.rp-hero*`, `.rm-*`) |

La ficha de entidad y la de unidad usan la misma tarjeta (`.ent-card`) pero **no** cambiaron: el rediseño aplica solo cuando `paint()` recibe `country: true`, que añade la clase `is-country`.

---

## 2. Datos

Todo sale del contrato de datos de `web/report-data.js`. Ninguna cifra se recalcula en la interfaz salvo las derivadas que se marcan abajo.

| Archivo | Qué aporta |
|---|---|
| `/map/paises-data.json` | Cifras oficiales por país: `NoFar` (farmacias), `Imp` (importe proyectado), `Meta`, `CumpMeta` (cumplimiento), `CrecTodas` (crecimiento año contra año), `Tick` (tickets), `PxF` (promedio por farmacia), `PxN` (promedio por nota), `Inv` (inventario), `Exc` (excedente), `PorCientoDesab` y `PorCientoDesabSinFaltante` (ya en porcentaje), `ImpAcum` y `TcksAcum` (Colombia). |
| `/map/unidades.geojson` | Unidades (farmacias del mapa) con `pais`, `imp`, `meta`, `cump`, `crec`, `estado`, `mun`, y ahora también `lon` y `lat` tomados de la geometría. |
| `/map/entidades.geojson` | Estados, regiones o departamentos con sus cifras oficiales. |
| `/map/outline-mx.json`, `-cl.json`, `-co.json` | Contorno del país como anillos `[lon, lat]`. Lo usa el brillo del globo y ahora también el mapa de la portada. |

Reglas que se respetan:
- `Cumplimiento = Importe ÷ Meta`. El oficial viene de Digital Room y no se recalcula; `check()` solo avisa si no cuadra.
- Dinero en pesos, pesos chilenos o pesos colombianos según el país, sin conversión.
- `CrecTodas` es **año contra año** (AvA = año vs. año). Por eso el texto dice "vs. año anterior" y no "vs. mes anterior" como en la propuesta.

Derivadas que sí calcula la interfaz:
- **Diferencia** = `Meta − Importe` (en Resumen se obtiene de `S.gapOfficial`).
- **Excedente en %** de la ficha de país = `Exc ÷ Imp`.
- **Municipios con unidades** = municipios distintos entre las unidades del país. No es el total oficial de municipios de la propuesta (2,478 en la imagen); en México da 1,265.

---

## 3. Ficha de país (globo, panel derecho)

Orden de arriba hacia abajo:

1. **Cabecera.** Etiqueta "Reporte de ventas" (sin mayúsculas), nombre del país en 1.5 rem negrita y "Corte oct 2026".
2. **Importe proyectado.** Cifra completa en MXN/CLP/COP, en 1.85 rem negrita, sin abreviar. Debajo, el crecimiento año contra año en verde (o rojo si es negativo).
3. **Medidor de meta.** Barra de cumplimiento coloreada con el acento de la cumplimiento (`--acc`), el monto de la meta a la derecha de su etiqueta, y "97.8% del objetivo" a la izquierda.
4. **Cuatro tarjetas en cuadrícula 2×2.** Farmacias (verde), Tickets (azul), Promedio por farmacia (violeta) y Promedio por nota (amarillo). Cada una con icono de Tabler y su cifra.
5. **Lista de crecimiento y desabasto.** Crecimiento AvA (verde o rojo), Excedente (verde), Desabasto a 7 días (rojo), Desabasto sin faltante (rojo) e Inventario. En Colombia la lista muestra en su lugar Importe acumulado y Tickets acumulados.
6. **Nota al pie.** "Acerca el mapa para ver las entidades."

Comportamiento:
- El panel conserva el efecto de inclinación con el puntero del diseño anterior.
- Al cambiar de país, el panel se desvanece y vuelve a entrar (ya existía).
- En móvil ocupa la parte inferior de la pantalla y se desplaza por dentro si no cabe.
- Con `prefers-reduced-motion` no hay animación en la barra.

---

## 4. Portada de Resumen

Es la primera carta del Resumen. La cabecera (`.rp-head`) es un bloque propio con el mapa del país como fondo a la derecha: el nombre del país con su bandera y el corte a la izquierda, y el selector de país con las tres cifras (farmacias, estados y municipios con unidades) a la derecha, todo encima del mapa. Debajo va el panel de importe y meta (`.rp-hero`). Orden de arriba hacia abajo:

1. **Encabezado.** Nombre del país, "Corte oct 2026 · 10,800 unidades en el mapa".
2. **Fila superior.** Bandera del país a la izquierda y **selector de país** a la derecha (menú desplegable con los tres países). Cambiarlo llama a `setScopeIso()`, así que el Resumen, Estrategias y el Chat cambian juntos.
3. **Importe proyectado.** Cifra completa con la moneda del país en pequeño, y el crecimiento año contra año.
4. **Meta.** Barra de cumplimiento con el porcentaje del objetivo, el monto de la meta y la **diferencia** (roja si falta, verde si sobra).
5. **Estados y municipios.** "32 estados · 1,265 municipios con unidades".
6. **Mapa del país.** Ver sección 5.
7. **Leyenda de bandas.** Las seis bandas de cumplimiento con su color y su conteo de unidades. Es el mismo código de color que el mapa.
8. **Cuatro cifras en cuadrícula 2×2** con el componente `tile()` de `viz.js`: Farmacias, Tickets, Promedio por farmacia y Promedio por nota.
9. **Fuente.** "Fuente: Digital Room, corte …" como en el resto de cartas.

Las demás cartas de Resumen (Indicadores, Composición, Territorio, Formato, Atención, Cobertura) siguen igual. Ya tienen gráficas: donas, barras, curva de Pareto y cuadrante de crecimiento frente a cumplimiento.

---

## 5. Mapa del país en OpenStreetMap

Archivo: `web/report-map.js`.

- **Librería.** Leaflet 1.9.4 desde cdnjs (`cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/`). Se carga una sola vez y se reutiliza.
- **Teselas.** `tile.openstreetmap.org`, con la atribución "© OpenStreetMap" visible en la esquina.
- **Sin teselas.** La versión final no dibuja teselas de OpenStreetMap: el mar es transparente y toma el color del fondo del panel. Lo que se ve es la silueta del país (`outline-<iso>.json`), los bordes de sus entidades (`entidades.geojson`, filtrados por `iso`) y las unidades. Los intentos anteriores con teselas tintadas dejaban franjas grises y no integraban con el panel. Si el equipo quiere OSM de nuevo, habría que añadirlo con cuidado y con atribución visible.
- **Fondo, no caja.** El mapa es fondo ilustrativo de la cabecera de la portada: ocupa la mitad derecha, no tiene borde ni fondo propio, y se desvanece hacia la izquierda con una máscara. Las cifras (país, estados, farmacias, municipios) van encima.
- **Brillo.** Cada unidad tiene un halo tenue (radio 4.5, opacidad 0.07) y un punto central (radio 1.5), del color de su banda. Así se leen como luces, como en la propuesta.
- **Contorno.** Polígono del país desde `outline-<iso>.json`, en SVG, con un brillo azul por CSS (`.rm-outline`).
- **Unidades.** Un punto por unidad con coordenadas, dibujado en canvas (para que miles de puntos no pesen), coloreado con el color de su banda de cumplimiento. Las unidades sin meta van en gris.
- **Encuadre.** Se ajusta al contorno con `fitBounds`. `zoomSnap: 0.05` permite zoom fraccionario, porque con el zoom entero por defecto el país quedaba a la mitad del alto. Se vuelve a encuadrar al cambiar el tamaño y otra vez a los 700 ms, cuando termina la animación de entrada de la carta.
- **Interacción.** Desactivada a propósito (sin arrastre, rueda ni zoom táctil), porque el panel se desliza con el dedo y el mapa no debe pelear con ese gesto.
- **Limpieza.** Al cambiar de país el mapa anterior se destruye (`live.destroy()`) para no dejar listeners.
- **Errores.** Si Leaflet o el contorno no cargan, la carta muestra "No se pudo cargar el mapa." y el resto sigue funcionando.

Riesgo a tener en cuenta: los tiles del servidor público de OpenStreetMap tienen política de uso. Para tráfico de producción conviene un proveedor de teselas con clave (MapTiler, Stadia, o un servidor propio). Hoy el uso es bajo, pero debe revisarse antes de un lanzamiento grande.

---

## 6. Comparación con la propuesta

| Elemento | Propuesta | Render actual | Estado |
|---|---|---|---|
| Encabezado con nombre del país y corte | "México", "Corte: octubre 2026" | "México", "Corte oct 2026", con bandera | Igual, con formato de fecha corto |
| Mapa del país | Mapa oscuro estilizado con nodos luminosos | Mapa de OSM tintado en azul con puntos por banda y contorno brillante | Cercano. El fondo sale más gris que el azul marino de la propuesta |
| Selector de país | Menú desplegable arriba a la derecha | Menú desplegable en la portada, más los círculos con bandera en el pie de cada carta | Igual en función; la ubicación difiere |
| Importe proyectado grande | Cifra completa con delta | Cifra completa con delta | Igual, con el delta año contra año |
| Meta y cumplimiento | Barra, porcentaje y diferencia | Barra, porcentaje, meta y diferencia | Igual |
| Estados, municipios y farmacias del encabezado | 32 · 2,478 · 10,807 | 32 estados · 1,265 municipios con unidades · 10,800 unidades | Municipios distintos: la propuesta usa el total oficial y el render, solo los municipios con unidades |
| Cuatro cifras en cuadrícula | Farmacias, Tickets, Promedio por farmacia, Promedio por nota | Iguales | Igual, sin las mini gráficas |
| Mini gráficas (sparklines y barras) en cada cifra | Sí | No | **Falta.** El contrato de datos no trae serie histórica por mes; no se inventan |
| Gráfica de inventario en barras | Sí | No, solo el valor en la ficha de país | **Falta** por la misma razón |
| Bloque "Crecimiento" (AvA, excedente, desabasto) | Sí | Sí en la ficha de país; en Resumen, en la carta Indicadores | Parcial: no está en la portada |
| Bloque "Indicadores clave" | Sí | Parcial, en la carta Indicadores de Resumen | Parcial |
| Etiqueta de sección en mayúsculas | "REPORTE DE VENTAS" | "PORTADA" en mayúsculas espaciadas (plantilla de la app) | Diferente a propósito; la guía de diseño evita mayúsculas en etiquetas |
| Tipografía | Sans geométrica, muy negrita en las cifras | Inter, cifras en negrita con números tabulares | Parecido, sin cambiar la fuente de la app |

Lo que no se pudo igualar y por qué:
- **Mini gráficas de tendencia.** Harían falta cifras mensuales por país. Hoy el contrato trae solo el corte actual y el año anterior.
- **Municipios oficiales (2,478).** No vienen en los datos; el render solo cuenta los municipios donde hay unidades.
- **Mapa idéntico al de la propuesta.** Es un mapa real de OpenStreetMap, por lo que tiene nombres de ciudades y de países vecinos. Eso es intencional para que sea un mapa, no una ilustración.

---

## 7. Archivos tocados

- `web/map-entidades.js`: `countryHtml()`, `ctyRow()`, `ctyTile()`, y el modo `country` en `paint()` y `showCountry()`.
- `web/ui.css`: bloque `ficha de país (is-country)`, clases `cty-*`.
- `web/report-data.js`: `unitRow()` guarda `lon` y `lat`; `loadReport()` toma las coordenadas de la geometría.
- `web/report-map.js` (nuevo): mapa de OSM con Leaflet.
- `web/report-sections.js`: nueva carta `Portada` en `RESUMEN[0]`.
- `web/summary.css`: estilos de la portada (`.rp-hero*`, `.rm-*`, `.sr-only`).
- `web/sw.js`: versión `simi-v43` y precarga de `report-map.js`.

---

## 8. Pendientes y decisiones abiertas

1. Mini gráficas de tendencia, cuando haya serie histórica en el contrato de datos.
2. Afinar el tono del mapa para que se acerque más al azul marino de la propuesta.
3. Decidir el proveedor de teselas para producción (ver sección 5).
4. Pasar el bloque de crecimiento y desabasto también a la portada, si se quiere igualar la propuesta al completo.
5. Confirmar con el equipo si "municipios" debe mostrar el total oficial (requiere un dato nuevo) o solo los municipios con unidades (como está hoy).

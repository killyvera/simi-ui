# Mapa en pantalla táctil grande

Qué se cambió en la sección Mapa para que funcione bien con el dedo en una pantalla grande, conservando el ratón. Rama `feature/mapa-touch`.

## Gestos del globo (`web/stage.js`)

- Dos dedos solo hacen zoom: se desactivaron la inclinación táctil (`touchPitch`), el giro táctil (`touchZoomRotate.disableRotation()`) y el giro con ratón (`dragRotate`). Toda la app asume el globo sin inclinar ni girar.
- Columna de vistas con tres acciones nuevas: **Acercar**, **Alejar** y **Encuadrar** (vuelve al municipio, estado o país elegido; a nivel país solo recoloca la cámara). Van después de la lupa, separadas por un hueco.

## Objetivos y tolerancia (`web/ui.css`, `web/map-touch.js`)

- Cerrar mapa 48 px; flecha de volver de la ficha y botón de la leyenda 44 px; filas del buscador 44 px y cabeceras 48.
- `map-touch.js` recuerda con qué se tocó por última vez (`trackPointer` sobre `#globe`). Con el dedo, las consultas al mapa (`hitArea`) usan una caja de 24 px alrededor del toque: pines, grupos y la comprobación de "hay una unidad bajo el toque". Con ratón, el punto exacto. Un pin cerca del toque, sin dar exacto en su icono, también abre la unidad.

## Sin depender de hover ni teclado (`web/map-entidades.js`, `web/map-buscador.js`)

- Cada botón de la columna lleva su nombre visible debajo (`.ent-lb`); en teléfono se ocultan.
- La columna va pegada a la ficha: las dos están dentro de `.ent-tilt`, que es lo que se inclina hacia el ratón, así los botones viven en el mismo plano que la ficha y se mueven con ella (un poco por delante, como la cabecera). Con el ajuste de cartas en 2D (`data-ui-cards="2d"`) la pieza y la leyenda quedan planas y los botones pierden degradado y brillo. Las etiquetas van al 75 % del tamaño inicial (.405rem).
- El buscador tiene X y se cierra al tocar fuera (la lupa sigue alternándolo; Escape también).
- Los iconos 3D solo reaccionan al hover en dispositivos con puntero (`canHover`): en táctil el `:hover` se queda pegado tras tocar.
- Las inclinaciones de la ficha y de la leyenda solo siguen al ratón (`mouseOnly`).

## Pulsación larga y escala

- En `#globe` no hay selección de texto ni menú de imagen al mantener el dedo; el campo del buscador sí se edita.
- La interfaz del mapa (fichas, leyenda, buscador, selector de país y botón de cerrar) crece con el ancho de pantalla mediante `zoom: var(--mz)`: 1 hasta 1599 px, 1.2 desde 1600, 1.35 desde 1900 y 1.6 desde 2500. El mapa en sí no cambia.

## Archivos

Nuevo: `web/map-touch.js`. Tocados: `web/stage.js`, `web/map-entidades.js`, `web/map-unidades.js`, `web/map-buscador.js`, `web/ui.css`, `web/sw.js` (precarga de los módulos del mapa que faltaban: municipios, protección, buscador, touch y Fuse).

## Ficha de un resultado filtrado (razón social, contacto, ciudad, dirección)

Municipio y unidad son navegación; un resultado del buscador de esas cuatro secciones es un **filtro**, y los dos no se pisan:

- Al elegirlo se apagan el municipio y la unidad que hubiera elegidos (sin volar), quedan solo las unidades del filtro en todo el país (`setUnidadesGrupo` en `map-unidades.js`, por encima del estado), el mapa las encuadra y la ficha pasa al nivel **grupo** (`card.showGrupo` en `map-entidades.js`): encabezado con el campo (Razón social, Contacto, Ciudad, Dirección), el valor como título y los mismos totales que un municipio (`statsDeUnidades`, compartida con la ficha municipal: Σ importe ÷ Σ meta de las unidades con meta, tickets, farmacias, promedios).
- La flecha de volver (o cerrar la ficha) quita el filtro y vuelve al estado o al país. **Encuadrar** y la vuelta desde una unidad abierta dentro del filtro reencuadran las unidades del filtro.
- Elegir un estado, un municipio o cambiar de país quita el filtro por su cuenta (`setUnidadesEntity`, `setUnidadesMunicipio`, `setUnidadesCountry`).

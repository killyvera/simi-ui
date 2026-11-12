# Capa de competencia en el globo: diseño

Fecha: 2026-11-12. Rama: `feature/capa-competencia` (worktree `C:\code\simiagente-3d-competencia`, creada desde `dev-ofice` 93c6ada).

## Objetivo

Migrar la capa "Competencia" de Digital Room (`Z:\main_layers.js`, función `capaComp`) al globo de simiagente-3d: las farmacias de la competencia de México y Chile sobre el mapa, cada una con el logo de su cadena.

## Decisiones tomadas con el usuario

1. **Activación.** Un botón "Competencia" en el selector de vistas de la ficha, junto a Unidades, Países y Estados. Apagado por defecto. Encendido, muestra la competencia del país enfocado, y solo la del estado o municipio cuando hay uno elegido, a cualquier zoom.
2. **Apariencia.** Cada farmacia es un marker (pin) cuyo fondo es el logo de su cadena.
3. **Interacción.** Solo visual. Los markers no responden al clic ni estorban el clic en unidades, grupos, municipios o estados.
4. **Nivel unidad.** Con una unidad elegida, las farmacias de la competencia dentro de su radio de protección aparecen solas, aunque el botón esté apagado, con un efecto de latido.

Decisiones tomadas por defecto (el usuario no las contestó; puede cambiarlas al revisar):

- El latido sigue al pulso del radio de protección: un latido cuando el radio termina de crecer y otro con cada pulso del radio (cada 10 s).
- El latido es un anillo en la base del pin; el pin no cambia de tamaño.
- Las 3 farmacias de Isla de Pascua, que llegan con el punto decimal de la longitud corrido (-10.94 en lugar de -109.4), se reparan en el build.
- Se usan los logos de Digital Room tal cual (12 a 30 px de alto).
- `competencia.geojson` se descarga en la pantalla de carga, como los demás datos del mapa.

Fuera de alcance: clic o tooltip en competidores, conteo de competencia en la ficha, puntos de color a zoom bajo, agrupación, datos de Colombia, regenerar `JSON_Comp.json`.

## Datos

**Origen.** `Z:\JSON_Comp.json`: arreglo de 10,752 filas `{ CompPais, CompLatitud, CompLongitud, CompCadena }`. Lo genera a mano, cada mes, `Z:\scripts_prod\capas\SQL_JSON_competencia.py`.

| País | Cadena (`CompCadena`) | Filas | Slug (`cad`) | Logo de origen |
|---|---|---|---|---|
| MEXICO | GUADALAJARA | 2,089 | `guadalajara` | `Ico_Guadalajara.png` |
| MEXICO | AHORRO | 1,462 | `ahorro` | `Ico_Farm_Ahorro.png` |
| MEXICO | BENAVIDES | 1,137 | `benavides` | `Ico_Benavides.png` |
| MEXICO | FEMSA | 1,134 | `femsa` | `Ico_Femsa_Yza.png` |
| MEXICO | SAN PABLO | 152 | `sanpablo` | `Ico_San_Pablo.png` |
| CHILE | F (otras) | 3,326 | `f` | `cl_F.png` |
| CHILE | CRUZVERDE | 731 | `cruzverde` | `cl_CruzVerde.png` |
| CHILE | SALCOBRAND | 416 | `salcobrand` | `cl_Salcobrand.png` |
| CHILE | AHUMADA | 305 | `ahumada` | `cl_Ahumada.png` |

**Script nuevo: `scripts/build-competencia-geojson.mjs`.** Node ESM sin dependencias, con el estilo de `scripts/build-unidades-geojson.mjs`.

- Uso: `node scripts/build-competencia-geojson.mjs [ruta\JSON_Comp.json] [--logos]`. Por defecto lee `Z:/JSON_Comp.json`.
- Salida: `web/map/competencia.geojson`, un `FeatureCollection` minificado de puntos con `properties: { pais, cad, ent }`.
  - `pais`: `MX` o `CL` (de `CompPais`).
  - `cad`: el slug de la tabla. `CompCadena` se compara tras quitar espacios de los extremos, pasar a mayúsculas y dejar espacios simples. Una cadena que no está en la tabla se reporta en el resumen y la fila se descarta, como hacía Digital Room.
  - `ent`: la parte de `properties.eid` tras la barra de la entidad que contiene el punto (`eid.split('|')[1]`). Es el valor exacto que el runtime usa como estado elegido. Vacío si no se pudo asignar.
- Coordenadas redondeadas a 5 decimales.
- Reparación: una fila de CHILE con longitud entre -11.5 y -10.5 y latitud entre -27.3 y -27.0 es de Isla de Pascua con el decimal corrido; su longitud se multiplica por 10 y se cuenta como reparada.
- Descarta filas sin coordenada válida, duplicados exactos (mismo país, cadena y coordenada redondeada) y filas fuera de la caja de su país después de la reparación. Cajas: México lon -118.5 a -86.5, lat 14.3 a 32.8; Chile lon -110 a -66, lat -56.5 a -17.
- Asignación de `ent`: punto en polígono contra `web/map/entidades.geojson`, usando solo las features cuyo `properties.iso` coincide con el país. La caja de prefiltro de cada entidad se calcula de su geometría; no se usan las propiedades `bw/bs/be/bn`, que excluyen islas. Si el punto no cae en ningún polígono de su país, se asigna la entidad del mismo país cuyo borde esté más cerca, si está a menos de 0.25 grados. Si no hay ninguna, `ent` queda vacío.
- El script lleva su propia copia de la normalización; no importa módulos de `web/` (varios ejecutan código de navegador al cargarse).
- Imprime una línea de resumen: totales por país y cadena, reparadas, descartadas por motivo, asignadas por cercanía, sin estado y bytes del archivo.
- Con `--logos` copia los 9 PNG de `Z:\` a `web/map/icons/comp-<slug>.png`. No hace falta en cada regeneración de datos.

Con el JSON de hoy se esperan unos 10,746 puntos (México 5,974; Chile 4,772), cerca de 1.55 MB sin comprimir y unos 97 KB con gzip. Antes del ajuste por cercanía, 62 farmacias quedaban sin estado (zonas urbanas de costa e islas que el polígono simplificado deja fuera).

## Arquitectura

Un módulo nuevo, `web/map-competencia.js`, es dueño de todo lo de competencia: descarga, imágenes de pin, fuentes, capas, foco, conjunto dentro del radio y latido. Guarda su estado en variables privadas del módulo, como `map-proteccion.js`. Todas sus funciones son seguras antes de que existan el mapa, las capas o los datos: guardan el estado pedido y lo aplican cuando las capas se crean o los datos llegan.

**Interfaz de `map-competencia.js`**

- `prefetchCompetencia()`: promesa cacheada que resuelve con `{ byCountry, pins }`. `byCountry` agrupa las features por `pais`. `pins` es `{ slug: { image: ImageData, pixelRatio: 2 } }`, una imagen de pin por cadena, igual que `prefetchUnidades` devuelve `icons`. Lee el archivo con `getJson('/map/competencia.geojson')` de `assets.js`, que comparte la descarga de la pantalla de carga. Si falla se anula para reintentar.
- `addCompetenciaLayers(map)`: síncrona e idempotente. Crea las dos fuentes (vacías) y las tres capas si no existen. Después, cuando `prefetchCompetencia()` resuelve y la fuente sigue existiendo en ese mapa, registra cada imagen (con `hasImage` antes de `addImage`) y aplica el estado guardado con `setData`. Nunca espera dentro de `loadUnidadesLayer`.
- `setCompetenciaFocus(map, { iso, ent, mun, grupo })`: país; estado elegido o vacío; predicado de municipio o `null`; `grupo` verdadero mientras hay un filtro de grupo del buscador.
- `setCompetenciaLive(map, on)`: falso durante los vuelos entre países; verdadero al llegar.
- `setCompetenciaView(map, on)`: estado del botón.
- Funciones puras exportadas para pruebas: `focusFilter(features, { ent, mun, grupo })` e `inRadius(features, [lon, lat], metres)`.

**Regla de `focusFilter`.** Con `grupo` verdadero devuelve lista vacía. Si hay `mun`, se filtra solo por el predicado de municipio y `ent` no se evalúa (el municipio ya está dentro del estado y su geometría es más precisa que la asignación de `ent`). Si no hay `mun` y hay `ent`, se filtra por `ent`. Sin ninguno, todo el país.

**Dependencias, en un solo sentido**

- `map-competencia.js` importa solo `./map-proteccion.js` (el observador nuevo `onProteccion`) y `./assets.js`. Los dos se pueden importar en Node. No importa `map-unidades.js`, `map-touch.js` ni `ui-mode.js`, que ejecutan `matchMedia` o tocan `document` al cargarse. Toda consulta a `matchMedia`, `document` o Mapbox va dentro de funciones.
- `map-proteccion.js` no importa nada de competencia.
- `map-unidades.js` hace cuatro llamadas:
  1. `addCompetenciaLayers(map)` en `loadUnidadesLayer`, justo después de `addProteccionLayers(map)` y antes de añadir las capas de unidades.
  2. `setCompetenciaFocus(map, { iso: countryIso, ent: focusEnt, mun: focusMun, grupo: !!focusGrupo })` en `applyUnidadesFocus`, antes de `setProteccionFocus`, para que el país ya esté actualizado cuando llegue el aviso de selección.
  3. `setCompetenciaLive(map, false)` en `hideUnidades`.
  4. `setCompetenciaLive(map, true)` en `revealUnidades`, antes del `if (!unidadesView) return` y sin depender de `unidadesView`.
  
  No se llama desde `setUnidadesView`: la competencia funciona con la vista Unidades apagada.
- `stage.js` llama a `setCompetenciaView` desde `setView`.

**Orden de capas**, de abajo hacia arriba: protección, entidades (`ent-*`), municipios (`mun-*`), `competencia-pins`, `competencia-halo`, `competencia-radio-pins`, unidades (aros, grupos, conteos, pines).

Las capas de entidades y municipios se insertan hoy antes de `'unidades-cl-0-r2'`, la primera capa de unidades, y quedarían encima de los pines de competencia. En `map-entidades.js` (`addLayers`) y en `map-municipios.js` (`ensureMunicipios`) el ancla pasa a ser `competencia-pins` si existe, y si no, la de hoy:

```js
const before = map.getLayer('competencia-pins') ? 'competencia-pins'
  : map.getLayer('unidades-cl-0-r2') ? 'unidades-cl-0-r2' : undefined;
```

**Clic transparente.** Ninguna capa de competencia se añade a `unidadesPointerLayers()`, `POINT_IDS` ni `CLUSTER_IDS`, y el módulo no registra manejadores de clic ni de cursor. El ruteo de clics del globo consulta listas explícitas de capas, así que lo que hay debajo responde igual que hoy.

## Markers

**Imagen del pin.** Una por cadena, con id `comp-<slug>`. Todas las medidas son píxeles lógicos; el canvas mide el doble y la imagen se registra con `map.addImage(id, ctx.getImageData(0, 0, w, h), { pixelRatio: 2 })`, como hace `map-unidades.js`. No se pasa el elemento canvas.

- Etiqueta blanca de esquinas redondeadas con borde oscuro de 1.5 px y una punta triangular de 8 px abajo al centro. Alto total 38 px.
- El logo llena la etiqueta en modo "contain": escala = min(60 / ancho, 22 / alto, 1.5) sobre su tamaño original. El ancho de la etiqueta es el del logo escalado más 10 px, con mínimo de 30 px. Con esto Ahumada (80 x 18) queda a 60 x 13.5.
- El fondo blanco cubre los logos sin transparencia.
- Si un logo no carga, la etiqueta lleva la inicial de la cadena.

**Capas** (todas nacen con `visibility: 'none'`)

- `competencia-pins`: tipo `symbol`, fuente `competencia`. `icon-image` por `match` sobre `cad` (por defecto `comp-f`), `icon-anchor: 'bottom'`, `icon-allow-overlap: true`, `icon-ignore-placement: true`, `icon-size` interpolado por zoom: 0.35 a zoom 2, 0.5 a zoom 6, 0.75 a zoom 10, 1 a zoom 14.
- `competencia-halo`: tipo `circle`, fuente `competencia-radio`, `minzoom` 10. Centrado en la coordenada de la farmacia (la punta del pin). Pintura: `circle-color: 'rgba(0,0,0,0)'`, `circle-stroke-color: '#ff5d73'`, `circle-stroke-width` fijo en 2, `circle-stroke-opacity` inicial 0, `circle-radius` inicial 6, `circle-pitch-alignment: 'map'`, y las transiciones de las dos propiedades animadas en cero: `'circle-radius-transition': { duration: 0 }` y `'circle-stroke-opacity-transition': { duration: 0 }`.
- `competencia-radio-pins`: tipo `symbol`, fuente `competencia-radio`, `minzoom` 10. Mismo `layout` y tamaño que `competencia-pins`.

El zoom de unidad va de 10 a 16, así que el `minzoom` 10 no oculta nada a nivel unidad.

Hay dos fuentes GeoJSON: `competencia` (lo que muestra el botón) y `competencia-radio` (las farmacias dentro del radio de la unidad elegida).

## Botón "Competencia"

**`web/map-entidades.js`.** Cuarta entrada en `VIEWS`: `{ key: 'competencia', label: 'Competencia', icon: 'ti-building-store', color: '#ff5d73', on: false }`. La plantilla del selector ya admite `on: false` (lo usa Estados). Competencia no entra en `EXCLUSIVE`: es independiente de Países y Estados. El plan comprueba que `building-store` existe tanto en el SVG de Tabler 3.49.0 que usa `icon3d.js` como en la fuente de iconos que carga la página; si falta en alguno, usa otro icono de tienda que esté en los dos.

**`web/stage.js`.** `views` gana `competencia: false`, y `setView` gana la rama `kind === 'competencia'` que llama a `setCompetenciaView(map, on)`. Sin esa rama, el botón caería en el `else` final y apagaría los países. `applyViews` recorre `views`, así que la vista se reaplica sola tras un cambio de estilo.

**`web/ui.css`.** La columna pasa de 7 a 8 botones (432 px de alto en teléfono). Si a 360 x 640 pisa el selector de país o la leyenda, se reduce el `gap` de la columna en `@media (max-width: 760px)`. Si la etiqueta visible "Competencia" no cabe en el botón de 58 px, se muestra "Compet." y se conservan `aria-label` y `title` completos.

**Comportamiento**

- Encendido: `competencia-pins` es visible si el botón está encendido y el mapa no está en vuelo. La fuente lleva `focusFilter` aplicado a las farmacias del país enfocado.
- Apagado: capa oculta y fuente vacía.
- Con un filtro de grupo del buscador activo (razón social, contacto, ciudad, dirección) el botón no muestra competencia; vuelve al quitar el filtro.
- Funciona con la vista Unidades apagada.

## Nivel unidad: competencia dentro del radio

**Observador en `web/map-proteccion.js`.** `export function onProteccion(cb)` registra un callback que recibe `(tipo, datos)`. Tres emisiones:

1. `'sel'`, al final de `refresh` cuando se llama con `force` verdadero. `setProteccionSelected`, `setProteccionLive` y `setProteccionFocus` pasan por ahí, así que cubre cada entrada y salida de unidad: ficha, clic en mapa vacío, vuelo entre países y apagar Unidades. Datos: `{ cve, c: [lon, lat], metres, grown }` de la unidad elegida si está en `current` (los círculos de la vista) y la capa está viva, o `null` en cualquier otro caso (sin unidad elegida, sin radio, fuera de la vista o en vuelo). `grown` es verdadero cuando la escala del radio ya es 1.
2. `'grown'`, sin datos, cuando `growProteccion` termina de crecer el radio, también en su rama de movimiento reducido.
3. `'pulse'`, sin datos, al inicio de cada pulso real (después de las guardas de `pulse`).

**En `map-competencia.js`**

- `'sel'` con una `cve` distinta de la actual: corta el latido, oculta `competencia-halo` y `competencia-radio-pins`, y calcula `inRadius` sobre todas las farmacias del país (no sobre el foco del botón). Con `grown` verdadero las muestra de inmediato, sin latido.
- `'sel'` con la misma `cve` y `grown` falso (clic otra vez en el mismo pin, que reinicia el radio): corta el latido y oculta las dos capas, conserva el conjunto calculado y espera a `'grown'`.
- `'sel'` con la misma `cve` y `grown` verdadero: si las capas están ocultas las muestra sin latido; si ya están visibles no hace nada. Ocurre cuando una unidad ya crecida vuelve a la vista.
- `'grown'`: llena `competencia-radio`, muestra las dos capas y lanza un latido.
- `'pulse'`: lanza un latido.
- `'grown'` y `'pulse'` se ignoran si el último `'sel'` fue `null` o si el conjunto del radio está vacío o sin calcular. Si los datos llegan después y el estado ya es crecido, las farmacias se muestran sin latido.
- `'sel'` con `null`: corta el latido, vacía `competencia-radio` y oculta las dos capas.

`inRadius` prefiltra por caja en grados y confirma con haversine. Una unidad con `prot` 0 no tiene radio y no muestra competencia. Con el botón encendido, `competencia-radio-pins` se dibuja encima de los mismos pines de la capa base, del mismo tamaño.

## Latido

- Se animan solo `circle-radius` y `circle-stroke-opacity` de `competencia-halo`, con valores numéricos planos y transición en cero, de modo que cada cuadro se aplica tal cual. No se anima `icon-size`: es propiedad de `layout` y obligaría a recolocar símbolos en cada cuadro.
- Forma: dos golpes en 1,800 ms (la duración del pulso del radio). En cada golpe el anillo crece de 6 a 26 px con `easeOutCubic` y se desvanece; el segundo golpe es más tenue. Al terminar, la opacidad queda en 0.
- Cadencia: un latido al recibir `'grown'` y uno por cada `'pulse'`. El intervalo de 10 s de protección corre libre, así que el primer `'pulse'` puede llegar entre 0 y 10 s después de `'grown'`. Un `'pulse'` que llega a menos de 1,800 ms del latido anterior se ignora. No hay temporizador nuevo.
- Corte: un token propio. Cada latido nuevo lo incrementa antes de arrancar, así nunca corren dos bucles; cualquier `'sel'` que oculte las capas también lo incrementa. El bucle sale además si la capa ya no existe.
- Con `prefers-reduced-motion`: sin halo ni latido. Las farmacias del radio aparecen fijas.

## Lista de archivos de la app y service worker

`web/app-files.js` es la única lista que leen el service worker y la pantalla de carga:

- `/map-competencia.js` entra en `modules`.
- `{ url: '/map/competencia.geojson', as: 'json', weight: <bytes reales>, label: 'Competencia (mapa)' }` entra en `data`. La pantalla de carga lo descarga y el service worker lo precachea.
- Lista nueva `compIcons` con las 9 rutas `/map/icons/comp-<slug>.png`. No van en `mapIcons`: esa lista debe coincidir con la tabla `ICON` de `map-unidades.js` y `boot.js` la lee como SVG.

`web/sw.js`: sube `VERSION` en uno respecto al valor que tenga la rama al implementar (hoy `simi-v97`) y suma `...F.compIcons` a `PRECACHE_DATA`. Las reglas de `fetch` no cambian: `/map/*` ya va con caché y refresco en segundo plano, y `/map/icons/` con caché primero.

`scripts/tests/app-files.test.mjs` incluye `F.compIcons` en sus comprobaciones de existencia y de duplicados.

## Errores

- Fallo al descargar `competencia.geojson`: la pantalla de carga muestra su aviso habitual de dato no descargado, con la opción de entrar igual. Dentro del globo, `console.warn`, la promesa se anula y las capas quedan vacías. Las unidades no esperan a competencia.
- País sin datos (Colombia): fuente vacía, sin error.
- Cambio de estilo: solo ocurre al reabrir el globo. El estilo nuevo pasa por `introToCountry`, que quita la unidad elegida. `addCompetenciaLayers` recrea fuentes, imágenes y capas y restaura botón y foco. El conjunto del radio queda vacío: mientras las capas no existen `refresh` no emite, así que el módulo descarta su conjunto al recrear las capas, sin esperar un `'sel'` con `null`.

## Pruebas

**Node**

- `node scripts/build-competencia-geojson.mjs`: el resumen cuadra con las cifras de la sección Datos.
- `node scripts/check-competencia.mjs` (con `node:assert/strict`, como los demás `scripts/check-*.mjs`):
  - `inRadius`: un punto a 499 m entra con radio 500 y uno a 501 m no, a latitud 19 y a latitud -33; radio 0 devuelve vacío.
  - `focusFilter`: sin filtro; por estado; por predicado de municipio, conservando una feature con `ent` distinto que cumple el predicado; con `grupo` devuelve vacío; lista vacía.
  - Sobre `web/map/competencia.geojson`: entre 9,000 y 13,000 features; los dos países presentes; toda `cad` es uno de los 9 slugs; ningún punto fuera de la caja de su país; sin duplicados; toda `ent` no vacía existe como `eid` `<pais>|<ent>` en `entidades.geojson`.
  - Sobre `web/map/entidades.geojson`: en toda entidad, `eid.split('|')[1]` es igual al nombre normalizado, lo que confirma que la copia de la normalización del build equivale a la del runtime.
- `node --test scripts/tests/`: pasa con los cambios de `app-files.js`.

**Navegador** (servidor local `web/serve.js` desde el worktree, con `MAPBOX_TOKEN`)

1. Al abrir el globo el botón Competencia está apagado y no hay pines.
2. Encenderlo: pines con logo en México; elegir estado y municipio reduce el conjunto y los pines quedan por encima del relleno del municipio; Chile muestra los suyos; Colombia nada y sin errores en consola.
3. Clic sobre un pin de competencia que tapa una unidad, un grupo, un municipio o un estado: responde lo de debajo y el cursor no cambia.
4. Botón apagado y una unidad con radio: al terminar de crecer el radio aparecen solo las farmacias de dentro, con latido; vuelven a latir con el siguiente pulso. Clic otra vez en el mismo pin: se ocultan y reaparecen al volver a crecer el radio, sin parpadeo.
5. Salir de la unidad por cada camino (flecha de la ficha, clic en mapa vacío, cambio de país, apagar Unidades): desaparecen y no queda animación.
6. Abrir con `?mapSatellite=1`: botón, pines y radio funcionan igual sobre satélite. Cerrar y reabrir el globo con Competencia encendida: el botón sigue encendido y los pines vuelven al llegar al país, sin unidad elegida ni farmacias de radio.
7. Con movimiento reducido: pines fijos.
8. A 360 x 640 y 390 x 844: la columna de 8 botones no pisa el selector de país ni la leyenda, la etiqueta del botón cabe, y el mapa responde con México encendido.
9. Con un filtro de grupo del buscador activo y el botón encendido: no hay pines; al quitar el filtro vuelven.

## Riesgos

- **Densidad.** Unos 5,970 pines con solape sobre México a zoom de país tapan mapa y pueden pesar en teléfonos modestos. Es consecuencia de la decisión 1. Si molesta, la mejora posterior es puntos de color de lejos y pines de cerca.
- **Logos de baja resolución.** Se verán suaves en pantallas de alta densidad. Cambiar un logo por otro con el mismo nombre exige subir `VERSION`, porque `/map/icons/` va con caché primero.
- **Estado por polígono simplificado.** Una farmacia pegada a un límite estatal puede quedar en el estado vecino; solo afecta al filtro por estado, no al de municipio ni al del radio.
- **Borde del radio.** El conjunto usa distancia real y el círculo se dibuja en Mercator: una farmacia justo en la línea puede verse un píxel dentro o fuera.
- **Acoplamiento a unidades.** Las capas se crean dentro de `loadUnidadesLayer` y el foco llega desde `applyUnidadesFocus`; si `unidades.geojson` falla, el botón no hace nada.
- **Carga inicial.** La pantalla de carga descarga unos 97 KB más (gzip).
- **Datos manuales.** Para ver datos nuevos hay que regenerar `JSON_Comp.json`, correr el script y desplegar. Con el service worker, se ven en la segunda carga tras el despliegue, o en la primera si se sube `VERSION`.

## Archivos

Nuevos: `scripts/build-competencia-geojson.mjs`, `scripts/check-competencia.mjs`, `web/map-competencia.js`, `web/map/competencia.geojson`, `web/map/icons/comp-*.png` (9).

Modificados: `web/map-proteccion.js` (observador y 3 emisiones), `web/map-unidades.js` (4 llamadas), `web/map-entidades.js` (entrada en `VIEWS` y ancla de capas), `web/map-municipios.js` (ancla de capas), `web/stage.js` (`views`, `setView`, import), `web/app-files.js`, `web/sw.js`, `scripts/tests/app-files.test.mjs`. Posiblemente `web/ui.css`.

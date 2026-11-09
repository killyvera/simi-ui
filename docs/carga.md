# Sistema de carga de la home (boot.js)

Por qué la home tardaba o se quedaba a medias, y cómo arranca ahora: todo se descarga antes de mostrar nada, con barra de progreso y un registro de cada elemento.

---

## 1. Qué pasaba

Medido en `web/home.html` antes del cambio (servidor local, red rápida; en una red lenta cada paso se multiplica):

| Síntoma | Causa |
|---|---|
| Fondo vacío varios segundos y luego todo de golpe | No había pantalla de carga. Simi y el inicio aparecían solo cuando el modelo **y** los iconos 3D terminaban (o a los 4 s de espera tope). Si algo fallaba, un aviso pequeño o nada. |
| Tiempos largos | El código se descubría en **cascada de 4 niveles** (`home.html` → `stage.js` → `map-municipios.js` → `helmet.js` → `map-core.js`), cada nivel una ida y vuelta. El modelo (2.5 MB) y los iconos de CDN solo se pedían **después** de ejecutar toda esa cascada. |
| Tirones en la animación de entrada | `unidades.geojson` (5.8 MB) se descargaba "en reposo" ~1 s después de la entrada y se analizaba en el hilo principal junto con 36 pines SVG rasterizados, justo mientras corría el intro de 2.8 s. |
| Lento también en visitas repetidas | El service worker servía el código **red primero sin tope**: con red mala, cada archivo esperaba a la red aunque hubiera copia. Al instalarse, volvía a bajar ~60 archivos con `cache: 'reload'` compitiendo con el modelo. |
| Trabajo repetido | `unidades.geojson` se descargaba y analizaba hasta 3 veces (mapa, reportes, buscador); `entidades.geojson` igual. |

---

## 2. Cómo arranca ahora

```
home.html ─ pinta la pantalla de carga (markup inline + boot.css)
   │
   └─ boot.js
        ├─ modulepreload de TODO el código a la vez: three.js, complementos, los 43 módulos propios (sin cascada)
        ├─ fuentes (Tabler, Inter) con tope de 8 s
        ├─ datos con progreso por bytes: modelo GLB, unidades, estados, países, contornos, municipios, sentiment demo
        ├─ iconos 3D del inicio (CDN) y 36 pines del mapa (texto SVG)
        ├─ Mapbox GL js+css: se calientan en caché para la sección Mapa
        └─ import('./home.js')  → monta la escena, arma el modelo, monta paneles, rasteriza pines
                                → await boot.finish(): espera lo pendiente, funde la pantalla
                                → entrada del inicio Asistente, con todo ya en memoria
```

- **Un solo registro de datos** (`web/assets.js`): `getJson`, `getText`, `getBuffer` devuelven la misma promesa para la misma URL. La pantalla de carga descarga; `simi-lite.js`, `map-unidades.js`, `map-municipios.js`, `map-entidades.js`, `map-buscador.js`, `report-data.js`, `map-core.js`, `stage.js`, `map-glow.js`, `sentiment-data.js` e `icon3d.js` reutilizan sin volver a pedir ni analizar. El GLB se analiza desde memoria (`GLTFLoader.parse`).
- **Descarga con progreso y vigilancia**: `fetchTracked` lee el cuerpo por trozos (barra por bytes), aborta si la red calla 20 s y reintenta 2 veces con espera creciente. Un 404 o un JSON roto no se reintentan.
- **Barra ponderada** (`web/boot-progress.js`): cada elemento pesa lo que ocupa; cuando llega el tamaño real sustituye al estimado y la barra **nunca retrocede**. Probado en node.
- **Lo esencial y lo opcional**: motor 3D, módulos y modelo son esenciales (su fallo detiene con mensaje y botón **Reintentar**). Iconos, fuentes, datos del mapa y Mapbox son opcionales: se anotan en ámbar ("se omite") y la app sigue; la sección que los necesite los vuelve a pedir al abrirse.
- **Si tarda demasiado** (45 s) aparece un aviso con cuántos elementos faltan y Reintentar, sin cortar la carga.
- **Registro**: cada elemento sale en consola como `[simi:carga] ✓ Modelo de Dr. Simi head_rigged.glb · 2.4 MB · 63 ms`. `window.simiCarga.text()` devuelve el registro completo para pegarlo en un reporte; `simiCarga.print()` lo muestra en tabla. En la pantalla de error hay **Copiar registro**.
- **Parámetros**: `?carga=1` deja la pantalla abierta al terminar (botón Entrar) para revisar el registro; `?carga=0` la salta.

---

## 3. Service worker (`web/sw.js`)

- Precarga lo que dice `web/app-files.js` (misma lista que la pantalla de carga: ya no hay dos listas que mantener). Al agregar un módulo, estilo o dato a la home, **se anota ahí** y la prueba `scripts/tests/app-files.test.mjs` comprueba que exista y que todo lo que importa `home.js` esté listado.
- Código propio: red primero con **tope de 3.5 s**. Si hay copia y la red no contesta a tiempo, sale la copia y la red termina de refrescarla en segundo plano. Sin copia, se espera a la red como antes.
- Todo `/map/*` y `/model/*` (GeoJSON, JSON pequeños, modelo) e íconos: caché primero con refresco en segundo plano (antes `municipios.geojson`, 4.9 MB, iba red primero). Esos datos **se guardan ya al instalar** el service worker, en la misma caché que consulta esa ruta: la app abre completa sin servidor desde la primera actualización, no desde la segunda visita.
- La instalación ya no usa `cache: 'reload'` y se registra **después** de la pantalla de carga (`pwa.js` espera el evento `simi-boot-done`): lo recién descargado se toma de la caché HTTP y no compite con el arranque.
- Versión `simi-v96`.

### Servidor apagado o sin red

Con el service worker instalado, la página abre aunque el servidor local (`iniciar.bat`) esté cerrado o no haya red: sale de la copia guardada. Lo que no esté en esa copia falla con un genérico "Failed to fetch", que `assets.js` traduce a **"el servidor no responde"** o **"sin conexión"**. La pantalla de carga lo dice claro:

- Si falta algo esencial (modelo o código): "No se pudo cargar la app… El servidor no responde. Si la app corre en tu equipo, arranca iniciar.bat y reintenta", con **Reintentar** y **Copiar registro**.
- Si faltan datos (mapa, reportes): aviso en ámbar con la lista de lo que no llegó, por qué, y dos salidas: **Reintentar** o **Entrar igual** (la app abre; el mapa y los reportes salen incompletos hasta recargar). Los módulos vuelven a pedir esos datos al abrirse, así que si el servidor regresa no hace falta recargar para que el mapa cargue.

---

## 4. Archivos

Nuevos: `web/boot.js`, `web/boot.css`, `web/boot-progress.js`, `web/assets.js`, `web/app-files.js`, `web/home.js` (el módulo que vivía inline en `home.html`), `scripts/tests/boot-progress.test.mjs`, `scripts/tests/app-files.test.mjs`.

Tocados: `web/home.html`, `web/sw.js`, `web/pwa.js`, `web/simi-lite.js`, `web/icon3d.js`, `web/map-unidades.js`, `web/map-municipios.js`, `web/map-entidades.js`, `web/map-buscador.js`, `web/report-data.js`, `web/map-core.js`, `web/stage.js`, `web/map-glow.js`, `web/sentiment-data.js`.

Pruebas: `node --test scripts/tests/*.test.mjs`.

---

## 5. Medido después del cambio (servidor local)

Todo el código y los datos grandes empiezan a bajar a la vez a los ~470 ms (antes: módulos 424–542 ms, modelo a los 900 ms, unidades a los 3 828 ms). Ninguna URL se descarga dos veces. La entrada empieza con el modelo armado, los pines rasterizados y los GeoJSON analizados. En red lenta la pantalla muestra qué falta y cuánto va de cada archivo grande.

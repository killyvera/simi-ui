# Motor de cards 3D y botones 3D del chat (sub-proyectos A + B)

Fecha: 2026-10-22. Estado: borrador para revision.

## Objetivo

Convertir las cards 3D en el formato estandar de Simi y pasar a ese formato la seccion **Estrategias**. Un motor propio (`cards3d`) dibuja
ese contenido con geometria de bajo conteo de poligonos y un presupuesto medible. Los puntos del carrusel pasan a esferas 3D y los
botones del chat input (microfono, enviar) pasan a medias esferas 3D con el icono en un plano transparente separado y con FX.

Todo sigue en **demo**: sin servicios, sin `fetch` de datos. Las estrategias vienen de datos de ejemplo con el esquema definitivo.

## Fuera de alcance

Servicio de investigacion diaria (7am, scraping, analisis de IA), `fetch` para actualizar el agente, y visor de componentes de otros
agentes en iframe aislado. Son los sub-proyectos C, D y E; cada uno tendra su propio spec. El esquema de la card (abajo) es el contrato
que D llenara despues.

## Contexto existente

- `web/deck.js`: carrusel de tarjetas deslizables; sus puntos son `.deck-dot` (botones CSS).
- `web/icon3d.js`: patron de un solo canvas WebGL con scissor por hueco, `RoomEnvironment` y materiales fisicos. Se reutiliza el patron.
- `web/home-assistant.js/.css`: inicio Asistente; `.ah-ask` con `.ah-mic` y `.ah-send`. `web/chat.js`: `.chatBar` con `.mic` y `.send`.
- `web/home.html`: el acceso Estrategias hoy solo llama a `chat.ask(STRATEGY_ASK)`.
- Sin framework de pruebas; hosting estatico (Netlify, carpeta `web/`).

## Diseno

### Motor `web/cards3d.js`

- Un unico canvas WebGL con scissor por hueco (como `icon3d.js`). API:
  `createCards3D(canvas)` devuelve `{ addSlot({ el, build, hover }), removeSlot(h), start(), stop(), stats(), ready }`.
  `build(ctx)` recibe geometria y materiales compartidos y devuelve un grupo three.js.
- **Texto en HTML** sobre la losa; en 3D solo losa, esferas, planos de icono y FX. Con WebGL no disponible, cada pieza muestra su
  version plana (card CSS actual, esfera CSS con degradado, boton CSS actual).
- **Presupuesto de poligonos**:
  - tope por slot: 3 000 triangulos (configurable); tope global: 30 000.
  - la geometria base (esfera, media esfera, caja redondeada, plano) se crea una vez y se comparte/instancia.
  - los segmentos de las esferas bajan segun su tamano en pantalla (3 niveles: 16x10, 12x8, 8x6).
  - si un slot excede su tope, el motor lo degrada un nivel y avisa con `console.warn`.
  - `stats()` devuelve `{ total, slots: [{ id, tris }] }`.
- Solo dibuja slots visibles; `prefers-reduced-motion` apaga flotacion y FX; se pausa con la pestana oculta.

### Geometria (`web/cards3d-geo.js`)

Funciones puras que devuelven `BufferGeometry` y su conteo de triangulos: `sphere(level)`, `hemisphere(level)`,
`slab(w, h, r, depth)` (caja redondeada), `ring(r)`, `plane(w, h)`. Se importan tambien desde el script de presupuesto en Node.

### Card de estrategia

Esquema (contrato futuro con el servicio):

```
{ id, titulo, prioridad: 'alta'|'media'|'baja',
  metrica: { etiqueta, valor, meta }, acciones: [string], impacto: string, etiquetas: [string] }
```

- Losa de cristal con esfera de prioridad (rojo / ambar / verde) y barra de progreso de esferas pequenas (`valor / meta`).
- Titulo, acciones e impacto en HTML sobre la losa.
- Datos de ejemplo en `web/strategies-demo.js`.
- El acceso **Estrategias** de `home.html` abre un mazo (`deck.js`) de estas cards en la ventana de mazo existente, en lugar de
  `chat.ask`.

### Puntos del carrusel como esferas

`deck.js` pide al motor una esfera por punto en `.deck-dots`; la activa es mas grande y emisiva. Afecta a todos los mazos. Sin motor,
`.deck-dot` conserva una esfera CSS con degradado.

### Botones 3D del chat input (`web/button3d.js`)

- Componente unico para microfono y enviar, usado por `.chatBar` y `.ah-ask`, montado sobre el motor.
- Cuerpo: media esfera (`hemisphere`), material fisico brillante con el entorno.
- Icono: plano transparente fijo al boton, separado de la cupula, con textura del SVG de Tabler y brillo propio; parallax leve con
  el puntero.
- FX: hover (brillo y la cupula se eleva); pulsacion (aplastado, anillo de onda, ~20 chispas); microfono pulsa mientras escucha
  (`body.listening`); enviar lanza un destello.
- Objetivo tactil >= 44 px. Si no hay WebGL, se mantienen los botones CSS actuales.

## Verificacion

- `scripts/check-cards3d-budget.mjs` (Node): importa `cards3d-geo.js`, cuenta triangulos de cada geometria y de cada tipo de card y
  falla si algo supera su presupuesto.
- Navegador de la app: consola sin errores; estados hover/pulsacion/escuchando de los botones; mazo de Estrategias y puntos en
  escritorio y movil; degradacion sin WebGL; `stats()` dentro del presupuesto.

## Archivos

Nuevos: `web/cards3d.js`, `web/cards3d-geo.js`, `web/button3d.js`, `web/strategies-demo.js`, `web/cards3d.css`,
`scripts/check-cards3d-budget.mjs`. Modificados: `web/deck.js`, `web/home.html`, `web/home-assistant.js/.css`, `web/chat.js`,
`web/ui.css` y `web/sw.js` (lista de cache).

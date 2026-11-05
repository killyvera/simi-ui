# Interfaz 2D y 3D (ui-mode.js)

Cómo se decide si cada pieza de la interfaz sale en relieve (3D) o plana (2D), dónde lo elige la persona y qué hace cada componente cuando su versión 3D no puede cargar.

---

## 1. Qué cambió

Antes el mazo de cartas apiladas (Resumen, Estrategias, datos del Chat) cambiaba de modo con el gesto: subir pasaba a 3D (riel de iconos y carta con relieve) y deslizar a la izquierda pasaba a plano (puntos y carta plana). Las demás piezas 3D (iconos del inicio, carita de Sentiment, celular) probaban WebGL por su cuenta.

Ahora el modo lo elige la persona en **Configuración → Interfaz 3D** y los gestos solo navegan. Un módulo único, `web/ui-mode.js`, guarda el ajuste y responde a cada componente.

---

## 2. El ajuste

| Nivel | Opciones | Dónde se guarda |
|---|---|---|
| Global | Relieve 3D · Plano 2D | `localStorage` `simi-ui`; atributo `data-ui` en `<html>` (lo pone el `<head>` antes de pintar) |
| Por pieza (menú **Avanzado: por tipo de pieza**) | Auto · 3D · 2D | `localStorage` `simi-ui-parts` (JSON con solo las piezas fijadas) |

Piezas (`UI_PARTS`):

| id | Nombre | Qué gobierna | Necesita WebGL |
|---|---|---|---|
| `cards` | Cartas | Mazo apilado: riel de iconos y carta inclinada (3D) o puntos y carta plana (2D). En el mazo en fila del Chat, el giro y la lejanía de las cartas vecinas | No |
| `icons` | Iconos | Accesos del inicio Asistente, riel de las cartas y carita de Sentiment como piezas 3D (`icon3d.js`); en 2D, los iconos de la fuente | Sí |
| `input` | Barra de consulta | La pieza de cristal del inicio se inclina con el puntero (`.ah-3d`); en 2D queda quieta | No |
| `phone` | Celular | Cuerpo de titanio del celular de Sentiment en three.js; en 2D, carátula y sombra sin cantos de metal | Sí |

**Auto** sigue al ajuste global. El botón Auto muestra lo que resulta ("Auto · 3D"), porque además del global cuenta el dispositivo: sin WebGL, las piezas que lo necesitan salen en 2D aunque el ajuste diga 3D, y la sección muestra un aviso.

Al cambiar cualquier ajuste se actualizan los atributos `data-ui-cards`, `data-ui-icons`, `data-ui-input` y `data-ui-phone` en `<html>` (ya resueltos a `3d` o `2d`, para el CSS) y se dispara el evento `uichange`.

---

## 3. API para los componentes

```js
import { use3D, onUiChange } from './ui-mode.js';

if (use3D('icons')) montar3D().catch(montar2D); else montar2D();
const off = onUiChange(({ parts }) => { /* parts.cards === '3d' | '2d' … */ });
```

- `use3D(id)`: `true` si la pieza debe montarse en 3D (ajuste por pieza, si no el global, y WebGL disponible cuando hace falta).
- `resolve(id)`: lo mismo como `'3d' | '2d'`.
- `canRender3D()`: prueba WebGL una sola vez (el contexto de prueba se suelta).
- `getUiMode()` / `setUiMode(id)`, `getPart(id)` / `setPart(id, 'auto' | '3d' | '2d')`, `onUiChange(fn)`, `initUiMode()`.

---

## 4. Qué hace cada componente

- **Mazo (`deck.js`).** `createDeck({ mode: '3d' | 'flat' })`. Arrastre, rueda, flechas, puntos e iconos del riel solo navegan; en pila se desliza en los dos ejes (arriba o a la izquierda avanza). La pista de descubrimiento dice "Sube para avanzar" en relieve y "Desliza" en plano. `deck.setMode()` sigue existiendo para cambios en vivo.
- **Lectura completa (pila), por gestos.** Un gesto vertical (un arrastre, una racha de rueda o una tecla) que empieza con contenido pendiente en esa dirección solo desplaza el cuerpo de la carta activa, aunque llegue al final; el gesto que empieza ya en el borde cambia de carta: abajo del todo, el siguiente gesto hacia abajo pasa a la siguiente; arriba, viendo la cabecera, un gesto hacia arriba vuelve a la anterior. Una racha de rueda cuenta como un gesto mientras sus eventos vengan seguidos (280 ms) y en el mismo sentido, así la inercia del trackpad no se pasa de carta. El arrastre lleva inercia al soltar y, en la pila, un gesto mueve una sola carta. Rueda hacia abajo y flecha abajo avanzan (antes era al revés en la pila). Un velo con flecha al pie (`.deck-more`, clase `has-more`) avisa de que queda contenido por leer y desaparece al final.
- **Panel de cartas (`report-panel.js`).** Crea el mazo con `use3D('cards')`. Los iconos 3D del riel se montan solo si el panel va en relieve y `use3D('icons')`; **si no cargan, el panel entero cae a 2D** (`deck.setMode('flat')`). Escucha `uichange` mientras está abierto.
- **Inicio Asistente (`home-assistant.js`).** Iconos 3D solo con `use3D('icons')`; si no, clase `icons-flat` (iconos de la fuente). Reacciona en vivo: al pasar a 2D suelta el lienzo y el contexto WebGL; al volver a 3D monta un lienzo nuevo. La inclinación de la barra se apaga con `data-ui-input="2d"` (CSS) y el manejador del puntero no escribe nada.
- **Sentiment (`sentiment.js`, `sentiment-phone.js`).** Carita 3D solo con `use3D('icons')`; `createPhone(host, { gl: use3D('phone') })` decide si hay cuerpo de metal.
- **Chat (`chat.js`).** El mazo de datos en fila usa `use3D('cards')` para el relieve de las vecinas.

---

## 5. Archivos

Nuevo: `web/ui-mode.js`. Tocados: `web/deck.js`, `web/deck.css`, `web/report-panel.js`, `web/summary.js`, `web/chat.js`, `web/home-assistant.js`, `web/home-assistant.css`, `web/sentiment.js`, `web/sentiment-phone.js`, `web/settings.js`, `web/themes.css`, `web/home.html`, `web/sw.js`.

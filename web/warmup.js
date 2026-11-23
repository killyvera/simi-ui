// warmup.js: trabajo en segundo plano después de la carga inicial (home.js lo arranca tras boot.finish). La app arranca con los
// polígonos reducidos; aquí, sin estorbar la entrada ni el primer uso, se dejan listos:
//
//   1. los contornos de detalle de los estados (/map/entidades-hd.geojson): en cuanto llegan, el mapa cambia sus estados a ellos
//      (map-entidades.js comparte esta misma descarga, abierto o no el mapa)
//   2. la sección de consultas ExE: su código y las consultas con que abre (periodos, top de diagnósticos, casos por estado),
//      además de los municipios reducidos que usa para unir sus filas
//   3. los contornos de detalle de los municipios, un estado a la vez (/map/municipios-hd/<CVE_ENT>.json): solo se descargan
//      a la caché (sin analizarlos: los 32 pesan ~80 MB en memoria). Al entrar a un estado, map-municipios.js los toma de ahí
//      al instante y cambia sus municipios a ellos
//
// Con "ahorro de datos" o red lenta (2G/3G) solo se hace el paso 2: los contornos de detalle se piden al entrar a cada estado.

import { getJson } from './assets.js';
import { prefetchEntidadesHd } from './map-entidades.js';

const START_DELAY_MS = 4000;    // después de la entrada de Simi
const MUNI_GAP_MS = 400;        // respiro entre estados: la red queda libre para lo que pida el usuario
const ENTIDADES = Array.from({ length: 32 }, (_, i) => String(i + 1).padStart(2, '0'));

let started = false;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const idle = () => new Promise((ok) => (window.requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: 3000 }) : setTimeout(ok, 200)));

function slowNetwork() {
  const c = navigator.connection;
  return !!c && (c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || ''));
}

async function warmExe() {
  try {
    await getJson('/map/municipios.geojson');
    const exe = await import('./exe-mode.js');
    await exe.prewarmExe?.();
  } catch (e) {
    console.warn('[simi] precalentar ExE', e);
  }
}

/** Descarga sin analizar: deja la respuesta en la caché del service worker (o del navegador) para leerla después al instante. */
async function cacheOnly(url) {
  try {
    const res = await fetch(url, { priority: 'low' });
    if (res.ok) await res.arrayBuffer();
  } catch (e) { /* sin red: map-municipios.js la pedirá al entrar al estado */ }
}

export function startWarmup() {
  if (started) return;
  started = true;
  setTimeout(async () => {
    await idle();
    const slow = slowNetwork();
    if (!slow) prefetchEntidadesHd().catch(() => {});   // map-entidades.js aplica el detalle al llegar
    await warmExe();
    if (slow) return;
    for (const ent of ENTIDADES) {
      await idle();
      await cacheOnly(`/map/municipios-hd/${ent}.json`);
      await sleep(MUNI_GAP_MS);
    }
  }, START_DELAY_MS);
}

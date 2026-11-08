// PWA: registra el service worker y ofrece instalar la app desde Configuración cuando el navegador lo permite.
// La instalación solo es posible en contexto seguro (https o localhost); por http://<ip-de-la-red> el navegador no la ofrece.

const standalone = () => matchMedia('(display-mode: standalone)').matches
  || matchMedia('(display-mode: window-controls-overlay)').matches
  || navigator.standalone === true;

// El registro espera a que termine la pantalla de carga (boot.js avisa con 'simi-boot-done'): instalar el service worker
// precarga decenas de archivos y no debe competir por la red con el modelo y los datos. Sin pantalla de carga (otras páginas)
// o si tarda demasiado, se registra igual al cabo de un rato.
if ('serviceWorker' in navigator && isSecureContext) {
  const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => console.warn('[simi] service worker', e));
  addEventListener('load', () => {
    if (!document.getElementById('boot') || document.documentElement.dataset.boot === 'done') return register();
    let done = false;
    const once = () => { if (done) return; done = true; register(); };
    addEventListener('simi-boot-done', once, { once: true });
    setTimeout(once, 120000);
  });
}

let deferred = null;
const waiters = new Set();
const notify = () => { for (const fn of waiters) fn(); };

/** El navegador ya mostró la oferta de instalación y la app no está instalada. */
export const canInstall = () => !!deferred && !standalone();
export const isInstalled = () => standalone();

/** Avisa cuando cambia la oferta (llega, se usa o se instala). Devuelve cómo dejar de escuchar. */
export function onInstallChange(fn) {
  waiters.add(fn);
  fn();
  return () => waiters.delete(fn);
}

/** Abre el diálogo nativo de instalación. Devuelve 'accepted', 'dismissed' o null si no había oferta. */
export async function promptInstall() {
  if (!deferred) return null;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  notify();
  return outcome;
}

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  if (standalone()) return;
  deferred = e;
  notify();
});

addEventListener('appinstalled', () => { deferred = null; notify(); });

if (standalone()) document.documentElement.classList.add('pwa-standalone');

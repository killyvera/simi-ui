// Genera el código (Workflow SDK de n8n) del flujo SIMIBOT-UI: Webhook simibot-ui → SIMIBOT-PRESIDENCIA → Formato tarjeta → Respuesta.
// El nodo "Formato tarjeta" lleva una copia de netlify/functions/lib/tarjeta-core.mjs: si cambia el formato, se vuelve a generar y
// se actualiza el flujo. Uso: node scripts/n8n-simibot-ui.mjs > simibot-ui.workflow.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = fs.readFileSync(path.join(raiz, 'netlify/functions/lib/tarjeta-core.mjs'), 'utf8').replace(/^export /gm, '');
const PRESIDENCIA = 'https://containern8napp.nicerock-64f31e86.southcentralus.azurecontainerapps.io/webhook/simibot-presidencia';

const jsCode = `${core}
// respuesta de SIMIBOT-PRESIDENCIA: { output: { chat, voice, chart, csv } } (o un error de la llamada HTTP)
const r = $input.first().json || {};
if (r.error || !(r.output || r.chat)) {
  return [{ json: tarjetaError('No pude consultar a Simi en este momento. Intenta otra vez.', 'No pude consultar los datos en este momento.') }];
}
const o = r.output || r;
const t = markdownATarjeta(o.chat || '', o.voice || '', o.chart || null);
t.csv = o.csv || null;
return [{ json: t }];
`;

const codigo = `import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const webhook = trigger({
  type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'Webhook simibot-ui', parameters: { httpMethod: 'POST', path: 'simibot-ui', responseMode: 'responseNode', options: {} } }
});

const presidencia = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.3,
  config: {
    name: 'SIMIBOT-PRESIDENCIA',
    onError: 'continueRegularOutput',
    parameters: {
      method: 'POST',
      url: ${JSON.stringify(PRESIDENCIA)},
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr('{{ JSON.stringify({ chatInput: String($json.body.pregunta || "").slice(0, 500), sessionId: "simibot-ui-" + String($json.body.sessionId || "web").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) }) }}'),
      options: { timeout: 120000 }
    }
  }
});

const formato = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Formato tarjeta', parameters: { mode: 'runOnceForAllItems', jsCode: ${JSON.stringify(jsCode)} } }
});

const responder = node({
  type: 'n8n-nodes-base.respondToWebhook', version: 1.1,
  config: { name: 'Responder tarjeta', parameters: { respondWith: 'firstIncomingItem', options: {} } }
});

export default workflow('simibot-ui', 'SIMIBOT-UI')
  .add(webhook)
  .to(presidencia)
  .to(formato)
  .to(responder);
`;
process.stdout.write(codigo);

// Sends one command to the BlenderMCP addon (localhost:9876). Usage: node bl.js info | node bl.js code "<python>" | node bl.js file script.py
const net = require('net'), fs = require('fs');
const [mode, arg] = process.argv.slice(2);
const cmd = mode === 'info' ? { type: 'get_scene_info', params: {} }
  : { type: 'execute_code', params: { code: mode === 'file' ? fs.readFileSync(arg, 'utf8') : arg } };
const s = net.connect(9876, 'localhost', () => s.write(JSON.stringify(cmd)));
let buf = '';
s.on('data', (d) => { buf += d; try { const j = JSON.parse(buf); console.log(JSON.stringify(j.result ?? j, null, 1).slice(0, 4000)); s.end(); } catch (e) {} });
s.on('error', (e) => { console.error('no connection:', e.message); process.exit(1); });
setTimeout(() => { console.error('timeout'); process.exit(2); }, 120000);

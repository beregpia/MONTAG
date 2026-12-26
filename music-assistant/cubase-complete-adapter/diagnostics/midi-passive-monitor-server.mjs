// Optional local-only server for a passive Web MIDI input monitor. It does not open MIDI itself.
// Do not launch for live use without explicit approval. Opening MIDI happens only on a browser button click.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const sources = new Map([
  ['/', ['midi-passive-monitor.html', 'text/html; charset=utf-8']],
  ['/midi-passive-monitor-ui.mjs', ['midi-passive-monitor-ui.mjs', 'text/javascript; charset=utf-8']],
  ['/midi-passive-monitor-core.mjs', ['midi-passive-monitor-core.mjs', 'text/javascript; charset=utf-8']],
]);
export function makeLocalServer() {
  const files = new Map([...sources].map(([url, [name, type]]) => [url, { body: readFileSync(join(here, name)), type }]));
  return http.createServer((req, res) => {
    const port = res.socket.localPort;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('Connection', 'close');
    const file = files.get(req.url);
    if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${port}` || !file) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': file.type }); res.end(file.body);
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3 || process.argv[2] !== '--authorized-local-server') { console.error('Explicit local-server authorization required.'); process.exitCode = 2; }
  else {
    const server = makeLocalServer();
    server.listen(0, '127.0.0.1', () => console.log(`Local only: http://127.0.0.1:${server.address().port}/`));
    server.on('error', () => { console.error('LOCAL_SERVER_ERROR'); process.exitCode = 1; });
    setTimeout(() => server.close(), 300000).unref();
  }
}

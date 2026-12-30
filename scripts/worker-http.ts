// Dedicated private worker entrypoint. No Next server, supervisor or admin routes.
import { createServer } from 'node:http';
import { Drain } from '../src/services/football/drain';
import { db } from '../src/database/client';
import { routes } from './worker-routes';

const gate = new Drain();
const report = () => console.log(JSON.stringify({ event: 'WORKER_ADMISSION', ...gate.state }));
const keepAlive = setInterval(() => {
  if (gate.state.mode !== 'open') report();
}, 30000);
function unknown() {
  gate.unknown();
  report();
  process.exitCode = 1;
  keepAlive.ref();
  // Even a late fault following listener shutdown must not report a clean exit.
  if (!server.listening) setInterval(() => {}, 60000);
}
process.on('unhandledRejection', unknown);
process.on('uncaughtException', unknown);
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'close');
  const reject = (code: number) => {
    res.writeHead(code);
    res.end();
  };
  if (gate.state.mode !== 'open') return reject(503);
  // All supported operations are bodyless and consume only the query and authorization.
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0)
    return reject(400);
  const raw = req.url ?? '';
  if (!/^\/api\/(health|cron\/[a-z-]+)(\?[^#]*)?$/.test(raw)) return reject(404);
  const handler = routes.get(req.method + ' ' + raw.split('?')[0]);
  if (!handler) return reject(405);
  try {
    await gate.admit(async () => {
      const request = new Request('http://worker' + raw, {
        method: req.method,
        headers: { authorization: req.headers.authorization ?? '' },
      });
      const response = await handler(request);
      const body = await response.text();
      let status = response.status;
      if (response.ok && raw.startsWith('/api/cron/')) {
        const value = JSON.parse(body);
        if (value?.status === 'failed' || value?.status === 'error') status = 503;
      }
      if (!res.destroyed) {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(body);
      }
    });
  } catch {
    if (!res.destroyed && !res.headersSent) reject(503);
  } finally {
    if (gate.state.mode !== 'open') report();
  }
});
server.on('error', unknown);
let ending = false;
function finish() {
  if (ending) return;
  ending = true;
  const done = gate.finish(() => db.$disconnect());
  report();
  void done.then(() => {
    server.close((error) => {
      if (error || gate.state.mode !== 'closing') return unknown();
      console.log('WORKER_DRAIN_COMPLETE');
      clearInterval(keepAlive);
      // Let Node exit naturally after remaining handles close.
    });
  }).catch(unknown);
}
process.on('SIGUSR2', () => { gate.hold(); report(); });
process.on('SIGHUP', () => { gate.resume(); report(); });
process.on('SIGTERM', finish);
process.on('SIGINT', finish);
server.listen(Number(process.env.PORT ?? 3000), '0.0.0.0', report);

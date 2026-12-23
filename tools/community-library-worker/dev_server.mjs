#!/usr/bin/env node
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { createD1, createR2 } from './dev_shims.mjs';
import { handle } from './src/worker.js';
import { reconcile } from './src/reconcile.js';

const env = {
  DB: createD1(process.env.DB_FILE || ':memory:'),
  BUCKET: createR2(),
  INSTALL_SALT: process.env.INSTALL_SALT || randomBytes(24).toString('hex'),
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || randomBytes(24).toString('hex'),
};
for (const k of Object.keys(process.env)) if (/_BYTES$|_PER_|^CEFR_QUOTAS_JSON$/.test(k)) env[k] = process.env[k];
const port = Number(process.argv[2] || 8788);
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = { ...req.headers };
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : body, duplex: 'half' });
  const r = await handle(request, env, Date.now());
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(r.body ? Buffer.from(await r.arrayBuffer()) : undefined);
}).listen(port, '127.0.0.1', () => console.log(`vozneli-community-library dev: http://127.0.0.1:${port}/v1/library`));
setInterval(() => reconcile(env, Date.now(), {}).catch(() => {}), 60000).unref();

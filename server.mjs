// Servidor local para testar: node server.mjs  ->  http://localhost:4321
// Sem LEAD_WEBHOOK_URL (no .env), o lead só aparece no terminal.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleLead } from './lib/lead.js';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
// .env (fora do GitHub) com LEAD_WEBHOOK_URL: com ele, o teste local envia para o CRM de verdade.
try { process.loadEnvFile(path.join(RAIZ, '.env')); } catch { /* sem .env: o lead só aparece no terminal */ }
const PORTA = Number(process.env.PORT) || 4321;
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
};
const PUBLICO = ['index.html', 'css', 'js', 'assets'];

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/api/lead') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, {
      method: req.method,
      headers: { ...req.headers, 'x-forwarded-for': req.socket.remoteAddress },
      body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
    });
    const r = await handleLead(request, { ...process.env, MODO_DEV: '1' });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(await r.text());
    return;
  }

  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const arquivo = path.normalize(path.join(RAIZ, rel));
  if (!arquivo.startsWith(RAIZ) || !PUBLICO.some((p) => rel === p || rel.startsWith(`${p}/`))) {
    res.writeHead(404).end('Não encontrado');
    return;
  }
  try {
    const dados = await fs.readFile(arquivo);
    res.writeHead(200, { 'content-type': TIPOS[path.extname(arquivo)] || 'application/octet-stream' });
    res.end(dados);
  } catch {
    res.writeHead(404).end('Não encontrado');
  }
}).listen(PORTA, () => console.log(`Simulador em http://localhost:${PORTA}`));

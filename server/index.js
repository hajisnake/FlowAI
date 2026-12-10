/**
 * FlowAI — server bootstrap.
 * Express (UI + API) · WebSocket VNC proxy · mini RFB server · scheduler.
 */
const path = require('path');
const http = require('http');
const express = require('express');
const routes = require('./routes');
const scheduler = require('./scheduler');
const vnc = require('./vnc');
const db = require('./db');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));

// friendly access log
app.use((req, res, next) => {
  const t = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/api') || req.path.startsWith('/v1') || req.path.startsWith('/hooks')) {
      console.log(`${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - t}ms)`);
    }
  });
  next();
});

app.use('/api', routes.ui);
app.use('/v1', routes.api);
app.use('/hooks', routes.hooks);

// raw framebuffer screenshot for the HTTP fallback of the remote browser page
app.get('/api/vnc/screen.png', (req, res) => {
  const p = path.join(__dirname, '..', 'data', 'vnc-screen.png');
  res.type('png');
  res.sendFile(p, err => { if (err) { res.status(404).end(); } });
});

// SPA + static assets
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/vnc.html', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'vnc.html')));
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'FlowAI', at: Date.now() }));

// SPA fallback (non-file paths → index.html)
app.get(/^(?!\/(api|v1|hooks|vnc)\b).*/, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// error handler
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: err.message });
});

const server = http.createServer(app);

vnc.attachProxy(server);
vnc.startRfb();
scheduler.start();

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  ┌─────────────────────────────────────────────┐');
  console.log('  │  FlowAI — Virtual AI Agent & Publisher      │');
  console.log('  └─────────────────────────────────────────────┘');
  console.log(`  UI      : http://localhost:${PORT}`);
  console.log(`  API     : http://localhost:${PORT}/v1  (butuh X-API-Key)`);
  console.log(`  Webhook : http://localhost:${PORT}/hooks/:flowId`);
  console.log(`  VNC     : ws://localhost:${PORT}/vnc/ws → 127.0.0.1:${vnc.RFB_PORT}`);
  console.log('');
});

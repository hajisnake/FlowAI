/**
 * FlowAI — HTTP routes: UI API (/api), public automation API (/v1), webhooks (/hooks).
 */
const express = require('express');
const db = require('./db');
const engine = require('./engine');
const channels = require('./channels');
const nodes = require('./nodes');
const ai = require('./ai');
const scheduler = require('./scheduler');
const vnc = require('./vnc');

const router = express.Router();

/* ---------------------------- helpers ---------------------------- */

function flowPublic(f) {
  return {
    id: f.id, name: f.name, description: f.description || '',
    createdAt: f.createdAt, updatedAt: f.updatedAt,
    nodeCount: (f.nodes || []).length, edgeCount: (f.edges || []).length,
    trigger: ((f.nodes || []).find(n => n.type && n.type.startsWith('trigger.')) || {}).type || null,
    lastRun: (db.data.runs.find(r => r.flowId === f.id) || {}).at || null
  };
}

function newFlow(name, template) {
  const id = db.uid('flow');
  const base = { id, name: name || 'Flow Baru', description: '', createdAt: Date.now(), updatedAt: Date.now(), nodes: [], edges: [] };
  if (template === 'blank') return base;
  if (template === 'chat') {
    base.nodes = [
      { id: 't1', type: 'trigger.chat', x: 80, y: 160, config: { welcome: 'Halo! Ada yang bisa kubantu?' } },
      { id: 't2', type: 'ai.agent', x: 360, y: 160, config: { instructions: 'Kamu adalah agent AI FlowAI. Jawab dengan singkat dan membantu.', channels: 'facebook, twitter, instagram, youtube, blog' } },
      { id: 't3', type: 'output.respond', x: 640, y: 160, config: { template: '{{input.text}}' } }
    ];
    base.edges = [{ id: 'e1', from: 't1', to: 't2' }, { id: 'e2', from: 't2', to: 't3' }];
    return base;
  }
  if (template === 'publish') {
    base.nodes = [
      { id: 'p1', type: 'trigger.schedule', x: 60, y: 200, config: { mode: 'interval', minutes: 120, time: '09:00', datetime: '', prompt: 'Topik konten hari ini' } },
      { id: 'p2', type: 'ai.generate', x: 340, y: 200, config: { system: 'Kamu social media manager.', prompt: '{{input.prompt}}', temperature: 0.8 } },
      { id: 'p3', type: 'channel.facebook', x: 640, y: 80, config: { text: '{{input.text}}' } },
      { id: 'p4', type: 'channel.twitter', x: 640, y: 220, config: { text: '{{input.text}}' } },
      { id: 'p5', type: 'channel.instagram', x: 640, y: 360, config: { text: '{{input.text}}', imageUrl: '{{input.imageUrl}}' } }
    ];
    base.edges = [
      { id: 'e1', from: 'p1', to: 'p2' }, { id: 'e2', from: 'p2', to: 'p3' },
      { id: 'e3', from: 'p2', to: 'p4' }, { id: 'e4', from: 'p2', to: 'p5' }
    ];
    return base;
  }
  if (template === 'blog') {
    base.nodes = [
      { id: 'b1', type: 'trigger.webhook', x: 60, y: 200, config: { sample: '{\n  "title": "...",\n  "content": "...",\n  "link": "..."\n}' } },
      { id: 'b2', type: 'channel.blog', x: 340, y: 120, config: { status: 'publish', title: '{{input.title}}', body: '{{input.content}}' } },
      { id: 'b3', type: 'channel.twitter', x: 340, y: 300, config: { text: '{{input.title}}\n{{input.link}}' } },
      { id: 'b4', type: 'output.respond', x: 620, y: 200, config: { template: 'Artikel dipublikasikan: {{input.title}}' } }
    ];
    base.edges = [
      { id: 'e1', from: 'b1', to: 'b2' }, { id: 'e2', from: 'b1', to: 'b3' },
      { id: 'e3', from: 'b2', to: 'b4' }, { id: 'e4', from: 'b3', to: 'b4' }
    ];
    return base;
  }
  return base;
}

async function runAndRecord(flow, input) {
  const run = await engine.runFlow(flow, input);
  const rec = engine.recordRun(flow, run);
  return { run, rec };
}

function makePost(data) {
  return {
    id: db.uid('post'),
    title: data.title || 'Tanpa Judul',
    content: data.content || '',
    link: data.link || '',
    imageUrl: data.imageUrl || '',
    videoUrl: data.videoUrl || '',
    channels: data.channels || [],
    blogStatus: data.blogStatus || 'publish',
    status: 'draft',
    runAt: data.scheduleAt ? new Date(data.scheduleAt).getTime() : null,
    results: null,
    createdAt: Date.now(),
    publishedAt: null
  };
}

/* ---------------------------- UI API ---------------------------- */

router.get('/meta', (req, res) => {
  res.json({
    nodeTypes: nodes.metaList(),
    channels: channels.publicMeta(),
    stats: statsPayload(),
    providerConfigured: !!(db.data.settings.provider || {}).apiKey,
    aiProviderError: ai.getLastProviderError()
  });
});

function statsPayload() {
  const published = db.data.posts.filter(p => p.status === 'published' || p.status === 'partial').length;
  const scheduled = db.data.posts.filter(p => p.status === 'scheduled').length;
  const configured = channels.publicMeta().filter(c => c.configured).length;
  return {
    flows: db.data.flows.length,
    runs: db.data.runs.length,
    posts: db.data.posts.length,
    published,
    scheduled,
    channelsConfigured: configured,
    channelsTotal: channels.publicMeta().length,
    prsocial: { earned: db.data.prsocial.earned, tasksDone: db.data.prsocial.tasksDone, tasksAvailable: db.data.prsocial.tasks.filter(t => t.status !== 'done').length },
    keys: db.data.keys.length
  };
}

router.get('/stats', (req, res) => res.json(statsPayload()));
router.get('/activity', (req, res) => res.json(db.data.activity.slice(0, 100)));
router.get('/runs', (req, res) => res.json(db.data.runs.slice(0, 50)));

/* ---------------------------- flows ---------------------------- */

router.get('/flows', (req, res) => res.json(db.data.flows.map(flowPublic)));

router.post('/flows', (req, res) => {
  const f = newFlow(req.body.name, req.body.template);
  db.data.flows.push(f);
  db.logActivity('flow', 'Flow dibuat: ' + f.name, { flowId: f.id });
  res.json(f);
});

router.get('/flows/:id', (req, res) => {
  const f = db.data.flows.find(x => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'Flow tidak ditemukan' });
  res.json(f);
});

router.put('/flows/:id', (req, res) => {
  const f = db.data.flows.find(x => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'Flow tidak ditemukan' });
  const b = req.body || {};
  if (b.name != null) f.name = String(b.name).slice(0, 120);
  if (b.description != null) f.description = String(b.description).slice(0, 500);
  if (Array.isArray(b.nodes)) f.nodes = b.nodes;
  if (Array.isArray(b.edges)) f.edges = b.edges;
  f.updatedAt = Date.now();
  db.save();
  res.json(f);
});

router.delete('/flows/:id', (req, res) => {
  const i = db.data.flows.findIndex(x => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Flow tidak ditemukan' });
  const [f] = db.data.flows.splice(i, 1);
  db.logActivity('flow', 'Flow dihapus: ' + f.name, {});
  res.json({ ok: true });
});

router.post('/flows/:id/run', async (req, res) => {
  const f = db.data.flows.find(x => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'Flow tidak ditemukan' });
  try {
    const { run, rec } = await runAndRecord(f, req.body && req.body.input ? req.body.input : { message: (req.body && req.body.message) || 'manual run' });
    res.json({ ok: run.ok, error: run.error || null, steps: run.steps, result: run.result, runId: rec.id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/chat', async (req, res) => {
  const { flowId, message } = req.body || {};
  const f = db.data.flows.find(x => x.id === (flowId || 'flow_chat_agent')) ||
            db.data.flows.find(x => (x.nodes || []).some(n => n.type === 'trigger.chat'));
  if (!f) return res.status(404).json({ error: 'Tidak ada flow chat' });
  try {
    const { run, rec } = await runAndRecord(f, { message: String(message || ''), trigger: 'chat' });
    res.json({ ok: run.ok, reply: (run.result && (run.result.response || run.result.text)) || (run.error ? 'Maaf, terjadi kesalahan.' : ''), steps: run.steps, runId: rec.id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/* ---------------------------- channels ---------------------------- */

router.get('/channels', (req, res) => res.json(channels.publicMeta()));

router.put('/channels/:id', (req, res) => {
  if (!channels.adapters[req.params.id]) return res.status(404).json({ error: 'Channel tidak dikenal' });
  db.data.channels[req.params.id] = req.body || {};
  db.save();
  db.logActivity('channel', 'Konfigurasi disimpan: ' + channels.adapters[req.params.id].name, { channel: req.params.id });
  res.json({ ok: true, configured: channels.adapters[req.params.id].isConfigured(db.data.channels[req.params.id]) });
});

router.post('/channels/:id/test', async (req, res) => {
  if (!channels.adapters[req.params.id]) return res.status(404).json({ error: 'Channel tidak dikenal' });
  const r = await channels.testChannel(req.params.id);
  res.json(r);
});

/* ---------------------------- publish / posts ---------------------------- */

router.post('/publish', async (req, res) => {
  const b = req.body || {};
  const list = Array.isArray(b.channels) ? b.channels.filter(c => channels.adapters[c]) : [];
  if (!list.length) return res.status(400).json({ error: 'Pilih minimal satu kanal' });
  const post = makePost(Object.assign({}, b, { channels: list }));
  if (b.scheduleAt && new Date(b.scheduleAt).getTime() > Date.now()) {
    post.status = 'scheduled';
    db.data.posts.unshift(post);
    db.logActivity('schedule', `Dijadwalkan: "${post.title}" → ${list.join(', ')}`, { postId: post.id, runAt: post.runAt });
    db.save();
    return res.json({ ok: true, scheduled: true, post });
  }
  db.data.posts.unshift(post);
  db.save();
  await scheduler.executePost(post);
  db.logActivity('publish', `Publikasi: "${post.title}" → ${list.join(', ')} (${post.status})`, { postId: post.id });
  res.json({ ok: post.status !== 'failed', scheduled: false, post });
});

router.get('/posts', (req, res) => {
  let list = db.data.posts;
  if (req.query.channel) list = list.filter(p => (p.channels || []).includes(req.query.channel));
  if (req.query.status) list = list.filter(p => p.status === req.query.status);
  res.json(list.slice(0, 200));
});

router.post('/posts', async (req, res) => {
  const b = req.body || {};
  if (b.id) {
    const p = db.data.posts.find(x => x.id === b.id);
    if (!p) return res.status(404).json({ error: 'Post tidak ditemukan' });
    Object.assign(p, {
      title: b.title != null ? b.title : p.title,
      content: b.content != null ? b.content : p.content,
      link: b.link != null ? b.link : p.link,
      imageUrl: b.imageUrl != null ? b.imageUrl : p.imageUrl,
      channels: Array.isArray(b.channels) ? b.channels : p.channels
    });
    db.save();
    return res.json({ ok: true, post: p });
  }
  const post = makePost(b);
  db.data.posts.unshift(post);
  db.save();
  if (b.publishNow) {
    await scheduler.executePost(post);
    db.logActivity('publish', `Artikel: "${post.title}" → ${(post.channels || []).join(', ')}`, { postId: post.id });
  } else {
    db.logActivity('blog', 'Artikel disimpan (draft): ' + post.title, { postId: post.id });
  }
  res.json({ ok: true, post });
});

router.post('/posts/:id/publish', async (req, res) => {
  const p = db.data.posts.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Post tidak ditemukan' });
  if (!p.channels || !p.channels.length) p.channels = ['blog'];
  p.status = 'draft';
  await scheduler.executePost(p);
  db.logActivity('publish', `Publikasi manual: "${p.title}" → ${p.channels.join(', ')} (${p.status})`, { postId: p.id });
  res.json({ ok: p.status !== 'failed', post: p });
});

router.delete('/posts/:id', (req, res) => {
  const i = db.data.posts.findIndex(x => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Post tidak ditemukan' });
  db.data.posts.splice(i, 1);
  db.save();
  res.json({ ok: true });
});

/* ---------------------------- AI ---------------------------- */

router.post('/ai/generate', async (req, res) => {
  const { prompt, system, temperature } = req.body || {};
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: String(prompt || '') });
  const text = await ai.chat(messages, { temperature: Number(temperature) || 0.7 });
  res.json({ text, provider: db.data.settings.provider.apiKey ? 'external' : 'local', error: ai.getLastProviderError() });
});

/* ---------------------------- pr.social ---------------------------- */

router.get('/prsocial', async (req, res) => {
  const r = await channels.adapters.prsocial.listTasks(db.data.channels.prsocial || {});
  res.json(Object.assign({}, r, { earned: db.data.prsocial.earned, tasksDone: db.data.prsocial.tasksDone }));
});

router.post('/prsocial/submit', async (req, res) => {
  const { taskId, proofUrl } = req.body || {};
  const r = await channels.adapters.prsocial.submitTask(db.data.channels.prsocial || {}, { taskId, proofUrl });
  if (r.ok) db.logActivity('prsocial', `Task pr.social selesai: ${taskId} (+$${r.earned != null ? '…' : ''}saldo demo)`, { taskId });
  res.json(r);
});

/* ---------------------------- settings / keys ---------------------------- */

router.get('/settings', (req, res) => {
  const p = db.data.settings.provider;
  res.json({
    provider: { baseUrl: p.baseUrl, model: p.model, apiKeySet: !!p.apiKey, apiKeyPreview: p.apiKey ? p.apiKey.slice(0, 6) + '…' : '' },
    vncTargets: db.data.settings.vncTargets
  });
});

router.put('/settings', (req, res) => {
  const b = req.body || {};
  if (b.provider) {
    const p = db.data.settings.provider;
    if (b.provider.baseUrl != null) p.baseUrl = String(b.provider.baseUrl);
    if (b.provider.model != null) p.model = String(b.provider.model);
    if (b.provider.apiKey != null && b.provider.apiKey !== '') p.apiKey = String(b.provider.apiKey);
  }
  if (Array.isArray(b.vncTargets)) {
    db.data.settings.vncTargets = b.vncTargets
      .filter(t => t && t.host)
      .map(t => ({ name: t.name || t.host, host: String(t.host), port: Number(t.port) || 5900 }));
  }
  db.save();
  db.logActivity('settings', 'Pengaturan diperbarui', {});
  res.json({ ok: true });
});

router.get('/keys', (req, res) => {
  res.json(db.data.keys.map(k => ({ id: k.id, name: k.name, key: k.key, createdAt: k.createdAt })));
});

router.post('/keys', (req, res) => {
  const k = { id: db.uid('key'), name: (req.body && req.body.name) || 'Key baru', key: db.apiKey(), createdAt: Date.now() };
  db.data.keys.push(k);
  db.save();
  db.logActivity('keys', 'API key dibuat: ' + k.name, {});
  res.json(k);
});

router.delete('/keys/:id', (req, res) => {
  if (db.data.keys.length <= 1) return res.status(400).json({ error: 'Minimal satu API key harus ada' });
  const i = db.data.keys.findIndex(k => k.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Key tidak ditemukan' });
  db.data.keys.splice(i, 1);
  db.save();
  res.json({ ok: true });
});

/* ---------------------------- VNC ---------------------------- */

router.get('/vnc/info', (req, res) => {
  res.json({
    demoTarget: { host: '127.0.0.1', port: vnc.RFB_PORT },
    targets: db.data.settings.vncTargets,
    wsPath: '/vnc/ws'
  });
});

module.exports = router;

/* ============================ public API /v1 ============================ */

const v1 = express.Router();

function requireKey(req, res, next) {
  const key = req.get('X-API-Key') ||
    (req.get('Authorization') || '').replace(/^Bearer\s+/i, '') ||
    req.query.api_key;
  if (!key) return res.status(401).json({ error: 'API key wajib. Gunakan header X-API-Key atau ?api_key=' });
  const found = db.data.keys.find(k => k.key === key);
  if (!found) return res.status(403).json({ error: 'API key tidak valid' });
  found.lastUsed = Date.now();
  req.apiKey = found;
  next();
}

v1.use(requireKey);

v1.get('/me', (req, res) => res.json({
  ok: true, app: 'FlowAI', version: '1.0.0',
  key: { id: req.apiKey.id, name: req.apiKey.name },
  stats: statsPayload()
}));

v1.get('/flows', (req, res) => res.json(db.data.flows.map(flowPublic)));
v1.post('/flows', (req, res) => {
  const f = newFlow(req.body.name, req.body.template);
  db.data.flows.push(f); db.save();
  res.json(f);
});
v1.get('/flows/:id', (req, res) => {
  const f = db.data.flows.find(x => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'not found' });
  res.json(f);
});
v1.post('/flows/:id/run', async (req, res) => {
  const f = db.data.flows.find(x => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'not found' });
  try {
    const { run, rec } = await runAndRecord(f, req.body && req.body.input ? req.body.input : { message: 'api run' });
    res.json({ ok: run.ok, error: run.error || null, steps: run.steps, result: run.result, runId: rec.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

v1.post('/chat', async (req, res) => {
  const { flowId, message } = req.body || {};
  const f = db.data.flows.find(x => x.id === flowId) ||
            db.data.flows.find(x => (x.nodes || []).some(n => n.type === 'trigger.chat'));
  if (!f) return res.status(404).json({ error: 'no chat flow' });
  const { run } = await runAndRecord(f, { message: String(message || ''), trigger: 'chat' });
  res.json({ ok: run.ok, reply: (run.result && (run.result.response || run.result.text)) || '', steps: run.steps });
});

v1.post('/publish', async (req, res) => {
  const b = req.body || {};
  const list = Array.isArray(b.channels) ? b.channels.filter(c => channels.adapters[c]) : [];
  if (!list.length) return res.status(400).json({ error: 'channels kosong. Contoh: ["facebook","twitter","blog"]' });
  const post = makePost(Object.assign({}, b, { channels: list }));
  if (b.scheduleAt && new Date(b.scheduleAt).getTime() > Date.now()) {
    post.status = 'scheduled';
    db.data.posts.unshift(post); db.save();
    db.logActivity('api', `API: dijadwalkan "${post.title}"`, { postId: post.id });
    return res.json({ ok: true, scheduled: true, post });
  }
  db.data.posts.unshift(post); db.save();
  await scheduler.executePost(post);
  db.logActivity('api', `API: publikasi "${post.title}" → ${list.join(', ')} (${post.status})`, { postId: post.id });
  res.json({ ok: post.status !== 'failed', scheduled: false, post });
});

v1.get('/posts', (req, res) => res.json(db.data.posts.slice(0, 200)));
v1.post('/posts', async (req, res) => {
  const post = makePost(req.body || {});
  db.data.posts.unshift(post); db.save();
  if (req.body.publishNow) await scheduler.executePost(post);
  res.json({ ok: true, post });
});
v1.post('/posts/:id/publish', async (req, res) => {
  const p = db.data.posts.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!p.channels.length) p.channels = ['blog'];
  await scheduler.executePost(p);
  res.json({ ok: p.status !== 'failed', post: p });
});

v1.get('/channels', (req, res) => res.json(channels.publicMeta().map(c => ({ id: c.id, name: c.name, configured: c.configured }))));
v1.post('/channels/:id/test', async (req, res) => res.json(await channels.testChannel(req.params.id)));
v1.put('/channels/:id', (req, res) => {
  if (!channels.adapters[req.params.id]) return res.status(404).json({ error: 'unknown channel' });
  db.data.channels[req.params.id] = req.body || {};
  db.save();
  res.json({ ok: true });
});

v1.get('/tasks', async (req, res) => {
  const r = await channels.adapters.prsocial.listTasks(db.data.channels.prsocial || {});
  res.json(Object.assign({}, r, { earned: db.data.prsocial.earned, tasksDone: db.data.prsocial.tasksDone }));
});
v1.post('/tasks/:id/submit', async (req, res) => {
  const r = await channels.adapters.prsocial.submitTask(db.data.channels.prsocial || {}, { taskId: req.params.id, proofUrl: (req.body || {}).proofUrl });
  res.json(r);
});

v1.get('/activity', (req, res) => res.json(db.data.activity.slice(0, 100)));
v1.get('/stats', (req, res) => res.json(statsPayload()));
v1.post('/ai/generate', async (req, res) => {
  const text = await ai.chat([
    ...(req.body.system ? [{ role: 'system', content: req.body.system }] : []),
    { role: 'user', content: String(req.body.prompt || '') }
  ], { temperature: Number(req.body.temperature) || 0.7 });
  res.json({ text });
});
v1.get('/vnc/info', (req, res) => res.json({ demoTarget: { host: '127.0.0.1', port: vnc.RFB_PORT }, targets: db.data.settings.vncTargets, wsPath: '/vnc/ws' }));

/* webhook trigger endpoint (public, mounted at /hooks) */
const hooks = express.Router();
hooks.post('/:flowId', async (req, res) => {
  const f = db.data.flows.find(x => x.id === req.params.flowId);
  if (!f) return res.status(404).json({ error: 'Flow tidak ditemukan' });
  try {
    const { run } = await runAndRecord(f, Object.assign({}, req.body || {}, { trigger: 'webhook' }));
    res.json({ ok: run.ok, result: run.result, steps: run.steps });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = { ui: router, api: v1, hooks };

/**
 * FlowAI — Node type registry.
 * Each node type declares its palette metadata, config fields (rendered by the
 * editor form) and a run() handler used by the flow engine.
 */
const ai = require('./ai');
const channels = require('./channels');
const db = require('./db');

const TEMPLATES_HELP = 'Gunakan placeholder {{input.xxx}}, {{nodes.id.output.xxx}}, {{vars.xxx}}';

function renderTemplate(str, scope) {
  if (str == null) return str;
  return String(str).replace(/\{\{\s*([\w.\[\]]+)\s*\}\}/g, (m, path) => {
    const parts = path.split('.');
    let cur = scope;
    for (const p of parts) {
      if (cur == null) return '';
      cur = cur[p];
    }
    if (cur == null) return '';
    return typeof cur === 'object' ? JSON.stringify(cur) : String(cur);
  });
}

function scopeFor(input, ctx) {
  return {
    input: input || {},
    vars: ctx.vars || {},
    nodes: ctx.state || {},
    text: input && input.text,
    title: input && input.title,
    link: input && input.link
  };
}

const types = {
  /* ------------------------- triggers ------------------------- */
  'trigger.schedule': {
    cat: 'Trigger', label: 'Jadwal', icon: '⏱️', color: '#f59e0b', trigger: true,
    fields: [
      { key: 'mode', label: 'Mode', type: 'select', options: ['interval', 'daily', 'once'], default: 'daily' },
      { key: 'minutes', label: 'Interval (menit)', type: 'number', default: 60, showIf: v => v.mode === 'interval' },
      { key: 'time', label: 'Jam eksekusi', type: 'time', default: '09:00', showIf: v => v.mode === 'daily' },
      { key: 'datetime', label: 'Waktu sekali jalan', type: 'datetime-local', showIf: v => v.mode === 'once' },
      { key: 'prompt', label: 'Topik / instruksi konten', type: 'textarea', placeholder: 'Apa yang harus dibuat AI ketika jadwal ini aktif?' }
    ],
    async run(cfg) {
      return { trigger: 'schedule', prompt: cfg.prompt || '', at: Date.now() };
    }
  },

  'trigger.webhook': {
    cat: 'Trigger', label: 'Webhook', icon: '🪝', color: '#f59e0b', trigger: true,
    fields: [
      { key: 'sample', label: 'Contoh payload (dokumentasi)', type: 'textarea', readonly: true }
    ],
    async run(cfg, input) {
      return Object.assign({ trigger: 'webhook' }, input || {});
    }
  },

  'trigger.chat': {
    cat: 'Trigger', label: 'Chat', icon: '💬', color: '#f59e0b', trigger: true,
    fields: [
      { key: 'welcome', label: 'Pesan sambutan', type: 'text', placeholder: 'Halo! ...' }
    ],
    async run(cfg, input) {
      return { trigger: 'chat', message: (input && (input.message || input.prompt)) || '', welcome: cfg.welcome || '' };
    }
  },

  /* ------------------------- AI ------------------------- */
  'ai.generate': {
    cat: 'AI', label: 'AI Generate', icon: '✨', color: '#8b5cf6',
    fields: [
      { key: 'system', label: 'System prompt', type: 'textarea', placeholder: 'Peran AI...' },
      { key: 'prompt', label: 'Prompt', type: 'textarea', placeholder: TEMPLATES_HELP },
      { key: 'temperature', label: 'Temperature', type: 'number', step: '0.1', default: 0.7 }
    ],
    async run(cfg, input, ctx) {
      const scope = scopeFor(input, ctx);
      const prompt = renderTemplate(cfg.prompt || '{{input.prompt}}', scope);
      const system = renderTemplate(cfg.system || '', scope);
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: prompt });
      const started = Date.now();
      const text = await ai.chat(messages, { temperature: Number(cfg.temperature) || 0.7 });
      let title = null;
      let body = text;
      const tm = text.match(/^(?:Judul|Title)\s*:\s*(.+)$/m);
      if (tm) { title = tm[1].trim(); body = text.replace(tm[0], '').trim(); }
      return { text: body, title, prompt, ms: Date.now() - started, provider: db.data.settings.provider.apiKey ? 'external' : 'local' };
    }
  },

  'ai.agent': {
    cat: 'AI', label: 'AI Agent', icon: '🤖', color: '#8b5cf6',
    fields: [
      { key: 'instructions', label: 'Instruksi agent', type: 'textarea', placeholder: 'Jelaskan peran dan tugas agent...' },
      { key: 'channels', label: 'Kanal yang dikuasai', type: 'text', placeholder: 'facebook, twitter, instagram, youtube, blog' }
    ],
    async run(cfg, input, ctx) {
      const scope = scopeFor(input, ctx);
      const message = renderTemplate('{{input.message}}{{input.prompt}}', scope) || JSON.stringify(input || {});
      const channelsList = (cfg.channels || 'facebook, twitter, instagram, youtube, blog, prsocial')
        .split(',').map(s => s.trim()).filter(Boolean);
      const system = (cfg.instructions || 'Kamu adalah agent AI.') +
        '\n\nKanal yang bisa kamu atur: ' + channelsList.join(', ') + '.' +
        '\nJika diminta mempublikasikan, sebutkan kanal yang dipilih dan siapkan teks kontennya. Jawab dengan bahasa yang sama dengan user.';
      const messages = [
        { role: 'system', content: system },
        { role: 'user', content: message }
      ];
      const started = Date.now();
      const text = await ai.chat(messages, { temperature: 0.7 });
      // detect which channels the user/agent mentions
      const low = (message + ' ' + text).toLowerCase();
      const picked = channelsList.filter(c => low.includes(c) || (c === 'twitter' && low.includes('x ')));
      return { text, message, channels: picked.length ? picked : channelsList.slice(0, 3), ms: Date.now() - started };
    }
  },

  /* ------------------------- logic ------------------------- */
  'logic.condition': {
    cat: 'Logika', label: 'Kondisi', icon: '🔀', color: '#06b6d4',
    outputs: ['true', 'false'],
    fields: [
      { key: 'expression', label: 'Ekspresi (JavaScript)', type: 'text', default: 'input.text && input.text.length > 0', placeholder: 'input.mode === "sale"' }
    ],
    async run(cfg, input, ctx) {
      const scope = scopeFor(input, ctx);
      let result = false;
      try {
        const fn = new Function('input', 'vars', 'nodes', 'text', 'title', 'link',
          'try { return (' + (cfg.expression || 'true') + '); } catch (e) { return false; }');
        result = !!fn(scope.input, scope.vars, scope.nodes, scope.text, scope.title, scope.link);
      } catch (e) {
        result = false;
      }
      return { condition: result, __branch: result ? 'true' : 'false' };
    }
  },

  'logic.delay': {
    cat: 'Logika', label: 'Tunggu', icon: '⏳', color: '#06b6d4',
    fields: [
      { key: 'seconds', label: 'Detik', type: 'number', default: 5 }
    ],
    async run(cfg, input) {
      const s = Math.min(Math.max(Number(cfg.seconds) || 0, 0), 20);
      if (s > 0) await new Promise(r => setTimeout(r, s * 1000));
      return Object.assign({}, input || {}, { waited: s });
    }
  },

  'util.transform': {
    cat: 'Logika', label: 'Transform', icon: '🧩', color: '#06b6d4',
    fields: [
      { key: 'mapping', label: 'Mapping JSON (nilai mendukung template)', type: 'code', default: '{\n  "text": "{{input.text}}",\n  "link": "{{input.link}}"\n}' }
    ],
    async run(cfg, input, ctx) {
      const scope = scopeFor(input, ctx);
      let map = {};
      try { map = JSON.parse(cfg.mapping || '{}'); } catch (e) { map = {}; }
      const out = {};
      for (const [k, v] of Object.entries(map)) {
        out[k] = typeof v === 'string' ? renderTemplate(v, scope) : v;
      }
      return Object.assign({}, input || {}, out);
    }
  },

  /* ------------------------- channels ------------------------- */
  'channel.blog': channelNode('blog'),
  'channel.facebook': channelNode('facebook'),
  'channel.twitter': channelNode('twitter'),
  'channel.instagram': channelNode('instagram'),
  'channel.youtube': channelNode('youtube'),
  'channel.prsocial': channelNode('prsocial'),

  /* ------------------------- output ------------------------- */
  'output.respond': {
    cat: 'Output', label: 'Respond', icon: '📤', color: '#22c55e',
    fields: [
      { key: 'template', label: 'Template balasan', type: 'textarea', default: '{{input.text}}', help: TEMPLATES_HELP }
    ],
    async run(cfg, input, ctx) {
      const scope = scopeFor(input, ctx);
      const text = renderTemplate(cfg.template || '{{input.text}}', scope);
      return { response: text, text };
    }
  }
};

function channelFields(id) {
  if (id === 'prsocial') {
    return [
      { key: 'action', label: 'Aksi', type: 'select', options: ['list_tasks', 'submit_task'], default: 'list_tasks' },
      { key: 'taskId', label: 'Task ID (untuk submit_task)', type: 'text', showIf: v => v.action === 'submit_task' },
      { key: 'proofUrl', label: 'URL bukti (untuk submit_task)', type: 'text', showIf: v => v.action === 'submit_task' }
    ];
  }
  if (id === 'blog') {
    return [
      { key: 'status', label: 'Status', type: 'select', options: ['publish', 'draft'], default: 'publish' },
      { key: 'title', label: 'Judul', type: 'text', default: '{{input.title}}' },
      { key: 'body', label: 'Isi (markdown)', type: 'textarea', default: '{{input.text}}' }
    ];
  }
  if (id === 'youtube') {
    return [
      { key: 'title', label: 'Judul video', type: 'text', default: '{{input.title}}' },
      { key: 'text', label: 'Deskripsi', type: 'textarea', default: '{{input.text}}' },
      { key: 'videoUrl', label: 'Video URL', type: 'text', default: '{{input.videoUrl}}' }
    ];
  }
  const base = [
    { key: 'text', label: id === 'instagram' ? 'Caption' : 'Teks', type: 'textarea', default: '{{input.text}}' }
  ];
  if (id !== 'twitter') base.push({ key: 'link', label: 'Link', type: 'text', default: '{{input.link}}' });
  if (id === 'facebook' || id === 'instagram') base.push({ key: 'imageUrl', label: 'Image URL', type: 'text', default: '{{input.imageUrl}}' });
  return base;
}

function channelNode(id) {
  const meta = channels.adapters[id];
  return {
    cat: 'Kanal', label: meta ? meta.name : id, icon: meta ? meta.icon : '📡', color: meta ? meta.color : '#64748b',
    channelId: id,
    fields: channelFields(id),
    async run(cfg, input, ctx) {
      const scope = scopeFor(input, ctx);
      const payload = { source: 'flowai' };
      if (cfg.action === 'list_tasks' || (id === 'prsocial' && !cfg.taskId)) {
        const res = await channels.adapters.prsocial.listTasks(db.data.channels.prsocial || {});
        return Object.assign({}, input || {}, { prsocial: res, text: res.mode === 'demo' ? 'Berhasil memuat ' + (res.tasks || []).length + ' task pr.social (demo)' : 'Task pr.social dimuat' });
      }
      if (cfg.action === 'submit_task' || (id === 'prsocial' && cfg.taskId)) {
        const res = await channels.adapters.prsocial.submitTask(db.data.channels.prsocial || {}, { taskId: cfg.taskId, proofUrl: renderTemplate(cfg.proofUrl || '', scope) });
        db.logActivity('prsocial', 'Submit task pr.social: ' + (res.ok ? 'berhasil' : 'gagal'), res);
        return Object.assign({}, input || {}, { prsocial: res, text: res.message || ('pr.social: ' + (res.ok ? 'ok' : res.error)) });
      }
      for (const k of ['title', 'body', 'text', 'link', 'imageUrl', 'videoUrl', 'status']) {
        if (cfg[k] !== undefined && cfg[k] !== '') payload[k] = renderTemplate(cfg[k], scope);
      }
      // fallback: pakai data dari upstream bila template kosong
      if (payload.text == null && input && input.text != null) payload.text = input.text;
      if (payload.title == null && input && input.title != null) payload.title = input.title;
      if (payload.link == null && input && input.link != null) payload.link = input.link;
      if (payload.body == null) payload.body = payload.text;
      if (!payload.title && payload.text) payload.title = String(payload.text).split('\n')[0].slice(0, 80);
      const res = await channels.publishTo(id, payload);
      db.logActivity('publish', `${meta ? meta.name : id}: ${res.ok ? (res.mode === 'demo' ? 'terpublikasi (demo)' : 'terpublikasi') : 'gagal'}`,
        { flow: ctx.flowId, ok: res.ok, mode: res.mode, error: res.error || null });
      return Object.assign({}, input || {}, { ['_' + id]: res, publishResult: res });
    }
  };
}

function metaList() {
  return Object.entries(types).map(([type, t]) => ({
    type, cat: t.cat, label: t.label, icon: t.icon, color: t.color,
    trigger: !!t.trigger, outputs: t.outputs || ['main'], fields: t.fields, channelId: t.channelId || null
  }));
}

module.exports = { types, metaList, renderTemplate, scopeFor };

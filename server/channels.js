/**
 * FlowAI — Channel adapters: Blog, Facebook, Twitter/X, Instagram, YouTube, pr.social.
 * Each adapter: fields (for UI form), isConfigured(), test(), publish().
 * Without credentials every adapter runs in demo/simulation mode so the
 * whole platform is usable out of the box.
 */
const db = require('./db');

function randId() {
  return Math.random().toString(36).slice(2, 10);
}

function demoResult(channel, extra) {
  return Object.assign({
    ok: true,
    mode: 'demo',
    id: 'demo_' + randId(),
    url: 'https://demo.flowai.local/' + channel + '/' + randId(),
    message: 'Kredensial belum diisi — publikasi disimulasikan (demo mode)'
  }, extra || {});
}

async function http(url, options, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { ok: res.ok, status: res.status, json, text: text.slice(0, 1000) };
  } finally {
    clearTimeout(t);
  }
}

function networkError(e) {
  return { ok: false, mode: 'error', error: 'Gagal terhubung ke layanan: ' + e.message + ' (jaringan sandbox mungkin membatasi akses keluar)' };
}

/* Markdown -> minimal HTML for blog publishing */
function mdToHtml(md) {
  let h = String(md || '');
  h = h.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  h = h.replace(/^### (.*)$/gm, '<h3>$1</h3>');
  h = h.replace(/^## (.*)$/gm, '<h2>$1</h2>');
  h = h.replace(/^# (.*)$/gm, '<h1>$1</h1>');
  h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/\*(.+?)\*/g, '<em>$1</em>');
  h = h.replace(/^\s*[-*] (.*)$/gm, '<li>$1</li>');
  h = h.replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>');
  h = h.split(/\n{2,}/).map(p => {
    if (/^\s*<(h\d|ul|ol|blockquote|pre)/.test(p)) return p;
    return '<p>' + p.replace(/\n/g, '<br>') + '</p>';
  }).join('\n');
  return h;
}

/* ------------------------------- adapters ------------------------------- */

const adapters = {
  blog: {
    id: 'blog', name: 'Blog', icon: '📝', color: '#10b981',
    hint: 'WordPress / webhook publikasi artikel',
    fields: [
      { key: 'provider', label: 'Provider', type: 'select', options: ['wordpress', 'webhook'], default: 'wordpress' },
      { key: 'siteUrl', label: 'Site URL', type: 'text', placeholder: 'https://bloganda.com' },
      { key: 'username', label: 'Username', type: 'text', placeholder: 'admin' },
      { key: 'password', label: 'Application Password', type: 'password', placeholder: 'xxxx xxxx xxxx xxxx' },
      { key: 'webhookUrl', label: 'Webhook URL (provider=webhook)', type: 'text', placeholder: 'https://hooks.example.com/blog' }
    ],
    isConfigured(c) {
      if (!c) return false;
      if (c.provider === 'webhook') return !!c.webhookUrl;
      return !!(c.siteUrl && c.username && c.password);
    },
    async test(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', message: 'Demo mode — isi kredensial WordPress untuk publikasi asli' };
      try {
        if (c.provider === 'webhook') {
          const r = await http(c.webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'flowai.test', at: Date.now() }) });
          return { ok: r.ok, status: r.status, message: r.ok ? 'Webhook merespons OK' : 'Webhook HTTP ' + r.status };
        }
        const url = c.siteUrl.replace(/\/+$/, '') + '/wp-json/wp/v2/users/me';
        const auth = Buffer.from(c.username + ':' + c.password).toString('base64');
        const r = await http(url, { headers: { Authorization: 'Basic ' + auth } });
        return { ok: r.ok, status: r.status, message: r.ok ? 'Terhubung ke WordPress: ' + ((r.json && r.json.name) || '') : 'WordPress HTTP ' + r.status };
      } catch (e) { return networkError(e); }
    },
    async publish(c, p) {
      if (!this.isConfigured(c)) return demoResult('blog', { title: p.title });
      try {
        const html = p.html || mdToHtml(p.body || p.text || '');
        if (c.provider === 'webhook') {
          const r = await http(c.webhookUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: p.title, content: p.body || p.text, html, link: p.link, imageUrl: p.imageUrl, source: 'flowai' })
          });
          return { ok: r.ok, mode: 'live', status: r.status, id: (r.json && (r.json.id || r.json.postId)) || null, url: (r.json && r.json.url) || c.webhookUrl, raw: r.json };
        }
        const base = c.siteUrl.replace(/\/+$/, '');
        const auth = Buffer.from(c.username + ':' + c.password).toString('base64');
        const r = await http(base + '/wp-json/wp/v2/posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + auth },
          body: JSON.stringify({ title: p.title, content: html, status: p.status === 'draft' ? 'draft' : 'publish', excerpt: p.excerpt || '' })
        });
        return { ok: r.ok, mode: 'live', status: r.status, id: r.json && r.json.id, url: r.json && r.json.link, error: r.ok ? null : r.text };
      } catch (e) { return networkError(e); }
    }
  },

  facebook: {
    id: 'facebook', name: 'Facebook', icon: '📘', color: '#1877f2',
    hint: 'Page access token via Graph API',
    fields: [
      { key: 'pageId', label: 'Page ID', type: 'text', placeholder: '1234567890' },
      { key: 'accessToken', label: 'Page Access Token', type: 'password' },
      { key: 'apiVersion', label: 'API Version', type: 'text', default: 'v20.0' }
    ],
    isConfigured(c) { return !!(c && c.pageId && c.accessToken); },
    async test(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', message: 'Demo mode — isi Page ID & Access Token untuk publikasi asli' };
      try {
        const v = c.apiVersion || 'v20.0';
        const r = await http(`https://graph.facebook.com/${v}/${c.pageId}?fields=id,name&access_token=${encodeURIComponent(c.accessToken)}`);
        return { ok: r.ok, status: r.status, message: r.ok ? 'Terhubung ke halaman: ' + (r.json && r.json.name) : 'Graph API HTTP ' + r.status + ' — ' + r.text };
      } catch (e) { return networkError(e); }
    },
    async publish(c, p) {
      if (!this.isConfigured(c)) return demoResult('facebook', { preview: (p.text || '').slice(0, 80) });
      try {
        const v = c.apiVersion || 'v20.0';
        const msg = [p.text, p.link].filter(Boolean).join('\n');
        let r;
        if (p.imageUrl) {
          r = await http(`https://graph.facebook.com/${v}/${c.pageId}/photos?access_token=${encodeURIComponent(c.accessToken)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: p.imageUrl, caption: msg })
          });
        } else {
          r = await http(`https://graph.facebook.com/${v}/${c.pageId}/feed?access_token=${encodeURIComponent(c.accessToken)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg, link: p.link || undefined })
          });
        }
        return { ok: r.ok, mode: 'live', status: r.status, id: r.json && (r.json.id || r.json.post_id), url: r.json && r.json.id ? 'https://facebook.com/' + r.json.id : null, error: r.ok ? null : r.text };
      } catch (e) { return networkError(e); }
    }
  },

  twitter: {
    id: 'twitter', name: 'Twitter / X', icon: '🐦', color: '#1d9bf0',
    hint: 'API v2 dengan Bearer token',
    fields: [
      { key: 'bearerToken', label: 'Bearer Token (OAuth 2.0)', type: 'password' },
      { key: 'apiBase', label: 'API Base', type: 'text', default: 'https://api.twitter.com' }
    ],
    isConfigured(c) { return !!(c && c.bearerToken); },
    async test(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', message: 'Demo mode — isi Bearer Token untuk publikasi asli' };
      try {
        const base = (c.apiBase || 'https://api.twitter.com').replace(/\/+$/, '');
        const r = await http(base + '/2/users/me', { headers: { Authorization: 'Bearer ' + c.bearerToken } });
        return { ok: r.ok, status: r.status, message: r.ok ? 'Terhubung sebagai @' + ((r.json && r.json.data && r.json.data.username) || '?') : 'API HTTP ' + r.status + ' — ' + r.text };
      } catch (e) { return networkError(e); }
    },
    async publish(c, p) {
      if (!this.isConfigured(c)) return demoResult('twitter', { preview: (p.text || '').slice(0, 80) });
      try {
        const base = (c.apiBase || 'https://api.twitter.com').replace(/\/+$/, '');
        let text = (p.text || '').trim();
        if (p.link && !text.includes(p.link)) text = (text + '\n' + p.link).trim();
        if (text.length > 280) text = text.slice(0, 277) + '...';
        const r = await http(base + '/2/tweets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.bearerToken },
          body: JSON.stringify({ text })
        });
        const id = r.json && r.json.data && r.json.data.id;
        return { ok: r.ok, mode: 'live', status: r.status, id, url: id ? 'https://x.com/i/status/' + id : null, error: r.ok ? null : r.text };
      } catch (e) { return networkError(e); }
    }
  },

  instagram: {
    id: 'instagram', name: 'Instagram', icon: '📸', color: '#e1306c',
    hint: 'Instagram Graph API (akun Business/Creator)',
    fields: [
      { key: 'igUserId', label: 'Instagram Business Account ID', type: 'text' },
      { key: 'accessToken', label: 'Access Token', type: 'password' },
      { key: 'apiVersion', label: 'API Version', type: 'text', default: 'v20.0' }
    ],
    isConfigured(c) { return !!(c && c.igUserId && c.accessToken); },
    async test(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', message: 'Demo mode — isi Account ID & Access Token untuk publikasi asli' };
      try {
        const v = c.apiVersion || 'v20.0';
        const r = await http(`https://graph.facebook.com/${v}/${c.igUserId}?fields=id,username&access_token=${encodeURIComponent(c.accessToken)}`);
        return { ok: r.ok, status: r.status, message: r.ok ? 'Terhubung ke @' + ((r.json && r.json.username) || '?') : 'Graph API HTTP ' + r.status + ' — ' + r.text };
      } catch (e) { return networkError(e); }
    },
    async publish(c, p) {
      if (!this.isConfigured(c)) return demoResult('instagram', { preview: (p.text || '').slice(0, 80) });
      if (!p.imageUrl) return { ok: false, mode: 'live', error: 'Instagram butuh imageUrl (upload gambar) untuk publikasi' };
      try {
        const v = c.apiVersion || 'v20.0';
        const token = encodeURIComponent(c.accessToken);
        const create = await http(`https://graph.facebook.com/${v}/${c.igUserId}/media?access_token=${token}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_url: p.imageUrl, caption: [p.text, p.link].filter(Boolean).join('\n') })
        });
        if (!create.ok) return { ok: false, mode: 'live', status: create.status, error: create.text };
        const creationId = create.json.id;
        const pub = await http(`https://graph.facebook.com/${v}/${c.igUserId}/media_publish?access_token=${token}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ creation_id: creationId })
        });
        const id = pub.json && pub.json.id;
        return { ok: pub.ok, mode: 'live', status: pub.status, id, url: id ? 'https://www.instagram.com/p/' + id : null, error: pub.ok ? null : pub.text };
      } catch (e) { return networkError(e); }
    }
  },

  youtube: {
    id: 'youtube', name: 'YouTube', icon: '🎬', color: '#ff0000',
    hint: 'Data API v3 (OAuth2 untuk upload video)',
    fields: [
      { key: 'apiKey', label: 'API Key', type: 'password' },
      { key: 'clientId', label: 'OAuth Client ID', type: 'text' },
      { key: 'clientSecret', label: 'OAuth Client Secret', type: 'password' },
      { key: 'refreshToken', label: 'Refresh Token', type: 'password' },
      { key: 'privacyStatus', label: 'Privacy Status', type: 'select', options: ['public', 'unlisted', 'private'], default: 'public' }
    ],
    isConfigured(c) { return !!(c && ((c.apiKey) || (c.clientId && c.clientSecret && c.refreshToken))); },
    async test(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', message: 'Demo mode — isi API Key / OAuth untuk publikasi asli' };
      try {
        if (c.clientId && c.clientSecret && c.refreshToken) {
          const r = await http('https://oauth2.googleapis.com/token', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.clientId, client_secret: c.clientSecret }).toString()
          });
          return { ok: r.ok, status: r.status, message: r.ok ? 'OAuth token berhasil diperbarui' : 'OAuth gagal: ' + r.text };
        }
        const r = await http('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&key=' + encodeURIComponent(c.apiKey));
        return { ok: r.ok, status: r.status, message: r.ok ? 'API key valid' : 'API HTTP ' + r.status + ' — ' + r.text };
      } catch (e) { return networkError(e); }
    },
    async publish(c, p) {
      if (!this.isConfigured(c)) return demoResult('youtube', { title: p.title, preview: (p.text || '').slice(0, 80) });
      try {
        if (!(c.clientId && c.clientSecret && c.refreshToken)) {
          return { ok: false, mode: 'live', error: 'Upload video YouTube memerlukan OAuth (clientId, clientSecret, refreshToken). API key hanya untuk baca data.' };
        }
        const tok = await http('https://oauth2.googleapis.com/token', {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.clientId, client_secret: c.clientSecret }).toString()
        });
        if (!tok.ok) return { ok: false, mode: 'live', status: tok.status, error: 'Refresh token gagal: ' + tok.text };
        const access = tok.json.access_token;
        const meta = {
          snippet: { title: p.title || 'Video FlowAI', description: [p.text, p.link].filter(Boolean).join('\n'), tags: p.tags || ['flowai'] },
          status: { privacyStatus: c.privacyStatus || 'public' }
        };
        let media;
        if (p.videoUrl) {
          const dl = await http(p.videoUrl, {}, 120000);
          if (!dl.ok) return { ok: false, mode: 'live', error: 'Gagal mengunduh videoUrl' };
          media = Buffer.from(dl.text, 'binary');
        } else if (p.videoBase64) {
          media = Buffer.from(p.videoBase64, 'base64');
        } else {
          return { ok: false, mode: 'live', error: 'YouTube butuh videoUrl (atau videoBase64) pada payload' };
        }
        const boundary = 'flowai' + randId();
        const parts = [];
        parts.push(Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`));
        parts.push(Buffer.from(`--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`));
        parts.push(media);
        parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
        const body = Buffer.concat(parts);
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 300000);
        try {
          const res = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=multipart', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'multipart/related; boundary=' + boundary, 'Content-Length': body.length },
            body, signal: ctrl.signal
          });
          const j = await res.json().catch(() => null);
          const id = j && j.id;
          return { ok: res.ok, mode: 'live', status: res.status, id, url: id ? 'https://youtu.be/' + id : null, error: res.ok ? null : JSON.stringify(j) };
        } finally { clearTimeout(t); }
      } catch (e) { return networkError(e); }
    }
  },

  prsocial: {
    id: 'prsocial', name: 'pr.social', icon: '💼', color: '#f59e0b',
    hint: 'Task berbayar di pr.social — daftar task & submit bukti',
    fields: [
      { key: 'apiBase', label: 'API Base URL', type: 'text', default: 'https://pr.social' },
      { key: 'authMode', label: 'Mode Auth', type: 'select', options: ['token', 'password'], default: 'token' },
      { key: 'token', label: 'API Token', type: 'password' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'password', label: 'Password', type: 'password' }
    ],
    isConfigured(c) {
      if (!c) return false;
      if (c.authMode === 'password') return !!(c.email && c.password);
      return !!c.token;
    },
    async listTasks(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', tasks: db.data.prsocial.tasks };
      try {
        const base = (c.apiBase || 'https://pr.social').replace(/\/+$/, '');
        const headers = c.authMode === 'password'
          ? { 'Content-Type': 'application/json' }
          : { Authorization: 'Bearer ' + c.token };
        const body = c.authMode === 'password' ? JSON.stringify({ email: c.email, password: c.password }) : undefined;
        const r = await http(base + '/api/tasks', { method: body ? 'POST' : 'GET', headers, body });
        if (r.ok && Array.isArray(r.json && (r.json.tasks || r.json.data || r.json))) {
          return { ok: true, mode: 'live', tasks: r.json.tasks || r.json.data || r.json };
        }
        return { ok: true, mode: 'demo', note: 'API pr.social tidak merespons format yang dikenali — memakai data demo', tasks: db.data.prsocial.tasks, liveError: r.text };
      } catch (e) {
        return { ok: true, mode: 'demo', note: 'Jaringan ke pr.social gagal (' + e.message + ') — memakai data demo', tasks: db.data.prsocial.tasks };
      }
    },
    async submitTask(c, payload) {
      const p = db.data.prsocial;
      const task = p.tasks.find(t => t.id === payload.taskId);
      if (!this.isConfigured(c)) {
        if (task && task.status !== 'done') {
          task.status = 'done';
          p.tasksDone += 1;
          p.earned = Math.round((p.earned + (task.reward || 0)) * 100) / 100;
          db.save();
        }
        return { ok: true, mode: 'demo', earned: p.earned, tasksDone: p.tasksDone, message: 'Task disimulasikan (demo) — hadiah ditambahkan ke saldo demo' };
      }
      try {
        const base = (c.apiBase || 'https://pr.social').replace(/\/+$/, '');
        const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (c.token || '') };
        const r = await http(base + '/api/tasks/' + encodeURIComponent(payload.taskId) + '/submit', {
          method: 'POST', headers, body: JSON.stringify({ proofUrl: payload.proofUrl || '', url: payload.url || (task && task.url) })
        });
        if (r.ok) {
          if (task) task.status = 'done';
          p.tasksDone += 1;
          p.earned = Math.round((p.earned + (task ? task.reward || 0 : 0)) * 100) / 100;
          db.save();
          return { ok: true, mode: 'live', earned: p.earned, tasksDone: p.tasksDone };
        }
        return { ok: false, mode: 'live', status: r.status, error: r.text };
      } catch (e) {
        return { ok: false, mode: 'live', error: 'Gagal submit ke pr.social: ' + e.message + ' — gunakan mode Remote Browser (VNC) untuk menyelesaikan task lewat UI' };
      }
    },
    async test(c) {
      if (!this.isConfigured(c)) return { ok: true, mode: 'demo', message: 'Demo mode — isi token pr.social, atau kerjakan task via Remote Browser (VNC)' };
      const list = await this.listTasks(c);
      return { ok: true, mode: list.mode, message: list.mode === 'live' ? 'Terhubung ke pr.social API' : 'Terkonfigurasi tapi API tidak dikenali — memakai demo' };
    },
    async publish(c, p) {
      // channel node "prsocial" default action: list tasks (or submit when taskId given)
      if (p.taskId) return this.submitTask(c, p);
      return this.listTasks(c);
    }
  }
};

function publicMeta() {
  return Object.values(adapters).map(a => {
    const cfg = db.data.channels[a.id] || {};
    return {
      id: a.id, name: a.name, icon: a.icon, color: a.color, hint: a.hint,
      fields: a.fields,
      configured: a.isConfigured(cfg),
      config: cfg
    };
  });
}

async function publishTo(channelId, payload) {
  const a = adapters[channelId];
  if (!a) return { ok: false, error: 'Channel tidak dikenal: ' + channelId };
  const cfg = db.data.channels[channelId] || {};
  return a.publish(cfg, payload);
}

async function testChannel(channelId) {
  const a = adapters[channelId];
  if (!a) return { ok: false, error: 'Channel tidak dikenal: ' + channelId };
  return a.test(db.data.channels[channelId] || {});
}

module.exports = { adapters, publicMeta, publishTo, testChannel, mdToHtml };

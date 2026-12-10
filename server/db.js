/**
 * FlowAI — JSON file database (no external DB required).
 * Stores flows, channel credentials, posts, runs, activity, API keys, settings.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

function uid(prefix = 'id') {
  return prefix + '_' + crypto.randomBytes(5).toString('hex');
}

function apiKey() {
  return 'fai_' + crypto.randomBytes(24).toString('hex');
}

function defaultFlows() {
  return [
    {
      id: 'flow_daily_content',
      name: 'Konten Harian → Multi Kanal',
      description: 'Setiap pagi: AI membuat konten lalu posting ke Blog, Facebook, Twitter dan Instagram.',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      nodes: [
        { id: 'n1', type: 'trigger.schedule', x: 60, y: 180, config: { mode: 'daily', time: '09:00', minutes: 180, datetime: '', prompt: 'Buat konten promosi produk digital untuk minggu ini. Bahasa Indonesia, nada profesional tapi santai, sertakan ajakan bertindak.' } },
        { id: 'n2', type: 'ai.generate', x: 340, y: 180, config: { system: 'Kamu adalah social media manager ahli untuk brand Indonesia. Buat konten yang menarik, ringkas, dan cocok untuk banyak platform.', prompt: '{{input.prompt}}', temperature: 0.8 } },
        { id: 'n3', type: 'channel.blog', x: 620, y: 60, config: { status: 'publish', title: '{{input.title}}', body: '{{input.text}}' } },
        { id: 'n4', type: 'channel.facebook', x: 620, y: 180, config: { text: '{{input.text}}', link: '{{input.link}}' } },
        { id: 'n5', type: 'channel.twitter', x: 620, y: 300, config: { text: '{{input.text}}' } },
        { id: 'n6', type: 'channel.instagram', x: 620, y: 420, config: { text: '{{input.text}}', imageUrl: '{{input.imageUrl}}' } }
      ],
      edges: [
        { id: 'e1', from: 'n1', to: 'n2' },
        { id: 'e2', from: 'n2', to: 'n3' },
        { id: 'e3', from: 'n2', to: 'n4' },
        { id: 'e4', from: 'n2', to: 'n5' },
        { id: 'e5', from: 'n2', to: 'n6' }
      ]
    },
    {
      id: 'flow_chat_agent',
      name: 'Agent Chat Sosial Media',
      description: 'Chat dengan AI agent untuk merancang konten, caption, hashtag dan rencana posting.',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      nodes: [
        { id: 'c1', type: 'trigger.chat', x: 80, y: 200, config: { welcome: 'Halo! Aku agen sosial media kamu. Mau bikin konten untuk apa?' } },
        { id: 'c2', type: 'ai.agent', x: 380, y: 200, config: { instructions: 'Kamu adalah agent sosial media FlowAI. Jawab dalam bahasa Indonesia. Bantu user membuat judul, caption, hashtag, dan saran waktu posting untuk Facebook, Twitter/X, Instagram, YouTube dan blog. Jawaban ringkas dan terstruktur.', channels: 'facebook, twitter, instagram, youtube, blog' } },
        { id: 'c3', type: 'output.respond', x: 680, y: 200, config: { template: '{{input.text}}' } }
      ],
      edges: [
        { id: 'ce1', from: 'c1', to: 'c2' },
        { id: 'ce2', from: 'c2', to: 'c3' }
      ]
    },
    {
      id: 'flow_blog_to_social',
      name: 'Blog → Sosmed (Webhook)',
      description: 'Kirim data artikel ke URL webhook, lalu otomatis dibagikan ke Twitter & Facebook.',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      nodes: [
        { id: 'w1', type: 'trigger.webhook', x: 60, y: 200, config: { sample: '{\n  "title": "Judul Artikel",\n  "content": "Isi artikel...",\n  "link": "https://blog.example.com/post"\n}' } },
        { id: 'w2', type: 'ai.generate', x: 340, y: 200, config: { system: 'Buat caption media sosial dari artikel. Maksimal 240 karakter untuk Twitter, tambahkan 3 hashtag.', prompt: 'Buat caption untuk artikel berikut:\nJudul: {{input.title}}\n\n{{input.content}}\n\nLink: {{input.link}}' } },
        { id: 'w3', type: 'channel.twitter', x: 640, y: 120, config: { text: '{{input.text}}\n{{input.link}}' } },
        { id: 'w4', type: 'channel.facebook', x: 640, y: 260, config: { text: '{{input.text}}', link: '{{input.link}}' } },
        { id: 'w5', type: 'output.respond', x: 920, y: 200, config: { template: 'Selesai dibagikan. {{input.text}}' } }
      ],
      edges: [
        { id: 'we1', from: 'w1', to: 'w2' },
        { id: 'we2', from: 'w2', to: 'w3' },
        { id: 'we3', from: 'w2', to: 'w4' },
        { id: 'we4', from: 'w3', to: 'w5' },
        { id: 'we5', from: 'w4', to: 'w5' }
      ]
    }
  ];
}

function defaults() {
  return {
    settings: {
      provider: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
      vncTargets: [{ name: 'Demo Desktop', host: '127.0.0.1', port: 5901 }]
    },
    channels: { blog: {}, facebook: {}, twitter: {}, instagram: {}, youtube: {}, prsocial: {} },
    keys: [{ id: uid('key'), name: 'Default', key: apiKey(), createdAt: Date.now() }],
    flows: defaultFlows(),
    posts: [],
    runs: [],
    activity: [],
    schedules: {},
    prsocial: {
      earned: 0,
      tasksDone: 0,
      tasks: [
        { id: 't1', title: 'Like & comment postingan Instagram', platform: 'instagram', reward: 0.05, url: 'https://www.instagram.com/p/demo1/', status: 'available' },
        { id: 't2', title: 'Follow akun di Twitter / X', platform: 'twitter', reward: 0.03, url: 'https://x.com/demo_status/1', status: 'available' },
        { id: 't3', title: 'Subscribe channel YouTube', platform: 'youtube', reward: 0.08, url: 'https://www.youtube.com/watch?v=demo', status: 'available' },
        { id: 't4', title: 'Share postingan ke Facebook', platform: 'facebook', reward: 0.04, url: 'https://www.facebook.com/demo/posts/1', status: 'available' },
        { id: 't5', title: 'Baca artikel blog + tinggalkan komentar', platform: 'blog', reward: 0.06, url: 'https://blog.example.com/artikel-demo', status: 'available' },
        { id: 't6', title: 'Retweet dan like 3 tweet', platform: 'twitter', reward: 0.05, url: 'https://x.com/demo_status/2', status: 'available' },
        { id: 't7', title: 'Tonton video YouTube 60 detik', platform: 'youtube', reward: 0.04, url: 'https://www.youtube.com/watch?v=demo2', status: 'available' },
        { id: 't8', title: 'Kunjungi halaman landing', platform: 'blog', reward: 0.02, url: 'https://example.com/landing', status: 'available' }
      ]
    }
  };
}

function mergeDefaults(data) {
  const d = defaults();
  if (!data || typeof data !== 'object') return d;
  for (const k of Object.keys(d)) {
    if (data[k] === undefined) data[k] = d[k];
  }
  if (data.settings) {
    data.settings.provider = Object.assign({}, d.settings.provider, data.settings.provider || {});
    if (!Array.isArray(data.settings.vncTargets)) data.settings.vncTargets = d.settings.vncTargets;
  }
  if (data.prsocial && !Array.isArray(data.prsocial.tasks)) data.prsocial.tasks = d.prsocial.tasks;
  return data;
}

let data;
try {
  data = mergeDefaults(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
} catch (e) {
  data = defaults();
}

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('[db] save failed:', e.message);
    }
  }, 150);
}

function saveNow() {
  if (timer) { clearTimeout(timer); timer = null; }
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
  } catch (e) { console.error('[db] saveNow failed:', e.message); }
}

function logActivity(type, message, meta) {
  data.activity.unshift({ id: uid('act'), at: Date.now(), type, message, meta: meta || null });
  if (data.activity.length > 500) data.activity.length = 500;
  save();
}

process.on('exit', saveNow);
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

module.exports = { data, save, saveNow, logActivity, uid, apiKey, DATA_DIR };

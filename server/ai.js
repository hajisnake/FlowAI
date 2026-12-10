/**
 * FlowAI — AI engine.
 * Uses an OpenAI-compatible provider when configured, otherwise falls back to
 * a built-in local generator so the platform always works (demo mode).
 */
const db = require('./db');

let lastError = null;

async function chat(messages, opts = {}) {
  const p = db.data.settings.provider || {};
  if (p.apiKey && p.baseUrl) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 60000);
      const res = await fetch(p.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + p.apiKey },
        body: JSON.stringify({
          model: p.model || 'gpt-4o-mini',
          messages,
          temperature: opts.temperature != null ? opts.temperature : 0.7
        }),
        signal: controller.signal
      });
      clearTimeout(t);
      if (res.ok) {
        const j = await res.json();
        const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (text) { lastError = null; return text.trim(); }
        lastError = 'Provider mengembalikan respons kosong';
      } else {
        lastError = 'Provider HTTP ' + res.status + ': ' + (await res.text()).slice(0, 200);
      }
    } catch (e) {
      lastError = e.message;
      console.warn('[ai] provider error, memakai generator lokal:', e.message);
    }
  }
  return localChat(messages, opts);
}

function getLastProviderError() { return lastError; }

/* ---------------- local fallback generator ---------------- */

const ID_WORDS = ['yang', 'dan', 'untuk', 'dengan', 'ini', 'itu', 'atau', 'karena', 'akan', 'bisa', 'dari', 'ke', 'di', 'buat', 'konten', 'postingan', 'saya', 'kamu', 'kami'];
const EN_WORDS = ['the', 'and', 'for', 'with', 'this', 'that', 'or', 'because', 'will', 'can', 'from', 'to', 'in', 'make', 'content', 'post', 'you', 'we'];

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

function detectLang(text) {
  const t = ' ' + (text || '').toLowerCase() + ' ';
  let id = 0, en = 0;
  for (const w of ID_WORDS) if (t.includes(' ' + w + ' ')) id++;
  for (const w of EN_WORDS) if (t.includes(' ' + w + ' ')) en++;
  return id >= en ? 'id' : 'en';
}

function stripPlaceholders(s) {
  return (s || '').replace(/\{\{[^}]+\}\}/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractTopic(userText) {
  let t = stripPlaceholders(userText);
  t = t.replace(/^(buatkan|buat|tolong|please|generate|tulis|write|posting|post)\s+/i, '');
  const m = t.match(/(?:tentang|about|mengenai|regarding|untuk topik)\s+(.{3,120})/i);
  if (m) return m[1].replace(/[.!?,]+$/, '').trim();
  // ambil kalimat pertama saja agar instruksi tambahan tidak ikut jadi topik
  const firstSentence = t.split(/[.!?]\s|\n/)[0].trim();
  if (firstSentence.length > 8) t = firstSentence;
  t = t.replace(/^(caption|konten|content|artikel|article|post|social media|media sosial)\s+(?:untuk|about|tentang|dari|for)?\s*/i, '');
  t = t.trim();
  if (t.length > 90) t = t.slice(0, 90).trim();
  return t || (detectLang(userText) === 'id' ? 'produk digital unggulan' : 'your featured product');
}

function keywords(topic, n = 4) {
  const stop = new Set([...ID_WORDS, ...EN_WORDS, 'yang', 'untuk', 'dengan']);
  const words = topic.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => w.length > 3 && !stop.has(w));
  const seen = new Set(); const out = [];
  for (const w of words) { if (!seen.has(w)) { seen.add(w); out.push(w); } }
  while (out.length < n) out.push(['tips', 'update', 'promo', 'viral', 'manual', 'review'][out.length % 6]);
  return out.slice(0, n);
}

function titleCase(s) {
  return s.replace(/\b\w/g, c => c.toUpperCase());
}

function makeHashtags(topic, lang) {
  const kw = keywords(topic, 5);
  const tags = kw.map(w => '#' + titleCase(w.replace(/\s+/g, '')));
  tags.push(lang === 'id' ? '#Rekomendasi' : '#Recommended');
  return tags.join(' ');
}

function socialPost(topic, lang, seed) {
  const kw = keywords(topic, 3);
  const hookId = [
    `🚀 ${titleCase(topic)} — ini yang perlu kamu tahu:`,
    `✨ Sedang bahas ${topic} nih. Simak sampai habis!`,
    `💡 Ternyata ${topic} itu lebih mudah dari yang kamu kira.`,
    `🔥 ${titleCase(topic)} lagi naik daun. Jangan ketinggalan!`
  ];
  const hookEn = [
    `🚀 ${titleCase(topic)} — here's what you need to know:`,
    `✨ Let's talk about ${topic}. Swipe to the end!`,
    `💡 Turns out ${topic} is easier than you think.`,
    `🔥 ${titleCase(topic)} is trending right now. Don't miss out!`
  ];
  const hooks = lang === 'id' ? hookId : hookEn;
  const hook = hooks[seed % hooks.length];
  const bodyId = [
    `Kami rangkum 3 poin penting seputar ${topic}:\n1. Mulai dari dasar dulu biar tidak bingung\n2. Konsisten lebih penting daripada sempurna\n3. Pakai tools yang tepat untuk hemat waktu`,
    `${titleCase(topic)} bisa jadi game changer kalau kamu tahu caranya.\n\nYang paling sering dilewati: riset audiens dan jadwal posting yang rapi. Dua hal itu naikkan hasil hingga 2x lipat.`
  ];
  const bodyEn = [
    `We broke ${topic} down into 3 key points:\n1. Start with the fundamentals\n2. Consistency beats perfection\n3. Use the right tools to save time`,
    `${titleCase(topic)} can be a game changer once you know how.\n\nMost people skip audience research and a clean posting schedule — those two alone can double your results.`
  ];
  const bodies = lang === 'id' ? bodyId : bodyEn;
  const cta = lang === 'id'
    ? 'Komen kalau mau versi lengkapnya, dan share ke teman yang butuh! 👇'
    : 'Comment if you want the full version, and share it with someone who needs it! 👇';
  return `${hook}\n\n${bodies[seed % bodies.length]}\n\n${cta}\n\n${makeHashtags(topic, lang)}`;
}

function writeArticle(topic, lang, seed) {
  const kw = keywords(topic, 4);
  const title = lang === 'id'
    ? `Panduan Lengkap ${titleCase(topic)} untuk Pemula`
    : `The Complete Guide to ${titleCase(topic)} for Beginners`;
  const sections = lang === 'id'
    ? [
        ['Mengapa ' + titleCase(topic) + ' Penting', `Banyak orang masih meremehkan potensi ${topic}. Padahal data menunjukkan permintaannya terus naik setiap tahun. Dengan pendekatan yang tepat, ${topic} bisa jadi sumber hasil yang konsisten — bukan sekadar tren sesaat.`],
        ['Langkah Dasar yang Harus Dikuasai', `Mulailah dari fondasi: pahami audiens, tentukan tujuan yang jelas, lalu susun rencana sederhana. Kuncinya di ${topic} adalah konsistensi. Lakukan sedikit tapi rutin, lebih baik daripada besar-besaran lalu berhenti.`],
        ['Kesalahan Umum yang Perlu Dihindari', `Jangan langsung mengejar metrik tanpa strategi. Kesalahan terbesar seputar ${topic} adalah posting tanpa arah, mengabaikan analitik, dan tidak berinteraksi dengan audiens. Perbaiki ketiganya dulu sebelum naik level.`],
        ['Strategi Lanjutan untuk Hasil Maksimal', `Setelah dasar kuat, coba optimasi: uji beberapa format konten, atur jadwal posting teratur, dan manfaatkan ${kw.join(', ')} sebagai pilar topik. Ukur hasilnya tiap minggu dan sesuaikan.`]
      ]
    : [
        ['Why ' + titleCase(topic) + ' Matters', `Many people underestimate the potential of ${topic}. The numbers show demand keeps growing every year. With the right approach, ${topic} can become a steady source of results — not just a passing trend.`],
        ['The Core Steps You Must Master', `Start with the foundation: understand your audience, set a clear goal, then build a simple plan. The key to ${topic} is consistency. Small and regular beats big and occasional every time.`],
        ['Common Mistakes to Avoid', `Don't chase metrics without a strategy. The biggest mistakes around ${topic} are posting without direction, ignoring analytics, and skipping engagement. Fix those three before leveling up.`],
        ['Advanced Tactics for Maximum Results', `Once the basics are solid, optimize: test a few content formats, keep a regular posting schedule, and use ${kw.join(', ')} as topic pillars. Review results weekly and adjust.`]
      ];
  const intro = lang === 'id'
    ? `Artikel ini membahas ${topic} secara praktis — dari alasan pentingnya sampai langkah yang bisa langsung kamu praktikkan hari ini.`
    : `This article covers ${topic} in a practical way — from why it matters to steps you can apply today.`;
  const outro = lang === 'id'
    ? `Mulai dari satu langkah kecil hari ini, dan konsisten selama 30 hari. Hasilnya akan terasa. Jangan lupa simpan artikel ini dan bagikan ke tim kamu!`
    : `Start with one small step today and stay consistent for 30 days. The results will show. Save this article and share it with your team!`;
  let body = `# ${title}\n\n${intro}\n`;
  sections.forEach(([h, p], i) => { body += `\n## ${i + 1}. ${h}\n\n${p}\n`; });
  body += `\n## Kesimpulan\n\n${outro}\n\n${makeHashtags(topic, lang)}`;
  return { title, body };
}

function localChat(messages, opts = {}) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const usr = (messages.filter(m => m.role === 'user').slice(-1)[0] || {}).content || '';
  const combined = sys + '\n' + usr;
  const lang = detectLang(combined);
  const seed = hash(combined);
  const wantsArticle = /caption/i.test(usr)
    ? false
    : /artikel|article|longform|panduan lengkap|blog post/i.test(usr);
  if (wantsArticle) {
    const topic = extractTopic(usr.replace(/Buat caption.*?Link:/is, '') || sys);
    const a = writeArticle(topic, lang, seed);
    return `Judul: ${a.title}\n\n${a.body}`;
  }
  const topic = extractTopic(usr || sys);
  return socialPost(topic, lang, seed);
}

module.exports = { chat, localChat, getLastProviderError, extractTopic, detectLang };

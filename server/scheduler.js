/**
 * FlowAI — Scheduler: executes scheduled posts and schedule-trigger flows.
 */
const db = require('./db');
const engine = require('./engine');
const channels = require('./channels');

function start() {
  setInterval(tick, 15000);
  setTimeout(tick, 2000);
  console.log('[scheduler] aktif (cek setiap 15 detik)');
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

async function tick() {
  const now = new Date();

  /* --- scheduled posts --- */
  const due = db.data.posts.filter(p => p.status === 'scheduled' && p.runAt && p.runAt <= Date.now());
  for (const post of due) {
    post.status = 'running';
    db.save();
    const results = {};
    for (const cid of post.channels || []) {
      results[cid] = await channels.publishTo(cid, {
        title: post.title, text: post.content, link: post.link, imageUrl: post.imageUrl, videoUrl: post.videoUrl, status: 'publish'
      });
    }
    const okCount = Object.values(results).filter(r => r.ok).length;
    post.results = results;
    post.status = okCount === (post.channels || []).length ? 'published' : (okCount > 0 ? 'partial' : 'failed');
    post.publishedAt = Date.now();
    db.logActivity('schedule', `Terjadwal tayang: "${post.title}" → ${okCount}/${(post.channels || []).length} kanal`, { postId: post.id });
    db.save();
  }

  /* --- scheduled flows --- */
  for (const flow of db.data.flows) {
    for (const node of flow.nodes) {
      if (!node.type || !node.type.startsWith('trigger.schedule')) continue;
      const cfg = node.config || {};
      const key = flow.id + ':' + node.id;
      const last = db.data.schedules[key] || 0;
      let dueFlow = false;
      if (cfg.mode === 'interval') {
        const mins = Math.max(Number(cfg.minutes) || 60, 1);
        dueFlow = Date.now() - last >= mins * 60000;
      } else if (cfg.mode === 'daily') {
        const [hh, mm] = (cfg.time || '09:00').split(':').map(Number);
        const todayAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 0, mm || 0, 0, 0);
        dueFlow = now >= todayAt && (last < todayAt.getTime());
      } else if (cfg.mode === 'once') {
        if (!cfg.datetime) continue;
        const target = new Date(cfg.datetime).getTime();
        dueFlow = Number.isFinite(target) && now.getTime() >= target && last < target;
      }
      if (dueFlow) {
        db.data.schedules[key] = Date.now();
        db.save();
        console.log('[scheduler] menjalankan flow terjadwal:', flow.name);
        try {
          const run = await engine.runFlow(flow, { trigger: 'schedule', prompt: cfg.prompt || '' });
          engine.recordRun(flow, run);
          db.logActivity('schedule', `Flow terjadwal "${flow.name}" dijalankan (${run.ok ? 'sukses' : 'gagal'})`, { flowId: flow.id });
        } catch (e) {
          db.logActivity('error', `Flow terjadwal "${flow.name}" error: ${e.message}`, { flowId: flow.id });
        }
      }
    }
  }
}

/** Execute a post immediately (used by API + UI publish-now). */
async function executePost(post) {
  const results = {};
  for (const cid of post.channels || []) {
    results[cid] = await channels.publishTo(cid, {
      title: post.title, text: post.content, link: post.link, imageUrl: post.imageUrl, videoUrl: post.videoUrl, status: post.blogStatus || 'publish'
    });
  }
  const okCount = Object.values(results).filter(r => r.ok).length;
  post.results = results;
  post.status = okCount === (post.channels || []).length ? 'published' : (okCount > 0 ? 'partial' : 'failed');
  post.publishedAt = Date.now();
  db.save();
  return post;
}

module.exports = { start, tick, executePost };

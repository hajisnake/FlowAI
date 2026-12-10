/* FlowAI — visual flow editor (drag & drop node graph) */
const FlowEditor = (() => {
  let flow = null;
  let meta = null;          // {nodeTypes:[...]}
  let selectedId = null;
  let zoom = 1;
  let pan = { x: 30, y: 30 };
  let saved = true;
  let chatMode = false;
  const listeners = [];

  const $ = s => document.querySelector(s);

  /* ---------------- lifecycle ---------------- */

  async function open(flowId) {
    try {
      [flow, meta] = await Promise.all([
        API.get('/api/flows/' + flowId),
        API.get('/api/meta')
      ]);
    } catch (e) {
      toast('Gagal memuat flow: ' + e.message, 'err');
      location.hash = '#/flows';
      return;
    }
    saved = true; selectedId = null; chatMode = false;
    const ed = document.createElement('div');
    ed.id = 'editor';
    ed.innerHTML = `
      <div class="ed-top">
        <button class="btn btn-sm" id="ed-back">← Kembali</button>
        <input class="ed-name" id="ed-name" value="${esc(flow.name)}" title="Nama flow">
        <span class="badge" id="ed-status">tersimpan</span>
        <div style="flex:1"></div>
        <button class="btn btn-sm" id="ed-log-btn" title="Log eksekusi">📋 Log</button>
        <button class="btn btn-sm" id="ed-chat-btn" title="Chat test">💬 Chat</button>
        <button class="btn btn-sm" id="ed-run-btn">▶ Jalankan</button>
        <button class="btn btn-sm btn-primary" id="ed-save-btn">💾 Simpan</button>
      </div>
      <div class="ed-body">
        <div class="palette" id="ed-palette"></div>
        <div class="canvas-wrap" id="ed-canvas">
          <div id="world"><svg id="edges"></svg></div>
          <div class="canvas-hud">
            <button id="zoom-out" title="Zoom out">−</button>
            <button id="zoom-reset" title="Reset">⌂</button>
            <button id="zoom-in" title="Zoom in">＋</button>
          </div>
        </div>
        <div class="inspector" id="ed-inspector"></div>
      </div>
      <div class="ed-bottom" id="ed-bottom">
        <div class="ed-log-head">
          <span id="ed-bottom-title">Log eksekusi</span>
          <span class="spacer"></span>
          <span class="muted" id="ed-run-meta"></span>
          <button class="btn btn-sm btn-ghost" id="ed-collapse">▾</button>
        </div>
        <div class="ed-log-body" id="ed-log-body"><span class="muted">Belum ada eksekusi. Klik ▶ Jalankan.</span></div>
      </div>`;
    document.body.appendChild(ed);

    renderPalette();
    renderNodes();
    renderInspector();
    bindTopbar();
    bindCanvas();
    applyTransform();
  }

  function close() {
    const ed = document.getElementById('editor');
    if (ed) ed.remove();
    listeners.forEach(f => { try { f(); } catch (e) { /* noop */ } });
    listeners.length = 0;
  }

  function markDirty() {
    saved = false;
    const s = $('#ed-status');
    if (s) { s.textContent = 'belum disimpan'; s.className = 'badge warn'; }
  }

  /* ---------------- palette ---------------- */

  function renderPalette() {
    const cats = {};
    for (const t of meta.nodeTypes) (cats[t.cat] = cats[t.cat] || []).push(t);
    let html = '<div class="hint" style="margin-bottom:8px">Tarik node ke kanvas, atau klik untuk menambah.</div>';
    for (const [cat, list] of Object.entries(cats)) {
      html += `<h4>${esc(cat)}</h4>`;
      for (const t of list) {
        html += `<div class="pal-item" draggable="true" data-type="${esc(t.type)}">
          <span class="pi-icon" style="background:${t.color}33">${t.icon}</span>${esc(t.label)}</div>`;
      }
    }
    const pal = $('#ed-palette');
    pal.innerHTML = html;
    pal.querySelectorAll('.pal-item').forEach(el => {
      el.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/flowai-type', el.dataset.type);
        e.dataTransfer.effectAllowed = 'copy';
      });
      el.addEventListener('click', () => {
        const wrap = $('#ed-canvas');
        const cx = (wrap.clientWidth / 2 - pan.x) / zoom - 105;
        const cy = (wrap.clientHeight / 2 - pan.y) / zoom - 40;
        addNode(el.dataset.type, cx + Math.random() * 40, cy + Math.random() * 40);
      });
    });
  }

  /* ---------------- nodes ---------------- */

  function typeDef(type) { return meta.nodeTypes.find(t => t.type === type); }

  function nodeSummary(n) {
    const c = n.config || {};
    const d = typeDef(n.type);
    if (!d) return 'tipe tidak dikenal';
    const parts = [];
    if (n.type === 'trigger.schedule') parts.push(c.mode === 'interval' ? `tiap ${c.minutes || 60} mnt` : c.mode === 'daily' ? `tiap hari ${c.time || '09:00'}` : (c.datetime || 'sekali jalan'));
    else if (n.type === 'trigger.chat') parts.push(c.welcome || 'pesan sambutan…');
    else if (n.type === 'trigger.webhook') parts.push('menerima POST payload');
    else if (n.type.startsWith('ai.')) parts.push((c.prompt || c.instructions || '').slice(0, 70) || '…');
    else if (n.type.startsWith('channel.')) {
      const ch = meta.channels.find(x => x.id === d.channelId);
      parts.push((ch && ch.configured ? '✅ ' : '⚠️ demo') + ' · ' + (c.text || c.title || c.action || '').slice(0, 50));
    }
    else if (n.type === 'logic.condition') parts.push(c.expression || '');
    else if (n.type === 'logic.delay') parts.push((c.seconds || 0) + ' detik');
    else if (n.type === 'output.respond') parts.push((c.template || '').slice(0, 60));
    else if (n.type === 'util.transform') parts.push((c.mapping || '').replace(/\s+/g, ' ').slice(0, 60));
    return parts.join(' ') || '…';
  }

  function renderNodes() {
    const world = $('#world');
    if (!world) return;
    world.querySelectorAll('.node').forEach(n => n.remove());
    for (const n of flow.nodes) {
      const d = typeDef(n.type) || { icon: '❓', color: '#64748b', label: n.type, cat: '?', outputs: ['main'], fields: [] };
      const el = document.createElement('div');
      el.className = 'node' + (n.id === selectedId ? ' selected' : '');
      el.dataset.id = n.id;
      el.style.left = n.x + 'px';
      el.style.top = n.y + 'px';
      const outs = d.outputs || ['main'];
      let portsHtml = '';
      if (!d.trigger) portsHtml += `<div class="port in" data-port="in" title="input"></div>`;
      outs.forEach((o, i) => {
        const cls = outs.length > 1 ? ' p-' + o : '';
        const label = outs.length > 1 ? `<span class="port-label" style="top:${i === 0 ? 38 : 68}%; right:-4px">${o}</span>` : '';
        portsHtml += `<div class="port out${cls}" data-port="out" data-out="${esc(o)}" title="output ${esc(o)}"></div>${label}`;
      });
      el.innerHTML = `
        <div class="n-cat">${esc(d.cat)}</div>
        <div class="n-head">
          <span class="n-icon" style="background:${d.color}33">${d.icon}</span>
          <span class="n-title">${esc(d.label)}</span>
        </div>
        <div class="n-body">${esc(nodeSummary(n))}</div>
        ${portsHtml}`;
      world.appendChild(el);
      bindNode(el, n);
    }
    renderEdges();
  }

  function updateNodeSummary(id) {
    const n = flow.nodes.find(x => x.id === id);
    const el = document.querySelector(`.node[data-id="${id}"] .n-body`);
    if (n && el) el.textContent = nodeSummary(n);
  }

  /* ---------------- edges ---------------- */

  function portCenter(nodeId, portEl) {
    const wrap = $('#ed-canvas');
    const wr = wrap.getBoundingClientRect();
    const pr = portEl.getBoundingClientRect();
    return {
      x: (pr.left + pr.width / 2 - wr.left - pan.x) / zoom,
      y: (pr.top + pr.height / 2 - wr.top - pan.y) / zoom
    };
  }

  function pathFor(x1, y1, x2, y2) {
    const dx = Math.max(45, Math.abs(x2 - x1) * 0.5);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  function renderEdges() {
    const svg = $('#edges');
    if (!svg) return;
    svg.innerHTML = '';
    for (const e of flow.edges) {
      const fromEl = document.querySelector(`.node[data-id="${e.from}"]`);
      const toEl = document.querySelector(`.node[data-id="${e.to}"]`);
      if (!fromEl || !toEl) continue;
      const outSel = e.fromPort && e.fromPort !== 'main'
        ? `.port.out[data-out="${e.fromPort}"]` : '.port.out';
      const outPort = fromEl.querySelector(outSel) || fromEl.querySelector('.port.out');
      const inPort = toEl.querySelector('.port.in');
      if (!outPort || !inPort) continue;
      const a = portCenter(e.from, outPort);
      const b = portCenter(e.to, inPort);
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('class', 'edge');
      p.setAttribute('d', pathFor(a.x, a.y, b.x, b.y));
      p.dataset.edge = e.id;
      if (e.fromPort === 'false') p.setAttribute('stroke', '#7f1d1d');
      if (e.fromPort === 'true') p.setAttribute('stroke', '#14532d');
      p.addEventListener('mousedown', ev => {
        ev.stopPropagation();
        if (confirm('Hapus koneksi ini?')) {
          flow.edges = flow.edges.filter(x => x.id !== e.id);
          markDirty(); renderEdges();
        }
      });
      svg.appendChild(p);
    }
  }

  /* ---------------- interactions ---------------- */

  function worldPos(ev) {
    const wrap = $('#ed-canvas');
    const wr = wrap.getBoundingClientRect();
    return { x: (ev.clientX - wr.left - pan.x) / zoom, y: (ev.clientY - wr.top - pan.y) / zoom };
  }

  function bindNode(el, n) {
    el.addEventListener('mousedown', ev => {
      if (ev.button !== 0) return;
      if (ev.target.classList.contains('port')) return;
      ev.stopPropagation();
      select(n.id);
      const start = worldPos(ev);
      const ox = n.x, oy = n.y;
      let moved = false;
      const move = e2 => {
        const p = worldPos(e2);
        n.x = Math.round(ox + p.x - start.x);
        n.y = Math.round(oy + p.y - start.y);
        el.style.left = n.x + 'px';
        el.style.top = n.y + 'px';
        moved = true;
        renderEdges();
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        if (moved) markDirty();
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });

    el.addEventListener('dblclick', () => select(n.id));

    // ports: create connection by dragging
    el.querySelectorAll('.port.out').forEach(port => {
      port.addEventListener('mousedown', ev => {
        ev.stopPropagation(); ev.preventDefault();
        const svg = $('#edges');
        const temp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        temp.setAttribute('class', 'temp');
        svg.appendChild(temp);
        const outName = port.dataset.out || 'main';
        const move = e2 => {
          const a = portCenter(n.id, port);
          const b = worldPos(e2);
          temp.setAttribute('d', pathFor(a.x, a.y, b.x, b.y));
        };
        const up = e2 => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
          temp.remove();
          const target = document.elementFromPoint(e2.clientX, e2.clientY);
          if (target && target.classList.contains('port') && target.classList.contains('in')) {
            const toEl = target.closest('.node');
            const toId = toEl && toEl.dataset.id;
            if (toId && toId !== n.id) addEdge(n.id, outName, toId);
          }
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      });
    });
  }

  function addEdge(from, fromPort, to) {
    const toNode = flow.nodes.find(x => x.id === to);
    const toDef = typeDef(toNode.type);
    if (toDef && toDef.trigger) { toast('Trigger tidak bisa menerima input', 'err'); return; }
    if (flow.edges.some(e => e.from === from && e.to === to && (e.fromPort || 'main') === fromPort)) {
      toast('Koneksi sudah ada', 'err'); return;
    }
    flow.edges.push({ id: 'e' + Math.random().toString(36).slice(2, 9), from, fromPort: fromPort === 'main' ? undefined : fromPort, to });
    markDirty(); renderEdges();
  }

  function select(id) {
    selectedId = id;
    document.querySelectorAll('.node').forEach(el => el.classList.toggle('selected', el.dataset.id === id));
    renderInspector();
  }

  function addNode(type, x, y) {
    const d = typeDef(type);
    if (!d) return;
    const config = {};
    for (const f of d.fields) if (f.default !== undefined) config[f.key] = f.default;
    const n = { id: 'n' + Math.random().toString(36).slice(2, 9), type, x: Math.round(x), y: Math.round(y), config };
    flow.nodes.push(n);
    markDirty();
    renderNodes();
    select(n.id);
  }

  function deleteSelected() {
    if (!selectedId) return;
    const n = flow.nodes.find(x => x.id === selectedId);
    if (!n) return;
    if (!confirm(`Hapus node "${typeDef(n.type) ? typeDef(n.type).label : n.type}"?`)) return;
    flow.nodes = flow.nodes.filter(x => x.id !== selectedId);
    flow.edges = flow.edges.filter(e => e.from !== selectedId && e.to !== selectedId);
    selectedId = null;
    markDirty(); renderNodes(); renderInspector();
  }

  /* ---------------- inspector ---------------- */

  function renderInspector() {
    const box = $('#ed-inspector');
    if (!box) return;
    const n = flow.nodes.find(x => x.id === selectedId);
    if (!n) {
      box.innerHTML = `<h4>Inspector</h4>
        <div class="ins-sub">Pilih node untuk mengedit konfigurasinya.</div>
        <div class="hint">Tips:<br>• Tarik dari titik lingkaran di kanan node ke titik di kiri node lain untuk membuat koneksi.<br>• Klik koneksi merah untuk menghapusnya.<br>• Scroll untuk zoom, seret area kosong untuk geser kanvas.<br>• Node <b>Kondisi</b> punya dua cabang: true (hijau) dan false (merah).</div>`;
      return;
    }
    const d = typeDef(n.type);
    box.innerHTML = `
      <h4>${d.icon} ${esc(d.label)}</h4>
      <div class="ins-sub">${esc(d.type)} · ${esc(d.cat)}</div>
      <div id="ins-fields"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="btn btn-sm btn-danger" id="ins-del">🗑 Hapus node</button>
      </div>`;
    const holder = box.querySelector('#ins-fields');
    const fieldMap = {};
    (d.fields || []).forEach(f => { fieldMap[f.key] = f; });
    const hasShowIf = (d.fields || []).some(f => f.showIf);
    const wrap = renderFields(d.fields || [], n.config || {}, (key, val) => {
      n.config = n.config || {};
      n.config[key] = val;
      markDirty();
      updateNodeSummary(n.id);
      const f = fieldMap[key];
      if (hasShowIf && f && (f.type === 'select' || f.type === 'checkbox')) renderInspector();
    });
    holder.appendChild(wrap);
    box.querySelector('#ins-del').addEventListener('click', deleteSelected);
  }

  /* ---------------- canvas pan/zoom ---------------- */

  function applyTransform() {
    const w = $('#world');
    if (w) w.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  }

  function bindCanvas() {
    const wrap = $('#ed-canvas');

    wrap.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    wrap.addEventListener('drop', e => {
      e.preventDefault();
      const type = e.dataTransfer.getData('text/flowai-type');
      if (!type) return;
      const p = worldPos(e);
      addNode(type, p.x - 105, p.y - 30);
    });

    wrap.addEventListener('mousedown', ev => {
      if (ev.button !== 0) return;
      if (ev.target.closest('.node') || ev.target.closest('.canvas-hud')) return;
      select(null);
      const sx = ev.clientX, sy = ev.clientY, px = pan.x, py = pan.y;
      const move = e2 => {
        pan.x = px + (e2.clientX - sx);
        pan.y = py + (e2.clientY - sy);
        applyTransform();
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });

    wrap.addEventListener('wheel', e => {
      e.preventDefault();
      const wr = wrap.getBoundingClientRect();
      const mx = e.clientX - wr.left, my = e.clientY - wr.top;
      const old = zoom;
      zoom = Math.min(1.6, Math.max(0.35, zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
      pan.x = mx - (mx - pan.x) * (zoom / old);
      pan.y = my - (my - pan.y) * (zoom / old);
      applyTransform();
    }, { passive: false });

    $('#zoom-in').addEventListener('click', () => { zoom = Math.min(1.6, zoom * 1.15); applyTransform(); });
    $('#zoom-out').addEventListener('click', () => { zoom = Math.max(0.35, zoom / 1.15); applyTransform(); });
    $('#zoom-reset').addEventListener('click', () => { zoom = 1; pan = { x: 30, y: 30 }; applyTransform(); });

    window.addEventListener('keydown', onKey);
    listeners.push(() => window.removeEventListener('keydown', onKey));
  }

  function onKey(e) {
    if (!document.getElementById('editor')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  }

  /* ---------------- topbar actions ---------------- */

  function bindTopbar() {
    $('#ed-back').addEventListener('click', async () => {
      if (!saved && !confirm('Ada perubahan belum disimpan. Tutup tanpa simpan?')) return;
      location.hash = '#/flows';
      close();
    });
    $('#ed-name').addEventListener('input', e => { flow.name = e.target.value; markDirty(); });
    $('#ed-save-btn').addEventListener('click', save);
    $('#ed-run-btn').addEventListener('click', askRunInput);
    $('#ed-chat-btn').addEventListener('click', () => toggleChat(!chatMode));
    $('#ed-log-btn').addEventListener('click', () => { toggleChat(false); $('#ed-bottom').classList.remove('collapsed'); });
    $('#ed-collapse').addEventListener('click', () => $('#ed-bottom').classList.toggle('collapsed'));
  }

  async function save() {
    try {
      await API.put('/api/flows/' + flow.id, {
        name: flow.name, description: flow.description, nodes: flow.nodes, edges: flow.edges
      });
      saved = true;
      const s = $('#ed-status');
      s.textContent = 'tersimpan ✓'; s.className = 'badge ok';
      toast('Flow disimpan', 'ok');
    } catch (e) {
      toast('Gagal simpan: ' + e.message, 'err');
    }
  }

  function askRunInput() {
    const m = modal(`
      <h2>▶ Jalankan flow</h2>
      <div class="modal-sub">Input opsional untuk trigger. Kosongkan untuk mode manual.</div>
      <label class="fld"><span>Input (JSON atau teks)</span>
        <textarea class="input" id="run-input" rows="5" placeholder='{"message":"halo","title":"Judul","content":"..."}'></textarea>
      </label>
      <div class="modal-actions">
        <button class="btn" id="run-cancel">Batal</button>
        <button class="btn btn-primary" id="run-go">Jalankan</button>
      </div>`);
    m.querySelector('#run-cancel').onclick = closeModal;
    m.querySelector('#run-go').onclick = async () => {
      const raw = m.querySelector('#run-input').value.trim();
      let input = { message: 'manual run' };
      if (raw) {
        try { input = JSON.parse(raw); } catch (e) { input = { message: raw }; }
      }
      closeModal();
      await run(input);
    };
  }

  async function run(input) {
    if (!saved) await save();
    const log = $('#ed-log-body');
    $('#ed-bottom').classList.remove('collapsed');
    chatMode = false;
    log.innerHTML = `<div class="muted">Menjalankan…</div>`;
    $('#ed-run-meta').textContent = '';
    try {
      const res = await API.post('/api/flows/' + flow.id + '/run', { input });
      log.innerHTML = '';
      for (const s of res.steps) {
        const cls = s.status === 'ok' ? 'ok' : s.status === 'skipped' ? 'skip' : 'err';
        const line = document.createElement('div');
        line.className = 'log-line ' + cls;
        line.innerHTML = `<span class="lt">${new Date(s.startedAt).toLocaleTimeString('id-ID')}</span>
          <span class="st">[${esc(s.status)}]</span> <b>${esc(s.name)}</b>
          <span class="muted">${s.duration != null ? s.duration + 'ms' : ''}</span>
          ${s.error ? `<span style="color:#f87171"> ${esc(s.error)}</span>` : ''}
          ${s.output ? `<div class="out">↳ ${esc(s.output)}</div>` : ''}`;
        log.appendChild(line);
      }
      const okLine = document.createElement('div');
      okLine.className = 'log-line ' + (res.ok ? 'ok' : 'err');
      okLine.innerHTML = res.ok
        ? `<span class="st">✓ Selesai —</span> <span class="out">${esc(JSON.stringify(res.result || {}).slice(0, 500))}</span>`
        : `<span class="st">✗ Gagal: ${esc(res.error || '')}</span>`;
      log.appendChild(okLine);
      log.scrollTop = log.scrollHeight;
      $('#ed-run-meta').textContent = res.ok ? 'status: sukses' : 'status: gagal';
      toast(res.ok ? 'Flow selesai dijalankan' : 'Flow gagal: ' + res.error, res.ok ? 'ok' : 'err');
    } catch (e) {
      log.innerHTML = `<div class="log-line err"><span class="st">✗ ${esc(e.message)}</span></div>`;
      toast(e.message, 'err');
    }
  }

  /* ---------------- chat test ---------------- */

  function toggleChat(on) {
    chatMode = on;
    const bottom = $('#ed-bottom');
    const body = $('#ed-log-body');
    const title = $('#ed-bottom-title');
    bottom.classList.remove('collapsed');
    if (on) {
      title.textContent = '💬 Chat test';
      body.className = 'ed-log-body chat-pane';
      if (!body.dataset.chat) {
        body.dataset.chat = '1';
        body.innerHTML = `
          <div class="chat-msgs" id="chat-msgs">
            <div class="chat-msg bot">Halo! Ini chat test untuk flow <b>${esc(flow.name)}</b>. Pesan kamu akan dijalankan lewat trigger chat.</div>
          </div>
          <div class="chat-input">
            <input class="input" id="chat-in" placeholder="Tulis pesan…" autocomplete="off">
            <button class="btn btn-primary btn-sm" id="chat-send">Kirim</button>
          </div>`;
        const send = async () => {
          const inp = $('#chat-in');
          const msg = inp.value.trim();
          if (!msg) return;
          inp.value = '';
          addMsg('user', msg);
          addMsg('bot', '…');
          try {
            const res = await API.post('/api/chat', { flowId: flow.id, message: msg });
            const msgs = document.getElementById('chat-msgs');
            msgs.lastChild.textContent = res.reply || '(kosong)';
            msgs.scrollTop = msgs.scrollHeight;
          } catch (e) {
            document.getElementById('chat-msgs').lastChild.textContent = 'Error: ' + e.message;
          }
        };
        body.querySelector('#chat-send').onclick = send;
        body.querySelector('#chat-in').addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
      }
    } else {
      title.textContent = 'Log eksekusi';
      body.className = 'ed-log-body';
      body.dataset.chat = '';
      body.innerHTML = `<span class="muted">Belum ada eksekusi. Klik ▶ Jalankan.</span>`;
    }
  }

  function addMsg(who, text) {
    const box = document.getElementById('chat-msgs');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'chat-msg ' + who;
    el.textContent = text;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }

  return { open, close };
})();

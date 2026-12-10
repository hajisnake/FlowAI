/* FlowAI — SPA router + views */
(() => {
  const $ = s => document.querySelector(s);
  const view = $('#view');
  let meta = null;
  let currentEditor = null;

  const titles = {
    dashboard: 'Dashboard', flows: 'Agent Flows', composer: 'Buat Posting', blog: 'Blog',
    channels: 'Kanal Sosmed', prsocial: 'pr.social', api: 'API & Automasi',
    remote: 'Remote Browser (VNC)', activity: 'Aktivitas', settings: 'Pengaturan'
  };

  /* ---------------- router ---------------- */

  async function route() {
    const hash = location.hash || '#/dashboard';
    const parts = hash.replace(/^#\//, '').split('/');

    if (parts[0] === 'flow' && parts[1]) {
      $('#page-title').textContent = 'Editor Flow';
      setNav(null);
      if (currentEditor) { FlowEditor.close(); currentEditor = null; }
      currentEditor = parts[1];
      await FlowEditor.open(parts[1]);
      return;
    }

    if (currentEditor) { FlowEditor.close(); currentEditor = null; }
    const name = parts[0] || 'dashboard';
    const fn = views[name] || views.dashboard;
    $('#page-title').textContent = titles[name] || 'FlowAI';
    setNav(name);
    view.innerHTML = '<div class="empty"><div class="big">⏳</div>Memuat…</div>';
    try {
      meta = await API.get('/api/meta');
      updateBadges();
      await fn(view);
    } catch (e) {
      view.innerHTML = `<div class="empty"><div class="big">⚠️</div>${esc(e.message)}</div>`;
    }
    view.scrollTop = 0;
  }

  function setNav(name) {
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.view === name));
  }

  function updateBadges() {
    const c = $('#conn-badge');
    c.textContent = '● online'; c.className = 'badge ok';
    const ai = $('#ai-badge');
    ai.textContent = meta.providerConfigured ? 'AI: Provider' : 'AI: Lokal';
    ai.title = meta.providerConfigured
      ? 'Terhubung ke provider OpenAI-compatible' : 'Generator lokal aktif (atur API key di Pengaturan)';
  }

  /* ---------------- dashboard ---------------- */

  async function dashboard(root) {
    const [stats, activity] = await Promise.all([API.get('/api/stats'), API.get('/api/activity')]);
    root.innerHTML = `
      <div class="grid grid-4">
        <div class="card stat"><div class="stat-icon">🧬</div><div class="stat-value">${stats.flows}</div><div class="stat-label">Agent Flows</div></div>
        <div class="card stat"><div class="stat-icon">🚀</div><div class="stat-value">${stats.published}</div><div class="stat-label">Postingan terbit</div></div>
        <div class="card stat"><div class="stat-icon">🗓️</div><div class="stat-value">${stats.scheduled}</div><div class="stat-label">Terjadwal</div></div>
        <div class="card stat"><div class="stat-icon">🔌</div><div class="stat-value">${stats.channelsConfigured}/${stats.channelsTotal}</div><div class="stat-label">Kanal terhubung</div></div>
      </div>
      <div class="grid grid-3" style="margin-top:14px">
        <div class="card stat"><div class="stat-icon">💼</div><div class="stat-value">$${(stats.prsocial.earned || 0).toFixed(2)}</div><div class="stat-label">Saldo pr.social (demo)</div></div>
        <div class="card stat"><div class="stat-icon">✅</div><div class="stat-value">${stats.prsocial.tasksDone}</div><div class="stat-label">Task selesai</div></div>
        <div class="card stat"><div class="stat-icon">⚡</div><div class="stat-value">${stats.keys}</div><div class="stat-label">API key aktif</div></div>
      </div>

      <div class="section-title"><h2>Aksi cepat</h2></div>
      <div class="grid grid-4">
        <button class="btn btn-lg" onclick="location.hash='#/composer'">✍️ Buat posting baru</button>
        <button class="btn btn-lg" onclick="location.hash='#/flows'">🧬 Buka agent flows</button>
        <button class="btn btn-lg" onclick="location.hash='#/channels'">🔌 Hubungkan kanal</button>
        <button class="btn btn-lg" onclick="location.hash='#/remote'">🖥️ Remote browser</button>
      </div>

      <div class="section-title"><h2>Aktivitas terbaru</h2><a href="#/activity" class="hint">lihat semua →</a></div>
      <div class="card" style="padding:6px 16px">
        <table class="tbl">
          <thead><tr><th style="width:130px">Waktu</th><th style="width:110px">Jenis</th><th>Keterangan</th></tr></thead>
          <tbody>
            ${activity.slice(0, 10).map(a => `<tr>
              <td class="muted">${fmtAgo(a.at)}</td>
              <td><span class="badge">${esc(a.type)}</span></td>
              <td>${esc(a.message)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Belum ada aktivitas</td></tr>'}
          </tbody>
        </table>
      </div>`;
  }

  /* ---------------- flows ---------------- */

  async function flows(root) {
    const list = await API.get('/api/flows');
    root.innerHTML = `
      <div class="section-title" style="margin-top:0">
        <h2>${list.length} flow</h2>
        <button class="btn btn-primary" id="new-flow">＋ Flow baru</button>
      </div>
      <div class="grid grid-3" id="flow-grid">
        ${list.map(f => flowCard(f)).join('')}
      </div>
      ${list.length === 0 ? '<div class="empty"><div class="big">🧬</div>Belum ada flow. Buat satu untuk memulai.</div>' : ''}`;

    root.querySelectorAll('.flow-card').forEach(el => {
      el.addEventListener('click', () => { location.hash = '#/flow/' + el.dataset.id; });
      el.querySelector('.fc-del').addEventListener('click', async ev => {
        ev.stopPropagation();
        if (!confirm('Hapus flow ini?')) return;
        await API.del('/api/flows/' + el.dataset.id);
        toast('Flow dihapus', 'ok');
        flows(root);
      });
    });
    $('#new-flow').addEventListener('click', newFlowModal);
  }

  function flowCard(f) {
    const icons = { 'trigger.schedule': '⏱️', 'trigger.chat': '💬', 'trigger.webhook': '🪝' };
    const ic = icons[f.trigger] || '⚡';
    const when = f.lastRun ? fmtAgo(f.lastRun) : 'belum pernah';
    return `<div class="card flow-card" data-id="${esc(f.id)}">
      <div class="fc-top">
        <div class="fc-icon">${ic}</div>
        <div>
          <div class="fc-name">${esc(f.name)}</div>
          <div class="muted" style="font-size:11px">${esc((f.trigger || 'tanpa trigger').replace('trigger.', ''))} · ${f.nodeCount} node</div>
        </div>
        <button class="btn btn-sm btn-danger fc-del" style="margin-left:auto" title="Hapus">✕</button>
      </div>
      <div class="fc-desc">${esc(f.description || 'Tanpa deskripsi')}</div>
      <div class="fc-meta">
        <span class="chip">⏱ run terakhir: ${esc(when)}</span>
      </div>
    </div>`;
  }

  function newFlowModal() {
    const m = modal(`
      <h2>Flow baru</h2>
      <div class="modal-sub">Buat dari template atau mulai dari kanvas kosong.</div>
      <label class="fld"><span>Nama</span><input class="input" id="nf-name" value="Flow Baru" ></label>
      <label class="fld"><span>Template</span>
        <select class="input" id="nf-tpl">
          <option value="publish">📅 Terjadwal → AI → Posting multi-kanal</option>
          <option value="chat">💬 Agent chat</option>
          <option value="blog">📝 Blog → sosmed (webhook)</option>
          <option value="blank">⬜ Kosong</option>
        </select>
      </label>
      <div class="modal-actions">
        <button class="btn" id="nf-cancel">Batal</button>
        <button class="btn btn-primary" id="nf-go">Buat & buka editor</button>
      </div>`);
    m.querySelector('#nf-cancel').onclick = closeModal;
    m.querySelector('#nf-go').onclick = async () => {
      const name = m.querySelector('#nf-name').value.trim() || 'Flow Baru';
      const template = m.querySelector('#nf-tpl').value;
      closeModal();
      try {
        const f = await API.post('/api/flows', { name, template });
        location.hash = '#/flow/' + f.id;
      } catch (e) { toast(e.message, 'err'); }
    };
  }

  /* ---------------- composer ---------------- */

  let composerChannels = [];

  async function composer(root) {
    const chans = meta.channels;
    composerChannels = composerChannels.length ? composerChannels : ['facebook', 'twitter'];
    root.innerHTML = `
      <div class="grid" style="grid-template-columns:1.3fr 1fr; gap:18px">
        <div class="card">
          <h3>✍️ Posting baru</h3>
          <label class="fld"><span>Judul</span><input class="input" id="cp-title" placeholder="Judul artikel / postingan"></label>
          <label class="fld"><span>Konten (AI bisa bantu menulis)</span>
            <textarea class="input" id="cp-content" rows="9" placeholder="Tulis konten di sini…"></textarea>
          </label>
          <div style="display:flex;gap:8px;margin:-6px 0 14px">
            <button class="btn btn-sm" id="cp-ai">✨ Buatkan dengan AI</button>
            <button class="btn btn-sm" id="cp-ai-expand">📝 Perpanjang jadi artikel</button>
          </div>
          <label class="fld"><span>Link (opsional)</span><input class="input" id="cp-link" placeholder="https://…"></label>
          <label class="fld"><span>Image URL (Facebook/Instagram)</span><input class="input" id="cp-image" placeholder="https://…/foto.jpg"></label>
          <label class="fld"><span>Video URL (YouTube, opsional)</span><input class="input" id="cp-video" placeholder="https://…/video.mp4"></label>

          <label class="fld"><span>Kanal tujuan</span>
            <div id="cp-channels" style="display:flex;flex-wrap:wrap;gap:8px">
              ${chans.map(c => `<button type="button" class="chip cp-ch" data-id="${c.id}" title="${esc(c.hint)}">${c.icon} ${esc(c.name)}</button>`).join('')}
            </div>
          </label>

          <div style="display:flex;gap:10px;align-items:flex-end;margin-top:6px">
            <label class="fld" style="flex:1"><span>Jadwalkan (opsional)</span><input class="input" type="datetime-local" id="cp-schedule"></label>
            <button class="btn btn-primary btn-lg" id="cp-publish">🚀 Publikasi</button>
          </div>
          <div id="cp-result"></div>
        </div>

        <div class="card">
          <h3>👁️ Pratinjau</h3>
          <div id="cp-preview" class="hint" style="background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:14px;min-height:180px;white-space:pre-wrap;color:var(--text)">(pratinjau konten muncul di sini)</div>
          <div class="section-title"><h2>Status kanal</h2></div>
          <div style="display:flex;flex-direction:column;gap:7px">
            ${chans.map(c => `<div class="pr-row">
              <span>${c.icon}</span><b>${esc(c.name)}</b>
              <span class="badge ${c.configured ? 'ok' : 'warn'}" style="margin-left:auto">${c.configured ? 'terhubung' : 'demo'}</span>
            </div>`).join('')}
          </div>
          <div class="hint" style="margin-top:12px">Tanpa kredensial, publikasi tetap berjalan dalam mode <b>demo</b> (disimulasikan). Isi kredensial di halaman <a href="#/channels">Kanal Sosmed</a>.</div>
        </div>
      </div>`;

    const content = $('#cp-content');
    const preview = $('#cp-preview');
    const sync = () => {
      const t = $('#cp-title').value, c = content.value, l = $('#cp-link').value;
      preview.textContent = [t && '📌 ' + t, c, l && '🔗 ' + l].filter(Boolean).join('\n\n') || '(pratinjau konten muncul di sini)';
    };
    ['#cp-title', '#cp-content', '#cp-link'].forEach(s => $(s).addEventListener('input', sync));

    const paintChips = () => root.querySelectorAll('.cp-ch').forEach(b => b.classList.toggle('on', composerChannels.includes(b.dataset.id)));
    paintChips();
    root.querySelectorAll('.cp-ch').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.id;
      composerChannels = composerChannels.includes(id) ? composerChannels.filter(x => x !== id) : [...composerChannels, id];
      paintChips();
    }));

    $('#cp-ai').addEventListener('click', async () => {
      const btn = $('#cp-ai');
      btn.disabled = true; btn.textContent = '⏳ menulis…';
      try {
        const topic = $('#cp-title').value || content.value.slice(0, 80) || 'topik bebas';
        const res = await API.post('/api/ai/generate', {
          system: 'Kamu content writer untuk media sosial Indonesia. Tulis konten siap posting, ringkas, menarik, dengan hashtag.',
          prompt: `Buat postingan media sosial tentang: ${topic}`
        });
        content.value = res.text;
        if (!$('#cp-title').value) $('#cp-title').value = res.text.split('\n')[0].replace(/^[#📌\s]+/, '').slice(0, 70);
        sync();
        toast('Konten dibuat (' + (res.provider === 'local' ? 'AI lokal' : 'provider') + ')', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = '✨ Buatkan dengan AI';
    });

    $('#cp-ai-expand').addEventListener('click', async () => {
      const btn = $('#cp-ai-expand');
      btn.disabled = true; btn.textContent = '⏳ menulis…';
      try {
        const topic = $('#cp-title').value || content.value.slice(0, 60);
        const res = await API.post('/api/ai/generate', {
          system: 'Kamu penulis artikel blog profesional berbahasa Indonesia. Format markdown dengan judul dan subjudul.',
          prompt: `Tulis artikel blog lengkap tentang: ${topic}. Konten sebelumnya: ${content.value.slice(0, 400)}`
        });
        content.value = res.text;
        const tm = res.text.match(/^Judul:\s*(.+)$/m);
        if (tm && !$('#cp-title').value) $('#cp-title').value = tm[1].trim();
        sync();
        toast('Artikel dibuat', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = '📝 Perpanjang jadi artikel';
    });

    $('#cp-publish').addEventListener('click', async () => {
      const channelsSel = composerChannels;
      if (!channelsSel.length) return toast('Pilih minimal satu kanal', 'err');
      const scheduleAt = $('#cp-schedule').value || null;
      const payload = {
        title: $('#cp-title').value || 'Tanpa Judul',
        content: content.value,
        link: $('#cp-link').value,
        imageUrl: $('#cp-image').value,
        videoUrl: $('#cp-video').value,
        channels: channelsSel,
        scheduleAt
      };
      const btn = $('#cp-publish');
      btn.disabled = true; btn.textContent = '⏳ mengirim…';
      try {
        const res = await API.post('/api/publish', payload);
        renderPublishResult($('#cp-result'), res);
      } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = '🚀 Publikasi';
    });
  }

  function renderPublishResult(box, res) {
    if (res.scheduled) {
      box.innerHTML = `<div class="publish-result"><div class="pr-row">🗓️ Dijadwalkan pada <b>${fmtTime(new Date(res.post.runAt).getTime())}</b> — akan otomatis tayang.</div></div>`;
      return;
    }
    const rows = Object.entries(res.post.results || {}).map(([id, r]) => {
      const ch = meta.channels.find(c => c.id === id) || { icon: '📡', name: id };
      const cls = !r.ok ? 'pr-fail' : r.mode === 'demo' ? 'pr-demo' : 'pr-ok';
      const label = !r.ok ? 'gagal' : r.mode === 'demo' ? 'demo ✓' : 'live ✓';
      return `<div class="pr-row">
        <span>${ch.icon}</span><b>${esc(ch.name)}</b>
        <span class="${cls}" style="margin-left:auto">${label}</span>
        <span class="muted" style="font-size:11px">${esc(r.error || r.message || r.id || '')}</span>
        ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener" class="badge">buka</a>` : ''}
      </div>`;
    }).join('');
    box.innerHTML = `<div class="publish-result">
      <div class="pr-row"><b>Status:</b> <span class="${res.post.status === 'failed' ? 'pr-fail' : 'pr-ok'}">${esc(res.post.status)}</span>
      <span class="muted" style="margin-left:auto">${esc(res.post.title)}</span></div>
      ${rows}</div>`;
  }

  /* ---------------- blog ---------------- */

  async function blog(root) {
    const posts = await API.get('/api/posts');
    root.innerHTML = `
      <div class="section-title" style="margin-top:0">
        <h2>📚 Artikel blog (${posts.length})</h2>
        <div style="display:flex;gap:8px">
          <button class="btn" id="bl-refresh">⟳ Muat ulang</button>
          <button class="btn btn-primary" id="bl-new">＋ Artikel baru</button>
        </div>
      </div>
      <div class="card" style="padding:6px 16px;overflow-x:auto">
        <table class="tbl">
          <thead><tr><th>Judul</th><th style="width:170px">Kanal</th><th style="width:110px">Status</th><th style="width:130px">Dibuat</th><th style="width:190px">Aksi</th></tr></thead>
          <tbody>
          ${posts.map(p => `<tr>
            <td><b>${esc(p.title)}</b><div class="muted" style="font-size:11px">${esc((p.content || '').replace(/[#*]/g, '').slice(0, 90))}…</div></td>
            <td>${(p.channels || []).map(c => { const ch = meta.channels.find(x => x.id === c); return `<span class="chip">${ch ? ch.icon + ' ' + ch.name : c}</span>`; }).join(' ') || '<span class="muted">—</span>'}</td>
            <td>${statusBadge(p.status)}</td>
            <td class="muted">${fmtTime(p.createdAt)}</td>
            <td>
              <button class="btn btn-sm" data-edit="${p.id}">✏️</button>
              <button class="btn btn-sm" data-pub="${p.id}" ${p.status === 'scheduled' ? 'disabled title="menunggu jadwal"' : ''}>🚀</button>
              <button class="btn btn-sm btn-danger" data-del="${p.id}">🗑</button>
            </td></tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada artikel. Klik “Artikel baru”.</td></tr>'}
          </tbody>
        </table>
      </div>`;

    $('#bl-new').onclick = () => postModal(null, root);
    $('#bl-refresh').onclick = () => blog(root);
    root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => postModal(posts.find(p => p.id === b.dataset.edit), root));
    root.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Hapus artikel ini?')) return;
      await API.del('/api/posts/' + b.dataset.del);
      toast('Artikel dihapus', 'ok');
      blog(root);
    });
    root.querySelectorAll('[data-pub]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = '⏳';
      try {
        const res = await API.post(`/api/posts/${b.dataset.pub}/publish`, {});
        toast('Diterbitkan: ' + res.post.status, res.post.status === 'failed' ? 'err' : 'ok');
      } catch (e) { toast(e.message, 'err'); }
      blog(root);
    });
  }

  function statusBadge(s) {
    const map = { published: ['ok', 'terbit'], partial: ['warn', 'sebagian'], scheduled: ['blue', 'terjadwal'], draft: ['', 'draft'], failed: ['err', 'gagal'], running: ['warn', 'berjalan'] };
    const [cls, label] = map[s] || ['', s || 'draft'];
    return `<span class="badge ${cls}">${label}</span>`;
  }

  function postModal(post, root) {
    const isEdit = !!post;
    const chans = meta.channels;
    const sel = (post && post.channels) || ['blog'];
    const m = modal(`
      <h2>${isEdit ? '✏️ Edit artikel' : '＋ Artikel baru'}</h2>
      <div class="modal-sub">Tulis artikel untuk blog, lalu bagikan otomatis ke kanal sosial.</div>
      <label class="fld"><span>Judul</span><input class="input" id="po-title" value="${esc(post ? post.title : '')}"></label>
      <label class="fld"><span>Konten (markdown)</span><textarea class="input" id="po-content" rows="10">${esc(post ? post.content : '')}</textarea></label>
      <label class="fld"><span>Link artikel (untuk dibagikan)</span><input class="input" id="po-link" value="${esc(post ? post.link : '')}" placeholder="https://bloganda.com/artikel"></label>
      <label class="fld"><span>Terbitkan ke</span>
        <div style="display:flex;flex-wrap:wrap;gap:8px" id="po-chans">
          ${chans.map(c => `<button type="button" class="chip po-ch ${sel.includes(c.id) ? 'on' : ''}" data-id="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}
        </div>
      </label>
      <div class="modal-actions">
        <button class="btn" id="po-cancel">Batal</button>
        <button class="btn" id="po-draft">💾 Simpan draft</button>
        <button class="btn btn-primary" id="po-publish">🚀 Publikasi sekarang</button>
      </div>`);
    const picked = new Set(sel);
    m.querySelectorAll('.po-ch').forEach(b => b.onclick = () => {
      const id = b.dataset.id;
      picked.has(id) ? picked.delete(id) : picked.add(id);
      b.classList.toggle('on');
    });
    m.querySelector('#po-cancel').onclick = closeModal;
    const collect = () => ({
      id: isEdit ? post.id : undefined,
      title: m.querySelector('#po-title').value || 'Tanpa Judul',
      content: m.querySelector('#po-content').value,
      link: m.querySelector('#po-link').value,
      channels: [...picked]
    });
    m.querySelector('#po-draft').onclick = async () => {
      try { await API.post('/api/posts', collect()); closeModal(); toast('Draft disimpan', 'ok'); blog(root); }
      catch (e) { toast(e.message, 'err'); }
    };
    m.querySelector('#po-publish').onclick = async () => {
      const data = collect();
      if (!data.channels.length) return toast('Pilih minimal satu kanal', 'err');
      data.publishNow = true;
      const btn = m.querySelector('#po-publish');
      btn.disabled = true; btn.textContent = '⏳…';
      try {
        const res = await API.post('/api/posts', data);
        closeModal();
        const st = res.post.status;
        toast('Diterbitkan: ' + st, st === 'failed' ? 'err' : 'ok');
        blog(root);
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '🚀 Publikasi sekarang'; }
    };
  }

  /* ---------------- channels ---------------- */

  async function channelsView(root) {
    const list = await API.get('/api/channels');
    root.innerHTML = `
      <div class="hint" style="margin-bottom:14px;max-width:760px">
        Hubungkan akun media sosial kamu. Tanpa kredensial, semua publikasi berjalan dalam mode <b>demo</b> (disimulasikan agar alur bisa diuji).
        Kredensial disimpan lokal di server FlowAI.
      </div>
      <div class="grid grid-3">
        ${list.map(c => `
          <div class="card channel-card">
            <div class="ch-head">
              <div class="ch-icon">${c.icon}</div>
              <div><div class="ch-name">${esc(c.name)}</div><div class="ch-hint">${esc(c.hint)}</div></div>
              <span class="ch-status badge ${c.configured ? 'ok' : 'warn'}">${c.configured ? 'terhubung' : 'demo'}</span>
            </div>
            <div class="hint" style="min-height:34px">${c.configured ? 'Kredensial tersimpan. Publikasi asli aktif.' : 'Belum ada kredensial — publikasi disimulasikan.'}</div>
            <div style="display:flex;gap:8px;margin-top:10px">
              <button class="btn btn-sm" data-cfg="${c.id}">⚙️ Atur</button>
              <button class="btn btn-sm" data-test="${c.id}">🧪 Test</button>
            </div>
          </div>`).join('')}
      </div>`;

    root.querySelectorAll('[data-cfg]').forEach(b => b.onclick = () => channelModal(list.find(c => c.id === b.dataset.cfg), root));
    root.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
      const btn = b; btn.disabled = true; btn.textContent = '⏳…';
      try {
        const r = await API.post('/api/channels/' + b.dataset.test + '/test');
        toast((r.ok ? '✓ ' : '✗ ') + (r.message || r.error || ('status ' + r.status)), r.ok ? 'ok' : 'err');
      } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = '🧪 Test';
    });
  }

  function channelModal(ch, root) {
    const m = modal(`
      <h2>${ch.icon} ${esc(ch.name)}</h2>
      <div class="modal-sub">${esc(ch.hint)}</div>
      <div id="ch-fields"></div>
      <div class="modal-actions">
        <button class="btn" id="ch-test">🧪 Test koneksi</button>
        <button class="btn" id="ch-cancel">Batal</button>
        <button class="btn btn-primary" id="ch-save">💾 Simpan</button>
      </div>`);
    const holder = m.querySelector('#ch-fields');
    const values = Object.assign({}, ch.config);
    const wrap = renderFields(ch.fields, values, (k, v) => { values[k] = v; });
    holder.appendChild(wrap);
    m.querySelector('#ch-cancel').onclick = closeModal;
    m.querySelector('#ch-test').onclick = async () => {
      await API.put('/api/channels/' + ch.id, values);
      const btn = m.querySelector('#ch-test'); btn.disabled = true; btn.textContent = '⏳…';
      try {
        const r = await API.post('/api/channels/' + ch.id + '/test');
        toast((r.ok ? '✓ ' : '✗ ') + (r.message || r.error), r.ok ? 'ok' : 'err');
      } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = '🧪 Test koneksi';
    };
    m.querySelector('#ch-save').onclick = async () => {
      try {
        await API.put('/api/channels/' + ch.id, values);
        closeModal(); toast('Konfigurasi disimpan', 'ok');
        channelsView(root);
      } catch (e) { toast(e.message, 'err'); }
    };
  }

  /* ---------------- pr.social ---------------- */

  async function prsocialView(root) {
    const data = await API.get('/api/prsocial');
    const tasks = data.tasks || [];
    root.innerHTML = `
      <div class="grid grid-3">
        <div class="card stat"><div class="stat-icon">💰</div><div class="stat-value">$${(data.earned || 0).toFixed(2)}</div><div class="stat-label">Saldo (demo)</div></div>
        <div class="card stat"><div class="stat-icon">✅</div><div class="stat-value">${data.tasksDone || 0}</div><div class="stat-label">Task selesai</div></div>
        <div class="card stat"><div class="stat-icon">📋</div><div class="stat-value">${tasks.filter(t => t.status !== 'done').length}</div><div class="stat-label">Task tersedia</div></div>
      </div>

      <div class="section-title"><h2>📋 Daftar task</h2>
        <div style="display:flex;gap:8px">
          <button class="btn" id="pr-refresh">⟳ Muat ulang</button>
          <a class="btn" href="#/remote">🖥️ Kerjakan via Remote Browser</a>
        </div>
      </div>
      <div class="card" style="padding:6px 16px;overflow-x:auto">
        <table class="tbl">
          <thead><tr><th>Task</th><th style="width:110px">Platform</th><th style="width:90px">Hadiah</th><th style="width:110px">Status</th><th style="width:140px">Aksi</th></tr></thead>
          <tbody>
            ${tasks.map(t => `<tr>
              <td><b>${esc(t.title)}</b><div class="muted" style="font-size:11px">${esc(t.url || '')}</div></td>
              <td><span class="chip">${esc(t.platform)}</span></td>
              <td>$${(t.reward || 0).toFixed(2)}</td>
              <td>${t.status === 'done' ? '<span class="badge ok">selesai</span>' : '<span class="badge warn">tersedia</span>'}</td>
              <td>
                ${t.status === 'done'
                  ? '<span class="muted">✓</span>'
                  : `<button class="btn btn-sm btn-primary" data-task="${t.id}">▶ Kerjakan</button>
                     <a class="btn btn-sm" href="${esc(t.url || '#')}" target="_blank" rel="noopener">🔗</a>`}
              </td></tr>`).join('') || '<tr><td colspan="5" class="muted">Tidak ada task</td></tr>'}
          </tbody>
        </table>
      </div>

      <div class="section-title"><h2>Tentang integrasi pr.social</h2></div>
      <div class="grid grid-2">
        <div class="card">
          <h3>🔌 Mode API</h3>
          <div class="hint">Masukkan token pr.social di <b>Kanal Sosmed → pr.social</b> untuk menarik daftar task dan submit bukti langsung lewat API.
          Tanpa token, task berjalan dalam mode demo (simulasi hadiah).</div>
          <div class="tabs" style="margin-top:10px">
            <button class="active">GET /v1/tasks</button><button>POST /v1/tasks/:id/submit</button>
          </div>
          <pre class="code">curl -H "X-API-Key: API_KEY_KAMU" \\
  ${location.origin}/v1/tasks

curl -X POST -H "X-API-Key: API_KEY_KAMU" \\
  -H "Content-Type: application/json" \\
  -d '{"proofUrl":"https://..."}' \\
  ${location.origin}/v1/tasks/t1/submit</pre>
        </div>
        <div class="card">
          <h3>🖥️ Mode Remote Browser (VNC)</h3>
          <div class="hint">Task yang butuh login interaktif (captcha, verifikasi, dsb) bisa dikerjakan lewat
          <a href="#/remote">Remote Browser</a>: layar VNC streaming lewat WebSocket + noVNC dari CDN.
          Buka pr.social di remote browser, selesaikan task, lalu tandai selesai di sini.</div>
          <a class="btn btn-primary" style="margin-top:12px" href="#/remote">Buka Remote Browser →</a>
        </div>
      </div>`;

    $('#pr-refresh').onclick = () => prsocialView(root);
    root.querySelectorAll('[data-task]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = '⏳…';
      try {
        const r = await API.post('/api/prsocial/submit', { taskId: b.dataset.task });
        toast(r.ok ? 'Task selesai! Saldo: $' + (r.earned || 0).toFixed(2) : (r.error || 'gagal'), r.ok ? 'ok' : 'err');
      } catch (e) { toast(e.message, 'err'); }
      prsocialView(root);
    });
  }

  /* ---------------- API docs ---------------- */

  async function apiView(root) {
    const keys = await API.get('/api/keys');
    const origin = location.origin;
    const key = keys[0] ? keys[0].key : 'API_KEY_KAMU';

    const endpoints = [
      ['GET', '/v1/me', 'Info API key + statistik'],
      ['GET', '/v1/flows', 'Daftar agent flows'],
      ['POST', '/v1/flows', 'Buat flow baru {name, template}'],
      ['POST', '/v1/flows/:id/run', 'Jalankan flow {input}'],
      ['POST', '/v1/chat', 'Chat dengan agent {flowId, message}'],
      ['POST', '/v1/publish', 'Publikasi multi-kanal {channels, title, content, link, imageUrl, scheduleAt}'],
      ['GET', '/v1/posts', 'Daftar postingan/artikel'],
      ['POST', '/v1/posts', 'Buat artikel {title, content, channels, publishNow}'],
      ['POST', '/v1/posts/:id/publish', 'Terbitkan artikel'],
      ['GET', '/v1/channels', 'Status kanal sosmed'],
      ['PUT', '/v1/channels/:id', 'Atur kredensial kanal'],
      ['POST', '/v1/channels/:id/test', 'Test koneksi kanal'],
      ['GET', '/v1/tasks', 'Daftar task pr.social'],
      ['POST', '/v1/tasks/:id/submit', 'Submit bukti task {proofUrl}'],
      ['POST', '/v1/ai/generate', 'Generate konten AI {prompt, system}'],
      ['GET', '/v1/activity', 'Log aktivitas'],
      ['GET', '/v1/stats', 'Statistik platform'],
      ['GET', '/v1/vnc/info', 'Info target Remote Browser']
    ];

    root.innerHTML = `
      <div class="grid grid-2">
        <div class="card">
          <h3>🔑 API Key</h3>
          <div class="hint" style="margin-bottom:10px">Semua request <code>/v1</code> wajib menyertakan key lewat header <code>X-API-Key</code>, <code>Authorization: Bearer</code>, atau <code>?api_key=</code>.</div>
          <table class="tbl">
            <thead><tr><th>Nama</th><th>Key</th><th></th></tr></thead>
            <tbody>
            ${keys.map(k => `<tr>
              <td>${esc(k.name)}</td>
              <td><code style="font-family:var(--mono);font-size:11px">${esc(k.key.slice(0, 16))}…</code></td>
              <td style="white-space:nowrap">
                <button class="btn btn-sm" data-copy="${esc(k.key)}">📋 salin</button>
                <button class="btn btn-sm btn-danger" data-revoke="${k.id}" ${keys.length <= 1 ? 'disabled' : ''}>✕</button>
              </td></tr>`).join('')}
            </tbody>
          </table>
          <div style="margin-top:10px;display:flex;gap:8px">
            <input class="input" id="api-newname" placeholder="Nama key baru" style="max-width:220px">
            <button class="btn" id="api-newkey">＋ Buat key</button>
          </div>
        </div>
        <div class="card">
          <h3>🌐 Base URL</h3>
          <pre class="code">${esc(origin)}/v1</pre>
          <h3 style="margin-top:14px">🪝 Webhook trigger</h3>
          <div class="hint">POST JSON ke URL berikut akan menjalankan flow dengan trigger webhook:</div>
          <pre class="code" style="margin-top:8px">${esc(origin)}/hooks/&lt;flowId&gt;</pre>
          <h3 style="margin-top:14px">🖥️ Remote Browser (VNC)</h3>
          <pre class="code">ws://${location.host}/vnc/ws?host=127.0.0.1&amp;port=5901</pre>
        </div>
      </div>

      <div class="section-title"><h2>📜 Endpoint</h2></div>
      <div class="card">
        ${endpoints.map(([m, p, d]) => `<div class="ep">
          <span class="method ${m.toLowerCase()}">${m}</span><code>${esc(p)}</code><span class="muted">— ${esc(d)}</span>
        </div>`).join('')}
      </div>

      <div class="section-title"><h2>Contoh penggunaan</h2></div>
      <div class="tabs" id="ex-tabs">
        <button class="active" data-ex="0">Publikasi multi-kanal</button>
        <button data-ex="1">Chat agent</button>
        <button data-ex="2">Jalankan flow</button>
        <button data-ex="3">Task pr.social</button>
      </div>
      <div id="ex-body"></div>`;

    const examples = [
      `curl -X POST "${origin}/v1/publish" \\\n  -H "X-API-Key: ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "title": "Promo Akhir Tahun",\n    "content": "Diskon 50% untuk semua paket! 🎉",\n    "link": "https://bloganda.com/promo",\n    "channels": ["blog", "facebook", "twitter", "instagram"],\n    "scheduleAt": "2026-12-20T09:00:00+07:00"\n  }'`,
      `curl -X POST "${origin}/v1/chat" \\\n  -H "X-API-Key: ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "message": "Buatkan caption launching produk sepatu lari",\n    "flowId": "flow_chat_agent"\n  }'`,
      `curl -X POST "${origin}/v1/flows/flow_daily_content/run" \\\n  -H "X-API-Key: ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{ "input": { "prompt": "Konten promo kopi senja" } }'`,
      `curl "${origin}/v1/tasks" -H "X-API-Key: ${key}"\n\ncurl -X POST "${origin}/v1/tasks/t1/submit" \\\n  -H "X-API-Key: ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{ "proofUrl": "https://www.instagram.com/p/xxxx/" }'`
    ];
    const exBody = $('#ex-body');
    const showEx = i => {
      exBody.innerHTML = `<pre class="code">${esc(examples[i])}</pre>
        <div style="margin-top:8px"><button class="btn btn-sm" id="ex-copy">📋 Salin</button></div>`;
      $('#ex-copy').onclick = () => copyText(examples[i]);
    };
    showEx(0);
    root.querySelectorAll('#ex-tabs button').forEach(b => b.onclick = () => {
      root.querySelectorAll('#ex-tabs button').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      showEx(Number(b.dataset.ex));
    });

    root.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => copyText(b.dataset.copy));
    root.querySelectorAll('[data-revoke]').forEach(b => b.onclick = async () => {
      if (!confirm('Cabut key ini?')) return;
      await API.del('/api/keys/' + b.dataset.revoke);
      toast('Key dicabut', 'ok');
      apiView(root);
    });
    $('#api-newkey').onclick = async () => {
      const name = $('#api-newname').value.trim() || 'Key baru';
      await API.post('/api/keys', { name });
      toast('Key dibuat', 'ok');
      apiView(root);
    };
  }

  /* ---------------- remote browser ---------------- */

  async function remoteView(root) {
    const info = await API.get('/api/vnc/info');
    root.innerHTML = `
      <div class="remote-layout">
        <div class="remote-screen" id="remote-screen">
          <iframe src="/vnc.html" title="Remote Browser VNC" allow="clipboard-read; clipboard-write"></iframe>
        </div>
        <div class="remote-side">
          <div class="card">
            <h3>🖥️ Remote Browser (VNC)</h3>
            <div class="hint">Layar remote di-stream lewat <b>WebSocket proxy</b> → server RFB, dengan klien <b>noVNC dari CDN</b>. Gunakan untuk mengerjakan task yang butuh browser sungguhan — termasuk task <b>pr.social</b> dan posting manual ke platform yang belum punya API.</div>
            <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
              <button class="btn btn-sm" id="rm-full">⛶ Layar penuh</button>
              <a class="btn btn-sm" href="/vnc.html" target="_blank" rel="noopener">↗ Tab baru</a>
            </div>
          </div>
          <div class="card">
            <h3>🎯 Target VNC</h3>
            <div class="hint" style="margin-bottom:8px">Hanya host berikut yang boleh diakses proxy.</div>
            <div id="rm-targets" style="display:flex;flex-direction:column;gap:7px">
              ${(info.targets || []).map((t, i) => `<div class="pr-row">
                <b>${esc(t.name || t.host)}</b>
                <span class="muted">${esc(t.host)}:${t.port}</span>
                ${t.host === '127.0.0.1' ? '<span class="badge ok" style="margin-left:auto">demo</span>' : `<button class="btn btn-sm btn-danger" data-rm-del="${i}" style="margin-left:auto">✕</button>`}
              </div>`).join('')}
            </div>
            <div style="display:flex;gap:6px;margin-top:10px">
              <input class="input" id="rm-host" placeholder="host (contoh: 192.168.1.10)" style="flex:2">
              <input class="input" id="rm-port" placeholder="5900" value="5900" style="flex:1">
              <button class="btn btn-sm" id="rm-add">＋</button>
            </div>
          </div>
          <div class="card">
            <h3>📌 Cara pakai</h3>
            <div class="hint">
              1. Isi <b>host:port</b> VNC di panel koneksi layar (contoh <code>127.0.0.1:5901</code> untuk demo).<br>
              2. Klik <b>Connect</b> — noVNC akan menampilkan layar remote.<br>
              3. Mode <b>HTTP</b> menampilkan demo screen tanpa WebSocket (jika jaringan memblokir WS).<br>
              4. Untuk VNC asli, jalankan server VNC di mesin target (mis. <code>x11vnc</code> / <code>vncserver</code>) lalu tambahkan hostnya di atas.
            </div>
          </div>
        </div>
      </div>`;

    $('#rm-full').onclick = () => {
      const el = $('#remote-screen');
      if (el.requestFullscreen) el.requestFullscreen();
    };
    $('#rm-add').onclick = async () => {
      const host = $('#rm-host').value.trim();
      const port = Number($('#rm-port').value) || 5900;
      if (!host) return toast('Isi host', 'err');
      const targets = [...(info.targets || []).filter(t => t.host !== '127.0.0.1'), { name: host, host, port }];
      await API.put('/api/settings', { vncTargets: [{ name: 'Demo Desktop', host: '127.0.0.1', port: 5901 }, ...targets] });
      toast('Target ditambahkan', 'ok');
      remoteView(root);
    };
    root.querySelectorAll('[data-rm-del]').forEach(b => b.onclick = async () => {
      const targets = (info.targets || []).filter((t, i) => String(i) !== b.dataset.rmDel);
      await API.put('/api/settings', { vncTargets: targets });
      toast('Target dihapus', 'ok');
      remoteView(root);
    });
  }

  /* ---------------- activity ---------------- */

  async function activityView(root) {
    const [activity, runs] = await Promise.all([API.get('/api/activity'), API.get('/api/runs')]);
    root.innerHTML = `
      <div class="section-title" style="margin-top:0"><h2>📊 Log aktivitas</h2>
        <button class="btn btn-sm" id="ac-refresh">⟳ Muat ulang</button></div>
      <div class="card" style="padding:6px 16px;overflow-x:auto">
        <table class="tbl">
          <thead><tr><th style="width:150px">Waktu</th><th style="width:100px">Jenis</th><th>Keterangan</th></tr></thead>
          <tbody>${activity.map(a => `<tr>
            <td class="muted">${fmtTime(a.at)}</td>
            <td><span class="badge">${esc(a.type)}</span></td>
            <td>${esc(a.message)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Kosong</td></tr>'}
          </tbody>
        </table>
      </div>

      <div class="section-title"><h2>▶ Riwayat eksekusi flow</h2></div>
      <div class="card" style="padding:6px 16px;overflow-x:auto">
        <table class="tbl">
          <thead><tr><th style="width:150px">Waktu</th><th>Flow</th><th style="width:90px">Status</th><th>Hasil</th></tr></thead>
          <tbody>${runs.map(r => `<tr>
            <td class="muted">${fmtTime(r.at)}</td>
            <td><b>${esc(r.flowName)}</b></td>
            <td>${r.ok ? '<span class="badge ok">sukses</span>' : '<span class="badge err">gagal</span>'}</td>
            <td class="muted" style="font-size:11px;max-width:380px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.resultPreview || r.error || '')}</td>
          </tr>`).join('') || '<tr><td colspan="4" class="muted">Belum ada eksekusi</td></tr>'}
          </tbody>
        </table>
      </div>`;
    $('#ac-refresh').onclick = () => activityView(root);
  }

  /* ---------------- settings ---------------- */

  async function settingsView(root) {
    const s = await API.get('/api/settings');
    root.innerHTML = `
      <div class="grid grid-2">
        <div class="card">
          <h3>🧠 Provider AI</h3>
          <div class="hint" style="margin-bottom:12px">FlowAI memakai provider OpenAI-compatible (OpenAI, DeepSeek, Groq, Ollama, dsb).
          Tanpa API key, generator lokal aktif agar semua fitur tetap jalan.</div>
          <label class="fld"><span>Base URL</span><input class="input" id="st-base" value="${esc(s.provider.baseUrl)}" placeholder="https://api.openai.com/v1"></label>
          <label class="fld"><span>Model</span><input class="input" id="st-model" value="${esc(s.provider.model)}" placeholder="gpt-4o-mini"></label>
          <label class="fld"><span>API Key ${s.provider.apiKeySet ? `<span class="badge ok">tersedia ${esc(s.provider.apiKeyPreview)}</span>` : '<span class="badge warn">belum diisi</span>'}</span>
            <input class="input" id="st-key" type="password" placeholder="${s.provider.apiKeySet ? 'Kosongkan untuk mempertahankan key lama' : 'sk-...'}"></label>
          <button class="btn btn-primary" id="st-save-ai">💾 Simpan provider</button>
        </div>

        <div class="card">
          <h3>🖥️ Remote VNC targets</h3>
          <div class="hint" style="margin-bottom:10px">Daftar host yang boleh diakses oleh WebSocket proxy (<code>/vnc/ws</code>).</div>
          <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:12px">
            ${(s.vncTargets || []).map((t, i) => `<div class="pr-row">
              <b>${esc(t.name || t.host)}</b><span class="muted">${esc(t.host)}:${t.port}</span>
              ${t.host === '127.0.0.1' ? '<span class="badge ok" style="margin-left:auto">bawaan</span>' : `<button class="btn btn-sm btn-danger" data-vnc-del="${i}" style="margin-left:auto">✕</button>`}
            </div>`).join('')}
          </div>
          <div style="display:flex;gap:6px">
            <input class="input" id="st-vnc-host" placeholder="host" style="flex:2">
            <input class="input" id="st-vnc-port" placeholder="5900" value="5900" style="flex:1">
            <button class="btn" id="st-vnc-add">＋</button>
          </div>
        </div>
      </div>

      <div class="section-title"><h2>ℹ️ Info</h2></div>
      <div class="card">
        <div class="hint" style="line-height:2">
          <b>FlowAI v1.0.0</b> — Virtual AI Agent Studio:<br>
          • 🧬 Builder alur visual (trigger → AI → kanal)<br>
          • ✍️ Posting blog + share Facebook, Twitter/X, Instagram, YouTube<br>
          • 💼 Integrasi pr.social (API + remote browser)<br>
          • ⚡ REST API /v1 dengan API key<br>
          • 🖥️ Remote browser VNC (noVNC CDN + WebSocket proxy)
        </div>
      </div>`;

    $('#st-save-ai').onclick = async () => {
      const body = { provider: { baseUrl: $('#st-base').value, model: $('#st-model').value } };
      const k = $('#st-key').value;
      if (k) body.provider.apiKey = k;
      await API.put('/api/settings', body);
      toast('Pengaturan AI disimpan', 'ok');
      settingsView(root);
    };
    const addVnc = async () => {
      const host = $('#st-vnc-host').value.trim();
      const port = Number($('#st-vnc-port').value) || 5900;
      if (!host) return toast('Isi host', 'err');
      const targets = [...(s.vncTargets || []).filter(t => t.host !== '127.0.0.1'), { name: host, host, port }];
      await API.put('/api/settings', { vncTargets: [{ name: 'Demo Desktop', host: '127.0.0.1', port: 5901 }, ...targets] });
      toast('Target ditambahkan', 'ok');
      settingsView(root);
    };
    $('#st-vnc-add').onclick = addVnc;
    root.querySelectorAll('[data-vnc-del]').forEach(b => b.onclick = async () => {
      const targets = (s.vncTargets || []).filter((t, i) => String(i) !== b.dataset.vncDel);
      await API.put('/api/settings', { vncTargets: targets });
      toast('Dihapus', 'ok');
      settingsView(root);
    });
  }

  /* ---------------- views registry ---------------- */

  const views = {
    dashboard, flows, composer, blog,
    channels: channelsView, prsocial: prsocialView, api: apiView,
    remote: remoteView, activity: activityView, settings: settingsView
  };

  /* ---------------- boot ---------------- */

  $('#sidebar-toggle').onclick = () => $('#sidebar').classList.toggle('hidden');
  window.addEventListener('hashchange', route);
  route();
})();

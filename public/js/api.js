/* FlowAI — API helpers + UI utilities */
const API = {
  async req(method, url, body) {
    const opt = { method, headers: {} };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    const res = await fetch(url, opt);
    let data = null;
    try { data = await res.json(); } catch (e) { data = { error: 'respons bukan JSON' }; }
    if (!res.ok) {
      const err = new Error((data && data.error) || ('HTTP ' + res.status));
      err.data = data;
      throw err;
    }
    return data;
  },
  get(url) { return this.req('GET', url); },
  post(url, body) { return this.req('POST', url, body || {}); },
  put(url, body) { return this.req('PUT', url, body || {}); },
  del(url) { return this.req('DELETE', url); }
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function toast(msg, kind = '') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .4s'; }, 3600);
  setTimeout(() => el.remove(), 4100);
}

function modal(html) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
  const back = root.querySelector('.modal-back');
  back.addEventListener('mousedown', e => { if (e.target === back) closeModal(); });
  return root.querySelector('.modal');
}
function closeModal() { document.getElementById('modal-root').innerHTML = ''; }

function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtAgo(ts) {
  if (!ts) return '—';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return s + ' dtk lalu';
  if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  return Math.floor(s / 86400) + ' hari lalu';
}

function copyText(t) {
  navigator.clipboard.writeText(t).then(() => toast('Disalin ke clipboard', 'ok')).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = t; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    toast('Disalin ke clipboard', 'ok');
  });
}

/* render a config form from node/channel field schema */
function renderFields(fields, values, onChange, opts = {}) {
  values = values || {};
  let html = '';
  for (const f of fields) {
    if (f.showIf && !f.showIf(values)) continue;
    const v = values[f.key] !== undefined && values[f.key] !== null ? values[f.key] : (f.default !== undefined ? f.default : '');
    const id = 'fld_' + f.key;
    let ctrl = '';
    if (f.type === 'textarea' || f.type === 'code') {
      ctrl = `<textarea class="input" id="${id}" ${f.readonly ? 'readonly' : ''} rows="${f.type === 'code' ? 7 : 3}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
    } else if (f.type === 'select') {
      ctrl = `<select class="input" id="${id}">${(f.options || []).map(o => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else if (f.type === 'checkbox') {
      ctrl = `<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${esc(f.placeholder || 'Aktif')}</label>`;
    } else {
      const t = ['number'].includes(f.type) ? 'number' : (f.type === 'password' ? 'password' : (f.type === 'time' || f.type === 'datetime-local' ? f.type : 'text'));
      ctrl = `<input class="input" id="${id}" type="${t}" ${f.step ? `step="${f.step}"` : ''} value="${esc(v)}" placeholder="${esc(f.placeholder || '')}">`;
    }
    html += `<label class="fld"><span>${esc(f.label)}</span>${ctrl}</label>`;
  }
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  wrap.querySelectorAll('[id^="fld_"]').forEach(el => {
    const key = el.id.replace('fld_', '');
    const handler = () => {
      let val = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'number') val = val === '' ? '' : Number(val);
      onChange(key, val);
    };
    el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', handler);
  });
  return wrap;
}

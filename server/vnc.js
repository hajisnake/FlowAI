/**
 * FlowAI — Remote Browser / VNC.
 * 1) Mini RFB (VNC) server exposing a demo "remote desktop" framebuffer on 127.0.0.1:5901
 * 2) WebSocket <-> TCP proxy at /vnc/ws so the browser noVNC client (loaded from CDN)
 *    can reach any allow-listed VNC endpoint (including real remote machines).
 */
const net = require('net');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { PNG } = require('pngjs');
const db = require('./db');

const RFB_PORT = 5901;
const SCREEN = path.join(__dirname, '..', 'data', 'vnc-screen.png');

/* --------------------------- framebuffer --------------------------- */

let base = null; // {width,height,data:RGBA}

function buildFallbackFrame(w = 1280, h = 800) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = Math.floor(18 + (x / w) * 20);
      data[i + 1] = Math.floor(22 + (y / h) * 30);
      data[i + 2] = Math.floor(38 + (x / w) * 40);
      data[i + 3] = 255;
    }
  }
  // window rectangle
  for (let y = 80; y < h - 80; y++) {
    for (let x = 120; x < w - 120; x++) {
      const i = (y * w + x) * 4;
      data[i] = 24; data[i + 1] = 26; data[i + 2] = 34; data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function loadFrame() {
  try {
    const png = PNG.sync.read(fs.readFileSync(SCREEN));
    base = { width: png.width, height: png.height, data: png.data };
    console.log('[vnc] framebuffer demo:', png.width + 'x' + png.height, 'dari', path.basename(SCREEN));
  } catch (e) {
    base = buildFallbackFrame();
    console.log('[vnc] gambar tidak tersedia, framebuffer fallback:', base.width + 'x' + base.height);
  }
}

const ARROW = [
  'X.........',
  'XX........',
  'XWX.......',
  'XWWX......',
  'XWWWX.....',
  'XWWWWX....',
  'XWWWWWX...',
  'XWWWWWWX..',
  'XWWWWWWWX.',
  'XWWWWXXXX.',
  'XWWXWX....',
  'XWX.XWX...',
  'XX..XWX...',
  'X....XWX..',
  '.....XWX..',
  '......XX..'
];

function cursorPos(t) {
  const w = base.width, h = base.height;
  const x = Math.round(w * 0.5 + Math.cos(t / 1400) * w * 0.28 + Math.sin(t / 470) * 30);
  const y = Math.round(h * 0.55 + Math.sin(t / 1700) * h * 0.25 + Math.cos(t / 530) * 20);
  return { x, y };
}

function drawArrow(frame, x, y) {
  const w = base.width;
  for (let r = 0; r < ARROW.length; r++) {
    const row = ARROW[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      const px = x + c, py = y + r;
      if (px < 0 || py < 0 || px >= base.width || py >= base.height) continue;
      const i = (py * w + px) * 4;
      if (ch === 'X') { frame[i] = 10; frame[i + 1] = 10; frame[i + 2] = 12; }
      else { frame[i] = 255; frame[i + 1] = 255; frame[i + 2] = 255; }
      frame[i + 3] = 255;
    }
  }
}

function composeFrame() {
  const frame = Buffer.from(base.data);
  const t = Date.now();
  const p = cursorPos(t);
  drawArrow(frame, p.x, p.y);
  return { frame, cursor: p };
}

/* --------------------------- mini RFB server --------------------------- */

let dirty = null; // {x,y,w,h} union since last broadcast

function unionRect(a, b) {
  if (!a) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function startRfb() {
  if (!base) loadFrame();
  const server = net.createServer(sock => handleClient(sock));
  server.listen(RFB_PORT, '127.0.0.1', () => console.log('[vnc] mini RFB server di 127.0.0.1:' + RFB_PORT));

  // cursor animation → dirty rect every 600ms
  let lastCursor = null;
  setInterval(() => {
    const p = cursorPos(Date.now());
    const rect = unionRect(
      lastCursor ? { x: lastCursor.x - 4, y: lastCursor.y - 4, w: 26, h: 30 } : null,
      { x: p.x - 4, y: p.y - 4, w: 26, h: 30 }
    );
    lastCursor = p;
    dirty = unionRect(dirty, rect);
  }, 600);

  return server;
}

function handleClient(sock) {
  sock.setNoDelay(true);
  let buf = Buffer.alloc(0);
  let phase = 'version-recv';
  let clientVersion = '003.008';
  const state = {
    pf: { depth: 24, bpp: 32, big: false, tc: true, rmax: 255, gmax: 255, bmax: 255, rs: 16, gs: 8, bs: 0 },
    pendingDirty: null,
    sentInit: false
  };

  const send = d => { try { sock.write(d); } catch (e) { /* closed */ } };

  // RFB spec: server sends its version first
  send(Buffer.from('RFB 003.008\n'));

  function serverInit() {
    const w = base.width, h = base.height;
    const name = Buffer.from('FlowAI Demo Desktop', 'utf8');
    // ServerInit: width(2) height(2) pixel-format(16) name-length(4) name
    const head = Buffer.alloc(24);
    head.writeUInt16BE(w, 0);
    head.writeUInt16BE(h, 2);
    // pixel format @4..19: 32bpp little-endian true color, shifts 16/8/0
    head.writeUInt8(32, 4); head.writeUInt8(24, 5); head.writeUInt8(0, 6); head.writeUInt8(1, 7);
    head.writeUInt16BE(255, 8); head.writeUInt16BE(255, 10); head.writeUInt16BE(255, 12);
    head.writeUInt8(16, 14); head.writeUInt8(8, 15); head.writeUInt8(0, 16);
    // 17..19 = padding pixel format (sudah 0), 20..23 = name length
    head.writeUInt32BE(name.length, 20);
    send(Buffer.concat([head, name]));
    state.sentInit = true;
    // send initial full frame
    sendFramebufferUpdate(true);
  }

  function sendFramebufferUpdate(full, region) {
    const { frame, cursor } = composeFrame();
    let rect;
    if (region) {
      rect = clip(region);
    } else if (full || !dirty) {
      rect = { x: 0, y: 0, w: base.width, h: base.height };
    } else {
      rect = clip(dirty);
      dirty = null;
    }
    if (!rect || rect.w <= 0 || rect.h <= 0) {
      // nothing to draw: send zero rectangles (legal) to satisfy the request
      const hdr = Buffer.alloc(4);
      hdr.writeUInt8(0, 0); hdr.writeUInt8(0, 1); hdr.writeUInt16BE(0, 2);
      send(hdr);
      return;
    }
    const header = Buffer.alloc(4 + 12);
    header.writeUInt8(0, 0); header.writeUInt8(0, 1); header.writeUInt16BE(1, 2);
    header.writeUInt16BE(rect.x, 4);
    header.writeUInt16BE(rect.y, 6);
    header.writeUInt16BE(rect.w, 8);
    header.writeUInt16BE(rect.h, 10);
    header.writeInt32BE(0, 12); // raw encoding
    send(Buffer.concat([header, convertRegion(frame, rect)]));
  }

  function clip(r) {
    const x = Math.max(0, r.x), y = Math.max(0, r.y);
    const x2 = Math.min(base.width, r.x + r.w), y2 = Math.min(base.height, r.y + r.h);
    return { x, y, w: x2 - x, h: y2 - y };
  }

  function convertRegion(rgba, rect) {
    const pf = state.pf;
    const bytes = pf.bpp / 8;
    const out = Buffer.alloc(rect.w * rect.h * bytes);
    const w = base.width;
    let o = 0;
    const big = pf.big;
    if (pf.bpp === 32 && pf.rs === 16 && pf.gs === 8 && pf.bs === 0) {
      // fast path: RGBA → BGRA(=LE 0x00RRGGBB) or RGBA for big endian
      for (let y = 0; y < rect.h; y++) {
        let i = ((rect.y + y) * w + rect.x) * 4;
        for (let x = 0; x < rect.w; x++) {
          const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
          if (big) { out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a; }
          else { out[o] = b; out[o + 1] = g; out[o + 2] = r; out[o + 3] = a; }
          o += 4; i += 4;
        }
      }
      return out;
    }
    for (let y = 0; y < rect.h; y++) {
      let i = ((rect.y + y) * w + rect.x) * 4;
      for (let x = 0; x < rect.w; x++) {
        const r = Math.round(rgba[i] * pf.rmax / 255);
        const g = Math.round(rgba[i + 1] * pf.gmax / 255);
        const b = Math.round(rgba[i + 2] * pf.bmax / 255);
        const v = (r << pf.rs) | (g << pf.gs) | (b << pf.bs);
        if (pf.bpp === 32) {
          if (big) { out.writeUInt32BE(v >>> 0, o); } else { out.writeUInt32LE(v >>> 0, o); }
          o += 4;
        } else if (pf.bpp === 16) {
          if (big) { out.writeUInt16BE(v & 0xffff, o); } else { out.writeUInt16LE(v & 0xffff, o); }
          o += 2;
        } else { out.writeUInt8(v & 0xff, o); o += 1; }
        i += 4;
      }
    }
    return out;
  }

  function onNormal(data) {
    let off = 0;
    while (off < data.length) {
      const type = data[off];
      let len = 0;
      if (type === 0) len = 20;                     // SetPixelFormat
      else if (type === 2) {                        // SetEncodings
        if (data.length - off < 4) break;
        const n = data.readUInt16BE(off + 2);
        len = 4 + n * 4;
      }
      else if (type === 3) len = 11;                 // FramebufferUpdateRequest
      else if (type === 4) len = 8;                  // KeyEvent
      else if (type === 5) len = 7;                  // PointerEvent
      else if (type === 6) {                        // ClientCutText
        if (data.length - off < 8) break;
        const n = data.readUInt32BE(off + 4);
        len = 8 + n;
      }
      else if (type === 251) len = 6;                // SetDesktopSize
      else { off += 1; continue; }                   // unknown: skip byte

      if (data.length - off < len) break;
      const msg = data.subarray(off, off + len);
      off += len;

      if (type === 0) {
        state.pf = {
          bpp: msg[4], depth: msg[5], big: msg[6] !== 0, tc: msg[7] !== 0,
          rmax: msg.readUInt16BE(8), gmax: msg.readUInt16BE(10), bmax: msg.readUInt16BE(12),
          rs: msg[14], gs: msg[15], bs: msg[16]
        };
        if (!state.pf.bpp) state.pf.bpp = 32;
      } else if (type === 3) {
        const incremental = msg[2] !== 0;
        if (!incremental) sendFramebufferUpdate(true);
        else if (dirty) sendFramebufferUpdate(false);
        else {
          const hdr = Buffer.alloc(4);
          hdr.writeUInt8(0, 0); hdr.writeUInt8(0, 1); hdr.writeUInt16BE(0, 2);
          send(hdr);
        }
      }
      // KeyEvent / PointerEvent / cut text: ignored (view-only demo screen)
    }
    return off;
  }

  sock.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    if (phase === 'version-recv') {
      if (buf.length < 12) return;
      const ver = buf.subarray(0, 12).toString('latin1');
      buf = buf.subarray(12);
      clientVersion = ver.replace('RFB ', '').trim();
      // versi server sudah dikirim saat koneksi dibuka — langsung ke security types
      if (clientVersion.startsWith('003.003')) {
        send(Buffer.from([0, 0, 0, 1])); // security type None (u32)
        phase = 'client-init';
      } else {
        send(Buffer.from([1, 1])); // 1 type: None
        phase = 'security';
      }
      return;
    }
    if (phase === 'security') {
      if (buf.length < 1) return;
      buf = buf.subarray(1);
      const res = Buffer.alloc(4); res.writeUInt32BE(0, 0); // SecurityResult OK
      send(res);
      phase = 'client-init';
      return;
    }
    if (phase === 'client-init') {
      if (buf.length < 1) return;
      buf = buf.subarray(1); // shared flag
      serverInit();
      phase = 'normal';
      return;
    }
    if (phase === 'normal') {
      buf = buf.subarray(onNormal(buf));
    }
  });

  sock.on('error', () => { /* swallow */ });
  sock.on('close', () => { /* client gone */ });
}

/* --------------------------- WS <-> TCP proxy --------------------------- */

function allowedTargets() {
  const set = new Set(['127.0.0.1', 'localhost', '::1']);
  for (const t of db.data.settings.vncTargets || []) set.add(String(t.host).toLowerCase());
  return set;
}

function attachProxy(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '/';
    try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) { /* noop */ }
    if (pathname === '/vnc/ws') {
      wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    let u;
    try { u = new URL(req.url, 'http://x'); } catch (e) { ws.close(1008, 'bad url'); return; }
    const host = (u.searchParams.get('host') || '127.0.0.1').toLowerCase();
    const port = parseInt(u.searchParams.get('port') || String(RFB_PORT), 10);

    if (!allowedTargets().has(host)) {
      ws.send(JSON.stringify({ type: 'error', message: 'Target tidak diizinkan. Tambahkan host di Pengaturan → Remote VNC targets.' }));
      ws.close(4003, 'target not allowed');
      return;
    }
    if (!(port > 0 && port < 65536)) { ws.close(1008, 'bad port'); return; }

    const tcp = net.connect(port, host, () => {
      console.log(`[vnc] proxy terhubung → ${host}:${port}`);
    });

    tcp.on('data', d => {
      if (ws.readyState === 1) ws.send(d, { binary: true });
    });
    tcp.on('error', e => {
      try { ws.send(JSON.stringify({ type: 'error', message: 'TCP error: ' + e.message })); } catch (err) { /* noop */ }
      ws.close(1011, 'tcp error');
    });
    tcp.on('close', () => { try { ws.close(); } catch (e) { /* noop */ } });

    ws.on('message', d => {
      if (!tcp.destroyed) tcp.write(d);
    });
    ws.on('close', () => { tcp.destroy(); });
    ws.on('error', () => { tcp.destroy(); });
  });

  return wss;
}

module.exports = { startRfb, attachProxy, RFB_PORT, loadFrame };

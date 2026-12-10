# 🧬 FlowAI — Virtual AI Agent Studio

Platform orisinal untuk membangun **virtual agent AI** (visual flow builder), **mengelola posting ke blog**, dan **share otomatis ke Facebook, Twitter/X, Instagram, YouTube**, plus integrasi **pr.social** — semuanya bisa dijalankan lewat **REST API** maupun **Remote Browser (VNC)** di browser kamu.

> Dibangun dari nol (bukan clone). Terinspirasi kemampuan Flowise, tapi arsitektur, kode, dan UI ini milik FlowAI sendiri.

---

## ✨ Fitur

| Modul | Deskripsi |
|---|---|
| 🧬 **Agent Flow Builder** | Kanvas visual drag & drop: node Trigger (Jadwal / Webhook / Chat) → AI (Generate / Agent) → Logika (Kondisi / Tunggu / Transform) → Kanal → Output. Koneksi antar node, inspector konfigurasi, run log per langkah, chat test. |
| ✍️ **Buat Posting** | Composer multi-kanal: judul, konten (bisa dibuat AI), link, gambar/video, pilih kanal, terbitkan sekarang atau **jadwalkan**. |
| 📚 **Blog** | Kelola artikel (draft/terbit), publikasi ke WordPress (REST + Application Password) atau webhook generik, lalu bagikan ke sosmed. |
| 🔌 **Kanal Sosmed** | Adapter **Facebook** (Graph API), **Twitter/X** (API v2), **Instagram** (Graph API), **YouTube** (Data API v3 + OAuth upload), **Blog**, **pr.social**. Tanpa kredensial → semua jalan dalam **mode demo** (disimulasikan). |
| 💼 **pr.social** | Daftar task, submit bukti, saldo demo — lewat API, atau kerjakan task interaktif lewat **Remote Browser**. |
| ⚡ **REST API** | Endpoint `/v1/*` dengan **API key** (`X-API-Key` / Bearer / `?api_key=`). Webhook trigger `/hooks/:flowId`. Dokumentasi + contoh curl ada di aplikasi (menu API). |
| 🖥️ **Remote Browser (VNC)** | Halaman **noVNC dari CDN** + **WebSocket proxy** di server → server RFB bawaan (demo desktop) atau VNC asli di mesin kamu. Fallback **mode HTTP** bila WebSocket diblokir jaringan. |
| 🗓️ **Scheduler** | Eksekusi otomatis posting terjadwal & flow berbasis jadwal (interval / harian / sekali jalan) tiap 15 detik. |
| 🧠 **AI Engine** | Provider OpenAI-compatible (OpenAI, DeepSeek, Groq, Ollama, dsb.) — tanpa API key memakai **generator lokal** agar semua fitur tetap jalan offline. |

---

## 🚀 Menjalankan

```bash
npm install
npm start          # → http://localhost:3000
```

Env: `PORT` (default `3000`).

Data tersimpan di `data/db.json` (otomatis dibuat). Gambar demo remote desktop di `data/vnc-screen.png` (jika hilang, server memakai framebuffer fallback).

---

## 🔑 REST API (contoh)

Buka menu **⚡ API** di aplikasi untuk key & docs lengkap.

```bash
# stat
curl -H "X-API-Key: fai_..." http://localhost:3000/v1/me

# publikasi multi-kanal (langsung atau terjadwal)
curl -X POST -H "X-API-Key: fai_..." -H "Content-Type: application/json" \
  http://localhost:3000/v1/publish -d '{
    "title": "Promo Akhir Tahun",
    "content": "Diskon 50%! 🎉",
    "link": "https://bloganda.com/promo",
    "channels": ["blog", "facebook", "twitter", "instagram"],
    "scheduleAt": "2026-12-20T09:00:00+07:00"
  }'

# chat dengan agent
curl -X POST -H "X-API-Key: fai_..." -H "Content-Type: application/json" \
  http://localhost:3000/v1/chat -d '{"message":"Buatkan caption launching produk"}'

# task pr.social
curl -H "X-API-Key: fai_..." http://localhost:3000/v1/tasks
curl -X POST -H "X-API-Key: fai_..." -H "Content-Type: application/json" \
  http://localhost:3000/v1/tasks/t1/submit -d '{"proofUrl":"https://..."}'
```

**Webhook trigger** (publik):

```bash
curl -X POST -H "Content-Type: application/json" \
  http://localhost:3000/hooks/flow_blog_to_social \
  -d '{"title":"Judul","content":"Isi","link":"https://..."}'
```

---

## 🖥️ Remote Browser (VNC)

- Halaman: `http://localhost:3000/vnc.html` (atau menu **Remote Browser**).
- Klien **noVNC** dimuat dari CDN jsDelivr.
- Proxy WebSocket: `ws://<host>/vnc/ws?host=<vnc-host>&port=5900`
  - Hanya host allow-list (bawaan: `127.0.0.1:5901` demo desktop) + host yang kamu tambahkan di **Pengaturan**.
  - Untuk VNC asli: jalankan `vncserver` / `x11vnc --rfbport 5900` di mesin target, lalu tambahkan host:port-nya.
- **Mode Demo HTTP**: menampilkan layar demo + kursor animasi tanpa WebSocket (auto-fallback bila WS gagal).

---

## 🔌 Konfigurasi kanal (mode live)

Menu **Kanal Sosmed → Atur**, lalu **Test**:

| Kanal | Kredensial |
|---|---|
| Blog (WordPress) | Site URL + Username + Application Password (atau provider `webhook`) |
| Facebook | Page ID + Page Access Token |
| Twitter / X | Bearer Token (OAuth 2.0) |
| Instagram | Instagram Business Account ID + Access Token |
| YouTube | API Key (baca) + OAuth Client ID/Secret/Refresh Token (upload) |
| pr.social | API Base + Token (atau email/password) — tanpa token tetap ada mode demo + Remote Browser |

Provider AI: menu **Pengaturan** → Base URL + API Key + Model (OpenAI-compatible).

---

## 📁 Struktur

```
server/
  index.js       # bootstrap Express + WS + scheduler
  routes.js      # REST /api (UI) + /v1 (public API) + /hooks
  engine.js      # runtime eksekusi graph flow
  nodes.js       # registry tipe node + handler
  ai.js          # AI provider + generator lokal
  channels.js    # adapter blog/facebook/twitter/instagram/youtube/prsocial
  scheduler.js   # jadwal posting & flow
  vnc.js         # mini RFB server + WebSocket↔TCP proxy
  db.js          # penyimpanan JSON
public/
  index.html     # shell SPA
  styles.css     # tema gelap
  js/api.js      # helper fetch/toast/modal/form
  js/canvas.js   # flow editor visual
  js/app.js      # router + semua view
  vnc.html       # halaman Remote Browser (noVNC CDN)
data/            # db.json + aset demo (runtime)
```

---

## 📄 Lisensi

MIT — proyek orisinal FlowAI.

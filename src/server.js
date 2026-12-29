import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bukaData } from './simpan.js';
import { buatGraph } from './graph.js';
import { buatToken } from './token.js';
import { buatInti, pecahKata } from './inti.js';

const PUBLIK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const HALAMAN = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/panel.js': ['panel.js', 'text/javascript; charset=utf-8'],
  '/panel.css': ['panel.css', 'text/css; charset=utf-8'],
  '/privasi': ['privasi.html', 'text/html; charset=utf-8'],
};
const LAMA_SESI = 14 * 86400e3;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sama = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

export function tandaTanganSah(badan, kepala, rahasia) {
  if (!/^sha256=[0-9a-f]{64}$/i.test(kepala || '')) return false;
  const dapat = Buffer.from(kepala.slice(7), 'hex');
  return rahasia.some((r) => crypto.timingSafeEqual(crypto.createHmac('sha256', r).update(badan).digest(), dapat));
}

class Tolak extends Error { constructor(status, pesan) { super(pesan); this.status = status; } }

function bacaBadan(req, batas) {
  return new Promise((ok, gagal) => {
    const potongan = []; let n = 0;
    req.on('data', (d) => {
      n += d.length;
      if (n > batas) { gagal(new Tolak(413, 'Kiriman terlalu besar')); req.pause(); } else potongan.push(d);
    });
    req.on('end', () => ok(Buffer.concat(potongan)));
    req.on('error', gagal);
  });
}

function periksaAturan(b) {
  const t = (k) => String(b[k] ?? '').trim();
  const a = {
    nama: t('nama').slice(0, 80), media_id: t('media_id') || null, media_ket: t('media_ket').slice(0, 120) || null,
    kata_kunci: pecahKata(b.kata_kunci).join(', '), teks_dm: t('teks_dm'), wajib_follow: b.wajib_follow ? 1 : 0,
    teks_follow: t('teks_follow'), teks_link: t('teks_link'), link: t('link'), balasan_publik: t('balasan_publik').slice(0, 300), aktif: b.aktif ? 1 : 0,
  };
  const bita = (s) => Buffer.byteLength(s);
  if (!a.nama) throw new Tolak(400, 'Nama aturan belum diisi');
  if (!a.kata_kunci) throw new Tolak(400, 'Kata kunci belum diisi');
  if (a.media_id && !/^\d+$/.test(a.media_id)) throw new Tolak(400, 'Post yang dipilih tidak dikenal');
  if (!a.teks_dm) throw new Tolak(400, 'Teks DM pertama belum diisi');
  if (a.wajib_follow && !a.teks_follow) throw new Tolak(400, 'Teks minta follow belum diisi');
  let u; try { u = new URL(a.link); } catch { /* di bawah */ }
  if (!u || !['http:', 'https:'].includes(u.protocol)) throw new Tolak(400, 'Link harus lengkap, diawali https://');
  // Batas Instagram 1000 bita per pesan. Teks follow disisakan ruang untuk awalan "belum terbaca".
  if (bita(a.teks_dm) > 1000) throw new Tolak(400, 'Teks DM pertama terlalu panjang');
  if (bita(a.teks_follow) > 950) throw new Tolak(400, 'Teks minta follow terlalu panjang');
  if (bita(a.teks_link) + bita(a.link) > 990) throw new Tolak(400, 'Teks pengiriman link terlalu panjang');
  return a;
}

export function buatAplikasi({ env, db, jam = Date.now }) {
  const rahasia = [env.IG_APP_SECRET, env.META_APP_SECRET].map((s) => s?.trim()).filter(Boolean);
  const sandi = env.ADMIN_SANDI || '';
  const token = buatToken({ db, tokenEnv: env.IG_TOKEN?.trim(), kunci: rahasia[0], jam });
  const graph = buatGraph({ dasar: env.GRAPH_DASAR || undefined, versi: env.GRAPH_VERSI || undefined, ambilToken: token.ambil });
  const inti = buatInti({ db, graph, token, jam });
  const kurang = [
    !env.IG_TOKEN && 'IG_TOKEN', !rahasia.length && 'IG_APP_SECRET', !env.WEBHOOK_KODE && 'WEBHOOK_KODE',
  ].filter(Boolean);

  // ---------- login ----------
  const gagalMasuk = new Map();
  const alamat = (req) => String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() || req.socket.remoteAddress;
  function bolehCoba(kunci, batas) {
    const g = gagalMasuk.get(kunci);
    if (g && jam() > g.sampai) gagalMasuk.delete(kunci);
    return (gagalMasuk.get(kunci)?.n || 0) < batas;
  }
  function tambahGagal(kunci) {
    if (gagalMasuk.size > 5000) gagalMasuk.clear();
    const g = gagalMasuk.get(kunci) || { n: 0, sampai: jam() + 15 * 60e3 };
    g.n++; gagalMasuk.set(kunci, g);
  }
  const kue = (req) => /(?:^|;\s*)sesi=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const sidikSesi = (s) => hash(`${s}:${sandi}`).toString('hex'); // ganti sandi = semua sesi lama gugur
  const sudahMasuk = (req) => { const s = kue(req); return !!sandi && !!s && !!db.satu('SELECT 1 FROM sesi WHERE hash = ? AND habis_pada > ?', sidikSesi(s), jam()); };
  function tulisKue(req, res, isi, detik) {
    const aman = req.headers['x-forwarded-proto'] === 'https' || env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `sesi=${isi}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${detik}${aman}`);
  }
  function masuk(req, res, b) {
    if (sandi.length < 12) throw new Tolak(503, 'ADMIN_SANDI di Env belum diisi, atau kurang dari 12 huruf');
    const ip = alamat(req);
    if (!bolehCoba(ip, 8) || !bolehCoba('semua', 300)) throw new Tolak(429, 'Terlalu banyak percobaan. Tunggu 15 menit.');
    if (!sama(b.sandi ?? '', sandi)) { tambahGagal(ip); tambahGagal('semua'); throw new Tolak(401, 'Sandi salah'); }
    const s = crypto.randomBytes(32).toString('base64url');
    db.ubah('INSERT INTO sesi VALUES (?, ?)', sidikSesi(s), jam() + LAMA_SESI);
    tulisKue(req, res, s, LAMA_SESI / 1000);
    return { ok: true };
  }

  // ---------- panel ----------
  const angka = (k) => Number(db.baca(k)) || null;
  const keadaan = () => ({
    hidup: inti.hidup(), kurang, akun: db.baca('akun_username'), token_sehat: token.sehat(), token_habis: token.habisPada(),
    webhook_komentar: angka('webhook_komentar_pada'), webhook_pesan: angka('webhook_pesan_pada'), webhook_ditolak: angka('webhook_ditolak_pada'),
    webhook_verifikasi: angka('webhook_verifikasi_pada'), cek_pada: angka('cek_pada'), cek_galat: db.baca('cek_galat') || '',
    antre: db.satu("SELECT COUNT(*) AS n FROM komentar WHERE status = 'antre'").n,
    dm_hari: db.satu('SELECT COUNT(*) AS n FROM komentar WHERE dikirim_pada > ?', jam() - 86400e3).n,
    link_hari: db.satu("SELECT COUNT(*) AS n FROM catatan WHERE jenis = 'link' AND ok = 1 AND waktu > ?", jam() - 86400e3).n,
  });
  const dariGraph = async (f) => {
    try { return await f(); } catch (e) { if (!e.jenis) throw e; throw new Tolak(502, `Instagram menjawab: ${e.message}`); }
  };
  const KOLOM = ['nama', 'media_id', 'media_ket', 'kata_kunci', 'teks_dm', 'wajib_follow', 'teks_follow', 'teks_link', 'link', 'balasan_publik', 'aktif'];

  async function api(metode, jalur, b) {
    const id = /^\/api\/aturan\/(\d+)$/.exec(jalur)?.[1];
    const ulang = /^\/api\/komentar\/([\w-]+)\/ulang$/.exec(jalur)?.[1];
    switch (`${metode} ${id ? '/api/aturan/:id' : ulang ? '/api/komentar/:id/ulang' : jalur}`) {
      case 'GET /api/keadaan': return keadaan();
      case 'POST /api/saklar': inti.aturSaklar(b.hidup === true); return keadaan();
      case 'GET /api/aturan': return db.semua('SELECT * FROM aturan ORDER BY id DESC');
      case 'POST /api/aturan': {
        const a = periksaAturan(b);
        return { id: db.sisip(`INSERT INTO aturan (${KOLOM}, aktif_sejak) VALUES (${KOLOM.map(() => '?')}, ?)`, ...KOLOM.map((k) => a[k]), jam()) };
      }
      case 'PUT /api/aturan/:id': {
        const lama = db.satu('SELECT * FROM aturan WHERE id = ?', id);
        if (!lama) throw new Tolak(404, 'Aturan tidak ditemukan');
        const a = periksaAturan(b);
        // Cakupan berubah atau baru dinyalakan: hitung ulang dari sekarang, supaya komentar lama tidak mendadak dikirimi.
        const mulai = (a.aktif && !lama.aktif) || a.media_id !== lama.media_id || a.kata_kunci !== lama.kata_kunci;
        db.ubah(`UPDATE aturan SET ${KOLOM.map((k) => `${k} = ?`)}, aktif_sejak = ? WHERE id = ?`, ...KOLOM.map((k) => a[k]), mulai ? jam() : lama.aktif_sejak, id);
        return { ok: true };
      }
      case 'DELETE /api/aturan/:id': db.ubah('DELETE FROM aturan WHERE id = ?', id); return { ok: true };
      case 'GET /api/catatan': return db.semua(`SELECT c.*, k.status AS status_komentar, k.teks AS komentar FROM catatan c
        LEFT JOIN komentar k ON k.id = c.komentar_id ORDER BY c.id DESC LIMIT 200`);
      case 'POST /api/komentar/:id/ulang':
        if (!inti.ulangiKomentar(ulang)) throw new Tolak(409, 'Komentar ini tidak perlu diulang');
        return { ok: true };
      case 'POST /api/hapus-orang': {
        const nama = String(b.username || '').trim().replace(/^@/, '').toLowerCase();
        if (!nama) throw new Tolak(400, 'Isi nama penggunanya');
        db.ubah('DELETE FROM percakapan WHERE igsid IN (SELECT igsid FROM orang WHERE lower(username) = ?)', nama);
        // Nomor komentar disisakan tanpa data orangnya, supaya komentar itu tidak dikirimi DM lagi.
        const n = db.ubah("UPDATE komentar SET username = NULL, dari_id = NULL, teks = NULL, status = CASE WHEN status = 'antre' THEN 'dilewati' ELSE status END WHERE lower(username) = ?", nama)
          + db.ubah('DELETE FROM orang WHERE lower(username) = ?', nama) + db.ubah('DELETE FROM catatan WHERE lower(username) = ?', nama);
        if (!n) throw new Tolak(404, `Tidak ada data @${nama}`);
        return { ok: true };
      }
      case 'GET /api/media': return dariGraph(async () => ((await graph.daftarMedia(50)).data || []).map((m) => ({ id: m.id, ket: (m.caption || 'Tanpa keterangan').replace(/\s+/g, ' ').slice(0, 80), waktu: m.timestamp })));
      case 'POST /api/uji-token': return dariGraph(async () => ({ akun: await inti.kenaliAkun() }));
      case 'POST /api/sambung-webhook': return dariGraph(async () => { await graph.langgananWebhook(); return { ok: true }; });
    }
    throw new Tolak(404, 'Tidak ditemukan');
  }

  // ---------- pintu masuk ----------
  async function layani(req, res) {
    const url = new URL(req.url, 'http://x');
    const jalur = url.pathname;
    const kirim = (status, isi, jenis = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': jenis }); res.end(typeof isi === 'string' || Buffer.isBuffer(isi) ? isi : JSON.stringify(isi));
    };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    if (jalur === '/webhook' && req.method === 'GET') {
      const q = url.searchParams;
      if (!env.WEBHOOK_KODE || q.get('hub.mode') !== 'subscribe' || !sama(q.get('hub.verify_token') || '', env.WEBHOOK_KODE)) return kirim(403, 'Ditolak', 'text/plain');
      db.tulis('webhook_verifikasi_pada', jam());
      return kirim(200, q.get('hub.challenge') || '', 'text/plain');
    }
    if (jalur === '/webhook' && req.method === 'POST') {
      const badan = await bacaBadan(req, 5e6);
      if (!tandaTanganSah(badan, req.headers['x-hub-signature-256'], rahasia)) { db.tulis('webhook_ditolak_pada', jam()); return kirim(401, 'Tanda tangan salah', 'text/plain'); }
      let muatan; try { muatan = JSON.parse(badan); } catch { return kirim(400, 'Bukan JSON', 'text/plain'); }
      inti.terimaWebhook(muatan); // disimpan dulu, baru dijawab, jadi tidak ada kabar yang hilang
      kirim(200, 'OK', 'text/plain');
      inti.sentak().catch(console.error);
      return;
    }
    if (jalur.startsWith('/api/')) {
      let b = {};
      if (req.method !== 'GET') {
        const asal = req.headers.origin;
        const tuanRumah = [req.headers.host, req.headers['x-forwarded-host']];
        if (asal && !tuanRumah.includes(URL.canParse(asal) ? new URL(asal).host : '')) throw new Tolak(403, 'Asal permintaan tidak dikenal');
        if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Tolak(415, 'Harus JSON');
        try { b = JSON.parse((await bacaBadan(req, 1e5)).toString() || '{}') ?? {}; } catch (e) { throw e instanceof Tolak ? e : new Tolak(400, 'JSON rusak'); }
      }
      if (jalur === '/api/masuk' && req.method === 'POST') return kirim(200, masuk(req, res, b));
      if (!sudahMasuk(req)) throw new Tolak(401, 'Masuk dulu');
      if (jalur === '/api/keluar' && req.method === 'POST') {
        db.ubah('DELETE FROM sesi WHERE hash = ?', sidikSesi(kue(req))); tulisKue(req, res, '', 0);
        return kirim(200, { ok: true });
      }
      return kirim(200, await api(req.method, jalur, b));
    }
    if (HALAMAN[jalur] && ['GET', 'HEAD'].includes(req.method)) return kirim(200, fs.readFileSync(path.join(PUBLIK, HALAMAN[jalur][0])), HALAMAN[jalur][1]);
    throw new Tolak(404, 'Tidak ditemukan');
  }

  const server = http.createServer((req, res) => {
    layani(req, res).catch((e) => {
      if (!(e instanceof Tolak)) console.error(e);
      if (res.headersSent) return res.end();
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ galat: e.status ? e.message : 'Ada galat di aplikasi. Lihat tab Log di Rils.' }));
    });
  });
  return { server, inti, token, kurang };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.env.DATA_DIR || './data';
  fs.mkdirSync(folder, { recursive: true });
  const db = bukaData(path.join(folder, 'auto-dm.db'));
  const { server, inti, kurang } = buatAplikasi({ env: process.env, db });
  const berkala = (f, ms) => setInterval(() => f().catch((e) => console.error(e)), ms);
  server.listen(Number(process.env.PORT) || 3000, '0.0.0.0', () => {
    console.log(`Auto DM jalan di port ${server.address().port}`);
    if (kurang.length) console.log(`Env yang belum diisi: ${kurang.join(', ')}`);
    inti.rawat().catch(console.error);
  });
  berkala(inti.sentak, 15e3);
  berkala(inti.cekBerkala, 120e3);
  berkala(inti.rawat, 10 * 60e3);
  process.on('SIGTERM', () => { server.close(); setTimeout(() => process.exit(0), 5000).unref(); inti.sentak().finally(() => process.exit(0)); });
}

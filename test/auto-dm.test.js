import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { bukaData } from '../src/simpan.js';
import { buatAplikasi } from '../src/server.js';
import { tiruanGraph } from './tiruan.js';

const RAHASIA = 'rahasia-uji', SANDI = 'sandi-uji-panjang';
const JAM = 3600e3;

async function siapkan(t, { env = {}, aturan = {}, hidup = true, db = bukaData(':memory:') } = {}) {
  const g = await tiruanGraph();
  const w = { n: 1_800_000_000_000 };
  const envUji = { IG_TOKEN: 'token-lama', IG_APP_SECRET: RAHASIA, WEBHOOK_KODE: 'kode-uji', ADMIN_SANDI: SANDI, GRAPH_DASAR: g.dasar, ...env };
  const { server, inti, token } = buatAplikasi({ env: envUji, db, jam: () => w.n });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const dasar = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.closeAllConnections(); server.close(); g.tutup(); });
  let kue = '';
  const api = async (metode, jalur, isi, kepala = {}) => {
    const r = await fetch(dasar + jalur, { method: metode, headers: { 'Content-Type': 'application/json', Cookie: kue, ...kepala }, body: metode === 'GET' ? undefined : JSON.stringify(isi || {}) });
    if (r.headers.get('set-cookie')) kue = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, isi: await r.json(), kepala: r.headers };
  };
  await inti.kenaliAkun();
  const buatAturan = (a = {}) => api('POST', '/api/aturan', { nama: 'E-book', kata_kunci: 'link, mau', teks_dm: 'Balas MAU ya', wajib_follow: true, teks_follow: 'Follow dulu, lalu balas sudah', teks_link: 'Ini linknya:', link: 'https://contoh.id/ebook', aktif: true, ...a });
  await api('POST', '/api/masuk', { sandi: SANDI });
  if (aturan) assert.equal((await buatAturan(aturan)).status, 200);
  if (hidup) await api('POST', '/api/saklar', { hidup: true });
  w.n += 60e3;
  const webhook = async (entry, { tanda, tunggu = true } = {}) => {
    const badan = JSON.stringify({ object: 'instagram', entry: [entry] });
    const r = await fetch(`${dasar}/webhook`, { method: 'POST', body: badan, headers: { 'X-Hub-Signature-256': tanda ?? `sha256=${crypto.createHmac('sha256', RAHASIA).update(badan).digest('hex')}` } });
    await r.text(); if (tunggu) await inti.sentak(); return r.status;
  };
  const komentar = (id, x = {}, o) => webhook({ id: 'ig9', time: Math.floor(w.n / 1000), changes: [{ field: 'comments', value: { id, from: { id: 'u1', username: 'budi' }, text: 'Mau LINK dong!', media: { id: '111' }, ...x } }] }, o);
  const pesan = (teks, x = {}, o) => webhook({ id: 'ig9', time: w.n, messaging: [{ sender: { id: 'u1' }, recipient: { id: 'ig9' }, timestamp: w.n, message: { mid: `mid${w.n}`, text: teks }, ...x }] }, o);
  return { g, w, db, inti, token, api, dasar, buatAturan, webhook, komentar, pesan, maju: (ms) => { w.n += ms; } };
}

test('alur penuh: komentar, balas, belum follow, sudah follow, link', async (t) => {
  const s = await siapkan(t, { aturan: { balasan_publik: 'Cek DM ya' } });
  await s.komentar('c1');
  assert.deepEqual(s.g.kirim('pribadi').map((p) => p.isi), [{ recipient: { comment_id: 'c1' }, message: { text: 'Balas MAU ya' } }]);
  assert.equal(s.g.kirim('publik')[0].isi.message, 'Cek DM ya');
  assert.equal(s.g.kirim('pesan').length, 0, 'tidak ada pesan kedua sebelum dibalas');

  s.maju(10e3); await s.pesan('mau');
  assert.match(s.g.kirim('pesan')[0].isi.message.text, /^Follow dulu/);
  assert.equal(s.g.kirim('pesan')[0].isi.message.quick_replies[0].title, 'Sudah follow');

  s.maju(10e3); await s.pesan('sudah');
  assert.match(s.g.kirim('pesan')[1].isi.message.text, /belum terbaca/);
  assert.ok(!s.g.kirim('pesan').some((p) => p.isi.message.text.includes('contoh.id')), 'link tidak bocor sebelum follow');

  s.g.follow.u1 = true; s.maju(10e3); await s.pesan('sudah');
  assert.equal(s.g.kirim('pesan')[2].isi.message.text, 'Ini linknya:\nhttps://contoh.id/ebook');
  s.maju(10e3); await s.pesan('makasih');
  assert.equal(s.g.kirim('pesan').length, 3, 'sesudah selesai bot diam');
});

test('sudah follow sejak awal langsung dapat link; tanpa syarat follow tidak mengecek profil', async (t) => {
  const s = await siapkan(t); s.g.follow.u1 = true;
  await s.komentar('c1'); s.maju(9e3); await s.pesan('mau');
  assert.match(s.g.kirim('pesan')[0].isi.message.text, /contoh\.id/);
  const b = await siapkan(t, { aturan: { wajib_follow: false } });
  await b.komentar('c1'); b.maju(9e3); await b.pesan('mau');
  assert.match(b.g.kirim('pesan')[0].isi.message.text, /contoh\.id/);
  assert.equal(b.g.kirim('/u1').length, 0);
});

test('obrolan biasa sesudah diminta follow tidak dijawab bot', async (t) => {
  const s = await siapkan(t);
  await s.komentar('c1'); s.maju(9e3); await s.pesan('mau'); s.maju(9e3); await s.pesan('kak jualan apa?');
  assert.equal(s.g.kirim('pesan').length, 1);
});

test('webhook komentar yang sama berkali-kali dan bersamaan hanya satu DM', async (t) => {
  const s = await siapkan(t);
  await Promise.all(Array.from({ length: 12 }, () => s.komentar('c1')));
  s.maju(2 * JAM); await s.komentar('c1');
  assert.equal(s.g.kirim('pribadi').length, 1);
});

test('webhook pesan yang sama berkali-kali hanya satu link', async (t) => {
  const s = await siapkan(t); s.g.follow.u1 = true;
  await s.komentar('c1'); s.maju(9e3);
  await Promise.all(Array.from({ length: 12 }, () => s.pesan('mau')));
  assert.equal(s.g.kirim('pesan').length, 1);
});

test('webhook pesan ulang tidak membuat permintaan follow dobel, walau datang terlambat', async (t) => {
  const s = await siapkan(t);
  await s.komentar('c1'); s.maju(9e3);
  const lama = s.w.n; await s.pesan('ok'); await s.pesan('ok');
  assert.equal(s.g.kirim('pesan').length, 1);
  s.maju(JAM); await s.pesan('ok', { timestamp: lama });
  assert.equal(s.g.kirim('pesan').length, 1);
});

test('komentar yang keburu diambil proses lain tidak dikirim lagi', async (t) => {
  const s = await siapkan(t);
  // Meniru proses lain yang mengambil komentar tepat di antara "baca antrean" dan "klaim".
  const db = { ...s.db, satu: (sql, ...a) => {
    const r = s.db.satu(sql, ...a);
    if (r && sql.includes("WHERE status = 'antre'") && sql.startsWith('SELECT *')) s.db.ubah("UPDATE komentar SET status = 'mengirim', mulai_pada = ? WHERE id = ?", s.w.n, r.id);
    return r;
  } };
  const b = buatAplikasi({ env: { IG_TOKEN: 'token-lama', IG_APP_SECRET: RAHASIA, GRAPH_DASAR: s.g.dasar }, db, jam: () => s.w.n });
  b.inti.terimaKomentar({ id: 'c1', media: ['111'], dariId: 'u1', username: 'budi', teks: 'link', waktu: s.w.n });
  await b.inti.sentak();
  assert.equal(s.g.kirim('pribadi').length, 0);
  s.maju(3 * 60e3); await b.inti.rawat();
  assert.equal(s.db.satu('SELECT status FROM komentar').status, 'tidak_pasti', 'klaim yang ditinggal mati ditandai, tidak diulang');
});

test('orang yang sama komentar lagi dalam satu jam dilewati, sesudah itu dilayani', async (t) => {
  const s = await siapkan(t);
  await s.komentar('c1'); await s.komentar('c2');
  assert.equal(s.g.kirim('pribadi').length, 1);
  s.maju(1.1 * JAM); await s.komentar('c3');
  assert.equal(s.g.kirim('pribadi').length, 2);
});

test('dua proses berbagi data tidak mengirim dobel (saat rilis berganti)', async (t) => {
  const s = await siapkan(t);
  const kedua = buatAplikasi({ env: { IG_TOKEN: 'token-lama', IG_APP_SECRET: RAHASIA, GRAPH_DASAR: s.g.dasar }, db: s.db, jam: () => s.w.n });
  s.inti.terimaKomentar({ id: 'c1', media: ['111'], dariId: 'u1', username: 'budi', teks: 'link', waktu: s.w.n });
  await Promise.all([s.inti.sentak(), kedua.inti.sentak()]);
  assert.equal(s.g.kirim('pribadi').length, 1);
});

test('yang tidak boleh memicu DM', async (t) => {
  const s = await siapkan(t);
  await s.komentar('a', { text: 'keren linknya' });
  await s.komentar('b', { from: { id: 'ig9', username: 'pemilik' } });
  await s.komentar('c', { from: { id: 'x', username: 'pemilik' } });
  await s.komentar('d', { parent_id: 'z' });
  s.w.n -= JAM; await s.komentar('e'); s.w.n += JAM; // ditulis sebelum dinyalakan
  await s.pesan('halo'); // orang yang tidak pernah berkomentar
  await s.api('POST', '/api/saklar', { hidup: false }); await s.komentar('f');
  assert.equal(s.g.kirim('pribadi').length + s.g.kirim('pesan').length, 0);
});

test('aturan khusus post menang atas aturan semua post', async (t) => {
  const s = await siapkan(t);
  await s.buatAturan({ nama: 'Khusus', media_id: '222', teks_dm: 'DM khusus' });
  await s.komentar('c1', { media: { id: '222' } });
  await s.komentar('c2', { media: { id: '333' }, from: { id: 'u2', username: 'ani' } });
  assert.deepEqual(s.g.kirim('pribadi').map((p) => p.isi.message.text), ['DM khusus', 'Balas MAU ya']);
});

test('galat sementara dicoba lagi, tanpa dobel', async (t) => {
  const s = await siapkan(t);
  s.g.gagal.push({ jenis: 'pribadi', status: 429, galat: { message: 'limit', code: 4 } });
  await s.komentar('c1'); assert.equal(s.db.satu('SELECT status FROM komentar').status, 'antre');
  s.maju(31e3); await s.inti.sentak(); await s.inti.sentak();
  assert.equal(s.g.kirim('pribadi').length, 2);
  assert.equal(s.db.satu('SELECT status FROM komentar').status, 'terkirim');
});

test('sambungan putus: tidak diulang otomatis, bisa diulang dari panel, balasannya tetap dilayani', async (t) => {
  const s = await siapkan(t); s.g.follow.u1 = true;
  s.g.gagal.push({ jenis: 'pribadi', putus: true });
  await s.komentar('c1'); s.maju(JAM); await s.inti.sentak();
  assert.equal(s.g.kirim('pribadi').length, 1);
  assert.equal(s.db.satu('SELECT status FROM komentar').status, 'tidak_pasti');
  await s.pesan('mau'); assert.match(s.g.kirim('pesan')[0].isi.message.text, /contoh\.id/);
  assert.equal((await s.api('POST', '/api/komentar/c1/ulang')).status, 200); await s.inti.sentak();
  assert.equal(s.g.kirim('pribadi').length, 2);
});

test('token kedaluwarsa: berhenti, antrean aman, lanjut sesudah token diganti', async (t) => {
  const s = await siapkan(t); s.g.tokenSah = 'token-ganti';
  await s.komentar('c1'); await s.komentar('c2', { from: { id: 'u2', username: 'ani' } });
  assert.equal(s.g.kirim('pribadi').length, 1, 'berhenti sesudah penolakan pertama');
  assert.equal((await s.api('GET', '/api/keadaan')).isi.token_sehat, false);
  assert.equal(s.db.satu("SELECT COUNT(*) AS n FROM komentar WHERE status = 'antre'").n, 2);
  const b = buatAplikasi({ env: { IG_TOKEN: 'token-ganti', IG_APP_SECRET: RAHASIA, GRAPH_DASAR: s.g.dasar }, db: s.db, jam: () => s.w.n });
  await b.inti.sentak();
  assert.equal(s.db.satu("SELECT COUNT(*) AS n FROM komentar WHERE status = 'terkirim'").n, 2);
});

test('token kedaluwarsa saat mengirim link: balasan orangnya tidak hilang', async (t) => {
  const s = await siapkan(t); s.g.follow.u1 = true;
  await s.komentar('c1'); s.maju(9e3); s.g.tokenSah = 'token-ganti'; await s.pesan('mau');
  const b = buatAplikasi({ env: { IG_TOKEN: 'token-ganti', IG_APP_SECRET: RAHASIA, GRAPH_DASAR: s.g.dasar }, db: s.db, jam: () => s.w.n });
  await b.inti.sentak();
  assert.equal(s.g.kirim('pesan').filter((p) => p.token === 'token-ganti').length, 1);
});

test('token diperpanjang otomatis, disimpan tersandi, dan token baru dari Env menang', async (t) => {
  const s = await siapkan(t);
  await s.inti.rawat(); assert.equal(s.g.kirim('/refresh_access_token').length, 0, 'belum 24 jam');
  s.maju(26 * JAM); await s.inti.rawat();
  assert.equal(s.token.ambil(), 'token-baru');
  assert.ok(!JSON.stringify(s.db.semua('SELECT * FROM setelan')).includes('token-baru'));
  await s.inti.rawat(); assert.equal(s.g.kirim('/refresh_access_token').length, 1);
  const b = buatAplikasi({ env: { IG_TOKEN: 'token-manual', IG_APP_SECRET: RAHASIA }, db: s.db, jam: () => s.w.n });
  assert.equal(b.token.ambil(), 'token-manual');
});

test('tanda tangan webhook dan hub.challenge', async (t) => {
  const s = await siapkan(t);
  assert.equal(await s.komentar('c1', {}, { tanda: `sha256=${'0'.repeat(64)}` }), 401);
  assert.equal(await s.komentar('c1', {}, { tanda: '' }), 401);
  assert.equal(s.g.kirim('pribadi').length, 0);
  assert.equal(await s.komentar('c1'), 200);
  const cek = (kode) => fetch(`${s.dasar}/webhook?hub.mode=subscribe&hub.verify_token=${kode}&hub.challenge=1158201444`);
  const benar = await cek('kode-uji'); assert.equal(benar.status, 200); assert.equal(await benar.text(), '1158201444');
  assert.equal((await cek('salah')).status, 403);
  const kosong = await siapkan(t, { env: { IG_APP_SECRET: '', WEBHOOK_KODE: '' } });
  assert.equal(await kosong.komentar('c1'), 401, 'tanpa app secret semua kabar ditolak');
  assert.equal((await fetch(`${kosong.dasar}/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=1`)).status, 403);
});

test('cadangan cek berkala: alur penuh tanpa webhook, tidak dobel kalau webhook ikut masuk', async (t) => {
  const s = await siapkan(t); s.g.follow.u1 = true;
  const iso = () => new Date(s.w.n).toISOString();
  s.g.komentar['111'] = [{ id: 'c1', text: 'mau', timestamp: iso(), username: 'budi' }, { id: 'c0', text: 'mau', timestamp: new Date(s.w.n - 48 * JAM).toISOString(), username: 'ani' }];
  await s.inti.cekBerkala(); await s.inti.cekBerkala(); await s.komentar('c1');
  assert.deepEqual(s.g.kirim('pribadi').map((p) => p.isi.recipient.comment_id), ['c1'], 'komentar lama tidak dikirimi');
  s.maju(9e3);
  s.g.percakapan = [{ messages: { data: [{ id: 'p2', created_time: iso(), from: { id: 'u1' }, message: 'mau' }, { id: 'p1', created_time: new Date(s.w.n - 9e3).toISOString(), from: { id: 'ig9' }, message: 'Balas MAU ya' }] } }];
  await s.inti.cekBerkala(); await s.inti.cekBerkala(); await s.pesan('mau');
  assert.equal(s.g.kirim('pesan').length, 1);
});

test('lewat 24 jam dan batas 700 per jam dipatuhi', async (t) => {
  const s = await siapkan(t); s.g.follow.u1 = true;
  await s.komentar('c1'); s.maju(9e3);
  s.g.gagal.push({ jenis: '/u1', status: 500, galat: { message: 'x', code: 2, is_transient: true } });
  await s.pesan('mau'); s.maju(25 * JAM); await s.inti.sentak();
  assert.equal(s.g.kirim('pesan').length, 0);
  for (let i = 0; i < 700; i++) s.db.ubah("INSERT INTO komentar (id, ditulis_pada, status, dikirim_pada) VALUES (?, 0, 'terkirim', ?)", `x${i}`, s.w.n);
  await s.komentar('c2', { from: { id: 'u5', username: 'eka' } });
  assert.equal(s.g.kirim('pribadi').length, 1);
  s.maju(JAM + 1000); await s.inti.sentak(); assert.equal(s.g.kirim('pribadi').length, 2);
});

test('panel terkunci: login, sesi, batas tebakan, asal permintaan', async (t) => {
  const s = await siapkan(t);
  for (const j of ['/api/keadaan', '/api/aturan', '/api/catatan', '/api/media']) assert.equal((await fetch(s.dasar + j)).status, 401, j);
  assert.equal((await fetch(`${s.dasar}/api/saklar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"hidup":true}' })).status, 401);
  assert.equal((await s.api('POST', '/api/saklar', { hidup: false }, { Origin: 'https://jahat.id' })).status, 403);
  const masuk = await s.api('POST', '/api/masuk', { sandi: SANDI });
  assert.match(masuk.kepala.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  await s.api('POST', '/api/keluar'); assert.equal((await s.api('GET', '/api/keadaan')).status, 401);
  for (let i = 0; i < 8; i++) assert.equal((await s.api('POST', '/api/masuk', { sandi: 'x' })).status, 401);
  assert.equal((await s.api('POST', '/api/masuk', { sandi: SANDI })).status, 429);
  const pendek = await siapkan(t, { env: { ADMIN_SANDI: '' }, aturan: null, hidup: false });
  assert.equal((await pendek.api('POST', '/api/masuk', { sandi: '' })).status, 503);
});

test('rahasia tidak pernah keluar lewat panel, dan isian aturan diperiksa', async (t) => {
  const s = await siapkan(t); await s.komentar('c1');
  let semua = ''; for (const j of ['keadaan', 'aturan', 'catatan', 'media']) semua += JSON.stringify((await s.api('GET', `/api/${j}`)).isi);
  for (const r of ['token-lama', RAHASIA, SANDI]) assert.ok(!semua.includes(r));
  for (const a of [{ link: 'javascript:alert(1)' }, { kata_kunci: ' , ' }, { teks_dm: 'x'.repeat(1001) }, { teks_follow: '' }]) assert.equal((await s.buatAturan(a)).status, 400);
});

test('mengaktifkan ulang aturan tidak mengirimi komentar lama; data orang bisa dihapus', async (t) => {
  const s = await siapkan(t);
  const a = (await s.api('GET', '/api/aturan')).isi[0];
  await s.api('PUT', `/api/aturan/${a.id}`, { ...a, aktif: false });
  s.g.komentar['111'] = [{ id: 'c9', text: 'link', timestamp: new Date(s.w.n).toISOString(), username: 'budi' }];
  s.maju(JAM); await s.api('PUT', `/api/aturan/${a.id}`, { ...a, aktif: true });
  await s.inti.cekBerkala(); assert.equal(s.g.kirim('pribadi').length, 0);
  s.maju(5e3); await s.komentar('c10');
  assert.equal((await s.api('POST', '/api/hapus-orang', { username: '@Budi' })).status, 200);
  assert.ok(!JSON.stringify([s.db.semua('SELECT * FROM orang'), s.db.semua('SELECT * FROM komentar'), s.db.semua('SELECT * FROM catatan')]).includes('budi'));
  s.maju(2 * JAM); await s.komentar('c10'); assert.equal(s.g.kirim('pribadi').length, 1);
});

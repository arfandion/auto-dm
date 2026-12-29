// Aturan main auto DM. Tidak tahu apa-apa soal HTTP server, supaya bisa dipindah
// ke tempat lain (misalnya Fungsi Rils) tanpa menulis ulang.
const DETIK = 1000, MENIT = 60 * DETIK, JAM = 60 * MENIT, HARI = 24 * JAM;
const BATAS_PER_JAM = 700;        // batas Meta 750 private reply per jam
const MAKS_COBA = 5;
const TOMBOL_SUDAH = 'Sudah follow';
const KLAIM_BASI = 2 * MENIT;

export const rapikan = (s) => String(s || '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const pecahKata = (s) => [...new Set(String(s || '').split(/[,\n]/).map(rapikan).filter(Boolean))];
const cocok = (teks, kataKunci) => { const t = ` ${rapikan(teks)} `; return pecahKata(kataKunci).some((k) => t.includes(` ${k} `)); };
const keMs = (t) => { const n = Number(t) || 0; return n < 1e12 ? n * 1000 : n; };
const keDetik = (ms) => Math.floor(ms / DETIK) * DETIK;
const mundur = (n) => Math.min(30 * DETIK * 2 ** n, 30 * MENIT);

export function buatInti({ db, graph, token, jam = Date.now }) {
  const hidup = () => db.baca('hidup') === '1';
  const catat = (jenis, ok, username, isi, komentarId = null) =>
    db.ubah('INSERT INTO catatan (waktu, jenis, ok, username, isi, komentar_id) VALUES (?,?,?,?,?,?)', jam(), jenis, ok ? 1 : 0, username ?? null, isi ?? null, komentarId);

  function tokenMati(e) {
    if (token.sehat()) catat('token', false, null, `Token Instagram ditolak. Pengiriman berhenti sampai token diganti. ${e.message}`);
    token.tandaiMati();
  }

  // ---------- menerima ----------
  function pilihAturan(teks, media) {
    return db.semua('SELECT * FROM aturan WHERE aktif = 1 ORDER BY media_id IS NULL, id')
      .find((a) => (!a.media_id || media.includes(a.media_id)) && cocok(teks, a.kata_kunci));
  }

  function terimaKomentar({ id, media = [], dariId, username, teks, waktu, indukId }) {
    if (!id || !hidup() || indukId) return false; // balasan di dalam komentar tidak diproses
    if (dariId && [db.baca('akun_id'), db.baca('akun_id_lain')].includes(String(dariId))) return false;
    if (username && username === db.baca('akun_username')) return false;
    if (db.satu('SELECT 1 FROM komentar WHERE id = ?', id)) return false;
    const a = pilihAturan(teks, media.filter(Boolean).map(String));
    if (!a) return false;
    // Komentar lama, dari sebelum dinyalakan, tidak ikut dikirimi.
    if (waktu < keDetik(Math.max(a.aktif_sejak, Number(db.baca('hidup_sejak') || 0)))) return false;

    if (jam() - waktu > 7 * HARI) return false;

    const kembar = db.satu(`SELECT 1 FROM komentar WHERE aturan_id = ? AND ditulis_pada > ? AND status IN ('antre','mengirim','terkirim','tidak_pasti')
      AND ((dari_id IS NOT NULL AND dari_id = ?) OR (username IS NOT NULL AND username = ?))`, a.id, waktu - JAM, dariId ?? null, username ?? null);
    const baru = db.ubah('INSERT OR IGNORE INTO komentar (id, aturan_id, dari_id, username, teks, ditulis_pada, status) VALUES (?,?,?,?,?,?,?)',
      id, a.id, dariId ?? null, username ?? null, String(teks || '').slice(0, 500), waktu, kembar ? 'dilewati' : 'antre');
    if (baru && kembar) catat('komentar', true, username, 'Dilewati: orang ini sudah dikirimi DM aturan yang sama dalam 1 jam terakhir', id);
    return !!baru && !kembar;
  }

  function terimaPesan({ igsid, teks = '', waktu }) {
    if (!igsid || !hidup()) return false;
    if (!db.satu("SELECT 1 FROM percakapan WHERE igsid = ? AND status <> 'selesai'", igsid)) return false;
    // Webhook ulang dan hasil cek berkala tersaring di sini: pesan yang sama atau lebih lama diabaikan.
    const t = keDetik(waktu);
    return db.ubah(`UPDATE orang SET teks = CASE WHEN perlu_cek = 1 THEN teks || ' ' || ? ELSE ? END,
      terakhir = ?, perlu_cek = 1, percobaan = 0, ulang_pada = 0 WHERE igsid = ? AND terakhir < ?`, String(teks).slice(0, 500), String(teks).slice(0, 500), t, igsid, t) === 1;
  }

  function terimaWebhook(muatan) {
    if (muatan?.object !== 'instagram') return;
    for (const e of muatan.entry || []) {
      for (const c of e.changes || []) {
        if (c.field !== 'comments' || !c.value) continue;
        db.tulis('webhook_komentar_pada', jam());
        const v = c.value;
        terimaKomentar({
          id: v.id || v.comment_id, media: [v.media?.id, v.media?.original_media_id], dariId: v.from?.id,
          username: v.from?.username, teks: v.text, waktu: keMs(e.time) || jam(), indukId: v.parent_id,
        });
      }
      for (const m of e.messaging || []) {
        if (!m.message || m.message.is_echo || m.message.is_deleted) continue;
        db.tulis('webhook_pesan_pada', jam());
        terimaPesan({ igsid: m.sender?.id, teks: m.message.text, waktu: keMs(m.timestamp) || jam() });
      }
    }
  }

  // ---------- mengirim ----------
  function mulaiPercakapan(igsid, k, a) {
    const t = keDetik(jam()) - 5 * DETIK;
    db.ubah(`INSERT INTO orang (igsid, username, terakhir) VALUES (?,?,?) ON CONFLICT(igsid) DO UPDATE SET
      terakhir = MAX(terakhir, excluded.terakhir), username = COALESCE(excluded.username, username)`, igsid, k.username, t);
    db.ubah(`INSERT INTO percakapan VALUES (?,?,'menunggu_balasan',?) ON CONFLICT DO UPDATE SET status = 'menunggu_balasan', diubah_pada = excluded.diubah_pada`, igsid, a.id, jam());
  }

  async function prosesKomentar() {
    const n = jam();
    if (db.satu('SELECT COUNT(*) AS n FROM komentar WHERE dikirim_pada > ?', n - JAM).n >= BATAS_PER_JAM) return false;
    const k = db.satu("SELECT * FROM komentar WHERE status = 'antre' AND ulang_pada <= ? ORDER BY ditulis_pada LIMIT 1", n);
    if (!k) return false;
    // Klaim dulu. Kalau proses lain sudah mengambilnya, perubahan ini nol baris.
    if (!db.ubah("UPDATE komentar SET status = 'mengirim', mulai_pada = ? WHERE id = ? AND status = 'antre'", n, k.id)) return true;
    const akhiri = (status, ket) => db.ubah('UPDATE komentar SET status = ?, ket = ? WHERE id = ?', status, ket ?? null, k.id);
    const a = k.aturan_id && db.satu('SELECT * FROM aturan WHERE id = ?', k.aturan_id);
    if (!a) { akhiri('dilewati', 'Aturannya sudah dihapus'); return true; }
    if (n - k.ditulis_pada > 7 * HARI) {
      akhiri('gagal', 'Lewat 7 hari');
      catat('dm', false, k.username, 'Komentar sudah lewat 7 hari, Instagram tidak mengizinkan DM', k.id);
      return true;
    }

    let hasil;
    try {
      hasil = await graph.balasPribadi(k.id, a.teks_dm);
    } catch (e) {
      if (e.jenis === 'token') { akhiri('antre'); tokenMati(e); return false; }
      if (e.jenis === 'sementara' && k.percobaan + 1 < MAKS_COBA) {
        db.ubah("UPDATE komentar SET status = 'antre', percobaan = percobaan + 1, ulang_pada = ?, ket = ? WHERE id = ?", jam() + mundur(k.percobaan), e.message, k.id);
        return true;
      }
      const ragu = e.jenis !== 'sementara' && e.jenis !== 'tetap';
      akhiri(ragu ? 'tidak_pasti' : 'gagal', e.message);
      if (ragu && k.dari_id) mulaiPercakapan(k.dari_id, k, a); // DM mungkin sampai, jadi balasannya tetap dilayani
      catat('dm', false, k.username, `${ragu ? 'Tidak pasti terkirim, tidak diulang otomatis. ' : ''}${e.message}`, k.id);
      return true;
    }
    db.ubah("UPDATE komentar SET status = 'terkirim', dikirim_pada = ?, ket = NULL WHERE id = ?", jam(), k.id);
    const igsid = hasil.recipient_id || k.dari_id;
    if (igsid) mulaiPercakapan(String(igsid), k, a);
    catat('dm', true, k.username, `DM pertama terkirim (aturan "${a.nama}")`, k.id);

    if (a.balasan_publik) {
      try { await graph.balasPublik(k.id, a.balasan_publik); }
      catch (e) { catat('balasan_publik', false, k.username, e.message); if (e.jenis === 'token') tokenMati(e); }
    }
    return true;
  }

  async function prosesOrang() {
    const n = jam();
    const o = db.satu('SELECT * FROM orang WHERE perlu_cek = 1 AND ulang_pada <= ? ORDER BY terakhir LIMIT 1', n);
    if (!o) return false;
    if (!db.ubah('UPDATE orang SET perlu_cek = 2, mulai_pada = ? WHERE igsid = ? AND perlu_cek = 1', n, o.igsid)) return true;
    const lepas = () => db.ubah('UPDATE orang SET perlu_cek = 0 WHERE igsid = ? AND perlu_cek = 2', o.igsid);
    let nama = o.username;
    if (n - o.terakhir > 24 * JAM - 10 * MENIT) {
      lepas();
      catat('link', false, nama, 'Sudah lewat 24 jam sejak orangnya membalas. Bot bisa menjawab lagi kalau ia mengirim pesan baru.');
      return true;
    }
    const tunggu = db.semua(`SELECT a.*, p.status AS status FROM percakapan p JOIN aturan a ON a.id = p.aturan_id
      WHERE p.igsid = ? AND p.status <> 'selesai' ORDER BY p.diubah_pada`, o.igsid);
    const ubah = (a, status) => db.ubah('UPDATE percakapan SET status = ?, diubah_pada = ? WHERE igsid = ? AND aturan_id = ?', status, jam(), o.igsid, a.id);
    try {
      let follow = false;
      if (tunggu.some((a) => a.wajib_follow)) {
        const p = await graph.profil(o.igsid);
        if (p.username) { nama = p.username; db.ubah('UPDATE orang SET username = ? WHERE igsid = ?', nama, o.igsid); }
        if (typeof p.is_user_follow_business !== 'boolean') throw Object.assign(new Error('Instagram tidak memberi tahu status follow orang ini'), { jenis: 'tetap' });
        follow = p.is_user_follow_business;
      }
      for (const a of tunggu.filter((x) => !x.wajib_follow || follow)) {
        await graph.kirimPesan(o.igsid, `${a.teks_link}\n${a.link}`.trim());
        ubah(a, 'selesai');
        catat('link', true, nama, `Link terkirim (aturan "${a.nama}")`);
      }
      const belum = follow ? [] : tunggu.filter((x) => x.wajib_follow);
      if (belum.length) {
        const sudahDiminta = belum.every((a) => a.status === 'menunggu_follow');
        // Sesudah diminta follow, obrolan biasa tidak dijawab bot supaya orangnya tidak terganggu.
        if (!sudahDiminta || /\b(su?dah|dah|udah|udh|sdh|done|follow\w*|ok|oke)\b/i.test(o.teks)) {
          const awal = sudahDiminta ? 'Follow-nya belum terbaca. ' : '';
          await graph.kirimPesan(o.igsid, awal + belum.at(-1).teks_follow, [TOMBOL_SUDAH]);
          belum.forEach((a) => ubah(a, 'menunggu_follow'));
          catat('minta_follow', true, nama, sudahDiminta ? 'Belum follow, diminta lagi' : 'Belum follow, diminta follow dulu');
        }
      }
      lepas();
    } catch (e) {
      const ulang = e.jenis === 'token' || (e.jenis === 'sementara' && o.percobaan + 1 < MAKS_COBA);
      if (ulang) {
        const tambah = e.jenis === 'token' ? 0 : 1;
        db.ubah('UPDATE orang SET perlu_cek = 1, percobaan = percobaan + ?, ulang_pada = ? WHERE igsid = ? AND perlu_cek = 2', tambah, tambah ? jam() + mundur(o.percobaan) : 0, o.igsid);
        if (e.jenis === 'token') { tokenMati(e); return false; }
        return true;
      }
      lepas();
      if (!e.jenis) console.error(e);
      catat('link', false, nama, `${e.message}. Bot mencoba lagi kalau orangnya mengirim pesan baru.`);
    }
    return true;
  }

  let berjalan = null, ulangi = false;
  // Satu antrean untuk seluruh pengiriman, jadi dua kabar bersamaan tidak saling salip.
  function sentak() {
    ulangi = true;
    berjalan ||= (async () => {
      await null; // tanpa ini, antrean kosong selesai sebelum `berjalan` sempat terisi
      try {
        while (ulangi) {
          ulangi = false;
          while (hidup() && token.sehat() && ((await prosesOrang()) || (await prosesKomentar())));
        }
      } finally { berjalan = null; }
    })();
    return berjalan;
  }

  // ---------- cadangan: cek berkala ----------
  async function cekKomentar() {
    const aturan = db.semua('SELECT media_id FROM aturan WHERE aktif = 1');
    const media = new Set(aturan.map((a) => a.media_id).filter(Boolean));
    if (aturan.some((a) => !a.media_id)) for (const m of (await graph.daftarMedia(10)).data || []) media.add(m.id);
    for (const id of media) {
      let after, fields = 'id,text,timestamp,username,from,parent_id';
      for (let hal = 0; hal < 3; hal++) {
        let r;
        try { r = await graph.komentar(id, fields, after); }
        catch (e) {
          if (e.kode !== 100 || fields === 'id,text,timestamp') throw e;
          fields = 'id,text,timestamp'; // Instagram menolak kolom nama, ambil yang pokok saja
          r = await graph.komentar(id, fields, after);
        }
        for (const c of r.data || []) {
          terimaKomentar({ id: c.id, media: [id], dariId: c.from?.id, username: c.username || c.from?.username, teks: c.text, waktu: Date.parse(c.timestamp) || 0, indukId: c.parent_id });
        }
        after = r.paging?.cursors?.after;
        if (!r.paging?.next || !after) break;
      }
    }
  }

  async function cekPesan() {
    if (!db.satu("SELECT 1 FROM percakapan WHERE status <> 'selesai' AND diubah_pada > ?", jam() - 7 * HARI)) return;
    for (const p of (await graph.percakapan()).data || []) {
      const per = new Map();
      for (const m of p.messages?.data || []) if (m.from?.id) per.set(m.from.id, [...(per.get(m.from.id) || []), m]);
      for (const [igsid, daftar] of per) {
        const o = db.satu('SELECT terakhir FROM orang WHERE igsid = ?', igsid);
        const baru = o ? daftar.filter((m) => keDetik(Date.parse(m.created_time) || 0) > o.terakhir) : [];
        if (baru.length) terimaPesan({ igsid, teks: baru.map((m) => m.message || '').reverse().join(' '), waktu: Math.max(...baru.map((m) => Date.parse(m.created_time))) });
      }
    }
  }

  let sedangCek = false;
  async function cekBerkala() {
    if (sedangCek || !hidup() || !token.sehat()) return;
    sedangCek = true;
    const galat = [];
    try {
      for (const [nama, f] of [['komentar', cekKomentar], ['pesan', cekPesan]]) {
        try { await f(); } catch (e) {
          if (e.jenis === 'token') { tokenMati(e); return; }
          if (!e.jenis) console.error(e);
          galat.push(`${nama}: ${e.message}`);
        }
      }
      db.tulis('cek_pada', jam());
      db.tulis('cek_galat', galat.join(' | '));
    } finally { sedangCek = false; }
    await sentak();
  }

  async function rawat() {
    const n = jam();
    // Klaim yang ditinggal proses mati: tidak ketahuan terkirim atau belum, jadi tidak diulang otomatis.
    for (const k of db.semua("SELECT id, username FROM komentar WHERE status = 'mengirim' AND mulai_pada < ?", n - KLAIM_BASI)) {
      if (db.ubah("UPDATE komentar SET status = 'tidak_pasti' WHERE id = ? AND status = 'mengirim'", k.id)) catat('dm', false, k.username, 'Terputus saat mengirim. Tidak pasti terkirim, tidak diulang otomatis.', k.id);
    }
    db.ubah('UPDATE orang SET perlu_cek = 0 WHERE perlu_cek = 2 AND mulai_pada < ?', n - KLAIM_BASI);
    db.ubah('DELETE FROM catatan WHERE waktu < ?', n - 90 * HARI);
    db.ubah('DELETE FROM komentar WHERE ditulis_pada < ?', n - 90 * HARI);
    db.ubah('DELETE FROM percakapan WHERE diubah_pada < ?', n - 90 * HARI);
    db.ubah('DELETE FROM orang WHERE terakhir < ? AND igsid NOT IN (SELECT igsid FROM percakapan)', n - 90 * HARI);
    db.ubah('DELETE FROM sesi WHERE habis_pada < ?', n);
    if (token.sehat() && token.waktunyaPerpanjang()) {
      token.tunda(6 * JAM);
      try {
        const r = await graph.perpanjangToken();
        if (!r.access_token) throw new Error('Jawaban perpanjangan token kosong');
        token.simpan(r.access_token, Number(r.expires_in) || 60 * 86400);
        catat('token', true, null, 'Token Instagram diperpanjang otomatis');
      } catch (e) {
        if (e.jenis === 'token') tokenMati(e);
        else catat('token', false, null, `Perpanjangan token gagal, dicoba lagi 6 jam lagi. ${e.message}`);
      }
    }
    if (token.sehat() && !db.baca('akun_username')) await kenaliAkun().catch(() => {});
    await sentak();
  }

  async function kenaliAkun() {
    try {
      const a = await graph.akun();
      db.tulis('akun_id', a.user_id || a.id);
      db.tulis('akun_id_lain', a.id || '');
      db.tulis('akun_username', a.username || '');
      token.tandaiHidup();
      return a.username;
    } catch (e) { if (e.jenis === 'token') tokenMati(e); throw e; }
  }

  function ulangiKomentar(id) {
    const ada = db.ubah("UPDATE komentar SET status = 'antre', percobaan = 0, ulang_pada = 0 WHERE id = ? AND status IN ('gagal','tidak_pasti')", id);
    if (ada) sentak();
    return !!ada;
  }
  function aturSaklar(nyala) {
    if (nyala && !hidup()) db.tulis('hidup_sejak', jam());
    db.tulis('hidup', nyala ? '1' : '0');
    if (nyala) sentak();
  }

  return { hidup, terimaWebhook, terimaKomentar, terimaPesan, sentak, cekBerkala, rawat, kenaliAkun, ulangiKomentar, aturSaklar };
}

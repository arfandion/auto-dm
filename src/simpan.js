import { DatabaseSync } from 'node:sqlite';

export function bukaData(lokasi) {
  const db = new DatabaseSync(lokasi);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS setelan (kunci TEXT PRIMARY KEY, nilai TEXT);
    CREATE TABLE IF NOT EXISTS sesi (hash TEXT PRIMARY KEY, habis_pada INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS aturan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama TEXT NOT NULL,
      media_id TEXT,                 -- kosong berarti semua post
      media_ket TEXT,
      kata_kunci TEXT NOT NULL,      -- dipisah koma
      teks_dm TEXT NOT NULL,
      wajib_follow INTEGER NOT NULL DEFAULT 1,
      teks_follow TEXT NOT NULL,
      teks_link TEXT NOT NULL,
      link TEXT NOT NULL,
      balasan_publik TEXT NOT NULL DEFAULT '',
      aktif INTEGER NOT NULL DEFAULT 1,
      aktif_sejak INTEGER NOT NULL
    );
    -- Satu baris per komentar. Kunci utamanya yang mencegah kirim dobel.
    CREATE TABLE IF NOT EXISTS komentar (
      id TEXT PRIMARY KEY,
      aturan_id INTEGER REFERENCES aturan(id) ON DELETE SET NULL,
      dari_id TEXT, username TEXT, teks TEXT,
      ditulis_pada INTEGER NOT NULL,
      status TEXT NOT NULL,          -- antre, mengirim, terkirim, gagal, tidak_pasti, dilewati
      percobaan INTEGER NOT NULL DEFAULT 0,
      ulang_pada INTEGER NOT NULL DEFAULT 0,
      mulai_pada INTEGER,
      dikirim_pada INTEGER,
      ket TEXT
    );
    CREATE INDEX IF NOT EXISTS komentar_status ON komentar(status, ulang_pada);
    CREATE INDEX IF NOT EXISTS komentar_kirim ON komentar(dikirim_pada);
    CREATE TABLE IF NOT EXISTS orang (
      igsid TEXT PRIMARY KEY,
      username TEXT,
      terakhir INTEGER NOT NULL,     -- waktu pesan terakhir yang sudah diterima
      teks TEXT NOT NULL DEFAULT '',
      perlu_cek INTEGER NOT NULL DEFAULT 0, -- 0 tidak, 1 antre, 2 sedang diproses
      percobaan INTEGER NOT NULL DEFAULT 0,
      ulang_pada INTEGER NOT NULL DEFAULT 0,
      mulai_pada INTEGER
    );
    CREATE TABLE IF NOT EXISTS percakapan (
      igsid TEXT NOT NULL,
      aturan_id INTEGER NOT NULL REFERENCES aturan(id) ON DELETE CASCADE,
      status TEXT NOT NULL,          -- menunggu_balasan, menunggu_follow, selesai
      diubah_pada INTEGER NOT NULL,
      PRIMARY KEY (igsid, aturan_id)
    );
    CREATE TABLE IF NOT EXISTS catatan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      waktu INTEGER NOT NULL, jenis TEXT NOT NULL, ok INTEGER NOT NULL,
      username TEXT, isi TEXT, komentar_id TEXT
    );
  `);
  const siap = new Map();
  const st = (sql) => siap.get(sql) || siap.set(sql, db.prepare(sql)).get(sql);
  return {
    satu: (sql, ...a) => st(sql).get(...a),
    semua: (sql, ...a) => st(sql).all(...a),
    ubah: (sql, ...a) => Number(st(sql).run(...a).changes),
    sisip: (sql, ...a) => Number(st(sql).run(...a).lastInsertRowid),
    baca: (k) => st('SELECT nilai FROM setelan WHERE kunci = ?').get(k)?.nilai ?? null,
    tulis: (k, v) => st('INSERT INTO setelan VALUES (?, ?) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai').run(k, v === null ? null : String(v)),
    tutup: () => db.close(),
  };
}

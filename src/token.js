// Token awal diisi pemilik di Env. Hasil perpanjangan disimpan terenkripsi di
// folder data. Kalau pemilik mengganti token di Env, token baru itu yang dipakai.
import crypto from 'node:crypto';

const sidik = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);
const JAM = 3600e3;

export function buatToken({ db, tokenEnv, kunci, jam }) {
  const kunciAes = crypto.createHash('sha256').update(`auto-dm-token:${kunci || ''}`).digest();
  const asal = tokenEnv ? sidik(tokenEnv) : null;

  function sandikan(teks) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', kunciAes, iv);
    const isi = Buffer.concat([c.update(teks, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), isi]).toString('base64');
  }
  function buka(b64) {
    try {
      const b = Buffer.from(b64, 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', kunciAes, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    } catch { return null; }
  }

  if (asal && db.baca('token_asal') !== asal) {
    db.tulis('token_asal', asal);
    db.tulis('token_simpan', null);
    db.tulis('token_habis', null);
    // Meta mensyaratkan umur token minimal 24 jam sebelum bisa diperpanjang.
    db.tulis('token_perpanjang_pada', jam() + 25 * JAM);
  }

  const ambil = () => {
    if (!tokenEnv) return null;
    const simpan = db.baca('token_simpan');
    return (simpan && buka(simpan)) || tokenEnv;
  };

  return {
    ambil,
    sehat: () => { const t = ambil(); return !!t && db.baca('token_mati') !== sidik(t); },
    tandaiMati: () => { const t = ambil(); if (t) db.tulis('token_mati', sidik(t)); },
    tandaiHidup: () => db.tulis('token_mati', null),
    waktunyaPerpanjang: () => !!tokenEnv && jam() >= Number(db.baca('token_perpanjang_pada') || 0),
    tunda: (ms) => db.tulis('token_perpanjang_pada', jam() + ms),
    simpan: (baru, detik) => {
      db.tulis('token_simpan', sandikan(baru));
      db.tulis('token_habis', jam() + detik * 1000);
      db.tulis('token_perpanjang_pada', jam() + 7 * 24 * JAM);
    },
    habisPada: () => Number(db.baca('token_habis')) || null,
  };
}

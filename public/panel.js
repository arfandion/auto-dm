const $ = (s, a = document) => a.querySelector(s);
const buat = (tag, isi = {}, ...anak) => { const e = Object.assign(document.createElement(tag), isi); e.append(...anak.filter((x) => x != null && x !== false)); return e; };
const waktu = (n) => (n ? new Date(n).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : null);
let aturan = [], keadaan = {}, disunting = null, media = null;

async function panggil(metode, jalur, isi) {
  let r;
  try { r = await fetch(jalur, { method: metode, headers: isi || metode !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: metode === 'GET' ? undefined : JSON.stringify(isi || {}) }); }
  catch { throw new Error('Tidak tersambung. Periksa internet, lalu coba lagi.'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && jalur !== '/api/masuk') tampilMasuk();
  if (!r.ok) throw new Error(d.galat || 'Ada galat, coba lagi.');
  return d;
}
let jeda;
function kabar(t) { const k = $('#kabar'); k.textContent = t; k.hidden = false; clearTimeout(jeda); jeda = setTimeout(() => { k.hidden = true; }, 5000); }
async function tekan(tombol, f) { tombol.disabled = true; try { await f(); } catch (e) { kabar(e.message); } finally { tombol.disabled = false; } }

function tampilMasuk() { $('#dialog').close(); $('#layar-panel').hidden = true; $('#layar-masuk').hidden = false; $('#form-masuk input').focus(); }

function gambarKeadaan() {
  const k = keadaan, s = $('#saklar');
  s.setAttribute('aria-checked', k.hidup); s.setAttribute('aria-label', 'Auto DM'); $('span', s).textContent = k.hidup ? 'Hidup' : 'Mati';
  $('#akun').textContent = k.akun ? `@${k.akun}` : '';
  const p = k.kurang.length ? `Belum lengkap. Isi di tab Env Rils: ${k.kurang.join(', ')}.`
    : !k.token_sehat ? 'Token Instagram ditolak atau habis. Buat token baru di Meta, ganti IG_TOKEN di tab Env. Antrean aman dan lanjut sendiri sesudahnya.'
    : !k.hidup ? 'Auto DM sedang mati. Tidak ada DM yang dikirim.' : '';
  $('#peringatan').textContent = p; $('#peringatan').hidden = !p;
  $('#ringkas').textContent = `24 jam terakhir: ${k.dm_hari} DM pertama, ${k.link_hari} link terkirim. Antre: ${k.antre}.`;
  const baris = [
    ['Token', k.kurang.includes('IG_TOKEN') ? 'Belum diisi' : k.token_sehat ? (k.token_habis ? `Baik, berlaku sampai ${waktu(k.token_habis)} dan diperpanjang otomatis` : 'Terisi, diperpanjang otomatis') : 'Ditolak Instagram'],
    ['Webhook', k.webhook_verifikasi ? `Terdaftar di Meta ${waktu(k.webhook_verifikasi)}` : 'Belum didaftarkan di Meta'],
    ['Kabar komentar', waktu(k.webhook_komentar) || 'Belum pernah masuk. Komentar tetap dibaca lewat cek tiap 2 menit.'],
    ['Kabar pesan', waktu(k.webhook_pesan) || 'Belum pernah masuk. Balasan tetap dibaca lewat cek tiap 2 menit.'],
    ['Cek berkala', k.cek_pada ? waktu(k.cek_pada) + (k.cek_galat ? `. Galat: ${k.cek_galat}` : ', lancar') : 'Belum jalan'],
    k.webhook_ditolak && ['Kabar ditolak', `${waktu(k.webhook_ditolak)}. Kalau ini terjadi saat ada komentar, periksa IG_APP_SECRET.`],
  ].filter(Boolean);
  $('#keadaan').replaceChildren(...baris.flatMap(([a, b]) => [buat('dt', { textContent: a }), buat('dd', { textContent: b })]));
}
async function muatKeadaan() { keadaan = await panggil('GET', '/api/keadaan'); gambarKeadaan(); }

async function muatAturan() {
  aturan = await panggil('GET', '/api/aturan');
  $('#daftar-aturan').replaceChildren(...(aturan.length ? aturan.map((a) => buat('article', {},
    buat('h3', { textContent: a.nama }),
    buat('p', { textContent: `Kata kunci: ${a.kata_kunci}` }),
    buat('p', { className: 'redup', textContent: `${a.media_id ? `Post: ${a.media_ket || a.media_id}` : 'Semua post dan Reels'}. ${a.wajib_follow ? 'Wajib follow' : 'Tanpa syarat follow'}.` }),
    buat('p', { className: 'redup', textContent: a.link }),
    buat('div', { className: 'baris' },
      buat('button', { textContent: 'Ubah', onclick: () => bukaForm(a) }),
      buat('button', { textContent: a.aktif ? 'Matikan' : 'Nyalakan', onclick: (e) => tekan(e.target, async () => { await panggil('PUT', `/api/aturan/${a.id}`, { ...a, aktif: !a.aktif }); await muatAturan(); }) }),
      buat('button', { className: 'polos gagal', textContent: 'Hapus', onclick: (e) => confirm(`Hapus aturan "${a.nama}"? Orang yang sedang menunggu link dari aturan ini tidak akan dikirimi.`) && tekan(e.target, async () => { await panggil('DELETE', `/api/aturan/${a.id}`); await muatAturan(); }) }),
      !a.aktif && buat('span', { className: 'redup', textContent: 'Tidak aktif' }))))
    : [buat('p', { className: 'redup', textContent: 'Belum ada aturan. Buat satu, misalnya kata kunci "link" yang mengirim tautan e-book.' })]));
}

async function muatCatatan() {
  await muatKeadaan();
  const daftar = await panggil('GET', '/api/catatan');
  const terulang = new Set();
  $('#daftar-catatan').replaceChildren(...(daftar.length ? daftar.map((c) => {
    const bisa = ['gagal', 'tidak_pasti'].includes(c.status_komentar) && !terulang.has(c.komentar_id);
    if (bisa) terulang.add(c.komentar_id);
    return buat('div', { className: 'catat' },
      buat('strong', { className: c.ok ? '' : 'gagal', textContent: c.username ? `@${c.username}` : (c.jenis === 'token' ? 'Token' : 'Nama belum diketahui') }),
      buat('span', { className: 'redup kecil', textContent: waktu(c.waktu) }),
      buat('p', { textContent: c.isi }),
      c.komentar && buat('p', { className: 'redup kecil', style: 'grid-column:1/-1', textContent: `Komentar: ${c.komentar}` }),
      bisa && buat('button', { textContent: 'Coba kirim lagi', onclick: (e) => tekan(e.target, async () => {
        if (c.status_komentar === 'tidak_pasti' && !confirm('DM ini mungkin sudah sampai. Cek dulu kotak masuk Instagram. Tetap kirim lagi?')) return;
        await panggil('POST', `/api/komentar/${encodeURIComponent(c.komentar_id)}/ulang`); kabar('Masuk antrean lagi'); setTimeout(muatCatatan, 1500);
      }) }));
  }) : [buat('p', { className: 'redup', textContent: 'Belum ada pengiriman.' })]));
}

const AWAL = {
  nama: '', media_id: '', kata_kunci: '', wajib_follow: 1, aktif: 1, link: '', balasan_publik: '',
  teks_dm: 'Halo, makasih sudah komen. Balas "MAU" di sini ya, nanti saya kirim linknya.',
  teks_follow: 'Follow akun ini dulu ya. Kalau sudah, balas "sudah" atau ketuk tombol di bawah.',
  teks_link: 'Makasih sudah follow. Ini linknya:',
};
async function bukaForm(a) {
  disunting = a?.id || null;
  const f = $('#form-aturan'), isi = { ...AWAL, ...a };
  $('h2', f).textContent = a ? 'Ubah aturan' : 'Buat aturan'; $('.galat', f).textContent = '';
  const pilih = f.media_id;
  const isiPilihan = () => {
    const nilai = pilih.dataset.siap ? pilih.value : isi.media_id || '';
    const d = [...(media || [])];
    if (isi.media_id && !d.some((m) => m.id === isi.media_id)) d.unshift({ id: isi.media_id, ket: isi.media_ket || isi.media_id });
    pilih.replaceChildren(new Option('Semua post dan Reels', ''), ...d.map((m) => new Option(m.ket, m.id)));
    pilih.value = nilai; pilih.dataset.siap = '1';
  };
  delete pilih.dataset.siap; isiPilihan();
  for (const [k, v] of Object.entries(isi)) { const e = f.elements[k]; if (!e || k === 'media_id') continue; if (e.type === 'checkbox') e.checked = !!v; else e.value = v ?? ''; }
  $('#dialog').showModal();
  if (!media) try { media = await panggil('GET', '/api/media'); isiPilihan(); } catch (e) { $('.galat', f).textContent = `Daftar post belum bisa dimuat. ${e.message}`; }
}
$('#form-aturan').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target, tombol = $('button.utama', f), isi = Object.fromEntries(new FormData(f));
  isi.wajib_follow = f.wajib_follow.checked; isi.aktif = f.aktif.checked; isi.media_ket = isi.media_id ? f.media_id.selectedOptions[0].text : '';
  tombol.disabled = true;
  try { await panggil(disunting ? 'PUT' : 'POST', disunting ? `/api/aturan/${disunting}` : '/api/aturan', isi); $('#dialog').close(); kabar('Aturan tersimpan'); await muatAturan(); }
  catch (err) { $('.galat', f).textContent = err.message; }
  finally { tombol.disabled = false; }
};
$('#batal').onclick = () => $('#dialog').close();
$('#tambah').onclick = () => bukaForm();
$('#segarkan').onclick = (e) => tekan(e.target, muatCatatan);
$('#keluar').onclick = (e) => tekan(e.target, async () => { await panggil('POST', '/api/keluar'); tampilMasuk(); });
$('#saklar').onclick = (e) => tekan(e.currentTarget, async () => { keadaan = await panggil('POST', '/api/saklar', { hidup: !keadaan.hidup }); gambarKeadaan(); });
$('#uji-token').onclick = (e) => tekan(e.target, async () => { const r = await panggil('POST', '/api/uji-token'); kabar(`Token baik. Akun: @${r.akun}`); await muatKeadaan(); });
$('#sambung-webhook').onclick = (e) => tekan(e.target, async () => { await panggil('POST', '/api/sambung-webhook'); kabar('Kabar komentar dan pesan sudah diaktifkan untuk akun ini'); });
$('#form-hapus').onsubmit = (e) => {
  e.preventDefault(); const f = e.target;
  if (confirm(`Hapus semua data ${f.username.value}? Ini tidak bisa dibatalkan.`)) tekan($('button', f), async () => { await panggil('POST', '/api/hapus-orang', { username: f.username.value }); f.reset(); kabar('Datanya sudah dihapus'); });
};
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => { x.classList.toggle('pilih', x === b); $(`#tab-${x.dataset.tab}`).hidden = x !== b; });
  (b.dataset.tab === 'catatan' ? muatCatatan() : muatKeadaan()).catch((e) => kabar(e.message));
}; });
$('#form-masuk').onsubmit = async (e) => {
  e.preventDefault(); const f = e.target, g = $('.galat', f); g.textContent = '';
  try { await panggil('POST', '/api/masuk', { sandi: f.sandi.value }); f.reset(); await mulai(); } catch (err) { g.textContent = err.message; }
};
async function mulai() {
  $('#alamat-webhook').textContent = `${location.origin}/webhook`;
  try { await muatKeadaan(); } catch (e) { if ($('#layar-masuk').hidden) { tampilMasuk(); kabar(e.message); } return; }
  $('#layar-masuk').hidden = true; $('#layar-panel').hidden = false; await muatAturan();
}
mulai();

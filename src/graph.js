// Pemanggil Graph API Instagram. Semua kegagalan diterjemahkan ke empat jenis:
//   token       : token mati atau dicabut, semua pengiriman harus berhenti
//   sementara   : pasti belum terkirim, boleh dicoba lagi
//   tidak_pasti : mungkin sudah terkirim, JANGAN diulang otomatis
//   tetap       : ditolak Instagram, mengulang percuma
export class GalatGraph extends Error {
  constructor(jenis, pesan, kode) {
    super(pesan);
    this.jenis = jenis;
    this.kode = kode;
  }
}

const KODE_BATAS = new Set([4, 17, 32, 341, 613]);
const BELUM_TERSAMBUNG = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

export function buatGraph({ dasar = 'https://graph.instagram.com', versi = 'v27.0', ambilToken, batasWaktu = 15000 }) {
  async function panggil(metode, jalur, { kueri = {}, isi, tanpaVersi = false } = {}) {
    const token = ambilToken();
    if (!token) throw new GalatGraph('token', 'Token Instagram belum diisi');
    const url = new URL(`${dasar}${tanpaVersi ? '' : `/${versi}`}/${jalur}`);
    for (const [k, v] of Object.entries(kueri)) url.searchParams.set(k, v);
    const gagalKirim = metode === 'GET' ? 'sementara' : 'tidak_pasti';

    let jawab, teks;
    try {
      jawab = await fetch(url, {
        method: metode,
        headers: { Authorization: `Bearer ${token}`, ...(isi ? { 'Content-Type': 'application/json' } : {}) },
        body: isi ? JSON.stringify(isi) : undefined,
        signal: AbortSignal.timeout(batasWaktu),
      });
      teks = await jawab.text();
    } catch (e) {
      const sebab = e.cause?.code || e.name;
      throw new GalatGraph(BELUM_TERSAMBUNG.has(sebab) ? 'sementara' : gagalKirim, `Sambungan ke Instagram gagal (${sebab})`);
    }

    let data;
    try { data = JSON.parse(teks); } catch { /* ditangani di bawah */ }
    if (jawab.ok && data && !data.error) return data;

    const g = data?.error;
    if (!g) throw new GalatGraph(gagalKirim, `Jawaban Instagram tidak terbaca (HTTP ${jawab.status})`);
    const pesan = `${g.message || 'Ditolak Instagram'} (kode ${g.code ?? jawab.status}${g.error_subcode ? `/${g.error_subcode}` : ''})`;
    let jenis = 'tetap';
    if (g.code === 190) jenis = 'token';
    else if (KODE_BATAS.has(g.code) || (g.code >= 80000 && g.code < 80100) || jawab.status === 429 || g.is_transient) jenis = 'sementara';
    else if (jawab.status >= 500) jenis = gagalKirim;
    throw new GalatGraph(jenis, pesan, g.code);
  }

  const kirim = (penerima, message) => panggil('POST', 'me/messages', { isi: { recipient: penerima, message } });

  return {
    akun: () => panggil('GET', 'me', { kueri: { fields: 'id,user_id,username' } }),
    balasPribadi: (commentId, teks) => kirim({ comment_id: commentId }, { text: teks }),
    kirimPesan: (igsid, teks, tombol = []) => kirim({ id: igsid }, {
      text: teks,
      ...(tombol.length ? { quick_replies: tombol.map((t) => ({ content_type: 'text', title: t, payload: t })) } : {}),
    }),
    balasPublik: (commentId, teks) => panggil('POST', `${encodeURIComponent(commentId)}/replies`, { isi: { message: teks } }),
    profil: (igsid) => panggil('GET', encodeURIComponent(igsid), { kueri: { fields: 'username,is_user_follow_business' } }),
    daftarMedia: (batas = 25) => panggil('GET', 'me/media', { kueri: { fields: 'id,caption,media_type,permalink,timestamp', limit: batas } }),
    komentar: (mediaId, fields, after) => panggil('GET', `${encodeURIComponent(mediaId)}/comments`, { kueri: { fields, limit: 50, ...(after ? { after } : {}) } }),
    percakapan: () => panggil('GET', 'me/conversations', {
      kueri: { platform: 'instagram', fields: 'updated_time,messages.limit(5){id,created_time,from,message}', limit: 25 },
    }),
    langgananWebhook: () => panggil('POST', 'me/subscribed_apps', { kueri: { subscribed_fields: 'comments,messages' } }),
    // Dokumentasi Meta hanya menyebut token lewat parameter untuk alamat ini.
    perpanjangToken: () => panggil('GET', 'refresh_access_token', {
      tanpaVersi: true, kueri: { grant_type: 'ig_refresh_token', access_token: ambilToken() || '' },
    }),
  };
}

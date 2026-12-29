// Graph API tiruan. Tidak ada satu pun permintaan yang keluar ke Instagram asli.
import http from 'node:http';

export async function tiruanGraph() {
  const t = { panggilan: [], follow: {}, gagal: [], komentar: {}, percakapan: [], tokenSah: null, urut: 0 };
  t.kirim = (jenis) => t.panggilan.filter((p) => p.jenis === jenis);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); let badan = ''; for await (const d of req) badan += d;
    const isi = badan ? JSON.parse(badan) : null, jalur = url.pathname.replace(/^\/v[\d.]+/, '');
    const jawab = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const jenis = jalur === '/me/messages' ? (isi.recipient.comment_id ? 'pribadi' : 'pesan') : /\/replies$/.test(jalur) ? 'publik' : jalur;
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    t.panggilan.push({ jenis, isi, token, kueri: Object.fromEntries(url.searchParams) });
    if (t.tokenSah && token !== t.tokenSah) return jawab({ error: { message: 'Session has expired', code: 190 } }, 400);
    const i = t.gagal.findIndex((g) => g.jenis === jenis);
    if (i >= 0) {
      const [g] = t.gagal.splice(i, 1);
      if (g.putus) return req.socket.destroy();
      return jawab({ error: g.galat }, g.status || 400);
    }
    if (jenis === 'pribadi') return jawab({ recipient_id: t.igsid?.[isi.recipient.comment_id] || 'u1', message_id: `m${++t.urut}` });
    if (jenis === 'pesan') return jawab({ recipient_id: isi.recipient.id, message_id: `m${++t.urut}` });
    if (jenis === 'publik') return jawab({ id: 'balasan1' });
    if (jalur === '/me') return jawab({ id: 'app9', user_id: 'ig9', username: 'pemilik' });
    if (jalur === '/me/media') return jawab({ data: Object.keys(t.komentar).map((id) => ({ id, caption: `Post ${id}` })) });
    if (jalur === '/me/conversations') return jawab({ data: t.percakapan });
    if (jalur === '/me/subscribed_apps') return jawab({ success: true });
    if (jalur === '/refresh_access_token') return jawab({ access_token: 'token-baru', expires_in: 5184000 });
    const m = /^\/(\w+)\/comments$/.exec(jalur);
    if (m) return jawab({ data: t.komentar[m[1]] || [] });
    return jawab({ username: 'budi', is_user_follow_business: t.follow[jalur.slice(1)] ?? false });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.dasar = `http://127.0.0.1:${server.address().port}`;
  t.tutup = () => { server.closeAllConnections(); server.close(); };
  return t;
}

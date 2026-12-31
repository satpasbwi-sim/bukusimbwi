/* Service worker Buku Digital SIM: buku cepat dibuka dan tetap bisa dibaca tanpa internet.
   - Halaman utama buku: salinan di HP dulu (langsung tampil), diperbarui di latar belakang. index.html
     mengecek versi.txt dan memuat ulang bila ada versi baru.
   - Skrip simulasi, bank soal & file unduhan: ambil dari internet dulu, bila gagal pakai salinan.
   - Gambar & font: salinan dulu; gambar dicek ulang ke server paling sering sekali sehari.
   - Layanan lain (survei IKM, jadwal SIM Keliling, statistik) tidak disentuh.
   Perubahan sw.js atau daftar INTI cukup diunggah. Menaikkan VERSI menghapus semua gambar yang sudah
   tersimpan di HP pembaca, jadi lakukan hanya bila salinan lama memang harus dibuang. */
const VERSI = 'buku-sim-v4';
const UTAMA = new URL('./', location).pathname;
const INTI = [
  UTAMA,
  'manifest.webmanifest',
  'img/logo-buku-sim-240.webp',
  'img/logo-lantas-baru.webp',
  'img/sampul-latar.webp',
  'img/ikon-v2-192.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSI).then(c => c.addAll(INTI.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('buku-sim-') && k !== VERSI).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const layak = res => res && (res.ok || res.type === 'opaque');
const taruh = (kunci, res) => caches.open(VERSI).then(c => c.put(kunci, res));

// ambil dari internet lalu simpan salinannya tanpa menahan jawaban
function ambil(e, req, kunci) {
  return fetch(req).then(res => {
    if (layak(res)) e.waitUntil(taruh(kunci || req, res.clone()).catch(() => {}));
    return res;
  });
}

const SEHARI = 864e5;
const masihBaru = res => Date.now() - Date.parse(res.headers.get('date') || 0) < SEHARI;

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sendiri = url.origin === location.origin && url.pathname.startsWith(UTAMA);
  const gambar = /\.(webp|png|jpe?g|svg|gif|ico)$/i.test(url.pathname);

  // Halaman utama buku
  if (sendiri && (url.pathname === UTAMA || url.pathname === UTAMA + 'index.html')) {
    if (req.mode === 'navigate') {
      const lama = caches.match(UTAMA);
      e.respondWith(lama.then(r => r || ambil(e, req, UTAMA)));
      e.waitUntil(lama.then(r => r && fetch(UTAMA, { cache: 'no-cache' }).then(res => res.ok && taruh(UTAMA, res))).catch(() => {}));
    } else {
      // permintaan pembaruan dari index.html: salinan harus sudah tersimpan sebelum halaman dimuat ulang
      e.respondWith(fetch(req).then(async res => { if (res.ok) await taruh(UTAMA, res.clone()).catch(() => {}); return res; }));
    }
    return;
  }

  // Skrip & bank soal simulasi, file unduhan: internet dulu, lalu salinan
  if (sendiri && !gambar) {
    if (url.pathname.endsWith('/versi.txt')) return; // penanda versi selalu langsung dari internet
    e.respondWith(
      ambil(e, req, url.pathname)
        .catch(() => caches.match(url.pathname, { ignoreSearch: true })
          .then(r => r || (req.mode === 'navigate' ? caches.match(UTAMA) : Response.error())))
    );
    return;
  }

  // Gambar, ikon & font Google
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (sendiri || font) {
    e.respondWith(
      caches.match(req).then(lama => {
        if (!lama) return ambil(e, req);
        const tetap = url.hostname === 'fonts.gstatic.com' || (sendiri && masihBaru(lama)); // file font tidak pernah berubah
        if (!tetap) e.waitUntil(ambil(e, sendiri ? new Request(req.url, { cache: 'no-cache' }) : req, req).catch(() => {}));
        return lama;
      })
    );
  }
});

/* يخلي الشاشة تكمل عرض حتى لو انقطع النت.
 * ads.json من الشبكة أولاً عشان توصل التحديثات، والباقي من الكاش مع تحديث بالخلفية.
 */
var CACHE = 'ads-screen-v26';
var PRECACHE = [
  './', 'index.html', 'styles.css', 'app.js', 'ads.json', 'manifest.json',
  'admin.html', 'admin.js', 'icon.svg',
  'fonts/lalezar-400-arabic.woff2', 'fonts/lalezar-400-latin.woff2',
  'fonts/almarai-400-arabic.woff2', 'fonts/almarai-400-latin.woff2',
  'fonts/almarai-700-arabic.woff2', 'fonts/almarai-700-latin.woff2',
  'images/basbousa.webp', 'images/coffee.webp', 'images/dates.webp', 'images/ful.webp', 'images/harees.webp', 'images/kabsa.webp', 'images/karak.webp', 'images/kunafa.webp', 'images/kunafacheese.webp', 'images/machboos.webp', 'images/mahalabiya.webp', 'images/mandi.webp', 'images/mandipot.webp', 'images/mudammas.webp', 'images/saleegchicken.webp', 'images/saleeghijazi.webp', 'images/sweets.webp', 'images/umali.webp',
  'images/doodles.svg', 'images/palm.svg', 'images/sadu-band.svg', 'images/najdi.svg', 'fonts/arefruqaa-700-arabic.woff2',
  'images/cut/baklava.webp', 'images/cut/burger.webp', 'images/cut/cheesecake.webp', 'images/cut/chocolatecake.webp', 'images/cut/croissant.webp', 'images/cut/falafel.webp', 'images/cut/kabsa.webp', 'images/cut/kebab.webp', 'images/cut/latte.webp', 'images/cut/manakish.webp', 'images/cut/mojito.webp', 'images/cut/orangejuice.webp', 'images/cut/pancakes.webp', 'images/cut/shakshuka.webp'
];

self.addEventListener('install', function (e) {
  // نحفظ كل ملف لحاله: لو ملف واحد ناقص، الباقي ينحفظ ووضع بدون إنترنت يظل شغال
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(PRECACHE.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // ملف الإعلانات: شبكة أولاً ثم كاش
  if (url.pathname.endsWith('/ads.json')) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put('ads.json', copy); }); }
        return res;
      }).catch(function () {
        return caches.match('ads.json', { ignoreSearch: true }).then(function (r) { return r || Response.error(); });
      })
    );
    return;
  }

  // الباقي: كاش أولاً مع تحديث بالخلفية. وإذا ما في كاش ولا نت نرجع الصفحة الرئيسية بدل ما نفشل
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () {
        if (cached) return cached;
        if (req.mode === 'navigate') return caches.match('index.html').then(function (r) { return r || Response.error(); });
        return Response.error();
      });
      return cached || network;
    })
  );
});

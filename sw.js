/* يخلي الشاشة تكمل عرض حتى لو انقطع النت.
 * - ملفات الواجهة (html/css/js) محفوظة من أول تشغيل، وتتحدث بالخلفية.
 * - ads.json من الشبكة أولاً عشان توصل التحديثات.
 * - الصور والخطوط: من الكاش مباشرة بدون ما تنزل من جديد كل مرة تظهر.
 *   الصفحة تطلب حفظ باقي الصور بعد ما تظهر أول صورة (رسالة warm) عشان ما تزاحمها.
 */
var CACHE = 'ads-screen-v30';
var PRECACHE = [
  './', 'index.html', 'styles.css', 'app.js', 'ads.json', 'manifest.json',
  'admin.html', 'admin.js', 'icon.svg',
  'fonts/lalezar-400-arabic.woff2', 'fonts/lalezar-400-latin.woff2',
  'fonts/almarai-400-arabic.woff2', 'fonts/almarai-400-latin.woff2',
  'fonts/almarai-700-arabic.woff2', 'fonts/almarai-700-latin.woff2',
  'fonts/arefruqaa-700-arabic.woff2',
  'images/doodles.svg', 'images/palm.svg', 'images/sadu-band.svg', 'images/najdi.svg'
];

self.addEventListener('install', function (e) {
  // نحفظ كل ملف لحاله: لو ملف واحد ناقص، الباقي ينحفظ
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

// الصفحة ترسل قائمة الصور: نحفظ الناقص منها وحدة وحدة بالخلفية
self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type !== 'warm' || !d.urls) return;
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return d.urls.reduce(function (p, u) {
      return p.then(function () {
        return c.match(u, { ignoreSearch: true }).then(function (hit) { return hit || c.add(u).catch(function () {}); });
      });
    }, Promise.resolve());
  }));
});

var refreshed = {};   // نحدّث الصورة من الشبكة مرة وحدة بس خلال عمر الـ worker

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  var path = url.pathname;

  // ملف الإعلانات: شبكة أولاً ثم كاش
  if (path.endsWith('/ads.json')) {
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

  // الصور والخطوط: كاش أولاً، وما ننزلها من جديد مع كل ظهور
  if (/\/(images|fonts)\//.test(path)) {
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(req, { ignoreSearch: true }).then(function (hit) {
        var net = function () {
          return fetch(req).then(function (res) {
            if (res && res.ok) c.put(req, res.clone());
            return res;
          });
        };
        if (hit) {
          if (!refreshed[path]) { refreshed[path] = 1; e.waitUntil(net().catch(function () {})); }
          return hit;
        }
        return net().catch(function () { return Response.error(); });
      });
    }));
    return;
  }

  // الواجهة: كاش أولاً مع تحديث بالخلفية. وإذا ما في كاش ولا نت نرجع الصفحة الرئيسية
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

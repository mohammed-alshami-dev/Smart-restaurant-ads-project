/* شاشة إعلانات المطعم.
 * تعرض الإعلانات بالتناوب، وتختار إعلانات الصباح أو الغداء أو المساء حسب ساعة الجهاز.
 * الإعلانات تجي من ads.json أو من التعديلات المحفوظة عبر admin.html، وتكمل شغل بدون إنترنت.
 * التصميم: ثلاث تكوينات (صحن / قوس / صورة ممتدة) تتبدل تلقائياً، ويمكن فرض واحد بحقل layout في الإعلان.
 * للتجربة: ?slot=lunch أو ?time=13:30
 * الريموت: الأسهم للتنقل، 1/2/3 لفرض فترة، 0 للوضع التلقائي، Enter لملء الشاشة.
 */
(function () {
  'use strict';

  var LS_OVERRIDE = 'ads.override';   // تعديلات لوحة التحكم
  var LS_LASTGOOD = 'ads.lastGood';   // آخر نسخة ناجحة من ads.json، نرجع لها لو انقطع النت
  var REFRESH_MS = 60 * 1000;

  var params = new URLSearchParams(location.search);
  var forcedSlot = params.get('slot');
  var forcedTime = params.get('time');

  var stage = document.getElementById('stage');
  var tpl = document.getElementById('slideTpl');
  var dotsEl = document.getElementById('rail');

  var config = null, configKey = '';
  var playlist = [], index = 0, currentSlotId = null;
  var timer = null, activeEl = null;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function loadConfig() {
    var override = lsGet(LS_OVERRIDE);
    if (override) {
      try { return Promise.resolve(JSON.parse(override)); } catch (e) {}
    }
    return fetch('ads.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (json) { lsSet(LS_LASTGOOD, JSON.stringify(json)); return json; })
      .catch(function () {
        var last = lsGet(LS_LASTGOOD);
        if (last) return JSON.parse(last);
        // آخر محاولة: نسخة ads.json المحفوظة عند الـ service worker
        if (window.caches) return caches.match('ads.json', { ignoreSearch: true }).then(function (r) {
          if (!r) throw new Error('no-config');
          return r.json();
        });
        throw new Error('no-config');
      });
  }

  function applyConfig(json) {
    var key = JSON.stringify(json);
    if (key === configKey) return;
    config = json; configKey = key;
    document.getElementById('brandName').textContent = (json.brand && json.brand.name) || '';
    document.getElementById('brandTagline').textContent = (json.brand && json.brand.tagline) || '';
    warmed = false;
    currentSlotId = null;   // يجبر إعادة بناء قائمة العرض
    tick(true);
  }

  // صورة مصغرة صغيرة (120px) لشريط العروض بدل الصورة الكاملة
  function thumbOf(src) {
    return /^images\/[^\/]+\.webp$/.test(src || '') ? src.replace('images/', 'images/thumbs/') : src;
  }

  // نجهّز صورة الإعلان الجاي بس، مش كل الصور مرة وحدة
  function preloadNext() {
    var n = playlist[(index + 1) % playlist.length];
    if (n && n.image) { var p = new Image(); p.decoding = 'async'; p.src = n.image; }
  }

  // بعد ما تظهر أول صورة، نخلي الـ service worker يحفظ باقي الصور للعمل بدون نت (بالخلفية وحدة وحدة)
  var warmed = false;
  function warmCache() {
    if (warmed || !config || !('serviceWorker' in navigator)) return;
    warmed = true;
    var urls = [];
    (config.ads || []).forEach(function (a) {
      if (a.image && a.image.indexOf('data:') !== 0) { urls.push(a.image); var t = thumbOf(a.image); if (t !== a.image) urls.push(t); }
    });
    setTimeout(function () {
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg.active) reg.active.postMessage({ type: 'warm', urls: urls });
      }).catch(function () {});
    }, 4000);
  }

  // ?time=13:30 يحرك الساعة للتجربة، لكنها تظل تمشي (عشان العداد يتحرك)
  var timeOffset = 0;
  if (forcedTime && /^\d{1,2}:\d{2}$/.test(forcedTime)) {
    var fp = forcedTime.split(':'), fd = new Date();
    fd.setHours(+fp[0], +fp[1], 0, 0);
    timeOffset = fd - new Date();
  }
  function now() { return new Date(Date.now() + timeOffset); }

  // نهاية الفترة: أقرب وقت "end" قادم (يدعم المساء اللي يعدي منتصف الليل)
  function slotEnd(date, slot) {
    if (!slot || !slot.end) return null;
    var p = slot.end.split(':'), e = new Date(date);
    e.setHours(+p[0], +p[1], 0, 0);
    if (e <= date) e.setDate(e.getDate() + 1);
    return e;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function updateCountdown(date, slot) {
    var end = slotEnd(date, slot), el = document.getElementById('countdown');
    if (!end) return;
    var s = Math.max(0, Math.floor((end - date) / 1000));
    el.querySelector('.cd-time').textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
    el.classList.toggle('urgent', s < 15 * 60);
  }

  function toMin(hhmm) { var p = hhmm.split(':'); return (+p[0]) * 60 + (+p[1]); }

  function slotFor(date) {
    var slots = config.slots || [];
    if (forcedSlot) {
      var f = slots.filter(function (s) { return s.id === forcedSlot; })[0];
      if (f) return f;
    }
    var m = date.getHours() * 60 + date.getMinutes();
    for (var i = 0; i < slots.length; i++) {
      var a = toMin(slots[i].start), b = toMin(slots[i].end);
      // الفترة المسائية تعبر منتصف الليل، لذلك نقارن بطريقتين
      var inside = a <= b ? (m >= a && m < b) : (m >= a || m < b);
      if (inside) return slots[i];
    }
    return slots[0] || { id: 'all', label: '' };
  }

  function playlistFor(slotId) {
    var ads = (config.ads || []).filter(function (a) { return a.active !== false; });
    var list = ads.filter(function (a) { return a.slot === slotId || a.slot === 'all'; });
    return list.length ? list : ads;   // لو الفترة فاضية نعرض الكل
  }

  function formatPrice(v) {
    if (v === null || v === undefined || v === '') return '';
    var n = Number(v);
    return isNaN(n) ? String(v) : n.toLocaleString('ar-SA', { maximumFractionDigits: 2 });
  }

  // ألوان الفترة + نوع الخلفية (sadu / najdi / palm)
  var DEFAULT_THEME = { bg: '#a3241b', acc: '#ffc233', accInk: '#3a0f00', deep: '#4a0b08', ink: '#fff4e4', pattern: 'sadu' };
  var pattern = 'sadu';
  function applyTheme(slot) {
    var t = (slot && slot.theme) || {}, r = document.documentElement.style;
    r.setProperty('--bg', t.bg || DEFAULT_THEME.bg);
    r.setProperty('--acc', t.acc || DEFAULT_THEME.acc);
    r.setProperty('--acc-ink', t.accInk || DEFAULT_THEME.accInk);
    r.setProperty('--deep', t.deep || DEFAULT_THEME.deep);
    r.setProperty('--ink', t.ink || DEFAULT_THEME.ink);
    r.setProperty('--hl', t.hl || t.acc || DEFAULT_THEME.acc);
    r.setProperty('--burst', t.burst || '#fff4e2');
    r.setProperty('--burst-ink', t.burstInk || t.bg || DEFAULT_THEME.bg);
    pattern = t.pattern || DEFAULT_THEME.pattern;
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.setAttribute('content', t.bg || DEFAULT_THEME.bg);
  }

  var LAYOUTS = ['tray', 'center', 'arch'];
  var LEGACY = { plate: 'tray', bleed: 'center' };

  // نكتب "وفّر X" لو فيه سعر قديم أكبر من الجديد
  function savingText(ad) {
    var o = Number(ad.oldPrice), p = Number(ad.price);
    if (!(o > p) || isNaN(p)) return '';
    return 'وفّر ' + formatPrice(Math.round((o - p) * 100) / 100) + ' ' + (config.currency || 'ر.س');
  }

  function buildSlide(ad, i) {
    var el = tpl.content.firstElementChild.cloneNode(true);
    var want = LEGACY[ad.layout] || ad.layout;
    var layout = LAYOUTS.indexOf(want) >= 0 ? want : LAYOUTS[i % LAYOUTS.length];
    el.classList.add('v-' + layout, 'pat-' + pattern);
    if (ad.flip === true) el.classList.add('flip');   // ثابت: ما نقلب الاتجاه تلقائياً
    if (!ad.hook) el.classList.add('nohook');
    if ((ad.name || '').length > 13) el.classList.add('long');
    el.style.setProperty('--dur', (ad.durationSec || config.durationSec || 8) + 's');
    el.querySelector('.badge').textContent = ad.badge || '';
    el.querySelector('.hook').textContent = ad.hook || '';
    el.querySelector('.name').textContent = ad.name || '';
    el.querySelector('.giant').textContent = ad.name || '';
    el.querySelector('.desc').textContent = ad.desc || '';
    el.querySelector('.save').textContent = savingText(ad);
    el.querySelector('.cta').textContent = ad.cta === undefined ? (config.cta || '') : ad.cta;
    el.querySelector('.amount').textContent = formatPrice(ad.price);
    el.querySelector('.cur').textContent = config.currency || 'ر.س';
    el.querySelector('.old').textContent = ad.oldPrice ? formatPrice(ad.oldPrice) : '';
    var img = el.querySelector('.photo');
    var amb = el.querySelector('.amb');
    img.decoding = 'async';
    img.onerror = function () { el.classList.add('no-img'); };
    try { img.fetchPriority = 'high'; } catch (e) {}
    img.onload = function () { el._ar = img.naturalWidth / img.naturalHeight; fitSlide(el); warmCache(); };
    img.src = amb.src = ad.image || '';
    img.alt = ad.name || '';
    return el;
  }

  // نحسب عرض الصورة الظاهر (بالوحدات) حتى يتوزع الكلام على جانبيها على أي شاشة
  function fitSlide(el) {
    if (!el || !el._ar) return;
    var w = window.innerWidth, h = window.innerHeight, u = Math.min(w / 100, h / 56.25);
    var iw = Math.min(100, Math.min(w, h * el._ar) / u);
    el.style.setProperty('--iw', iw.toFixed(2));
  }
  window.addEventListener('resize', function () { var s = document.querySelector('.slide.show'); if (s) fitSlide(s); });

  function show(i) {
    if (!playlist.length) return;
    index = (i + playlist.length) % playlist.length;
    var ad = playlist[index];
    var next = buildSlide(ad, index);
    stage.appendChild(next);
    if (config) { var dd = now(); updateCountdown(dd, slotFor(dd)); }
    var loader = document.getElementById('loader');
    if (loader) loader.remove();
    void next.offsetWidth;   // يعيد تشغيل حركة الدخول
    next.classList.add('show');
    var prev = activeEl; activeEl = next;
    if (prev) { prev.classList.remove('show'); setTimeout(function () { prev.remove(); }, 800); }
    renderRail();
    preloadNext();
    clearTimeout(timer);
    timer = setTimeout(function () { show(index + 1); }, (ad.durationSec || config.durationSec || 8) * 1000);
  }

  // شريط صور مصغرة: يوضح أي عرض شغال الآن وكم عرض باقي
  var railKey = '';
  function renderRail() {
    var key = playlist.map(function (a) { return a.id + '|' + a.image; }).join(',');
    if (key !== railKey) {
      railKey = key;
      dotsEl.innerHTML = '';
      dotsEl.classList.toggle('dots', playlist.length > 8);
      playlist.forEach(function (a) {
        var b = document.createElement('span');
        b.className = 'th';
        if (playlist.length <= 8 && a.image) {
          var im = document.createElement('img');
          im.decoding = 'async'; im.alt = '';
          im.onerror = function () { if (im.src.indexOf('/thumbs/') > -1) { im.onerror = null; im.src = a.image; } };
          im.src = thumbOf(a.image);
          b.appendChild(im);
        }
        dotsEl.appendChild(b);
      });
    }
    Array.prototype.forEach.call(dotsEl.children, function (b, i) { b.classList.toggle('on', i === index); });
  }

  // الساعة وفحص الفترة، كل ثانية
  function tick(force) {
    if (!config) return;
    var d = now();
    document.getElementById('clock').textContent =
      ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    var slot = slotFor(d);
    document.getElementById('slotLabel').textContent = slot.label || '';
    if (force === true || slot.id !== currentSlotId) {
      currentSlotId = slot.id;
      applyTheme(slot);
      playlist = playlistFor(slot.id);
      show(0);
    }
    updateCountdown(d, slot);
  }

  function updateNet() { document.getElementById('net').hidden = navigator.onLine; }
  window.addEventListener('online', function () { updateNet(); refresh(); });
  window.addEventListener('offline', updateNet);

  function refresh() { loadConfig().then(applyConfig).catch(function () {}); }

  // لوحة التحكم على نفس الجهاز تحدث الشاشة فوراً
  window.addEventListener('storage', function (e) { if (e.key === LS_OVERRIDE) refresh(); });
  if ('BroadcastChannel' in window) {
    try { new BroadcastChannel('ads').onmessage = refresh; } catch (e) {}
  }

  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'ArrowLeft') show(index + 1);          // بالعربي اليسار = التالي
    else if (k === 'ArrowRight') show(index - 1);
    else if (k === 'Enter' || k === 'f') goFullscreen();
    else if (k === '1' || k === '2' || k === '3') {
      // للعرض التجريبي: نقدّم الساعة لنص الفترة عشان العداد يطلع منطقي
      var s = (config.slots || [])[+k - 1];
      if (s) {
        var st = s.start.split(':'), target = new Date();
        target.setHours(+st[0] + 1, +st[1] + 30, 0, 0);
        timeOffset = target - new Date(); forcedSlot = null; tick(true);
      }
    } else if (k === '0') { timeOffset = 0; forcedSlot = null; tick(true); }
  });
  document.addEventListener('dblclick', goFullscreen);
  document.addEventListener('click', goFullscreen, { once: true });

  function goFullscreen() {
    var el = document.documentElement;
    var req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req && !document.fullscreenElement) { try { req.call(el); } catch (e) {} }
  }

  // نمنع الشاشة من النوم أثناء العرض
  var wakeLock = null;
  function keepAwake() {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }).catch(function () {});
    }
  }
  document.addEventListener('visibilitychange', keepAwake);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  updateNet();
  keepAwake();
  loadConfig().then(applyConfig).catch(function (err) {
    if (window.console) console.error(err);
    var l = document.getElementById('loader');
    if (l) l.querySelector('p').textContent = 'تعذر تحميل الإعلانات — تأكد من الاتصال لأول تشغيل';
  });
  setInterval(tick, 1000);
  setInterval(refresh, REFRESH_MS);
})();

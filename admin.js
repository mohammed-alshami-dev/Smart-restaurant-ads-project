/* لوحة تحكم بسيطة — تعدّل الإعلانات وتطبقها على الشاشة فوراً (نفس الجهاز)
 * وتقدر تصدّر ads.json لرفعه على السيرفر فيوصل لكل الشاشات. */
(function () {
  'use strict';
  var LS_OVERRIDE = 'ads.override', LS_AI = 'ads.ai';
  var cfg = null;
  var $ = function (id) { return document.getElementById(id); };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }

  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('on'); }, 2200);
  }

  function load() {
    var o = lsGet(LS_OVERRIDE);
    if (o) { try { return Promise.resolve(JSON.parse(o)); } catch (e) {} }
    return fetch('ads.json', { cache: 'no-store' }).then(function (r) { return r.json(); });
  }

  /* ---------- رسم الواجهة ---------- */
  function render() {
    $('brandName').value = cfg.brand.name || '';
    $('brandTagline').value = cfg.brand.tagline || '';
    $('currency').value = cfg.currency || 'ر.س';
    $('duration').value = cfg.durationSec || 8;

    var slotsEl = $('slots'); slotsEl.innerHTML = '';
    cfg.slots.forEach(function (s) {
      var w = document.createElement('div'); w.className = 'row';
      w.innerHTML = '<label>' + esc(s.label) + ' — من<input type="time"></label><label>إلى<input type="time"></label>';
      var ins = w.querySelectorAll('input');
      ins[0].value = s.start; ins[1].value = s.end;
      ins[0].onchange = function () { s.start = this.value; };
      ins[1].onchange = function () { s.end = this.value; };
      slotsEl.appendChild(w);
    });

    var wrap = $('slotsAds'); wrap.innerHTML = '';
    cfg.slots.forEach(function (s) {
      var head = document.createElement('div'); head.className = 'slot-title';
      head.innerHTML = '<h3>' + esc(s.label) + '</h3>';
      var add = document.createElement('button'); add.className = 'primary'; add.textContent = '+ إعلان جديد';
      add.onclick = function () {
        cfg.ads.push({ id: 'ad' + Date.now(), slot: s.id, name: 'منتج جديد', desc: '', price: 10, oldPrice: null, badge: '', image: '', accent: '#e9b44c', active: true });
        render();
      };
      head.appendChild(add);
      wrap.appendChild(head);
      var grid = document.createElement('div'); grid.className = 'ads';
      cfg.ads.filter(function (a) { return a.slot === s.id; }).forEach(function (ad) { grid.appendChild(adCard(ad)); });
      wrap.appendChild(grid);
    });
  }

  function adCard(ad) {
    var el = $('adTpl').content.firstElementChild.cloneNode(true);
    var img = el.querySelector('img');
    img.src = ad.image || '';
    el.querySelector('.thumb').style.background = 'radial-gradient(circle at 50% 60%,' + (ad.accent || '#e9b44c') + '55, #1a1410 70%)';

    var sel = el.querySelector('[data-f=slot]');
    cfg.slots.forEach(function (s) { var o = document.createElement('option'); o.value = s.id; o.textContent = s.label; sel.appendChild(o); });

    el.querySelectorAll('[data-f]').forEach(function (inp) {
      var f = inp.dataset.f;
      if (f === 'file') {
        inp.onchange = function () { if (inp.files[0]) resizeImage(inp.files[0]).then(function (url) { ad.image = url; img.src = url; }); };
        return;
      }
      if (f === 'active') { inp.checked = ad.active !== false; inp.onchange = function () { ad.active = inp.checked; }; return; }
      inp.value = ad[f] === null || ad[f] === undefined ? '' : ad[f];
      inp.oninput = function () {
        var v = inp.value;
        if (f === 'price' || f === 'oldPrice') v = v === '' ? null : Number(v);
        ad[f] = v;
        if (f === 'slot') render();
      };
    });

    el.querySelector('[data-a=del]').onclick = function () {
      cfg.ads = cfg.ads.filter(function (a) { return a !== ad; }); render();
    };
    el.querySelector('[data-a=ai]').onclick = function () { aiWrite(ad, el, this); };
    return el;
  }

  /* ---------- تصغير الصورة قبل حفظها ---------- */
  function resizeImage(file) {
    return new Promise(function (resolve) {
      var r = new FileReader();
      r.onload = function () {
        var im = new Image();
        im.onload = function () {
          var max = 900, s = Math.min(1, max / Math.max(im.width, im.height));
          var c = document.createElement('canvas'); c.width = im.width * s; c.height = im.height * s;
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          var url = c.toDataURL('image/webp', .85);
          if (url.indexOf('data:image/webp') !== 0) url = c.toDataURL('image/png');
          resolve(url);
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }

  /* ---------- كتابة النص بالذكاء الاصطناعي ---------- */
  function aiWrite(ad, el, btn) {
    var key = $('aiKey').value.trim(), model = $('aiModel').value.trim() || 'gpt-4o-mini';
    if (!key) { toast('أدخل مفتاح OpenAI أولاً (في الأعلى)'); return; }
    lsSet(LS_AI, JSON.stringify({ key: key, model: model }));
    btn.disabled = true; btn.textContent = '...جاري الكتابة';
    var prompt = 'اكتب إعلاناً قصيراً لشاشة مطعم في السعودية بلهجة بيضاء جذابة.\n' +
      'المنتج: ' + ad.name + '\nالسعر: ' + ad.price + ' ' + (cfg.currency || '') + '\n' +
      'أرجع JSON فقط بالشكل: {"name":"اسم قصير جذاب","desc":"وصف لا يزيد عن 12 كلمة","badge":"شارة من كلمتين"}';
    fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({ model: model, temperature: 0.8, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: 'أنت كاتب إعلانات مطاعم محترف.' }, { role: 'user', content: prompt }] })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error.message);
      var out = JSON.parse(j.choices[0].message.content);
      ['name', 'desc', 'badge'].forEach(function (f) { if (out[f]) { ad[f] = out[f]; el.querySelector('[data-f=' + f + ']').value = out[f]; } });
      toast('تمت كتابة النص ✨');
    }).catch(function (e) { toast('خطأ: ' + e.message); })
      .then(function () { btn.disabled = false; btn.textContent = '✨ اكتب النص'; });
  }

  /* ---------- حفظ / تصدير / استيراد ---------- */
  function collect() {
    cfg.brand.name = $('brandName').value; cfg.brand.tagline = $('brandTagline').value;
    cfg.currency = $('currency').value; cfg.durationSec = Math.max(3, +$('duration').value || 8);
    cfg.version = (cfg.version || 0) + 1;
    return cfg;
  }

  $('save').onclick = function () {
    if (!lsSet(LS_OVERRIDE, JSON.stringify(collect()))) { toast('المساحة ممتلئة — استخدم صور أصغر'); return; }
    if ('BroadcastChannel' in window) new BroadcastChannel('ads').postMessage('update');
    toast('تم الحفظ — الشاشة تحدثت');
  };
  $('export').onclick = function () {
    var blob = new Blob([JSON.stringify(collect(), null, 2)], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ads.json'; a.click();
  };
  $('import').onchange = function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (t) { cfg = JSON.parse(t); render(); toast('تم الاستيراد — اضغط حفظ للتطبيق'); })
      .catch(function () { toast('الملف غير صالح'); });
  };
  $('reset').onclick = function () {
    try { localStorage.removeItem(LS_OVERRIDE); } catch (e) {}
    if ('BroadcastChannel' in window) new BroadcastChannel('ads').postMessage('update');
    load().then(function (j) { cfg = j; render(); toast('رجعنا لملف ads.json'); });
  };

  function esc(s) { var d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

  var ai = lsGet(LS_AI);
  if (ai) { try { ai = JSON.parse(ai); $('aiKey').value = ai.key || ''; $('aiModel').value = ai.model || ''; } catch (e) {} }

  load().then(function (j) { cfg = j; cfg.brand = cfg.brand || {}; render(); });
})();

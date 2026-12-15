/* إعلانات التطبيق — رحلتي مع الإنجليزية
   لائحة الشاشات المسموحة صريحة، وكل ما هو خارجها يخفي البانر فورًا.

   مسموح:
     1) الإعدادات (نافذة #journeySettingsModal)
     2) شاشة «أراجع كلماتي» والشارات (#mejDailyReview ظاهرة على الشاشة)
     3) شاشة النتيجة بعد تمرين (#app .card.quiz.center)
     4) صفحة التشخيص، صفحة اللعب (المحطات/خريطة التعلم)، صفحة المهارات

   ممنوع: داخل الدرس، داخل الألعاب، فوق خريطة الجزيرة، داخل الورقة،
   أثناء الاختبار، أثناء المراجعة — وأي شيت/نافذة أخرى.

   هذا الملف ما يعملش شي في المتصفح: يخرج فورًا إذا ما كانش جسر التطبيق موجود. */
(function (w, d) {
  'use strict';
  var A = w.AndroidAds;
  if (!A || typeof A.setBanner !== 'function') return;

  var PERSONALIZED_KEY = 'MEJ_ADS_PERSONALIZED_V1';
  var ALLOWED = { settings: 1, review: 1, result: 1, diagnostic: 1, levels: 1, skills: 1 };
  var lastState = 'init';
  var timer = null;

  function visibleFraction(el) {
    var r = el.getBoundingClientRect();
    if (!r || r.height <= 0) return 0;
    var vh = w.innerHeight || d.documentElement.clientHeight || 0;
    var top = Math.max(0, r.top), bottom = Math.min(vh, r.bottom);
    if (bottom <= top) return 0;
    return (bottom - top) / Math.min(r.height, vh);
  }

  /* الشاشة المسموحة الحالية، أو null. */
  function currentState() {
    try {
      if (d.getElementById('journeySettingsModal')) return 'settings';
      if (d.querySelector('.journey-modal')) return null;       // أي شيت/نافذة أخرى
      if (d.querySelector('#app .card.quiz.center')) return 'result';
      var panel = d.getElementById('mejDailyReview');
      if (panel && visibleFraction(panel) >= 0.25) return 'review';
      var nav = d.querySelector('.navbutton.active');
      var r = nav && nav.dataset ? nav.dataset.route : '';
      if (r === 'diagnostic' || r === 'skills' || r === 'levels') return r;
      return null;
    } catch (e) {
      return null;
    }
  }

  function apply() {
    var st = currentState();
    if (st !== lastState) {
      lastState = st;
      try { A.setBanner(!!ALLOWED[st]); } catch (e) {}
    }
    if (st === 'settings') injectSettingsCard();
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; apply(); }, 120);
  }

  /* ── قسم «إعدادات الإعلانات» داخل الإعدادات ─────────────────────── */
  function injectSettingsCard() {
    var inner = d.querySelector('#journeySettingsModal .journey-modal-inner');
    if (!inner || d.getElementById('mej-ad-settings-card')) return;
    var card = d.createElement('div');
    card.className = 'card';
    card.id = 'mej-ad-settings-card';
    card.setAttribute('data-mej-acc', '1');
    card.style.cssText = 'margin:12px 0;padding:14px';
    card.innerHTML =
      '<h3>📢 إعدادات الإعلانات</h3>' +
      '<p class="caption">التطبيق يعرض بانر إعلاني في شاشات محدودة فقط (الإعدادات، أراجع كلماتي، شاشة النتيجة). ' +
      'لا توجد إعلانات داخل الدروس أو الألعاب أو الاختبارات.</p>' +
      '<label style="display:flex;gap:8px;align-items:center;font-weight:800;margin:8px 0">' +
      '<input type="checkbox" id="mej-ads-personalized" style="width:20px;height:20px">' +
      '<span>السماح بالإعلانات المخصّصة</span></label>' +
      '<p class="caption">إذا تركتَه مغلقًا تُطلب إعلانات غير مخصّصة فقط.</p>' +
      '<div class="actions"><button type="button" class="btn light" onclick="window.MejAds&&window.MejAds.privacy()">🔒 خيارات الخصوصية</button></div>' +
      '<p class="caption" id="mej-ads-status" role="status"></p>';
    inner.appendChild(card);
    var box = card.querySelector('#mej-ads-personalized');
    box.checked = readPersonalized();
    box.addEventListener('change', function () {
      writePersonalized(box.checked);
      try { A.setPersonalized(box.checked); } catch (e) {}
      status(box.checked ? 'الإعلانات المخصّصة مفعّلة.' : 'الإعلانات غير مخصّصة.');
    });
    status(readPersonalized() ? 'الإعلانات المخصّصة مفعّلة.' : 'الإعلانات غير مخصّصة.');
    var diag = card.querySelector('#mej-ads-status');
    var refresh = document.createElement('button');
    refresh.type = 'button'; refresh.className = 'btn light';
    refresh.textContent = '🔄 حالة الإعلانات';
    refresh.style.marginTop = '6px';
    refresh.addEventListener('click', function () {
      try { diag.textContent = 'الحالة: ' + A.status(); } catch (e) { diag.textContent = 'تعذر قراءة الحالة'; }
    });
    card.querySelector('.actions').appendChild(refresh);
  }

  function status(msg) {
    var el = d.getElementById('mej-ads-status');
    if (el) el.textContent = msg;
  }
  function readPersonalized() {
    try { return localStorage.getItem(PERSONALIZED_KEY) === '1'; } catch (e) { return false; }
  }
  function writePersonalized(on) {
    try { localStorage.setItem(PERSONALIZED_KEY, on ? '1' : '0'); } catch (e) {}
  }

  w.MejAds = {
    sync: apply,
    privacy: function () { try { A.openPrivacyOptions(); } catch (e) {} },
    state: currentState,
    allowed: ALLOWED
  };

  /* ما نبعثش إشارة «مخصّص» قبل ما تكون الموافقة موجودة — الـSDK يتولاها. */
  try { A.setPersonalized(readPersonalized()); } catch (e) {}

  new MutationObserver(schedule).observe(d.body, { childList: true, subtree: true });
  w.addEventListener('scroll', schedule, { passive: true });
  w.addEventListener('resize', schedule);
  d.addEventListener('visibilitychange', schedule);
  setInterval(apply, 2000);
  apply();
})(window, document);

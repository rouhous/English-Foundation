'use strict';
/* بوابة المعلم — رحلتي مع الإنجليزية. الإعدادات والأسعار تأتي من الخادم، لا شيء منها مكتوب هنا. */
(function () {
  const CLIENT_ID = '825380653679-o9dn1pl3m19olr8de2edjl0hcnngm961.apps.googleusercontent.com';
  const API = 'https://xboracsbzikojobumcke.supabase.co/functions/v1/mej-portal';
  const SESSION = 'MEJ_TEACHER_PORTAL_V1';
  const $ = (id) => document.getElementById(id);
  const views = ['vAuth', 'vPlans', 'vPay', 'vPending', 'vCode', 'vActive'];
  let token = null, cfg = {}, plans = [], chosen = null, isAdmin = false, me = {};

  const show = (id) => { for (const v of views) $(v).classList.toggle('hide', v !== id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const toast = (t) => { $('toastText').textContent = t; $('toast').classList.remove('hide'); setTimeout(() => $('toast').classList.add('hide'), 2200); };
  const money = (v) => {
    const n = Math.round((Number(v) || 0) * 1000) / 1000;
    return String(n).replace('.', '\u066b').replace(/[0-9]/g, (d) => '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'[Number(d)]) + ' ر.ع';
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ar = (s) => String(s == null ? '' : s).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

  async function call(action, body = {}) {
    if (!token) throw Error('NO_TOKEN');
    const r = await fetch(API, {
      method: 'POST', mode: 'cors', cache: 'no-store', credentials: 'omit',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(15000)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok !== true) throw Error(d.error || 'HTTP_' + r.status);
    return d;
  }

  /* ---------- الدخول ---------- */
  function cached() {
    try {
      const s = JSON.parse(sessionStorage.getItem(SESSION) || 'null');
      if (!s || typeof s.token !== 'string' || Date.now() - s.at > 40 * 60 * 1000) return null;
      const p = JSON.parse(atob(s.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!Number.isFinite(p.exp) || p.exp * 1000 <= Date.now() + 5000) return null;
      return s.token;
    } catch (_) { return null; }
  }
  async function onCredential(resp) {
    if (!resp || typeof resp.credential !== 'string') { $('authStatus').textContent = 'تعذر تسجيل الدخول. حاول مرة أخرى.'; return; }
    token = resp.credential;
    sessionStorage.setItem(SESSION, JSON.stringify({ token, at: Date.now() }));
    try { sessionStorage.setItem('MEJ_STAFF_LOGIN_V2', JSON.stringify({ token, at: Date.now() })); } catch (_) {}
    await boot();
  }
  function renderSignIn() {
    show('vAuth');
    let tries = 0, done = false;
    const paint = () => {
      if (done) return true;
      if (!(window.google && window.google.accounts && window.google.accounts.id)) return false;
      try {
        const box = $('gsiBtn');
        box.replaceChildren();
        google.accounts.id.initialize({ client_id: CLIENT_ID, callback: onCredential, auto_select: false, cancel_on_tap_outside: true });
        google.accounts.id.renderButton(box, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: 300 });
        done = box.children.length > 0;
      } catch (_) { done = false; }
      return done;
    };
    const timer = setInterval(() => {
      tries++;
      if (paint()) { clearInterval(timer); $('authStatus').textContent = ''; return; }
      if (tries > 90) { clearInterval(timer); $('authStatus').textContent = '\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u0632\u0631 Google. \u0623\u0639\u062f \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0635\u0641\u062d\u0629.'; }
    }, 500);
    window.addEventListener('load', () => { if (paint()) clearInterval(timer); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && paint()) clearInterval(timer); });
  }

  async function boot() {
    try {
      const c = await call('config');
      cfg = c.portal || {}; plans = c.plans || []; isAdmin = c.isAdmin === true; me.email = c.email;
      const s = await call('my_status');
      isAdmin = isAdmin || s.isAdmin === true; me = { email: s.email, name: s.name };
      const qr = String(cfg.qr_path || '').trim();
      if (qr) { $('qrImg').src = qr; }
      $('qrImg').classList.toggle('hide', !qr);
      $('noQr').classList.toggle('hide', !!qr);
      $('periodNote').textContent = cfg.period_ar ? ('الأسعار ' + cfg.period_ar + '.') : '';
      $('payHint').textContent = cfg.transfer_hint_ar || '';
      $('seatsNote').textContent = cfg.seats_note_ar || '';
      $('vAdmin').classList.toggle('hide', !isAdmin);
      boot.retried = false;
      render(s);
    } catch (e) {
      const m = String(e.message || '');
      if (m === 'NO_TOKEN' || m === 'BAD_TOKEN' || m === 'EXPIRED' || m === 'BAD_AUD') { sessionStorage.removeItem(SESSION); token = null; renderSignIn(); return; }
      if (!boot.retried) { boot.retried = true; setTimeout(boot, 1500); return; }
      boot.retried = false;
      show('vAuth'); $('authStatus').textContent = 'تعذر الاتصال بالخدمة. أعد المحاولة بعد قليل.';
    }
  }

  function render(s) {
    let st = s.state || {};
    if (!st.activated && isAdmin) st = { activated: true, owner: true, teacher_name: s.name, license_type: 'owner_unlimited', students: null, used: 0, has_code: false };
    if (st.activated) { renderActive(st, s); show('vActive'); if (isAdmin) loadAdmin('pending'); return; }
    if (s.code) { renderCode(s.code); show('vCode'); if (isAdmin) loadAdmin('pending'); return; }
    const reqs = s.requests || [];
    if (reqs.some((r) => r.status === 'pending')) { renderPending(reqs); show('vPending'); if (isAdmin) loadAdmin('pending'); return; }
    renderPlans(reqs.find((r) => r.status === 'rejected') || null);
    show('vPlans');
    if (isAdmin) loadAdmin('pending');
  }

  /* ---------- الأسعار ---------- */
  function renderPlans(rejected) {
    chosen = null; $('toPay').disabled = true;
    const host = $('planList'); host.replaceChildren();
    for (const p of plans) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'plan'; b.dataset.key = p.plan_key;
      b.innerHTML = '<div><div class="n">' + esc(p.label_ar) + '</div><div class="muted">' + ar(p.students) + ' مقعدًا</div></div><div class="p">' + esc(money(p.amount_omr)) + '</div>';
      b.onclick = () => { chosen = p; for (const x of host.children) x.classList.toggle('on', x === b); $('toPay').disabled = false; };
      host.appendChild(b);
    }
    $('planStatus').textContent = rejected ? ('طلبك السابق لم يُقبل' + (rejected.admin_note ? ': ' + rejected.admin_note : '') + '. يمكنك إرسال طلب جديد.') : '';
  }
  $('toPay').onclick = () => {
    if (!chosen) return;
    $('paySummary').innerHTML = '<b>' + esc(chosen.label_ar) + '</b> · ' + esc(money(chosen.amount_omr)) + (cfg.period_ar ? ' ' + esc(cfg.period_ar) : '');
    $('amount').value = Number(chosen.amount_omr).toFixed(3);
    $('noQrAmount').textContent = money(chosen.amount_omr);
    $('transferDate').value = new Date().toISOString().slice(0, 10);
    $('payStatus').textContent = '';
    show('vPay');
  };
  $('backPlans').onclick = () => show('vPlans');
  $('copyAmount').onclick = async () => {
    const v = $('amount').value || '';
    try { await navigator.clipboard.writeText(v); toast('تم نسخ المبلغ ' + v + ' ر.ع'); } catch (_) { toast('المبلغ: ' + v + ' ر.ع'); }
  };

  /* ---------- الإيصال ---------- */
  function shrink(file) {
    return new Promise((resolve) => {
      if (!/^image\//.test(file.type)) return resolve(file);
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => {
        const max = 1600, scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => resolve(b && b.size < file.size ? new File([b], 'receipt.jpg', { type: 'image/jpeg' }) : file), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  $('receiptForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const st = $('payStatus'); st.textContent = '';
    const file = $('receipt').files[0];
    if (!chosen) return (st.textContent = 'اختر الباقة أولًا.');
    if (!file) return (st.textContent = 'أرفق صورة الإيصال.');
    if (file.size > 8 * 1024 * 1024) return (st.textContent = 'الصورة كبيرة. صوّرها بدقة أقل.');
    const btn = $('sendBtn'); btn.disabled = true; btn.textContent = 'جارٍ الإرسال…';
    try {
      const f = await shrink(file);
      const up = await call('receipt_upload', { mime: f.type || 'image/jpeg' });
      const put = await fetch(up.upload_url, { method: 'PUT', headers: { 'content-type': f.type || 'image/jpeg' }, body: f });
      if (!put.ok) throw Error('UPLOAD_FAILED');
      await call('submit_request', {
        plan_key: chosen.plan_key, sender_name: $('senderName').value.trim(),
        sender_account: $('senderAccount').value.trim(), transfer_date: $('transferDate').value,
        amount: $('amount').value, ref_no: $('refNo').value.trim(), note: $('note').value.trim(),
        receipt_path: up.path, mime: f.type || 'image/jpeg'
      });
      $('receiptForm').reset();
      await boot();
    } catch (e) {
      const m = { UPLOAD_FAILED: 'تعذر رفع الصورة. جرّب صورة أصغر أو اتصالًا آخر.', BAD_MIME: 'نوع الصورة غير مدعوم.', TOO_MANY_PENDING: 'عندك طلبات معلقة كثيرة.', BAD_RECEIPT: 'أعد إرفاق الصورة.' };
      st.textContent = m[e.message] || 'تعذر إرسال الطلب. حاول مرة أخرى.';
    }
    btn.disabled = false; btn.textContent = 'إرسال الطلب';
  };

  /* ---------- قيد المراجعة ---------- */
  function renderPending(reqs) {
    const host = $('pendingList'); host.replaceChildren();
    for (const r of reqs.filter((x) => x.status === 'pending')) {
      const d = document.createElement('div'); d.className = 'req';
      d.innerHTML = '<span class="chip">قيد المراجعة</span>' +
        '<div class="kv"><span>الطلاب</span><b>' + ar(r.students) + ' طالبًا</b></div>' +
        '<div class="kv"><span>المبلغ</span><b>' + esc(money(r.amount_omr)) + '</b></div>' +
        '<div class="kv"><span>تاريخ التحويل</span><b>' + esc(r.transfer_date || '—') + '</b></div>' +
        '<div class="kv"><span>أُرسل في</span><b>' + esc(new Date(r.submitted_at).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' })) + '</b></div>';
      host.appendChild(d);
    }
  }
  $('refreshStatus').onclick = () => boot();

  /* ---------- كود التفعيل ---------- */
  function renderCode(c) {
    $('codeValue').textContent = c.code;
    $('codeStatus').textContent = '';
    $('redeemBtn').disabled = false;
    $('redeemBtn').textContent = 'تفعيل حسابي الآن';
  }
  $('copyCode').onclick = async () => { try { await navigator.clipboard.writeText($('codeValue').textContent); toast('تم نسخ الكود'); } catch (_) {} };
  $('redeemBtn').onclick = async () => {
    const b = $('redeemBtn'); b.disabled = true; b.textContent = 'جارٍ التفعيل…';
    try {
      const d = await call('redeem', { code: $('codeValue').textContent });
      const s = d.result && d.result.status;
      if (s === 'activated' || s === 'renewed') { toast('تم تفعيل حسابك'); await boot(); return; }
      const msg = { invalid: 'الكود غير صحيح.', used: 'هذا الكود مستعمل.', not_yours: 'هذا الكود ليس لحسابك.', expired: 'انتهت صلاحية الكود.' };
      $('codeStatus').textContent = msg[s] || 'تعذر التفعيل.';
    } catch (_) { $('codeStatus').textContent = 'تعذر الاتصال. حاول مرة أخرى.'; }
    b.disabled = false; b.textContent = 'تفعيل حسابي الآن';
  };

  /* ---------- الحساب المفعّل ---------- */
  function renderActive(st, s) {
    const host = $('activeInfo'); host.replaceChildren();
    const plan = plans.find((p) => Number(p.students) === Number(st.students));
    const kv = (k, v) => { const d = document.createElement('div'); d.className = 'kv'; d.innerHTML = '<span>' + esc(k) + '</span><b>' + esc(v) + '</b>'; return d; };
    host.appendChild(kv('المعلم', st.teacher_name || s.name || '—'));
    host.appendChild(kv('الحساب', s.email || '—'));
    const unlimited = st.students == null;
    host.appendChild(kv('الباقة', st.owner ? 'حساب المالك · بلا حدود' : (plan ? plan.label_ar : 'حتى ' + ar(st.students) + ' طالبًا') + (cfg.period_ar ? ' · ' + cfg.period_ar : '')));
    if (!st.owner) host.appendChild(kv('المقاعد المستعملة', unlimited ? ar(st.used || 0) + ' طالبًا' : ar(st.used || 0) + ' من ' + ar(st.students || 0)));
    if (st.school_name) host.appendChild(kv('المدرسة', st.school_name));
    const stu = document.getElementById('myStudents');
    if (stu) stu.classList.toggle('hide', !!st.owner);
    $('activeTitle').textContent = st.owner ? 'حساب المالك' : 'حسابك مفعّل';
    $('studentCodeBox').classList.add('hide'); $('copyStudentCode').classList.add('hide');
    $('activeStatus').textContent = st.owner ? '' : (st.has_code ? '' : 'لا يوجد رمز طلاب بعد. اكتب ستة أرقام واحفظها.');
    const cb = document.getElementById('codeBlock'); if (cb) cb.classList.toggle('hide', !!st.owner);
    const sn = document.getElementById('seatsNote'); if (sn) sn.classList.toggle('hide', !!st.owner || !sn.textContent);
    loadRoster();
  }
  function relDays(iso){
    const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    if (!isFinite(d)) return '—';
    if (d <= 0) return 'اليوم';
    if (d === 1) return 'أمس';
    if (d < 30) return 'قبل ' + ar(d) + ' يوم';
    return 'قبل ' + ar(Math.floor(d / 30)) + ' شهر';
  }
  const maskName = (n) => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? p[0] + ' …' : (p[0] || '—'); };
  const clsLabel = (c) => { const t = String(c == null ? '' : c).trim(); return t ? ('الصف ' + t.replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d])) : 'الصف —'; };
  function studentRow(st, masked){
    const el = document.createElement('div'); el.className = 'stu';
    const trial = st.kind === 'trial';
    const stopped = (Date.now() - new Date(st.updated).getTime()) / 86400000 > 14;
    const chip = trial ? '<span class="chip">مستورد</span>' : (stopped ? '<span class="chip no">متوقف</span>' : '<span class="chip ok">نشيط</span>');
    const meta = trial
      ? clsLabel(st.class) + ' · ' + ar(st.stars || 0) + ' نقطة · المرحلة ' + ar(st.level || 0) + ' · صف مستورد من ملف'
      : clsLabel(st.class) + ' · ' + ar(st.stars || 0) + ' نقطة · المرحلة ' + ar(st.level || 0) + ' · آخر نشاط ' + esc(relDays(st.updated));
    el.innerHTML = '<div class="stu-top"><b>' + esc(masked ? maskName(st.name) : (st.name || 'طالب')) + '</b>' + chip + '</div>' +
      '<div class="stu-meta">' + meta + '</div>';
    const det = document.createElement('div'); det.className = 'stu-det hide';
    const pct = st.attempts ? Math.round(100 * (st.correct || 0) / st.attempts) : null;
    det.innerHTML = trial
      ? '<div class="kv"><span>المصدر</span><b>ملف مستورد، بلا نشاط في التطبيق</b></div>' +
        '<div class="kv"><span>النقاط</span><b>' + ar(st.stars || 0) + '</b></div>' +
        '<div class="kv"><span>أعلى مرحلة</span><b>' + ar(st.level || 0) + '</b></div>'
      : '<div class="kv"><span>المحاولات</span><b>' + ar(st.attempts || 0) + '</b></div>' +
      '<div class="kv"><span>نسبة الإجابات الصحيحة</span><b>' + (pct == null ? '—' : ar(pct) + '٪') + '</b></div>' +
      '<div class="kv"><span>المهارات المتقنة</span><b>' + ar(st.mastered || 0) + '</b></div>' +
      '<div class="kv"><span>محاولات هذا الأسبوع</span><b>' + ar(st.weekly || 0) + '</b></div>' +
      '<div class="kv"><span>التشخيص</span><b>' + (st.diagnostic ? 'تم' : 'لم يتم') + '</b></div>' +
      '<div class="kv"><span>مراحل تحت ٥٠٪</span><b>' + ((st.weak && st.weak.length) ? st.weak.slice(0, 8).map(ar).join('، ') : 'لا شيء') + '</b></div>';
    el.appendChild(det);
    el.onclick = () => det.classList.toggle('hide');
    return el;
  }
  async function loadRoster(){
    const host = document.getElementById('roster');
    if (!host) return;
    host.textContent = 'جار تحميل الطلاب…';
    try {
      const d = await call('roster');
      const r = d.roster || { groups: [] };
      const groups = r.groups || [];
      const all = groups.reduce((a, g) => a.concat(g.students || []), []);
      host.replaceChildren();
      const totals = document.createElement('div'); totals.className = 'pill';
      const days = (s) => (Date.now() - new Date(s.updated).getTime()) / 86400000;
      const live = all.filter((s) => s.kind !== 'trial');
      const imported = all.length - live.length;
      const active = live.filter((s) => days(s) <= 7).length;
      const stopped = live.filter((s) => days(s) > 14).length;
      const avg = live.length ? Math.round(live.reduce((a, s) => a + (s.stars || 0), 0) / live.length) : 0;
      totals.innerHTML = '<b>' + ar(live.length) + '</b> مسجّلًا في التطبيق' +
        (imported ? ' · <b>' + ar(imported) + '</b> مستوردًا من ملف' : '') +
        ' · نشيط في ٧ أيام: <b>' + ar(active) + '</b> · متوقف أكثر من ١٤ يوم: <b>' + ar(stopped) + '</b> · متوسط النقاط: <b>' + ar(avg) + '</b>';
      host.appendChild(totals);
      const src = document.createElement('p'); src.className = 'muted';
      src.textContent = 'المصدر: سجل تقدّم الطلاب في قاعدة البوابة (' + ar(live.length) + ' صفًا)' + (imported ? ' + ملف المدرسة المستورد (' + ar(imported) + ' صفوف)' : '') + '. الأسماء مقنّعة في عرض المالك.';
      host.appendChild(src);
      if (!all.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'لا يوجد طلاب مسجّلون بعد.'; host.appendChild(p); return; }
      for (const g of groups) {
        if (r.scope === 'all' || groups.length > 1) {
          const glive = (g.students || []).filter((s) => s.kind !== 'trial').length;
          const gtrial = (g.students || []).length - glive;
          const bits = [];
          if (g.teacher_email) bits.push(esc(g.teacher_email)); else bits.push('طلاب على ترخيص المالك، بلا حساب معلم مرتبط');
          bits.push(glive ? ar(glive) + ' مسجّلًا' : '');
          bits.push(gtrial ? ar(gtrial) + ' مستوردًا' : '');
          if (!glive && !gtrial) bits.push('لا طلاب بعد');
          bits.push(g.seats == null ? 'سقف غير محدود' : 'سقف الحساب ' + ar(g.seats));
          const h = document.createElement('div'); h.className = 'grp';
          h.innerHTML = '<b>' + (g.teacher_name ? esc(g.teacher_name) : 'بلا حساب معلم') + '</b><span class="muted">' + bits.filter(Boolean).join(' · ') + '</span>';
          host.appendChild(h);
        }
        for (const s of (g.students || [])) host.appendChild(studentRow(s, r.scope === 'all'));
      }
    } catch (e) { host.textContent = 'تعذر تحميل الطلاب. حدّث الصفحة.'; }
  }

  $('saveStudentCode').onclick = async () => {
    const code = ($('studentCode').value || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[^0-9]/g, '');
    if (!/^[0-9]{6}$/.test(code)) { $('activeStatus').textContent = 'الرمز ستة أرقام.'; return; }
    $('activeStatus').textContent = 'جارٍ الحفظ…';
    try {
      const d = await call('set_student_code', { code });
      const st = d.result && d.result.status;
      if (st === 'ok') {
        $('studentCodeValue').textContent = code;
        $('studentCodeBox').classList.remove('hide');
        $('copyStudentCode').classList.remove('hide');
        $('activeStatus').textContent = 'حُفظ الرمز. شاركه مع طلابك.';
      } else {
        $('activeStatus').textContent = st === 'taken' ? 'هذا الرمز مستعمل عند معلم آخر. اختر غيره.' : st === 'not_activated' ? 'حسابك غير مفعّل بعد.' : 'تعذر حفظ الرمز.';
      }
    } catch (_) { $('activeStatus').textContent = 'تعذر الاتصال. حاول مرة أخرى.'; }
  };
  $('copyStudentCode').onclick = async () => { try { await navigator.clipboard.writeText($('studentCodeValue').textContent); toast('تم نسخ رمز الطلاب'); } catch (_) {} };
  $('renewBtn').onclick = () => { renderPlans(null); show('vPlans'); };

  /* ---------- الإدارة ---------- */
  async function loadAdmin(status) {
    const host = $('adminList'); host.textContent = 'جار التحميل…';
    try {
      const d = await call('admin_list', { status });
      host.replaceChildren();
      if (!d.requests.length) { host.textContent = 'لا توجد طلبات.'; return; }
      for (const r of d.requests) {
        const box = document.createElement('div'); box.className = 'req';
        const chip = r.status === 'pending' ? '<span class="chip">بانتظار المراجعة</span>' : r.status === 'verified' ? '<span class="chip ok">مؤكَّد</span>' : '<span class="chip no">مرفوض</span>';
        box.innerHTML = chip +
          '<div class="kv"><span>المعلم</span><b>' + esc(r.teacher_name || '—') + '</b></div>' +
          '<div class="kv"><span>البريد</span><b dir="ltr">' + esc(r.google_email || '—') + '</b></div>' +
          '<div class="kv"><span>الطلاب</span><b>' + ar(r.students) + ' · ' + esc(money(r.amount_omr)) + '</b></div>' +
          '<div class="kv"><span>صاحب التحويل</span><b>' + esc(r.sender_name || '—') + '</b></div>' +
          '<div class="kv"><span>الهاتف/الحساب</span><b dir="ltr">' + esc(r.sender_account || '—') + '</b></div>' +
          '<div class="kv"><span>تاريخ التحويل</span><b>' + esc(r.transfer_date || '—') + '</b></div>' +
          '<div class="kv"><span>رقم العملية</span><b dir="ltr">' + esc(r.ref_no || '—') + '</b></div>' +
          '<div class="kv"><span>وصل في</span><b>' + esc(new Date(r.submitted_at).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' })) + '</b></div>';
        if (r.receipt_url) {
          const img = document.createElement('img'); img.src = r.receipt_url; img.alt = 'إيصال';
          img.onclick = () => window.open(r.receipt_url, '_blank', 'noopener');
          box.appendChild(img);
        }
        if (r.status === 'pending') {
          const row = document.createElement('div'); row.className = 'row';
          const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn small'; ok.textContent = 'تأكيد وإصدار الكود';
          const no = document.createElement('button'); no.type = 'button'; no.className = 'btn alt small'; no.textContent = 'رفض';
          ok.onclick = async () => {
            ok.disabled = true; no.disabled = true; ok.textContent = 'جارٍ الإصدار…';
            try {
              const v = await call('admin_verify', { request_id: r.id });
              const line = document.createElement('div'); line.className = 'code'; line.innerHTML = '<b>' + esc(v.code) + '</b>';
              box.appendChild(line);
              const note = document.createElement('p'); note.className = 'muted';
              note.textContent = 'أُصدر الكود لـ ' + v.email + ' — يظهر له في بوابته، ويمكنك إرساله له.';
              box.appendChild(note);
              const cp = document.createElement('button'); cp.type = 'button'; cp.className = 'btn alt small'; cp.textContent = 'نسخ الكود';
              cp.onclick = () => navigator.clipboard && navigator.clipboard.writeText(v.code);
              box.appendChild(cp);
              ok.remove(); no.remove();
            } catch (e) { ok.disabled = false; no.disabled = false; ok.textContent = 'تأكيد وإصدار الكود'; $('adminStatus').textContent = 'تعذر الإصدار: ' + e.message; }
          };
          no.onclick = async () => {
            const why = prompt('سبب الرفض (يظهر للمعلم):') || '';
            ok.disabled = true; no.disabled = true;
            try { await call('admin_reject', { request_id: r.id, note: why }); await loadAdmin(status); }
            catch (_) { ok.disabled = false; no.disabled = false; $('adminStatus').textContent = 'تعذر الرفض.'; }
          };
          row.appendChild(ok); row.appendChild(no); box.appendChild(row);
        }
        host.appendChild(box);
      }
    } catch (e) { host.textContent = 'تعذر تحميل الطلبات: ' + e.message; }
  }
  document.querySelectorAll('[data-admin]').forEach((b) => { b.onclick = () => loadAdmin(b.dataset.admin); });

  /* ---------- بدء ---------- */
  const t = cached();
  if (t) { token = t; boot(); } else renderSignIn();
})();

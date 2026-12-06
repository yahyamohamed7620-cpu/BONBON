/* BonBon — لوحة التحكم */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const egp = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج';
  const view = $('#view');
  const STATUS = { new: 'جديد', confirmed: 'متأكد', shipped: 'اتشحن', delivered: 'اتسلم', cancelled: 'ملغي', returned: 'مرتجع' };
  let token = localStorage.getItem('bb_admin') || '';
  let cats = [];

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { logout(); throw new Error('انتهت الجلسة، سجل دخول تاني'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'حصلت مشكلة');
    return d;
  }
  function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.classList.toggle('bad', !!bad); t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2800); }
  const fail = (e) => toast(e.message, true);

  // ---------- دخول ----------
  let setupMode = false;
  async function logout() {
    token = ''; localStorage.removeItem('bb_admin'); $('#app').hidden = true; $('#login').hidden = false;
    try { setupMode = (await (await fetch('/api/admin/status')).json()).setup_needed; } catch { setupMode = false; }
    $('#setupNote').hidden = $('#pw2Wrap').hidden = !setupMode;
    $('#pwLabel').textContent = setupMode ? 'كلمة السر الجديدة' : 'كلمة السر';
    $('#pw').autocomplete = setupMode ? 'new-password' : 'current-password';
    $('#loginBtn').textContent = setupMode ? 'حفظ ودخول' : 'دخول';
    $('#pw').focus();
  }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault(); $('#loginErr').textContent = '';
    if (setupMode) {
      if ($('#pw').value.length < 6) { $('#loginErr').textContent = 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل'; return; }
      if ($('#pw').value !== $('#pw2').value) { $('#loginErr').textContent = 'الكلمتين مش زي بعض'; return; }
    }
    try {
      const r = await fetch(setupMode ? '/api/admin/setup' : '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      token = d.token; localStorage.setItem('bb_admin', token); start();
    } catch (err) { $('#loginErr').textContent = err.message; }
  };
  $('#logout').onclick = logout;

  // ---------- مودال ----------
  function modal(title, html) { $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').hidden = false; return $('#modalBody'); }
  const closeModal = () => { $('#modal').hidden = true; };
  $('#modalClose').onclick = closeModal;
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeModal());

  // ---------- تبويبات ----------
  const TABS = { dash, orders, products, categories, coupons, shipping, settings };
  let tab = 'dash';
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); };
  function show(t) { tab = t; $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); location.hash = t; TABS[t]().catch(fail); }

  async function start() {
    $('#login').hidden = true; $('#app').hidden = false;
    try { cats = await api('GET', '/api/admin/categories'); } catch (e) { return; }
    show(TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'dash');
    refreshPending();
    setInterval(refreshPending, 60_000);
  }
  async function refreshPending() {
    try { const s = await api('GET', '/api/admin/stats'); const p = $('#pendingPill'); p.textContent = s.pending; p.hidden = !s.pending; } catch {}
  }

  // ================= الرئيسية =================
  async function dash() {
    view.innerHTML = '<h1>الرئيسية</h1><p class="muted">بنحمّل…</p>';
    const s = await api('GET', '/api/admin/stats');
    const days = [];
    for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days.push(s.daily.find((x) => x.d === d) || { d, n: 0, t: 0 }); }
    const max = Math.max(1, ...days.map((d) => d.t));
    view.innerHTML = `<div class="head"><h1>أهلاً 👋</h1><button class="btn btn-ghost" id="toOrders">الطلبات المستنية (${s.pending})</button></div>
      <div class="cards">
        <div class="stat"><span>طلبات النهارده</span><b>${s.today.n}</b><span>${egp(s.today.t)}</span></div>
        <div class="stat"><span>طلبات الشهر</span><b>${s.month.n}</b><span>${egp(s.month.t)}</span></div>
        <div class="stat"><span>محتاجة تأكيد أو شحن</span><b>${s.pending}</b></div>
        <div class="stat"><span>ربح تقريبي (المسلّم)</span><b>${egp(s.delivered_profit)}</b><span class="small">للمنتجات اللي ليها سعر مورد</span></div>
      </div>
      <div class="two">
        <div class="panel"><h3>المبيعات آخر 14 يوم</h3><div class="chart">${days.map((d) => `<div title="${d.d}: ${d.n} طلب — ${egp(d.t)}"><i style="height:${(d.t / max) * 100}%"></i>${d.d.slice(8)}</div>`).join('')}</div></div>
        <div class="panel"><h3>الأكثر مبيعاً</h3>${s.top.map((p, i) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span>${i + 1}. ${esc(p.name)} <span class="muted small">${esc(p.sku)}</span></span><b>${p.sold_count}</b></div>`).join('')}</div>
      </div>
      <div class="panel"><h3>ألوان قربت تخلص (٢ أو أقل)</h3>
        ${s.low_stock.length ? `<div class="table-wrap"><table><thead><tr><th>المنتج</th><th>اللون</th><th>كود المورد</th><th>المتاح</th></tr></thead><tbody>
          ${s.low_stock.map((l) => `<tr><td>${esc(l.name)} <span class="muted small">${esc(l.sku)}</span></td><td>${esc(l.color)}</td><td>${esc(l.supplier_code || '—')}</td><td><b style="color:${l.stock ? 'inherit' : 'var(--err)'}">${l.stock}</b></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">كل الألوان متوفرة 👌</p>'}</div>`;
    $('#toOrders').onclick = () => show('orders');
  }

  // ================= الطلبات =================
  let orderFilter = { status: '', q: '' };
  async function orders() {
    view.innerHTML = `<div class="head"><h1>الطلبات</h1>
        <div class="bar" style="margin:0"><button class="btn btn-ghost" id="supplierBtn">تجميع طلبية المورد</button><button class="btn btn-ghost" id="csvBtn">تصدير Excel</button></div></div>
      <div class="bar"><select id="fStatus"><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <input id="fQ" placeholder="بحث بالكود أو الاسم أو الموبايل" value="${esc(orderFilter.q)}"></div>
      <div id="olist"><p class="muted">بنحمّل…</p></div>`;
    $('#fStatus').value = orderFilter.status;
    $('#fStatus').onchange = (e) => { orderFilter.status = e.target.value; load(); };
    let t; $('#fQ').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { orderFilter.q = e.target.value.trim(); load(); }, 300); };
    $('#csvBtn').onclick = async () => {
      const r = await fetch('/api/admin/orders.csv', { headers: { Authorization: 'Bearer ' + token } });
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'bonbon-orders.csv'; a.click();
    };
    $('#supplierBtn').onclick = supplierSummary;
    let list = [];
    async function load() {
      list = await api('GET', '/api/admin/orders?' + new URLSearchParams(orderFilter));
      $('#olist').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>الكود</th><th>التاريخ</th><th>العميلة</th><th>المحافظة</th><th>المنتجات</th><th>الإجمالي</th><th>الدفع</th><th>الحالة</th></tr></thead><tbody>
        ${list.map((o, i) => `<tr class="click" data-i="${i}"><td><b dir="ltr">${esc(o.code)}</b></td><td class="small">${esc(o.created_at.slice(0, 16))}</td>
          <td>${esc(o.customer_name)}<br><span class="small muted" dir="ltr">${esc(o.phone)}</span></td><td>${esc(o.governorate)}</td>
          <td class="small">${o.items.map((l) => `${esc(l.name)} (${esc(l.color)}) ×${l.qty}`).join('<br>')}</td><td><b>${egp(o.total)}</b></td>
          <td class="small">${esc(o.payment_label)}${o.payment_ref ? `<br><span dir="ltr">${esc(o.payment_ref)}</span>` : ''}</td><td><span class="st st-${o.status}">${esc(o.status_label)}</span></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="panel muted">مفيش طلبات هنا لسه.</div>';
    }
    $('#olist').onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) orderDetail(list[+r.dataset.i], load); };
    await load();
  }

  function orderDetail(o, reload) {
    const waText = `أهلاً ${o.customer_name.split(' ')[0]} 🌸 معاكي بون بون. بنأكد طلبك رقم ${o.code}:\n${o.items.map((l) => `• ${l.name} (${l.color}) × ${l.qty}`).join('\n')}\nالإجمالي ${o.total} جنيه شامل الشحن.\nالعنوان: ${o.governorate} - ${o.city} - ${o.address}\nنأكد؟`;
    const intl = '2' + o.phone;
    const body = modal('طلب ' + o.code, `
      <div id="printArea">
        <div class="grid2">
          <dl class="kv"><dt>العميلة</dt><dd><b>${esc(o.customer_name)}</b></dd><dt>الموبايل</dt><dd dir="ltr" style="text-align:right">${esc(o.phone)}${o.alt_phone ? ' / ' + esc(o.alt_phone) : ''}</dd>
            <dt>العنوان</dt><dd>${esc(o.governorate)} — ${esc(o.city)}<br>${esc(o.address)}</dd>${o.notes ? `<dt>ملاحظات</dt><dd>${esc(o.notes)}</dd>` : ''}</dl>
          <dl class="kv"><dt>التاريخ</dt><dd>${esc(o.created_at)}</dd><dt>الدفع</dt><dd>${esc(o.payment_label)} ${o.payment_ref ? `<span dir="ltr">(${esc(o.payment_ref)})</span>` : ''}</dd>
            ${o.coupon ? `<dt>كود خصم</dt><dd>${esc(o.coupon)}</dd>` : ''}</dl>
        </div>
        <div class="table-wrap" style="margin:14px 0"><table><thead><tr><th>المنتج</th><th>اللون</th><th>كود المورد</th><th>الكمية</th><th>السعر</th></tr></thead><tbody>
          ${o.items.map((l) => `<tr><td>${esc(l.name)} <span class="muted small">${esc(l.sku)}</span></td><td><span class="sw" style="background:${esc(l.hex)}"></span> ${esc(l.color)}</td><td>${esc(l.supplier_code || '—')}</td><td>${l.qty}</td><td>${egp(l.line_total)}</td></tr>`).join('')}
        </tbody></table></div>
        <dl class="kv" style="max-width:300px;margin-inline-start:auto"><dt>المنتجات</dt><dd>${egp(o.subtotal)}</dd>${o.discount ? `<dt>خصم</dt><dd>− ${egp(o.discount)}</dd>` : ''}<dt>الشحن</dt><dd>${egp(o.shipping)}</dd><dt><b>الإجمالي</b></dt><dd><b>${egp(o.total)}</b></dd></dl>
      </div>
      <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
      <div class="grid2">
        <div class="field"><label>الحالة</label><select id="oStatus">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <p class="small muted">الإلغاء أو المرتجع بيرجّع الكمية للمخزون تلقائياً.</p></div>
        <div class="field"><label>ملاحظة داخلية</label><textarea id="oNote" rows="2" placeholder="مثلاً: رقم بوليصة الشحن">${esc(o.admin_note)}</textarea></div>
      </div>
      <div class="bar"><button class="btn" id="oSave">حفظ</button>
        <a class="btn btn-wa" target="_blank" rel="noopener" href="https://wa.me/${intl}?text=${encodeURIComponent(waText)}">رسالة تأكيد واتساب</a>
        <a class="btn btn-ghost" href="tel:${esc(o.phone)}">اتصال</a>
        <button class="btn btn-ghost" id="oPrint">طباعة</button></div>`);
    $('#oPrint', body).onclick = () => window.print();
    $('#oSave', body).onclick = async () => {
      try { await api('PATCH', '/api/admin/orders/' + o.id, { status: $('#oStatus').value, admin_note: $('#oNote').value }); toast('اتحفظ'); closeModal(); reload(); refreshPending(); }
      catch (e) { fail(e); }
    };
  }

  async function supplierSummary() {
    const list = await api('GET', '/api/admin/orders?status=confirmed');
    const agg = {};
    for (const o of list) for (const l of o.items) {
      const k = (l.supplier_code || l.sku) + '|' + l.color;
      agg[k] = agg[k] || { code: l.supplier_code || `(${l.sku})`, name: l.name, color: l.color, qty: 0 };
      agg[k].qty += l.qty;
    }
    const rows = Object.values(agg).sort((a, b) => a.code.localeCompare(b.code));
    const text = rows.length ? 'طلبية بون بون\n' + rows.map((r) => `كود ${r.code} — ${r.color} × ${r.qty}`).join('\n') + `\nإجمالي القطع: ${rows.reduce((s, r) => s + r.qty, 0)}` : '';
    const body = modal('تجميع طلبية المورد', rows.length ? `
      <p class="muted">ده مجموع القطع في كل الطلبات اللي حالتها "متأكد" (${list.length} طلب). انسخه وابعته للمورد على تليجرام.</p>
      <div class="supplier-box" id="supText">${esc(text)}</div>
      <div class="bar" style="margin-top:12px"><button class="btn" id="copySup">نسخ</button></div>`
      : '<p class="muted">مفيش طلبات متأكدة دلوقتي. أكد الطلبات الأول من صفحة الطلبات.</p>');
    const c = $('#copySup', body);
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(text); toast('اتنسخ ✓'); } catch { toast('انسخه يدوي', true); } };
  }

  // ================= المنتجات =================
  async function products() {
    view.innerHTML = `<div class="head"><h1>المنتجات</h1><button class="btn btn-pink" id="newP">+ منتج جديد</button></div><div class="bar"><input id="pq" placeholder="بحث بالاسم أو الكود"></div><div id="plist"></div>`;
    let all = await api('GET', '/api/admin/products');
    const draw = () => {
      const q = $('#pq').value.trim();
      const list = all.filter((p) => !q || (p.name + p.sku + (p.supplier_code || '')).includes(q));
      $('#plist').innerHTML = `<div class="table-wrap"><table><thead><tr><th></th><th>المنتج</th><th>القسم</th><th>السعر</th><th>سعر المورد</th><th>الألوان والمخزون</th><th>مبيعات</th><th></th></tr></thead><tbody>
        ${list.map((p) => { const im = p.colors.find((c) => c.images.length)?.images[0];
          return `<tr class="click ${p.active ? '' : 'off'}" data-id="${p.id}"><td>${im ? `<img class="thumb" src="${esc(im)}" alt="">` : `<div class="thumb" style="background:${esc(p.colors[0]?.hex)}"></div>`}</td>
          <td><b>${esc(p.name)}</b>${p.featured ? ' ⭐' : ''}${p.active ? '' : ' <span class="small">(مخفي)</span>'}<br><span class="small muted">${esc(p.sku)}${p.supplier_code ? ' • مورد: ' + esc(p.supplier_code) : ''}</span></td>
          <td>${esc(p.category?.name || '—')}</td><td>${egp(p.price)}</td><td>${p.supplier_price ? egp(p.supplier_price) + `<br><span class="small muted">ربح ${egp(p.price - p.supplier_price)}</span>` : '—'}</td>
          <td class="small">${p.colors.map((c) => `<span class="sw" style="background:${esc(c.hex)}"></span> ${esc(c.name)}: <b style="color:${c.stock ? 'inherit' : 'var(--err)'}">${c.stock}</b>`).join('<br>')}</td>
          <td>${p.sold_count}</td><td><button class="btn btn-sm btn-ghost">تعديل</button></td></tr>`; }).join('')}
      </tbody></table></div>`;
    };
    draw();
    $('#pq').oninput = draw;
    $('#plist').onclick = (e) => { const r = e.target.closest('[data-id]'); if (r) productForm(all.find((p) => p.id === +r.dataset.id), async () => { all = await api('GET', '/api/admin/products'); draw(); }); };
    $('#newP').onclick = () => productForm(null, async () => { all = await api('GET', '/api/admin/products'); draw(); });
  }

  function productForm(p, done) {
    const isNew = !p;
    p = p || { name: '', sku: '', supplier_code: '', supplier_price: '', price: '', compare_price: '', description: '', category: null, dimensions: '', material: '', featured: false, active: true,
      colors: [{ name: 'بينك', hex: '#F4A7B9', stock: 5, images: [] }] };
    let colors = JSON.parse(JSON.stringify(p.colors));
    const body = modal(isNew ? 'منتج جديد' : 'تعديل: ' + p.name, `
      <form id="pf">
        <div class="grid2">
          <div class="field"><label>اسم المنتج *</label><input name="name" required value="${esc(p.name)}"></div>
          <div class="field"><label>القسم</label><select name="category_id"><option value="">بدون</option>${cats.map((c) => `<option value="${c.id}" ${p.category?.id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        </div>
        <div class="grid3">
          <div class="field"><label>سعر البيع *</label><input name="price" type="number" min="1" required value="${esc(p.price)}"></div>
          <div class="field"><label>السعر قبل الخصم</label><input name="compare_price" type="number" min="0" value="${esc(p.compare_price || '')}"></div>
          <div class="field"><label>كود المنتج (SKU)</label><input name="sku" value="${esc(p.sku)}" placeholder="يتعمل تلقائي لو سبته فاضي"></div>
        </div>
        <div class="grid3">
          <div class="field"><label>كود المورد</label><input name="supplier_code" value="${esc(p.supplier_code)}" placeholder="مثلاً 19C"></div>
          <div class="field"><label>سعر المورد (أونلاين)</label><input name="supplier_price" type="number" min="0" value="${esc(p.supplier_price || '')}"></div>
          <div class="field"><label>هامش الربح</label><input id="margin" disabled></div>
        </div>
        <div class="field"><label>الوصف</label><textarea name="description" rows="3">${esc(p.description)}</textarea></div>
        <div class="grid2">
          <div class="field"><label>المقاس</label><input name="dimensions" value="${esc(p.dimensions)}" placeholder="24 × 15 × 8 سم"></div>
          <div class="field"><label>الخامة</label><input name="material" value="${esc(p.material)}"></div>
        </div>
        <div class="bar"><label class="check"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}> مميز في الرئيسية</label>
          <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> ظاهر في المتجر</label></div>
        <h3 style="margin-top:8px">الألوان والصور والمخزون</h3>
        <p class="small muted">كل لون ليه صوره ومخزونه. أول صورة بتظهر في الكارت.</p>
        <div id="colors"></div>
        <button type="button" class="btn btn-ghost btn-sm" id="addColor">+ لون</button>
        <div class="err" id="pfErr" style="margin-top:10px"></div>
        <div class="bar" style="margin-top:12px"><button class="btn btn-pink">${isNew ? 'إضافة المنتج' : 'حفظ التعديلات'}</button>
          ${isNew ? '' : '<button type="button" class="btn btn-danger" id="delP">إخفاء المنتج</button>'}</div>
      </form>`);
    const f = $('#pf', body);
    const margin = () => { const a = +f.price.value, b = +f.supplier_price.value; $('#margin', body).value = a && b ? `${a - b} ج (${Math.round(((a - b) / a) * 100)}٪)` : '—'; };
    f.price.oninput = f.supplier_price.oninput = margin; margin();

    function drawColors() {
      $('#colors', body).innerHTML = colors.map((c, i) => `<div class="color-row" data-c="${i}">
        <div class="top"><input type="color" data-k="hex" value="${esc(c.hex)}" aria-label="اللون">
          <div><label>اسم اللون</label><input data-k="name" value="${esc(c.name)}"></div>
          <div><label>المخزون</label><input data-k="stock" type="number" min="0" value="${c.stock}"></div>
          <button type="button" class="btn btn-sm btn-danger" data-del="${i}" ${colors.length < 2 ? 'disabled' : ''}>حذف</button></div>
        <div class="imgs">${c.images.map((u, j) => `<div class="im"><img src="${esc(u)}" alt=""><button type="button" data-rmimg="${i}:${j}" aria-label="حذف الصورة">✕</button></div>`).join('')}
          <label class="up" title="رفع صور">+<input type="file" accept="image/*" multiple hidden data-up="${i}"></label></div></div>`).join('');
    }
    drawColors();
    $('#colors', body).addEventListener('input', (e) => {
      const row = e.target.closest('[data-c]'), k = e.target.dataset.k;
      if (row && k) colors[+row.dataset.c][k] = k === 'stock' ? +e.target.value : e.target.value;
    });
    $('#colors', body).addEventListener('click', (e) => {
      const d = e.target.closest('[data-del]'), r = e.target.closest('[data-rmimg]');
      if (d) { colors.splice(+d.dataset.del, 1); drawColors(); }
      if (r) { const [i, j] = r.dataset.rmimg.split(':').map(Number); colors[i].images.splice(j, 1); drawColors(); }
    });
    $('#colors', body).addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-up]');
      if (!inp) return;
      const i = +inp.dataset.up;
      for (const file of inp.files) {
        try { const { url } = await api('POST', '/api/admin/upload', { data: await compress(file) }); colors[i].images.push(url); drawColors(); }
        catch (err) { fail(err); }
      }
    });
    $('#addColor', body).onclick = () => { colors.push({ name: '', hex: '#cccccc', stock: 0, images: [] }); drawColors(); };
    const del = $('#delP', body);
    if (del) del.onclick = async () => {
      if (!confirm('المنتج هيختفي من المتجر بس الطلبات القديمة هتفضل. تكمل؟')) return;
      try { await api('DELETE', '/api/admin/products/' + p.id); toast('اتخفى'); closeModal(); done(); } catch (e) { fail(e); }
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      d.featured = f.featured.checked; d.active = f.active.checked; d.colors = colors;
      try {
        await api(isNew ? 'POST' : 'PUT', '/api/admin/products' + (isNew ? '' : '/' + p.id), d);
        toast(isNew ? 'المنتج اتضاف ✓' : 'اتحفظ ✓'); closeModal(); done();
      } catch (err) { $('#pfErr', body).textContent = err.message; }
    };
  }

  // تصغير الصورة قبل الرفع (أقصى عرض 1200 بكسل، WEBP) عشان الموقع يفضل سريع
  function compress(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 1200 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        let out = c.toDataURL('image/webp', 0.85);
        if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.85);
        res(out);
      };
      img.onerror = () => rej(new Error('الملف ده مش صورة'));
      img.src = URL.createObjectURL(file);
    });
  }

  // ================= الأقسام =================
  async function categories() {
    cats = await api('GET', '/api/admin/categories');
    view.innerHTML = `<div class="head"><h1>الأقسام</h1></div>
      <form class="panel bar" id="cf"><input name="name" placeholder="اسم قسم جديد" required><input name="slug" placeholder="الرابط بالإنجليزي (مثلاً backpack)" dir="ltr"><button class="btn">إضافة</button></form>
      <div class="table-wrap"><table><thead><tr><th>القسم</th><th>الرابط</th><th>الترتيب</th><th>المنتجات</th><th></th></tr></thead><tbody>
      ${cats.map((c) => `<tr data-id="${c.id}"><td><input data-k="name" value="${esc(c.name)}"></td><td dir="ltr">${esc(c.slug)}</td><td style="width:90px"><input data-k="sort" type="number" value="${c.sort}"></td><td>${c.count}</td>
        <td><button class="btn btn-sm" data-save>حفظ</button> <button class="btn btn-sm btn-danger" data-del>حذف</button></td></tr>`).join('')}</tbody></table></div>`;
    $('#cf').onsubmit = async (e) => { e.preventDefault(); try { await api('POST', '/api/admin/categories', Object.fromEntries(new FormData(e.target))); toast('اتضاف'); categories(); } catch (err) { fail(err); } };
    view.querySelector('tbody').onclick = async (e) => {
      const tr = e.target.closest('tr'); if (!tr) return;
      const id = tr.dataset.id;
      try {
        if (e.target.closest('[data-save]')) { await api('PUT', '/api/admin/categories/' + id, { name: $('[data-k=name]', tr).value, sort: $('[data-k=sort]', tr).value }); toast('اتحفظ'); }
        if (e.target.closest('[data-del]') && confirm('حذف القسم؟ المنتجات اللي فيه هتفضل بس من غير قسم.')) { await api('DELETE', '/api/admin/categories/' + id); categories(); }
      } catch (err) { fail(err); }
    };
  }

  // ================= الكوبونات =================
  async function coupons() {
    const list = await api('GET', '/api/admin/coupons');
    const T = { percent: 'نسبة ٪', fixed: 'مبلغ ثابت', free_shipping: 'شحن مجاني' };
    view.innerHTML = `<div class="head"><h1>أكواد الخصم</h1></div>
      <form class="panel" id="kf"><div class="grid3">
        <div class="field"><label>الكود</label><input name="code" required dir="ltr" placeholder="EID20"></div>
        <div class="field"><label>النوع</label><select name="type">${Object.entries(T).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="field"><label>القيمة</label><input name="value" type="number" min="0" value="10"></div>
        <div class="field"><label>أقل قيمة طلب</label><input name="min_subtotal" type="number" min="0" value="0"></div>
        <div class="field"><label>أقصى عدد استخدام (0 = مفتوح)</label><input name="max_uses" type="number" min="0" value="0"></div>
        <div class="field"><label>ينتهي في</label><input name="expires_at" type="date"></div>
      </div><button class="btn">إضافة كود</button></form>
      <div class="table-wrap"><table><thead><tr><th>الكود</th><th>النوع</th><th>القيمة</th><th>أقل طلب</th><th>استخدام</th><th>ينتهي</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${list.map((c) => `<tr data-id="${c.id}" class="${c.active ? '' : 'off'}"><td dir="ltr"><b>${esc(c.code)}</b></td><td>${T[c.type]}</td><td>${c.type === 'percent' ? c.value + '٪' : c.type === 'fixed' ? egp(c.value) : '—'}</td>
        <td>${egp(c.min_subtotal)}</td><td>${c.used}${c.max_uses ? ' / ' + c.max_uses : ''}</td><td>${esc(c.expires_at || '—')}</td><td>${c.active ? 'شغال' : 'موقوف'}</td>
        <td><button class="btn btn-sm btn-ghost" data-toggle>${c.active ? 'إيقاف' : 'تشغيل'}</button> <button class="btn btn-sm btn-danger" data-del>حذف</button></td></tr>`).join('')}</tbody></table></div>`;
    $('#kf').onsubmit = async (e) => { e.preventDefault(); try { await api('POST', '/api/admin/coupons', Object.fromEntries(new FormData(e.target))); toast('اتضاف'); coupons(); } catch (err) { fail(err); } };
    view.querySelector('tbody').onclick = async (e) => {
      const tr = e.target.closest('tr'); if (!tr) return;
      const c = list.find((x) => x.id === +tr.dataset.id);
      try {
        if (e.target.closest('[data-toggle]')) { await api('PUT', '/api/admin/coupons/' + c.id, { ...c, active: !c.active }); coupons(); }
        if (e.target.closest('[data-del]') && confirm('حذف الكود ' + c.code + '؟')) { await api('DELETE', '/api/admin/coupons/' + c.id); coupons(); }
      } catch (err) { fail(err); }
    };
  }

  // ================= الشحن =================
  async function shipping() {
    const list = await api('GET', '/api/admin/shipping');
    view.innerHTML = `<div class="head"><h1>أسعار الشحن</h1><button class="btn btn-pink" id="saveShip">حفظ</button></div>
      <p class="muted">الأسعار المبدئية تقديرية — عدّلها حسب اتفاقك مع شركة الشحن (بوسطة، أرامكس، J&T…).</p>
      <div class="bar"><input id="bulk" type="number" placeholder="غيّر كل الأسعار بمبلغ (+/-)" style="max-width:240px"><button class="btn btn-ghost" id="applyBulk">تطبيق</button></div>
      <div class="table-wrap"><table><thead><tr><th>المحافظة</th><th>سعر الشحن</th><th>مدة التوصيل (أيام)</th></tr></thead><tbody>
      ${list.map((r) => `<tr data-g="${esc(r.governorate)}"><td>${esc(r.governorate)}</td><td style="width:140px"><input data-k="price" type="number" min="0" value="${r.price}"></td><td style="width:140px"><input data-k="days" value="${esc(r.days)}" dir="ltr"></td></tr>`).join('')}</tbody></table></div>`;
    $('#applyBulk').onclick = () => { const d = +$('#bulk').value || 0; $$('[data-k=price]').forEach((i) => (i.value = Math.max(0, +i.value + d))); };
    $('#saveShip').onclick = async () => {
      const rates = $$('tr[data-g]').map((tr) => ({ governorate: tr.dataset.g, price: +$('[data-k=price]', tr).value, days: $('[data-k=days]', tr).value }));
      try { await api('PUT', '/api/admin/shipping', { rates }); toast('اتحفظ ✓'); } catch (e) { fail(e); }
    };
  }

  // ================= الإعدادات =================
  async function settings() {
    const s = await api('GET', '/api/admin/settings');
    const F = (k, l, ph = '', dir = '') => `<div class="field"><label>${l}</label><input name="${k}" value="${esc(s[k])}" placeholder="${ph}" ${dir ? `dir="${dir}"` : ''}></div>`;
    const C = (k, l) => `<label class="check"><input type="checkbox" name="${k}" ${s[k] === '1' ? 'checked' : ''}> ${l}</label>`;
    view.innerHTML = `<div class="head"><h1>الإعدادات</h1></div>
      <form id="sf">
        <div class="panel"><h3>بيانات المتجر</h3><div class="grid2">
          ${F('store_name', 'اسم المتجر')}${F('announcement', 'شريط الإعلان أعلى الموقع')}
          ${F('whatsapp', 'رقم واتساب (دولي بدون +)', '2010xxxxxxxx', 'ltr')}${F('phone', 'رقم التليفون', '010xxxxxxxx', 'ltr')}
          ${F('instagram', 'يوزر إنستجرام', 'bonbon.bags', 'ltr')}${F('tiktok', 'يوزر تيك توك', 'bonbon.bags', 'ltr')}
        </div></div>
        <div class="panel"><h3>الدفع والشحن</h3>
          <div class="bar">${C('cod_enabled', 'الدفع عند الاستلام')}${C('instapay_enabled', 'إنستاباي')}${C('wallet_enabled', 'المحافظ الإلكترونية')}</div>
          <div class="grid3">${F('instapay', 'عنوان إنستاباي', 'name@instapay', 'ltr')}${F('wallet_number', 'رقم المحفظة', '010xxxxxxxx', 'ltr')}${F('free_shipping_over', 'شحن مجاني فوق (0 = لا)', '900')}</div>
        </div>
        <button class="btn btn-pink">حفظ الإعدادات</button>
      </form>
      <form id="pwf" class="panel" style="margin-top:16px" autocomplete="off">
        <h3>تغيير كلمة سر لوحة التحكم</h3>
        <div class="grid3">
          <div class="field"><label>كلمة السر الحالية</label><input name="current" type="password" autocomplete="current-password" required></div>
          <div class="field"><label>كلمة السر الجديدة</label><input name="new" type="password" autocomplete="new-password" required></div>
          <div class="field"><label>الجديدة تاني للتأكيد</label><input name="new2" type="password" autocomplete="new-password" required></div>
        </div>
        <div class="err" id="pwErr"></div>
        <button class="btn">تغيير كلمة السر</button>
        <p class="small muted">بعد التغيير، أي جهاز تاني كان داخل هيخرج ويحتاج كلمة السر الجديدة.</p>
      </form>`;
    $('#pwf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target; $('#pwErr').textContent = '';
      if (f.new.value.length < 6) return ($('#pwErr').textContent = 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل');
      if (f.new.value !== f.new2.value) return ($('#pwErr').textContent = 'الكلمتين الجداد مش زي بعض');
      try {
        const d = await api('PUT', '/api/admin/password', { current: f.current.value, new: f.new.value });
        token = d.token; localStorage.setItem('bb_admin', token); f.reset(); toast('كلمة السر اتغيرت ✓');
      } catch (err) { $('#pwErr').textContent = err.message; }
    };
    $('#sf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target, d = Object.fromEntries(new FormData(f));
      for (const k of ['cod_enabled', 'instapay_enabled', 'wallet_enabled']) d[k] = f[k].checked ? '1' : '0';
      if (d.cod_enabled + d.instapay_enabled + d.wallet_enabled === '000') return toast('لازم طريقة دفع واحدة على الأقل', true);
      try { await api('PUT', '/api/admin/settings', d); toast('اتحفظ ✓'); } catch (err) { fail(err); }
    };
  }

  if (token) start(); else logout();
})();

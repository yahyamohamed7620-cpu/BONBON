/* BonBon — واجهة المتجر */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const egp = (n) => Number(n).toLocaleString('ar-EG') + ' ج.م';
  const main = $('#main');
  let CFG = {};

  // ================= الراوتر =================
  const hashMode = () => API.mode === 'demo';
  const link = (p) => (hashMode() ? '#' + p : p);
  const current = () => (hashMode() ? location.hash.slice(1) || '/' : location.pathname + location.search);
  function go(p, replace) {
    if (hashMode()) { location.hash = p; return; }
    history[replace ? 'replaceState' : 'pushState']({}, '', p);
    render();
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-link]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    closeNav();
    go(a.getAttribute('data-href') || a.getAttribute('href').replace(/^#/, ''));
  });
  window.addEventListener('popstate', render);
  window.addEventListener('hashchange', () => hashMode() && render());

  function render() {
    const full = current();
    const [path, qs] = full.split('?');
    const q = Object.fromEntries(new URLSearchParams(qs || ''));
    window.scrollTo(0, 0);
    $$('.nav a').forEach((a) => a.classList.toggle('active', (a.dataset.href || a.getAttribute('href').replace(/^#/, '')) === full));
    let m;
    if (path === '/') return home();
    if (path === '/shop') return shop(q);
    if ((m = path.match(/^\/product\/(.+)$/))) return product(decodeURIComponent(m[1]));
    if (path === '/checkout' || path === '/cart') return checkout();
    if ((m = path.match(/^\/order\/([\w-]+)$/))) return orderDone(m[1]);
    if (path === '/track') return track(q);
    if ((m = path.match(/^\/page\/([\w-]+)$/))) return page(m[1]);
    notFound();
  }
  const setTitle = (t) => { document.title = t ? `${t} | بون بون` : 'بون بون — شنط حريمي بألوان على مزاجك'; };

  // ================= السلة =================
  const Cart = {
    items: (() => { try { return JSON.parse(localStorage.getItem('bb_cart') || '[]'); } catch { return []; } })(),
    save() { try { localStorage.setItem('bb_cart', JSON.stringify(this.items)); } catch {} updateBadge(); renderCart(); },
    add(p, color, qty = 1) {
      const c = p.colors.find((x) => x.name === color) || p.colors[0];
      const ex = this.items.find((i) => i.product_id === p.id && i.color === c.name);
      if (ex) ex.qty = Math.min(10, ex.qty + qty);
      else this.items.push({ product_id: p.id, slug: p.slug, name: p.name, color: c.name, hex: c.hex, image: c.images[0] || '', type: p.category?.slug || 'cross', price: p.price, qty });
      this.save();
      const b = $('#cartCount'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
    },
    set(i, qty) { if (qty < 1) this.items.splice(i, 1); else this.items[i].qty = Math.min(10, qty); this.save(); },
    count() { return this.items.reduce((s, i) => s + i.qty, 0); },
    subtotal() { return this.items.reduce((s, i) => s + i.price * i.qty, 0); },
    clear() { this.items = []; this.save(); },
  };
  function updateBadge() { const n = Cart.count(); const b = $('#cartCount'); b.textContent = n; b.hidden = !n; }

  const thumb = (img, hex, type, alt) => img ? `<img src="${esc(img)}" alt="${esc(alt)}" loading="lazy">` : bagSVG(hex, type, alt);

  function renderCart() {
    const body = $('#cartBody'), foot = $('#cartFoot');
    if (!Cart.items.length) {
      body.innerHTML = `<div class="empty">${bagSVG('#F4A7B9', 'mini', 'سلة فاضية')}<h3>سلتك لسه فاضية</h3><p class="muted">في ألوان كتير مستنياكي</p>
        <a href="${link('/shop')}" data-link class="btn">تسوقي دلوقتي</a></div>`;
      foot.innerHTML = '';
      return;
    }
    body.innerHTML = Cart.items.map((i, k) => `
      <div class="line">
        <a href="${link('/product/' + i.slug)}" data-link class="line-img">${thumb(i.image, i.hex, i.type, i.name)}</a>
        <div>
          <div class="line-name">${esc(i.name)}</div>
          <div class="small muted">اللون: ${esc(i.color)}</div>
          <div class="qty"><button data-q="${k}" data-d="1" aria-label="زيادة">+</button><span>${i.qty}</span><button data-q="${k}" data-d="-1" aria-label="تقليل">−</button></div>
        </div>
        <div style="text-align:left"><b>${egp(i.price * i.qty)}</b><br><button class="rm" data-rm="${k}">شيليها</button></div>
      </div>`).join('');
    const sub = Cart.subtotal(), free = CFG.free_shipping_over || 0;
    const left = free - sub;
    foot.innerHTML = `
      ${free ? `<div class="progress">${left > 0 ? `فاضلك <b>${egp(left)}</b> وتاخدي الشحن مجاناً` : 'مبروك! الشحن عليكي مجاناً 🎉'}
        <div class="bar"><i style="width:${Math.min(100, (sub / free) * 100)}%"></i></div></div>` : ''}
      <div class="sum-row total"><span>المجموع</span><span>${egp(sub)}</span></div>
      <p class="small muted">الشحن بيتحسب حسب المحافظة في الخطوة الجاية</p>
      <a href="${link('/checkout')}" data-link class="btn btn-block btn-pink" id="toCheckout">إتمام الطلب</a>`;
  }
  $('#cartBody').addEventListener('click', (e) => {
    const q = e.target.closest('[data-q]'), r = e.target.closest('[data-rm]');
    if (q) Cart.set(+q.dataset.q, Cart.items[+q.dataset.q].qty + +q.dataset.d);
    if (r) Cart.set(+r.dataset.rm, 0);
  });
  $('#cartFoot').addEventListener('click', (e) => { if (e.target.closest('#toCheckout')) closeCart(); });
  $('#cartBody').addEventListener('click', (e) => { if (e.target.closest('a[data-link]')) closeCart(); });

  function openCart() { renderCart(); $('#cartDrawer').classList.add('open'); $('#cartDrawer').setAttribute('aria-hidden', 'false'); $('#overlay').hidden = false; $('#closeCart').focus(); }
  function closeCart() { $('#cartDrawer').classList.remove('open'); $('#cartDrawer').setAttribute('aria-hidden', 'true'); $('#overlay').hidden = true; }
  function closeNav() { $('#nav').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); if (!$('#cartDrawer').classList.contains('open')) $('#overlay').hidden = true; }
  $('#cartBtn').onclick = openCart;
  $('#closeCart').onclick = closeCart;
  $('#overlay').onclick = () => { closeCart(); closeNav(); };
  $('#menuBtn').onclick = () => { const o = $('#nav').classList.toggle('open'); $('#menuBtn').setAttribute('aria-expanded', o); $('#overlay').hidden = !o; };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeCart(); closeNav(); } });
  $('#searchBtn').onclick = () => { const s = $('#searchBar'); s.hidden = !s.hidden; if (!s.hidden) s.q.focus(); };
  $('#searchBar').onsubmit = (e) => { e.preventDefault(); const v = e.target.q.value.trim(); $('#searchBar').hidden = true; go('/shop' + (v ? '?q=' + encodeURIComponent(v) : '')); };

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
  const wa = (text) => `https://wa.me/${CFG.whatsapp}?text=${encodeURIComponent(text)}`;

  // ================= مكونات =================
  const ICON = {
    truck: '<svg viewBox="0 0 24 24"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>',
    cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M7 9v.01M17 15v.01"/></svg>',
    swap: '<svg viewBox="0 0 24 24"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    ig: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5v.01"/></svg>',
    tt: '<svg viewBox="0 0 24 24"><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.5 2.5 2.5 4.5 5 4.5"/></svg>',
    wa: '<svg viewBox="0 0 24 24"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19l-4 1Z"/></svg>',
  };

  function card(p) {
    const c = p.colors.find((x) => x.in_stock) || p.colors[0];
    const pics = [];
    for (const x of [c, ...p.colors]) for (const u of x.images) if (!pics.includes(u)) pics.push(u);
    const off = p.compare_price ? Math.round((1 - p.price / p.compare_price) * 100) : 0;
    const isNew = (Date.now() - new Date((p.created_at || '').replace(' ', 'T') + 'Z')) < 14 * 864e5;
    return `<article class="card"><div class="card-media">
      <a href="${link('/product/' + p.slug)}" data-link class="card-img${pics[1] ? ' has-alt' : ''}" aria-label="${esc(p.name)}">
        ${pics[0] ? `<img src="${esc(pics[0])}" alt="${esc(p.name)}" loading="lazy">` : bagSVG(c.hex, p.category?.slug, p.name)}
        ${pics[1] ? `<img class="alt" src="${esc(pics[1])}" alt="" loading="lazy">` : ''}
        ${!p.in_stock ? '<span class="badge out">نفدت</span>' : off ? `<span class="badge">خصم ${off}٪</span>` : isNew ? '<span class="badge new">جديد</span>' : ''}
        ${p.colors.length > 1 ? `<span class="badge cnt">${p.colors.length} ألوان</span>` : ''}
      </a>
      ${p.in_stock ? `<button class="quick" data-add="${p.id}" aria-label="أضيفي ${esc(p.name)} للسلة">${ICON.plus}</button>` : ''}
      </div><div class="card-body">
        <a href="${link('/product/' + p.slug)}" data-link class="card-title">${esc(p.name)}</a>
        <div class="dots">${p.colors.slice(0, 7).map((x) => `<span class="dot-c" style="background:${esc(x.hex)}" title="${esc(x.name)}"></span>`).join('')}${p.colors.length > 7 ? `<span class="small muted">+${p.colors.length - 7}</span>` : ''}</div>
        <div class="price"><b>${egp(p.price)}</b>${p.compare_price ? `<s>${egp(p.compare_price)}</s>` : ''}</div>
      </div></article>`;
  }
  let cardCache = {};
  function grid(list) {
    list.forEach((p) => (cardCache[p.id] = p));
    return list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<div class="empty">${bagSVG('#C9B8E8', 'shoulder', '')}<h3>مفيش شنط بالمواصفات دي</h3><p class="muted">جربي تغيري الفلتر أو كلمة البحث</p><a class="btn" data-link href="${link('/shop')}">شوفي كل الشنط</a></div>`;
  }
  main.addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const p = cardCache[b.dataset.add];
    const c = p.colors.find((x) => x.in_stock);
    Cart.add(p, c.name);
    toast(`اتضافت "${p.name}" — ${c.name} للسلة`);
  });
  const loading = (n = 4) => `<div class="grid">${'<div class="skeleton" style="aspect-ratio:.78"></div>'.repeat(n)}</div>`;
  const errBox = (e) => `<div class="empty"><h3>حصلت مشكلة</h3><p class="muted">${esc(e.message)}</p><a class="btn" href="">حاولي تاني</a></div>`;

  // ================= الصفحات =================
  async function home() {
    setTitle();
    let all = [];
    try { all = await API.products({ limit: 100 }); } catch (e) { main.innerHTML = errBox(e); return; }
    all.forEach((p) => (cardCache[p.id] = p));
    const cats = CFG.categories || [];
    const firstImg = (p) => (p.colors.find((c) => c.images.length) || {}).images?.[0];
    const withImg = all.filter(firstImg);
    const feat = withImg.filter((p) => p.featured);
    const heroList = (feat.length ? feat : withImg).slice(0, 4);
    const seen = new Map();
    for (const p of all) for (const c of p.colors) if (c.in_stock && !seen.has(c.name)) seen.set(c.name, c.hex);
    const shades = [...seen].slice(0, 12);
    const countIn = (slug) => all.filter((p) => p.category?.slug === slug).length;
    const catPic = (slug) => { const p = withImg.find((x) => x.category?.slug === slug); return p ? firstImg(p) : null; };
    const svgI = {
      truck: '<svg viewBox="0 0 24 24"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>',
      cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="1"/><circle cx="12" cy="12" r="2.5"/></svg>',
      eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    };
    const h0 = heroList[0];
    main.innerHTML = `
      <section class="lx"><div class="wrap lx-in">
        <div class="lx-copy">
          <span class="eyebrow">المجموعة الجديدة</span>
          <h1>أناقة <em>تليق</em><br>بيكي كل يوم</h1>
          <p>شنط مختارة بعناية بخامات وتفاصيل راقية، من الشنطة العملية للنهار لكلاتش السهرة. اطلبيها من بيتك وادفعي عند الاستلام.</p>
          <div class="lx-cta">
            <a href="${link('/shop')}" data-link class="btn">تسوقي المجموعة</a>
            ${cats[0] ? `<a href="${link('/shop?category=' + cats[0].slug)}" data-link class="btn btn-ghost">${esc(cats[0].name)}</a>` : ''}
          </div>
          <div class="lx-facts">
            <div><b>${all.length}+</b><span>موديل مختار</span></div>
            <div><b>${shades.length}</b><span>لون متاح</span></div>
            <div><b>27</b><span>محافظة بنوصلها</span></div>
          </div>
        </div>
        <div class="lx-art">
          <span class="frame"></span>
          ${h0 ? `<img class="main" id="lxImg" src="${esc(firstImg(h0))}" alt="${esc(h0.name)}">
            <a class="cap" id="lxCap" data-link href="${link('/product/' + h0.slug)}"><small>من المجموعة</small><b>${esc(h0.name)}</b><i>${egp(h0.price)}</i></a>
            ${heroList.length > 1 ? `<div class="lx-dots">${heroList.map((_, i) => `<button data-i="${i}" class="${i ? '' : 'on'}" aria-label="صورة ${i + 1}"></button>`).join('')}</div>` : ''}` : bagSVG('#D4B98A', 'hand')}
        </div>
      </div></section>
      <div class="perks-bar"><div class="wrap">
        <div>${svgI.truck}<span>شحن لكل محافظات مصر</span></div>
        <div>${svgI.cash}<span>الدفع عند الاستلام</span></div>
        <div>${svgI.eye}<span>معاينة قبل الدفع</span></div>
      </div></div>

      ${cats.length ? `<section class="section wrap"><div class="section-head"><div><span class="eyebrow">الأقسام</span><h2>تسوقي حسب الموديل</h2></div><a href="${link('/shop')}" data-link class="see-all">كل الشنط</a></div>
        <div class="cats-lx" style="--n:${Math.min(cats.length, 5)}">${cats.slice(0, 5).map((c) => { const pic = catPic(c.slug); return `
          <a class="cat-lx" data-link href="${link('/shop?category=' + c.slug)}">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : bagSVG('#D4B98A', c.slug)}
            <span class="nm"><span><b>${esc(c.name)}</b><br><small>${countIn(c.slug)} موديل</small></span><i>←</i></span></a>`; }).join('')}</div>
      </section>` : ''}

      <section class="section wrap"><div class="section-head"><div><span class="eyebrow">مختاراتنا</span><h2>الأكثر أناقة</h2></div><a href="${link('/shop')}" data-link class="see-all">شوفي الكل</a></div>
        <div id="best"></div></section>

      ${shades.length > 2 ? `<section class="section wrap"><div class="shade">
        <span class="eyebrow">تسوقي باللون</span><h2>لونك المفضل</h2><p>اختاري اللون وشوفي الموديلات المتاحة بيه.</p>
        <div class="shade-sw">${shades.map(([n, hx]) => `<button data-color="${esc(n)}"><i style="background:${esc(hx)}"></i>${esc(n)}</button>`).join('')}</div>
        <div id="shadeGrid"></div>
      </div></section>` : ''}

      ${withImg.length >= 4 ? `<section class="section wrap"><div class="story">
        <div class="story-img">${withImg.slice(-4).map((p) => `<img src="${esc(firstImg(p))}" alt="" loading="lazy">`).join('')}</div>
        <div class="story-copy"><span class="eyebrow">عن بون بون</span><h2>تفاصيل تفرق</h2>
          <p>بنختار كل موديل بنفسنا: الخامة، الخياطة، والإكسسوارات المعدن. هدفنا إن شنطتك تعيش معاكي وتكمل لبسك في كل مناسبة، بسعر منطقي وخدمة محترمة لحد باب البيت.</p>
          <div class="lx-cta"><a href="${link('/page/about')}" data-link class="btn btn-ghost">اعرفي أكتر</a>
          ${CFG.instagram ? `<a href="https://instagram.com/${esc(CFG.instagram)}" target="_blank" rel="noopener" class="btn btn-gold" dir="ltr">@${esc(CFG.instagram)}</a>` : ''}</div>
        </div>
      </div></section>` : ''}

      ${all.length > 8 ? `<section class="section wrap"><div class="section-head"><div><span class="eyebrow">وصل حديثاً</span><h2>جديد المجموعة</h2></div><a href="${link('/shop?sort=new')}" data-link class="see-all">شوفي الكل</a></div><div id="new"></div></section>` : ''}`;

    $('#best').innerHTML = grid((feat.length >= 4 ? feat : all).slice(0, 8));
    if ($('#new')) $('#new').innerHTML = grid(all.slice().sort((a, b) => b.id - a.id).slice(0, 4));
    // تبديل صورة الهيرو
    if (heroList.length > 1 && $('#lxImg')) {
      let hi = 0;
      const show = (i) => {
        hi = i; const p = heroList[i];
        $('#lxImg').src = firstImg(p); $('#lxImg').alt = p.name;
        $('#lxCap').setAttribute('href', link('/product/' + p.slug));
        $('#lxCap').innerHTML = `<small>من المجموعة</small><b>${esc(p.name)}</b><i>${egp(p.price)}</i>`;
        $$('.lx-dots button').forEach((b, k) => b.classList.toggle('on', k === i));
      };
      $$('.lx-dots button').forEach((b) => (b.onclick = () => { show(+b.dataset.i); clearInterval(window.__lxT); }));
      clearInterval(window.__lxT);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) window.__lxT = setInterval(() => { if (!document.getElementById('lxImg')) return clearInterval(window.__lxT); show((hi + 1) % heroList.length); }, 5000);
    }
    const sg = $('#shadeGrid');
    if (sg) {
      const pick = (name) => {
        $$('.shade-sw button').forEach((b) => b.classList.toggle('on', b.dataset.color === name));
        sg.innerHTML = grid(all.filter((p) => p.colors.some((c) => c.name === name && c.in_stock)).slice(0, 4));
      };
      $$('.shade-sw button').forEach((b) => (b.onclick = () => pick(b.dataset.color)));
      pick(shades[0][0]);
    }
  }

  async function shop(q) {
    const cat = (CFG.categories || []).find((c) => c.slug === q.category);
    const title = q.q ? `نتائج البحث عن "${q.q}"` : q.color ? `شنط ${q.color}` : cat ? cat.name : 'كل الشنط';
    setTitle(title);
    const qs = (o) => { const n = { ...q, ...o }; Object.keys(n).forEach((k) => !n[k] && delete n[k]); const s = new URLSearchParams(n).toString(); return '/shop' + (s ? '?' + s : ''); };
    main.innerHTML = `<div class="wrap">
      <div class="page-head"><h1>${esc(title)}</h1></div>
      <div class="toolbar">
        <div class="chips">
          <a class="chip ${!q.category ? 'on' : ''}" data-link href="${link(qs({ category: '' }))}">الكل</a>
          ${(CFG.categories || []).map((c) => `<a class="chip ${q.category === c.slug ? 'on' : ''}" data-link href="${link(qs({ category: c.slug }))}">${esc(c.name)}</a>`).join('')}
        </div>
        <select id="sort" aria-label="ترتيب">
          <option value="">المميز</option><option value="best">الأكثر طلباً</option><option value="new">الأحدث</option>
          <option value="price_asc">السعر: من الأقل</option><option value="price_desc">السعر: من الأعلى</option>
        </select>
      </div>
      ${q.color || q.q ? `<p><a class="chip on" data-link href="${link(qs({ color: '', q: '' }))}">${esc(q.color || q.q)} ✕</a></p>` : ''}
      <div id="list">${loading(8)}</div></div>`;
    $('#sort').value = q.sort || '';
    $('#sort').onchange = (e) => go(qs({ sort: e.target.value }));
    try { $('#list').innerHTML = grid(await API.products(q)); } catch (e) { $('#list').innerHTML = errBox(e); }
  }

  async function product(slug) {
    main.innerHTML = `<div class="wrap pdp"><div class="skeleton" style="aspect-ratio:1"></div><div><div class="skeleton" style="height:300px"></div></div></div>`;
    let p;
    try { p = await API.product(slug); } catch (e) { return notFound(); }
    setTitle(p.name);
    cardCache[p.id] = p;
    let ci = Math.max(0, p.colors.findIndex((c) => c.in_stock)), qty = 1, img = 0;
    const off = p.compare_price ? Math.round((1 - p.price / p.compare_price) * 100) : 0;
    const type = p.category?.slug;
    main.innerHTML = `<div class="wrap">
      <div class="pdp">
        <div>
          <div class="gallery-main" id="gMain"></div>
          <div class="thumbs" id="thumbs"></div>
        </div>
        <div>
          <div class="crumbs"><a href="${link('/')}" data-link>الرئيسية</a> / ${p.category ? `<a data-link href="${link('/shop?category=' + p.category.slug)}">${esc(p.category.name)}</a> / ` : ''}${esc(p.name)}</div>
          <h1>${esc(p.name)}</h1>
          <div class="price"><b>${egp(p.price)}</b>${p.compare_price ? `<s>${egp(p.compare_price)}</s><span class="save">وفّري ${off}٪</span>` : ''}</div>
          <div class="opt-label">اللون: <span id="cName"></span></div>
          <div class="color-opts" id="colors" role="radiogroup" aria-label="اختاري اللون">
            ${p.colors.map((c, i) => `<button class="color-opt ${c.in_stock ? '' : 'oos'}" role="radio" data-i="${i}" style="background:${esc(c.hex)}" aria-label="${esc(c.name)}${c.in_stock ? '' : ' — نفد'}" title="${esc(c.name)}"></button>`).join('')}
          </div>
          <div class="buy-row">
            <div class="qty"><button id="qPlus" aria-label="زيادة">+</button><span id="qv">1</span><button id="qMinus" aria-label="تقليل">−</button></div>
            <button class="btn" id="addBtn">أضيفي للسلة</button>
          </div>
          <div class="buy-row" style="margin-top:10px">
            <button class="btn btn-pink" id="buyNow">اطلبي دلوقتي</button>
            <a class="btn btn-wa" id="askWa" target="_blank" rel="noopener">${ICON.wa.replace('<svg', '<svg width="20" style="fill:none;stroke:#fff;stroke-width:1.8"')} اسألي على واتساب</a>
          </div>
          <ul class="perks">
            <li>${ICON.truck} شحن لكل المحافظات${CFG.free_shipping_over ? ` — مجاني فوق ${egp(CFG.free_shipping_over)}` : ''}</li>
            <li>${ICON.cash} ادفعي عند الاستلام بعد ما تعايني الشنطة</li>
            <li>${ICON.swap} عاينيها مع المندوب قبل ما تدفعي</li>
          </ul>
          <details open><summary>الوصف</summary><p>${esc(p.description)}</p></details>
          <details><summary>المواصفات</summary><table class="spec">
            ${p.dimensions ? `<tr><td>المقاس</td><td>${esc(p.dimensions)}</td></tr>` : ''}
            ${p.material ? `<tr><td>الخامة</td><td>${esc(p.material)}</td></tr>` : ''}
            <tr><td>كود المنتج</td><td>${esc(p.sku)}</td></tr>
            <tr><td>الألوان المتاحة</td><td>${p.colors.filter((c) => c.in_stock).map((c) => esc(c.name)).join('، ') || '—'}</td></tr></table></details>
          <details><summary>الشحن والمعاينة</summary><p>التوصيل من 1 لـ 5 أيام حسب المحافظة، وتقدري تعايني الشنطة مع المندوب قبل ما تدفعي.</p></details>
        </div>
      </div>
      ${p.related?.length ? `<section class="section"><div class="section-head"><h2>ممكن يعجبك كمان</h2></div>${grid(p.related)}</section>` : ''}
    </div>`;

    function paint() {
      const c = p.colors[ci];
      const imgs = c.images.length ? c.images : [null];
      img = Math.min(img, imgs.length - 1);
      $('#gMain').innerHTML = imgs[img] ? `<img src="${esc(imgs[img])}" alt="${esc(p.name + ' — ' + c.name)}">` : bagSVG(c.hex, type, p.name + ' ' + c.name);
      $('#thumbs').innerHTML = imgs.length > 1 ? imgs.map((u, i) => `<button class="${i === img ? 'on' : ''}" data-t="${i}" aria-label="صورة ${i + 1}"><img src="${esc(u)}" alt=""></button>`).join('') : '';
      $('#cName').textContent = c.name + (c.in_stock ? '' : ' — نفد');
      $$('.color-opt').forEach((b, i) => { b.classList.toggle('on', i === ci); b.setAttribute('aria-checked', i === ci); });
      $('#addBtn').disabled = $('#buyNow').disabled = !c.in_stock;
      $('#addBtn').textContent = c.in_stock ? 'أضيفي للسلة' : 'اللون ده نفد';
      $('#qv').textContent = qty;
      $('#askWa').href = wa(`أهلاً، عايزة أسأل على "${p.name}" اللون ${c.name} (كود ${p.sku})`);
    }
    paint();
    $('#colors').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { ci = +b.dataset.i; img = 0; paint(); } };
    $('#thumbs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { img = +b.dataset.t; paint(); } };
    $('#qPlus').onclick = () => { qty = Math.min(10, qty + 1); paint(); };
    $('#qMinus').onclick = () => { qty = Math.max(1, qty - 1); paint(); };
    $('#addBtn').onclick = () => { Cart.add(p, p.colors[ci].name, qty); openCart(); };
    $('#buyNow').onclick = () => { Cart.add(p, p.colors[ci].name, qty); go('/checkout'); };
  }

  async function checkout() {
    setTitle('إتمام الطلب');
    if (!Cart.items.length) {
      main.innerHTML = `<div class="wrap empty">${bagSVG('#F4A7B9', 'mini', '')}<h2>سلتك فاضية</h2><a class="btn" data-link href="${link('/shop')}">تسوقي دلوقتي</a></div>`;
      return;
    }
    const saved = (() => { try { return JSON.parse(localStorage.getItem('bb_customer') || '{}'); } catch { return {}; } })();
    const pays = [
      ['cod', 'الدفع عند الاستلام', 'ادفعي كاش للمندوب بعد ما تستلمي وتعايني الشنطة.'],
      ['instapay', 'إنستاباي', `حوّلي على <b dir="ltr">${esc(CFG.instapay)}</b> واكتبي رقم العملية تحت.`],
      ['wallet', 'فودافون كاش / محفظة', `حوّلي على <b dir="ltr">${esc(CFG.wallet_number)}</b> واكتبي الرقم اللي حولتي منه.`],
    ].filter(([k]) => CFG.payments?.[k]);
    main.innerHTML = `<div class="wrap">
      <div class="page-head"><h1>إتمام الطلب</h1><p class="muted">خطوة واحدة وطلبك يكون عندنا. مش محتاجة تعملي حساب.</p></div>
      <form class="checkout" id="co" novalidate>
        <div>
          <div class="box"><h3><span class="n">١</span> بياناتك</h3>
            <div class="field"><label for="f-name">الاسم بالكامل</label><input id="f-name" name="customer_name" autocomplete="name" required value="${esc(saved.customer_name)}"></div>
            <div class="row2">
              <div class="field"><label for="f-phone">رقم الموبايل</label><input id="f-phone" name="phone" type="tel" inputmode="numeric" dir="ltr" placeholder="01xxxxxxxxx" autocomplete="tel" required value="${esc(saved.phone)}"></div>
              <div class="field"><label for="f-alt">رقم تاني (اختياري)</label><input id="f-alt" name="alt_phone" type="tel" inputmode="numeric" dir="ltr" value="${esc(saved.alt_phone)}"></div>
            </div>
          </div>
          <div class="box"><h3><span class="n">٢</span> عنوان التوصيل</h3>
            <div class="row2">
              <div class="field"><label for="f-gov">المحافظة</label><select id="f-gov" name="governorate" required><option value="">اختاري المحافظة</option>
                ${(CFG.shipping || []).map((s) => `<option ${saved.governorate === s.governorate ? 'selected' : ''}>${esc(s.governorate)}</option>`).join('')}</select></div>
              <div class="field"><label for="f-city">المدينة / المنطقة</label><input id="f-city" name="city" required value="${esc(saved.city)}"></div>
            </div>
            <div class="field"><label for="f-addr">العنوان بالتفصيل</label><textarea id="f-addr" name="address" rows="2" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة" required>${esc(saved.address)}</textarea></div>
            <div class="field"><label for="f-notes">ملاحظات (اختياري)</label><input id="f-notes" name="notes" placeholder="مثلاً: كلموني قبل الوصول"></div>
          </div>
          <div class="box"><h3><span class="n">٣</span> طريقة الدفع</h3>
            ${pays.map(([k, t, d], i) => `<label class="pay-opt ${i === 0 ? 'on' : ''}"><input type="radio" name="payment_method" value="${k}" ${i === 0 ? 'checked' : ''}><span><span class="pt">${t}</span><span class="pd small muted">${d}</span></span></label>`).join('')}
            <div class="field" id="refField" hidden><label for="f-ref">رقم العملية / الرقم اللي حولتي منه</label><input id="f-ref" name="payment_ref" dir="ltr"></div>
          </div>
        </div>
        <aside class="summary"><div class="box">
          <h3>ملخص الطلب</h3>
          <div id="coLines"></div>
          <div class="coupon"><input id="cpn" placeholder="كود خصم" aria-label="كود الخصم" dir="ltr"><button type="button" class="btn btn-sm btn-ghost" id="cpnBtn">تطبيق</button></div>
          <div id="cpnMsg"></div>
          <div id="totals"></div>
          <div id="formErr"></div>
          <button class="btn btn-block btn-pink" id="placeBtn" style="margin-top:14px">تأكيد الطلب</button>
          <p class="small muted" style="margin-top:10px;text-align:center">هنكلمك نأكد الطلب قبل الشحن</p>
        </div></aside>
      </form></div>`;
    const f = $('#co');
    let coupon = '';
    const items = () => Cart.items.map((i) => ({ product_id: i.product_id, color: i.color, qty: i.qty }));

    async function refresh() {
      try {
        const q = await API.quote({ items: items(), coupon, governorate: f.governorate.value });
        $('#coLines').innerHTML = q.lines.map((l) => `<div class="line" style="grid-template-columns:56px 1fr auto">
          <div class="line-img" style="width:56px;height:56px">${thumb(l.image, l.hex, Cart.items.find((i) => i.product_id === l.product_id)?.type, l.name)}</div>
          <div><div class="line-name">${esc(l.name)}</div><div class="small muted">${esc(l.color)} × ${l.qty}</div></div><b>${egp(l.line_total)}</b></div>`).join('');
        $('#totals').innerHTML = `
          <div class="sum-row"><span>المنتجات</span><span>${egp(q.subtotal)}</span></div>
          ${q.discount ? `<div class="sum-row" style="color:var(--ok)"><span>الخصم (${esc(q.coupon)})</span><span>− ${egp(q.discount)}</span></div>` : ''}
          <div class="sum-row"><span>الشحن ${q.days ? `<span class="small muted">(${esc(q.days)} أيام)</span>` : ''}</span><span>${f.governorate.value ? (q.shipping ? egp(q.shipping) : 'مجاني') : 'اختاري المحافظة'}</span></div>
          <div class="sum-row total"><span>الإجمالي</span><span>${egp(q.total)}</span></div>`;
        return q;
      } catch (e) {
        if (coupon) { coupon = ''; $('#cpnMsg').innerHTML = `<p class="msg-err">${esc(e.message)}</p>`; return refresh(); }
        $('#formErr').innerHTML = `<div class="form-error">${esc(e.message)}</div>`;
      }
    }
    refresh();
    f.governorate.onchange = refresh;
    $('#cpnBtn').onclick = async () => {
      coupon = $('#cpn').value.trim(); $('#cpnMsg').innerHTML = '';
      if (!coupon) return;
      const q = await refresh();
      if (q && q.coupon) $('#cpnMsg').innerHTML = `<p class="msg-ok">تم تطبيق الكود ✓</p>`;
    };
    f.addEventListener('change', (e) => {
      if (e.target.name !== 'payment_method') return;
      $$('.pay-opt').forEach((l) => l.classList.toggle('on', l.contains(e.target)));
      $('#refField').hidden = e.target.value === 'cod';
    });

    const rules = {
      customer_name: (v) => v.trim().length >= 3 || 'اكتبي الاسم بالكامل',
      phone: (v) => /^01[0125]\d{8}$/.test(v.replace(/\s/g, '')) || 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 01',
      alt_phone: (v) => !v || /^01[0125]\d{8}$/.test(v.replace(/\s/g, '')) || 'الرقم التاني مش صحيح',
      governorate: (v) => !!v || 'اختاري المحافظة',
      city: (v) => !!v.trim() || 'اكتبي المدينة أو المنطقة',
      address: (v) => v.trim().length >= 8 || 'اكتبي العنوان بالتفصيل',
    };
    function check(name) {
      const el = f[name], r = rules[name](el.value), fld = el.closest('.field');
      fld.classList.toggle('invalid', r !== true);
      let er = $('.err', fld); if (er) er.remove();
      if (r !== true) fld.insertAdjacentHTML('beforeend', `<div class="err">${r}</div>`);
      return r === true;
    }
    Object.keys(rules).forEach((n) => f[n].addEventListener('input', () => f[n].closest('.field').classList.contains('invalid') && check(n)));

    f.onsubmit = async (e) => {
      e.preventDefault();
      $('#formErr').innerHTML = '';
      const bad = Object.keys(rules).filter((n) => !check(n));
      if (bad.length) { f[bad[0]].focus(); return; }
      const data = Object.fromEntries(new FormData(f));
      const btn = $('#placeBtn'); btn.disabled = true; btn.textContent = 'بنسجل طلبك…';
      try {
        const res = await API.order({ ...data, phone: data.phone.replace(/\s/g, ''), items: items(), coupon });
        try { localStorage.setItem('bb_customer', JSON.stringify({ customer_name: data.customer_name, phone: data.phone, alt_phone: data.alt_phone, governorate: data.governorate, city: data.city, address: data.address })); } catch {}
        sessionStorage.setItem('bb_last', JSON.stringify({ ...res, name: data.customer_name, phone: data.phone }));
        Cart.clear();
        go('/order/' + res.code, true);
      } catch (err) {
        $('#formErr').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
        btn.disabled = false; btn.textContent = 'تأكيد الطلب';
      }
    };
  }

  function orderDone(code) {
    setTitle('تم الطلب');
    let o = {}; try { o = JSON.parse(sessionStorage.getItem('bb_last') || '{}'); } catch {}
    const mine = o.code === code;
    const payNote = !mine ? '' : o.payment_method === 'cod' ? 'هتدفعي عند الاستلام.'
      : o.payment_method === 'instapay' ? `لو لسه محولتيش: إنستاباي على <b dir="ltr">${esc(CFG.instapay)}</b>.`
      : `لو لسه محولتيش: محفظة على <b dir="ltr">${esc(CFG.wallet_number)}</b>.`;
    main.innerHTML = `<div class="wrap success">
      <div class="check"><svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10"/></svg></div>
      <h1>طلبك وصلنا${mine && o.name ? ' يا ' + esc(o.name.split(' ')[0]) : ''}! 🎀</h1>
      <p class="muted">احتفظي بكود الطلب عشان تتابعيه</p>
      <div class="code-pill" dir="ltr">${esc(code)}</div>
      ${mine ? `<p>الإجمالي: <b>${egp(o.total)}</b>. ${payNote}<br>هنكلمك على <b dir="ltr">${esc(o.phone)}</b> نأكد الطلب، والتوصيل خلال ${esc(o.days || '2-5')} أيام.</p>` : ''}
      <div class="hero-cta" style="justify-content:center">
        <a class="btn btn-wa" target="_blank" rel="noopener" href="${wa(`أهلاً، عملت طلب رقم ${code} وعايزة أأكده`)}">أكدي على واتساب</a>
        <a class="btn btn-ghost" data-link href="${link('/track?code=' + encodeURIComponent(code))}">تتبعي الطلب</a>
      </div>
      <p style="margin-top:24px"><a data-link href="${link('/shop')}" style="color:var(--pink-deep);font-weight:700">كملي تسوق ←</a></p>
    </div>`;
  }

  function track(q) {
    setTitle('تتبعي طلبك');
    const order = ['new', 'confirmed', 'shipped', 'delivered'];
    const labels = ['اتسجل', 'اتأكد', 'اتشحن', 'اتسلم'];
    main.innerHTML = `<div class="wrap narrow"><div class="page-head"><h1>تتبعي طلبك</h1><p class="muted">اكتبي كود الطلب ورقم الموبايل اللي طلبتي بيه.</p></div>
      <form class="box" id="tr"><div class="row2">
        <div class="field"><label for="t-code">كود الطلب</label><input id="t-code" name="code" dir="ltr" placeholder="BB123456" required value="${esc(q.code)}"></div>
        <div class="field"><label for="t-phone">رقم الموبايل</label><input id="t-phone" name="phone" dir="ltr" inputmode="numeric" required></div>
      </div><button class="btn btn-block">تتبع</button></form><div id="trOut"></div></div>`;
    $('#tr').onsubmit = async (e) => {
      e.preventDefault();
      const out = $('#trOut');
      out.innerHTML = '<div class="skeleton" style="height:160px"></div>';
      try {
        const o = await API.track(e.target.code.value.trim(), e.target.phone.value.trim());
        const idx = order.indexOf(o.status);
        out.innerHTML = `<div class="box"><h3>طلب <span dir="ltr">${esc(o.code)}</span> — ${esc(o.status_label)}</h3>
          ${idx >= 0 ? `<div class="steps">${labels.map((l, i) => `<div class="step ${i <= idx ? 'done' : ''}"><i>${i <= idx ? '✓' : i + 1}</i>${l}</div>`).join('')}</div>`
            : `<p class="form-error">الطلب ده ${esc(o.status_label)}. لو عندك سؤال كلمينا على واتساب.</p>`}
          ${o.items.map((l) => `<div class="sum-row"><span>${esc(l.name)} — ${esc(l.color)} × ${l.qty}</span><span>${egp(l.line_total)}</span></div>`).join('')}
          <div class="sum-row total"><span>الإجمالي</span><span>${egp(o.total)}</span></div></div>`;
      } catch (err) { out.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
    };
    if (q.code) $('#t-phone').focus();
  }

  const PAGES = {
    shipping: ['الشحن والتوصيل', `<p>بنشحن لكل محافظات مصر. سعر الشحن بيظهر لك في صفحة إتمام الطلب أول ما تختاري المحافظة${CFG.free_shipping_over ? `، والشحن مجاني لأي طلب فوق ${egp(CFG.free_shipping_over)}` : ''}.</p>
      <h2>مدة التوصيل</h2><ul><li>القاهرة والجيزة: يوم لـ يومين</li><li>الإسكندرية والدلتا والقناة: 2 لـ 4 أيام</li><li>الصعيد والمحافظات البعيدة: 3 لـ 7 أيام</li></ul>
      <h2>قبل الشحن</h2><p>بنكلمك أو نبعتلك واتساب نأكد الطلب والعنوان، وبعدها بيتسلم لشركة الشحن وتقدري تتابعيه من صفحة <a data-link href="${link('/track')}" style="color:var(--pink-deep)">تتبعي طلبك</a>.</p>`],
    returns: ['المعاينة والاستلام', `<p>عايزينك تكوني مبسوطة بشنطتك من أول نظرة:</p>
      <ul><li>تقدري تعايني الشنطة مع المندوب قبل ما تدفعي.</li><li>لو فيه أي مشكلة في الطلب وقت الاستلام، كلمينا على واتساب فوراً وابعتي كود الطلب.</li></ul>`],
    about: ['حكايتنا', `<p>بون بون بدأت من فكرة بسيطة: الشنطة الحلوة مش لازم تكون غالية. بنختار موديلات عملية وشيك، وبنوفر كل موديل بأكتر من لون عشان تلاقي اللي يليق على لبسك ومزاجك.</p><p>كل أوردر بيتغلف بعناية وبيوصلك لحد باب البيت. أهلاً بيكي في عيلة بون بون 🍬</p>`],
    contact: ['كلمينا', `<p>متاحين نرد عليكي كل يوم من 11 الصبح لـ 11 بالليل.</p>
      <div class="hero-cta"><a class="btn btn-wa" target="_blank" rel="noopener" href="${wa('أهلاً بون بون 👋')}">واتساب</a>
      ${CFG.instagram ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://instagram.com/${esc(CFG.instagram)}">إنستجرام</a>` : ''}</div>
      <p style="margin-top:16px">أو اتصلي بينا على <b dir="ltr">${esc(CFG.phone)}</b></p>`],
  };
  function page(name) {
    const pg = PAGES[name];
    if (!pg) return notFound();
    setTitle(pg[0]);
    main.innerHTML = `<div class="wrap narrow prose"><div class="page-head"><h1>${pg[0]}</h1></div>${pg[1]}</div>`;
  }
  function notFound() {
    setTitle('الصفحة مش موجودة');
    main.innerHTML = `<div class="wrap empty">${bagSVG('#B9A3D6', 'clutch', '')}<h1>الصفحة دي مش موجودة</h1><p class="muted">بس الشنط موجودة 😉</p><a class="btn" data-link href="${link('/shop')}">شوفي الشنط</a></div>`;
  }

  // ================= تشغيل =================
  (async function boot() {
    try { CFG = await API.init(); }
    catch (e) { main.innerHTML = errBox(e); return; }
    if (hashMode()) $$('a[data-link]').forEach((a) => { a.dataset.href = a.getAttribute('href'); a.setAttribute('href', '#' + a.getAttribute('href')); });
    $('#navCats').innerHTML = (CFG.categories || []).slice(0, 3).map((c) => `<a href="${link('/shop?category=' + c.slug)}" data-link>${esc(c.name)}</a>`).join('');
    const ann = (CFG.announcement || '').split('•').map((x) => x.trim()).filter(Boolean);
    $('#announce').innerHTML = ann.length ? `<div class="ann-track">${[0, 1, 2].map(() => `<span>${ann.map((t) => esc(t)).join(' <b>✦</b> ')} <b>✦</b> </span>`).join('')}</div>` : '';
    $('#announce').hidden = !CFG.announcement;
    $('#year').textContent = new Date().getFullYear();
    $('#social').innerHTML = [CFG.instagram && `<a href="https://instagram.com/${esc(CFG.instagram)}" target="_blank" rel="noopener" aria-label="إنستجرام">${ICON.ig}</a>`,
      CFG.tiktok && `<a href="https://tiktok.com/@${esc(CFG.tiktok)}" target="_blank" rel="noopener" aria-label="تيك توك">${ICON.tt}</a>`,
      CFG.whatsapp && `<a href="${wa('أهلاً بون بون')}" target="_blank" rel="noopener" aria-label="واتساب">${ICON.wa}</a>`].filter(Boolean).join('');
    if (CFG.whatsapp) { $('#waFloat').href = wa('أهلاً بون بون 👋 عندي سؤال'); $('#waFloat').hidden = false; }
    updateBadge();
    render();
  })();
})();

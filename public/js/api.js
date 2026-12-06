/* طبقة الاتصال بالسيرفر.
 * لو الصفحة اتفتحت من غير سيرفر (معاينة)، بتشتغل على بيانات تجريبية جوه المتصفح. */
(function () {
  const API = {
    mode: 'server',
    async init() {
      try {
        const r = await fetch('/api/config', { headers: { Accept: 'application/json' } });
        if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw 0;
        this.config = await r.json();
      } catch {
        if (!window.BB_DEMO) throw new Error('تعذر الاتصال بالسيرفر');
        this.mode = 'demo';
        this.config = window.BB_DEMO.config;
      }
      return this.config;
    },
    async req(method, url, body) {
      if (this.mode === 'demo') return Demo.handle(method, url, body);
      const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'حصلت مشكلة، جربي تاني');
      return data;
    },
    products(q = {}) { return this.req('GET', '/api/products?' + new URLSearchParams(q)); },
    product(slug) { return this.req('GET', '/api/products/' + encodeURIComponent(slug)); },
    quote(body) { return this.req('POST', '/api/cart/quote', body); },
    order(body) { return this.req('POST', '/api/orders', body); },
    track(code, phone) { return this.req('GET', '/api/orders/track?' + new URLSearchParams({ code, phone })); },
  };

  // ---------- وضع المعاينة ----------
  const Demo = {
    orders() { try { return JSON.parse(localStorage.getItem('bb_demo_orders') || '[]'); } catch { return []; } },
    save(o) { try { localStorage.setItem('bb_demo_orders', JSON.stringify(o)); } catch {} },
    handle(method, url, body) {
      const D = window.BB_DEMO;
      const u = new URL(url, 'http://x');
      const q = Object.fromEntries(u.searchParams);
      const p = u.pathname;
      if (p === '/api/products') {
        let items = D.products.filter((x) => (!q.category || x.category?.slug === q.category) && (!q.featured || x.featured) &&
          (!q.q || (x.name + x.description + x.sku).includes(q.q)) && (!q.color || x.colors.some((c) => c.name.includes(q.color))));
        const s = { price_asc: (a, b) => a.price - b.price, price_desc: (a, b) => b.price - a.price, best: (a, b) => b.sold_count - a.sold_count, new: (a, b) => b.id - a.id };
        items = items.slice().sort(s[q.sort] || ((a, b) => b.featured - a.featured || b.id - a.id));
        return items.slice(0, Number(q.limit) || 60);
      }
      if (p.startsWith('/api/products/')) {
        const x = D.products.find((y) => y.slug === decodeURIComponent(p.split('/').pop()));
        if (!x) throw new Error('المنتج مش موجود');
        return { ...x, related: D.products.filter((y) => y.id !== x.id).sort((a, b) => (b.category?.slug === x.category?.slug) - (a.category?.slug === x.category?.slug)).slice(0, 4) };
      }
      if (p === '/api/cart/quote') return this.quote(body);
      if (p === '/api/orders') {
        if (!/^01[0125]\d{8}$/.test(String(body.phone || '').replace(/\s/g, ''))) throw new Error('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 01');
        const c = this.quote(body);
        const code = 'BB' + Math.floor(100000 + Math.random() * 899999);
        const all = this.orders();
        all.push({ code, phone: body.phone, status: 'new', status_label: 'جديد', created_at: new Date().toISOString().slice(0, 19).replace('T', ' '), items: c.lines, ...c, payment_label: body.payment_method });
        this.save(all);
        return { code, total: c.total, days: c.days, payment_method: body.payment_method };
      }
      if (p === '/api/orders/track') {
        const o = this.orders().find((x) => x.code.toLowerCase() === String(q.code).toLowerCase() && x.phone === q.phone);
        if (!o) throw new Error('مفيش طلب بالكود والرقم دول');
        return o;
      }
      throw new Error('مش متاح في المعاينة');
    },
    quote(b) {
      const D = window.BB_DEMO;
      if (!b.items?.length) throw new Error('السلة فاضية');
      const lines = b.items.map((it) => {
        const x = D.products.find((y) => y.id === it.product_id);
        if (!x) throw new Error('منتج في السلة مبقاش متاح');
        const c = x.colors.find((k) => k.name === it.color) || x.colors[0];
        return { product_id: x.id, name: x.name, slug: x.slug, color: c.name, hex: c.hex, image: c.images[0] || '', qty: it.qty, price: x.price, line_total: x.price * it.qty };
      });
      const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
      const g = D.config.shipping.find((s) => s.governorate === b.governorate);
      let shipping = g ? g.price : 0;
      if (D.config.free_shipping_over && subtotal >= D.config.free_shipping_over) shipping = 0;
      let discount = 0, coupon = '';
      if (b.coupon) {
        const code = String(b.coupon).toUpperCase();
        if (code === 'WELCOME10') { discount = Math.round(subtotal / 10); coupon = code; }
        else if (code === 'FREESHIP' && subtotal >= 700) { shipping = 0; coupon = code; }
        else throw new Error('كود الخصم مش صحيح');
      }
      return { lines, subtotal, discount, shipping, total: subtotal - discount + shipping, days: g ? g.days : '', coupon };
    },
  };
  window.API = API;
})();

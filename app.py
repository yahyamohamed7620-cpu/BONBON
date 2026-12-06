"""
BonBon — متجر شنط حريمي
باك إند بايثون (Flask + SQLite). نفس الـ API بتاع نسخة Node بالظبط، والواجهة زي ما هي.
تشغيل محلي:  python app.py      —  على PythonAnywhere: شوف README.md
"""
import base64
import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from html import escape as _esc

from flask import Flask, Response, g, jsonify, request, send_from_directory


def _load_env():
    f = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
    if not os.path.exists(f):
        return
    for line in open(f, encoding='utf-8'):
        m = re.match(r'^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$', line)
        if m and m.group(1) not in os.environ:
            os.environ[m.group(1)] = m.group(2).strip('"\'')


_load_env()
import db as dbm  # noqa: E402  (بعد تحميل .env عشان DATA_DIR)

BASE_DIR = dbm.BASE_DIR
PUBLIC_DIR = os.path.join(BASE_DIR, 'public')
UPLOAD_DIR = os.path.join(dbm.DATA_DIR, 'uploads')
os.makedirs(UPLOAD_DIR, exist_ok=True)
ADMIN_PASSWORD = os.environ.get('ADMIN_PASSWORD') or ''
SESSION_SECRET = os.environ.get('SESSION_SECRET') or ''
SITE_URL_ENV = (os.environ.get('SITE_URL') or '').rstrip('/')


dbm.init_db()
app = Flask(__name__, static_folder=None)
app.config['MAX_CONTENT_LENGTH'] = 8 * 1024 * 1024
try:
    app.json.ensure_ascii = False
except AttributeError:  # Flask قديم
    app.config['JSON_AS_ASCII'] = False


# ============ أدوات مساعدة ============
class HttpError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def bad(msg):
    raise HttpError(400, msg)


def db():
    if 'db' not in g:
        g.db = dbm.connect()
    return g.db


@app.teardown_appcontext
def _close_db(exc):
    con = g.pop('db', None)
    if con is not None:
        con.close()


def one(sql, *args):
    return db().execute(sql, args).fetchone()


def allrows(sql, *args):
    return db().execute(sql, args).fetchall()


def site_url():
    return SITE_URL_ENV or request.host_url.rstrip('/')


def body():
    data = request.get_json(silent=True)
    if data is None:
        if request.data:
            bad('بيانات غير صالحة')
        return {}
    if not isinstance(data, dict):
        bad('بيانات غير صالحة')
    return data


def s(v, mx=500):
    return v.strip()[:mx] if isinstance(v, str) else ''


def num(v):
    try:
        n = float(v)
        return n if n == n and n not in (float('inf'), float('-inf')) else None
    except (TypeError, ValueError):
        return None


def money(n):
    n = round(n * 100) / 100
    return int(n) if float(n).is_integer() else n


AR_DIGITS = '٠١٢٣٤٥٦٧٨٩'


def norm_phone(p):
    p = re.sub(r'[\s-]', '', s(p, 20))
    p = ''.join(str(AR_DIGITS.index(ch)) if ch in AR_DIGITS else ch for ch in p)
    return re.sub(r'^\+?20', '0', p)


PHONE_RE = re.compile(r'^01[0125]\d{8}$')


def slugify(x):
    x = re.sub(r'[^a-z0-9؀-ۿ]+', '-', s(x, 120).lower()).strip('-')
    return x or 'p-' + str(int(time.time()))


def settings():
    return {r['key']: r['value'] for r in allrows('SELECT key, value FROM settings')}


# Rate limit بسيط في الذاكرة
_buckets = {}
_lock = threading.Lock()


def rate_limit(key, mx, window):
    ip = (request.headers.get('X-Forwarded-For') or request.remote_addr or '').split(',')[0].strip()
    k = key + ':' + ip
    now = time.time()
    with _lock:
        b = _buckets.get(k)
        if not b or now > b[1]:
            b = [0, now + window]
        b[0] += 1
        _buckets[k] = b
        if len(_buckets) > 5000:
            for kk in [kk for kk, bb in _buckets.items() if now > bb[1]]:
                _buckets.pop(kk, None)
    if b[0] > mx:
        raise HttpError(429, 'محاولات كتير، استنى شوية وجرب تاني')


# ============ دخول الأدمن (توكن موقّع HMAC) ============
def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def b64u_dec(x):
    return base64.urlsafe_b64decode(x + '=' * (-len(x) % 4))


# ---- كلمة سر الأدمن: متخزنة كـ hash في قاعدة البيانات وتتغير من لوحة التحكم ----
def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac('sha256', pw.encode(), salt.encode(), 200_000).hex()
    return f'pbkdf2${salt}${h}'


def pw_record():
    rec = (one("SELECT value FROM settings WHERE key = 'admin_pw'") or {}).get('value')
    if rec:
        return rec
    if ADMIN_PASSWORD:  # كلمة سر قديمة من .env لو موجودة
        return 'env$' + hashlib.sha256(ADMIN_PASSWORD.encode()).hexdigest()
    return None


def check_pw(pw, rec):
    if not rec:
        return False
    if rec.startswith('env$'):
        return hmac.compare_digest(rec, 'env$' + hashlib.sha256(pw.encode()).hexdigest())
    _, salt, h = rec.split('$')
    return hmac.compare_digest(hash_pw(pw, salt), rec)


def secret():
    # تغيير كلمة السر بيغيّر المفتاح، فكل الجلسات القديمة بتخرج
    return hashlib.sha256(('bb:' + SESSION_SECRET + ':' + (pw_record() or '')).encode()).digest()


def sign(payload):
    bd = b64u(json.dumps(payload).encode())
    sig = b64u(hmac.new(secret(), bd.encode(), hashlib.sha256).digest())
    return bd + '.' + sig


def verify(token):
    if not token or '.' not in token:
        return None
    bd, sig = token.split('.', 1)
    if not pw_record():
        return None
    exp = b64u(hmac.new(secret(), bd.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, exp):
        return None
    try:
        p = json.loads(b64u_dec(bd))
    except Exception:
        return None
    return p if p.get('exp', 0) > time.time() * 1000 else None


def require_admin():
    h = request.headers.get('Authorization', '')
    if not verify(re.sub(r'^Bearer\s+', '', h, flags=re.I)):
        raise HttpError(401, 'لازم تسجل دخول')


# ============ المنتجات ============
def parse_product(row, admin=False):
    if not row:
        return None
    colors = json.loads(row['colors'] or '[]')
    stock = sum(int(c.get('stock') or 0) for c in colors)
    cat = one('SELECT slug, name FROM categories WHERE id=?', row['category_id']) if row['category_id'] else None
    out_colors = []
    for c in colors:
        st = int(c.get('stock') or 0)
        oc = {'name': c['name'], 'hex': c['hex'], 'images': c.get('images') or [], 'in_stock': st > 0}
        if admin:
            oc['stock'] = st
        out_colors.append(oc)
    p = {
        'id': row['id'], 'slug': row['slug'], 'sku': row['sku'], 'name': row['name'], 'description': row['description'],
        'category': {'id': row['category_id'], 'slug': cat['slug'], 'name': cat['name']} if cat else None,
        'price': row['price'], 'compare_price': row['compare_price'] or None,
        'colors': out_colors, 'dimensions': row['dimensions'], 'material': row['material'],
        'featured': bool(row['featured']), 'in_stock': stock > 0, 'sold_count': row['sold_count'], 'created_at': row['created_at'],
    }
    if admin:
        p.update(supplier_code=row['supplier_code'], supplier_price=row['supplier_price'], active=bool(row['active']), stock=stock)
    return p


def list_products(q):
    where, args = ['p.active = 1'], []
    if q.get('category'):
        where.append('c.slug = ?'); args.append(q['category'])
    if q.get('featured'):
        where.append('p.featured = 1')
    if q.get('q'):
        where.append('(p.name LIKE ? OR p.description LIKE ? OR p.sku LIKE ?)'); args += ['%' + q['q'] + '%'] * 3
    if num(q.get('min')):
        where.append('p.price >= ?'); args.append(num(q['min']))
    if num(q.get('max')):
        where.append('p.price <= ?'); args.append(num(q['max']))
    sorts = {'new': 'p.created_at DESC, p.id DESC', 'price_asc': 'p.price ASC', 'price_desc': 'p.price DESC', 'best': 'p.sold_count DESC'}
    order = sorts.get(q.get('sort'), 'p.featured DESC, p.id DESC')
    limit = min(int(num(q.get('limit')) or 60), 100)
    rows = allrows(f"""SELECT p.* FROM products p LEFT JOIN categories c ON c.id = p.category_id
        WHERE {' AND '.join(where)} ORDER BY {order} LIMIT {limit}""", *args)
    items = [parse_product(r) for r in rows]
    if q.get('color'):
        items = [p for p in items if any(q['color'] in c['name'] for c in p['colors'])]
    return items


def validate_product(b):
    name = s(b.get('name'), 120)
    if not name:
        bad('اسم المنتج مطلوب')
    price = num(b.get('price'))
    if not price or price <= 0:
        bad('السعر لازم يكون أكبر من صفر')
    colors = b.get('colors') if isinstance(b.get('colors'), list) else []
    if not colors:
        bad('ضيف لون واحد على الأقل')
    clean = []
    for c in colors[:20]:
        c = c if isinstance(c, dict) else {}
        imgs = [u for u in (c.get('images') if isinstance(c.get('images'), list) else [])
                if isinstance(u, str) and re.match(r'^/uploads/[\w.-]+$|^https://', u)][:8]
        hx = c.get('hex') if isinstance(c.get('hex'), str) and re.match(r'^#[0-9a-fA-F]{6}$', c.get('hex')) else '#cccccc'
        clean.append({'name': s(c.get('name'), 40) or 'لون', 'hex': hx, 'stock': max(0, int(num(c.get('stock')) or 0)), 'images': imgs})
    cp = num(b.get('compare_price'))
    return {
        'name': name, 'price': price,
        'sku': s(b.get('sku'), 40) or 'BB-' + secrets.token_hex(4).upper(),
        'slug': slugify(b.get('slug') or b.get('sku') or name),
        'supplier_code': s(b.get('supplier_code'), 40),
        'supplier_price': num(b.get('supplier_price')) or 0,
        'description': s(b.get('description'), 3000),
        'category_id': int(num(b.get('category_id'))) if num(b.get('category_id')) else None,
        'compare_price': cp if cp and cp > price else None,
        'colors': json.dumps(clean, ensure_ascii=False),
        'dimensions': s(b.get('dimensions'), 80), 'material': s(b.get('material'), 80),
        'featured': 1 if b.get('featured') else 0, 'active': 0 if b.get('active') is False else 1,
    }


# ============ الطلبات ============
def compute_cart(items, coupon_code, governorate):
    if not isinstance(items, list) or not items:
        bad('السلة فاضية')
    if len(items) > 20:
        bad('عدد المنتجات كبير')
    lines = []
    for it in items:
        it = it if isinstance(it, dict) else {}
        qty = num(it.get('qty'))
        qty = int(qty) if qty is not None else 0
        if not 1 <= qty <= 10:
            bad('الكمية لازم تكون من 1 لـ 10')
        row = one('SELECT * FROM products WHERE id = ? AND active = 1', int(num(it.get('product_id')) or 0))
        if not row:
            bad('منتج في السلة مبقاش متاح')
        colors = json.loads(row['colors'])
        want = it.get('color')
        color = next((c for c in colors if c['name'] == want), None) if want else colors[0]
        if not color:
            bad(f'اللون المختار من "{row["name"]}" مش موجود')
        lines.append({'product_id': row['id'], 'sku': row['sku'], 'supplier_code': row['supplier_code'], 'name': row['name'], 'slug': row['slug'],
                      'color': color['name'], 'hex': color['hex'], 'image': (color.get('images') or [''])[0], 'qty': qty,
                      'price': row['price'], 'line_total': money(row['price'] * qty), '_stock': int(color.get('stock') or 0)})
    need = {}
    for l in lines:
        k = (l['product_id'], l['color'])
        need[k] = need.get(k, 0) + l['qty']
    for l in lines:
        if need[(l['product_id'], l['color'])] > l['_stock']:
            bad(f'"{l["name"]}" — {l["color"]}: المتاح {l["_stock"]} بس')

    subtotal = money(sum(l['line_total'] for l in lines))
    st = settings()
    shipping, days = 0, ''
    if governorate:
        r = one('SELECT price, days FROM shipping_rates WHERE governorate = ?', governorate)
        if not r:
            bad('اختاري المحافظة من القائمة')
        shipping, days = r['price'], r['days']
    free_over = num(st.get('free_shipping_over')) or 0
    if free_over and subtotal >= free_over:
        shipping = 0

    discount, coupon = 0, None
    if coupon_code:
        coupon = one('SELECT * FROM coupons WHERE code = ? COLLATE NOCASE AND active = 1', s(coupon_code, 40))
        if not coupon:
            bad('كود الخصم مش صحيح')
        if coupon['expires_at'] and coupon['expires_at'] < datetime.now().strftime('%Y-%m-%d'):
            bad('كود الخصم انتهى')
        if coupon['max_uses'] and coupon['used'] >= coupon['max_uses']:
            bad('كود الخصم خلص')
        if subtotal < (coupon['min_subtotal'] or 0):
            bad(f'الكود ده لطلبات أكتر من {coupon["min_subtotal"]} جنيه')
        if coupon['type'] == 'percent':
            discount = round(subtotal * min(coupon['value'], 90) / 100)
        elif coupon['type'] == 'fixed':
            discount = min(coupon['value'], subtotal)
        elif coupon['type'] == 'free_shipping':
            shipping = 0
    total = money(subtotal - discount + shipping)
    for l in lines:
        l.pop('_stock')
    return {'lines': lines, 'subtotal': subtotal, 'discount': discount, 'shipping': shipping, 'total': total,
            'days': days, 'coupon': coupon['code'] if coupon else ''}


def adjust_stock(lines, sign_):
    for l in lines:
        row = one('SELECT colors FROM products WHERE id = ?', l['product_id'])
        if not row:
            continue
        colors = json.loads(row['colors'])
        for c in colors:
            if c['name'] == l['color']:
                c['stock'] = max(0, int(c.get('stock') or 0) + sign_ * l['qty'])
        db().execute('UPDATE products SET colors = ?, sold_count = MAX(0, sold_count - ?) WHERE id = ?',
                     (json.dumps(colors, ensure_ascii=False), sign_ * l['qty'], l['product_id']))


def new_order_code():
    while True:
        code = 'BB' + str(secrets.randbelow(900000) + 100000)
        if not one('SELECT 1 AS x FROM orders WHERE code = ?', code):
            return code


STATUS = {'new': 'جديد', 'confirmed': 'متأكد', 'shipped': 'اتشحن', 'delivered': 'اتسلم', 'cancelled': 'ملغي', 'returned': 'مرتجع'}
PM = {'cod': 'دفع عند الاستلام', 'instapay': 'إنستاباي', 'wallet': 'محفظة إلكترونية'}


def notify_telegram(code, name, phone, gov, cart, pm):
    token, chat = os.environ.get('TELEGRAM_BOT_TOKEN'), os.environ.get('TELEGRAM_CHAT_ID')
    if not token or not chat:
        return
    items = '\n'.join(f"• {l['name']} ({l['color']}) × {l['qty']}" + (f" — كود المورد {l['supplier_code']}" if l['supplier_code'] else '') for l in cart['lines'])
    text = f"🛍️ طلب جديد {code}\n{name} — {phone}\n{gov}\n{items}\nالإجمالي: {cart['total']} ج ({PM[pm]})"

    def send():
        try:
            req = urllib.request.Request(f'https://api.telegram.org/bot{token}/sendMessage',
                                         data=json.dumps({'chat_id': chat, 'text': text}).encode(),
                                         headers={'Content-Type': 'application/json'})
            urllib.request.urlopen(req, timeout=8).read()
        except Exception as e:  # الإشعار اختياري، ما يوقفش الطلب
            print('telegram:', e)
    threading.Thread(target=send, daemon=True).start()


def create_order(b):
    name = s(b.get('customer_name'), 80)
    if len(name) < 3:
        bad('اكتبي الاسم بالكامل')
    phone = norm_phone(b.get('phone'))
    if not PHONE_RE.match(phone):
        bad('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 01')
    alt = norm_phone(b.get('alt_phone')) if b.get('alt_phone') else ''
    if alt and not PHONE_RE.match(alt):
        bad('رقم الموبايل التاني مش صحيح')
    gov = s(b.get('governorate'), 40)
    if not gov:
        bad('اختاري المحافظة')
    city = s(b.get('city'), 80)
    if not city:
        bad('اكتبي المدينة أو المنطقة')
    address = s(b.get('address'), 300)
    if len(address) < 8:
        bad('اكتبي العنوان بالتفصيل')
    st = settings()
    methods = {'cod': st.get('cod_enabled') == '1', 'instapay': st.get('instapay_enabled') == '1', 'wallet': st.get('wallet_enabled') == '1'}
    pm = s(b.get('payment_method'), 20)
    if not methods.get(pm):
        bad('طريقة الدفع مش متاحة')

    cart = compute_cart(b.get('items'), b.get('coupon'), gov)
    code = new_order_code()
    con = db()
    con.execute('BEGIN IMMEDIATE')
    try:
        con.execute("""INSERT INTO orders (code, customer_name, phone, alt_phone, governorate, city, address, notes, payment_method, payment_ref, items, subtotal, discount, coupon, shipping, total)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (code, name, phone, alt, gov, city, address, s(b.get('notes'), 500), pm, s(b.get('payment_ref'), 80),
                     json.dumps(cart['lines'], ensure_ascii=False), cart['subtotal'], cart['discount'], cart['coupon'], cart['shipping'], cart['total']))
        adjust_stock(cart['lines'], -1)
        if cart['coupon']:
            con.execute('UPDATE coupons SET used = used + 1 WHERE code = ? COLLATE NOCASE', (cart['coupon'],))
        con.execute('COMMIT')
    except Exception:
        con.execute('ROLLBACK')
        raise
    notify_telegram(code, name, phone, gov, cart, pm)
    return {'code': code, 'total': cart['total'], 'days': cart['days'], 'payment_method': pm}


def parse_order(o):
    return {**o, 'items': json.loads(o['items']), 'status_label': STATUS.get(o['status']), 'payment_label': PM.get(o['payment_method'])}


def strip_supplier(lines):
    return [{k: v for k, v in l.items() if k != 'supplier_code'} for l in lines]


# ============ مسارات الـ API العامة ============
@app.get('/api/config')
def api_config():
    st = settings()
    return {
        'store_name': st.get('store_name'), 'whatsapp': st.get('whatsapp'), 'phone': st.get('phone'),
        'instagram': st.get('instagram'), 'tiktok': st.get('tiktok'), 'announcement': st.get('announcement'),
        'free_shipping_over': num(st.get('free_shipping_over')) and money(num(st.get('free_shipping_over'))) or 0,
        'payments': {'cod': st.get('cod_enabled') == '1', 'instapay': st.get('instapay_enabled') == '1', 'wallet': st.get('wallet_enabled') == '1'},
        'instapay': st.get('instapay'), 'wallet_number': st.get('wallet_number'),
        # الأقسام اللي فيها منتجات بس بتظهر في المتجر
        'categories': allrows('SELECT c.id, c.slug, c.name FROM categories c WHERE EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id AND p.active = 1) ORDER BY c.sort, c.id'),
        'shipping': allrows('SELECT governorate, price, days FROM shipping_rates ORDER BY sort, governorate'),
    }


@app.get('/api/products')
def api_products():
    return jsonify(list_products(request.args.to_dict()))


@app.get('/api/products/<path:slug>')
def api_product(slug):
    row = one('SELECT * FROM products WHERE slug = ? AND active = 1', slug)
    if not row:
        raise HttpError(404, 'المنتج مش موجود')
    p = parse_product(row)
    p['related'] = [parse_product(r) for r in allrows(
        'SELECT * FROM products WHERE active = 1 AND id != ? ORDER BY (category_id = ?) DESC, sold_count DESC LIMIT 4', row['id'], row['category_id'])]
    return p


@app.post('/api/cart/quote')
def api_quote():
    rate_limit('quote', 120, 60)
    b = body()
    c = compute_cart(b.get('items'), b.get('coupon'), b.get('governorate'))
    c['lines'] = strip_supplier(c['lines'])
    return c


@app.post('/api/orders')
def api_order():
    rate_limit('order', 8, 600)
    return create_order(body())


@app.get('/api/orders/track')
def api_track():
    rate_limit('track', 30, 600)
    o = one('SELECT * FROM orders WHERE code = ? COLLATE NOCASE AND phone = ?', s(request.args.get('code'), 20), norm_phone(request.args.get('phone', '')))
    if not o:
        raise HttpError(404, 'مفيش طلب بالكود والرقم دول')
    p = parse_order(o)
    return {k: p[k] for k in ('code', 'status', 'status_label', 'created_at', 'updated_at', 'subtotal', 'discount', 'shipping', 'total', 'payment_label', 'governorate')} | \
        {'items': strip_supplier(p['items'])}


# ============ مسارات الأدمن ============
def new_token():
    return {'token': sign({'role': 'admin', 'exp': int(time.time() * 1000) + 7 * 864e5})}


def valid_new_pw(pw):
    pw = pw if isinstance(pw, str) else ''
    if len(pw) < 6:
        bad('كلمة السر لازم تكون 6 حروف أو أرقام على الأقل')
    if len(pw) > 128:
        bad('كلمة السر طويلة زيادة')
    return pw


@app.get('/api/admin/status')
def admin_status():
    return {'setup_needed': pw_record() is None}


@app.post('/api/admin/setup')
def admin_setup():
    # بتشتغل مرة واحدة بس: أول ما تتعمل كلمة سر، الطريق ده بيتقفل
    rate_limit('setup', 5, 900)
    if pw_record() is not None:
        raise HttpError(403, 'كلمة السر متعملة قبل كده، سجل دخول عادي')
    pw = valid_new_pw(body().get('password'))
    db().execute("INSERT INTO settings (key, value) VALUES ('admin_pw', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (hash_pw(pw),))
    return new_token()


@app.post('/api/admin/login')
def admin_login():
    rate_limit('login', 6, 900)
    rec = pw_record()
    if rec is None:
        raise HttpError(403, 'اعمل كلمة سر الأول')
    if not check_pw(str(body().get('password') or ''), rec):
        raise HttpError(401, 'كلمة السر غلط')
    return new_token()


@app.put('/api/admin/password')
def admin_change_password():
    rate_limit('chpw', 6, 900)
    b = body()
    if not check_pw(str(b.get('current') or ''), pw_record()):
        raise HttpError(400, 'كلمة السر الحالية غلط')
    pw = valid_new_pw(b.get('new'))
    db().execute("INSERT INTO settings (key, value) VALUES ('admin_pw', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (hash_pw(pw),))
    return new_token()  # توكن جديد للجلسة دي، والجلسات التانية بتخرج


PUBLIC_ADMIN = {'/api/admin/login', '/api/admin/status', '/api/admin/setup'}


@app.before_request
def _guard_admin():
    if request.path.startswith('/api/admin/') and request.path not in PUBLIC_ADMIN:
        require_admin()


@app.get('/api/admin/stats')
def admin_stats():
    ok = "status NOT IN ('cancelled','returned')"
    products = [parse_product(r, True) for r in allrows('SELECT * FROM products')]
    low = [{'id': p['id'], 'name': p['name'], 'sku': p['sku'], 'supplier_code': p['supplier_code'], 'color': c['name'], 'stock': c['stock']}
           for p in products for c in p['colors'] if c['stock'] <= 2]
    daily = allrows(f"""SELECT date(created_at) d, COUNT(*) n, COALESCE(SUM(total),0) t FROM orders
        WHERE {ok} AND created_at >= datetime('now','-13 days') GROUP BY d ORDER BY d""")
    profit = 0
    for o in allrows("SELECT items FROM orders WHERE status = 'delivered'"):
        for l in json.loads(o['items']):
            sp = (one('SELECT supplier_price FROM products WHERE id = ?', l['product_id']) or {}).get('supplier_price') or 0
            if sp:
                profit += (l['price'] - sp) * l['qty']
    return {
        'today': one(f"SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM orders WHERE {ok} AND date(created_at) = date('now')"),
        'month': one(f"SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM orders WHERE {ok} AND strftime('%Y-%m',created_at) = strftime('%Y-%m','now')"),
        'pending': one("SELECT COUNT(*) n FROM orders WHERE status IN ('new','confirmed')")['n'],
        'by_status': allrows('SELECT status, COUNT(*) n FROM orders GROUP BY status'),
        'delivered_profit': money(profit), 'products': len(products), 'low_stock': low[:30], 'daily': daily,
        'top': allrows('SELECT id, name, sku, sold_count FROM products ORDER BY sold_count DESC LIMIT 5'),
    }


@app.get('/api/admin/products')
def admin_products():
    return jsonify([parse_product(r, True) for r in allrows('SELECT * FROM products ORDER BY id DESC')])


PRODUCT_COLS = ['slug', 'sku', 'supplier_code', 'supplier_price', 'name', 'description', 'category_id', 'price', 'compare_price',
                'colors', 'dimensions', 'material', 'featured', 'active']


@app.post('/api/admin/products')
def admin_product_create():
    p = validate_product(body())
    if one('SELECT 1 AS x FROM products WHERE slug = ?', p['slug']):
        p['slug'] += '-' + secrets.token_hex(3)
    if one('SELECT 1 AS x FROM products WHERE sku = ?', p['sku']):
        bad('الـ SKU ده مستخدم قبل كده')
    cur = db().execute(f"INSERT INTO products ({','.join(PRODUCT_COLS)}) VALUES ({','.join(':' + c for c in PRODUCT_COLS)})", p)
    return parse_product(one('SELECT * FROM products WHERE id = ?', cur.lastrowid), True)


@app.put('/api/admin/products/<int:pid>')
def admin_product_update(pid):
    if not one('SELECT 1 AS x FROM products WHERE id = ?', pid):
        raise HttpError(404, 'المنتج مش موجود')
    p = validate_product(body())
    if one('SELECT 1 AS x FROM products WHERE slug = ? AND id != ?', p['slug'], pid):
        p['slug'] += '-' + str(pid)
    if one('SELECT 1 AS x FROM products WHERE sku = ? AND id != ?', p['sku'], pid):
        bad('الـ SKU ده مستخدم لمنتج تاني')
    p['id'] = pid
    db().execute(f"UPDATE products SET {', '.join(c + '=:' + c for c in PRODUCT_COLS)} WHERE id=:id", p)
    return parse_product(one('SELECT * FROM products WHERE id = ?', pid), True)


@app.delete('/api/admin/products/<int:pid>')
def admin_product_delete(pid):
    # حذف ناعم: المنتج بيختفي من المتجر بس طلباته القديمة بتفضل سليمة
    db().execute('UPDATE products SET active = 0 WHERE id = ?', (pid,))
    return {'ok': True}


@app.post('/api/admin/upload')
def admin_upload():
    b = body()
    m = re.match(r'^data:(image/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$', b.get('data') or '')
    if not m:
        bad('الصورة لازم تكون PNG أو JPG أو WEBP')
    raw = base64.b64decode(m.group(3))
    if len(raw) > 5 * 1024 * 1024:
        bad('حجم الصورة أكبر من 5 ميجا')
    ext = 'jpg' if m.group(2) == 'jpeg' else m.group(2)
    name = secrets.token_hex(10) + '.' + ext
    with open(os.path.join(UPLOAD_DIR, name), 'wb') as f:
        f.write(raw)
    return {'url': '/uploads/' + name}


@app.get('/api/admin/categories')
def admin_categories():
    return jsonify(allrows('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1) AS count FROM categories c ORDER BY sort, id'))


@app.post('/api/admin/categories')
def admin_category_create():
    b = body()
    name = s(b.get('name'), 60)
    if not name:
        bad('اسم القسم مطلوب')
    slug = slugify(b.get('slug') or name)
    if one('SELECT 1 AS x FROM categories WHERE slug = ?', slug):
        bad('فيه قسم بنفس الرابط')
    db().execute('INSERT INTO categories (slug, name, sort) VALUES (?,?,?)', (slug, name, int(num(b.get('sort')) or 0)))
    return {'ok': True}


@app.put('/api/admin/categories/<int:cid>')
def admin_category_update(cid):
    b = body()
    name = s(b.get('name'), 60)
    if not name:
        bad('اسم القسم مطلوب')
    db().execute('UPDATE categories SET name = ?, sort = ? WHERE id = ?', (name, int(num(b.get('sort')) or 0), cid))
    return {'ok': True}


@app.delete('/api/admin/categories/<int:cid>')
def admin_category_delete(cid):
    db().execute('DELETE FROM categories WHERE id = ?', (cid,))
    return {'ok': True}


@app.get('/api/admin/orders')
def admin_orders():
    where, args = [], []
    st = request.args.get('status')
    q = request.args.get('q')
    if st:
        where.append('status = ?'); args.append(st)
    if q:
        where.append('(code LIKE ? OR phone LIKE ? OR customer_name LIKE ?)'); args += ['%' + q + '%'] * 3
    sql = f"SELECT * FROM orders {'WHERE ' + ' AND '.join(where) if where else ''} ORDER BY id DESC LIMIT 300"
    return jsonify([parse_order(o) for o in allrows(sql, *args)])


@app.patch('/api/admin/orders/<int:oid>')
def admin_order_update(oid):
    b = body()
    o = one('SELECT * FROM orders WHERE id = ?', oid)
    if not o:
        raise HttpError(404, 'الطلب مش موجود')
    status = b.get('status') if b.get('status') in STATUS else o['status']
    dead = lambda x: x in ('cancelled', 'returned')
    con = db()
    con.execute('BEGIN IMMEDIATE')
    try:
        # الإلغاء/المرتجع بيرجّع المخزون، والرجوع منهم بيخصمه تاني
        if not dead(o['status']) and dead(status):
            adjust_stock(json.loads(o['items']), +1)
        if dead(o['status']) and not dead(status):
            adjust_stock(json.loads(o['items']), -1)
        note = s(b.get('admin_note'), 1000) if 'admin_note' in b else o['admin_note']
        con.execute("UPDATE orders SET status = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?", (status, note, oid))
        con.execute('COMMIT')
    except Exception:
        con.execute('ROLLBACK')
        raise
    return parse_order(one('SELECT * FROM orders WHERE id = ?', oid))


@app.get('/api/admin/orders.csv')
def admin_orders_csv():
    rows = [parse_order(o) for o in allrows('SELECT * FROM orders ORDER BY id DESC')]
    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_ALL)
    w.writerow(['الكود', 'التاريخ', 'الاسم', 'الموبايل', 'المحافظة', 'المدينة', 'العنوان', 'المنتجات', 'أكواد المورد', 'الإجمالي', 'الدفع', 'الحالة'])
    for o in rows:
        w.writerow([o['code'], o['created_at'], o['customer_name'], o['phone'], o['governorate'], o['city'], o['address'],
                    ' | '.join(f"{l['name']} ({l['color']}) x{l['qty']}" for l in o['items']),
                    ' | '.join(f"{l['supplier_code']}x{l['qty']}" for l in o['items'] if l.get('supplier_code')),
                    o['total'], o['payment_label'], o['status_label']])
    return Response('﻿' + buf.getvalue(), mimetype='text/csv; charset=utf-8',
                    headers={'Content-Disposition': 'attachment; filename="bonbon-orders.csv"'})


@app.get('/api/admin/coupons')
def admin_coupons():
    return jsonify(allrows('SELECT * FROM coupons ORDER BY id DESC'))


def coupon_input(b):
    code = re.sub(r'\s', '', s(b.get('code'), 30).upper())
    if not code:
        bad('كود الخصم مطلوب')
    typ = b.get('type') if b.get('type') in ('percent', 'fixed', 'free_shipping') else 'percent'
    return (code, typ, num(b.get('value')) or 0, num(b.get('min_subtotal')) or 0, int(num(b.get('max_uses')) or 0),
            s(b.get('expires_at') or '', 20) or None, 0 if b.get('active') is False else 1)


@app.post('/api/admin/coupons')
def admin_coupon_create():
    vals = coupon_input(body())
    if one('SELECT 1 AS x FROM coupons WHERE code = ? COLLATE NOCASE', vals[0]):
        bad('الكود ده موجود قبل كده')
    db().execute('INSERT INTO coupons (code, type, value, min_subtotal, max_uses, expires_at, active) VALUES (?,?,?,?,?,?,?)', vals)
    return {'ok': True}


@app.put('/api/admin/coupons/<int:cid>')
def admin_coupon_update(cid):
    db().execute('UPDATE coupons SET code=?, type=?, value=?, min_subtotal=?, max_uses=?, expires_at=?, active=? WHERE id=?', (*coupon_input(body()), cid))
    return {'ok': True}


@app.delete('/api/admin/coupons/<int:cid>')
def admin_coupon_delete(cid):
    db().execute('DELETE FROM coupons WHERE id = ?', (cid,))
    return {'ok': True}


@app.get('/api/admin/shipping')
def admin_shipping():
    return jsonify(allrows('SELECT * FROM shipping_rates ORDER BY sort, governorate'))


@app.put('/api/admin/shipping')
def admin_shipping_update():
    b = body()
    if not isinstance(b.get('rates'), list):
        bad('بيانات غير صالحة')
    for r in b['rates']:
        if isinstance(r, dict) and num(r.get('price')) is not None and num(r.get('price')) >= 0:
            db().execute('UPDATE shipping_rates SET price = ?, days = ? WHERE governorate = ?', (num(r['price']), s(r.get('days'), 10), s(r.get('governorate'), 40)))
    return {'ok': True}


SETTING_KEYS = ['store_name', 'whatsapp', 'phone', 'instagram', 'tiktok', 'instapay', 'wallet_number', 'free_shipping_over',
                'announcement', 'cod_enabled', 'instapay_enabled', 'wallet_enabled']


def public_settings():
    st = settings()
    st.pop('admin_pw', None)
    return st


@app.get('/api/admin/settings')
def admin_settings():
    return public_settings()


@app.put('/api/admin/settings')
def admin_settings_update():
    b = body()
    for k in SETTING_KEYS:
        if k in b:
            db().execute('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', (k, s(str(b[k]), 300)))
    return public_settings()


# ============ تحديث تلقائي من GitHub ============
# أي push على الريبو بيستدعي /api/deploy (Webhook) أو تقدر تفتحه بنفسك:
# السيرفر بيعمل git pull للكود بس (data/ و .env مش في الريبو) وبعدين يعيد تشغيل الموقع.
import subprocess  # noqa: E402

WSGI_FILE = os.environ.get('WSGI_FILE') or '/var/www/bonbon_pythonanywhere_com_wsgi.py'


@app.route('/api/deploy', methods=['GET', 'POST'])
def deploy():
    rate_limit('deploy', 4, 300)
    if not os.path.isdir(os.path.join(BASE_DIR, '.git')):
        raise HttpError(400, 'الفولدر مش متوصل بـ git')
    r = subprocess.run(['git', '-C', BASE_DIR, 'pull', '--ff-only'], capture_output=True, text=True, timeout=90)
    out = (r.stdout + r.stderr).strip()[-1500:]
    if r.returncode != 0:
        return jsonify(ok=False, log=out), 500
    head = subprocess.run(['git', '-C', BASE_DIR, 'log', '-1', '--format=%h %s'], capture_output=True, text=True).stdout.strip()
    if 'Already up to date' not in out and os.path.exists(WSGI_FILE):
        os.utime(WSGI_FILE, None)  # بيعمل Reload للموقع
    return jsonify(ok=True, version=head, log=out)


# ============ صفحات + SEO ============
CSP = ("default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
       "font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'self'")


def render_shell(file, meta=None, status=200):
    with open(os.path.join(PUBLIC_DIR, file), encoding='utf-8') as f:
        html = f.read()
    st = settings()
    base = site_url()
    m = {'title': f"{st.get('store_name')} — شنط حريمي بألوان على مزاجك",
         'desc': 'شنط حريمي كروس وشولدر وهاند باج بألوان كتير وأسعار حلوة. شحن لكل محافظات مصر ودفع عند الاستلام.',
         'image': base + '/img/og.png', 'url': base + request.path, 'jsonld': None}
    m.update(meta or {})
    ld = m['jsonld'] or {'@context': 'https://schema.org', '@type': 'Store', 'name': st.get('store_name'), 'url': base, 'telephone': st.get('phone')}
    html = (html.replace('{{TITLE}}', _esc(m['title'])).replace('{{DESC}}', _esc(m['desc']))
            .replace('{{IMAGE}}', _esc(m['image'])).replace('{{URL}}', _esc(m['url']))
            .replace('{{JSONLD}}', json.dumps(ld, ensure_ascii=False).replace('<', '\\u003c')))
    return Response(html, status=status, mimetype='text/html', headers={'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP})


def product_meta(slug):
    row = one('SELECT * FROM products WHERE slug = ? AND active = 1', slug)
    if not row:
        return None
    p = parse_product(row)
    base = site_url()
    img = next((c['images'][0] for c in p['colors'] if c['images']), None)
    image = (img if img.startswith('http') else base + img) if img else base + '/img/og.png'
    return {
        'title': f"{p['name']} — {p['price']} جنيه | بون بون", 'desc': p['description'][:155], 'image': image,
        'jsonld': {'@context': 'https://schema.org', '@type': 'Product', 'name': p['name'], 'sku': p['sku'], 'description': p['description'],
                   'image': [image], 'brand': {'@type': 'Brand', 'name': 'BonBon'}, 'color': ', '.join(c['name'] for c in p['colors']),
                   'offers': {'@type': 'Offer', 'priceCurrency': 'EGP', 'price': p['price'], 'url': f"{base}/product/{p['slug']}",
                              'availability': 'https://schema.org/InStock' if p['in_stock'] else 'https://schema.org/OutOfStock',
                              'itemCondition': 'https://schema.org/NewCondition'}},
    }


@app.get('/robots.txt')
def robots():
    return Response(f"User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: {site_url()}/sitemap.xml\n", mimetype='text/plain')


@app.get('/sitemap.xml')
def sitemap():
    from urllib.parse import quote
    base = site_url()
    urls = ['/', '/shop', '/track', '/page/shipping', '/page/returns', '/page/about', '/page/contact']
    urls += ['/shop?category=' + c['slug'] for c in allrows('SELECT slug FROM categories')]
    urls += ['/product/' + quote(p['slug']) for p in allrows('SELECT slug FROM products WHERE active = 1')]
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + \
        '\n'.join(f'  <url><loc>{_esc(base + u)}</loc></url>' for u in urls) + '\n</urlset>'
    return Response(xml, mimetype='application/xml')


@app.get('/uploads/<path:name>')
def uploads(name):
    r = send_from_directory(UPLOAD_DIR, name, max_age=31536000)
    r.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    return r


@app.get('/admin')
@app.get('/admin/')
def admin_page():
    return render_shell('admin.html', {'title': 'لوحة التحكم — بون بون'})


SPA_RE = re.compile(r'^/($|shop$|cart$|checkout$|track$|order/[\w-]+$|page/[\w-]+$|product/)')


@app.get('/', defaults={'path': ''})
@app.get('/<path:path>')
def pages(path):
    p = '/' + path
    if path and path != 'index.html' and not path.startswith('api/'):
        full = os.path.normpath(os.path.join(PUBLIC_DIR, path))
        if full.startswith(PUBLIC_DIR + os.sep) and os.path.isfile(full) and not path.endswith('.html'):
            r = send_from_directory(PUBLIC_DIR, path, max_age=3600)
            return r
    if path.startswith('api/'):
        raise HttpError(404, 'مش موجود')
    m = re.match(r'^/product/([^/]+)$', p)
    if m:
        meta = product_meta(m.group(1))
        if meta:
            return render_shell('index.html', meta)
    if SPA_RE.match(p):
        return render_shell('index.html')
    return render_shell('index.html', {'title': 'الصفحة مش موجودة — بون بون'}, 404)


# ============ معالجة الأخطاء + هيدرز الأمان ============
@app.errorhandler(HttpError)
def _http_error(e):
    return jsonify(error=e.message), e.status


@app.errorhandler(404)
def _nf(e):
    if request.path.startswith('/api/'):
        return jsonify(error='مش موجود'), 404
    return render_shell('index.html', {'title': 'الصفحة مش موجودة — بون بون'}, 404)


@app.errorhandler(405)
def _na(e):
    return jsonify(error='Method not allowed'), 405


@app.errorhandler(413)
def _too_big(e):
    return jsonify(error='الملف أو البيانات أكبر من المسموح'), 413


@app.errorhandler(Exception)
def _err(e):
    if hasattr(e, 'code') and isinstance(getattr(e, 'code'), int) and e.code < 500:
        return jsonify(error=str(e)), e.code
    app.logger.exception(e)
    return jsonify(error='حصلت مشكلة، جرب تاني'), 500


@app.after_request
def _headers(r):
    r.headers['X-Content-Type-Options'] = 'nosniff'
    r.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    r.headers['X-Frame-Options'] = 'SAMEORIGIN'
    if request.path.startswith('/api/'):
        r.headers['Cache-Control'] = 'no-store'
    return r


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    print(f'🍬 BonBon شغال على http://localhost:{port}  —  لوحة التحكم: /admin')
    app.run(host='0.0.0.0', port=port, debug=False)

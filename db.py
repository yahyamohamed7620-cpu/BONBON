# قاعدة البيانات: SQLite المدمجة في بايثون
import json
import os
import sqlite3

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get('DATA_DIR') or os.path.join(BASE_DIR, 'data')
os.makedirs(DATA_DIR, exist_ok=True)
DB_PATH = os.path.join(DATA_DIR, 'bonbon.db')

SCHEMA = """
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  sku TEXT UNIQUE NOT NULL,
  supplier_code TEXT,
  supplier_price REAL DEFAULT 0,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  price REAL NOT NULL,
  compare_price REAL,
  colors TEXT NOT NULL DEFAULT '[]',
  dimensions TEXT DEFAULT '',
  material TEXT DEFAULT '',
  featured INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  sold_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  alt_phone TEXT DEFAULT '',
  governorate TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  notes TEXT DEFAULT '',
  payment_method TEXT NOT NULL,
  payment_ref TEXT DEFAULT '',
  items TEXT NOT NULL,
  subtotal REAL NOT NULL,
  discount REAL DEFAULT 0,
  coupon TEXT DEFAULT '',
  shipping REAL NOT NULL,
  total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  admin_note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL DEFAULT 'percent',
  value REAL NOT NULL DEFAULT 0,
  min_subtotal REAL DEFAULT 0,
  max_uses INTEGER DEFAULT 0,
  used INTEGER DEFAULT 0,
  expires_at TEXT,
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS shipping_rates (
  governorate TEXT PRIMARY KEY,
  price REAL NOT NULL,
  days TEXT DEFAULT '2-4',
  sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id);
"""


def _row(cursor, row):
    # الأرقام الصحيحة تطلع 399 مش 399.0
    out = {}
    for i, col in enumerate(cursor.description):
        v = row[i]
        if isinstance(v, float) and v.is_integer():
            v = int(v)
        out[col[0]] = v
    return out


def connect():
    con = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
    con.row_factory = _row
    con.execute('PRAGMA journal_mode = WAL')
    con.execute('PRAGMA foreign_keys = ON')
    return con


def _c(name, hex_, stock=8):
    return {'name': name, 'hex': hex_, 'stock': stock, 'images': []}


def init_db():
    con = connect()
    con.executescript(SCHEMA)
    if con.execute('SELECT COUNT(*) AS n FROM categories').fetchone()['n']:
        con.close()
        return
    con.execute('BEGIN')
    for c in [('cross', 'كروس باج', 1), ('shoulder', 'شولدر باج', 2), ('hand', 'هاند باج', 3),
              ('clutch', 'كلاتش وسهرة', 4), ('mini', 'ميني باج', 5)]:
        con.execute('INSERT INTO categories (slug, name, sort) VALUES (?,?,?)', c)
    cat = lambda s: con.execute('SELECT id FROM categories WHERE slug=?', (s,)).fetchone()['id']

    # منتجات تجريبية — الموقع بيرسم الشنطة باللون لحد ما ترفع صور حقيقية من لوحة التحكم
    products = [
        dict(sku='BB-101', supplier_code='19C', supplier_price=190, name='شنطة لولي كروس', slug='luli-cross', cat='cross', price=399, compare=480, featured=1,
             desc='شنطة كروس عملية بحزام قابل للتعديل وقفل معدني ذهبي. مساحة كفاية للموبايل والمحفظة والمفاتيح.',
             dim='24 × 15 × 8 سم', mat='جلد صناعي مقاوم للخدش', sold=42,
             colors=[_c('بينك', '#F4A7B9'), _c('موف', '#B9A3D6'), _c('أوف وايت', '#F3EEE6'), _c('أسود', '#232323')]),
        dict(sku='BB-102', supplier_code='5Sh39', supplier_price=110, name='شولدر سوستة كاندي', slug='candy-zip-shoulder', cat='shoulder', price=279, compare=349, featured=1,
             desc='شنطة شولدر بسوستة وحلقة معدنية، بتيجي بألوان كتير على كل لبس.',
             dim='26 × 14 × 6 سم', mat='جلد صناعي ناعم', sold=67,
             colors=[_c('بينك فاتح', '#F7C6D3'), _c('لافندر', '#C9B8E8'), _c('بيج', '#E3CBA8'), _c('برتقالي', '#F39C5A'), _c('أبيض', '#FAFAFA'), _c('بني', '#7A5235')]),
        dict(sku='BB-103', supplier_code='', supplier_price=0, name='هاند باج ميلا', slug='mila-hand', cat='hand', price=449, compare=None, featured=1,
             desc='هاند باج بيد قصيرة وحزام كروس إضافي، شكل كلاسيك يلبس مع الكاجوال والفورمال.',
             dim='28 × 20 × 11 سم', mat='جلد صناعي مبطن', sold=18,
             colors=[_c('كافيه', '#A47551'), _c('أسود', '#232323'), _c('نبيتي', '#7B2D3B')]),
        dict(sku='BB-104', supplier_code='', supplier_price=0, name='كلاتش لؤلؤ سهرة', slug='pearl-clutch', cat='clutch', price=329, compare=399, featured=0,
             desc='كلاتش سهرة بمقبض لؤلؤ وسلسلة معدنية تتشال. لمسة شيك للفرح والخروجات.',
             dim='20 × 12 × 5 سم', mat='ساتان + لؤلؤ صناعي', sold=9,
             colors=[_c('شامبين', '#E8D3B0'), _c('فضي', '#C9CCD1'), _c('أسود', '#232323')]),
        dict(sku='BB-105', supplier_code='', supplier_price=0, name='ميني باج بابل', slug='bubble-mini', cat='mini', price=249, compare=299, featured=1,
             desc='ميني باج مبطنة بشكل بابلز، خفيفة وتنفع للموبايل والكروت.',
             dim='18 × 12 × 6 سم', mat='نايلون مبطن', sold=55,
             colors=[_c('نعناعي', '#A8DCC8'), _c('أصفر زبدة', '#FBE29F'), _c('بينك', '#F4A7B9'), _c('سماوي', '#A9CBEA')]),
        dict(sku='BB-106', supplier_code='', supplier_price=0, name='شولدر هلال سوفت', slug='soft-moon-shoulder', cat='shoulder', price=359, compare=None, featured=0,
             desc='شنطة هلال بخامة سوفت ووزن خفيف، مريحة على الكتف طول اليوم.',
             dim='30 × 16 × 7 سم', mat='جلد صناعي سوفت', sold=12,
             colors=[_c('زيتي', '#8A9A5B'), _c('بيج', '#E3CBA8'), _c('أسود', '#232323')]),
        dict(sku='BB-107', supplier_code='', supplier_price=0, name='كروس سكوير مربعات', slug='square-quilted-cross', cat='cross', price=379, compare=450, featured=0,
             desc='كروس مربعة بخياطة كاروهات وسلسلة ذهبي. شكل شيك بسعر حلو.',
             dim='20 × 16 × 7 سم', mat='جلد صناعي', sold=23,
             colors=[_c('أحمر', '#C8323E'), _c('أوف وايت', '#F3EEE6'), _c('بينك', '#F4A7B9')]),
        dict(sku='BB-108', supplier_code='', supplier_price=0, name='هاند توت كبيرة', slug='big-tote', cat='hand', price=499, compare=599, featured=1,
             desc='شنطة توت واسعة للشغل والجامعة، بتشيل لابتوب 13 بوصة وجيب داخلي بسوستة.',
             dim='38 × 30 × 13 سم', mat='جلد صناعي متين', sold=31,
             colors=[_c('كاميل', '#C19A6B'), _c('أسود', '#232323'), _c('رمادي', '#9A9A9A')]),
    ]
    for p in products:
        con.execute("""INSERT INTO products (slug, sku, supplier_code, supplier_price, name, description, category_id, price, compare_price, colors, dimensions, material, featured, sold_count)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (p['slug'], p['sku'], p['supplier_code'], p['supplier_price'], p['name'], p['desc'], cat(p['cat']), p['price'], p['compare'],
                     json.dumps(p['colors'], ensure_ascii=False), p['dim'], p['mat'], p['featured'], p['sold']))

    # أسعار شحن تقديرية — عدلها من لوحة التحكم
    gov = [('القاهرة', 60, '1-2'), ('الجيزة', 60, '1-2'), ('القليوبية', 65, '1-3'), ('الإسكندرية', 65, '2-3'),
           ('الشرقية', 70, '2-3'), ('الدقهلية', 70, '2-3'), ('الغربية', 70, '2-3'), ('المنوفية', 70, '2-3'),
           ('البحيرة', 70, '2-3'), ('كفر الشيخ', 70, '2-4'), ('دمياط', 70, '2-4'), ('بورسعيد', 70, '2-4'),
           ('الإسماعيلية', 70, '2-4'), ('السويس', 70, '2-4'), ('الفيوم', 75, '2-4'), ('بني سويف', 75, '2-4'),
           ('المنيا', 80, '3-5'), ('أسيوط', 85, '3-5'), ('سوهاج', 85, '3-5'), ('قنا', 90, '3-5'),
           ('الأقصر', 90, '3-5'), ('أسوان', 95, '3-6'), ('البحر الأحمر', 100, '3-6'), ('مطروح', 100, '3-6'),
           ('الوادي الجديد', 110, '4-7'), ('شمال سيناء', 110, '4-7'), ('جنوب سيناء', 110, '4-7')]
    for i, g in enumerate(gov):
        con.execute('INSERT INTO shipping_rates (governorate, price, days, sort) VALUES (?,?,?,?)', (*g, i))

    con.execute("INSERT INTO coupons (code, type, value, min_subtotal) VALUES ('WELCOME10','percent',10,0)")
    con.execute("INSERT INTO coupons (code, type, value, min_subtotal) VALUES ('FREESHIP','free_shipping',0,700)")

    defaults = {
        'store_name': 'بون بون', 'whatsapp': '201000000000', 'phone': '01000000000',
        'instagram': 'bonbon.bags', 'tiktok': 'bonbon.bags', 'instapay': 'bonbon@instapay',
        'wallet_number': '01000000000', 'free_shipping_over': '900',
        'announcement': 'شحن لكل محافظات مصر • دفع عند الاستلام • معاينة قبل الدفع',
        'cod_enabled': '1', 'instapay_enabled': '1', 'wallet_enabled': '1',
    }
    for k, v in defaults.items():
        con.execute('INSERT INTO settings (key, value) VALUES (?,?)', (k, v))
    con.execute('COMMIT')
    con.close()

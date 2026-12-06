# -*- coding: utf-8 -*-
"""
يمسح المنتجات القديمة ويضيف منتجات الكتالوج (catalog/pearl.json).
الصور لازم تكون موجودة في data/uploads بنفس الأسماء. لو صورة ناقصة بتتشال من المنتج.
تشغيل:  cd ~/bonbon && python3.13 scripts/import_catalog.py catalog/pearl.json
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import db as dbm  # noqa: E402

path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'catalog', 'pearl.json')
data = json.load(open(path, encoding='utf-8'))
UP = os.path.join(dbm.DATA_DIR, 'uploads')

con = dbm.connect()
con.execute('BEGIN')
for slug, name, sort in data['categories']:
    if con.execute('SELECT 1 FROM categories WHERE slug = ?', (slug,)).fetchone():
        con.execute('UPDATE categories SET name = ?, sort = ? WHERE slug = ?', (name, sort, slug))
    else:
        con.execute('INSERT INTO categories (slug, name, sort) VALUES (?,?,?)', (slug, name, sort))
cat = {r['slug']: r['id'] for r in con.execute('SELECT id, slug FROM categories').fetchall()}

removed = con.execute('DELETE FROM products').rowcount
missing = 0
for p in data['products']:
    gallery_fallback = None
    for c in p['colors']:
        ok = [i for i in c['images'] if os.path.exists(os.path.join(UP, i))]
        missing += len(c['images']) - len(ok)
        c['images'] = ['/uploads/' + i for i in ok]
        if c['images'] and not gallery_fallback:
            gallery_fallback = c['images'][-1]
    for c in p['colors']:  # لون من غير صورة ياخد صورة عامة للمنتج
        if not c['images'] and gallery_fallback:
            c['images'] = [gallery_fallback]
    con.execute("""INSERT INTO products (slug, sku, supplier_code, supplier_price, name, description, category_id, price, compare_price,
        colors, dimensions, material, featured) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (p['slug'], p['sku'], p['supplier_code'], p['supplier_price'], p['name'], p['description'], cat[p['category']],
                 p['price'], None, json.dumps(p['colors'], ensure_ascii=False), p['dimensions'], p['material'], 1 if p['featured'] else 0))
con.execute('COMMIT')
print(f"DONE removed={removed} added={len(data['products'])} missing_images={missing}")

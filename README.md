# BONBON — متجر شنط

باك إند: **Flask + SQLite** · فرونت إند: HTML/CSS/JS (من غير مكتبات) · مستضاف على **PythonAnywhere**.

## التحديثات (GitHub ← الموقع)
1. أي تعديل بيترفع على الريبو ده (فرع `main`).
2. السيرفر بيسحب آخر نسخة لما تفتح الرابط ده (أو من GitHub Webhook):
   `https://bonbon.pythonanywhere.com/api/deploy`
   بيعمل `git pull` وبعدين Reload للموقع لوحده.

ملفات مش في الريبو (بتفضل على السيرفر بس): `data/` (قاعدة البيانات والصور) و `.env`.

## إضافة منتجات
- من لوحة التحكم: `/admin` ← المنتجات ← منتج جديد.
- أو كتالوج كامل: `python3.13 scripts/import_catalog.py catalog/pearl.json` (بيمسح المنتجات القديمة).

## التشغيل محلياً
```
pip install flask
python app.py
```

# انسخ محتوى الملف ده كله، وحطه مكان محتوى ملف WSGI في تبويب Web على PythonAnywhere
# غيّر YOUR_USERNAME لاسم المستخدم بتاعك
import sys

path = '/home/YOUR_USERNAME/bonbon'
if path not in sys.path:
    sys.path.insert(0, path)

from app import app as application  # noqa

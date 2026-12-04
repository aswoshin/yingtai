"""Website authentication for the HTTPS deployment."""
import hashlib
import hmac
import json
import secrets
import threading
import time
from http.cookies import SimpleCookie, CookieError
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

WEB = Path(__file__).resolve().parent
COOKIE = '__Host-yingtai'
LIFETIME = 7 * 86400
PUBLIC_ASSETS = {
    '/site-login/style.css': ('site-login.css', 'text/css; charset=utf-8'),
    '/site-login/theme.css': ('theme.css', 'text/css; charset=utf-8'),
    '/site-login/theme.js': ('theme.js', 'application/javascript; charset=utf-8'),
    '/site-login/brand.png': ('assets/icon-128.png', 'image/png'),
    '/site-login/cinema.jpg': ('assets/cinema-entrance.jpg', 'image/jpeg'),
    '/site-login/summer.jpg': ('assets/summer-entrance.jpg', 'image/jpeg'),
}
PUBLIC = {'/site-login', *PUBLIC_ASSETS}


class SiteLogin:
    def __init__(self, credential_file):
        config = json.loads(Path(credential_file).read_text())
        self.username = config['username'].encode()
        self.salt = bytes.fromhex(config['salt'])
        self.digest = bytes.fromhex(config['digest'])
        self.sessions = {}
        self.lock = threading.Lock()

    def token(self, handler):
        cookie = SimpleCookie()
        try:
            cookie.load(handler.headers.get('Cookie', ''))
        except CookieError:
            return ''
        return cookie[COOKIE].value if COOKIE in cookie else ''

    def valid(self, handler):
        with self.lock:
            return self.sessions.get(self.token(handler), 0) > time.monotonic()

    @staticmethod
    def redirect(handler, target, cookie=None):
        handler.send_response(303)
        handler.send_header('Location', target)
        handler.send_header('Cache-Control', 'no-store')
        handler.send_header('Content-Length', '0')
        if cookie:
            handler.send_header('Set-Cookie', cookie)
        handler.end_headers()

    @staticmethod
    def form(handler, failed=False):
        page = (WEB / 'site-login.html').read_bytes()
        if failed:
            page = page.replace(b'<!--error-->', '<p class="error" role="alert">账号或密码有误，请重新输入。</p>'.encode())
        handler.body(401 if failed else 200, 'text/html; charset=utf-8', page)

    def get(self, handler, app_routes):
        target = urlsplit(handler.path)
        if target.path in PUBLIC:
            if target.path == '/site-login':
                self.form(handler)
            else:
                filename, mime = PUBLIC_ASSETS[target.path]
                handler.body(200, mime, (WEB / filename).read_bytes())
            return True
        if self.valid(handler):
            return False
        if target.path in app_routes:
            self.redirect(handler, '/site-login?' + urlencode({'next': handler.path}))
        else:
            handler.body(401, 'application/json', b'{"error":"Login required"}')
        return True

    def post(self, handler, app_routes):
        target = urlsplit(handler.path)
        if target.path == '/site-logout':
            with self.lock:
                self.sessions.pop(self.token(handler), None)
            self.redirect(handler, '/site-login', f'{COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax')
            return True
        if target.path != '/site-login':
            if self.valid(handler):
                return False
            handler.body(401, 'application/json', b'{"error":"Login required"}')
            return True
        try:
            length = int(handler.headers.get('Content-Length', '0'))
            if not 0 < length <= 4096 or handler.headers.get_content_type() != 'application/x-www-form-urlencoded':
                raise ValueError
            data = parse_qs(handler.rfile.read(length).decode(), max_num_fields=4)
        except (ValueError, UnicodeError):
            handler.body(400, 'text/plain', b'Invalid login form')
            return True
        digest = hashlib.scrypt(data.get('password', [''])[0].encode(), salt=self.salt,
                                n=16384, r=8, p=1, dklen=32)
        if not (hmac.compare_digest(digest, self.digest) and
                hmac.compare_digest(data.get('username', [''])[0].encode(), self.username)):
            self.form(handler, failed=True)
            return True
        token = secrets.token_urlsafe(32)
        now = time.monotonic()
        with self.lock:
            self.sessions = {k: v for k, v in self.sessions.items() if v > now}
            self.sessions.pop(self.token(handler), None)
            self.sessions[token] = now + LIFETIME
        dest = parse_qs(target.query).get('next', ['/'])[0]
        if (not dest.startswith('/') or dest.startswith('//') or '\\' in dest
                or any(ord(c) < 33 or ord(c) > 126 for c in dest)
                or dest.partition('?')[0] not in app_routes):
            dest = '/'
        self.redirect(handler, dest, f'{COOKIE}={token}; Max-Age={LIFETIME}; Path=/; Secure; HttpOnly; SameSite=Lax')
        return True

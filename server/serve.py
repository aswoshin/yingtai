"""Self-hosted Yingtai HTTP entry point. Python 3.10+."""
import argparse
import getpass
import hashlib
import json
import mimetypes
import os
import re
import secrets
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import library
import personal
import site_login
import tagging
import streams
import xfeeds
import xsearch

ROOT = library.ROOT
UI = ROOT / 'ui'
personal.DATA = library.DATA
site_login.WEB = UI
site_login.PUBLIC_ASSETS['/site-login/cinema.jpg']=('assets/summer-entrance.jpg','image/jpeg')
ROUTES={'/','/library','/watch','/creator','/creators','/discover','/tags','/favorites','/personal'}
AUTH=None
PUBLIC_X=os.environ.get('YINGTAI_PUBLIC_X')=='1'
if PUBLIC_X: ROUTES.update(('/x','/x-search'))

class Handler(BaseHTTPRequestHandler):
    def send_data(self,status,mime,size):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(size))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control','no-store')
        if getattr(self,'new_cookie',None):
            self.send_header('Set-Cookie','ying-profile='+self.new_cookie+'; Path=/; HttpOnly; SameSite=Strict')
        self.end_headers()

    def body(self,status,mime,data):
        self.send_data(status,mime,len(data))
        if self.command!='HEAD': self.wfile.write(data)

    def result(self,data,status=200):
        self.body(status,'application/json; charset=utf-8',json.dumps(data,ensure_ascii=False).encode())

    def owner(self):
        if AUTH: return 'owner'
        cookie=SimpleCookie()
        try: cookie.load(self.headers.get('Cookie',''))
        except CookieError: pass
        value=cookie['ying-profile'].value if 'ying-profile' in cookie else ''
        if not re.fullmatch('[a-f0-9]{64}',value):
            value=self.new_cookie=secrets.token_hex(32)
        return value

    def file(self,path):
        with path.open('rb') as stream:
            size=os.fstat(stream.fileno()).st_size
            start,end=0,size-1
            interval=self.headers.get('Range')
            if interval:
                m=re.fullmatch(r'bytes=(\d*)-(\d*)',interval)
                if m and any(m.groups()):
                    a,b=m.groups()
                    start=int(a) if a else max(0,size-int(b))
                    end=min(int(b),size-1) if a and b else size-1
                if not m or not any(m.groups()) or start>end or start>=size:
                    self.send_response(416);self.send_header('Content-Range',f'bytes */{size}');self.end_headers();return
            self.send_response(206 if interval else 200)
            mime='video/mp2t' if path.suffix=='.ts' else mimetypes.guess_type(path.name)[0]
            self.send_header('Content-Type',mime or 'application/octet-stream')
            if path.suffix=='.ts': self.send_header('Cache-Control','private, no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Accept-Ranges','bytes')
            self.send_header('Content-Length',str(end-start+1))
            if interval: self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            self.end_headers()
            if self.command=='HEAD': return
            stream.seek(start)
            remaining=end-start+1
            while remaining>0:
                chunk=stream.read(min(remaining,131072))
                if not chunk: break
                self.wfile.write(chunk)
                remaining-=len(chunk)

    def dispatch(self,post):
        url=urlsplit(self.path); path=url.path
        query=parse_qs(url.query)
        def param(key,default=''): return query.get(key,[default])[0]
        hostname=urlsplit('//'+self.headers.get('Host','')).hostname
        if not AUTH and hostname not in ('localhost','127.0.0.1','::1'):
            return self.result({'error':'Configure site login for a public hostname'},403)
        if post:
            origin=self.headers.get('Origin')
            if self.headers.get('Sec-Fetch-Site')=='cross-site' or origin and urlsplit(origin).netloc!=self.headers.get('Host'):
                return self.result({'error':'Cross-site request'},403)
        if AUTH and (AUTH.post if post else AUTH.get)(self,ROUTES): return
        if post:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=32768 or self.headers.get_content_type()!='application/json': return self.result({'error':'Invalid JSON request'},400)
            data=json.loads(self.rfile.read(length))
            if not isinstance(data,dict): raise ValueError('Expected JSON object')
            if PUBLIC_X and path=='/api/x/search': return self.result(xsearch.search(data))
            if PUBLIC_X and path=='/api/x/resolve': return self.result(xfeeds.resolve_post(data.get('url')))
            if PUBLIC_X and path=='/api/x/favorites':
                save,key=data.get('save'),data.get('id')
                if type(save)!=bool or not isinstance(key,str) or not 0<len(key)<=2100: raise ValueError('收藏参数无效')
                card=xfeeds.favorite_card(data.get('card')) if save else None
                if card and card['id']!=key: raise ValueError('收藏标识不一致')
                return self.result(personal.x_favorites(self.owner(),key,card))
            if path=='/api/tags/index': return self.result(library.index(refresh=True).status())
            owner=self.owner()
            if path=='/api/personal/settings': return self.result(personal.change(owner,data['action']))
            if path=='/api/personal/watch': return self.result(personal.checkpoint(owner,data))
            if path=='/api/personal/player': return self.result(personal.save_player(owner,data))
            if path=='/api/personal/favorites': return self.result(personal.favorites(owner,data))
        elif path in ROUTES:
            self.owner()
            modules={'theme','personal','shell','site-search','curation'}
            modules.update({'/':['home'],'/watch':['player','hls'],'/discover':['discover'],
                            '/creator':['creator-profile'],'/creators':['creator-gallery'],
                            '/personal':['personal-page'],'/tags':['tags-page'],
                            '/x':['x-search','x-feed'],'/x-search':['x-search','x-feed']}.get(path,()))
            html=re.sub(rb'<script src="/([a-z-]+)\.js"></script>',
                        lambda m:m[0] if m[1].decode() in modules else b'',(UI/'app.html').read_bytes())
            return self.body(200,'text/html; charset=utf-8',html.replace(b'<html ',b'<html data-public-x ' if PUBLIC_X else b'<html ').replace(b'<body ', b'<body data-login ' if AUTH else b'<body '))
        elif PUBLIC_X and path in ('/api/x/ranking','/api/x/creators'):
            return self.result(xfeeds.feed(path.rsplit('/',1)[1],param('period','rising'),param('page','1'),param('revision')))
        elif PUBLIC_X and path=='/api/x/search-sources': return self.result({'recent':bool(xsearch.bearer())})
        elif PUBLIC_X and path=='/api/x/favorites': return self.result(personal.x_favorites(self.owner()))
        elif path=='/api/discovery': return self.result(library.index().catalog(param('mode')=='archive'))
        elif path=='/api/work':
            work=library.index().work(param('key'))
            if work is None: return self.result({'error':'片库中没有这部作品'},404)
            return self.result(work)
        elif path=='/api/library':
            lib=library.index()
            if 'page' not in query: return self.result(list(lib.rows.values()))
            return self.result(lib.page(int(param('page')),creator=param('creator',None),
                                        query=param('q'),examples=param('examples')=='1'))
        elif path in ('/api/tags','/api/tags/status'):
            lib=library.index()
            if path.endswith('status'): return self.result(lib.status())
            return self.result({**tagging.query(lib.db,tag_ids=query.get('tag',[]),page=int(param('page','1')),keyword=param('q')), 'status':lib.status()})
        elif path=='/api/personal/favorites':
            records=personal.favorites(self.owner(),compact=param('compact')=='1')
            if param('works')=='1':
                catalog=library.index().rows
                for record in records:
                    if record['kind']=='video':
                        record['card']=catalog.get(record['id'])
            return self.result(records)
        elif path=='/api/personal/state':
            owner=self.owner()
            with personal.connect() as db: return self.result({**personal.state(db,owner),'player':personal.player_settings(db,owner)})
        elif path=='/api/personal':
            return self.result(personal.overview(self.owner(),max(1,int(param('page','1'))),int(param('days','0')),param('drill'),param('value')))
        elif match:=re.fullmatch(r'/api/hls/(mobile|original)/([a-zA-Z0-9_-]{1,64})',path):
            return self.result(streams.status(*match.groups()))
        elif match:=re.fullmatch(r'/hls/(mobile|original)/([a-zA-Z0-9_-]{1,64}-[a-f0-9]{24})/(index\.m3u8|s[0-9]{6,}\.ts)',path):
            mode,version,name=match.groups()
            if not streams.cache.entry(version).started: return self.result({'error':'Missing media'},404)
            if name.endswith('.ts'):
                return self.file(streams.engines[mode].file(version,name))
            mime,data=streams.engines[mode].read(version,name)
            return self.body(200,mime,data)
        elif path.startswith('/media/'):
            item=library.index().files.get(path)
            if item and (file:=library.within(*item)): return self.file(file)
        elif path in ('/credits.html','/player.js','/room.css'): return self.file(ROOT/path[1:])
        elif path.startswith('/') and not any(part in ('.','..') for part in path.split('/')):
            file=library.within(UI/path.lstrip('/'),UI)
            if file and file.suffix in ('.js','.mjs','.css','.png','.jpg','.webp'): return self.file(file)
        self.result({'error':'Not found'},404)

    def handle_request(self,post=False):
        try: self.dispatch(post)
        except (BrokenPipeError,ConnectionResetError): pass
        except xfeeds.SnapshotExpired as error: self.result({'error':str(error)},409)
        except xfeeds.PostUnavailable as error: self.result({'error':str(error)},404)
        except RuntimeError as error: self.result({'error':str(error)},502)
        except (ValueError,TypeError,KeyError,FileNotFoundError) as error: self.result({'error':str(error)},400)
    do_GET=do_HEAD=handle_request
    def do_POST(self): self.handle_request(True)

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--host',default='127.0.0.1');cli.add_argument('--port',type=int,default=9171)
    cli.add_argument('--set-password',metavar='USERNAME')
    args=cli.parse_args()
    credentials=library.DATA/'login.json'
    if args.set_password:
        password=getpass.getpass('New password: ')
        if not password: cli.error('Empty password')
        salt=secrets.token_bytes(16)
        digest=hashlib.scrypt(password.encode(),salt=salt,n=16384,r=8,p=1,dklen=32)
        credentials.parent.mkdir(parents=True,exist_ok=True)
        with open(os.open(credentials,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600),'w') as f:
            json.dump(dict(username=args.set_password,salt=salt.hex(),digest=digest.hex()),f)
    else:
        if credentials.exists(): AUTH=site_login.SiteLogin(credentials)
        library.index()
        print(f'Yingtai listening on http://{args.host}:{args.port}',flush=True)
        ThreadingHTTPServer((args.host,args.port),Handler).serve_forever()

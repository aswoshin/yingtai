"""Index an operator's media directory and optional licensed HTTPS catalog."""
import hashlib
import json
import os
import re
import sqlite3
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

import tagging

ROOT = Path(__file__).resolve().parents[1]
MEDIA = Path(os.environ.get('YINGTAI_MEDIA_DIR', ROOT / 'media')).resolve()
DATA = Path(os.environ.get('YINGTAI_DATA_DIR', ROOT / 'data')).resolve()
SAMPLES = ROOT / 'assets'
VIDEO = {'.mp4', '.m4v', '.webm', '.mov', '.ogv'}
IMAGES = {'.jpg', '.jpeg', '.png', '.webp'}
FIELDS = ('title','author','duration','publishedAt','views','comments','favorites','hd','original','sourceTags')
LOCK = threading.Lock()
_INDEX = None

def within(path, root):
    path = path.resolve()
    return path if path.is_relative_to(root) and path.is_file() else None

def https(value):
    if isinstance(value,str) and not any(c.isspace() for c in value):
        url = urlsplit(value)
        if url.scheme == 'https' and url.hostname and not url.username and not url.password:
            return value
    return None

def identifier(value):
    return hashlib.sha256(value.encode()).hexdigest()[:24]

class Library:
    def __init__(self):
        self.rows = {}
        self.files = {}
        self.updated = int(time.time()*1000)
        if MEDIA.is_dir():
            for path in sorted(MEDIA.rglob('*')):
                if path.suffix.lower() not in VIDEO or not within(path, MEDIA):
                    continue
                rel = path.relative_to(MEDIA)
                meta = path.with_suffix('.json')
                attrs = json.loads(meta.read_text('utf-8')) if within(meta, MEDIA) else {}
                cover = next((p for ext in sorted(IMAGES) if within(p:=path.with_suffix(ext), MEDIA)),None)
                self.add(identifier(str(rel)), path.stem, attrs, 'library', path, cover,
                         int(path.stat().st_mtime*1000), rel.parent.name or '', MEDIA)
        for name in ('catalog.json','imported.json'):
            manifest = within(MEDIA / name, MEDIA)
            if not manifest: continue
            for row in json.loads(manifest.read_text('utf-8')):
                if not isinstance(row,dict) or not (https(row.get('src')) or https(row.get('page'))):
                    raise ValueError('catalog.json 条目需要 HTTPS src 或 page')
                self.add(row['key'],row['title'],row,'catalog',https(row.get('src')),https(row.get('thumb')),None,'',MEDIA)
        for slug, title, author in [('screening','温海午后','Andy Arbeit'),('editing','富士山的黄昏','Seungmin Yoon'),('lens','驶过镰仓','Marco D’Abramo')]:
            path=SAMPLES/(slug+'.mp4')
            self.add('example-'+slug,title,{'duration':'0:06','sourceTags':['海边','摄影']},'examples',
                     path,SAMPLES/(slug+'.jpg'),int(path.stat().st_mtime*1000),author,SAMPLES)
        self.db=sqlite3.connect(':memory:',check_same_thread=False)
        self.db.execute('CREATE TABLE tag_works(key TEXT PRIMARY KEY,card TEXT,archived INTEGER)')
        tagging.prepare(self.db)
        for row in self.rows.values():
            self.db.execute('INSERT INTO tag_works VALUES(?,?,?)',(row['key'],json.dumps(row),row['sources']==['examples']))
            tagging.store(self.db,row)
        self.db.commit()
        self.by_author = {}
        self.newest = sorted(self.rows.values(),key=lambda r:(-(tagging.upload_time(r) or 0),r['key']))
        self.sections = {True:[], False:[]}
        for row in self.newest:
            self.sections[row['sources']==['examples']].append(row)
            if row['authorUid']:
                self.by_author.setdefault(row['authorUid'],[]).append(row)

    def add(self,key,title,attrs,source,video,cover,published,author,root):
        if not isinstance(key,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}',key) or key in self.rows:
            raise ValueError(f'片单标识重复或无效: {key}')
        data={f:attrs[f] for f in FIELDS if f in attrs}
        data.update(key=key,title=str(data.get('title') or title),author=str(data.get('author') or author),sources=[source],ranks={})
        if not data.get('publishedAt'): data['publishedAt']=published
        if https(attrs.get('page')): data['page']=attrs['page']
        data['authorUid']=identifier(data['author']) if data['author'] else ''
        for field,target in [('src',video),('thumb',cover)]:
            if isinstance(target,Path):
                route='/media/'+key+'/'+field
                self.files[route]=(target,root)
                data[field]=route
            else:
                data[field]=target or ''
        self.rows[key]=data

    def catalog(self, examples=False):
        items=[r for r in self.rows.values() if (r['sources']==['examples'])==examples]
        labels={'library':'媒体目录','catalog':'授权片单','examples':'示例片库'}
        sources=[dict(id=s,label=name,status='ok',count=sum(s in r['sources'] for r in items)) for s,name in labels.items() if (s=='examples')==examples]
        return dict(items=items,sources=sources,capturedOn=time.strftime('%Y-%m-%d'))

    def work(self, key):
        item=self.rows.get(key)
        if not item: return None
        author_items=self.by_author.get(item['authorUid'],[])
        related=[dict(key=r['key'],title=r['title']) for r in author_items[:13] if r['key']!=key][:12]
        return dict(item=item,related=related,more=len(author_items)>13)

    def page(self, page, *, creator=None, query='', examples=False):
        size=48
        if page<1: raise ValueError('页码无效')
        if creator is not None:
            rows=self.by_author.get(creator,[])
        elif query:
            q=query.casefold()
            rows=[r for r in self.newest if q in (r['title']+' '+r['author']).casefold()]
        else:
            rows=self.sections[examples]
        offset=(page-1)*size
        return dict(items=rows[offset:offset+size],page=page,total=len(rows),more=offset+size<len(rows))

    def status(self):
        return dict(state='complete',updatedAt=self.updated,totalWorks=len(self.rows),archiveWorks=3,
                    liveWorks=len(self.rows)-3,message='已读取当前媒体目录与片单。')

def index(refresh=False):
    global _INDEX
    # Existing readers keep their snapshot while a single writer validates a replacement.
    current=_INDEX
    if current is not None and not refresh:
        return current
    with LOCK:
        if _INDEX is None or refresh:
            _INDEX=Library()
        return _INDEX

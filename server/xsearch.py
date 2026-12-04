"""Search publicly available archive media and the configured official X API."""
import json
import os
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
import xfeeds

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        return None

ARCHIVE = 'https://archive.org'
PAGE_SIZE = 8
_metadata_workers = ThreadPoolExecutor(max_workers=6)
def bearer():
    return os.environ.get('X_BEARER_TOKEN') or os.environ.get('TWITTER_BEARER_TOKEN')

def keywords(value):
    if not isinstance(value, str) or len(value) > 160:
        raise ValueError('每组最多输入 160 个字符。')
    parts = unicodedata.normalize('NFKC', value).split()
    if not parts or not any(any(c.isalnum() for c in word) for word in parts):
        raise ValueError('请输入关键词、话题或账号。')
    if any('"' in word or '\\' in word or any(ord(c)<32 for c in word) for word in parts):
        raise ValueError('请输入关键词，去掉引号和反斜杠。')
    return ' '.join(parts)

@lru_cache(maxsize=512)
def archive_media(identifier, bucket):
    data = json.loads(xfeeds.read(ARCHIVE+'/metadata/'+identifier))
    meta = data.get('metadata') or {}
    post = identifier.removeprefix('twitter-')
    if (meta.get('identifier') != identifier or data.get('is_dark') or
            str(meta.get('access-restricted-item','')).lower() in ('true','1') or
            xfeeds.post_number(meta.get('originalurl')) != post):
        return []
    files = [f for f in data.get('files',[]) if isinstance(f,dict) and isinstance(f.get('name'),str)
             and f['name'].lower().endswith('.mp4') and not f.get('private') and '/' not in f['name']]
    originals = [f for f in files if f.get('source') == 'original']
    items = []
    for f in originals or files[:1]:
        video = f"{ARCHIVE}/download/{identifier}/{quote(f['name'],safe='')}"
        key = xfeeds.video_card_id(post,video)
        if not key:
            continue
        length = str(f.get('length',''))
        duration = int(float(length)*1000) if re.fullmatch(r'\d{1,6}(?:\.\d{1,8})?',length) else None
        items.append({'id':key, 'post':'https://x.com/i/status/'+post, 'video':video,
                      'title':str(meta.get('title') or 'X 视频')[:300],
                      'thumbnail':f'{ARCHIVE}/services/img/{identifier}', 'duration':duration,
                      'date':str(meta.get('date') or '')[:10]})
    return items

def archive_page(term, page):
    words = ' AND '.join('"'+part+'"' for part in term.split())
    params = {'q':'mediatype:movies AND identifier:twitter-* AND ('+words+')',
              'rows':PAGE_SIZE,'page':page,'fl[]':'identifier','sort[]':['date desc','identifier desc'],'output':'json'}
    data = json.loads(xfeeds.read(ARCHIVE+'/advancedsearch.php?'+urlencode(params,doseq=True)))['response']
    futures = [_metadata_workers.submit(archive_media, doc['identifier'],int(time.time()//900))
               for doc in data['docs'] if re.fullmatch(r'twitter-[1-9][0-9]{0,21}',str(doc.get('identifier','')))]
    items, failed = [], 0
    for future in futures:
        try:
            items.extend(future.result())
        except (OSError,ValueError,TypeError,KeyError):
            failed += 1
    if futures and failed==len(futures):
        raise RuntimeError('归档媒体暂时无法读取，请重试。')
    return {'items':items,'next':str(page+1) if page*PAGE_SIZE<data['numFound'] else '',
            'partial':bool(failed)}

def recent_page(term, cursor):
    words = []
    for word in term.split():
        if re.fullmatch(r'@[A-Za-z0-9_]{1,15}',word):
            words.append('from:'+word[1:])
        else:
            words.append('"'+word+'"')
    params = {'query':' '.join(words)+' has:video_link -is:retweet','max_results':20,
              'expansions':'attachments.media_keys,author_id','media.fields':'variants,preview_image_url,duration_ms,type',
              'tweet.fields':'created_at,attachments,public_metrics','user.fields':'username','sort_order':'recency'}
    if cursor:
        params['next_token'] = cursor
    req = Request('https://api.x.com/2/tweets/search/recent?'+urlencode(params),
                  headers={'Authorization':'Bearer '+bearer(),'User-Agent':'Yingtai/1.0'})
    with build_opener(NoRedirect()).open(req,timeout=12) as response:
        raw = response.read(xfeeds.MAX_BYTES+1)
    if len(raw)>xfeeds.MAX_BYTES:
        raise RuntimeError('搜索响应过大，请缩小关键词范围。')
    data = json.loads(raw)
    if 'meta' not in data:
        raise RuntimeError('X 搜索未返回有效结果。')
    includes = data.get('includes',{})
    media = {m['media_key']:m for m in includes.get('media',[])}
    authors = {u['id']:u['username'] for u in includes.get('users',[])}
    items = []
    for row in data.get('data',[]):
        post = str(row['id'])
        if not re.fullmatch(r'[1-9][0-9]{0,21}',post):
            continue
        for key in row.get('attachments',{}).get('media_keys',[]):
            m = media.get(key,{})
            variants = [v for v in m.get('variants',[]) if v.get('content_type')=='video/mp4'
                        and xfeeds.video_card_id(post,v.get('url'))]
            if not variants or m.get('type') not in ('video','animated_gif'):
                continue
            url = max(variants,key=lambda v:xfeeds.number(v.get('bit_rate')) or 0)['url']
            items.append({'id':xfeeds.video_card_id(post,url),'video':url,'post':'https://x.com/i/status/'+post,
                          'title':str(row.get('text') or 'X 视频')[:300], 'author':authors.get(row.get('author_id')),
                          'date':str(row.get('created_at',''))[:10], 'thumbnail':xfeeds.photo(m.get('preview_image_url')),
                          'duration':xfeeds.number(m.get('duration_ms')),
                          'views':xfeeds.number(row.get('public_metrics',{}).get('impression_count'))})
    return {'items':items,'next':data['meta'].get('next_token',''),'partial':bool(data.get('errors'))}
@lru_cache(maxsize=128)
def page(source,term,cursor,bucket):
    if source=='archive': return archive_page(term,int(cursor or '1'))
    return recent_page(term,cursor)

def search(values):
    source,cursor=values.get('source','archive'),values.get('cursor','')
    term=keywords(values.get('keyword'))
    patterns={'archive':r'[1-9][0-9]{0,6}','recent':r'[A-Za-z0-9_=-]{1,1024}'}
    if source not in patterns or not isinstance(cursor,str) or cursor and not re.fullmatch(patterns[source],cursor):
        raise ValueError('搜索范围或页码无效')
    if source=='recent' and not bearer(): raise ValueError('尚未配置官方 API')
    try:
        return page(source,term,cursor,int(time.time()//120))
    except (OSError,ValueError,TypeError,KeyError) as exc:
        raise RuntimeError('公开搜索来源暂不可用，请检查服务权限或稍后重试。') from exc

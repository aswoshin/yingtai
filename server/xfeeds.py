"""Read the two public X directories without sending site sessions upstream."""
import json
import re
import threading
import time
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from urllib.request import Request, urlopen

PINK = 'https://xpink-video.com'
PERIODS = {'rising': '/zh-cn/ranking/rising/', 'day': '/zh-cn/', 'threeDays': '/zh-cn/ranking/3days/',
           'week': '/zh-cn/ranking/week/', 'month': '/zh-cn/ranking/month/', 'videos': '/zh-cn/videos/'}
# Keep the video directory in the same source-provided order across pages.
LIST_SEED = '1000000003'
VAULT = 'https://nv-pu-sa.pages.dev'
CDN = 'https://img.boomboom.nyc.mn'
MAX_PAGE = 999
MAX_BYTES = 6 << 20


def read(url):
    request = Request(url, headers={'User-Agent': 'Yingtai/1.0 (public directory reader)'})
    with urlopen(request, timeout=9) as response:
        body = response.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError('来源数据超过大小限制')
    return body.decode('utf-8-sig')


class SnapshotExpired(RuntimeError):
    pass


def number(value):
    return value if type(value) is int and value >= 0 else None


def photo(url):
    if not isinstance(url, str):
        return ''
    parsed = urlsplit(url)
    if re.fullmatch(r'https://archive\.org/services/img/twitter-[1-9][0-9]{0,21}',url):
        return url
    return url if parsed.scheme == 'https' and parsed.netloc in ('pbs.twimg.com', 'abs.twimg.com', urlsplit(CDN).netloc) else ''


def post_number(value):
    if not isinstance(value, str) or len(value) > 2048:
        return ''
    parsed = urlsplit(value.strip())
    if parsed.scheme not in ('http', 'https') or parsed.netloc.lower() not in (
            'x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'):
        return ''
    match = re.fullmatch(r'/(?:i/web|[A-Za-z0-9_]{1,15})/status/([1-9][0-9]{0,21})(?:/(?:photo|video)/[1-4])?/?', parsed.path)
    return match[1] if match else ''


def video_card_id(post, video):
    if not isinstance(video, str) or len(video) > 2048:
        return ''
    parsed = urlsplit(video)
    if parsed.scheme=='https' and parsed.netloc=='archive.org' and not parsed.query and not parsed.fragment:
        prefix = '/download/twitter-'+post+'/'
        if not parsed.path.startswith(prefix):
            return ''
        name = unquote(parsed.path[len(prefix):])
        if re.fullmatch(r'[^/\\\x00-\x1f]+\.mp4',name,re.I):
            return post+':archive:'+name
        return ''
    if parsed.scheme != 'https' or parsed.netloc != 'video.twimg.com' or not parsed.path.endswith('.mp4'):
        return ''
    media = re.match(r'/(?:amplify_video|ext_tw_video|tweet_video)/([0-9]+)/', parsed.path)
    return post + ':' + (media[1] if media else parsed.path)


def favorite_card(raw):
    if not isinstance(raw, dict):
        raise ValueError('视频资料无效')
    post = post_number(raw.get('post'))
    video = raw.get('video')
    key = video_card_id(post, video)
    if not post or not key or key != raw.get('id'):
        raise ValueError('视频资料无效')
    title = raw.get('title')
    return {'id': key, 'post': 'https://x.com/i/status/'+post, 'video': video,
            'title': title[:300] if isinstance(title,str) and title else 'X 视频',
            'thumbnail': photo(raw.get('thumbnail')), 'duration': number(raw.get('duration')),
            'views': number(raw.get('views'))}


class PostUnavailable(ValueError):
    pass


def resolve_post(value):
    post = post_number(value)
    if not post:
        raise ValueError('请粘贴完整的 X 或 Twitter 帖子链接。')
    try:
        data = json.loads(read('https://api.fxtwitter.com/status/'+post))
        if data.get('code') in (401,403,404):
            raise PostUnavailable('帖子已删除、受限或无法公开访问。')
        tweet = data['tweet']
        if str(tweet['id']) != post:
            raise KeyError('id')
        media = tweet.get('media') or {}
        rows = media.get('all')
        if rows is None:
            rows = media.get('photos',[]) + media.get('videos',[])
        handle = (tweet.get('author') or {}).get('screen_name')
        title = '@'+handle if isinstance(handle,str) and re.fullmatch(r'[A-Za-z0-9_]{1,15}',handle) else 'X 帖子'
        items = []
        for row in rows:
            url = row.get('url')
            if row.get('type') == 'photo' and photo(url):
                items.append({'type':'photo', 'url':url, 'alt':str(row.get('altText') or '')[:1000]})
            elif row.get('type') in ('gif','video') and video_card_id(post,url):
                duration = row.get('duration')
                items.append({'type':'video', 'id':video_card_id(post,url), 'title':title,
                              'video':url, 'thumbnail':photo(row.get('thumbnail_url')),
                              'duration':int(duration*1000) if type(duration) in (float,int) and 0<=duration<86400 else None,
                              'views':number(tweet.get('views')), 'post':'https://x.com/i/status/'+post})
        return {'items':items, 'post':'https://x.com/i/status/'+post,
                'text':str(tweet.get('text') or '')[:300], 'published':number(tweet.get('created_timestamp'))}
    except HTTPError as exc:
        if exc.code in (401,403,404):
            raise PostUnavailable('帖子已删除、受限或无法公开访问。') from exc
        raise RuntimeError('解析服务暂时不可用，请稍后重试。') from exc
    except PostUnavailable:
        raise
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as exc:
        raise RuntimeError('解析服务暂时不可用，请稍后重试。') from exc


def ranking(period, page, revision):
    directory = period == 'videos'
    window = 'recent' if period == 'rising' else period
    if directory:
        params = {'list': 'all', 'seed': LIST_SEED, 'page': page}
    else:
        params = {'ranking': window, 'lang': 'zh-Hans'}
        if page > 1:
            params.update(page=page, snapshot=revision)
    try:
        payload = json.loads(read(f'{PINK}/save/api.php?{urlencode(params)}'))
    except HTTPError as exc:
        if not directory and page > 1 and exc.code == 409:
            raise SnapshotExpired('榜单已更新，请重新加载。') from exc
        raise
    rows = payload['items']
    total = number(payload.get('total'))
    size = number(payload.get('pageSize'))
    if not isinstance(rows, list) or not size or total is None or payload.get('page') != page or len(rows) > size:
        raise ValueError('来源视频分页格式异常')
    if directory:
        rev = str(payload['seed'])
        if rev != LIST_SEED:
            raise ValueError('来源视频列表顺序已变化')
    else:
        rev = payload['snapshot']
        if (payload.get('window') != window or payload.get('lang') != 'zh-Hans'
                or not isinstance(rev, str) or not re.fullmatch(r'[a-f0-9]{24}', rev)):
            raise ValueError('来源榜单标识异常')
        if page > 1 and revision != rev:
            raise SnapshotExpired('榜单已更新，请重新加载。')
    offset = (page - 1) * size
    if not rows and offset < total:
        raise ValueError('来源缺少本页条目')
    items = []
    for i, row in enumerate(rows):
        video = row.get('video')
        if not isinstance(video, str):
            continue
        post = str(row.get('post') or '')
        key = video_card_id(post, video)
        if not key or not re.fullmatch(r'[1-9][0-9]{0,21}', post):
            continue
        rank = None if directory else number(row.get('rank')) or offset + i + 1
        author = row.get('author')
        title = '@'+author if isinstance(author, str) and re.fullmatch(r'[A-Za-z0-9_]{1,15}', author) else ''
        items.append({'id': key, 'title': title or f'X 视频 · {offset+i+1}',
                      'rank': rank, 'thumbnail': photo(row.get('thumbnail')), 'video': video,
                      'duration': number(row.get('duration')), 'views': number(row.get('views')),
                      'post': 'https://x.com/i/status/'+post})
    if rows and not items:
        raise ValueError('来源未返回可识别的视频')
    return {'items': items, 'source': PINK + PERIODS[period], 'revision': rev,
            'more': bool(rows) and page * size < total and page < MAX_PAGE,
            'updatedAt': payload.get('generatedAt'), 'total': total}


def creators(backup=False):
    origin = VAULT if backup else CDN
    rows = json.loads(read(origin+'/data/archive.json'))
    if not isinstance(rows, list):
        raise ValueError('博主归档格式异常')
    items, seen = [], set()
    for row in rows:
        handle = row.get('screen_name') or ''
        if (not re.fullmatch(r'[A-Za-z0-9_]{1,15}', handle) or handle.lower() in seen
                or row.get('is_suspended') in (1, 2, '1', '2') or row.get('is_blocked') in (1, '1')):
            continue
        seen.add(handle.lower())
        avatar = row.get('avatar_url') or ''
        if avatar.startswith('/api/media?'):
            key = parse_qs(urlsplit(avatar).query).get('key', [''])[0]
            avatar = CDN+'/'+quote(key) if re.fullmatch(r'avatars/[\w.-]+', key) else ''
        items.append({'handle': handle, 'name': row.get('name') or handle, 'avatar': photo(avatar),
                      'bio': row.get('description') or '', 'followers': number(row.get('followers_count')),
                      'clicks': number(row.get('total_clicks')), 'verified': row.get('verified') in (1,'1'),
                      'url': 'https://x.com/'+handle})
    if rows and not items and any('screen_name' not in row for row in rows):
        raise ValueError('归档字段已变化')
    items.sort(key=lambda row: (row['clicks'] or 0, row['followers'] or 0), reverse=True)
    return {'items': items, 'source': VAULT+'/', 'total': len(items), 'backup': backup}


# A source failure never replaces its most recent successful response.
_cache = {}
_lock = threading.Lock()
_lanes = [threading.Lock() for _ in range(8)]


def feed(kind, period='rising', page='1', revision=''):
    if kind == 'creators':
        key = ('creators',)
    elif (kind == 'ranking' and period in PERIODS and re.fullmatch(r'[1-9][0-9]{0,2}', page)
          and int(page) <= MAX_PAGE and ((page == '1' and not revision)
          or (page != '1' and (revision == LIST_SEED if period == 'videos'
                                else re.fullmatch(r'[a-f0-9]{24}', revision))))):
        key = (period, int(page), revision)
    else:
        raise ValueError('榜单参数无效')
    lane = _lanes[0 if kind == 'creators' else 1 + hash(key) % 7]
    with lane:
        now = time.time()
        with _lock:
            prior = _cache.get(key)
        if prior and now < prior[0]:
            return prior[1]
        try:
            data = creators() if kind == 'creators' else ranking(*key)
            data.update(fetchedAt=int(now), stale=False)
            expiry = now+300
        except SnapshotExpired:
            with _lock:
                first_key = (period, 1, '')
                first = _cache.get(first_key)
                if first and first[1]['revision'] == revision:
                    del _cache[first_key]
            raise
        except (OSError, ValueError, TypeError, KeyError, AttributeError) as exc:
            if prior and now-prior[1]['fetchedAt'] <= 86400:
                data = {**prior[1], 'stale': True}
            elif kind == 'creators':
                try:
                    data = creators(backup=True)
                    data.update(fetchedAt=int(now), stale=False)
                except (OSError, ValueError, TypeError, KeyError, AttributeError) as fallback:
                    raise RuntimeError('博主归档暂时无法读取。') from fallback
            else:
                raise RuntimeError('来源暂时无法读取，请稍后重试。') from exc
            expiry = now+30
        with _lock:
            _cache[key] = (expiry, data)
            if len(_cache) > 64:
                del _cache[min(_cache, key=lambda k: _cache[k][0])]
        return data

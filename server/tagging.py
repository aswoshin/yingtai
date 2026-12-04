"""Explainable tags for the public video index. This module never requests media."""
import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from personal import GENRES, NOISE

RULES_VERSION = 3

# Match only explicit words from the work's title or work-level source tags.
# English phrases use token boundaries; CJK phrases also work in unspaced titles.
# Reuse the established Chinese genre vocabulary from the preference dashboard.
_GENRES = {
    '剧情': ('drama', '主题', ('剧情片', '情景剧', '情景劇', 'scripted drama', 'short drama')),
    '日常': ('vlog', '主题', ('生活记录', '生活紀錄', 'vlogs', 'daily vlog')),
    '旅行': ('travel', '主题', ('旅拍', '旅行日记', 'travel', 'vacation', 'road trip')),
    '访谈': ('interview', '表现形式', ('对谈', '對談', 'interview', 'interviews')),
    '舞蹈': ('dance', '主题', ('dance', 'dancer', 'dancers', 'dancing', 'choreography')),
    '音乐': ('music', '主题', ('演唱会', '演唱會', '音乐会', '唱歌', 'concert', 'music', 'piano')),
    '动画': ('animation', '表现形式', ('二次元', 'animation', 'anime', 'animated short')),
    '摄影': ('photography', '主题', ('棚拍', '人像摄影', 'photography', 'photo shoot', 'photoshoot')),
    '幕后': ('backstage', '表现形式', ('拍摄花絮', 'behind the scenes', 'backstage')),
    '教学': ('tutorial', '表现形式', ('教程', 'tutorial', 'tutorials', 'how to')),
    '运动': ('sports', '主题', ('瑜伽', '训练室', '健身房', '锻炼', '鍛煉', 'workout', 'fitness', 'yoga', 'gym')),
    '直播回放': ('replay', '表现形式', ('直播录像', '直播錄像', 'live replay', 'livestream replay', 'stream archive')),
}
_EXTRA = (
    ('cosplay', '角色扮演', '主题', ('角色扮演', '角色扮裝', '角色扮装', 'cosplay', 'cosplayer', 'roleplay', 'role play')),
    ('makeup', '美妆', '主题', ('美妆', '美妝', '化妆', '化妝', '妆容', '妝容', 'makeup', 'make up tutorial')),
    ('clothing', '服饰元素', '主题', ('穿搭', '服饰', '服飾', '礼服', '禮服', '连衣裙', '連衣裙', '百褶裙', '制服', '旗袍', '高跟鞋', '高跟靴', '丝袜', '絲襪', '黑丝', '黑絲', '白丝', '白絲', '裤袜', '褲襪', '长筒袜', '長筒襪', '白袜', '白襪', '网袜', '網襪', '婚纱', '婚紗', '女仆装', '女僕裝', '白衬衫', '白襯衫', 'stockings', 'pantyhose', 'socks', 'high heels', 'outfit', 'outfits', 'uniform', 'pleated skirt', 'evening dress', 'wedding dress')),
    ('eyewear', '眼镜造型', '主题', ('戴眼镜', '戴眼鏡', '眼镜妹', '眼鏡妹', '眼镜娘', '眼鏡娘', '眼镜造型', '眼鏡造型', '黑框眼镜', '黑框眼鏡', 'wearing glasses', 'eyeglasses')),
    ('hair-styling', '发型造型', '主题', ('短发', '短髮', '长发造型', '長髮造型', '长发披肩', '長髮披肩', '双马尾', '雙馬尾', '高马尾', '高馬尾', 'short hair', 'long hair', 'twin tails', 'pigtails')),
    ('contrast-theme', '反差题材', '主题', ('反差',)),
    ('massage-theme', '按摩题材', '主题', ('按摩', '推拿', '足疗', '足療', 'massage')),
    ('couple-theme', '情侣题材', '主题', ('情侣', '情侶', '情侣档', 'couple', 'couples')),
    ('outdoor', '户外', '场景', ('户外', '戶外', '露营', '露營', '野外', '湖边', '湖邊', '公园里', '公園裡', 'outdoor', 'outdoors', 'camping', 'lakeside')),
    ('poolside', '泳池', '场景', ('泳池', '游泳池', '游泳馆', 'swimming pool', 'poolside', 'in the pool', 'by the pool')),
    ('seaside', '海边', '场景', ('海边', '海邊', '沙滩', '沙灘', '海滩', '海灘', 'beach', 'seaside')),
    ('street', '街头', '场景', ('街拍', '街頭', '街头', 'street photography', 'on the street')),
    ('at-home', '居家', '场景', ('居家', '在家里', '在家裡', '客厅', '客廳', 'at home', 'living room')),
    ('hotel', '酒店', '场景', ('酒店', '宾馆', '賓館', '旅馆', '旅館', 'hotel', 'motel')),
    ('dorm', '宿舍', '场景', ('宿舍', '宿舎', 'dorm room', 'dormitory')),
    ('office', '办公室', '场景', ('办公室', '辦公室', '会议室', '會議室', 'in the office', 'meeting room')),
    ('nightlife', '夜生活场景', '场景', ('酒吧', '夜店', 'ktv', 'karaoke bar', 'nightclub')),
    ('studio', '摄影棚', '场景', ('摄影棚', '攝影棚', '棚拍', 'photo studio', 'film studio')),
    ('transit', '交通场景', '场景', ('车内', '車內', '车里', '車裡', '在车上', '在車上', '地铁上', '地鐵上', '列车上', '列車上', '停车场', '停車場', 'in the car', 'in a car', 'on the subway', 'on the train', 'parking garage')),
    ('bathroom', '浴室', '场景', ('浴室', 'bathroom', 'shower room')),
    ('first-person', '第一视角', '表现形式', ('第一人称', '第一人稱', '第一视角', '第一視角', 'pov', 'first person', 'point of view')),
    ('closeup', '特写镜头', '表现形式', ('特写', '特寫', 'close up', 'closeup')),
    ('multicam', '多机位', '表现形式', ('多机位', '多機位', '双机位', '雙機位', '双视角', '雙視角', 'multi camera', 'multicam')),
    ('self-shot', '自拍', '表现形式', ('自拍', 'self filmed', 'self shot', 'selfie')),
    ('collection', '合集', '表现形式', ('合集', '合辑', '合輯', '集锦', '集錦', '混剪', 'compilation', 'montage', 'highlights')),
    ('amateur', '业余制作', '表现形式', ('业余制作', '業餘製作', '业余作品', '業餘作品', 'amateur', 'homemade video')),
    ('vertical', '竖屏', '表现形式', ('竖屏', '豎屏', '直式拍摄', '直式拍攝', 'vertical video', 'portrait mode')),
    ('series', '分集', '表现形式', ('系列', '连载', '連載', '续集', '續集', '番外篇', 'episode', 'episodes', 'series')),
    ('subtitled', '字幕', '表现形式', ('中文字幕', '双语字幕', '雙語字幕', '带字幕', '帶字幕', 'english subtitles', 'subtitled')),
)
_GROUPS = ('主题', '场景', '表现形式', '作品规格', '原站标签')
_ORIGIN_PRIORITY = {'title': 0, 'metadata': 1, 'source': 2}
_SOURCE_BREAK = re.compile(r'[,，、;；\n]+')
_SPACES = re.compile(r'\s+')


def _text(value):
    if not isinstance(value, str):
        return ''
    return _SPACES.sub(' ', unicodedata.normalize('NFKC', value).casefold()).strip()


def _make_rule(tag_id, label, group, aliases):
    aliases = {_text(x) for x in (*aliases, label)}
    pieces = []
    for alias in sorted(aliases, key=len, reverse=True):
        if alias.isascii():
            phrase = re.escape(alias).replace(r'\ ', r'[\s\-]+')
            if alias == 'couple':
                phrase += r'(?!\s+(?:of\b|days?\b|times?\b|minutes?\b))'
            pieces.append(r'(?<![a-z0-9])' + phrase + r'(?![a-z0-9])')
        else:
            # A photographic contrast setting does not identify a story theme.
            if tag_id == 'contrast-theme' and alias == '反差':
                pieces.append(r'(?<!高)(?<!低)反差(?!色|光|度|摄影|攝影)')
            else:
                pieces.append(re.escape(alias))
    if tag_id == 'series':
        pieces.append(r'第\s*[零一二三四五六七八九十百\d]+\s*[集季话話]|(?<![a-z0-9])(?:part|ep)\.?\s*\d+(?![a-z0-9])')
    return tag_id, label, group, aliases, re.compile('|'.join(pieces))


_RULES = tuple(
    _make_rule(tag_id, label, group, (*GENRES[label], *extra))
    for label, (tag_id, group, extra) in _GENRES.items()
) + tuple(_make_rule(*spec) for spec in _EXTRA)
_SOURCE_ALIASES = {alias: (tag_id, label, group)
                   for tag_id, label, group, aliases, _ in _RULES for alias in aliases}
_SOURCE_ALIASES.update({alias: ('hd', '高清', '作品规格') for alias in ('高清', 'hd', 'high definition')})
_SOURCE_ALIASES.update({alias: ('original', '原创', '作品规格') for alias in ('原创', '原創', 'original')})


def duration_seconds(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{1,3}:[0-5]\d(?::[0-5]\d)?', value.strip()):
        return None
    result = 0
    for part in value.split(':'):
        result = result * 60 + int(part)
    return result or None


def visible_source_tags(box):
    """Read explicit work-level tags from an already visibility-filtered card."""
    terms = []
    for node in box.iter():
        if 'keywords' in (node.get('itemprop') or '').lower().split():
            text = node.get('content') or node.clean_text()
        elif node.tag == 'a':
            parent = node.parent
            while parent is not box and not parent.has_class('video-tags'):
                parent = parent.parent
            if 'tag' not in (node.get('rel') or '').lower().split() and parent is box:
                continue
            text = node.clean_text()
        else:
            continue
        if text and text not in terms:
            terms.append(text)
            if len(terms) >= 24:
                break
    return terms


def extract_tags(item):
    """Return a work's unique public tags, with the strongest origin per tag."""
    found = {}

    def add(tag_id, label, group, origin):
        old = found.get(tag_id)
        if old is None or _ORIGIN_PRIORITY[origin] > _ORIGIN_PRIORITY[old['origin']]:
            found[tag_id] = dict(id=tag_id, label=label, group=group, origin=origin)

    title = _text(item.get('title'))
    for tag_id, label, group, _, pattern in _RULES:
        if pattern.search(title):
            add(tag_id, label, group, 'title')
    if item.get('hd') is True:
        add('hd', '高清', '作品规格', 'metadata')
    if item.get('original') is True:
        add('original', '原创', '作品规格', 'metadata')
    seconds = duration_seconds(item.get('duration'))
    if seconds is not None:
        if seconds < 300:
            add('duration-short', '不足 5 分钟', '作品规格', 'metadata')
        elif seconds < 900:
            add('duration-medium', '5 至不足 15 分钟', '作品规格', 'metadata')
        else:
            add('duration-long', '15 分钟及以上', '作品规格', 'metadata')

    # Only ingest source tags supplied explicitly for this work; navigation,
    # list titles and author names are not source keywords.
    supplied = item.get('sourceTags')
    if isinstance(supplied, (tuple, list)):
        for term in supplied[:24]:
            if not isinstance(term, str):
                continue
            for part in _SOURCE_BREAK.split(term[:256]):
                display = _SPACES.sub(' ', unicodedata.normalize('NFKC', part)).strip().lstrip('#').strip()
                norm = _text(display)
                known = _SOURCE_ALIASES.get(norm)
                if known:
                    add(*known, 'source')
                elif (2 <= len(norm) <= 24 and norm not in NOISE and not norm.isnumeric()
                      and re.fullmatch(r'[\w][\w .·-]*', norm) and not re.search(r'\w\.\w', norm)):
                    tag_id = 'source-' + hashlib.sha256(norm.encode()).hexdigest()[:24]
                    add(tag_id, display, '原站标签', 'source')
    return list(found.values())


_AGE_UNITS = {
    1: '秒 second seconds sec secs s', 60: '分钟 分鐘 minute minutes min mins m',
    3600: '小时 小時 hour hours hr hrs h', 86400: '天 日 day days d',
    604800: '周 週 week weeks w', 2592000: '个月 個月 月 month months mo mos',
    31536000: '年 year years yr yrs y',
}
_AGE_SECONDS = {word: seconds for seconds, words in _AGE_UNITS.items() for word in words.split()}


def upload_time(item):
    """Resolve source upload dates against the observation that supplied them."""
    value = item.get('publishedAt')
    if isinstance(value, (int, float)) and value > 0:
        return value
    text = str(item.get('added') or '').strip().lower()
    for raw in (value, text):
        if isinstance(raw, str) and re.match(r'^\d{4}[-/]', raw):
            try:
                stamp = datetime.fromisoformat(raw.replace('/', '-').upper().replace('Z', '+00:00'))
                if stamp.tzinfo is None:
                    stamp = stamp.replace(tzinfo=timezone(timedelta(hours=8)))
                return int(stamp.timestamp()*1000)
            except ValueError:
                pass
    bounds = item.get('observedRange')
    if not isinstance(bounds, (list, tuple)) or len(bounds)!=2 or not isinstance(bounds[1], (float,int)):
        return None
    if text in ('刚刚', '剛剛', 'just now'):
        return bounds[1]
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*([^\s\d]+?)\s*(?:以前|之前|前|ago)?', text)
    if match and match[2] in _AGE_SECONDS:
        return round(bounds[1] - float(match[1])*_AGE_SECONDS[match[2]]*1000)
    return None


def prepare(db):
    """Prepare in the caller's transaction. Re-index saved cards on a rules revision."""
    for sql in (
        'CREATE TABLE IF NOT EXISTS tag_definitions(id TEXT PRIMARY KEY, label TEXT NOT NULL, category TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0)',
        'CREATE TABLE IF NOT EXISTS tag_work_labels(work_key TEXT NOT NULL REFERENCES tag_works(key) ON DELETE CASCADE, tag_id TEXT NOT NULL REFERENCES tag_definitions(id), origin TEXT NOT NULL, PRIMARY KEY(work_key,tag_id)) WITHOUT ROWID',
        'CREATE INDEX IF NOT EXISTS tag_lookup_by_label ON tag_work_labels(tag_id,work_key)',
        'CREATE TABLE IF NOT EXISTS tag_search_data(work_key TEXT PRIMARY KEY REFERENCES tag_works(key) ON DELETE CASCADE, lookup TEXT NOT NULL, seconds INTEGER)',
        'CREATE TABLE IF NOT EXISTS tag_rules(version INTEGER PRIMARY KEY)',
        'CREATE TRIGGER IF NOT EXISTS tag_count_add AFTER INSERT ON tag_work_labels BEGIN UPDATE tag_definitions SET count=count+1 WHERE id=NEW.tag_id; END',
        'CREATE TRIGGER IF NOT EXISTS tag_count_remove AFTER DELETE ON tag_work_labels BEGIN UPDATE tag_definitions SET count=count-1 WHERE id=OLD.tag_id; END',
    ):
        db.execute(sql)
    if 'uploaded' not in {r[1] for r in db.execute('PRAGMA table_info(tag_search_data)')}:
        db.execute('ALTER TABLE tag_search_data ADD COLUMN uploaded INTEGER')
    db.execute('CREATE INDEX IF NOT EXISTS tag_by_upload ON tag_search_data(uploaded DESC,work_key)')
    current = db.execute('SELECT version FROM tag_rules').fetchone()
    if current and current[0] == RULES_VERSION:
        return
    db.execute('DELETE FROM tag_work_labels')
    db.execute('DELETE FROM tag_search_data')
    db.execute('DELETE FROM tag_definitions')
    for row in db.execute('SELECT card FROM tag_works'):
        store(db, json.loads(row[0]))
    db.execute('DELETE FROM tag_rules')
    db.execute('INSERT INTO tag_rules(version) VALUES(?)', (RULES_VERSION,))


def store(db, item):
    key = item['key']
    tags = extract_tags(item)
    db.execute('DELETE FROM tag_work_labels WHERE work_key=?', (key,))
    db.executemany('INSERT OR IGNORE INTO tag_definitions(id,label,category) VALUES(?,?,?)',
                   [(t['id'], t['label'], t['group']) for t in tags])
    db.executemany('INSERT INTO tag_work_labels(work_key,tag_id,origin) VALUES(?,?,?)',
                   [(key, t['id'], t['origin']) for t in tags])
    lookup = ' '.join(_text(item.get(field)) for field in ('title', 'author'))
    db.execute('INSERT OR REPLACE INTO tag_search_data(work_key,lookup,seconds,uploaded) VALUES(?,?,?,?)',
               (key, lookup, duration_seconds(item.get('duration')), upload_time(item)))


def query(db, *, tag_ids=(), keyword='', sort='recent', page=1, page_size=24):
    if isinstance(tag_ids, str) or not isinstance(tag_ids, (tuple, list)) or len(tag_ids) > 12:
        raise ValueError('最多可同时选择 12 个标签')
    if not all(isinstance(t, str) and re.fullmatch(r'[a-z0-9-]{1,64}', t) for t in tag_ids):
        raise ValueError('标签编号无效')
    if not isinstance(keyword, str) or len(keyword) > 160:
        raise ValueError('关键词过长')
    if type(page) is not int or page < 1 or page > 100000000 or type(page_size) is not int or not 1 <= page_size <= 48:
        raise ValueError('分页参数无效')
    ordering = {
        'recent':'s.uploaded DESC', 'views':"json_extract(w.card,'$.views') DESC",
        'comments':"json_extract(w.card,'$.comments') DESC", 'favorites':"json_extract(w.card,'$.favorites') DESC",
        'short':'s.seconds IS NULL, s.seconds ASC'
    }
    if sort not in ordering:
        raise ValueError('排序方式无效')
    tag_ids = list(dict.fromkeys(tag_ids))
    terms = list(dict.fromkeys(_text(keyword).split()))
    joins = ' FROM tag_works w'
    if terms or tag_ids:
        sort = 'recent'
    if terms or sort in ('short','recent'):
        joins += ' JOIN tag_search_data s ON s.work_key=w.key'
    conditions = []
    args = []
    if tag_ids:
        placeholders = ','.join('?' for _ in tag_ids)
        lookup = 'SELECT work_key FROM tag_work_labels WHERE tag_id IN ('+placeholders+')'
        args.extend(tag_ids)
        if len(tag_ids)>1:
            lookup += ' GROUP BY work_key HAVING COUNT(*)=?'
            args.append(len(tag_ids))
        conditions.append('w.key IN ('+lookup+')')
    for term in terms:
        conditions.append('instr(s.lookup,?)>0')
        args.append(term)
    if conditions:
        joins += ' WHERE ' + ' AND '.join(conditions)
    total = db.execute('SELECT count(*)'+joins, args).fetchone()[0]
    pages = (total + page_size - 1) // page_size
    page = min(page, max(1, pages))
    rows = db.execute('SELECT w.key,w.card,w.archived'+joins+' ORDER BY '+ordering[sort]+', w.key ASC LIMIT ? OFFSET ?',
                      [*args, page_size, (page-1)*page_size]).fetchall()
    item_tags = defaultdict(list)
    if rows:
        placeholders = ','.join('?' for _ in rows)
        sql = ('SELECT m.work_key,t.id,t.label,t.category,m.origin FROM tag_work_labels m '
               'JOIN tag_definitions t ON t.id=m.tag_id WHERE m.work_key IN ('+placeholders+') ORDER BY t.category,t.label,t.id')
        for key, tag_id, label, group, origin in db.execute(sql, [r[0] for r in rows]):
            item_tags[key].append(dict(id=tag_id, label=label, group=group, origin=origin))
    items = [{**json.loads(r[1]), 'archived':bool(r[2]), 'tags':item_tags[r[0]]} for r in rows]
    for item in items:
        timestamp = upload_time(item)
        if timestamp is not None and not item.get('publishedAt'):
            item['publishedAt'] = timestamp
            item['approximateDate'] = not bool(re.match(r'^\d{4}[-/]', str(item.get('added') or '')))
    tags = [dict(id=tag_id, label=label, group=group, count=count) for tag_id, label, group, count in
            db.execute('SELECT id,label,category,count FROM tag_definitions WHERE count>0')]
    if tag_ids:
        matches = {}
        if total:
            sql = ('SELECT tag_id,count(*) FROM tag_work_labels WHERE work_key IN '
                   '(SELECT w.key'+joins+') GROUP BY tag_id')
            matches = dict(db.execute(sql, args))
        for tag in tags:
            tag['matchCount'] = matches.get(tag['id'], 0)
    tags.sort(key=lambda t:(_GROUPS.index(t['group']), -t['count'],t['label']))
    return dict(tags=tags, items=items, total=total, page=page, pageSize=page_size, pages=pages)

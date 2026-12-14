"""Account-scoped watch history and explainable content preferences."""
import json
import math
import os
import re
import secrets
import sqlite3
import time
import unicodedata
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, time as day_time, timedelta, timezone
from pathlib import Path

DATA = Path(os.environ.get('YINGTAI_DATA_DIR', Path.home() / 'Library/Application Support/映台/Data'))
SCHEMA = """
CREATE TABLE IF NOT EXISTS settings(owner TEXT PRIMARY KEY, enabled INTEGER NOT NULL, epoch TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS watches(
 owner TEXT NOT NULL, sid TEXT NOT NULL, video TEXT NOT NULL, seq INTEGER NOT NULL,
 title TEXT NOT NULL, labels TEXT NOT NULL, spans TEXT NOT NULL, seconds REAL NOT NULL,
 position REAL NOT NULL, duration REAL NOT NULL, updated REAL NOT NULL, PRIMARY KEY(owner,sid));
CREATE INDEX IF NOT EXISTS recent ON watches(owner,updated DESC);
CREATE INDEX IF NOT EXISTS watch_video ON watches(owner,video,updated DESC);
CREATE TABLE IF NOT EXISTS preference_state(
 owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, refreshed TEXT);
CREATE TRIGGER IF NOT EXISTS watch_added AFTER INSERT ON watches BEGIN
 INSERT INTO preference_state VALUES(NEW.owner,1,NULL)
 ON CONFLICT(owner) DO UPDATE SET revision=revision+1,refreshed=NULL;
END;
CREATE TRIGGER IF NOT EXISTS watch_changed AFTER UPDATE ON watches BEGIN
 INSERT INTO preference_state VALUES(NEW.owner,1,NULL)
 ON CONFLICT(owner) DO UPDATE SET revision=revision+1,refreshed=NULL;
END;
CREATE TRIGGER IF NOT EXISTS watch_removed AFTER DELETE ON watches BEGIN
 INSERT INTO preference_state VALUES(OLD.owner,1,NULL)
 ON CONFLICT(owner) DO UPDATE SET revision=revision+1,refreshed=NULL;
END;
CREATE TABLE IF NOT EXISTS preferences(
 owner TEXT NOT NULL, label TEXT NOT NULL, score REAL NOT NULL, videos INTEGER NOT NULL,
 PRIMARY KEY(owner,label));
CREATE TABLE IF NOT EXISTS favorites(
 owner TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, added REAL NOT NULL,
 PRIMARY KEY(owner,kind,id));
CREATE TABLE IF NOT EXISTS favorite_cards(
 owner TEXT NOT NULL, id TEXT NOT NULL, metadata TEXT NOT NULL, PRIMARY KEY(owner,id));
CREATE TABLE IF NOT EXISTS x_favorites(
 owner TEXT NOT NULL, id TEXT NOT NULL, card TEXT NOT NULL, added REAL NOT NULL, PRIMARY KEY(owner,id));
CREATE TABLE IF NOT EXISTS player_settings(
 owner TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(owner,name));
"""
GENRES = {
    '剧情': ('剧情','劇情','短剧','短劇'), '日常': ('日常','生活记录','生活紀錄','vlog'),
    '旅行': ('旅行','旅游','旅遊','游记','遊記'), '访谈': ('访谈','訪談','采访','採訪'),
    '舞蹈': ('舞蹈','跳舞','编舞','編舞'), '音乐': ('音乐','音樂','演奏','演唱'),
    '动画': ('动画','動畫','动漫','動漫'), '摄影': ('摄影','攝影','拍摄教程'),
    '幕后': ('幕后','幕後','花絮'), '教学': ('教学','教學','教程','入门','入門'),
    '运动': ('运动','運動','健身'), '直播回放': ('直播回放','直播录播','直播錄播')
}
NOISE = {'视频','影片','高清','分享','推荐','完整版','最新','video','videos','full','the','with','and'}

@contextmanager
def connect():
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DATA / 'personal.sqlite3'), timeout=8)
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript(SCHEMA)
        with conn:
            yield conn
    finally:
        conn.close()

def state(db, owner):
    row = db.execute('SELECT enabled,epoch FROM settings WHERE owner=?',(owner,)).fetchone()
    return {'enabled':bool(row and row['enabled']), 'epoch':row['epoch'] if row and row['enabled'] else ''}

def player_settings(db,owner):
    return {r['name']:json.loads(r['value']) for r in db.execute('SELECT name,value FROM player_settings WHERE owner=?',(owner,))}

def save_player(owner, fields):
    valid={'volume':lambda n:type(n) in (float,int) and 0<=n<=1,'muted':lambda n:type(n)==bool,
           'rate':lambda n:type(n) in (float,int) and n in (.5,.75,1,1.25,1.5,1.75,2,2.5,3),
           'back':lambda n:type(n)==int and 0<n<=2**53-1,'forward':lambda n:type(n)==int and 0<n<=2**53-1}
    if not fields or any(k not in valid or not valid[k](v) for k,v in fields.items()):
        raise ValueError('播放器设置无效')
    with connect() as db:
        db.executemany('INSERT OR REPLACE INTO player_settings VALUES(?,?,?)',
                       [(owner,k,json.dumps(v)) for k,v in fields.items()])
    return {'ok':True}

def change(owner, action):
    if action not in ('enable','pause','clear'):
        raise ValueError('未知的资料操作')
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if action=='clear':
            for table in ('watches','preferences'):
                db.execute('DELETE FROM '+table+' WHERE owner=?',(owner,))
        if action!='enable' or not state(db,owner)['enabled']:
            db.execute('INSERT OR REPLACE INTO settings VALUES (?,?,?)',
                       (owner, int(action=='enable'), secrets.token_hex(16)))
        return state(db,owner)

def x_favorites(owner, key=None, card=None):
    with connect() as db:
        if key is None:
            rows = db.execute('SELECT card FROM x_favorites WHERE owner=? ORDER BY added DESC,id', (owner,))
            return {'items':[json.loads(row['card']) for row in rows]}
        if card is None:
            db.execute('DELETE FROM x_favorites WHERE owner=? AND id=?', (owner,key))
        else:
            db.execute("""INSERT INTO x_favorites VALUES(?,?,?,?) ON CONFLICT(owner,id)
                          DO UPDATE SET card=excluded.card""", (owner,key,json.dumps(card),time.time()))
        return {'saved':card is not None}


def favorites(owner, change=None, *, compact=False):
    with connect() as db:
        if change is not None:
            kind,key,name,save=(change.get(k) for k in ('kind','id','name','save'))
            if kind not in ('author','video') or not isinstance(key,str) or not 1<=len(key)<=256 or not isinstance(name,str) or not 1<=len(name)<=500 or type(save)!=bool:
                raise ValueError('收藏信息无效')
            if save and not change.get('metadataOnly'):
                db.execute('INSERT OR IGNORE INTO favorites VALUES(?,?,?,?,?)',(owner,kind,key,name,time.time()*1000))
            elif not save:
                db.execute('DELETE FROM favorites WHERE owner=? AND kind=? AND id=?',(owner,kind,key))
                if kind=='video':
                    db.execute('DELETE FROM favorite_cards WHERE owner=? AND id=?',(owner,key))
            raw=change.get('card')
            if save and kind=='video' and isinstance(raw,dict):
                data={}
                for field in ('thumb','preview','vid','duration','added','author','authorUid'):
                    value=raw.get(field)
                    if isinstance(value,str) and 0<len(value)<=2048:
                        if field in ('thumb','preview') and not value.startswith('https://'):continue
                        data[field]=value
                for field in ('views','favorites','comments','points','likes','dislikes','publishedAt'):
                    value=raw.get(field)
                    if type(value)==int and 0<=value<=2**53-1:data[field]=value
                for field in ('hd','original'):
                    if raw.get(field) is True:data[field]=True
                if data:
                    db.execute("""INSERT OR REPLACE INTO favorite_cards
                        SELECT owner,id,? FROM favorites WHERE owner=? AND kind='video' AND id=?""",
                        (json.dumps(data,ensure_ascii=False),owner,key))
            if change.get('metadataOnly'):return {'ok':True}
        elif compact:
            return [dict(r) for r in db.execute('SELECT kind,id FROM favorites WHERE owner=?',(owner,))]
        sql="""SELECT f.kind,f.id,f.name,f.added,c.metadata FROM favorites f
            LEFT JOIN favorite_cards c ON f.kind='video' AND f.owner=c.owner AND f.id=c.id
            WHERE f.owner=?"""
        delta=change is not None and change.get('delta') is True
        rows=(db.execute(sql+' AND f.kind=? AND f.id=?',(owner,kind,key)) if delta else
              db.execute(sql+' ORDER BY f.added DESC',(owner,)))
        items=[dict(kind=r['kind'],id=r['id'],name=r['name'],added=r['added'],
                    **({'card':json.loads(r['metadata'])} if r['metadata'] else {})) for r in rows]
        return {'item':items[0] if items else None} if delta else items

def number(value, maximum):
    if type(value) not in (int,float) or not math.isfinite(value) or not 0<=value<=maximum:
        raise ValueError('播放采样数值无效')
    return float(value)

def merged(spans):
    result=[]
    for start,end in sorted(spans):
        if result and start<=result[-1][1]:
            result[-1][1]=max(result[-1][1],end)
        else:
            result.append([start,end])
    return result

def content_labels(title, tags, terms):
    def normalized(word):
        return unicodedata.normalize('NFKC',word).casefold().strip()
    weights={}
    for words,weight in ((terms,.45),(tags,1.0)):
        if not isinstance(words,list) or len(words)>24:
            raise ValueError('标签数量无效')
        for term in words:
            if not isinstance(term,str):
                raise ValueError('标签格式无效')
            term=normalized(term)
            if 2<=len(term)<=32 and term not in NOISE and not term.isnumeric():
                weights[term]=max(weights.get(term,0),weight)
    title=normalized(title)
    for label,aliases in GENRES.items():
        matched=[word for word in weights if any(alias in word for alias in aliases)]
        if matched or any(alias in title for alias in aliases):
            weights[label]=max([.65]+[weights.pop(word) for word in matched])
    return weights

def checkpoint(owner, data):
    sid,video,title=(data.get(k) for k in ('sid','video','title'))
    if not isinstance(sid,str) or not re.fullmatch(r'[0-9a-f-]{36}',sid) or not isinstance(video,str) or not re.fullmatch(r'[\w-]{1,64}',video,re.ASCII):
        raise ValueError('播放记录编号无效')
    if not isinstance(title,str) or not title.strip() or len(title)>500:
        raise ValueError('视频标题无效')
    seq=data.get('seq')
    if type(seq)!=int or not 1<=seq<=10000000:
        raise ValueError('采样序号无效')
    labels=content_labels(title,data.get('tags',[]),data.get('terms',[]))
    seconds=number(data.get('seconds'),604800)
    duration=number(data.get('duration'),604800)
    position=number(data.get('position'),604800)
    spans=data.get('spans')
    if not isinstance(spans,list) or len(spans)>96:
        raise ValueError('播放区间无效')
    intervals=[]
    for pair in spans:
        if not isinstance(pair,list) or len(pair)!=2:
            raise ValueError('播放区间无效')
        a,b=(number(v,604800) for v in pair)
        end=min(b,duration) if duration else b
        if end>a:
            intervals.append([a,end])
    now=time.time()
    updated=min(number(data.get('updated'),1e13)/1000,now)
    if not now-86400<=updated:
        raise ValueError('播放采样已过期')
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        pref=state(db,owner)
        if not pref['enabled'] or data.get('epoch')!=pref['epoch']:
            return {'accepted':False}
        db.execute("""INSERT INTO watches VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(owner,sid) DO UPDATE SET seq=excluded.seq,title=excluded.title,labels=excluded.labels,
          spans=excluded.spans,seconds=excluded.seconds,position=excluded.position,duration=excluded.duration,
          updated=excluded.updated WHERE watches.video=excluded.video AND watches.seq<excluded.seq
          AND watches.seconds<=excluded.seconds""",
          (owner,sid,video,seq,title,json.dumps(labels,ensure_ascii=False),json.dumps(merged(intervals)),
           seconds,position,duration,updated))
        return {'accepted':True}

WATCH_ZONE = timezone(timedelta(hours=8))
DAY = timedelta(days=1)

def watch_day(timestamp):
    return datetime.fromtimestamp(timestamp, WATCH_ZONE).date()

def group_sessions(rows):
    videos={}
    for row in rows:  # Newest first. Keep the last position even when a work has several sessions.
        v=videos.get(row['video'])
        if v is None:
            v=videos[row['video']]=dict(key=row['video'],title=row['title'],position=row['position'],
                updated=row['updated'],duration=row['duration'],seconds=0,spans=[],days=set(),labels={})
        v['seconds']+=row['seconds']
        if not v['duration'] and row['duration']:v['duration']=row['duration']
        v['spans'].extend(json.loads(row['spans']))
        v['days'].add(watch_day(row['updated']))
        for label,weight in json.loads(row['labels']).items():
            v['labels'][label]=max(v['labels'].get(label,0),weight)
    for v in videos.values():
        covered=sum(b-a for a,b in merged(v.pop('spans')))
        v['coverage']=min(1,covered/v['duration']) if v['duration'] else None
    return videos

def preference_ranking(videos, now):
    scores=defaultdict(float); counts=defaultdict(int); examples={}
    for v in videos.values():
        if v['seconds']<8:continue
        engagement=.55*(v['coverage'] or 0)+.35*min(1,v['seconds']/180)+.1*min(1,len(v['days'])-1)
        decay=.5**(max(0,now-v['updated'])/(45*86400))
        mass=sum(v['labels'].values()) or 1
        for label,w in v['labels'].items():
            scores[label]+=engagement*decay*w/mass;counts[label]+=1
            examples.setdefault(label,v['title'])
    return sorted((dict(label=k,score=s,videos=counts[k],example=examples[k]) for k,s in scores.items()),
                  key=lambda p:(-p['score'],-p['videos'],p['label']))

def coverage_group(value):
    if value is None:return 'unknown'
    if value<.25:return 'early'
    if value<.75:return 'middle'
    return 'high'

def trend_buckets(rows,start,end):
    span=(end-start).days+1
    unit='day' if span<=31 else 'week' if span<=120 else 'month' if span<=1096 else 'year'
    series=[]; by_day={}
    cursor=start
    while cursor<=end:
        if unit=='day':following=cursor+DAY
        elif unit=='week':following=cursor+timedelta(days=7-cursor.weekday())
        elif unit=='month':following=(cursor.replace(day=28)+timedelta(days=4)).replace(day=1)
        else:following=cursor.replace(year=cursor.year+1,month=1,day=1)
        last=min(following-DAY,end)
        bucket=dict(start=cursor.isoformat(),end=last.isoformat(),seconds=0,keys=set())
        series.append(bucket)
        while cursor<=last:
            by_day[cursor]=bucket
            cursor+=DAY
    for row in rows:
        bucket=by_day[watch_day(row['updated'])]
        bucket['seconds']+=row['seconds']
        bucket['keys'].add(row['video'])
    for bucket in series:bucket['videos']=len(bucket.pop('keys'))
    return unit,series

def overview(owner, page=1, days=0, drill='', value=''):
    if days not in (0,7,30,90) or drill not in ('','period','label','coverage') or len(value)>64:
        raise ValueError('统计筛选无效')
    now=time.time();end=watch_day(now)
    with connect() as db:
        db.execute('BEGIN')
        stamp=db.execute('SELECT revision,refreshed FROM preference_state WHERE owner=?',(owner,)).fetchone()
        update_preferences=not drill and page==1 and (not stamp or stamp['refreshed']!=end.isoformat())
        first=db.execute('SELECT MIN(updated) FROM watches WHERE owner=?',(owner,)).fetchone()[0]
        start=end-timedelta(days=days-1) if days else watch_day(first) if first is not None else end
        since=datetime.combine(start,day_time.min,WATCH_ZONE).timestamp()
        rows=db.execute('SELECT * FROM watches WHERE owner=? AND updated>=? ORDER BY updated DESC,seq DESC,sid',
                        (owner,since)).fetchall()
        videos=group_sessions(rows)
        ranked=preference_ranking(videos,now)
        if update_preferences:
            lifetime=ranked
            if first is not None and first<since:
                all_rows=db.execute('SELECT * FROM watches WHERE owner=? ORDER BY updated DESC,seq DESC,sid',(owner,))
                lifetime=preference_ranking(group_sessions(all_rows),now)
        top=[p for p in ranked if p['videos']>=2][:12]
        unit,series=trend_buckets(rows,start,end)
        coverage={k:0 for k in ('early','middle','high','unknown')}
        for v in videos.values():coverage[coverage_group(v['coverage'])]+=1
        records=list(videos.values())
        if drill=='period':
            bucket=next((b for b in series if b['start']==value),None)
            if not bucket:raise ValueError('日期超出所选范围')
            records=list(group_sessions(r for r in rows if value<=watch_day(r['updated']).isoformat()<=bucket['end']).values())
        elif drill=='label':
            visible_labels={p['label'] for p in top}
            records=[v for v in records if value in visible_labels and v['seconds']>=8 and value in v['labels']]
        elif drill=='coverage':
            if value not in coverage:raise ValueError('覆盖率分组无效')
            records=[v for v in records if coverage_group(v['coverage'])==value]
        total=len(records)
        page=min(page,max(1,(total+19)//20))
        recent=records[(page-1)*20:page*20]
        history=[{k:v[k] for k in ('key','title','updated','seconds','duration','position','coverage')} for v in recent]
        # A past period can be inspected after a more recent viewing on another device.
        if history:
            keys=[v['key'] for v in history]
            latest={}
            for r in db.execute('SELECT video,position,duration FROM watches WHERE owner=? AND video IN ('+
                                ','.join('?' for _ in keys)+') ORDER BY updated DESC,seq DESC,sid',(owner,*keys)):
                latest.setdefault(r['video'],(r['position'],r['duration']))
            for v in history:
                pos,duration=latest[v['key']]
                v['resume']=int(pos) if pos>=2 and (not duration or pos<duration-2) else 0
        settings=state(db,owner)
        revision=f"{end}:{settings['epoch']}:{len(rows)}:{sum(r['seq'] for r in rows)}:{rows[0]['updated'] if rows else 0}"
        week=db.execute('SELECT COALESCE(SUM(seconds),0) FROM watches WHERE owner=? AND updated>?',
                        (owner,now-7*86400)).fetchone()[0]
        result=dict(**settings,revision=revision,videos=len(videos),seconds=sum(r['seconds'] for r in rows),
                    week=week,
                    sessions=len(rows),activeDays=len({watch_day(r['updated']) for r in rows}),
                    start=start.isoformat(),end=end.isoformat(),hasHistory=first is not None,
                    preferences=top,unit=unit,series=series,coverage=coverage,
                    history=history,matched=total,page=page,more=page*20<total)
        # Release the read snapshot before seeking the write lock. Never publish
        # rankings if a checkpoint or history clear raced with aggregation.
        if update_preferences and first is not None:
            db.commit()
            db.execute('BEGIN IMMEDIATE')
            db.execute('INSERT OR IGNORE INTO preference_state VALUES(?,0,NULL)',(owner,))
            claimed=db.execute('''UPDATE preference_state SET refreshed=? WHERE owner=?
                AND revision=? AND refreshed IS NOT ?''',
                (end.isoformat(),owner,stamp['revision'] if stamp else 0,end.isoformat()))
            if claimed.rowcount:
                db.execute('DELETE FROM preferences WHERE owner=?',(owner,))
                db.executemany('INSERT INTO preferences VALUES(?,?,?,?)',
                               [(owner,p['label'],p['score'],p['videos']) for p in lifetime])
        return result

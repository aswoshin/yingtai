"""Typed public listing records from the original Python SDK."""
from __future__ import annotations
from dataclasses import dataclass, field, asdict
from typing import List, Optional, Dict, Any
import re
import urllib.parse
from .dom import Node, parse as parse_dom

_NUM = re.compile(r"(\d[\d,]*)")
_QSV = re.compile(r"[?&]([a-zA-Z_]+)=([^&#\x22\x27]*)")
@dataclass
class VideoCard:
    """列表页 / 搜索页中的一条视频。"""
    viewkey: str
    url: str
    title: str = ""
    thumb: str = ""
    duration: str = ""
    hd: bool = False
    vid: Optional[int] = None
    author: str = ""
    author_masked: str = ""
    published_ago: str = ""
    views: Optional[int] = None
    favorites: Optional[int] = None
    comments: Optional[int] = None
    points: Optional[int] = None
    # 列表页透传的上下文参数
    category: str = ""
    channel: str = ""
    page: Optional[int] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

@dataclass
class ListPage:
    items: List[VideoCard]
    total: Optional[int] = None
    page: int = 1
    per_page: int = 24
    total_pages: Optional[int] = None
    next_page_url: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {"items": [i.to_dict() for i in self.items],
                "total": self.total, "page": self.page,
                "per_page": self.per_page, "total_pages": self.total_pages}

def _int(s: Optional[str]) -> Optional[int]:
    if s is None:
        return None
    m = _NUM.search(str(s))
    if not m:
        return None
    try:
        return int(m.group(1).replace(",", ""))
    except ValueError:
        return None

def _qs(url: str) -> Dict[str, str]:
    return {k: urllib.parse.unquote(v) for k, v in _QSV.findall(url or "")}

def parse_card(article: Node, rules: Dict[str, List[str]]) -> Optional[VideoCard]:
    a = article.find("a")
    if a is None or not a.get("href"):
        return None
    href = a.get("href")
    q = _qs(href)
    viewkey = q.get("viewkey", "")
    if not viewkey:
        return None

    card = VideoCard(
        viewkey=viewkey,
        url=href,
        category=q.get("category", ""),
        channel=q.get("c", ""),
        page=_int(q.get("page", "")),
    )

    img = article.find("img")
    if img is not None:
        card.thumb = img.get("src", "")

    dur = article.find("span", cls="duration")
    if dur is not None:
        card.duration = dur.clean_text()

    card.hd = article.find("div", cls="hd-text-icon") is not None

    # 标题容器 class 每次渲染都会变（te0063b / tf0eb78 ...），靠结构定位
    title_node = (article.find("div", cls="te0063b")
                  or article.find("span", cls="video-title")
                  or article.find("bdi"))
    if title_node is not None:
        card.title = title_node.clean_text()
    if not card.title:
        bdi = article.find("bdi")
        if bdi is not None:
            card.title = bdi.clean_text()

    # 时长 id：playvthumb_<VID>
    thumb_div = article.find("div", cls="thumb-overlay")
    if thumb_div is not None:
        pid = thumb_div.get("id", "")
        mm = re.search(r"playvthumb_(\d+)", pid)
        if mm:
            card.vid = int(mm.group(1))

    # 统计数字
    text = article.text()
    for key, attr in (("Views:", "views"), ("Favorites:", "favorites"),
                      ("Comments:", "comments"), ("Point:", "points")):
        mm = re.search(re.escape(key) + r"\s*([\d,]+)", text)
        if mm:
            setattr(card, attr, _int(mm.group(1)))

    # "1 h" / "3 天前" 之类
    flat = re.sub(r"\s+", " ", text)
    ago = re.search(r":\s*(\d+)\s*(s|m|h|d|min|mins|hour|hours|day|days)\b", flat, re.I) \
          or re.search(r"[:：]\s*(\d+)\s*(秒|分钟|小时|天)", flat)
    if ago:
        card.published_ago = f"{ago.group(1)} {ago.group(2)}"

    return card

def parse_list(html: str) -> ListPage:
    root = parse_dom(html)
    rules = {}
    cards: List[VideoCard] = []
    seen = set()
    # 列表页容器是 <article class="vitem">；搜索结果页是 <div class="well well-sm">
    containers = [n for n in root.iter()
                  if (n.tag == "article" and n.has_class("vitem"))
                  or (n.tag == "div" and n.has_class("well") and not n.has_class("well-filters"))]
    for art in containers:
        c = parse_card(art, rules)
        if c and c.viewkey not in seen:
            seen.add(c.viewkey)
            cards.append(c)

    total = None
    m = re.search(r"(?:Result Videos|Videos)\s+\d+\s*-\s*\d+\s+of\s+([\d,]+)", html)
    if m:
        total = _int(m.group(1))
    else:
        m = re.search(r"of\s+([\d,]+)", html)
        if m:
            total = _int(m.group(1))

    page = 1
    m = re.search(r"[?&]page=(\d+)", html)
    if m:
        page = int(m.group(1))

    total_pages = None
    pages = [int(x) for x in re.findall(r"[?&]page=(\d+)", html)]
    if pages:
        total_pages = max(pages)

    next_href = ""
    m = re.search(r'href="([^"]*[?&]page=(\d+)[^"]*)"[^>]*>\s*(?:&raquo;|»|下一页)', html)
    if m:
        next_href = m.group(1)

    return ListPage(items=cards, total=total, page=page,
                    total_pages=total_pages, next_page_url=next_href)

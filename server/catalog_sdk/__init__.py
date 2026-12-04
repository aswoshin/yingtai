"""Offline HTML card reader shared by the import CLI."""
import re
from .dom import Node, parse
from .records import parse_card, parse_list
from tagging import visible_source_tags

def _visible_tree(document):
    # These captures use simple class selectors for hidden columns and an
    # attribute selector inside .vitem for hidden copies of author names.
    styles = '\n'.join(text for style in document.find_all('style')
                       for text in style.children if isinstance(text, str))
    hidden_classes = set()
    hidden_attributes = set()
    for selector, declarations in re.findall(r'([^{}]+)\{([^{}]*)\}', styles):
        if not re.search(r'(?:^|;)\s*display\s*:\s*none\b', declarations, re.I):
            continue
        for part in selector.strip().split(','):
            simple = re.fullmatch(r'\.([\w-]+)', part.strip())
            attribute = re.fullmatch(r'\.vitem\s+\[([\w-]+)\]', part.strip())
            if simple:
                hidden_classes.add(simple[1])
            if attribute:
                hidden_attributes.add(attribute[1])

    def prune(node, in_card=False):
        kept = []
        for child in node.children:
            if isinstance(child, Node):
                if ('hidden' in child.attrs or child.get('aria-hidden') == 'true'
                        or hidden_classes.intersection(child.classes)
                        or in_card and hidden_attributes.intersection(child.attrs)
                        or re.search(r'(?:^|;)\s*display\s*:\s*none\b', child.get('style') or '', re.I)
                        or child.tag in ('template', 'script')):
                    continue
                prune(child, in_card or child.has_class('vitem'))
            kept.append(child)
        node.children = kept

    prune(document)
    return {}

def _next_text(node):
    siblings = node.parent.children
    for value in siblings[siblings.index(node) + 1:]:
        if isinstance(value, Node):
            if value.tag != 'style':
                break
        elif value.strip():
            return value.strip()
    return ''

def _added_text(box):
    for label in box.find_all(cls='info'):
        if label.clean_text().rstrip(':：').lower() in ('added', '添加时间', '上传时间'):
            return ' '.join(_next_text(label).split()) or None
    # In the latest-upload template the elapsed time is plain text between
    # the title link and the first line break, interleaved with author spans.
    link = box.find('a')
    if link and link.parent is box:
        for node in box.children[box.children.index(link) + 1:]:
            if isinstance(node, Node):
                if node.tag == 'br':
                    break
            else:
                value = ' '.join(node.split()).lstrip(' :：–—-').strip()
                if re.fullmatch(r'\d+\s*(?:h|d|min|s|小时|天|分钟|秒)(?:\s*前)?', value, re.I):
                    return value
    return None

def parse_listing_cards(html: str, observed_range: list[int]) -> list[dict]:
    """Reference HTML entry used by the fallback and offline migration recordings."""
    return listing_cards(parse(html), observed_range)

def listing_cards(document, observed_range):
    """Read the visible cards of an archived or live public listing."""
    rules = _visible_tree(document)
    result = []
    for box in document.iter():
        if not (box.tag == 'article' and box.has_class('vitem')
                or box.tag == 'div' and box.has_class('well') and not box.has_class('well-filters')):
            continue
        cover = box.find(cls='thumb-overlay')
        if not cover:
            continue
        card = parse_card(box, rules)
        if not card or not re.fullmatch(r'[a-zA-Z0-9_-]+', card.viewkey):
            continue
        title = card.title
        original_title = box.find(pred=lambda n: n.get('data-original-title-zh'))
        localized_title = box.find(pred=lambda n: (n.has_class('video-title') or n.tag == 'bdi')
                                   and (n.get('lang') or '').lower().split('-')[0] == 'zh')
        image = cover.find('img')
        if box.get('data-original-title-zh') or original_title:
            title = box.get('data-original-title-zh') or original_title.get('data-original-title-zh')
        elif localized_title:
            title = localized_title.clean_text()
        elif image and not re.search(r'[\u3400-\u9fff]', title or '') and re.search(r'[\u3400-\u9fff]', image.get('alt') or ''):
            title = image.get('alt')
        if not title:
            continue
        item = {
            'key': card.viewkey, 'title': title, 'author': card.author_masked or None,
            'vid': card.vid, 'thumb': (image.get('data-src') or image.get('src')) if image else None,
            'duration': card.duration or None,
            'hd': card.hd, 'original': bool(box.find(cls='original-text-icon')),
            'views': None, 'favorites': None, 'comments': None, 'points': None,
            'added': _added_text(box), 'observedRange': observed_range,
        }
        source_tags = visible_source_tags(box)
        if source_tags:
            item['sourceTags'] = source_tags
        metrics = {'views': 'views', 'favorites': 'favorites', 'comments': 'comments', 'point': 'points',
                   '热度': 'views', '熱度': 'views', '播放量': 'views', '收藏': 'favorites',
                   '留言': 'comments', '评论': 'comments', '評論': 'comments', '积分': 'points', '積分': 'points'}
        for label in box.find_all(cls='info'):
            name = label.clean_text().lower().rstrip(':：')
            value = _next_text(label)
            if name in ('from', '作者') and value and not item['author']:
                item['author'] = value
            if name in metrics and re.fullmatch(r'\d[\d,]*', value):
                item[metrics[name]] = int(value.replace(',', ''))
        for img in box.find_all('img'):
            filename = (img.get('src') or '').rsplit('/', 1)[-1]
            if filename in ('like.png', 'dislike.png'):
                value = _next_text(img)
                if re.fullmatch(r'\d[\d,]*', value):
                    item['likes' if filename == 'like.png' else 'dislikes'] = int(value.replace(',', ''))
        result.append(item)
    return result

"""极简 DOM —— 只依赖标准库，用于解析已保存的 XHTML 片单。

历史片单使用 XHTML 1.0 Transitional，部分标签未闭合（<br>、<img>、<input>），
因此这里实现的是一个"容错型"树构建器：
  * void 标签不入栈
  * 遇到不匹配的结束标签只弹栈到匹配位置，不抛异常
"""
from html.parser import HTMLParser

VOID = {
    "br", "img", "input", "meta", "link", "hr", "area", "base", "col",
    "embed", "param", "source", "track", "wbr",
}


class Node:
    __slots__ = ("tag", "attrs", "children", "parent", "_text")

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = attrs or {}
        self.children = []
        self.parent = parent
        self._text = []

    # ---------- 查询 ----------
    def get(self, key, default=None):
        return self.attrs.get(key, default)

    @property
    def classes(self):
        return (self.attrs.get("class") or "").split()

    def has_class(self, name):
        return name in self.classes

    def iter(self):
        for c in self.children:
            if isinstance(c, Node):
                yield c
                yield from c.iter()

    def find_all(self, tag=None, cls=None, pred=None):
        out = []
        for n in self.iter():
            if tag and n.tag != tag:
                continue
            if cls and not n.has_class(cls):
                continue
            if pred and not pred(n):
                continue
            out.append(n)
        return out

    def find(self, tag=None, cls=None, pred=None):
        for n in self.iter():
            if tag and n.tag != tag:
                continue
            if cls and not n.has_class(cls):
                continue
            if pred and not pred(n):
                continue
            return n
        return None

    def find_id(self, id_):
        return self.find(pred=lambda n: n.get("id") == id_)

    # ---------- 文本 ----------
    def text(self):
        buf = []
        self._collect(buf)
        return "".join(buf)

    def _collect(self, buf):
        for c in self.children:
            if isinstance(c, Node):
                if c.tag in ("script", "style"):
                    continue
                c._collect(buf)
            else:
                buf.append(c)

    def clean_text(self):
        import re, html as _html
        return re.sub(r"\s+", " ", _html.unescape(self.text())).strip()

    def __repr__(self):
        return f"<{self.tag} class={self.attrs.get('class')!r}>"


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#document")
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, dict(attrs), self.stack[-1])
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        node = Node(tag, dict(attrs), self.stack[-1])
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def parse(html_text):
    b = _Builder()
    b.feed(html_text)
    return b.root

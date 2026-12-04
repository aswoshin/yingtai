//! The Rust port of `jiuyi/parser.py`.
//!
//! `parse_list` is a pure HTML -> structured-data boundary. The implementation keeps the original
//! selector contract, CSS author unmasking, query decoding and ordering without exposing a DOM
//! object to Python, so one PyO3 call amortizes the whole page parse.

#![forbid(unsafe_code)]

use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

// Compile the Python selector patterns once for all pages.
macro_rules! pattern {
    ($source:literal) => {{
        static RE: std::sync::LazyLock<regex::Regex> =
            std::sync::LazyLock::new(|| regex::Regex::new($source).expect("valid parser pattern"));
        &*RE
    }};
}

const VOID_TAGS: &[&str] = &[
    "br", "img", "input", "meta", "link", "hr", "area", "base", "col", "embed", "param", "source",
    "track", "wbr",
];

#[derive(Clone, Debug)]
enum Child {
    Node(usize),
    Text(String),
}

#[derive(Clone, Debug)]
struct Node {
    tag: String,
    attrs: HashMap<String, String>,
    bare: Vec<String>,
    children: Vec<Child>,
}

#[derive(Debug)]
struct Document {
    nodes: Vec<Node>,
    parents: Vec<Option<usize>>,
    root: usize,
}

impl Document {
    fn new() -> Self {
        Self {
            nodes: vec![Node {
                tag: "#document".to_string(),
                attrs: HashMap::new(),
                bare: Vec::new(),
                children: Vec::new(),
            }],
            parents: vec![None],
            root: 0,
        }
    }

    fn descendants(&self, root: usize) -> Vec<usize> {
        let mut found = Vec::new();
        let mut pending = vec![root];
        while let Some(index) = pending.pop() {
            if index != root {
                found.push(index);
            }
            pending.extend(self.nodes[index].children.iter().rev().filter_map(
                |child| match child {
                    Child::Node(index) => Some(*index),
                    Child::Text(_) => None,
                },
            ));
        }
        found
    }

    fn find<F>(
        &self,
        root: usize,
        tag: Option<&str>,
        class: Option<&str>,
        predicate: &F,
    ) -> Option<usize>
    where
        F: Fn(&Node) -> bool,
    {
        self.descendants(root).into_iter().find(|index| {
            self.nodes.get(*index).is_some_and(|node| {
                tag.is_none_or(|wanted| node.tag == wanted)
                    && class.is_none_or(|wanted| node.has_class(wanted))
                    && predicate(node)
            })
        })
    }

    fn find_all<F>(
        &self,
        root: usize,
        tag: Option<&str>,
        class: Option<&str>,
        predicate: &F,
    ) -> Vec<usize>
    where
        F: Fn(&Node) -> bool,
    {
        self.descendants(root)
            .into_iter()
            .filter(|index| {
                self.nodes.get(*index).is_some_and(|node| {
                    tag.is_none_or(|wanted| node.tag == wanted)
                        && class.is_none_or(|wanted| node.has_class(wanted))
                        && predicate(node)
                })
            })
            .collect()
    }

    fn text(&self, root: usize) -> String {
        let mut text = String::new();
        let mut pending: Vec<_> = self.nodes[root].children.iter().rev().collect();
        while let Some(child) = pending.pop() {
            match child {
                Child::Text(value) => text.push_str(value),
                Child::Node(index) => {
                    let node = &self.nodes[*index];
                    if node.tag != "script" && node.tag != "style" {
                        pending.extend(node.children.iter().rev());
                    }
                }
            }
        }
        text
    }

    fn clean_text(&self, root: usize) -> String {
        collapse_whitespace(&decode_entities(&self.text(root)))
            .trim()
            .to_string()
    }
}

impl Node {
    fn has_class(&self, wanted: &str) -> bool {
        self.attrs
            .get("class")
            .is_some_and(|classes| classes.split_whitespace().any(|class| class == wanted))
    }

    fn classes(&self) -> Vec<&str> {
        self.attrs
            .get("class")
            .map(|classes| classes.split_whitespace().collect())
            .unwrap_or_default()
    }
}

#[derive(Default)]
struct VideoCard {
    viewkey: String,
    url: String,
    title: String,
    thumb: String,
    duration: String,
    hd: bool,
    vid: Option<Value>,
    author: String,
    author_masked: String,
    published_ago: String,
    views: Option<Value>,
    favorites: Option<Value>,
    comments: Option<Value>,
    points: Option<Value>,
    category: String,
    channel: String,
    page: Option<Value>,
}

impl VideoCard {
    fn into_json(self) -> Value {
        object(
            "VideoCard",
            vec![
                ("viewkey", Value::String(self.viewkey)),
                ("url", Value::String(self.url)),
                ("title", Value::String(self.title)),
                ("thumb", Value::String(self.thumb)),
                ("duration", Value::String(self.duration)),
                ("hd", Value::Bool(self.hd)),
                ("vid", option(self.vid)),
                ("author", Value::String(self.author)),
                ("author_masked", Value::String(self.author_masked)),
                ("published_ago", Value::String(self.published_ago)),
                ("views", option(self.views)),
                ("favorites", option(self.favorites)),
                ("comments", option(self.comments)),
                ("points", option(self.points)),
                ("category", Value::String(self.category)),
                ("channel", Value::String(self.channel)),
                ("page", option(self.page)),
            ],
        )
    }
}

fn option(value: Option<Value>) -> Value {
    value.unwrap_or(Value::Null)
}

fn object(name: &str, attributes: Vec<(&str, Value)>) -> Value {
    let mut attrs = Map::new();
    for (key, value) in attributes {
        attrs.insert(key.to_string(), value);
    }
    let mut root = Map::new();
    root.insert("$object".to_string(), Value::String(name.to_string()));
    root.insert("attrs".to_string(), Value::Object(attrs));
    Value::Object(root)
}

/// Port of `parse_list` (`jiuyi/parser.py:288`).
pub fn parse_list(html: String) -> Result<Value, String> {
    let parsed = parse_html_report(&html);
    Ok(parse_list_value(&parsed.document, &html))
}

/// Fast path for callers that can fall back to Python for malformed markup.
pub fn try_parse_list(html: String) -> Result<Option<Value>, String> {
    let parsed = parse_html_report(&html);
    Ok(parsed
        .strict
        .then(|| parse_list_value(&parsed.document, &html)))
}

fn parse_list_value(document: &Document, html: &str) -> Value {
    let rules = css_attr_content_rules(html);
    let mut cards = Vec::new();
    let mut seen = HashSet::new();

    for container in document.descendants(document.root) {
        let Some(node) = document.nodes.get(container) else {
            continue;
        };
        let listed = (node.tag == "article" && node.has_class("vitem"))
            || (node.tag == "div" && node.has_class("well") && !node.has_class("well-filters"));
        if !listed {
            continue;
        }
        if let Some(card) = parse_card(document, container, &rules)
            && seen.insert(card.viewkey.clone())
        {
            cards.push(card.into_json());
        }
    }

    let total = total_count(html);
    let pages = page_values(html);
    let page = pages.first().cloned().unwrap_or(Value::from(1));
    let total_pages = max_number(&pages);

    object(
        "ListPage",
        vec![
            ("items", Value::Array(cards)),
            ("total", total.unwrap_or(Value::Null)),
            ("page", page),
            ("per_page", Value::from(24)),
            ("total_pages", total_pages.unwrap_or(Value::Null)),
            ("next_page_url", Value::String(next_page_href(html))),
        ],
    )
}


include!("port/listing.rs");

fn parse_card(
    document: &Document,
    article: usize,
    rules: &HashMap<String, Vec<String>>,
) -> Option<VideoCard> {
    let always = |_: &Node| true;
    let anchor = document.find(article, Some("a"), None, &always)?;
    let href = document.nodes.get(anchor)?.attrs.get("href")?.clone();
    if href.is_empty() {
        return None;
    }
    let query = query_string(&href);
    let viewkey = query.get("viewkey")?.clone();
    if viewkey.is_empty() {
        return None;
    }

    let mut card = VideoCard {
        viewkey,
        url: href.clone(),
        category: query.get("category").cloned().unwrap_or_default(),
        channel: query.get("c").cloned().unwrap_or_default(),
        page: int_value(query.get("page").map(String::as_str).unwrap_or("")),
        ..VideoCard::default()
    };

    if let Some(image) = document.find(article, Some("img"), None, &always) {
        card.thumb = document
            .nodes
            .get(image)
            .and_then(|node| node.attrs.get("src"))
            .cloned()
            .unwrap_or_default();
    }
    if let Some(duration) = document.find(article, Some("span"), Some("duration"), &always) {
        card.duration = document.clean_text(duration);
    }
    card.hd = document
        .find(article, Some("div"), Some("hd-text-icon"), &always)
        .is_some();

    let title_node = document
        .find(article, Some("div"), Some("te0063b"), &always)
        .or_else(|| document.find(article, Some("span"), Some("video-title"), &always))
        .or_else(|| document.find(article, Some("bdi"), None, &always));
    if let Some(title_node) = title_node {
        card.title = document.clean_text(title_node);
    }
    if card.title.is_empty()
        && let Some(title_node) = document.find(article, Some("bdi"), None, &always)
    {
        card.title = document.clean_text(title_node);
    }

    for span in document.find_all(article, Some("span"), None, &always) {
        let Some(node) = document.nodes.get(span) else {
            continue;
        };
        if node
            .classes()
            .iter()
            .any(|class| rules.contains_key(*class))
        {
            let unmasked = unmask(document, span, rules);
            if !unmasked.is_empty() {
                card.author_masked = unmasked.clone();
                card.author = unmasked.replace("***", "").trim().to_string();
            }
            break;
        }
    }

    if let Some(thumb) = document.find(article, Some("div"), Some("thumb-overlay"), &always) {
        let id = document
            .nodes
            .get(thumb)
            .and_then(|node| node.attrs.get("id"))
            .cloned()
            .unwrap_or_default();
        if let Some(found) = pattern!(r"playvthumb_(\d+)").captures(&id) {
            card.vid = decimal_value(&found[1]);
        }
    }

    let text = document.text(article);
    for (label, field) in [
        ("Views:", 0usize),
        ("Favorites:", 1),
        ("Comments:", 2),
        ("Point:", 3),
    ] {
        if let Some(value) = metric_value(&text, label) {
            match field {
                0 => card.views = Some(value),
                1 => card.favorites = Some(value),
                2 => card.comments = Some(value),
                _ => card.points = Some(value),
            }
        }
    }
    card.published_ago = published_ago(&collapse_whitespace(&text)).unwrap_or_default();
    Some(card)
}

fn unmask(document: &Document, node_index: usize, rules: &HashMap<String, Vec<String>>) -> String {
    let Some(node) = document.nodes.get(node_index) else {
        return String::new();
    };
    for class in node.classes() {
        if let Some(attributes) = rules.get(class) {
            let mut parts = Vec::with_capacity(attributes.len());
            if attributes.iter().all(|attribute| {
                !node.bare.contains(attribute)
                    && node.attrs.get(attribute).is_some_and(|value| {
                        parts.push(value.clone());
                        true
                    })
            }) {
                return parts.concat();
            }
        }
    }
    document.clean_text(node_index)
}

fn css_attr_content_rules(html: &str) -> HashMap<String, Vec<String>> {
    let mut rules = HashMap::new();
    for rule in pattern!(r"\.([A-Za-z0-9_-]+)\s*::?(?:before|after)\s*\{\s*content\s*:([^}]*)\}")
        .captures_iter(html)
    {
        let attrs: Vec<_> = pattern!(r"attr\(\s*([A-Za-z0-9_-]+)\s*\)")
            .captures_iter(&rule[2])
            .map(|attribute| attribute[1].to_owned())
            .collect();
        if !attrs.is_empty() {
            rules.insert(rule[1].to_owned(), attrs);
        }
    }
    rules
}

struct Parsed {
    document: Document,
    strict: bool,
    issues: Vec<String>,
}

/// Diagnostic for deciding which malformed-markup shapes may stay on the Rust path.
pub fn strict_issues(html: String) -> Vec<String> {
    parse_html_report(&html).issues
}

fn parse_html_report(html: &str) -> Parsed {
    let mut document = Document::new();
    let mut stack = vec![document.root];
    // Python includes the four information separators in str.isspace and regex
    // whitespace. Leave such pages to Python, including selector matching.
    let mut strict = !html.bytes().any(|b| (0x1c..=0x1f).contains(&b));
    let mut issues = Vec::new();
    if !strict {
        issues.push("python-whitespace".into());
    }
    let mut index = 0;
    while index < html.len() {
        let Some(relative) = html[index..].find('<') else {
            append_text(&mut document, &stack, &html[index..]);
            break;
        };
        let tag_start = index + relative;
        append_text(&mut document, &stack, &html[index..tag_start]);
        let rest = &html[tag_start..];

        if let Some(comment) = rest.strip_prefix("<!--") {
            if let Some(end) = comment.find("-->") {
                index = tag_start + 4 + end + 3;
            } else {
                strict = false;
                issues.push("unclosed-comment".to_string());
                append_text(&mut document, &stack, rest);
                break;
            }
            continue;
        }
        if rest.starts_with("</") {
            let Some(end) = find_tag_end(rest, 2) else {
                strict = false;
                issues.push("unclosed-end-tag".to_string());
                append_text(&mut document, &stack, rest);
                break;
            };
            let name = tag_name(&rest[2..end]).to_ascii_lowercase();
            let top = stack
                .last()
                .and_then(|index| document.nodes.get(*index))
                .map(|node| node.tag.as_str());
            let allowed =
                !name.is_empty() && (top == Some(name.as_str()) || safe_recovery(&name, top));
            if !allowed {
                issues.push(format!("recovery:{name}:{top:?}"));
            }
            strict &= allowed;
            close_tag(&document, &mut stack, &name);
            index = tag_start + end + 1;
            continue;
        }
        if rest.starts_with("<!") || rest.starts_with("<?") {
            if rest.starts_with("<![") {
                issues.push("marked-section".into());
                strict = false;
            }
            if let Some(end) = find_tag_end(rest, 2) {
                index = tag_start + end + 1;
            } else {
                strict = false;
                issues.push("unclosed-declaration".to_string());
                append_text(&mut document, &stack, rest);
                break;
            }
            continue;
        }
        if !rest
            .as_bytes()
            .get(1)
            .is_some_and(|byte| byte.is_ascii_alphabetic())
        {
            append_text(&mut document, &stack, "<");
            index = tag_start + 1;
            continue;
        }
        let Some(end) = find_tag_end(rest, 1) else {
            strict = false;
            issues.push("unclosed-start-tag".to_string());
            append_text(&mut document, &stack, rest);
            break;
        };
        let (node, self_closing, tag_allowed) = parse_tag(&rest[1..end]);
        let tag = node.tag.clone();
        if !tag_allowed {
            issues.push(format!("tag:{tag}"));
        }
        strict &= tag_allowed;
        let parent = stack.last().copied().unwrap_or(document.root);
        let node_index = document.nodes.len();
        document.nodes.push(node);
        document.parents.push(Some(parent));
        if let Some(parent_node) = document.nodes.get_mut(parent) {
            parent_node.children.push(Child::Node(node_index));
        }
        index = tag_start + end + 1;
        if self_closing || VOID_TAGS.contains(&tag.as_str()) {
            continue;
        }
        // Deep trees may reach the reference runtime's recursion limit. Let
        // Python decide the outcome at the public compatibility boundary.
        if stack.len() == 513 {
            strict = false;
            issues.push("nesting-limit".into());
        }
        stack.push(node_index);
        if tag == "script" || tag == "style" {
            let closing = format!("</{tag}");
            if let Some(relative) = find_ascii_case_insensitive(&html[index..], &closing) {
                if relative != 0 {
                    document.nodes[node_index]
                        .children
                        .push(Child::Text(html[index..index + relative].to_owned()));
                }
                index += relative;
            } else {
                strict = false;
                issues.push(format!("raw-text:{tag}"));
            }
        }
    }
    if !safe_unclosed(&document, &stack) {
        issues.push(format!("unclosed:{stack:?}"));
    }
    strict &= safe_unclosed(&document, &stack);
    Parsed {
        document,
        strict,
        issues,
    }
}

/// Recovery patterns observed in the captured markup. Anything else is left to Python.
fn safe_recovery(close: &str, top: Option<&str>) -> bool {
    matches!(
        (close, top),
        ("body", Some("div"))
            | ("br", Some("article" | "div" | "form" | "span"))
            | ("div", Some("p" | "span"))
            | ("font", Some("div" | "span"))
            | ("img", Some("a" | "div" | "h2"))
            | ("input", Some("div" | "form" | "p"))
            | ("link", Some("article" | "div" | "head"))
            | ("meta", Some("head"))
            | ("p", Some("form"))
            | ("td", Some("div"))
    )
}

fn safe_unclosed(document: &Document, stack: &[usize]) -> bool {
    let tags: Vec<&str> = stack
        .iter()
        .skip(1)
        .filter_map(|index| document.nodes.get(*index))
        .map(|node| node.tag.as_str())
        .collect();
    tags.is_empty() || tags == ["html", "body", "div", "div", "div", "body"]
}

fn append_text(document: &mut Document, stack: &[usize], text: &str) {
    if text.is_empty() {
        return;
    }
    let parent = stack.last().copied().unwrap_or(document.root);
    if let Some(node) = document.nodes.get_mut(parent) {
        node.children.push(Child::Text(decode_entities(text)));
    }
}

fn close_tag(document: &Document, stack: &mut Vec<usize>, tag: &str) {
    if let Some(position) = (1..stack.len()).rev().find(|position| {
        document
            .nodes
            .get(stack[*position])
            .is_some_and(|node| node.tag == tag)
    }) {
        stack.truncate(position);
    }
}

fn find_tag_end(text: &str, start: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut quote = None;
    for (offset, byte) in bytes.iter().enumerate().skip(start) {
        match (quote, *byte) {
            (Some(active), value) if value == active => quote = None,
            (None, b'"' | b'\'') => quote = Some(*byte),
            (None, b'>') => return Some(offset),
            _ => {}
        }
    }
    None
}

fn parse_tag(content: &str) -> (Node, bool, bool) {
    let mut self_closing = false;
    let bytes = content.as_bytes();
    let mut cursor = 0;
    let mut strict = true;
    while bytes.get(cursor).is_some_and(u8::is_ascii_whitespace) {
        cursor += 1;
    }
    let name_start = cursor;
    while bytes
        .get(cursor)
        .is_some_and(|byte| !byte.is_ascii_whitespace() && *byte != b'/')
    {
        cursor += 1;
    }
    let tag = content[name_start..cursor].to_ascii_lowercase();
    strict &= !tag.is_empty();
    let mut attrs = HashMap::new();
    let mut bare = Vec::new();
    while cursor < content.len() {
        cursor = skip_ascii_whitespace(bytes, cursor);
        if cursor == bytes.len() {
            break;
        }
        if bytes[cursor] == b'/' {
            cursor += 1;
            self_closing = cursor == bytes.len();
            continue;
        }
        let name_start = cursor;
        while bytes.get(cursor).is_some_and(|byte| {
            !byte.is_ascii_whitespace() && *byte != b'=' && *byte != b'/' && *byte != b'>'
        }) {
            cursor += 1;
        }
        if cursor == name_start {
            strict = false;
            cursor += 1;
            continue;
        }
        let name = content[name_start..cursor].to_ascii_lowercase();
        cursor = skip_ascii_whitespace(bytes, cursor);
        bare.retain(|previous| previous != &name);
        let mut value = String::new();
        if bytes.get(cursor) == Some(&b'=') {
            while bytes.get(cursor) == Some(&b'=') {
                cursor += 1;
            }
            cursor = skip_ascii_whitespace(bytes, cursor);
            if let Some(quote @ (b'"' | b'\'')) = bytes.get(cursor).copied() {
                let value_start = cursor + 1;
                cursor = value_start;
                while bytes.get(cursor).is_some_and(|byte| *byte != quote) {
                    cursor += 1;
                }
                value = decode_entities(&content[value_start..cursor]);
                cursor += usize::from(bytes.get(cursor).is_some());
            } else {
                let value_start = cursor;
                while bytes
                    .get(cursor)
                    .is_some_and(|byte| !byte.is_ascii_whitespace() && *byte != b'>')
                {
                    cursor += 1;
                }
                value = decode_entities(&content[value_start..cursor]);
            }
        } else {
            // HTMLParser supplies None here. The SDK can expose these particular
            // values directly. Other valueless attributes still participate in CSS.
            strict &= !matches!(name.as_str(), "src" | "id" | "poster" | "value");
            bare.push(name.clone());
        }
        attrs.insert(name, value);
    }
    (
        Node {
            tag,
            attrs,
            bare,
            children: Vec::new(),
        },
        self_closing,
        strict,
    )
}

fn tag_name(content: &str) -> &str {
    content
        .trim_start()
        .split(|character: char| character.is_whitespace() || character == '/')
        .next()
        .unwrap_or("")
}

fn skip_ascii_whitespace(bytes: &[u8], mut index: usize) -> usize {
    while bytes.get(index).is_some_and(u8::is_ascii_whitespace) {
        index += 1;
    }
    index
}

fn find_ascii_case_insensitive(text: &str, wanted: &str) -> Option<usize> {
    text.to_ascii_lowercase().find(wanted)
}

// WHATWG named references, exported from Python's html.entities.html5 (including
// legacy names without semicolons). Numeric references follow html.unescape.
fn decode_entities(text: &str) -> String {
    use std::sync::LazyLock;
    static NAMES: LazyLock<HashMap<&str, String>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("html5-entities.json")).expect("valid HTML5 entity table")
    });
    if !text.contains('&') {
        return text.to_owned();
    }
    let mut decoded = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('&') {
        decoded.push_str(before);
        rest = after;
        if let Some(number) = after.strip_prefix('#') {
            let (digits, radix) = number
                .strip_prefix(['x', 'X'])
                .map_or((number, 10), |hex| (hex, 16));
            let end = digits
                .bytes()
                .take_while(|byte| {
                    if radix == 16 {
                        byte.is_ascii_hexdigit()
                    } else {
                        byte.is_ascii_digit()
                    }
                })
                .count();
            if end != 0 {
                let code = u32::from_str_radix(&digits[..end], radix).unwrap_or(u32::MAX);
                const C1: &str = "€\u{81}‚ƒ„…†‡ˆ‰Š‹Œ\u{8d}Ž\u{8f}\u{90}‘’“”•–—˜™š›œ\u{9d}žŸ";
                match code {
                    0 => decoded.push('\u{fffd}'),
                    0x80..=0x9f => decoded.extend(C1.chars().nth((code - 0x80) as usize)),
                    1..=8 | 11 | 14..=31 | 127 | 0xfdd0..=0xfdef => {}
                    n if n <= 0x10ffff && n & 0xffff >= 0xfffe => {}
                    n => decoded.push(char::from_u32(n).unwrap_or('\u{fffd}')),
                }
                rest = digits[end..].strip_prefix(';').unwrap_or(&digits[end..]);
                continue;
            }
        }
        let letters = after
            .bytes()
            .take(32)
            .take_while(u8::is_ascii_alphanumeric)
            .count();
        let end = letters + usize::from(after.as_bytes().get(letters) == Some(&b';'));
        if let Some((value, used)) = (1..=end)
            .rev()
            .find_map(|n| NAMES.get(&after[..n]).map(|v| (v.as_str(), n)))
        {
            decoded.push_str(value);
            rest = &after[used..];
        } else {
            decoded.push('&');
        }
    }
    decoded.push_str(rest);
    decoded
}

fn collapse_whitespace(text: &str) -> String {
    let mut collapsed = String::with_capacity(text.len());
    let mut in_space = false;
    for character in text.chars() {
        if character.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&character) {
            if !in_space {
                collapsed.push(' ');
            }
            in_space = true;
        } else {
            collapsed.push(character);
            in_space = false;
        }
    }
    collapsed
}

fn query_string(url: &str) -> HashMap<String, String> {
    let bytes = url.as_bytes();
    let mut values = HashMap::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes
            .get(index)
            .is_some_and(|byte| *byte == b'?' || *byte == b'&')
        {
            let name_start = index + 1;
            let mut cursor = name_start;
            while bytes
                .get(cursor)
                .is_some_and(|byte| byte.is_ascii_alphabetic() || *byte == b'_')
            {
                cursor += 1;
            }
            if cursor > name_start && bytes.get(cursor) == Some(&b'=') {
                let value_start = cursor + 1;
                cursor = value_start;
                while bytes.get(cursor).is_some_and(|byte| {
                    *byte != b'&' && *byte != b'#' && *byte != b'"' && *byte != b'\''
                }) {
                    cursor += 1;
                }
                values.insert(
                    url[name_start..value_start - 1].to_string(),
                    percent_decode(&url[value_start..cursor]),
                );
                index = cursor;
                continue;
            }
        }
        index += 1;
    }
    values
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while let Some(byte) = bytes.get(index).copied() {
        if byte == b'%' {
            let high = bytes.get(index + 1).and_then(|value| hex_value(*value));
            let low = bytes.get(index + 2).and_then(|value| hex_value(*value));
            if let (Some(high), Some(low)) = (high, low) {
                decoded.push(high * 16 + low);
                index += 3;
                continue;
            }
        }
        decoded.push(byte);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn int_value(text: &str) -> Option<Value> {
    let number = pattern!(r"\d[\d,]*").find(text)?;
    decimal_value(&number.as_str().replace(',', ""))
}

fn decimal_value(digits: &str) -> Option<Value> {
    let ascii;
    let digits = if digits.is_ascii() {
        digits
    } else {
        ascii = digits
            .chars()
            .map(|c| {
                if c.is_ascii_digit() {
                    return Some(c);
                }
                // The Unicode decimal class consists of contiguous runs of 0..9.
                let mut first = c as u32;
                while first > 0
                    && char::from_u32(first - 1).is_some_and(|prev| {
                        pattern!(r"^\d$").is_match(prev.encode_utf8(&mut [0; 4]))
                    })
                {
                    first -= 1;
                }
                char::from_digit((c as u32 - first) % 10, 10)
            })
            .collect::<Option<String>>()?;
        &ascii
    };
    let normalized = digits.trim_start_matches('0');
    let normalized = if normalized.is_empty() {
        "0"
    } else {
        normalized
    };
    if let Ok(value) = normalized.parse::<i64>() {
        return Some(Value::from(value));
    }
    if let Ok(value) = normalized.parse::<u64>() {
        return Some(Value::from(value));
    }
    Some(Value::Object(Map::from_iter([(
        "$int".to_string(),
        Value::String(normalized.to_string()),
    )])))
}

fn metric_value(text: &str, label: &str) -> Option<Value> {
    for (index, _) in text.match_indices(label) {
        let rest = text[index + label.len()..].trim_start();
        if let Some(number) = pattern!(r"^[\d,]+").find(rest) {
            return int_value(number.as_str());
        }
    }
    None
}

fn published_ago(text: &str) -> Option<String> {
    let found = pattern!(r"(?i):\s*(\d+)\s*(s|m|h|d|min|mins|hour|hours|day|days)\b")
        .captures(text)
        .or_else(|| pattern!(r"[:：]\s*(\d+)\s*(秒|分钟|小时|天)").captures(text))?;
    Some(format!("{} {}", &found[1], &found[2]))
}

fn page_values(html: &str) -> Vec<Value> {
    pattern!(r"[?&]page=(\d+)")
        .captures_iter(html)
        .filter_map(|found| decimal_value(&found[1]))
        .collect()
}

fn numeric_text(value: &Value) -> Option<String> {
    match value {
        Value::Number(number) => Some(number.to_string()),
        Value::Object(marker) => marker
            .get("$int")
            .and_then(Value::as_str)
            .map(str::to_string),
        _ => None,
    }
}

fn max_number(values: &[Value]) -> Option<Value> {
    values
        .iter()
        .max_by(|left, right| compare_numbers(left, right))
        .cloned()
}

fn compare_numbers(left: &Value, right: &Value) -> std::cmp::Ordering {
    let left = numeric_text(left).unwrap_or_default();
    let right = numeric_text(right).unwrap_or_default();
    left.len().cmp(&right.len()).then_with(|| left.cmp(&right))
}

fn total_count(html: &str) -> Option<Value> {
    let found = pattern!(r"(?:Result Videos|Videos)\s+\d+\s*-\s*\d+\s+of\s+([\d,]+)")
        .captures(html)
        .or_else(|| pattern!(r"of\s+([\d,]+)").captures(html))?;
    int_value(&found[1])
}

fn next_page_href(html: &str) -> String {
    pattern!(r#"href="([^"]*[?&]page=(\d+)[^"]*)"[^>]*>\s*(?:&raquo;|»|下一页)"#)
        .captures(html)
        .map(|found| found[1].to_owned())
        .unwrap_or_default()
}


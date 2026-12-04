// Discovery listing extraction kept separate from the SDK parsers.

/// Rust fast path for `discovery.listing_cards` over raw listing HTML.
pub fn try_listing_cards(html: String, observed_range: Vec<i64>) -> Result<Option<Value>, String> {
    let parsed = parse_html_report(&html);
    if !parsed.strict {
        return Ok(None);
    }
    Ok(Some(Value::Array(listing_rows(
        parsed.document,
        Value::from(observed_range),
    ))))
}

/// The complete HTML-to-cards reference surface used for migration recordings.
pub fn parse_listing_cards(html: String, observed_range: Value) -> Vec<Value> {
    listing_rows(parse_html_report(&html).document, observed_range)
}

fn listing_rows(mut document: Document, observed: Value) -> Vec<Value> {
    let rules = visible_tree(&mut document);
    let mut result = Vec::new();
    for container in document.descendants(document.root) {
        let Some(node) = document.nodes.get(container) else {
            continue;
        };
        let listed = (node.tag == "article" && node.has_class("vitem"))
            || (node.tag == "div" && node.has_class("well") && !node.has_class("well-filters"));
        if listed && let Some(card) = listing_card(&document, container, &rules, &observed) {
            result.push(card);
        }
    }
    result
}

fn visible_tree(document: &mut Document) -> HashMap<String, Vec<String>> {
    let styles = document
        .descendants(document.root)
        .into_iter()
        .filter(|index| {
            document
                .nodes
                .get(*index)
                .is_some_and(|node| node.tag == "style")
        })
        .flat_map(|index| {
            document
                .nodes
                .get(index)
                .map(|node| node.children.iter())
                .into_iter()
                .flatten()
        })
        .filter_map(|child| match child {
            Child::Text(value) => Some(value.as_str()),
            Child::Node(_) => None,
        })
        .collect::<Vec<_>>()
        .join("\n");
    let (hidden_classes, hidden_attributes) = hidden_selectors(&styles);
    prune(
        document,
        document.root,
        &hidden_classes,
        &hidden_attributes,
        false,
    );
    css_attr_content_rules(&styles)
}

fn hidden_selectors(styles: &str) -> (HashSet<String>, HashSet<String>) {
    let mut hidden_classes = HashSet::new();
    let mut hidden_attributes = HashSet::new();
    for rule in pattern!(r"([^{}]+)\{([^{}]*)\}").captures_iter(styles) {
        if !display_none(&rule[2]) {
            continue;
        }
        for part in rule[1].split(',').map(str::trim) {
            if let Some(m) = pattern!(r"^\.([\w-]+)$").captures(part) {
                hidden_classes.insert(m[1].to_owned());
            } else if let Some(m) = pattern!(r"^\.vitem\s+\[([\w-]+)\]$").captures(part) {
                hidden_attributes.insert(m[1].to_owned());
            }
        }
    }

    (hidden_classes, hidden_attributes)
}

fn display_none(declarations: &str) -> bool {
    pattern!(r"(?i)(?:^|;)\s*display\s*:\s*none\b").is_match(declarations)
}

fn prune(
    document: &mut Document,
    index: usize,
    hidden_classes: &HashSet<String>,
    hidden_attributes: &HashSet<String>,
    in_card: bool,
) {
    let mut pending = vec![(index, in_card)];
    while let Some((index, in_card)) = pending.pop() {
        let Some(node) = document.nodes.get(index) else {
            continue;
        };
        let children = node.children.clone();
        let child_in_card = in_card || node.has_class("vitem");
        let mut kept = Vec::with_capacity(children.len());
        for child in children {
            match child {
                Child::Text(value) => kept.push(Child::Text(value)),
                Child::Node(child_index) => {
                    let Some(child_node) = document.nodes.get(child_index) else {
                        continue;
                    };
                    let hidden = child_node.attrs.contains_key("hidden")
                        || child_node
                            .attrs
                            .get("aria-hidden")
                            .is_some_and(|value| value == "true")
                        || child_node
                            .classes()
                            .iter()
                            .any(|class| hidden_classes.contains(*class))
                        || (child_in_card
                            && child_node
                                .attrs
                                .keys()
                                .any(|attribute| hidden_attributes.contains(attribute)))
                        || child_node
                            .attrs
                            .get("style")
                            .is_some_and(|style| display_none(style))
                        || child_node.tag == "template"
                        || child_node.tag == "script";
                    if !hidden {
                        pending.push((child_index, child_in_card));
                        kept.push(Child::Node(child_index));
                    }
                }
            }
        }
        if let Some(node) = document.nodes.get_mut(index) {
            node.children = kept;
        }
    }
}

fn listing_card(
    document: &Document,
    container: usize,
    rules: &HashMap<String, Vec<String>>,
    observed: &Value,
) -> Option<Value> {
    let always = |_: &Node| true;
    let cover = document.find(container, None, Some("thumb-overlay"), &always)?;
    let card = parse_card(document, container, rules)?;
    if !card
        .viewkey
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || character == '_' || character == '-')
    {
        return None;
    }
    let mut title = card.title.clone();
    let original_title = document.find(container, None, None, &|node| {
        node.attrs
            .get("data-original-title-zh")
            .is_some_and(|value| !value.is_empty())
    });
    let localized_title = document.find(container, None, None, &|node| {
        (node.has_class("video-title") || node.tag == "bdi")
            && node
                .attrs
                .get("lang")
                .and_then(|lang| lang.to_lowercase().split('-').next().map(str::to_string))
                .is_some_and(|language| language == "zh")
    });
    let image = document.find(cover, Some("img"), None, &always);
    if let Some(value) = document
        .nodes
        .get(container)
        .and_then(|node| node.attrs.get("data-original-title-zh"))
        .filter(|value| !value.is_empty())
        .cloned()
        .or_else(|| {
            original_title
                .and_then(|index| document.nodes.get(index))
                .and_then(|node| node.attrs.get("data-original-title-zh"))
                .cloned()
        })
    {
        title = value;
    } else if let Some(index) = localized_title {
        title = document.clean_text(index);
    } else if let Some(index) = image {
        let node = document.nodes.get(index)?;
        if !contains_cjk(&title) && node.attrs.get("alt").is_some_and(|alt| contains_cjk(alt)) {
            title = node.attrs.get("alt")?.clone();
        }
    }
    if title.is_empty() {
        return None;
    }

    let mut item = Map::new();
    item.insert("key".to_string(), Value::String(card.viewkey));
    item.insert("title".to_string(), Value::String(title));
    item.insert(
        "author".to_string(),
        if card.author_masked.is_empty() {
            Value::Null
        } else {
            Value::String(card.author_masked)
        },
    );
    item.insert("vid".to_string(), option(card.vid));
    item.insert(
        "thumb".to_string(),
        image
            .and_then(|index| document.nodes.get(index))
            .and_then(|node| {
                node.attrs
                    .get("data-src")
                    .filter(|value| !value.is_empty())
                    .or_else(|| node.attrs.get("src"))
            })
            .cloned()
            .map(Value::String)
            .unwrap_or(Value::Null),
    );
    item.insert(
        "duration".to_string(),
        if card.duration.is_empty() {
            Value::Null
        } else {
            Value::String(card.duration)
        },
    );
    item.insert("hd".to_string(), Value::Bool(card.hd));
    item.insert(
        "original".to_string(),
        Value::Bool(
            document
                .find(container, None, Some("original-text-icon"), &always)
                .is_some(),
        ),
    );
    for field in ["views", "favorites", "comments", "points"] {
        item.insert(field.to_string(), Value::Null);
    }
    item.insert(
        "added".to_string(),
        added_text(document, container)
            .map(Value::String)
            .unwrap_or(Value::Null),
    );
    item.insert("observedRange".to_string(), observed.clone());
    let source_tags = visible_source_tags(document, container);
    if !source_tags.is_empty() {
        item.insert(
            "sourceTags".to_string(),
            Value::Array(source_tags.into_iter().map(Value::String).collect()),
        );
    }

    let metrics = [
        ("views", "views"),
        ("favorites", "favorites"),
        ("comments", "comments"),
        ("point", "points"),
        ("热度", "views"),
        ("熱度", "views"),
        ("播放量", "views"),
        ("收藏", "favorites"),
        ("留言", "comments"),
        ("评论", "comments"),
        ("評論", "comments"),
        ("积分", "points"),
        ("積分", "points"),
    ];
    for label in document.find_all(container, None, Some("info"), &always) {
        let name = document
            .clean_text(label)
            .trim_end_matches([':', '：'])
            .to_lowercase();
        let value = next_text(document, label);
        if (name == "from" || name == "作者")
            && !value.is_empty()
            && item.get("author").is_some_and(Value::is_null)
        {
            item.insert("author".to_string(), Value::String(value.clone()));
        }
        if let Some((_, field)) = metrics.iter().find(|(label, _)| *label == name)
            && grouped_number(&value)
            && let Some(number) = int_value(&value)
        {
            item.insert((*field).to_string(), number);
        }
    }
    for image in document.find_all(container, Some("img"), None, &always) {
        let source = document
            .nodes
            .get(image)
            .and_then(|node| node.attrs.get("src"))
            .cloned()
            .unwrap_or_default();
        let filename = source.rsplit('/').next().unwrap_or("");
        if filename != "like.png" && filename != "dislike.png" {
            continue;
        }
        let value = next_text(document, image);
        if grouped_number(&value)
            && let Some(number) = int_value(&value)
        {
            item.insert(
                if filename == "like.png" {
                    "likes"
                } else {
                    "dislikes"
                }
                .to_string(),
                number,
            );
        }
    }
    Some(Value::Object(item))
}

fn contains_cjk(text: &str) -> bool {
    text.chars()
        .any(|character| ('\u{3400}'..='\u{9fff}').contains(&character))
}

fn grouped_number(text: &str) -> bool {
    pattern!(r"^\d[\d,]*$").is_match(text)
}

fn next_text(document: &Document, index: usize) -> String {
    let Some(parent) = document.parents.get(index).and_then(|value| *value) else {
        return String::new();
    };
    let Some(siblings) = document.nodes.get(parent) else {
        return String::new();
    };
    let Some(position) = siblings
        .children
        .iter()
        .position(|child| matches!(child, Child::Node(value) if *value == index))
    else {
        return String::new();
    };
    for child in siblings.children.iter().skip(position + 1) {
        match child {
            Child::Node(child_index)
                if document
                    .nodes
                    .get(*child_index)
                    .is_some_and(|node| node.tag != "style") =>
            {
                break;
            }
            Child::Node(_) => {}
            Child::Text(value) if !value.trim().is_empty() => return value.trim().to_string(),
            Child::Text(_) => {}
        }
    }
    String::new()
}

fn added_text(document: &Document, container: usize) -> Option<String> {
    let always = |_: &Node| true;
    for label in document.find_all(container, None, Some("info"), &always) {
        let name = document
            .clean_text(label)
            .trim_end_matches([':', '：'])
            .to_lowercase();
        if ["added", "添加时间", "上传时间"].contains(&name.as_str()) {
            let value = next_text(document, label);
            return (!value.is_empty())
                .then(|| value.split_whitespace().collect::<Vec<_>>().join(" "));
        }
    }
    let link = document.find(container, Some("a"), None, &always)?;
    if document.parents.get(link).and_then(|value| *value) != Some(container) {
        return None;
    }
    let siblings = &document.nodes.get(container)?.children;
    let position = siblings
        .iter()
        .position(|child| matches!(child, Child::Node(value) if *value == link))?;
    for child in siblings.iter().skip(position + 1) {
        match child {
            Child::Node(index)
                if document
                    .nodes
                    .get(*index)
                    .is_some_and(|node| node.tag == "br") =>
            {
                break;
            }
            Child::Node(_) => {}
            Child::Text(value) => {
                let value = value
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .trim_start_matches([' ', ':', '：', '–', '—', '-'])
                    .trim()
                    .to_string();
                if elapsed_text(&value) {
                    return Some(value);
                }
            }
        }
    }
    None
}

fn elapsed_text(text: &str) -> bool {
    pattern!(r"(?i)^\d+\s*(?:h|d|min|s|小时|天|分钟|秒)(?:\s*前)?$").is_match(text)
}

fn visible_source_tags(document: &Document, container: usize) -> Vec<String> {
    let mut terms = Vec::new();
    for index in document.descendants(container) {
        let Some(node) = document.nodes.get(index) else {
            continue;
        };
        let text = if node.attrs.get("itemprop").is_some_and(|value| {
            value
                .to_lowercase()
                .split_whitespace()
                .any(|item| item == "keywords")
        }) {
            node.attrs
                .get("content")
                .filter(|value| !value.is_empty())
                .cloned()
                .unwrap_or_else(|| document.clean_text(index))
        } else if node.tag == "a" {
            let mut parent = document.parents.get(index).and_then(|value| *value);
            while let Some(current) = parent {
                if current == container
                    || document
                        .nodes
                        .get(current)
                        .is_some_and(|node| node.has_class("video-tags"))
                {
                    break;
                }
                parent = document.parents.get(current).and_then(|value| *value);
            }
            let tagged = node.attrs.get("rel").is_some_and(|value| {
                value
                    .to_lowercase()
                    .split_whitespace()
                    .any(|item| item == "tag")
            });
            if !tagged && parent == Some(container) {
                continue;
            }
            document.clean_text(index)
        } else {
            continue;
        };
        if !text.is_empty() && !terms.contains(&text) {
            terms.push(text);
            if terms.len() >= 24 {
                break;
            }
        }
    }
    terms
}

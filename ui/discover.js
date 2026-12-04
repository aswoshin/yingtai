function mountDiscovery({shell, node, button, link, go, videoCard}) {
  const sheet = node('link');
  sheet.rel = 'stylesheet';
  sheet.href = '/discover.css';
  const main = node('main', 'discovery');
  const hero = node('header', 'discovery-hero');
  const intro = node('div', 'discovery-intro');
  const back = link('← 映台首页', go('/index.php'), 'discovery-back');
  const summary = node('p', 'discovery-summary');
  intro.append(back, node('h1', '', '选片台'), summary);

  const modes = node('div', 'discovery-modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '数据范围');
  const archive = button('示例片库', () => switchMode('archive'));
  const live = button('我的片库', () => switchMode('live'));
  modes.append(archive, live);
  intro.append(modes);
  hero.append(intro);

  const body = node('div', 'discovery-body');
  const controls = node('div', 'discovery-controls');
  const keyword = node('input');
  keyword.type = 'search';
  keyword.placeholder = '输入标题或 UP 主';
  const source = node('select'), duration = node('select'), sort = node('select');
  const extra = node('div', 'discovery-extra'), applied = node('div', 'discovery-applied');
  extra.id = 'discovery-filters';
  const filterToggle = button('筛选', () => {
    const open = filterToggle.getAttribute('aria-expanded') !== 'true';
    filterToggle.setAttribute('aria-expanded',String(open));
    controls.classList.toggle('expanded',open);
  }, 'discovery-filter-toggle');
  filterToggle.setAttribute('aria-expanded','false');
  filterToggle.setAttribute('aria-controls',extra.id);
  function field(label, input) {
    const wrap = node('label', 'discovery-field');
    input.setAttribute('aria-label', label);
    wrap.append(node('span', '', label), input);
    return wrap;
  }
  function options(input, choices) {
    input.replaceChildren(...choices.map(([key, label]) => new Option(label, key)));
  }
  options(duration, [['', '全部时长'], ['short', '不足 5 分钟'], ['medium', '5 至不足 15 分钟'],
    ['long', '15 分钟及以上'], ['unknown', '时长未知']]);
  options(sort, [['', '最新上传'], ['views', '播放量优先'], ['comments', '评论数优先'],
    ['favorites', '收藏数优先'], ['length', '较短优先']]);
  const reset = button('清除筛选', () => {
    cleared = {keyword:keyword.value,source:source.value,duration:duration.value,sort:preferredSort};
    keyword.value = source.value = duration.value = preferredSort = '';
    showResults();
    undo.focus({preventScroll:true});
  }, 'discovery-clear');
  const undo = button('撤销清除', () => {
    if (!cleared) return;
    keyword.value = cleared.keyword; source.value = cleared.source;
    duration.value = cleared.duration; preferredSort = cleared.sort;
    cleared = null; showResults(); keyword.focus({preventScroll:true});
  }, 'discovery-clear');
  extra.append(field('来源', source), field('时长', duration));
  controls.append(field('关键词', keyword), filterToggle, extra, applied);

  const section = node('section', 'discovery-results'), heading = node('div', 'discovery-heading');
  const title = node('h2'), tally = node('span', 'discovery-tally');
  tally.setAttribute('role', 'status');
  const retry = button('重新读取', () => load(requestedMode), 'discovery-retry');
  heading.append(title, tally, field('排序', sort));
  const report = node('p', 'discovery-report');
  report.setAttribute('role', 'status');
  const grid = node('div', 'grid discovery-grid'), empty = node('p', 'discovery-empty');
  const more = button('显示更多', () => {
    appendCards(pageSize);
    saveSelection();
  }, 'discovery-more');
  const diagnostics = node('div','discovery-diagnostics');
  diagnostics.append(report,retry);
  section.append(heading, diagnostics, grid, empty, more);
  body.append(controls, section);
  main.append(hero, body);
  shell.append(sheet, main);

  let mode, requestedMode, currentRequest, archiveCache, dataset, cleared, appliedKeyword, preferredSort = '', filtered = [], shown = 0;
  const cards = new Map();
  const pageSize = 16;
  const initial = new URLSearchParams(location.search);
  const normalize = value => String(value || '').normalize('NFKC').toLowerCase().trim();
  function saveSelection() {
    const url = new URL(location.href);
    for (const [name, value] of Object.entries({
      mode:mode === 'archive' ? 'archive' : 'live', keyword:keyword.value.trim(), source:source.value,
      duration:duration.value, sort:preferredSort, shown:shown > pageSize ? shown : ''
    })) {
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    }
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  function lengthInSeconds(item) {
    const text = String(item.duration || '').trim();
    if (!/^\d{1,3}:[0-5]\d(?::[0-5]\d)?$/.test(text)) return null;
    return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  }
  function durationGroup(item) {
    const n = lengthInSeconds(item);
    return n === null ? 'unknown' : n < 300 ? 'short' : n < 900 ? 'medium' : 'long';
  }
  function order(a, b) {
    const field = sort.value, byLength = field === 'length';
    const x = byLength ? lengthInSeconds(a) : a[field], y = byLength ? lengthInSeconds(b) : b[field];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.isFinite(y) - Number.isFinite(x);
    return byLength ? x - y : y - x;
  }
  function appendCards(amount) {
    const until = Math.min(shown + amount, filtered.length);
    const chunk = document.createDocumentFragment();
    for (const item of filtered.slice(shown, until)) {
      let card = cards.get(item.key);
      if (!card) {
        card = videoCard(item, {discovery:true, archived:mode === 'archive'}).element;
        const labels = node('div', 'discovery-origins');
        for (const id of item.sources) {
          const name = dataset.sources.find(s => s.id === id)?.label;
          if (!name) continue;
          const rank = item.ranks?.[id];
          labels.append(node('span', '', rank ? name + ' · 第 ' + rank + ' 位' : name));
        }
        if (labels.childElementCount) card.append(labels);
        cards.set(item.key,card);
      }
      chunk.append(card);
    }
    grid.append(chunk);
    shown = until;
    more.hidden = shown >= filtered.length;
    more.textContent = '再显示 ' + Math.min(pageSize, filtered.length - shown) + ' 部';
  }
  function showResults(limit = pageSize) {
    appliedKeyword = keyword.value;
    shown = 0;
    grid.replaceChildren();
    const words = normalize(keyword.value).split(/\s+/).filter(Boolean);
    const multi = source.value === '$multi';
    filtered = (dataset?.items || []).filter(item => {
      if (source.value && (multi ? item.sources.length < 2 : !item.sources.includes(source.value))) return false;
      if (duration.value && durationGroup(item) !== duration.value) return false;
      const text = normalize([item.title,item.sourceTitle,item.author].filter(Boolean).join(' '));
      return words.every(word => text.includes(word));
    });
    sort.disabled = words.length > 0;
    sort.value = sort.disabled ? '' : preferredSort;
    sort.title = sort.disabled ? '关键词结果按最新上传排序' : '';
    if (sort.value) filtered.sort(order); else Curation.newestFirst(filtered);
    tally.textContent = dataset ? filtered.length + ' 部' : '';
    applied.replaceChildren();
    for (const input of [source,duration]) {
      if (!input.value) continue;
      const label = input.selectedOptions[0].text;
      const remove = button(label+' ×', () => {
        input.value = ''; cleared = null; showResults();
        (filterToggle.offsetWidth ? filterToggle : input).focus({preventScroll:true});
      }, 'discovery-chip');
      remove.setAttribute('aria-label','移除筛选 '+label); applied.append(remove);
    }
    const extraCount = applied.childElementCount;
    filterToggle.textContent = extraCount ? '筛选 · '+extraCount : '筛选';
    if (keyword.value || extraCount || preferredSort) applied.append(reset);
    if (cleared) applied.append(undo);
    applied.hidden = !applied.childElementCount;
    empty.hidden = !dataset || !!filtered.length;
    empty.textContent = dataset?.items.length ? '没有符合这些条件的作品。' : '本次没有读到可展示的作品。';
    if (!empty.hidden && dataset.items.length) {
      const [field, label] = keyword.value ? [keyword, '清空关键词'] :
        duration.value ? [duration, '取消时长限制'] : [source, '取消来源限制'];
      empty.append(button(label, () => {
        field.value = ''; changeSelection();
        (field.offsetWidth ? field : filterToggle).focus({preventScroll:true});
      }, 'discovery-clear'));
    }
    appendCards(limit);
    if (dataset) saveSelection();
  }
  function switchMode(next) {
    if (requestedMode !== next || !currentRequest && mode !== next) load(next);
  }
  function changeSelection() { cleared = null; showResults(); }
  function changeKeyword() { if (keyword.value !== appliedKeyword) changeSelection(); }
  keyword.oninput = event => { if (!event.isComposing) changeKeyword(); };
  keyword.addEventListener('compositionend',changeKeyword);
  keyword.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing && keyword.value) {
      event.preventDefault(); keyword.value = ''; changeSelection();
    }
  };
  source.onchange = duration.onchange = changeSelection;
  sort.onchange = () => { preferredSort = sort.value; changeSelection(); };

  async function load(next, restore = false) {
    currentRequest?.abort();
    const request = new AbortController();
    currentRequest = request;
    const deadline = setTimeout(() => request.abort(), 25000);
    requestedMode = next;
    const archived = next === 'archive';
    archive.setAttribute('aria-pressed', String(archived));
    live.setAttribute('aria-pressed', String(!archived));
    const loadingText = archived ? '正在读取示例片库…' : '正在读取我的片库…';
    if (dataset) {
      report.textContent = loadingText+' 当前显示'+(mode === 'archive' ? '示例片库。' : '上次读取的我的片库。');
    } else {
      title.textContent = archived ? '样本片目' : '本次榜单';
      summary.textContent = loadingText;
      options(source, [['', '全部来源']]);
      showResults();
    }
    retry.hidden = true;
    controls.inert = !dataset;
    section.setAttribute('aria-busy', 'true');
    try {
      const result = archived && archiveCache ? archiveCache : await Curation.load(next, request.signal);
      if (currentRequest !== request) return;
      if (!result.items.length && result.sources.length && result.sources.every(s => ['error','missing'].includes(s.status))) throw Error();
      const priorSource = restore ? initial.get('source') : mode === next ? source.value : '';
      if (mode !== next) cleared = null;
      mode = next;
      dataset = result;
      cards.clear();
      title.textContent = archived ? '样本片目' : '本次榜单';
      if (archived && result.sources.length && result.sources.every(s => s.status === 'ok')) archiveCache = result;
      const overlap = result.items.filter(item => item.sources.length > 1).length;
      options(source, [['', '全部来源'], ['$multi', (archived ? '多个来源' : '多榜交集') + ' · ' + overlap],
        ...result.sources.map(s => [s.id, s.label])]);
      if ([...source.options].some(option => option.value === priorSource)) source.value = priorSource;
      const available = result.sources.filter(s => s.count > 0).length;
      const measured = archived ? (result.capturedOn ? result.capturedOn + ' 示例片库' : '示例片库') :
        new Date().toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit'}) + ' 读取片库';
      summary.textContent = measured + '  /  ' + available + ' 个有效来源  /  ' + result.items.length + ' 部作品';
      report.textContent = result.sources.map(s => {
        if (s.status === 'missing') return s.label + '缺少样本文件';
        if (s.status === 'error') return s.label + '读取失败';
        if (s.status === 'partial') return s.label + '已读 ' + s.count + ' 部，部分样本缺失';
        if (!s.count) return s.label + '未读到作品';
        return s.label + ' ' + s.count + ' 部';
      }).join('　·　');
      retry.hidden = archived && !!archiveCache;
      const limit = restore ? Number(initial.get('shown')) : pageSize;
      showResults(Number.isSafeInteger(limit) && limit >= pageSize ? limit : pageSize);
    } catch (error) {
      if (currentRequest !== request) return;
      const reason = request.signal.aborted ? '读取超时' : '读取失败';
      report.textContent = (archived ? '示例片库' : '我的片库')+reason+'。'+
        (dataset ? '当前显示'+(mode === 'archive' ? '示例片库。' : '上次读取的我的片库。') : '请重试。');
      if (dataset) {
        archive.setAttribute('aria-pressed',String(mode === 'archive'));
        live.setAttribute('aria-pressed',String(mode === 'live'));
      } else summary.textContent = archived ? '暂时无法打开示例片库' : '暂时无法打开我的片库';
      retry.hidden = false;
    } finally {
      clearTimeout(deadline);
      if (currentRequest === request) {
        currentRequest = null;
        controls.inert = !dataset;
        section.setAttribute('aria-busy', 'false');
      }
    }
  }
  keyword.value = initial.get('keyword') || '';
  for (const [select, name] of [[duration, 'duration'], [sort, 'sort']]) {
    const value = initial.get(name);
    if ([...select.options].some(option => option.value === value)) select.value = value;
  }
  preferredSort = sort.value;
  load(initial.get('mode') === 'archive' ? 'archive' : 'live', true);
}

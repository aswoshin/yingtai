// The directory ranks only the works returned in the selected public listings.
function mountCreatorGallery({shell, node, button, link, go, authorAddress, favorites, followingURL}) {
  const css = node('link');
  css.rel = 'stylesheet';
  css.href = '/creator-gallery.css';
  const main = node('main', 'creator-directory');
  const head = node('header', 'directory-header');
  const heading = node('div', 'directory-heading');
  const intro = node('div');
  intro.append(link('← 映台首页', go('/index.php'), 'directory-back'), node('h1', '', '创作者画廊'));
  const modes = node('div', 'directory-modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '数据范围');
  const archiveButton = button('示例片库', () => changeMode('archive'));
  const liveButton = button('我的片库', () => changeMode('live'));
  modes.append(archiveButton, liveButton);
  heading.append(intro, modes);
  const scope = node('p', 'directory-scope');
  const refresh = button('重新读取', () => load(mode), 'directory-refresh');
  const resultsStatus = node('div', 'directory-status');
  resultsStatus.append(scope, refresh);
  head.append(heading, resultsStatus);
  const spotlight = node('section', 'directory-spotlight');
  spotlight.setAttribute('aria-label', '焦点创作者');

  const browse = node('section', 'directory-browse');
  const toolbar = node('div', 'directory-toolbar');
  const search = node('input');
  search.type = 'search';
  search.placeholder = '搜索作者名、UID 或作品名';
  search.setAttribute('aria-label', '搜索作者名、UID 或作品名');
  const source = node('select');
  source.setAttribute('aria-label', '作品来源');
  toolbar.append(node('h2', '', '创作者目录'), link('关注的创作者',followingURL,'directory-following'), search, source);
  const nav = node('div', 'directory-rankings');
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', '榜单筛选');
  const tabs = [['all', '全部'], ['popular', '热门'], ['discussion', '热议'], ['productive', '多作品']];
  const urlParams = new URLSearchParams(location.search);
  let ranking = tabs.some(([id]) => id === urlParams.get('sort')) ? urlParams.get('sort') : 'all';
  for (const [id, label] of tabs) {
    const tab = button(label, () => {
      ranking = id;
      render();
    });
    tab.value = id;
    nav.append(tab);
  }
  search.value = urlParams.get('keyword') || '';
  const results = node('p', 'directory-results');
  results.setAttribute('role', 'status');
  const grid = node('div', 'directory-grid'), empty = node('div', 'directory-empty');
  const more = button('显示更多作者', () => appendCards(), 'directory-more');
  const details = node('details', 'directory-details');
  const explanation = node('p'), sourcesReport = node('p');
  details.append(node('summary', '', '收录范围与排序依据'), explanation, sourcesReport);
  browse.append(toolbar, nav, results, grid, empty, more, details);
  const front = node('div', 'directory-front');
  front.append(head, spotlight);
  main.append(front, browse);
  shell.append(css, main);

  let mode, request, dataset, cache, all = [], filtered = [], shown = 0;
  const pageSize = 16;
  const format = number => Number.isFinite(number) ? number.toLocaleString('zh-CN') : '未提供';
  const byName = new Intl.Collator('zh-CN', {numeric:true});
  const normalize = value => String(value || '').normalize('NFKC').toLowerCase();
  function syncUrl() {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({
      mode:mode === 'archive' ? 'archive' : 'live', sort:ranking === 'all' ? '' : ranking,
      keyword:search.value.trim(), source:source.value, shown:shown > pageSize ? shown : ''
    })) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (location.href !== url.href) history.replaceState(history.state, '', url);
  }
  function authorURL(creator) {
    return authorAddress({authorUid:creator.uid, author:creator.name, key:creator.featured.key});
  }
  function workURL(item) { return go('/view_video.php', {viewkey:item.key}, true) }
  function displayName(creator) { return creator.name || 'UID ' + creator.uid }
  function showSpotlight() {
    const creator = all.find(c => Number.isFinite(c.peakViews));
    spotlight.replaceChildren();
    spotlight.hidden = !creator;
    if (!creator) return;
    const copy = node('div', 'directory-feature-copy');
    copy.append(node('p', 'directory-kicker', '焦点创作者'), link(displayName(creator), authorURL(creator), 'directory-feature-name'));
    const metric = node('p', 'directory-feature-metric');
    metric.append(node('strong', '', format(creator.peakViews)), document.createTextNode(' 次播放'));
    const featured = creator.featured;
    copy.append(metric, node('span', 'directory-feature-label', '本批已归属作品中播放最高'),
      link(featured.title, workURL(featured), 'directory-feature-work'), link('查看作者主页 →', authorURL(creator), 'directory-feature-link'));
    spotlight.append(copy);
  }
  function creatorCard(creator) {
    const card = node('article', 'directory-card');
    const address = authorURL(creator), name = displayName(creator);
    const identity = link('',address,'directory-identity');
    const mark = node('span','directory-monogram',Array.from(name)[0]);
    mark.setAttribute('aria-hidden','true');
    const title = node('h3','directory-person-name',name);
    if (/^[\p{Script=Han}]{2,5}$/u.test(name)) title.classList.add('upright');
    identity.append(mark,title,node('small','directory-work-count','收录 '+format(creator.workCount)+' 部'));
    card.append(identity,favorites.followCreator(creator));
    return card;
  }
  function appendCards(amount = pageSize) {
    const chunk = document.createDocumentFragment();
    filtered.slice(shown, shown + amount).forEach(creator => chunk.append(creatorCard(creator)));
    shown += chunk.childElementCount;
    grid.append(chunk);
    more.hidden = shown >= filtered.length;
    if (!more.hidden) more.textContent = '再显示 ' + Math.min(pageSize, filtered.length - shown) + ' 位作者';
    if (dataset) syncUrl();
  }
  function render(limit = pageSize) {
    for (const tab of nav.children) tab.setAttribute('aria-pressed', String(tab.value === ranking));
    grid.replaceChildren();
    shown = 0;
    const words = normalize(search.value).trim().split(/\s+/).filter(Boolean);
    const scoped = (dataset?.items || []).filter(work => !source.value || work.sources.includes(source.value));
    const sort = ranking === 'all' ? 'popular' : ranking;
    const eligible = Curation.creators(scoped, sort).creators;
    let cutoff = null;
    if (ranking === 'popular') {
      const ranked = eligible.filter(c => c.peakViews > 0);
      cutoff = ranked[Math.ceil(ranked.length / 4) - 1]?.peakViews ?? null;
    }
    if (ranking === 'all') eligible.sort((a, b) => byName.compare(displayName(a), displayName(b)));
    filtered = eligible.filter(c => {
      if (ranking === 'popular' && (cutoff === null || c.peakViews < cutoff)) return false;
      if (ranking === 'discussion' && !(c.peakComments > 0)) return false;
      if (ranking === 'productive' && c.workCount < 2) return false;
      const text = normalize([c.name, c.uid, ...c.works.map(w => w.title)].join(' '));
      return words.every(w => text.includes(w));
    });
    if (words.length) {
      const observed = Date.now();
      const latest = new Map(filtered.map(c => [c, Math.max(...c.works.map(w => Curation.uploadTime(w,observed)))]));
      filtered.sort((a,b) => latest.get(b)-latest.get(a) || byName.compare(displayName(a),displayName(b)));
    }
    const popularRule = '当前来源至少有一次播放的作者中，取单部最高播放前 25%' +
      (cutoff !== null ? '，本次门槛 ' + format(cutoff) + ' 次，人数向上取整，同分并列' : '，尚无符合条件的作者');
    const rule = {all:'按作者名排序', popular:popularRule, discussion:'按单部最多评论排序', productive:'至少收录两部作品，按作品数排序'};
    results.textContent = dataset ? filtered.length + ' 位作者 · ' + (words.length ? '按已收录作品的最近上传时间排序' : rule[ranking]) : '';
    empty.hidden = !dataset || !!filtered.length;
    empty.textContent = search.value || source.value || ranking !== 'all' ? '没有匹配的作者，可更换榜单、关键词或来源。' : '当前来源没有可归入作者档案的作品。';
    if (dataset && mode === 'live' && !all.length) {
      empty.replaceChildren(node('p', '', '本批实时作品暂时没有可识别的作者。'),
        button('浏览示例片库', () => changeMode('archive'), 'directory-archive-link'));
    }
    appendCards(limit);
  }
  search.oninput = source.onchange = () => render();
  function changeMode(next) { if (mode !== next) load(next) }
  async function load(next, restore = false) {
    const priorSource = restore ? urlParams.get('source') : next === mode ? source.value : '';
    request?.abort();
    const own = new AbortController();
    request = own;
    let deadline = setTimeout(() => own.abort(), 25000);
    mode = next;
    const archive = mode === 'archive';
    archiveButton.setAttribute('aria-pressed', String(archive));
    liveButton.setAttribute('aria-pressed', String(!archive));
    source.replaceChildren(new Option('全部来源', ''));
    dataset = null;
    all = [];
    grid.replaceChildren();
    for (const item of [empty, more, details, refresh, spotlight]) item.hidden = true;
    toolbar.inert = nav.inert = true;
    results.textContent = '';
    scope.textContent = archive ? '正在整理示例片库…' : '正在读取最新发布、热门讨论和月度排行的第一页…';
    scope.setAttribute('role', 'status');
    try {
      const current = archive && cache ? cache : await Curation.load(mode, own.signal);
      if (own !== request) return;
      dataset = current;
      const complete = current.sources.length && current.sources.every(s => s.status === 'ok');
      if (archive && complete) cache = current;
      for (const s of current.sources) source.add(new Option(s.label, s.id));
      if ([...source.options].some(o => o.value === priorSource)) source.value = priorSource;
      const date = archive ? current.capturedOn || '' : new Date().toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit'});
      const missing = current.sources.filter(s => s.status !== 'ok');
      refresh.hidden = archive && !!complete;
      toolbar.inert = nav.inert = details.hidden = false;
      explanation.textContent = '作品按 UID 或完整署名归集。缺少身份或署名有冲突的作品不参与排名。播放和评论取当前来源内单部作品的最大已知值。';
      sourcesReport.textContent = current.sources.map(s => s.label + (s.count == null ? '未提供数量' : ' ' + s.count + ' 部')).join(' · ');
      const limit = restore ? Number(urlParams.get('shown')) : pageSize;
      function display(stats, lookup, count) {
        all = stats.creators;
        scope.textContent = [archive ? '示例片库' : '原站榜单首页', date,
          current.items.length + ' 部作品', all.length + ' 份档案', stats.excludedWorks + ' 部尚未归属', lookup,
          ...missing.map(s => s.label + ({missing:'缺少样本', error:'读取失败', empty:'未读到作品', partial:'部分样本缺失'}[s.status] || '未完整读取'))].filter(Boolean).join(' · ');
        showSpotlight();
        render(count);
      }
      const stats = Curation.creators(current.items);
      const resolve = !archive && stats.excludedWorks > 0 && !own.signal.aborted;
      display(stats, resolve ? '正在核对最多 8 部作品的公开详情…' : '', Number.isSafeInteger(limit) && limit >= pageSize ? limit : pageSize);
      if (resolve) {
        clearTimeout(deadline);
        deadline = setTimeout(() => own.abort(), 30000);
        try {
          const enriched = await Curation.resolveCreators(current.items, own.signal);
          if (own !== request) return;
          dataset = {...current, items:enriched.items};
          const message = [
            own.signal.aborted ? '核对超时' : '',
            enriched.reused ? '复用 '+enriched.reused+' 部已核实的作者资料' : '',
            enriched.attempted ? '通过公开详情补齐 '+enriched.resolved+' 部作品的作者（尝试 '+enriched.attempted+' 部）' : ''
          ].filter(Boolean).join(' · ');
          display(Curation.creators(dataset.items), message, Math.max(shown, pageSize));
        } catch {
          if (own !== request) return;
          display(stats, own.signal.aborted ? '作者详情核对超时' : '作者详情暂时无法核对', Math.max(shown, pageSize));
        }
      }
    } catch {
      if (own !== request) return;
      scope.textContent = '创作者资料暂时无法读取。';
      refresh.hidden = false;
    } finally {
      clearTimeout(deadline);
    }
  }
  load(urlParams.get('mode') === 'archive' ? 'archive' : 'live', true);
}

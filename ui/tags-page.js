function mountTagsPage({shell, node, button, videoCard}) {
  const style = node('link');
  style.rel = 'stylesheet';
  style.href = '/tags-page.css';

  const main = node('main', 'tag-page');
  const hero = node('header', 'tag-hero');
  const heroCount = node('p', 'tag-hero-count', '正在读取索引…');
  hero.append(node('h1', '', '标签'), heroCount);

  const body = node('div', 'tag-body');
  const indexRow = node('div', 'tag-index-row');
  const indexPanel = node('details', 'tag-index');
  const indexTitle = node('summary', '', '索引进度');
  const current = node('span', 'tag-index-summary');
  indexTitle.append(current);
  const indexNote = node('p', 'tag-index-note');
  const sourceList = node('ul', 'tag-sources');
  const indexAction = button('开始收录', controlIndex, 'tag-index-action');
  indexAction.disabled = true;
  const indexFeedback = node('p', 'tag-index-feedback');
  indexFeedback.setAttribute('role', 'status');
  indexPanel.append(indexTitle, indexNote, sourceList, indexAction);
  indexRow.append(indexPanel, indexFeedback);

  const library = node('section', 'tag-library');
  const libraryHead = node('div', 'tag-heading');
  const search = node('input', 'tag-search');
  search.type = 'search';
  search.placeholder = '查找标签';
  search.setAttribute('aria-label', '查找标签');
  const category = node('select','tag-category');
  category.setAttribute('aria-label','标签分类');
  category.add(new Option('全部分类',''));
  libraryHead.append(node('h2', '', '标签目录'), search, category);
  const groups = node('div', 'tag-groups');
  const notFound = node('p', 'tag-empty');
  const selection = node('div', 'tag-selection');
  library.append(libraryHead, selection, groups, notFound);

  const results = node('section', 'tag-results');
  const resultsHead = node('div', 'tag-heading'), heading = node('h2', '', '作品');
  heading.tabIndex = -1;
  const count = node('span', 'tag-count');
  count.setAttribute('role', 'status');
  resultsHead.append(heading, count, node('small', 'sub', '按最新上传排序'));
  const readError = node('div', 'tag-read-error');
  readError.setAttribute('role', 'status');
  const refresh = button('更新作品与标签', () => load(), 'tag-refresh');
  const grid = node('div', 'grid tag-grid');
  const pages = node('nav', 'tag-pager');
  pages.setAttribute('aria-label', '作品分页');
  results.append(resultsHead, readError, refresh, grid, pages);
  body.append(library, results, indexRow);
  main.append(hero, body);
  shell.append(style, main);

  const fmt = new Intl.NumberFormat('zh-CN');
  const knownCount = value => Number.isSafeInteger(value) && value >= 0;
  const time = new Intl.DateTimeFormat('zh-CN', {
    timeZone:'Asia/Shanghai', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit'
  });
  const normalize = s => s.normalize('NFKC').toLowerCase().trim();
  const states = {idle:'尚未开始', running:'收录中', paused:'已暂停', error:'收录中断', complete:'本轮已完成'};
  const sourceStates = {pending:'待读取', active:'读取中', complete:'已结束'};
  const indexActions = {
    idle:['start','开始收录'], paused:['start','继续收录'], error:['start','继续收录'],
    running:['pause','暂停收录'], complete:['refresh','更新索引']
  };
  const rescanHint = '重新扫描媒体目录和配置的片单。';
  let chosen, page, data, status, baseline, fetcher, progressRequest, timer, controlling = false;
  let statusVersion = 0, dataSelection, selectedGroup, drawnSearch, extraTags = 0;
  const compact = matchMedia('(max-width:600px)');
  const selectionKey = () => JSON.stringify([...chosen].sort());

  function fromUrl() {
    const params = new URLSearchParams(location.search);
    chosen = new Set(params.getAll('tag').filter(Boolean));
    selectedGroup = params.get('group') || '';
    search.value = params.get('q') || '';
    const rawPage = Number(params.get('page'));
    page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  }
  function saveUrl(push = false) {
    const url = new URL(location.href);
    for (const key of ['tag', 'q', 'sort', 'page', 'group']) url.searchParams.delete(key);
    for (const id of chosen) url.searchParams.append('tag', id);
    if (search.value.trim()) url.searchParams.set('q', search.value.trim());
    if (selectedGroup) url.searchParams.set('group', selectedGroup);
    if (page > 1) url.searchParams.set('page', page);
    if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](history.state, '', url);
  }
  function toggleTag(id) {
    if (!chosen.has(id) && chosen.size >= 12) return;
    if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
    page = 1;
    saveUrl(true);
    load();
  }
  function clearTags() {
    chosen.clear(); page = 1; saveUrl(true); load();
  }
  function tagButton(tag, sameSelection) {
    const selected = chosen.has(tag.id);
    const useMatch = sameSelection && knownCount(tag.matchCount);
    const count = useMatch ? tag.matchCount : tag.count;
    const b = button('', () => toggleTag(tag.id), 'tag-chip');
    b.dataset.tagId = tag.id;
    b.setAttribute('aria-pressed', String(selected));
    b.setAttribute('aria-label', tag.label);
    b.disabled = !selected && (chosen.size >= 12 || useMatch && count === 0);
    b.title = !knownCount(count) ? tag.label : useMatch ? '同时匹配此标签与已选条件的作品有 '+fmt.format(count)+' 部' :
      '索引内共有 '+fmt.format(count)+' 部作品';
    if (!selected && chosen.size >= 12) b.title += ' · 最多同时选择 12 个标签';
    b.setAttribute('aria-description', b.title);
    b.append(node('span', '', tag.label));
    if (knownCount(count)) b.append(node('small', '', fmt.format(count)));
    return b;
  }
  function drawTags() {
    drawnSearch = search.value;
    const focused = shell.activeElement;
    const focusId = focused?.dataset?.tagId;
    const sameSelection = chosen.size > 0 && dataSelection === selectionKey();
    groups.replaceChildren();
    selection.replaceChildren();
    if (chosen.size) {
      selection.append(node('span', '', '同时包含'));
      for (const id of chosen) {
        const label = data?.tags.find(tag => tag.id === id)?.label || id;
        const b = button(label+' ×', () => toggleTag(id), 'tag-selected');
        b.dataset.tagId = id;
        b.setAttribute('aria-label','移除标签 '+label);
        selection.append(b);
      }
      selection.append(button('清除筛选', clearTags, 'tag-clear'));
      if (chosen.size >= 12) selection.append(node('small', '', '最多同时选择 12 项'));
      if (sameSelection) selection.append(button('查看 '+fmt.format(data.total)+' 部作品', focusResults, 'tag-jump'));
    }
    selection.hidden = !chosen.size;
    if (!data) { notFound.hidden = true; return; }
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    const matches = data.tags.filter(tag => {
      if (selectedGroup && (tag.group || '其他标签') !== selectedGroup) return false;
      const text = normalize(tag.label + ' ' + tag.group + ' ' + tag.id);
      return words.every(word => text.includes(word));
    }).sort((a,b)=>b.count-a.count || a.label.localeCompare(b.label,'zh-CN'));
    const chips = node('div','tag-chips');
    const limit = (compact.matches ? 8 : 16) + extraTags;
    chips.append(...matches.slice(0,limit).map(tag=>tagButton(tag,sameSelection)));
    if (matches.length > limit) chips.append(button('更多标签（'+(matches.length-limit)+'）', () => {
      extraTags += 24; drawTags();
      groups.querySelectorAll('.tag-chip')[limit]?.focus({preventScroll:true});
    },'tag-expand'));
    if (extraTags) chips.append(button('收起标签', () => {
      extraTags = 0; drawTags(); (groups.querySelector('.tag-expand') || category).focus({preventScroll:true});
    },'tag-expand'));
    groups.append(chips);
    notFound.hidden = matches.length > 0;
    notFound.textContent = search.value.trim() || selectedGroup ? '没有找到匹配的标签。' : '索引内暂时没有可浏览的标签。';
    if (!matches.length && (search.value.trim() || selectedGroup)) notFound.append(button('清除查找', () => {
      search.value = ''; selectedGroup = category.value = ''; extraTags = 0; saveUrl(); drawTags(); search.focus();
    }, 'tag-clear'));
    if (focusId) {
      const region = focused.classList.contains('tag-selected') ? selection : groups;
      const match = [...region.querySelectorAll('[data-tag-id]')].find(b=>b.dataset.tagId===focusId);
      (match || selection.querySelector('.tag-selected') || search).focus({preventScroll:true});
    } else if (focused?.classList.contains('tag-clear') && !focused.isConnected) {
      search.focus({preventScroll:true});
    }
  }
  function showStatus(next) {
    status = next;
    const state = next.state;
    const progress = [states[state] || '状态待确认'];
    if (knownCount(next.scannedPages)) progress.push('已读 '+fmt.format(next.scannedPages)+' 页');
    if (Number.isFinite(next.updatedAt) && next.updatedAt > 0) progress.push(time.format(next.updatedAt)+' 更新');
    current.textContent = progress.join(' · ');
    const coverage = [];
    if (knownCount(next.liveWorks)) coverage.push('实时列表收录 '+fmt.format(next.liveWorks)+' 部');
    if (knownCount(next.archiveWorks)) coverage.push('仅有示例片库 '+fmt.format(next.archiveWorks)+' 部');
    if (knownCount(next.estimatedTotal)) coverage.push('片库目录显示约 '+fmt.format(next.estimatedTotal)+' 部');
    if (next.category && knownCount(next.nextPage)) coverage.push('下一页为'+next.category+'第 '+fmt.format(next.nextPage)+' 页');
    indexNote.textContent = coverage.join(' · ');
    if (next.message && state !== 'running') indexNote.append(document.createTextNode('　'+next.message));
    if (state === 'complete') indexNote.append(document.createTextNode('　'+rescanHint));
    sourceList.replaceChildren();
    for (const src of next.sources || []) {
      const sourceState = sourceStates[src.status] || '';
      const parts = [src.label, knownCount(src.pages) ? '已读 '+fmt.format(src.pages)+' 页' : '',
        src.message || sourceState].filter(Boolean);
      sourceList.append(node('li', '', parts.join(' · ')));
    }
    heroCount.textContent = [knownCount(next.totalWorks) ? fmt.format(next.totalWorks)+' 部作品已收录' : '',
      data ? fmt.format(data.tags.length)+' 个标签' : ''].filter(Boolean).join('　/　');
    const action = indexActions[state];
    indexAction.textContent = action?.[1] || '状态待确认';
    indexAction.title = state === 'complete' ? rescanHint : '';
    indexAction.disabled = controlling || !action;
    refresh.hidden = !baseline || next.updatedAt === baseline.updatedAt && next.totalWorks === baseline.totalWorks;
  }
  function focusResults() {
    heading.focus({preventScroll:true});
    results.scrollIntoView({block:'start'});
  }
  function pageTo(next) {
    page = next; saveUrl(true); load(); focusResults();
  }
  function drawResults() {
    const focused = grid.contains(shell.activeElement) ? shell.activeElement : null;
    const workKey = focused?.closest('.card')?.dataset.key, tagId = focused?.dataset.resultTag;
    grid.replaceChildren();
    for (const item of data.items) {
      const card = videoCard(item, {archived:!!item.archived}).element;
      if (item.tags?.length) {
        const labels = node('div', 'tag-work-labels');
        for (const t of item.tags) {
          const b = button(t.label, () => toggleTag(t.id), 'tag-work-label');
          b.dataset.resultTag = t.id;
          b.disabled = !chosen.has(t.id) && chosen.size >= 12;
          b.setAttribute('aria-pressed', String(chosen.has(t.id)));
          b.title = ({source:'原站标签',title:'依据作品标题归纳',metadata:'依据作品资料归纳'}[t.origin] || '作品标签');
          labels.append(b);
        }
        card.append(labels);
      }
      grid.append(card);
    }
    count.textContent = fmt.format(data.total)+' 部'+(chosen.size ? '匹配' : '已收录');
    if (!data.items.length) {
      const empty = node('div', 'tag-empty', chosen.size ? '没有作品同时包含所选标签。' : '索引内暂时没有作品。');
      if (chosen.size > 1) {
        const last = [...chosen].at(-1), label = data.tags.find(tag=>tag.id===last)?.label || last;
        empty.append(button('移除「'+label+'」', () => toggleTag(last),'tag-clear'));
      }
      if (chosen.size) empty.append(button('查看全部作品', clearTags, 'tag-clear'));
      else empty.append(button('查看索引进度', () => {
        indexPanel.open = true; indexTitle.focus(); indexPanel.scrollIntoView({block:'start'});
      },'tag-clear'));
      grid.append(empty);
    }
    if (focused) {
      const work = [...grid.querySelectorAll('.card')].find(card=>card.dataset.key===workKey);
      const next = work && [...work.querySelectorAll('.tag-work-label')].find(b=>b.dataset.resultTag===tagId);
      (next || heading).focus({preventScroll:true});
    }
    pages.replaceChildren();
    const last = Math.ceil(data.total / data.pageSize);
    pages.hidden = last < 2;
    if (last < 2) return;
    const prev = button('上一页', () => pageTo(page-1)), next = button('下一页', () => pageTo(page+1));
    prev.disabled = page <= 1; next.disabled = page >= last;
    pages.append(prev, node('span', '', '第 '+page+' / '+last+' 页'), next);
  }

  function stopPolling() {
    clearTimeout(timer); progressRequest?.abort(); progressRequest = null;
  }
  function schedulePoll() {
    clearTimeout(timer);
    if (!document.hidden && status?.state === 'running' && !controlling) timer = setTimeout(pollStatus, 5000);
  }
  async function pollStatus() {
    if (controlling) return;
    progressRequest?.abort();
    const request = new AbortController(), version = statusVersion;
    progressRequest = request;
    try {
      const response = await fetch('/api/tags/status', {signal:request.signal});
      if (!response.ok) throw Error();
      const next = await response.json();
      if (request.signal.aborted || version !== statusVersion) return;
      indexFeedback.textContent = '';
      showStatus(next);
      if ((!data?.tags.length && next.totalWorks > 0 || next.state === 'complete') && !refresh.hidden) load();
    } catch {
      if (!request.signal.aborted && version === statusVersion) indexFeedback.textContent = '索引进度暂时无法更新。';
    } finally { if (!request.signal.aborted && version === statusVersion) schedulePoll(); }
  }
  async function controlIndex() {
    if (controlling || !status) return;
    controlling = true; statusVersion++; stopPolling(); indexAction.disabled = true;
    const [action] = indexActions[status.state];
    try {
      const response = await fetch('/api/tags/index', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action}), signal:AbortSignal.timeout(20000)});
      const payload = await response.json();
      if (!response.ok) throw Error(payload.error || '索引操作失败');
      showStatus(payload); indexFeedback.textContent = ''; await load();
    } catch (error) {
      indexFeedback.textContent = error.name === 'TimeoutError' ? '操作响应超时，请刷新进度。' : error.message;
      if (status) showStatus(status);
    } finally {
      controlling = false;
      if (status) showStatus(status);
      schedulePoll();
    }
  }
  async function load() {
    fetcher?.abort(); stopPolling();
    const request = new AbortController(), version = ++statusVersion;
    const requestedSelection = selectionKey();
    fetcher = request;
    const timeout = setTimeout(() => request.abort('timeout'), 20000);
    results.setAttribute('aria-busy','true');
    refresh.hidden = true; readError.replaceChildren(); pages.hidden = true;
    count.textContent = data ? '正在更新，当前显示上次结果…' : '正在查找…'; drawTags();
    try {
      const params = new URLSearchParams({page:String(page)});
      for (const id of chosen) params.append('tag',id);
      const response = await fetch('/api/tags?'+params, {signal:request.signal});
      const payload = await response.json();
      if (!response.ok) throw Error(payload.error || '读取作品失败');
      if (fetcher !== request || request.signal.aborted) return;
      data = payload; dataSelection = requestedSelection; page = data.page; baseline = data.status;
      const categories = new Set(data.tags.map(tag=>tag.group || '其他标签'));
      category.replaceChildren(new Option('全部分类',''), ...[...categories].map(name=>new Option(name,name)));
      selectedGroup = categories.has(selectedGroup) ? selectedGroup : '';
      category.value = selectedGroup;
      saveUrl(); drawTags(); drawResults();
      if (version === statusVersion) showStatus(baseline);
    } catch (error) {
      if (fetcher !== request || request.signal.aborted && request.signal.reason !== 'timeout') return;
      count.textContent = data ? '更新失败，当前显示上次结果' : '读取失败';
      readError.append(node('span','',request.signal.aborted ? '索引响应超时。' : error.message),button('重试', () => load()));
      if (!status) heroCount.textContent = '索引暂时无法读取';
    } finally {
      clearTimeout(timeout);
      if (fetcher === request) { results.setAttribute('aria-busy','false'); schedulePoll(); }
    }
  }
  const updateDirectory = () => { extraTags = 0; saveUrl(); drawTags(); };
  function changeSearch() { if (search.value !== drawnSearch) updateDirectory(); }
  search.oninput = event => { if (!event.isComposing) changeSearch(); };
  search.addEventListener('compositionend',changeSearch);
  search.onkeydown = event => {
    if (event.key === 'Escape' && !event.isComposing && search.value) {
      event.preventDefault(); search.value = ''; updateDirectory();
    }
  };
  category.onchange = () => { selectedGroup = category.value; updateDirectory(); };
  compact.addEventListener('change', drawTags);
  indexPanel.addEventListener('toggle', () => { if (indexPanel.open && status && !controlling) pollStatus(); });
  window.addEventListener('popstate', () => { fromUrl(); extraTags = 0; load(); });
  window.addEventListener('pagehide', () => { stopPolling(); fetcher?.abort(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { fromUrl(); load(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPolling(); else if (status) pollStatus();
  });
  fromUrl(); load();
}

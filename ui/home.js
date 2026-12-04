// The home page ranks only works that are present in the selected sample.
function mountCuratedHome({shell, node, button, link, channels, setArtwork, videoCard, authorAddress, snapshot}) {
  const stylesheet = node('link');
  stylesheet.rel = 'stylesheet'; stylesheet.href = '/home.css';
  const params = new URLSearchParams(location.search);
  const periods = [['today','当天'],['week','近 7 天'],['month','近 30 天']];
  let period = periods.some(([id])=>id === params.get('period')) ? params.get('period') : 'week';
  let metric = params.get('metric') === 'favorites' ? 'favorites' : 'discussion';
  let expanded = Boolean(history.state?.homeExpanded);
  const initialMode = snapshot || params.get('mode') === 'archive' ? 'archive' : 'live';
  let activeData, activeMode, asOf, current, retryMode = initialMode;
  const date = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric'});
  const format = n => n.toLocaleString('zh-CN');
  const cards = new Map();

  function remember(key, value) {
    const url = new URL(location.href);
    if (value) url.searchParams.set(key,value); else url.searchParams.delete(key);
    history.replaceState({...history.state,homeExpanded:expanded},'',url);
  }
  function creatorURL(creator) {
    return authorAddress({key:creator.featured.key, authorUid:creator.uid, author:creator.name});
  }

  const main = node('main','curated-home');
  const hero = node('header','home-hero');
  const intro = node('div','home-intro');
  const heading = node('h1');
  heading.append(node('span','','创作者'),node('span','','放映室'));
  const scope = node('p','home-scope','浏览自己的片库，发现作品与创作者。');
  const actions = node('div','home-actions');
  const discover = link('进入选片台',initialMode === 'live' ? '/discover?mode=live' : '/discover','home-discover');
  const latest = channels.find(channel=>channel.query.category==='mr' && !channel.query.ying);
  const browse = link('看最新发布',latest.url,'home-browse');
  actions.append(browse,discover); intro.append(heading,scope,actions);
  const photo = node('img','home-art');
  photo.alt = ''; photo.fetchPriority = 'high'; setArtwork(photo,'screening-room.webp');
  const credit = link('', 'https://unsplash.com/photos/JQ1wQMMPajo','photo-credit');
  credit.target='_blank'; credit.rel='noopener noreferrer';
  const portrait=matchMedia('(max-width: 760px) and (orientation: portrait)');
  function creditPhoto() {
    credit.textContent='摄影 · '+(portrait.matches?'Tyler Zhang':'Andy Arbeit')+' ↗';
    credit.href='https://unsplash.com/photos/'+(portrait.matches?'zYUn7uvbmGQ':'JQ1wQMMPajo');
  }
  portrait.addEventListener('change',creditPhoto); creditPhoto();
  hero.append(photo,intro,credit);

  const hub = node('section','home-hub');
  hub.setAttribute('aria-label','片库浏览');
  const nav = node('div','home-hub-nav'), tablist = node('div','home-tabs');
  tablist.setAttribute('role','tablist'); tablist.setAttribute('aria-label','浏览内容');
  const names = [['works','作品精选'],['creators','热门创作者'],['channels','浏览榜单']];
  const tabs = new Map(), panels = new Map();
  for (const [id,label] of names) {
    const tab = button(label,()=>selectView(id,true),'home-tab');
    tab.id = 'home-tab-'+id; tab.setAttribute('role','tab'); tab.setAttribute('aria-controls','home-'+id);
    const panel = node('div','home-panel');
    panel.id='home-'+id; panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',tab.id);
    tabs.set(id,tab); panels.set(id,panel); tablist.append(tab);
    tab.addEventListener('keydown',event=>{
      const at = names.findIndex(([key])=>key===id);
      const count=names.length;
      const index = {ArrowLeft:(at+count-1)%count,ArrowRight:(at+1)%count,Home:0,End:count-1}[event.key];
      if(index === undefined) return;
      event.preventDefault();
      const [target] = names[index];
      selectView(target,true); tabs.get(target).focus();
    });
  }
  const source = node('select','home-source');
  source.setAttribute('aria-label','首页数据来源');
  source.add(new Option('我的片库','live')); source.add(new Option('示例片库','archive'));
  source.value = initialMode;
  source.onchange = () => {
    const mode = source.value;
    if(snapshot && mode === 'live') {
      const url = new URL(location.href);
      url.searchParams.delete('snapshot'); url.searchParams.set('mode','live');
      location.assign(url);
      return;
    }
    load(mode,true);
  };
  const feedback = node('div','home-feedback');
  const status = node('span','home-status'); status.setAttribute('role','status');
  const refresh = button('刷新',()=>load(retryMode,true),'home-retry');
  feedback.append(status,refresh);
  nav.append(tablist,source);
  hub.append(nav,...panels.values());
  main.append(hero,hub); shell.append(stylesheet,main);

  function selectView(view, persist) {
    if(!tabs.has(view)) view='works';
    for (const [id,tab] of tabs) {
      const selected = id === view;
      tab.setAttribute('aria-selected',String(selected)); tab.tabIndex=selected?0:-1;
      panels.get(id).hidden=!selected;
    }
    source.hidden = feedback.hidden = view==='channels';
    if(view==='works') tools.append(feedback);
    if(view==='creators') creatorHead.after(feedback);
    if(persist) remember('view',view==='works' ? null : view);
  }

  const channelGrid = node('div','channel-grid');
  for (const {name, art, url} of channels) {
    const tile = link('',url,'channel-tile'), image=node('img');
    image.alt=''; image.loading='lazy'; image.decoding='async'; setArtwork(image,art);
    tile.append(image,node('span','',name)); channelGrid.append(tile);
  }
  panels.get('channels').append(channelGrid);

  const shelf = panels.get('works'); shelf.classList.add('home-shelf');
  const tools = node('div','home-shelf-filters'), switcher=node('div','home-controls');
  switcher.setAttribute('role','group'); switcher.setAttribute('aria-label','作品排序');
  for(const [value,label] of [['discussion','讨论最多'],['favorites','收藏最多']]) {
    const control=button(label,()=>{
      if(metric===value) return;
      metric=value; expanded=false; remember('metric',value); drawShelf();
    });
    control.value=value; switcher.append(control);
  }
  const range=node('select','home-period');
  range.setAttribute('aria-label','作品发布时间');
  for(const [value,label] of periods) range.add(new Option(label,value));
  range.value=period;
  range.onchange=()=>{
    period=range.value; expanded=false; remember('period',period); drawShelf();
  };
  const caption=node('p','home-caption'); caption.setAttribute('role','status');
  const periodLabel=node('label','home-period-label','发布时间');
  periodLabel.append(range); tools.append(switcher,periodLabel);
  const grid=node('div','grid');
  const placeholders=Array.from({length:4},()=>{
    const tile=node('div','home-card-placeholder');
    tile.setAttribute('aria-hidden','true');
    return tile;
  });
  const all=button('',()=>{
    expanded=!expanded; remember('period',period); drawShelf();
    if(!expanded) tools.scrollIntoView({block:'nearest'});
  },'home-more');
  all.hidden=true;
  shelf.append(tools,caption,grid,all);

  function drawShelf() {
    for(const control of switcher.children) control.setAttribute('aria-pressed',String(control.value===metric));
    if(!activeData) return;
    const {items,eligible,unknown}=Curation.periodSelections(activeData.items,{sort:metric,period,asOf,limit:expanded ? activeData.items.length : 8});
    if(!items.length && activeData.items.length && !eligible){
      const latestItems=Curation.newestFirst([...activeData.items]);
      for(const item of latestItems.slice(0,expanded?latestItems.length:8)){
        if(!cards.has(item.key))cards.set(item.key,videoCard(item,{homeShelf:true}));
      }
      grid.replaceChildren(...latestItems.slice(0,expanded?latestItems.length:8).map(i=>cards.get(i.key).element));
      caption.textContent='当前时段缺少排行数据，按发布时间展示片库作品。';
      all.hidden=true;return;
    }
    const anchor=typeof asOf==='number' ? asOf : Date.parse(asOf+'T12:00:00+08:00');
    const start=anchor-({today:0,week:6,month:29}[period])*86400000;
    const dates=start===anchor ? date.format(anchor) : date.format(start)+'至'+date.format(anchor);
    caption.textContent=dates+'发布 · '+eligible+' 部作品';
    caption.title='北京时间，按采集时累计'+(metric==='discussion'?'评论':'收藏')+'数排序。'+(unknown?'另有 '+unknown+' 部无法确定发布时间。':'');
    all.hidden=eligible<=8; all.setAttribute('aria-expanded',String(expanded));
    all.textContent=expanded?'收起作品':'显示其余 '+(eligible-items.length)+' 部';
    if(!items.length) {
      browse.textContent='看最新发布'; browse.href=latest.url;
      browse.removeAttribute('aria-label'); browse.removeAttribute('title');
      const empty=node('div','home-empty');
      const pending=activeData.sources.some(part=>part.status==='pending');
      empty.append(node('p','',pending?'首批结果中暂无符合条件的作品，仍在读取其余榜单。':'这个时段暂无排行数据，可从上方「看最新发布」浏览片库。'));
      if(period!=='month') empty.append(button('查看近 30 天',()=>{
        range.value='month';range.onchange();range.focus();
      }));
      empty.append(link('去选片台',discover.href));
      grid.replaceChildren(empty);
      return;
    }
    const visible=new Set(items.map(item=>item.key));
    for(const child of [...grid.children]) if(!visible.has(child.dataset.key)) child.remove();
    items.forEach((item,index)=>{
      if(!cards.has(item.key)) cards.set(item.key,videoCard(item,{archived:activeMode==='archive',homeShelf:true}));
      const element=cards.get(item.key).element;
      if(grid.children[index]!==element) grid.insertBefore(element,grid.children[index]||null);
    });
    const first=items[0], archived=activeMode==='archive';
    browse.textContent=archived?'查看首部':'看第一部';
    browse.href=cards.get(first.key).element.querySelector('.cover').href;
    browse.title=(archived?'查看示例片库首部作品的实时详情':'观看当前精选首部作品')+'《'+first.title+'》';
    browse.setAttribute('aria-label',browse.title);
  }

  const creators=panels.get('creators');
  const creatorHead=node('div','home-creator-head'), creatorCaption=node('p','home-caption');
  const gallery=link('全部创作者 →','/creators');
  creatorHead.append(creatorCaption,gallery);
  const people=node('ol','home-people'), noPeople=node('p','home-empty','当前样本缺少可用于排名的作者资料。');
  noPeople.hidden=true; creators.append(creatorHead,people,noPeople);

  function drawCreators() {
    const coverage=Curation.creators(activeData.items,'popular');
    const popular=coverage.creators.slice(0,4);
    const attributed=coverage.totalWorks-coverage.excludedWorks;
    scope.replaceChildren(node('span','',format(activeData.items.length)+' 部作品'));
    if(coverage.creators.length) scope.append(node('span','',format(coverage.creators.length)+' 位创作者'));
    creatorCaption.textContent=attributed+' 部已归属作品。';
    gallery.href='/creators?mode='+activeMode+'&sort=popular';
    people.replaceChildren(...popular.map((person,index)=>{
      const row=node('li'),item=link('',creatorURL(person)),body=node('div');
      body.append(node('strong','',person.name),node('small','',Number.isFinite(person.peakViews)?format(person.peakViews)+' 次播放':person.workCount+' 部作品'));
      item.append(node('span','home-position',String(index+1).padStart(2,'0')),body);row.append(item);
      return row;
    }));
    noPeople.hidden=popular.length>0;
  }

  function setStatus(message,warning=false) {
    status.textContent=message;
    feedback.classList.toggle('home-warning',warning);
  }
  async function load(mode, persist=false) {
    current?.abort();
    const controller=new AbortController();
    current=controller; retryMode=mode; source.value=mode;
    refresh.disabled=true; refresh.textContent='刷新'; hub.setAttribute('aria-busy','true');
    const loadingLabel=mode==='live'?'我的片库':'示例片库';
    const priorLabel=activeMode==='live'?'我的片库':'示例片库';
    setStatus('正在读取'+loadingLabel+(activeData && activeMode!==mode?'，当前显示'+priorLabel+'。':'…'));
    const coldStart=!activeData;
    if(coldStart) grid.replaceChildren(...placeholders);
    const deadline=setTimeout(()=>controller.abort(),32000);
    try {
      function showData(data) {
        if(activeMode!==mode) {cards.clear();grid.replaceChildren();}
        activeData=data; activeMode=mode; asOf=mode==='archive'?data.capturedOn:Date.now();
        discover.href=mode==='live'?'/discover?mode=live':'/discover';
        for(const item of data.items) cards.get(item.key)?.update(item);
        drawShelf(); drawCreators();
      }
      const data=await Curation.load(mode,controller.signal,batch=>{
        // Keep a usable selection in place during refresh. On a cold visit the first
        // catalog with works can be browsed immediately while other sources finish.
        if(current!==controller || !coldStart || !batch.items.length) return;
        showData(batch);
        hub.setAttribute('aria-busy','false');
        setStatus('已显示首批作品，其余榜单加载中…');
      });
      if(current!==controller) return;
      
      showData(data);
      if(persist) remember('mode',mode==='archive' ? 'archive' : null);
      const partial=data.sources.some(part=>part.status && part.status!=='ok');
      const stamp=mode==='archive'?'采集于 '+data.capturedOn:new Date(asOf).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+' 更新';
      setStatus(stamp+(partial?' · 部分来源暂不可用':''),partial);
      hub.setAttribute('aria-busy','false'); refresh.disabled=false;
      if(mode==='live' && Curation.creators(data.items).excludedWorks) {
        const result=await Curation.resolveCreators(data.items,controller.signal);
        if(current!==controller) return;
        activeData={...data,items:result.items};
        for(const item of result.items) cards.get(item.key)?.update(item);
        drawCreators();
      }
    } catch {
      if(current!==controller) return;
      if(mode==='live' && !activeData) {
        const fallback=load('archive');
        const fallbackRequest=current;
        await fallback;
        if(current===fallbackRequest && activeMode==='archive') {
          retryMode='live'; refresh.textContent='重试我的片库';
          setStatus('我的片库暂不可用，现显示 '+activeData.capturedOn+' 的示例片库。',true);
        }
      } else {
        if(activeMode) source.value=activeMode;
        if(!activeData) grid.replaceChildren();
        refresh.textContent='重试';
        setStatus('读取失败。'+(activeData?'仍显示上次读取的'+(activeMode==='archive'?'示例片库。':'我的片库。'):'可切换来源或重试。'),true);
      }
    } finally {
      clearTimeout(deadline);
      if(current===controller){refresh.disabled=false;hub.setAttribute('aria-busy','false')}
    }
  }
  selectView(params.get('view'),false); drawShelf();
  load(initialMode);
}

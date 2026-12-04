function mountXFeed({shell,node,link,button,searchPage=false}){
  // Native video elements inherit the page policy. Match XPINK's media links.
  const referrer=document.createElement('meta');
  referrer.name='referrer';referrer.content='no-referrer';document.head.append(referrer);
  const css=node('link');css.rel='stylesheet';css.href='/x-feed.css';
  const main=node('main','x-feed');
  const heading=node('header','x-head'), nav=node('nav','x-jumps');
  nav.setAttribute('aria-label','X 页面导航');
  nav.append(searchPage?link('X 精选','/x'):link('X 搜索','/x-search'));
  heading.append(node('h1','',searchPage?'X 搜索':'X 精选'),nav);main.append(heading);
  function external(label,url){
    const a=link(label,url);a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  function section(id,title,source,url){
    const section=node('section','x-section'), head=node('div','x-section-head');
    section.id=id;const h=node('h2','',title);h.tabIndex=-1;
    const jump=link(title,'#'+id);
    jump.addEventListener('click',()=>{section.scrollIntoView({block:'start'});h.focus({preventScroll:true})});
    nav.append(jump);head.append(h,external(source+' ↗',url));section.append(head);main.append(section);
    const tools=node('div','x-tools'), status=node('p','x-status');
    status.setAttribute('role','status');section.append(tools,status);
    return {section,tools,status};
  }
  const saved=new Map(), pendingSaves=new Set();
  let favoritesReady=false, favoritesError='', favoriteVersion=0;
  let onSavedChange;
  let playing=null;
  const stamp=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  function freshness(data){
    return (data.backup?'备用归档 · ':'')+(data.stale?'来源暂不可用，显示缓存 · ':'读取于 ')+stamp.format(data.fetchedAt*1000);
  }
  async function get(url,signal,body){
    const options={signal};
    if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await fetch(url,options);
    const data=await response.json();
    if(!response.ok)throw Object.assign(Error(data.error||'读取失败'),{status:response.status});
    return data;
  }
  function image(src){
    const img=node('img');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
    img.onerror=()=>img.remove();img.src=src;return img;
  }
  function updateSave(btn){
    const id=btn.dataset.xSave, on=saved.has(id);
    btn.disabled=pendingSaves.has(id);
    btn.textContent=on?'已收藏':'收藏';
    btn.setAttribute('aria-pressed',String(on));
    btn.setAttribute('aria-label',(on?'取消收藏':'收藏')+' '+btn.dataset.title);
  }
  function syncSaves(){
    main.querySelectorAll('[data-x-save]').forEach(updateSave);
    onSavedChange?.();
  }
  async function fetchSaved(){
    const version=++favoriteVersion;
    try{
      const data=await get('/api/x/favorites');
      if(version!==favoriteVersion)return;
      saved.clear();for(const item of [...data.items].reverse())saved.set(item.id,item);
      favoritesReady=true;favoritesError='';
    }catch{
      if(version!==favoriteVersion)return;
      favoritesReady=false;favoritesError='暂时无法读取 X 视频收藏。';
    }
    syncSaves();
  }
  function saveButton(item,note){
    const btn=button('',async()=>{
      if(pendingSaves.has(item.id))return;
      pendingSaves.add(item.id);updateSave(btn);
      let changed=false;
      try{
        if(!favoritesReady)await fetchSaved();
        if(!favoritesReady)throw Error(favoritesError||'请稍后重试。');
        const save=!saved.has(item.id);
        await get('/api/x/favorites',undefined,{id:item.id,save,card:save?item:undefined});
        favoriteVersion++;
        if(save)saved.set(item.id,item);else saved.delete(item.id);
        changed=true;note.hidden=true;
        try{localStorage.setItem('ying-x-saved-at',Date.now().toString())}catch{}
      }catch(error){note.textContent=error.message;note.hidden=false}
      finally{
        pendingSaves.delete(item.id);
        if(changed)syncSaves();else updateSave(btn);
      }
    },'x-save');
    btn.dataset.xSave=item.id;btn.dataset.title=item.title;updateSave(btn);return btn;
  }
  window.addEventListener('storage',e=>{if(e.key==='ying-x-saved-at')fetchSaved()});
  window.addEventListener('pageshow',e=>{if(e.persisted)fetchSaved()});

  function openPlayer(item,trigger){
    playing?.();
    const dialog=node('dialog','x-player'), player=node('video'), bar=node('div','x-player-bar');
    const close=button('关闭',()=>dialog.close(),'x-close'), title=node('strong','',item.title);
    dialog.setAttribute('aria-label','播放 '+item.title);close.autofocus=true;
    bar.append(close,title);player.controls=true;player.playsInline=true;
    if(item.thumbnail)player.poster=item.thumbnail;
    const error=node('p','x-play-error','暂时无法播放。');error.append(external('打开来源视频 ↗',item.video));error.hidden=true;
    dialog.append(bar,player,error);main.append(dialog);
    const rect=trigger.getBoundingClientRect();
    const scroll=document.documentElement.style.overflow;
    let stopped=false;
    function stop(){
      if(stopped)return;stopped=true;
      player.pause();player.removeAttribute('src');player.load();
      if(dialog.open)dialog.close();
      dialog.remove();document.documentElement.style.overflow=scroll;
      if(playing===stop)playing=null;
      if(trigger.isConnected)trigger.focus({preventScroll:true});
    }
    playing=stop;dialog.addEventListener('close',stop,{once:true});
    dialog.addEventListener('click',e=>{
      if(e.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    });
    const setRatio=(w,h)=>{if(w>0&&h>0)dialog.style.setProperty('--x-ratio',String(w/h))};
    const cover=trigger.querySelector('img');
    if(cover)setRatio(cover.naturalWidth,cover.naturalHeight);
    player.addEventListener('loadedmetadata',()=>setRatio(player.videoWidth,player.videoHeight));
    player.addEventListener('error',()=>{if(!stopped)error.hidden=false});
    document.documentElement.style.overflow='hidden';dialog.showModal();
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const end=dialog.getBoundingClientRect(), dx=rect.left+rect.width/2-end.left-end.width/2;
      const dy=rect.top+rect.height/2-end.top-end.height/2;
      dialog.animate([{transform:'translate('+dx+'px,'+dy+'px) scale('+Math.min(.85,rect.width/end.width)+')',opacity:.4},
        {transform:'none',opacity:1}],{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'});
    }
    player.src=item.video;
    player.play().catch(e=>{if(!stopped&&e.name==='NotSupportedError')error.hidden=false});
  }
  function videoCard(item){
    const card=node('article','x-video'), frame=node('div','x-frame');
    const play=button('▶ 播放',()=>openPlayer(item,play),'x-play');
    play.setAttribute('aria-label','播放 '+item.title);
    if(item.thumbnail)play.prepend(image(item.thumbnail));
    if(item.duration>0){
      const seconds=Math.floor(item.duration/1000);
      frame.append(node('span','x-duration',Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')));
    }
    frame.prepend(play);
    const info=node('div','x-card-links');
    if(item.rank!=null)info.append(node('span','','第 '+item.rank+' 位'));
    if(item.views!=null)info.append(node('span','',compact.format(item.views)+' 次查看'));
    info.append(external('来源播放 ↗',item.video));
    if(item.post)info.append(external('X 原帖 ↗',item.post));
    const note=node('p','x-status');note.hidden=true;
    info.prepend(saveButton(item,note));
    card.append(frame,node('h3','',item.title),info,note);
    return card;
  }
  const compact=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
  if(searchPage){
    shell.append(css,main);
    mountXSearch({main,node,button,get,videoCard});
    fetchSaved();
    return;
  }
  const resolver=node('section','x-resolver');
  const fieldLabel=node('label','','从 X 帖子获取图片和视频');
  const form=node('form','x-resolve-form'), address=node('input'), submit=node('button','','解析');
  address.id='x-post-url';address.type='url';address.required=true;address.autocomplete='off';
  address.placeholder='粘贴 X 帖子链接';fieldLabel.htmlFor=address.id;submit.type='submit';
  const resolveStatus=node('p','x-status'), results=node('div','x-video-grid');
  resolveStatus.setAttribute('role','status');form.append(address,submit);
  resolver.append(fieldLabel,form,resolveStatus,results);main.append(resolver);

  const pink='https://xpink-video.com';
  const periods={rising:['最新','/zh-cn/ranking/rising/'],day:['24 小时','/zh-cn/'],
    threeDays:['3 天','/zh-cn/ranking/3days/'],week:['一周','/zh-cn/ranking/week/'],
    month:['一个月','/zh-cn/ranking/month/'],videos:['视频列表','/zh-cn/videos/']};
  const videos=section('videos','热门视频','XPINK',pink+periods.rising[1]);
  const directory=section('creators','精选博主','女菩萨','https://nv-pu-sa.pages.dev/');
  const grid=node('div','x-video-grid'), people=node('div','x-people-grid');
  const next=button('更多视频',()=>loadRank(true),'x-more');
  const retryRank=button('重试榜单',()=>savedMode()?fetchSaved():loadRank(failedMore),'x-more');
  videos.section.append(grid,next,retryRank);
  let period='rising',page=0,revision='',request,failedMore=false;
  const shown=new Set();
  const savedMode=()=>period==='saved';
  onSavedChange=()=>{if(savedMode())showSaved()};
  let resolveRequest;
  async function resolve(){
    resolveRequest?.abort();
    const own=new AbortController();resolveRequest=own;
    results.replaceChildren();
    const value=address.value.trim();
    if(!value){resolveStatus.textContent='';return}
    submit.disabled=true;resolveStatus.textContent='正在获取帖子媒体…';
    try{
      const data=await get('/api/x/resolve',own.signal,{url:value});
      if(resolveRequest!==own)return;
      for(const [index,item] of data.items.entries()){
        if(item.type==='video')results.append(videoCard(item));
        else{
          const tile=external('',item.url);tile.className='x-photo';
          const img=image(item.url);img.alt=item.alt||'帖子图片 '+(index+1);
          tile.append(img,node('span','','查看原图 ↗'));results.append(tile);
        }
      }
      resolveStatus.textContent=data.items.length?'已获取 '+data.items.length+' 项媒体。':'这条公开帖子没有可展示的图片或视频。';
    }catch(error){if(resolveRequest===own)resolveStatus.textContent=error.message}
    finally{if(resolveRequest===own)submit.disabled=false}
  }
  form.addEventListener('submit',e=>{e.preventDefault();resolve()});
  let pasting=false;
  address.addEventListener('paste',()=>{pasting=true;setTimeout(()=>{pasting=false},0)});
  address.addEventListener('input',e=>{
    resolveRequest?.abort();resolveRequest=null;submit.disabled=false;
    results.replaceChildren();resolveStatus.textContent='';
    if(pasting||e.inputType==='insertFromPaste')resolve();
  });
  function showSaved(){
    next.hidden=retryRank.hidden=true;grid.replaceChildren();
    if(!favoritesReady){
      videos.status.textContent=favoritesError||'正在读取 X 视频收藏…';
      if(favoritesError){retryRank.textContent='重试收藏';retryRank.hidden=false}
      return;
    }
    const entries=[...saved.values()].reverse();
    for(const item of entries)grid.append(videoCard({...item,rank:null}));
    videos.status.textContent=entries.length?'已收藏 '+entries.length+' 部 X 视频':'还没有收藏 X 视频。';
  }
  for(const [id,[name,path]] of Object.entries({...periods,saved:['已收藏','']})){
    const choice=button(name,()=>{
      if(id===period)return;
      period=id;
      const url=new URL(location.href);
      if(savedMode())url.searchParams.set('view','saved');else url.searchParams.delete('view');
      history.replaceState(history.state,'',url);
      videos.section.querySelector('.x-section-head a').href=pink+(path||periods.rising[1]);
      loadRank(false);
    });
    choice.value=id;videos.tools.append(choice);
  }
  async function loadRank(append){
    request?.abort();const own=new AbortController();request=own;
    for(const tab of videos.tools.children)tab.setAttribute('aria-pressed',String(tab.value===period));
    if(!append){playing?.();grid.replaceChildren();shown.clear();page=0;revision=''}
    if(savedMode()){showSaved();return}
    retryRank.textContent='重试榜单';next.hidden=retryRank.hidden=true;
    videos.status.textContent='正在读取'+periods[period][0]+'…';
    const params=new URLSearchParams({period,page:String(page+1)});
    if(append)params.set('revision',revision);
    try{
      const data=await get('/api/x/ranking?'+params,own.signal);
      if(request!==own)return;
      for(const item of data.items){
        if(shown.has(item.id))continue;
        shown.add(item.id);grid.append(videoCard(item));
      }
      revision=data.revision;page++;next.hidden=!data.more;
      const count=grid.childElementCount;
      const updated=Date.parse(data.updatedAt);
      const timing=!data.stale&&Number.isFinite(updated)?'来源更新于 '+stamp.format(updated):freshness(data);
      videos.status.textContent=(count?'已显示 '+count+' 部 · 来源共 '+data.total+' 条':data.total?'此页没有视频条目':'来源当前未收录此榜单的视频')+' · '+timing;
    }catch(error){
      if(request!==own)return;
      const expired=append&&error.status===409;
      failedMore=append&&!expired;retryRank.hidden=false;
      retryRank.textContent=expired?'加载新版榜单':'重试榜单';
      videos.status.textContent=expired?'XPINK 已更新榜单，重新加载可从最新的第一条继续浏览。':'XPINK 榜单暂时无法读取。';
    }
  }

  let authors=[],limit=24,archive=null;
  const search=node('input');search.type='search';search.placeholder='搜索昵称、@账号或简介';search.setAttribute('aria-label',search.placeholder);
  const sort=node('select');sort.setAttribute('aria-label','博主排序');
  sort.add(new Option('归档站热度','clicks'));sort.add(new Option('粉丝数','followers'));
  directory.tools.append(search,sort);
  const more=button('更多博主',()=>{limit+=24;showPeople()},'x-more');
  const retryPeople=button('重试博主目录',loadPeople,'x-more');
  directory.section.append(people,more,retryPeople);

  function profile(row){
    const tile=external('',row.url);tile.className='x-person';
    const portrait=node('span','x-avatar',Array.from(row.name)[0]);portrait.setAttribute('aria-hidden','true');
    if(row.avatar)portrait.append(image(row.avatar));
    const text=node('div','x-person-info');
    text.append(node('h3','',row.name),node('small','','@'+row.handle));
    const facts=[row.verified?'已认证':'',row.followers!=null?compact.format(row.followers)+' 粉丝':''].filter(Boolean);
    if(facts.length)text.append(node('span','',facts.join(' · ')));
    if(row.bio)text.append(node('p','x-bio',row.bio));
    tile.append(portrait,text);tile.title='在 X 打开 @'+row.handle;
    return tile;
  }
  function showPeople(){
    if(!archive)return;
    const term=search.value.trim().normalize('NFKC').toLowerCase().replace(/^@/,'');
    const items=authors.filter(r=>!term || [r.handle,r.name,r.bio].join(' ').normalize('NFKC').toLowerCase().includes(term));
    if(sort.value==='followers')items.sort((a,b)=>(b.followers??-1)-(a.followers??-1));
    const visible=items.slice(0,limit);
    people.append(...visible.slice(people.childElementCount).map(profile));
    more.hidden=visible.length>=items.length;
    directory.status.textContent=(items.length?'显示 '+visible.length+' / '+items.length+' 位博主':term?'没有匹配的博主':'来源暂未收录可展示的博主')+' · '+freshness(archive);
  }
  function filter(){limit=24;people.replaceChildren();showPeople()}
  search.oninput=sort.onchange=filter;
  async function loadPeople(){
    retryPeople.hidden=more.hidden=true;directory.status.textContent='正在读取博主归档…';
    try{
      archive=await get('/api/x/creators');authors=archive.items;filter();
    }catch{
      directory.status.textContent='女菩萨归档暂时无法读取。';retryPeople.hidden=false;
    }
  }
  shell.append(css,main);
  if(new URLSearchParams(location.search).get('view')==='saved')period='saved';
  fetchSaved();loadRank(false);loadPeople();
  if(location.hash==='#creators')directory.section.scrollIntoView();
}

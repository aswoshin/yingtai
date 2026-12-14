// Self-hosted adapter for the production Yingtai page components.
'use strict';
const Site = {https: url => url && (/^https:\/\//.test(url) || url.startsWith('/media/')) ? url : ''};
(async () => {
  const host = document.getElementById('yingtai');
  const shell = host.attachShadow({mode:'open'});
  function node(tag,cls='',text='') {
    const el=document.createElement(tag);
    if(cls) el.className=cls;
    if(text!=='' && text!=null) el.textContent=text;
    return el;
  }
  const link=(text,href,cls)=>{const a=node('a',cls,text);a.href=href;return a};
  const button=(text,fn,cls)=>{const b=node('button',cls,text);b.type='button';b.onclick=fn;return b};
  function style(file){const el=node('link');el.rel='stylesheet';el.href='/'+file; shell.append(el)}
  style('style.css');style('theme.css');style('selfhost.css');
  YingtaiTheme.subscribe(theme=>{host.dataset.theme=theme});
  const artwork=(img,file)=>YingtaiTheme.artwork(file,name=>{img.src='/assets/'+({'screening-room.webp':'summer-screening.webp','film-archive.webp':'summer-archive.webp','editing-room.webp':'summer-editing.webp','camera-lens.webp':'summer-lens.webp','film-strip.webp':'summer-strip.webp'}[name]||name)},{portrait:file==='screening-room.webp'});
  const params=new URLSearchParams(location.search);
  const path=location.pathname;
  const url=(path,values={})=>path+(Object.keys(values).length?'?'+new URLSearchParams(values):'');
  const workURL=key=>url('/watch',{key});
  const authorAddress=item=>url('/creator',{id:item.authorUid});
  function go(path,q={}){
    if(path==='/view_video.php')return workURL(q.viewkey);
    if(path==='/uvideos.php')return url('/creator',{id:q.UID});
    if(path==='/index.php')return '/';
    return '/library';
  }
  const top=node('header','bar'), row=node('div','wrap'), brand=link('映台','/','brand');
  const mark=node('img','brand-mark');mark.src='/assets/icon-128.png';mark.alt='';brand.prepend(mark);
  const nav=node('nav','self-nav');
  for(const [label,href] of [['首页','/'],['片库','/library'],['选片台','/discover'],['创作者','/creators'],['标签','/tags'],['收藏','/favorites'],['个人数据','/personal']]){
    const a=link(label,href); if(path===href)a.setAttribute('aria-current','page');nav.append(a);
  }
  if(document.documentElement.hasAttribute('data-public-x'))nav.append(link('X 精选','/x'));
  const search=createSiteSearch({node,button,initialScope:'videos',initialQuery:params.get('q')||'',navigate(scope,q){
    location.href=scope==='tags'?url('/tags',{q}):url('/library',{q,scope});
  }});
  const theme=button('',()=>{},'theme-switch');YingtaiTheme.mount(theme);
  row.append(brand,nav,search.trigger,theme);top.append(row,search.form);shell.append(top);
  const main=node('main','self-page');
  const footer=node('footer','self-foot');footer.append(link('开源与影像署名','/credits.html'),link('GitHub','https://github.com/aswoshin/yingtai'));
  if(document.body.hasAttribute('data-login')){
    const form=node('form');form.method='post';form.action='/site-logout';const logout=node('button','','退出网站');form.append(logout);footer.append(form);
  }
  shell.append(footer);
  function page(title){
    document.title=title+' · 映台';
    main.replaceChildren(node('h1','watch-title',title));shell.insertBefore(main,footer);
  }
  function message(text){const el=node('p','self-message',text);el.setAttribute('role','status');return el}
  async function get(path){const r=await fetch(path);const data=await r.json();if(!r.ok)throw Error(data.error||'读取失败');return data}
  const saved=await personalAPI(path==='/favorites'?'/favorites?works=1':'/favorites?compact=1');
  const keys=new Set(saved.map(r=>r.kind+':'+r.id));
  function toggle(kind,id,name,card){
    const key=kind+':'+id, active=()=>keys.has(key);
    const control=button('',async()=>{
      control.disabled=true;
      try{
        const result=await personalAPI('/favorites',{kind,id,name,save:!active(),card,delta:true});
        if(result.item)keys.add(key);else keys.delete(key);
        draw();if(path==='/favorites')location.reload();
      }
      catch(error){control.title=error.message}
      finally{control.disabled=false}
    });
    function draw(){control.textContent=kind==='author'?(active()?'已关注':'关注作者'):(active()?'已收藏':'收藏');control.setAttribute('aria-pressed',String(active()))}
    draw();return control;
  }
  const follow=creator=>toggle('author',creator.uid||creator.featured.authorUid,creator.name);
  function videoCard(item){
    const element=node('article','card'), frame=node('div','card-frame'), cover=link('',workURL(item.key),'cover');
    element.dataset.key=item.key;
    const thumb=node('img');thumb.alt='';thumb.loading='lazy';
    if(Site.https(item.thumb)){thumb.src=item.thumb;cover.append(thumb)}else cover.append(node('span','cover-missing','暂无封面'));
    if(item.duration)cover.append(node('span','duration',item.duration));
    frame.append(cover);const title=link(item.title,workURL(item.key),'title');
    const meta=node('div','card-meta');
    if(item.author)meta.append(link(item.author,authorAddress(item),'card-author'));
    const star=toggle('video',item.key,item.title,item);star.className='self-save';meta.append(star);
    element.append(frame,title,meta);return {element,update(next){title.textContent=next.title||item.title}};
  }
  const shared={shell,node,link,button,go,videoCard,authorAddress,setArtwork:artwork};
  const channels=[{name:'全部作品',art:'film-archive.webp',url:'/library',query:{category:'mr'}},{name:'标签索引',art:'camera-lens.webp',url:'/tags',query:{}},{name:'创作者画廊',art:'editing-room.webp',url:'/creators',query:{}}];
  async function render(){
    if(path==='/'){mountCuratedHome({...shared,channels,snapshot:false});return}
    if(path==='/discover'){document.title='选片台 · 映台';mountDiscovery(shared);return}
    if(path==='/creators'){document.title='创作者画廊 · 映台';mountCreatorGallery({...shared,favorites:{followCreator:follow},followingURL:'/favorites'});return}
    if(path==='/x'||path==='/x-search'){
      document.title='X 精选 · 映台';
      if(sessionStorage.getItem('ying-adult')==='yes') mountXFeed({...shared,searchPage:path==='/x-search'});
      else {page('年龄确认'); main.append(message('此目录含成人内容，仅限年满 18 周岁的访客。'),button('我已年满 18 岁，进入',()=>{sessionStorage.setItem('ying-adult','yes');location.reload()}));}return;
    }
    if(path==='/tags'){document.title='标签索引 · 映台';mountTagsPage(shared);return}
    if(path==='/personal'){document.title='个人数据 · 映台';style('personal-page.css');mountPersonalPage({...shared,login:()=>location.assign('/site-login')}).accountChanged(true,'我的片库');return}
    const current=Math.max(1,parseInt(params.get('page'),10)||1);
    function pager(data){
      const nav=node('nav','self-tools');
      const address=n=>url(path,{...Object.fromEntries(params),page:n});
      if(current>1)nav.append(link('上一页',address(current-1)));
      if(data.more)nav.append(link('下一页',address(current+1)));
      if(nav.childElementCount)main.append(nav);
    }
    if(path==='/watch'){
      const {item,related,more}=await get(url('/api/work',{key:params.get('key')||''}));
      page(item.title);
      if(item.page)main.append(link('到来源网站观看 ↗',item.page,'self-follow'));
      if(!item.src){main.append(message('这部作品由来源网站提供播放。'),toggle('video',item.key,item.title,item));return}
      const layout=node('div','self-watch'), column=node('section'), side=node('aside');
      const player=node('div','player'), video=node('video');video.playsInline=true; video.preload='metadata';video.poster=item.thumb||'';
      const feedback=message('');
      video.addEventListener('error',()=>{feedback.textContent='浏览器无法播放这个文件。请检查文件格式或片源地址。'});
      const tracker=createPersonalTracker(t=>{feedback.textContent=t}); player.append(video);
      mountPlayerControls(player,video,t=>{feedback.textContent=t},tracker.player);
      video.src=item.src;const resume=Number(new URLSearchParams(location.hash.slice(1)).get('resume'));
      if(resume>0) video.addEventListener('loadedmetadata',()=>{video.currentTime=Math.min(resume,video.duration)},{once:true});
      const tags=node('div','video-tags');for(const tag of item.sourceTags||[])tags.append(link(String(tag),url('/tags',{q:String(tag)}),'tag'));
      if(item.src.startsWith('/media/')){
        const quality=node('select');quality.setAttribute('aria-label','播放画质');
        for(const [v,label] of [['file','原文件'],['original','原画 HLS'],['mobile','省流 HLS']])quality.add(new Option(label,v));
        let controller,engine;
        quality.onchange=async()=>{
          controller?.abort();engine?.destroy();const request=controller=new AbortController();
          const position=video.currentTime,paused=video.paused;feedback.textContent='正在准备播放…';
          try{
            engine=await selectRendition(video,item,quality.value,request.signal);
            if(request.signal.aborted)return;
            const resume=()=>{video.currentTime=position;if(!paused)video.play().catch(()=>{});};
            if(video.readyState>0)resume();else video.addEventListener('loadedmetadata',resume,{once:true,signal:request.signal});
            feedback.textContent='';
          }catch(error){if(!request.signal.aborted)feedback.textContent=error.message}
        };
        column.append(quality);
      }
      column.append(player,feedback,tags,toggle('video',item.key,item.title,item));
      tracker.attach(video,item.key,item.title,column);tracker.accountChanged(true);
      if(item.author){side.append(link(item.author,authorAddress(item),'title'),follow({name:item.author,uid:item.authorUid}));}
      for(const other of related)side.append(link(other.title,workURL(other.key)));
      if(more)side.append(link('查看作者全部作品',authorAddress(item)));
      layout.append(column,side);main.append(layout);return;
    }
    if(path==='/creator'){
      const id=params.get('id');
      if(!id)throw Error('创作者编号无效');
      const data=await get(url('/api/library',{creator:id,page:current})), items=data.items;
      if(!items.length){page('本页暂无作品');pager(data);return}
      page('创作者主页');style('creator-profile.css');const owner={name:items[0].author};
      mountCreatorProfile({...shared,target:main,owner,uid:id,page:current,items,card:v=>videoCard(v).element,workURL,
        save:follow({uid:id,name:owner.name}),download:()=>{},loadBio:el=>{el.textContent='片库收录 '+data.total+' 部作品'}});pager(data);return;
    }
    const grid=node('div','grid');
    if(path==='/favorites'){
      page('收藏与关注');
      for(const record of saved.filter(s=>s.kind==='author'))main.append(link(record.name,url('/creator',{id:record.id}),'self-follow'));
      for(const record of saved.filter(s=>s.kind==='video')){
        const v=record.card;
        if(v)grid.append(videoCard(v).element);
        else {const tile=node('article','card',record.name+' · 已移出片库');tile.append(toggle('video',record.id,record.name));grid.append(tile)}
      }
      if(!saved.length)main.append(message('收藏作品或关注作者后，可以在这里找到。'));
    }else{
      page('作品片库');const q=(params.get('q')||'').toLocaleLowerCase();

      const tools=node('div','self-tools');tools.append(link('我的媒体','/library'),link('示例片库','/library?examples=1'),
        button('重新扫描媒体目录',async e=>{e.currentTarget.disabled=true;try{await personalRefresh();location.reload()}catch(err){main.append(message(err.message))}}));
      main.append(tools);
      if(params.get('scope')==='search_users'){
        page('搜索创作者');const all=await get('/api/library');
        for(const c of Curation.creators(all.filter(v=>v.author.toLocaleLowerCase().includes(q))).creators)grid.append(link(c.name,authorAddress(c.featured),'title'));
      }else{
        const data=await get(url('/api/library',{page:current,q,examples:params.get('examples')||'0'}));
        for(const item of data.items)grid.append(videoCard(item).element);
        if(grid.childElementCount || current>1){main.append(grid);pager(data);return}
      }
      if(!grid.childElementCount)main.append(message(q?'没有匹配的结果。':'把影片放入 media/，再点击「重新扫描媒体目录」。也可以先打开示例片库。'));
    }
    main.append(grid);
  }
  async function personalRefresh(){const r=await fetch('/api/tags/index',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"action":"rescan"}'});if(!r.ok)throw Error('重新扫描失败')}
  try{await render();shell.append(footer)}catch(error){page('读取失败');main.append(message(error.message))}
})().catch(error=>{document.body.append(document.createTextNode('映台加载失败：'+error.message))});

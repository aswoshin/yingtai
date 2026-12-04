// Statistics and record drill-downs share the same server-side time window.
function mountPersonalPage({shell,node,button,link,go,login}){
  const main=node('main','data-page');
  const hero=node('header','data-hero');
  const title=node('h1','','个人数据'),subtitle=node('p','','正在核对账号…');
  hero.append(title,subtitle);
  const controls=node('div','data-toolbar'),range=node('div','data-switch');
  range.setAttribute('role','group');range.setAttribute('aria-label','统计时段');
  const stamp=node('span','data-dates');controls.append(range,stamp);
  const notice=node('div','data-notice');notice.setAttribute('role','status');
  const content=node('div','data-content');
  main.append(hero,controls,notice,content);shell.append(main);controls.hidden=true;

  const choices=[[7,'近 7 天'],[30,'近 30 天'],[90,'近 90 天'],[0,'全部']];
  const groups={early:'不足 25%',middle:'25% 至不足 75%',high:'75% 及以上',unknown:'时长未知'};
  const formatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'short',day:'numeric'});
  const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
  function duration(seconds){
    const n=Math.floor(seconds);
    if(n<60)return n+' 秒';
    if(n<3600)return Math.floor(n/60)+' 分'+(n%60?' '+n%60+' 秒':'');
    return Math.floor(n/3600)+' 小时'+(Math.floor(n/60)%60?' '+Math.floor(n/60)%60+' 分':'');
  }
  function clock(seconds){
    const n=Math.floor(seconds),pair=v=>String(v).padStart(2,'0');
    return (n>=3600?Math.floor(n/3600)+':':'')+pair(Math.floor(n/60)%60)+':'+pair(n%60);
  }
  function shortDate(s){return s.slice(5).replace('-', '/')}
  function interval(b){return b.start===b.end?b.start:b.start+' 至 '+b.end}
  function initialDays(){
    const v=new URLSearchParams(location.search).get('days');
    return choices.some(([n])=>String(n)===v)?Number(v):30;
  }
  let days=initialDays(),metric='seconds',drill='',value='',page=1;
  let auth,owner,request,changeId=0,changing=false,data,summary,historyPanel,settings;
  function resetDrill(){drill='';value='';page=1}
  function updateRanges(){for(const b of range.children)b.setAttribute('aria-pressed',String(Number(b.value)===days))}
  for(const [n,label] of choices){
    const b=button(label,()=>{
      if(days===n)return;
      days=n;resetDrill();
      const u=new URL(location.href);if(n===30)u.searchParams.delete('days');else u.searchParams.set('days',n);
      history.pushState(null,'',u);load(true);
    });b.value=n;range.append(b);
  }
  window.addEventListener('popstate',()=>{days=initialDays();resetDrill();if(auth)load(true)});
  function accountChanged(ok,name=''){
    if(auth===ok && owner===name && data)return;
    request?.abort();changeId++;changing=false;auth=ok;owner=name;data=null;resetDrill();
    content.replaceChildren();notice.replaceChildren();controls.hidden=!ok;
    if(ok){subtitle.textContent=name?name+'的观看记录':'我的观看记录';load(true);return}
    subtitle.textContent=ok===false?'登录后可查看观看时长、内容偏好和播放记录。':'暂时无法确认账号状态。';
    notice.append(button(ok===false?'登录账号':'重新核对账号',login,'primary'));
  }
  // Clear account-specific DOM before the browser stores a back/forward snapshot.
  window.addEventListener('pagehide',()=>{
    request?.abort();changeId++;changing=false;auth=undefined;owner='';data=null;
    controls.hidden=true;content.replaceChildren();notice.replaceChildren();subtitle.textContent='正在核对账号…';
  });
  window.addEventListener('storage',event=>{
    if(auth && event.key==='ying-watch-settings'){resetDrill();load(true)}
  });

  function section(label,cls){
    const panel=node('section','data-panel '+cls),head=node('div','data-panel-head');
    head.append(node('h2','',label));panel.append(head);return {panel,head};
  }
  function empty(text){return node('p','data-empty',text)}
  function highlight(){
    for(const b of content.querySelectorAll('[data-drill]')){
      b.setAttribute('aria-pressed',String(b.dataset.drill===drill && b.value===value));
    }
  }
  function mark(el,kind,v){
    el.dataset.drill=kind;el.value=v;
    el.setAttribute('aria-pressed',String(drill===kind&&value===v));
  }
  function select(kind,v){
    if(drill===kind && value===v)resetDrill();else{drill=kind;value=v;page=1}
    load(false,true);
  }
  function kpis(s){
    const row=node('dl','data-kpis');
    for(const [label,v,unit] of [['观看时长',duration(s.seconds),''],['看过的作品',s.videos,'部'],['活跃天数',s.activeDays,'天'],['播放会话',s.sessions,'次']]){
      const cell=node('div'),dd=node('dd');dd.append(node('strong','',String(v)));
      if(unit)dd.append(node('span','',unit));
      cell.append(node('dt','',label),dd);row.append(cell);
    }
    return row;
  }
  function trend(s){
    const {panel,head}=section('观看趋势','data-trend');
    const modes=node('div','data-switch small');modes.setAttribute('role','group');modes.setAttribute('aria-label','趋势指标');head.append(modes);
    const chart=node('div','trend-chart'),readout=node('p','trend-readout');
    function draw(){
      for(const b of modes.children)b.setAttribute('aria-pressed',String(b.value===metric));
      chart.replaceChildren();const bars=node('div','trend-bars');
      const max=Math.max(0,...s.series.map(b=>b[metric]));
      const format=n=>metric==='seconds'?duration(n):n+' 部';
      const desc=b=>interval(b)+' · '+format(b[metric]);
      const best=s.series.reduce((a,b)=>b[metric]>=a[metric]?b:a);
      readout.textContent=max?'峰值　'+desc(best):'所选时段暂无观看记录。';
      if(!max)return;
      const axis=node('div','trend-axis');axis.append(node('span','',format(max)),node('span','','0'));
      const scroll=node('div','trend-scroll'),labels=node('div','trend-labels');
      const columns=s.series.length;
      for(const [i,b] of s.series.entries()){
        const bar=button('',()=>select('period',b.start),'trend-mark');
        mark(bar,'period',b.start);bar.disabled=!b.videos;bar.setAttribute('aria-label',desc(b));bar.title=desc(b);
        bar.style.setProperty('--height',100*b[metric]/max+'%');
        bar.append(node('span','trend-fill'));bars.append(bar);
        bar.onfocus=bar.onpointerenter=()=>{readout.textContent=desc(b)};
        bar.onblur=bar.onpointerleave=()=>{readout.textContent='峰值　'+desc(best)};
        const show=i===0 || i===columns-1 || (i%Math.ceil(columns/5)===0 && columns-i>2);
        labels.append(node('span','',show?(s.unit==='year'?b.start.slice(0,4):s.unit==='month'?b.start.slice(0,7):shortDate(b.start)):''));
      }
      const plot=node('div','trend-plot');plot.style.setProperty('--columns',columns);plot.append(bars,labels);
      scroll.append(plot);chart.append(axis,scroll);
      requestAnimationFrame(()=>{if(scroll.isConnected)scroll.scrollLeft=scroll.scrollWidth-scroll.clientWidth});
    }
    for(const [key,label] of [['seconds','时长'],['videos','作品数']]){
      const b=button(label,()=>{metric=key;draw()});b.value=key;modes.append(b);
    }
    draw();panel.append(readout,chart,node('small','data-caption','点柱形可查看对应作品。跨日播放按本次会话最后记录的北京时间归入日期。'));
    return panel;
  }
  function preferenceView(s){
    const {panel}=section('内容偏好','data-preferences');
    const items=node('div','preference-bars');
    for(const [index,p] of s.preferences.entries()){
      const b=button('',()=>select('label',p.label),'preference-mark');mark(b,'label',p.label);
      b.hidden=index>=4;
      b.append(node('strong','',p.label),node('span','pref-count',p.videos+' 部'));
      const track=node('span','pref-track'),fill=node('i');fill.style.width=100*p.score/s.preferences[0].score+'%';track.append(fill);b.append(track);items.append(b);
    }
    if(!s.preferences.length)items.append(empty('同一关键词至少出现在两部各观看满 8 秒的作品中，才会形成偏好。'));
    panel.append(items);
    if(s.preferences.length>4){
      const toggle=button('展开其余 '+(s.preferences.length-4)+' 项',()=>{
        const expand=toggle.getAttribute('aria-expanded')==='false';
        [...items.children].slice(4).forEach(b=>{b.hidden=!expand});
        toggle.setAttribute('aria-expanded',String(expand));toggle.textContent=expand?'收起':'展开其余 '+(s.preferences.length-4)+' 项';
      },'pref-expand');
      toggle.setAttribute('aria-expanded','false');panel.append(toggle);
    }
    if(s.preferences.length)panel.append(node('small','data-caption','按标题和标签归类。条长表示相对偏好得分，综合观看时长、覆盖率、跨日重看和近期活跃度。'));
    return panel;
  }
  function coverageView(s){
    const {panel}=section('观看覆盖率','data-coverage');
    panel.append(node('p','data-caption','按每部作品实际看过的片段占全片的比例分组。重复片段只计一次。'));
    const strip=node('div','coverage-strip'),legend=node('div','coverage-list');
    for(const [key,label] of Object.entries(groups)){
      const count=s.coverage[key],color=' tone-'+key;
      if(count){const slice=node('i',color);slice.style.flexGrow=count;strip.append(slice)}
      const b=button('',()=>select('coverage',key),'coverage-mark');mark(b,'coverage',key);b.disabled=!count;
      b.append(node('i','coverage-dot'+color),node('span','',label),node('b','',count+' 部'));legend.append(b);
    }
    strip.setAttribute('aria-hidden','true');panel.append(strip,legend);return panel;
  }
  function drillText(){
    if(drill==='coverage')return '覆盖率 · '+groups[value];
    if(drill==='period'){const b=data.series.find(b=>b.start===value);return b?interval(b):value}
    return value;
  }
  function renderHistory(s,focus){
    historyPanel.replaceChildren();
    const head=node('div','data-panel-head'),h=node('h2','','观看历史');h.tabIndex=-1;
    head.append(h,node('span','history-count',s.matched+' 部'));historyPanel.append(head);
    if(drill){
      const filter=button(drillText()+'　×',()=>{resetDrill();load(false,true)},'data-filter');
      filter.setAttribute('aria-label','清除明细筛选：'+drillText());historyPanel.append(filter);
    }
    if(!s.history.length)historyPanel.append(empty(s.hasHistory?'这个范围内暂无观看记录。':s.enabled?'播放视频后，记录会显示在这里。':'开启观看记录后，这里会显示看过的作品。'));
    const list=node('ol','watch-records');
    for(const v of s.history){
      const row=node('li'),target=new URL(go('/view_video.php',{viewkey:v.key},true),location.href);
      if(v.resume)target.hash=new URLSearchParams({resume:v.resume});
      const a=link('',target.href,'record-link'),copy=node('div','record-copy');
      copy.append(node('strong','',v.title),node('small','',formatter.format(v.updated*1000)+' · 已看 '+duration(v.seconds)+(v.coverage==null?'':' · 覆盖 '+Math.round(v.coverage*100)+'%')));
      a.append(copy,node('span','record-play',v.resume?'续播 '+clock(v.resume):'播放'));row.append(a);list.append(row);
    }
    historyPanel.append(list);
    if(s.matched>20){
      const pages=node('div','record-pages'),prev=button('上一页',()=>{page--;load(false,true)}),next=button('下一页',()=>{page++;load(false,true)});
      prev.disabled=s.page<=1;next.disabled=!s.more;pages.append(prev,node('span','',s.page+' / '+Math.ceil(s.matched/20)),next);historyPanel.append(pages);
    }
    if(focus){h.focus({preventScroll:true});h.scrollIntoView({behavior:motion()?'smooth':'auto',block:'nearest'})}
  }
  function renderSettings(s){
    settings.replaceChildren();
    const toggle=node('summary','','记录设置 · '+(s.enabled?'已开启':'已暂停'));
    const body=node('div','data-settings-body'),copy=node('p','data-caption',s.enabled?'正在记录当前账号的观看进度和时长。':'开启后，手机和电脑共用这个账号的观看记录。');
    const actions=node('div','record-settings-actions');
    function confirmClear(){
      actions.replaceChildren(node('span','','清除这个账号全部时段的观看记录和偏好？'),button('确认清除',()=>change('clear'),'danger'),button('取消',()=>renderSettings(s)));
      actions.querySelector('button:last-child').focus();
    }
    actions.append(button(s.enabled?'暂停记录':'开启观看记录',()=>change(s.enabled?'pause':'enable'),'primary'));
    if(s.hasHistory)actions.append(button('清除观看数据',confirmClear));
    body.append(copy,actions);settings.append(toggle,body);
  }
  async function change(action){
    if(changing||!auth)return;
    const token=++changeId;changing=true;request?.abort();
    for(const b of settings.querySelectorAll('button'))b.disabled=true;
    try{
      await personalAPI('/settings',{action});
      if(token!==changeId)return;
      try{localStorage.setItem('ying-watch-settings',crypto.randomUUID())}catch{}
      resetDrill();await load(true);
    }catch(e){if(token===changeId){if(e.status===401){accountChanged(false);return}notice.textContent=e.message;if(data)renderSettings(data)}}
    finally{if(token===changeId)changing=false}
  }
  function render(s,full,focus){
    full=full || !data || data.revision!==s.revision;
    data=s;page=s.page;
    if(full){
      content.replaceChildren();summary=node('div','data-grid');
      historyPanel=node('section','data-panel data-history');settings=node('details','data-settings');settings.open=!s.enabled && !s.hasHistory;
      stamp.textContent=s.start+' 至 '+s.end;
      summary.append(trend(s),preferenceView(s),coverageView(s),historyPanel);
      content.append(kpis(s),settings,summary);renderSettings(s);
    }
    renderHistory(s,focus);highlight();
  }
  async function load(full,focus=false){
    if(!auth)return;
    request?.abort();const controller=new AbortController();request=controller;
    updateRanges();notice.replaceChildren();
    if(full){content.replaceChildren();data=null;stamp.textContent='';notice.textContent='正在读取个人数据…'}
    else historyPanel.setAttribute('aria-busy','true');
    try{
      const query=new URLSearchParams({days,page});
      if(drill){query.set('drill',drill);query.set('value',value)}
      const s=await personalAPI('?'+query,undefined,controller.signal);
      if(controller.signal.aborted)return;
      notice.replaceChildren();render(s,full,focus);
    }catch(e){
      if(controller.signal.aborted)return;
      if(e.status===401){accountChanged(false);return}
      const target=full?notice:historyPanel;
      target.replaceChildren(node('span','',e.message),button('重新读取',()=>load(full,focus)));
      if(!full){highlight();target.append(button('查看全部记录',()=>{resetDrill();load(true)}))}
    }finally{if(!controller.signal.aborted)historyPanel?.removeAttribute('aria-busy')}
  }
  return {accountChanged};
}

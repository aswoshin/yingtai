function mountXSearch({main,node,button,get,videoCard}){
  const form=node('form','x-resolver x-search-form');
  const label=node('label','','视频关键词'), input=node('textarea');
  input.id='x-search-terms';input.rows=2;input.required=true;input.maxLength=1000;
  input.placeholder='每行一组，例如：\n火箭 发射';label.htmlFor=input.id;
  const actions=node('div','x-search-actions'), source=node('select');
  source.setAttribute('aria-label','搜索范围');
  source.add(new Option('公开 X 视频归档','archive'));
  const submit=node('button','','搜索视频');submit.type='submit';submit.disabled=true;
  const help=node('p','x-status','每行一组，最多可同时搜索 6 组。');
  help.id='x-search-help';input.setAttribute('aria-describedby',help.id);
  const notice=node('p','x-status');notice.setAttribute('role','status');
  const list=node('div','x-search-results');
  let active;
  actions.append(source,submit);form.append(label,input,help,actions);
  main.append(form,notice,list);
  get('/api/x/search-sources').then(data=>{
    if(data.recent){source.add(new Option('X 官方 · 最近 7 天','recent'));source.value='recent'}
  }).finally(()=>{submit.disabled=false});
  function resultGroup(parent,title,scope,term,request){
    const section=node('section','x-section x-search-group');
    const status=node('p','x-status');status.setAttribute('role','status');
    const grid=node('div','x-video-grid');
    const more=button('加载更多',load,'x-more');more.hidden=true;
    const head=node('div','x-section-head');
    if(title)head.append(node('h2','',title));

    section.append(head,status,grid,more);parent.append(section);
    let cursor='',seen=new Set(),busy=false;
    async function load(){
      if(busy||request.signal.aborted)return;
      busy=true;more.hidden=true;status.textContent=seen.size?'正在加载下一页…':'正在搜索…';
      try{
        const data=await get('/api/x/search',request.signal,{source:scope,keyword:term,cursor});
        if(request.signal.aborted)return;
        for(const item of data.items){
          if(seen.has(item.id))continue;seen.add(item.id);
          const card=videoCard(item);
          const row=node('div','x-actions-row');
          if(item.date)row.append(node('time','',item.date));
          card.append(row);grid.append(card);
        }
        const unit=({people:' 个账号',comments:' 条评论',recommended:' 条推荐'})[scope]||' 部视频';
        cursor=data.next||'';more.textContent='加载更多';more.hidden=!cursor;
        status.textContent=seen.size?'已显示 '+seen.size+unit:cursor?'本页没有可播放的视频，可继续翻页。':
          ({people:'没有找到相关账号。',comments:'X 当前未显示评论。',recommended:'X 当前未返回推荐帖子。'})[scope]||'此范围内没有找到可播放的视频。';
        if(data.partial)status.textContent+=' 部分媒体资料暂时无法读取。';
      }catch(error){
        if(request.signal.aborted)return;
        status.textContent=error.message;

        if(error.message.includes('重新加载')){cursor='';seen.clear();grid.replaceChildren()}
        more.textContent='重试本组';more.hidden=false;
      }finally{busy=false}
    }
    load();
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const groups=[...new Set(input.value.split(/\r?\n/).map(s=>s.trim().replace(/\s+/g,' ')).filter(Boolean))];
    if(!groups.length||groups.length>6||groups.some(g=>g.length>160)){
      notice.textContent='可同时搜索 1 至 6 组，每组最多 160 个字符。';input.focus();return;
    }
    active?.abort();active=new AbortController();list.replaceChildren();
    const scope=source.value;notice.textContent=source.selectedOptions[0].text+' · '+groups.length+' 组关键词';
    for(const group of groups)resultGroup(list,group,scope,group,active);
  });
  source.addEventListener('change',()=>{submit.textContent=source.value==='people'?'搜索账号':'搜索视频';if(input.value.trim())form.requestSubmit()});
  input.addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit()}});
}

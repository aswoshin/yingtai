function mountCreatorProfile({target, owner, uid, page, items, node, button, link, card, workURL, save, download, loadBio}) {
  const name=owner.name || 'UP 主主页';
  const root=node('div','creator-profile');
  const spread=node('div','creator-spread');
  const profile=node('header','creator-dossier');
  const monogram=node('span','creator-initial',Array.from(owner.name || '映')[0]);
  monogram.setAttribute('aria-hidden','true');
  const profileLabel=node('div','creator-label');
  profileLabel.append(monogram,node('span','','创作者档案'));
  const bio=node('div','creator-bio'), actions=node('div','creator-actions');
  actions.append(save);download(uid,actions);
  profile.append(profileLabel,node('h1','',name),actions,bio);
  spread.append(profile);root.append(spread);target.append(root);
  loadBio(bio,owner.profile);

  const number=new Intl.NumberFormat('zh-CN');
  const compact=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
  function seconds(duration){
    if(!/^\d{1,3}:[0-5]\d(?::[0-5]\d)?$/.test(duration))return null;
    return duration.split(':').reduce((sum,part)=>sum*60+Number(part),0);
  }
  if(items.length){
    const byViews=items.some(item=>Number.isFinite(item.views));
    const field=byViews?'views':'comments', unit=byViews?'次播放':'条评论';
    const ranked=items.filter(item=>Number.isFinite(item[field])).sort((a,b)=>b[field]-a[field]);
    const picks=(ranked.length?ranked:items).slice(0,4);
    const section=node('section','creator-picks');
    section.append(node('h2','',ranked.length?'本页代表作':'本页作品精选'));
    const rail=node('div','creator-pick-rail');
    for(const item of picks){
      const tile=link('',workURL(item.key),'creator-spotlight');
      const src=Site.https(item.thumb);
      if(src){
        const image=node('img');image.alt='';image.referrerPolicy='no-referrer';
        image.onerror=()=>image.remove();image.src=src;tile.append(image);
      }
      const copy=node('div','creator-spot-copy');
      copy.append(node('h3','',item.title));
      const info=[item.duration,Number.isFinite(item[field])?number.format(item[field])+' '+unit:''].filter(Boolean);
      if(info.length)copy.append(node('span','creator-feature-data',info.join(' · ')));
      tile.append(copy);rail.append(tile);
    }
    section.append(rail);root.append(section);
  }

  const gallery=node('section','creator-gallery'), heading=node('header','creator-gallery-head');
  const title=node('div');title.append(node('h2','','公开作品'),node('p','','片库第 '+page+' 页'));
  heading.append(title);gallery.append(heading);root.append(gallery);
  if(!items.length){gallery.append(node('p','empty','此页暂无公开作品。'));return}
  const stats=node('dl','creator-metrics');
  function metric(label,value,coverage){
    const pair=node('div'), dd=node('dd','',value);
    pair.append(node('dt','',label),dd);
    if(coverage!=null && coverage<items.length)pair.append(node('small','',coverage+' / '+items.length+' 部有记录'));
    stats.append(pair);
  }
  const knownViews=items.map(item=>item.views).filter(Number.isFinite);
  const durations=items.map(item=>seconds(item.duration)).filter(Number.isFinite);
  const totalSeconds=durations.reduce((a,b)=>a+b,0);
  const totalDuration=totalSeconds>=3600?Math.floor(totalSeconds/3600)+' 小时 '+Math.floor(totalSeconds%3600/60)+' 分':Math.floor(totalSeconds/60)+' 分 '+totalSeconds%60+' 秒';
  metric('本页作品',String(items.length));
  metric('本页播放合计',knownViews.length?compact.format(knownViews.reduce((a,b)=>a+b,0)):'—',knownViews.length);
  metric('本页片长合计',durations.length?totalDuration:'—',durations.length);
  heading.append(stats);

  const toolbar=node('div','creator-gallery-tools'), search=node('input'), sort=node('select');
  search.type='search';search.placeholder='搜索本页作品标题';search.setAttribute('aria-label',search.placeholder);
  sort.setAttribute('aria-label','本页作品排序');
  for(const [value,label] of [['source','片库顺序'],['views','播放最多'],['comments','讨论最多'],['duration','时长最长'],['hours','最新发布']]){
    sort.add(new Option(label,value));
  }
  const feedback=node('span','creator-result-count');feedback.setAttribute('role','status');
  toolbar.append(search,sort,feedback);gallery.append(toolbar);
  const grid=node('div','grid');grid.setAttribute('aria-label','作品画廊');gallery.append(grid);
  const empty=node('div','creator-no-results');
  empty.append(node('p','','本页没有匹配的作品。'),button('清除搜索',()=>{search.value='';render();search.focus()}));
  gallery.append(empty);
  const stateKey=uid+'|'+page;
  const saved=history.state?.creatorGallery;
  if(saved?.id===stateKey){search.value=saved.query || '';sort.value=saved.sort || 'source'}
  if(!sort.value)sort.value='source';
  const records=items.map(item=>({item,tile:card({...item,author:item.author||owner.name,authorUid:item.authorUid||uid})}));
  grid.append(...records.map(record=>record.tile));
  const normalize=text=>String(text||'').normalize('NFKC').trim().toLocaleLowerCase();
  function render(){
    const query=normalize(search.value), field=sort.value;
    const result=records.filter(({item,tile})=>{
      tile.hidden=!normalize(item.title).includes(query);
      return !tile.hidden;
    });
    if(field!=='source'){
      const value=item=>field==='duration'?seconds(item.duration):item[field];
      result.sort((a,b)=>{
        const x=value(a.item),y=value(b.item);
        if(!Number.isFinite(x))return Number.isFinite(y)?1:0;
        if(!Number.isFinite(y))return -1;
        return field==='hours'?x-y:y-x;
      });
    }
    grid.append(...result.map(record=>record.tile));
    empty.hidden=result.length>0;
    feedback.textContent='显示 '+result.length+' / '+items.length+' 部';
    history.replaceState({...history.state,creatorGallery:{id:stateKey,query:search.value,sort:field}},'');
  }
  search.addEventListener('input',render);sort.addEventListener('change',render);render();
}

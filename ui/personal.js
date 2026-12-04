// Shared by the account dashboard and the player. Only foreground playback attaches a tracker.
async function personalAPI(path,data,signal){
  const opts=data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),keepalive:true}:{signal};
  const response=await fetch('/api/personal'+path,opts), json=await response.json();
  if(!response.ok){const error=Error(json.error||'暂时无法读取个人数据');error.status=response.status;throw error}
  return json;
}

function createPersonalTracker(syncStatus){
  let epoch='',recorded=null,generation=0,signedIn=false,stopTracking;
  let config=null, showConfig, saveQueue=Promise.resolve(), edited={};
  const player={
    bind(draw){showConfig=draw;if(config)draw(config)},
    save(fields,onError){
      if(!signedIn)return false;
      const identity=generation;
      Object.assign(edited,fields);
      if(config)Object.assign(config,fields);
      saveQueue=saveQueue.then(()=>identity===generation && personalAPI('/player',fields)).catch(()=>onError('播放器设置暂未同步到服务器。'));
      return true;
    }
  };
  function apply(next){
    if(next===epoch)return;
    stopTracking?.(false);stopTracking=null;epoch=next;
    syncStatus('');
    if(recorded && epoch)stopTracking=track(recorded,epoch);
  }
  async function accountChanged(ok){
    const token=++generation;signedIn=ok;
    edited={};
    if(!ok){apply('');if(config)showConfig?.(null);config=null;return}
    try{
      const s=await personalAPI('/state');
      if(token===generation){apply(s.epoch);config={...s.player,...edited};showConfig?.(config)}
    }catch{if(token===generation)apply('')}
  }
  window.addEventListener('storage',event=>{
    if(signedIn && event.key==='ying-watch-settings')accountChanged(true);
  });
  function track(info, token){
    const {video,key,title,doc}=info, sid=crypto.randomUUID(), listeners=[];
    const tags=[...doc.querySelectorAll('#videodetails a[rel~="tag"],#videodetails-content a[rel~="tag"],.video-tags a,.video-tags .tag,[itemprop="keywords"]')]
      .flatMap(el=>(el.getAttribute('content')||el.textContent||'').split(/[,，、]/)).map(s=>s.trim()).filter(Boolean).slice(0,24);
    const terms=typeof Intl.Segmenter==='function'?[...new Intl.Segmenter('zh',{granularity:'word'}).segment(title)]
      .filter(s=>s.isWordLike&&s.segment.length>=2).map(s=>s.segment).slice(0,24):[];
    const checkpointSeconds=5*60, initialRetryMs=30000;
    const spans=[];let seconds=0,seq=0,ack=0,lastSent=0,anchor=null,lastPosition=0,lastDuration=0,updated=0,stopped=false;
    let pauseTimer,retryTimer,retryDelay=initialRetryMs;
    function listen(target,name,fn){target.addEventListener(name,fn);listeners.push(()=>target.removeEventListener(name,fn))}
    function sample(active){
      const now=performance.now(), pos=video.currentTime;
      if(anchor){
        const dt=(now-anchor.now)/1000, distance=pos-anchor.pos;
        if(dt>0 && dt<3 && distance>0 && distance<=dt*anchor.rate+.35){
          seconds+=Math.min(dt,distance/anchor.rate);
          let start=anchor.pos,end=pos;
          for(let i=spans.length-1;i>=0;i--){
            if(spans[i][0]>end || spans[i][1]<start)continue;
            start=Math.min(spans[i][0],start);end=Math.max(spans[i][1],end);spans.splice(i,1);
          }
          spans.push([start,end]);
          if(spans.length>96)spans.splice(spans.reduce((k,s,i)=>s[1]-s[0]<spans[k][1]-spans[k][0]?i:k,0),1);
          lastPosition=pos;lastDuration=Number.isFinite(video.duration)?video.duration:0;updated=Date.now();
        }
      }
      anchor=active && !video.paused && !video.seeking && !video.ended && video.readyState>=2 &&
        (!document.hidden || document.pictureInPictureElement===video) ? {now,pos,rate:video.playbackRate}:null;
    }
    function flush(final=false){
      if(seconds<1 || seconds<=Math.max(ack,lastSent) || (retryTimer && !final))return;
      clearTimeout(retryTimer);retryTimer=null;
      const total=seconds, sequence=++seq;
      lastSent=total;
      const payload={sid,seq:sequence,epoch:token,video:key,title,terms,tags,seconds:total,
        duration:lastDuration,position:lastPosition,spans:spans.map(s=>s.map(v=>Math.round(v*100)/100)),updated};
      personalAPI('/watch',payload).then(r=>{
        if(r.accepted){
          ack=Math.max(ack,total);
          if(!stopped && epoch===token && sequence===seq){retryDelay=initialRetryMs;syncStatus('')}
        }
        else if(!stopped&&epoch===token)apply('');
      }).catch(error=>{
        if(sequence!==seq || stopped || epoch!==token)return;
        if(error.status===401){apply('');syncStatus('请重新登录账号以同步观看记录。');return}
        lastSent=ack;
        syncStatus('本次观看记录暂未同步，播放器将自动重试。');
        retryTimer=setTimeout(()=>{retryTimer=null;flush()},retryDelay);
        retryDelay=Math.min(retryDelay*2,300000);
      });
    }
    function finish(){
      clearTimeout(pauseTimer);sample(false);flush(true);
    }
    listen(video,'playing',()=>{clearTimeout(pauseTimer);sample(true)});
    listen(video,'timeupdate',()=>{
      sample(true);
      if(seconds-Math.max(ack,lastSent)>=checkpointSeconds)flush();
    });
    for(const event of ['seeked','ratechange'])listen(video,event,()=>sample(true));
    listen(video,'waiting',()=>sample(false));
    listen(video,'seeking',()=>{anchor=null});
    listen(video,'pause',()=>{
      sample(false);clearTimeout(pauseTimer);
      pauseTimer=setTimeout(()=>flush(),1500);
    });
    for(const event of ['ended','emptied'])listen(video,event,finish);
    listen(document,'visibilitychange',()=>{
      if(document.hidden){finish();if(document.pictureInPictureElement===video)sample(true)}
      else sample(true);
    });
    listen(window,'pagehide',finish);
    listen(window,'online',()=>{if(retryTimer)flush(true)});
    sample(true);
    return (save=true)=>{
      stopped=true;clearTimeout(pauseTimer);clearTimeout(retryTimer);
      if(save)finish();
      listeners.forEach(f=>f());
    };
  }
  function attach(video,key,title,doc){
    stopTracking?.();stopTracking=null;
    syncStatus('');
    recorded=video?{video,key,title:title.slice(0,500),doc}:null;
    if(recorded&&epoch)stopTracking=track(recorded,epoch);
  }
  return {accountChanged,attach,player};
}

async function selectRendition(video, item, mode, signal) {
  if(mode==='file') { video.src=item.src;return null; }
  const until=Date.now()+120000;
  let delay=80;
  while(!signal.aborted && Date.now()<until){
    const r=await fetch('/api/hls/'+mode+'/'+item.key,{signal});if(!r.ok)throw Error('无法生成播放列表');
    const data=await r.json();
    signal.throwIfAborted();
    if(data.state==='ready'){
      if(video.canPlayType('application/vnd.apple.mpegurl')) {video.src=data.playlist;return null}
      const {default:Hls}=await import('/vendor/hls-1.7.4.light.min.mjs');
      signal.throwIfAborted();
      if(!Hls.isSupported())throw Error('该浏览器不支持 HLS，请选择原文件');
      const hls=new Hls({maxBufferLength:30,maxMaxBufferLength:60,backBufferLength:15});hls.loadSource(data.playlist);hls.attachMedia(video);return hls;
    }
    if(data.state!=='preparing')throw Error('分段不可用，请使用原文件或在服务器安装 FFmpeg');
    await new Promise(resolve=>{
      function done(){clearTimeout(timer);signal.removeEventListener('abort',done);resolve()}
      const timer=setTimeout(done,delay);
      signal.addEventListener('abort',done,{once:true});
    });
    delay=Math.min(delay*2,1000);
  }
  throw Error('生成分段超时，可切回原文件');
}

// The same controls operate a local HTML5 video or the selected site's live video element.
function mountPlayerControls(area, video, report, accountSettings) {
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const prefs = {rate: 1, forward: 10, back: 10, volume: video.volume, muted: video.muted};
  const seconds = value => Number.isSafeInteger(value) && value > 0;
  try {
    const saved = JSON.parse(localStorage.getItem('ying-player-prefs')) || {};
    if (speeds.includes(saved.rate)) prefs.rate = saved.rate;
    if (Number.isFinite(saved.volume) && saved.volume >= 0 && saved.volume <= 1) prefs.volume = saved.volume;
    if (typeof saved.muted === 'boolean') prefs.muted = saved.muted;
    for (const key of ['forward', 'back']) if (seconds(saved[key])) prefs[key] = saved[key];
  } catch {}
  const guestPrefs={...prefs};
  function save(fields) {
    if(accountSettings?.save(fields,report))return;
    try { localStorage.setItem('ying-player-prefs', JSON.stringify(prefs)); } catch {}
    Object.assign(guestPrefs,fields);
  }
  function element(tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  }
  function action(label, run) {
    const el = element('button', label);
    el.type = 'button';
    el.onclick = run;
    return el;
  }
  const icons = {
    play: 'M8 4.5 20 12 8 19.5Z',
    pause: 'M7 5h3v14H7z M14 5h3v14h-3z',
    back: 'M9 4 5 8l4 3 M5.5 8.5a8 8 0 1 1-1.1 7.5',
    forward: 'm15 4 4 4-4 3 M18.5 8.5a8 8 0 1 0 1.1 7.5',
    sound: 'M3 9h4l5-4v14l-5-4H3z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14',
    muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6 M22 9l-6 6',
    expand: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',
    collapse: 'M9 4v5H4 M20 9h-5V4 M15 20v-5h5 M4 15h5v5',
    settings: 'M4 7h4m5 0h7 M4 17h9m5 0h2 M8 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0'
  };
  function showControl(control, icon, label) {
    control.title = label;
    control.setAttribute('aria-label', label);
    if (control.dataset.icon === icon) return;
    control.dataset.icon = icon;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', icons[icon]);
    svg.append(path); control.replaceChildren(svg);
  }
  function clock(time) {
    if (!Number.isFinite(time)) return '--:--';
    const total = Math.max(0, Math.floor(time));
    const minutes = Math.floor(total / 60);
    const sec = String(total % 60).padStart(2, '0');
    return minutes < 60 ? minutes + ':' + sec :
      Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ':' + sec;
  }

  const bar = element('div');
  bar.className = 'transport';
  const timeline = element('div');
  timeline.className = 'timeline';
  const elapsed = element('output'), duration = element('span'), scrub = element('input');
  scrub.type = 'range'; scrub.min = '0'; scrub.step = '0.1';
  scrub.setAttribute('aria-label', '播放进度');
  scrub.title = '播放进度';
  scrub.oninput = () => { video.currentTime = scrub.valueAsNumber; };
  const track = element('div');
  track.className = 'timeline-track';
  const preview = element('div'), frame = element('canvas'), stamp = element('span');
  preview.className = 'timeline-preview';
  preview.hidden = frame.hidden = true;
  preview.setAttribute('aria-hidden', 'true');
  preview.append(frame, stamp);
  track.append(scrub, preview);
  timeline.append(elapsed, track, duration);

  // Seek a separate, paused decoder so hovering never changes playback or history.
  let decoder, previewTimer, targetTime = 0;
  function closePreview() {
    clearTimeout(previewTimer);
    previewTimer = null;
    preview.hidden = frame.hidden = true;
    if (decoder) {
      decoder.onloadedmetadata = decoder.onloadeddata = decoder.onseeked = decoder.onerror = null;
      decoder.removeAttribute('src');
      decoder.load();
      decoder = null;
    }
  }
  function paintFrame() {
    if (!decoder || decoder.seeking || decoder.readyState < 2 || !decoder.videoWidth) return;
    const scale = Math.min(320 / decoder.videoWidth, 180 / decoder.videoHeight);
    frame.width = Math.max(1, Math.round(decoder.videoWidth * scale));
    frame.height = Math.max(1, Math.round(decoder.videoHeight * scale));
    frame.getContext('2d').drawImage(decoder, 0, 0, frame.width, frame.height);
    frame.hidden = false;
    stamp.textContent = clock(decoder.currentTime);
  }
  function updateFrame() {
    if (!decoder || decoder.error || decoder.readyState < 1 || decoder.seeking) return;
    const target = Math.min(targetTime, Math.max(0, decoder.duration - 0.001));
    if (!Number.isFinite(target)) return;
    if (Math.abs(decoder.currentTime - target) > 0.001) decoder.currentTime = target;
    else if (frame.hidden) paintFrame();
  }
  function requestFrame() {
    previewTimer = null;
    if (!decoder) {
      decoder = element('video');
      decoder.muted = decoder.playsInline = true;
      decoder.preload = 'auto';
      if (video.crossOrigin !== null) decoder.crossOrigin = video.crossOrigin;
      decoder.onloadedmetadata = decoder.onloadeddata = updateFrame;
      decoder.onseeked = () => { paintFrame(); updateFrame(); };
      decoder.onerror = () => { frame.hidden = true; stamp.textContent = clock(targetTime); };
      decoder.src = video.currentSrc;
    } else updateFrame();
  }
  scrub.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons || scrub.disabled || !video.currentSrc) {
      closePreview();
      return;
    }
    const bounds = scrub.getBoundingClientRect();
    const x = Math.max(0, Math.min(bounds.width, event.clientX - bounds.left));
    targetTime = video.duration * x / bounds.width;
    preview.hidden = false;
    preview.style.left = 'clamp(0px, calc(' + x + 'px - var(--preview-width) / 2), calc(100% - var(--preview-width)))';
    if (frame.hidden) stamp.textContent = clock(targetTime);
    if (previewTimer == null) previewTimer = setTimeout(requestFrame, 70);
  });
  for (const event of ['pointerleave', 'pointerdown', 'pointercancel']) scrub.addEventListener(event, closePreview);
  for (const event of ['emptied', 'loadstart', 'error']) video.addEventListener(event, closePreview);

  function togglePlay() {
    if (video.paused || video.ended) {
      video.play().catch(() => report('未能开始播放，请再点一次播放或重新加载视频。'));
    } else video.pause();
  }
  function skip(delta) {
    if (Number.isFinite(video.duration)) {
      video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta));
    }
  }
  const play = action('播放', togglePlay);
  const back = action('', () => skip(-prefs.back));
  const forward = action('', () => skip(prefs.forward));
  play.className = 'play-control';
  back.className = 'back-control';
  forward.className = 'forward-control';
  area.tabIndex = 0;
  area.setAttribute('role','group');
  area.setAttribute('aria-label','视频播放器');
  area.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Space');
  area.onkeydown = event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
        event.target.matches('input, select, summary')) return;
    if (event.key === 'ArrowLeft') skip(-prefs.back);
    else if (event.key === 'ArrowRight') skip(prefs.forward);
    else if (event.code === 'Space' && event.target === area) togglePlay();
    else return;
    event.preventDefault();
  };
  function updateSteps() {
    showControl(back, 'back', '快退 ' + prefs.back + ' 秒');
    showControl(forward, 'forward', '快进 ' + prefs.forward + ' 秒');
    back.dataset.seconds = prefs.back < 100 ? prefs.back : '';
    forward.dataset.seconds = prefs.forward < 100 ? prefs.forward : '';
  }
  const rate = element('select');
  rate.setAttribute('aria-label', '播放倍速');
  rate.title = '播放倍速';
  for (const speed of speeds) rate.add(new Option(speed + '×', String(speed)));
  rate.value = String(prefs.rate);
  function applyRate() {
    video.defaultPlaybackRate = prefs.rate;
    video.playbackRate = prefs.rate;
  }
  rate.onchange = () => { prefs.rate = Number(rate.value); applyRate(); save({rate:prefs.rate}); };
  const sound = element('label'), volume = element('input'), level = element('output');
  sound.className = 'volume-control';
  volume.type = 'range'; volume.min = '0'; volume.max = '100'; volume.step = '1';
  volume.setAttribute('aria-label', '音量');
  volume.title = '音量';
  sound.append(volume, level);
  let lastAudible = prefs.volume || 1;
  function setVolume(value) {
    try { video.volume = value; } catch {}
    if (Math.abs(video.volume - value) > 0.005) {
      volume.disabled = true;
      level.textContent = '使用设备音量键';
      return false;
    }
    return true;
  }
  setVolume(prefs.volume);
  video.muted = prefs.muted;
  function syncVolume() {
    const percent = Math.round(video.muted ? 0 : video.volume * 100);
    volume.value = String(percent);
    volume.setAttribute('aria-valuetext', percent + '%');
    if (!volume.disabled) level.textContent = percent + '%';
    if (video.volume > 0) lastAudible = video.volume;
    const silent = video.muted || !video.volume;
    showControl(mute, silent ? 'muted' : 'sound', silent ? '取消静音' : '静音');
    volume.style.setProperty('--position', percent + '%');
  }
  function storeVolume(commit=true) {
    prefs.volume = video.volume; prefs.muted = video.muted;
    syncVolume(); if(commit)save({volume:prefs.volume,muted:prefs.muted});
  }
  volume.oninput = () => {
    if (setVolume(volume.valueAsNumber / 100)) video.muted = false;
    storeVolume(false);
  };
  volume.onchange=()=>storeVolume();
  const mute = action('静音', () => {
    if (!video.volume) { setVolume(lastAudible); video.muted = false; }
    else video.muted = !video.muted;
    storeVolume();
  });
  mute.className = 'mute-control';
  video.addEventListener('volumechange', syncVolume);
  const full = action('全屏', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled) await area.requestFullscreen();
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    } catch { report('当前浏览器无法进入全屏。'); }
  });
  full.hidden = !document.fullscreenEnabled && !video.webkitEnterFullscreen;
  full.className = 'full-control';
  showControl(full, 'expand', '全屏');
  const setup = element('details');
  setup.className = 'transport-settings';
  const summary = element('summary');
  showControl(summary, 'settings', '跳转设置');
  setup.append(summary);
  const fields = element('div');
  fields.className = 'jump-fields';
  for (const [key, label] of [['back','快退秒数'], ['forward','快进秒数']]) {
    const field = element('label', label), input = element('input');
    input.type = 'number'; input.inputMode = 'numeric'; input.min = '1'; input.step = '1';
    input.value = String(prefs[key]);
    input.oninput = () => {
      if (!seconds(input.valueAsNumber)) return;
      prefs[key] = input.valueAsNumber;
      updateSteps(); save({[key]:prefs[key]});
    };
    input.onblur = () => { input.value = String(prefs[key]); };
    field.append(input); fields.append(field);
  }
  setup.append(fields);
  const row = element('div');
  row.className = 'transport-actions';
  row.append(play, back, forward, mute, sound, rate, setup, full);
  bar.append(timeline, row);
  function updateTime() {
    const seekable = Number.isFinite(video.duration) && video.duration > 0;
    back.disabled = forward.disabled = scrub.disabled = !seekable;
    scrub.max = seekable ? String(video.duration) : '1';
    scrub.value = String(video.currentTime || 0);
    scrub.style.setProperty('--position', (seekable ? scrub.valueAsNumber / video.duration * 100 : 0) + '%');
    elapsed.textContent = clock(video.currentTime);
    duration.textContent = clock(video.duration);
    scrub.setAttribute('aria-valuetext', elapsed.textContent + ' / ' + duration.textContent);
  }
  function updateState() {
    const paused = video.paused || video.ended;
    showControl(play, paused ? 'play' : 'pause', paused ? '播放' : '暂停');
  }
  video.addEventListener('loadedmetadata', applyRate);
  for (const event of ['timeupdate','durationchange','seeking','emptied']) video.addEventListener(event, updateTime);
  for (const event of ['play','pause','ended']) video.addEventListener(event, updateState);
  area.onfullscreenchange = () => {
    showControl(full, document.fullscreenElement ? 'collapse' : 'expand', document.fullscreenElement ? '退出全屏' : '全屏');
  };
  updateSteps(); updateTime(); updateState(); syncVolume(); applyRate();
  area.append(bar);
  accountSettings?.bind(stored=>{
    Object.assign(prefs,stored ? {rate:1,back:10,forward:10,volume:1,muted:false,...stored} : guestPrefs);
    rate.value=String(prefs.rate);applyRate();
    const [backInput,forwardInput]=fields.querySelectorAll('input');
    backInput.value=prefs.back;forwardInput.value=prefs.forward;updateSteps();
    setVolume(prefs.volume);
    // A late account response must not unmute and interrupt inline autoplay on iOS.
    if(!video.autoplay || !video.muted)video.muted=prefs.muted;
    syncVolume();
  });
}

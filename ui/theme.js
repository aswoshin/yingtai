// Shared by the web reader, its sign-in page and the browser extension.
window.YingtaiTheme = (() => {
  const key = 'yingtai-theme';
  const valid = value => value === 'night' || value === 'summer';
  const extension = globalThis.chrome?.runtime?.id ? chrome.storage : null;
  const nativePage = extension && location.protocol === 'https:';
  const listeners = new Set();
  const mounted = new WeakSet();
  let current = 'summer';
  let revision = 0;
  if (!nativePage) {
    try {
      const saved = localStorage.getItem(key);
      if (valid(saved)) current = saved;
    } catch { /* The switch still works when storage is unavailable. */ }
    const url = new URL(location.href);
    const requested = url.searchParams.get('theme');
    if (valid(requested)) {
      current = requested;
      try { localStorage.setItem(key, requested); } catch { /* Private storage. */ }
      url.searchParams.delete('theme');
      history.replaceState(history.state,'',url);
    }
  }

  function paint() {
    if (!nativePage) {
      const root = document.documentElement;
      root.dataset.theme = current;
      root.style.setProperty('--yingtai-canvas', current === 'summer' ? '#f9fcfb' : '#101012');
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = current === 'summer' ? '#f9fcfb' : '#101012';
    }
    for (const listener of listeners) listener(current);
  }

  function apply(value) {
    if (!valid(value)) value = 'night';
    if (current !== value) {
      current = value;
      paint();
    }
  }
  function choose(value) {
    revision++;
    apply(value);
    if (!nativePage) {
      try { localStorage.setItem(key, value); } catch { /* Private storage. */ }
    }
    if (extension) extension.local.set({[key]:value}).catch(() => {});
  }
  function subscribe(listener) {
    listeners.add(listener);
    listener(current);
    return () => listeners.delete(listener);
  }
  function mount(button) {
    if (mounted.has(button)) return;
    mounted.add(button);
    const icon = document.createElement('span');
    icon.className = 'theme-switch-icon';
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'theme-switch-label';
    button.type = 'button';
    button.replaceChildren(icon, label);
    subscribe(theme => {
      const target = theme === 'night' ? '夏日' : '雨夜';
      button.dataset.target = theme === 'night' ? 'summer' : 'night';
      label.textContent = target;
      button.title = '切换到'+target+(theme === 'night' ? '亮色' : '深色')+'主题';
      button.setAttribute('aria-label',button.title);
    });
    button.addEventListener('click', () => choose(current === 'night' ? 'summer' : 'night'));
  }

  paint();
  if (!nativePage) {
    window.addEventListener('storage', event => {
      if (event.storageArea === localStorage && (event.key === key || event.key === null)) {
        revision++;
        apply(event.newValue);
      }
    });
    const init = () => document.querySelectorAll('button.theme-switch').forEach(mount);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
    else init();
  }
  if (extension) {
    extension.local.get(key).then(values => {
      if (!revision && valid(values[key])) apply(values[key]);
    }).catch(() => {});
    extension.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) { revision++; apply(changes[key].newValue); }
    });
  }

  const summerArt = {
    'screening-room.webp':'summer-screening.webp', 'editing-room.webp':'summer-editing.webp',
    'film-archive.webp':'summer-archive.webp', 'camera-lens.webp':'summer-lens.webp', 'film-strip.webp':'summer-strip.webp'
  };
  function artwork(filename, render, {portrait = false} = {}) {
    const narrow = portrait ? matchMedia('(max-width: 760px) and (orientation: portrait)') : null;
    function draw(theme) {
      const usePortrait = narrow?.matches && filename === 'screening-room.webp';
      render(theme === 'summer'
        ? (usePortrait ? 'summer-screening-portrait.webp' : summerArt[filename])
        : filename);
    }
    const resize = () => draw(current);
    narrow?.addEventListener('change',resize);
    const unsubscribe=subscribe(draw);
    return () => { unsubscribe(); narrow?.removeEventListener('change',resize); };
  }
  return {subscribe, mount, artwork, get current() { return current; }};
})();

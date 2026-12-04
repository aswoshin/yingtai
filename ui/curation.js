const Curation = (() => {
  const metrics = {popular:'views', discussion:'comments', favorites:'favorites'};
  const validKey = key => typeof key === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(key);
  const known = value => Number.isFinite(value) && value >= 0;
  const cleanName = value => typeof value === 'string' ? value.trim() : '';
  const placeholder = /^(?:匿名(?:用户)?|未知(?:作者)?|佚名|unknown|anonymous|(?:请先|請先)?(?:登录|登入|登錄)(?:后|後)?(?:可见|可見|查看)|(?:please\s+)?(?:log\s*in|sign\s*in)(?:\s+(?:first|to\s+(?:see|view)(?:\s+(?:this|author|username))?))?)$/iu;
  const readable = name => name && name.length <= 256 && !placeholder.test(name) && !/[\uE000-\uF8FF\uFFFD]/u.test(name);
  const usableName = name => readable(name) && !/[*＊…]|\.{3}/u.test(name);

  function collect(items) {
    const works = new Map();
    for (const row of items) {
      if (!row || !validKey(row.key)) continue;
      let item = works.get(row.key);
      if (!item) {
        item = {...row, sources:[], ranks:{}};
        works.set(row.key, item);
      } else {
        const oldUid = item.authorUid, newUid = row.authorUid;
        if (oldUid && newUid && oldUid !== newUid) item.identityConflict = true;
        if (newUid && !oldUid && row.author) item.author = row.author;
        if (row.title && /\p{Script=Han}/u.test(row.title) && !/\p{Script=Han}/u.test(item.title || '')) {
          item.title = row.title;
        }
        for (const [field, value] of Object.entries(row)) {
          if (item[field] == null || item[field] === '') item[field] = value;
        }
      }
      for (const id of row.sources || []) {
        if (!item.sources.includes(id)) item.sources.push(id);
        const rank = row.ranks?.[id];
        if (Number.isInteger(rank) && rank > 0 && (!item.ranks[id] || rank < item.ranks[id])) {
          item.ranks[id] = rank;
        }
      }
    }
    return [...works.values()];
  }

  function ranked(items, field) {
    return items.filter(item => known(item[field])).sort((a, b) => b[field] - a[field]);
  }

  function selections(items, {sort = 'popular', limit = 8} = {}) {
    const field = metrics[sort] || metrics.popular;
    return ranked(collect(items), field).slice(0, Math.max(0, limit));
  }

  const day = 86400000, beijingOffset = 8 * 3600000;
  const dayStart = t => Math.floor((t + beijingOffset) / day) * day - beijingOffset;
  function absoluteTime(value) {
    if (Number.isFinite(value)) return {start:value, end:value};
    if (typeof value !== 'string') return null;
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(value.trim());
    if (!m) return null;
    const [, y, month, d, h, min, s, ms, zone] = m;
    const midnight = Date.UTC(+y, month-1, +d);
    const checked = new Date(midnight);
    if (checked.getUTCMonth() !== month-1 || checked.getUTCDate() !== +d || h>23 || min>59 || s>59) return null;
    let offset = beijingOffset;
    if (zone?.toUpperCase() === 'Z') offset = 0;
    else if (zone) {
      const hours = Number(zone.slice(1,3)), minutes = Number(zone.slice(-2));
      if (hours>23 || minutes>59) return null;
      offset = (zone[0] === '-' ? -1 : 1) * (hours*60+minutes) * 60000;
    }
    const start = midnight-offset + (Number(h||0)*3600 + Number(min||0)*60 + Number(s||0))*1000 +
      Number((ms||'').padEnd(3, '0'));
    return {start, end:h == null ? start+day-1 : start, dateOnly:h == null};
  }

  function elapsedRange(item) {
    const text = String(item.added || '').trim().toLowerCase();
    if (/^(刚刚|剛剛|just now)$/.test(text)) return [0,60000];
    const m = /^(\d+(?:\.\d+)?)\s*(个月|個月|分钟|分鐘|小[时時]|年|月|周|週|天|日|秒|years?|yrs?|y|months?|mos?|weeks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s*(?:之前|以前|前|ago)?$/i.exec(text);
    // Source.hours is derived from added and loses the displayed unit. Never
    // substitute it when a source string is present but cannot be interpreted.
    if (!m) return !text && known(item.hours) ? [item.hours*3600000,(item.hours+1)*3600000] : null;
    const amount = Number(m[1]), unit = m[2], precision = 10 ** -(m[1].split('.')[1]?.length || 0);
    let shortest, longest;
    if (/^(年|y)/.test(unit)) { shortest=365*day; longest=366*day; }
    else if (/^(个月|個月|月|mo)/.test(unit)) { shortest=28*day; longest=31*day; }
    else {
      shortest = /^(周|週|w)/.test(unit) ? 7*day : /^(天|日|d)/.test(unit) ? day :
        /^(小时|小時|h)/.test(unit) ? 3600000 : /^(秒|s)/.test(unit) ? 1000 : 60000;
      longest = shortest;
    }
    return [amount*shortest, (amount+precision)*longest];
  }

  function uploadTime(item, observedAt) {
    const exact = absoluteTime(item.publishedAt) || absoluteTime(item.added);
    if (exact) return exact.start;
    const elapsed = elapsedRange(item);
    const anchor = item.observedRange?.[1] ?? observedAt;
    return elapsed && Number.isFinite(anchor) ? anchor - (/^(\d+(?:\.\d+)?)\s*(个月|個月|月|mo)/i.test(item.added) ? parseFloat(item.added)*30*day : elapsed[0]) : -Infinity;
  }

  function newestFirst(items, observedAt = Date.now()) {
    return items.sort((a,b) => uploadTime(b,observedAt) - uploadTime(a,observedAt) ||
      a.key.localeCompare(b.key));
  }

  function periodSelections(items, {sort='popular', period='today', asOf=Date.now(), limit=8} = {}) {
    const anchor = absoluteTime(typeof asOf?.getTime === 'function' ? asOf.getTime() : asOf);
    const days = {today:1, week:7, month:30}[period];
    if (!anchor || !days) throw Error('精选时间范围无效');
    const end = anchor.end, start = dayStart(end) - (days-1)*day;
    const included = [];
    let unknown = 0;
    for (const item of collect(items)) {
      const observed = item.observedRange || [anchor.start,anchor.end];
      let time = absoluteTime(item.publishedAt) || absoluteTime(item.added);
      if (!time) {
        const age = elapsedRange(item);
        if (!age || !observed.every(Number.isFinite) || observed.length !== 2 || observed[0]>observed[1]) {
          unknown++;
          continue;
        }
        time = {start:observed[0]-age[1]+1, end:observed[1]-age[0]};
      }
      // A date-only listing for the observation day was already published
      // when it was observed; don't fabricate a time within that day.
      if (time.dateOnly) time.end = Math.min(time.end, observed[1]);
      if (time.end < time.start || time.end < start || time.start > Math.min(end,observed[1])) continue;
      if (time.start < start || time.end > end) unknown++;
      else included.push(item);
    }
    const ordered = ranked(included, metrics[sort] || metrics.popular);
    return {items:ordered.slice(0, Math.max(0,limit)), unknown, eligible:ordered.length};
  }

  function creators(items, sort = 'popular') {
    const works = collect(items), groups = new Map();
    let excludedWorks = 0;
    for (const work of works) {
      const uid = String(work.authorUid || '').trim(), name = cleanName(work.author);
      if (work.identityConflict || (!uid && !usableName(name))) {
        excludedWorks++;
        continue;
      }
      const kind = uid ? 'uid' : 'name';
      const id = kind + ':' + (uid || name);
      let group = groups.get(id);
      if (!group) {
        group = {id, kind, uid, name:readable(name) ? name : '', works:[], sources:[]};
        groups.set(id, group);
      }
      if (!usableName(group.name) && usableName(name)) group.name = name;
      group.works.push(work);
      for (const source of work.sources) {
        if (!group.sources.includes(source)) group.sources.push(source);
      }
    }
    const result = [...groups.values()];
    for (const group of result) {
      const mostViewed = ranked(group.works, 'views')[0];
      const mostDiscussed = ranked(group.works, 'comments')[0];
      group.workCount = group.works.length;
      group.peakViews = mostViewed?.views ?? null;
      group.peakComments = mostDiscussed?.comments ?? null;
      group.featured = (sort === 'discussion' ? mostDiscussed : mostViewed) || group.works[0];
      if (!group.name) group.name = 'UP 主 · UID ' + (group.uid.length > 10 ? '…' + group.uid.slice(-8) : group.uid);
    }
    const field = sort === 'productive' ? 'workCount' : sort === 'discussion' ? 'peakComments' : 'peakViews';
    result.sort((a, b) => (b[field] ?? -1) - (a[field] ?? -1));
    return {creators:result, totalWorks:works.length, excludedWorks};
  }

  async function load(mode, signal) {
    const response = await fetch('/api/discovery?mode='+encodeURIComponent(mode), {signal});
    if (!response.ok) throw Error('片库读取失败');
    return response.json();
  }
  async function resolveCreators(items) {
    return {items,attempted:0,resolved:0,reused:0};
  }
  return {load,resolveCreators,creators,periodSelections,newestFirst,uploadTime,selections};
})();

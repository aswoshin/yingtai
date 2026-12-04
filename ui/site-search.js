// One query can be sent directly to a work, creator or tag search.
function createSiteSearch({node, button, initialScope, initialQuery, navigate}) {
  const form = node('form','site-search');
  form.id = 'site-search';
  form.setAttribute('role','search');
  const field = node('input');
  field.type = 'search';
  field.autocomplete = 'off';
  field.enterKeyHint = 'search';
  field.value = initialQuery;
  const bar = node('div','search-entry');
  const submit = node('button','search-submit');
  submit.type = 'submit';
  submit.setAttribute('aria-label','提交搜索');
  const options = node('div','search-options');
  options.id = 'search-options';
  options.setAttribute('role','group');
  options.setAttribute('aria-label','选择搜索范围');
  const trigger = button('', () => {
    if (form.classList.contains('is-open')) close(true);
    else open();
  }, 'search-launch');
  trigger.title = '搜索';
  trigger.setAttribute('aria-label','打开搜索');
  trigger.setAttribute('aria-controls',form.id);
  const scopes = [['videos','作品'], ['search_users','创作者'], ['tags','标签']];
  let scope = initialScope;
  const choices = scopes.map(([id,label]) => {
    const choice = button('', () => {
      select(id);
      if (field.value.trim()) navigate(id, field.value.trim());
      else field.focus();
    },'search-choice');
    choice.value = id;
    choice.append(node('span','',label));
    options.append(choice);
    return choice;
  });
  function select(value) {
    scope = value;
    const label = scopes.find(([id])=>id===value)[1];
    field.placeholder = value === 'videos' ? '搜索作品、创作者或标签' : '搜索'+label;
    field.setAttribute('aria-label',field.placeholder);
    for (const choice of choices) choice.setAttribute('aria-pressed',String(choice.value===scope));
  }
  function updateChoices() {
    const hasQuery = Boolean(field.value.trim());
    for (const [i,choice] of choices.entries()) {
      choice.firstChild.textContent = (hasQuery ? '搜索' : '')+scopes[i][1];
      choice.title = hasQuery ? '在'+scopes[i][1]+'中搜索「'+field.value.trim()+'」' : '选择搜索'+scopes[i][1];
    }
  }
  function setOpen(value) {
    form.classList.toggle('is-open',value);
    options.hidden = !value;
    trigger.setAttribute('aria-expanded',String(value));
    trigger.setAttribute('aria-label',value ? '关闭搜索' : '打开搜索');
  }
  function open(value) {
    if (value) select(value);
    setOpen(true);
    updateChoices();
    field.focus();
  }
  function close(restore) {
    setOpen(false);
    if (restore && trigger.getClientRects().length) trigger.focus();
    else if (restore) field.focus();
  }
  bar.append(field,submit);
  form.append(bar,options);
  select(scope);
  setOpen(false);
  field.addEventListener('focus',()=>{setOpen(true);updateChoices()});
  field.addEventListener('click',()=>setOpen(true));
  field.addEventListener('input',()=>{setOpen(true);updateChoices()});
  form.addEventListener('submit',e=>{
    e.preventDefault();
    const keyword=field.value.trim();
    if (keyword) navigate(scope,keyword);
    else open();
  });
  form.addEventListener('keydown',e=>{
    if (e.isComposing || e.keyCode===229) return;
    if (e.key==='Escape') {
      e.preventDefault();
      if (trigger.getClientRects().length) close(true);
      else {
        field.focus();
        setOpen(false);
      }
    }
    if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    setOpen(true);
    const index = choices.indexOf(e.target);
    const next = index < 0 ? choices.findIndex(choice=>choice.value===scope)
      : (index + (e.key==='ArrowDown' ? 1 : -1) + choices.length) % choices.length;
    choices[next].focus();
  });
  function closeOutside(e) {
    const path = e.composedPath();
    if (!path.includes(form) && !path.includes(trigger)) setOpen(false);
  }
  document.addEventListener('pointerdown',closeOutside);
  document.addEventListener('focusin',closeOutside);
  return {form, trigger, open};
}

'use strict';
const studies = [
  {name:'温海午后', author:'Andy Arbeit', id:'screening'},
  {name:'富士山的黄昏', author:'Seungmin Yoon', id:'editing'},
  {name:'驶过镰仓', author:"Marco D’Abramo", id:'lens'}
];
const films = studies.map(film => ({...film, src:'assets/'+film.id+'.mp4', poster:'assets/'+film.id+'.jpg', time:'0:06'}));
const byId = id => document.getElementById(id);
const watch = byId('watch');
const video = watch.querySelector('video');
const report = message => { byId('status').textContent = message; };
mountPlayerControls(watch.querySelector('.player'), video, report);
function screen(film) {
  byId('title').textContent = film.name;
  report('');
  video.poster = film.poster || '';
  video.src = film.src;
  watch.showModal();
  video.play().catch(() => report('点击播放以开始放映。'));
}
watch.addEventListener('close', () => { video.pause(); video.removeAttribute('src'); video.load(); });
byId('close').onclick = () => watch.close();
byId('first').onclick = () => screen(films[0]);
function render() {
  const grid = byId('grid');
  const query = byId('search').value.trim().toLocaleLowerCase();
  grid.replaceChildren();
  for (const film of films.filter(f => (f.name+' '+f.author).toLocaleLowerCase().includes(query))) {
    const button = document.createElement('button');
    button.className = 'card';
    const poster = document.createElement('span');
    poster.className = 'poster';
    if (film.poster) {
      const img = document.createElement('img');
      img.src = film.poster; img.alt = ''; poster.append(img);
    }
    const time = document.createElement('small');
    time.textContent = film.time || '本机'; poster.append(time);
    const title = document.createElement('strong');
    title.textContent = film.name;
    const credit = document.createElement('em');
    credit.textContent = film.author;
    button.append(poster, title, credit);
    button.onclick = () => screen(film);
    grid.append(button);
  }
  byId('empty').hidden = grid.childElementCount > 0;
}
byId('search').oninput = render;
byId('files').onchange = event => {
  const additions = Array.from(event.target.files, file => ({
    name:file.name, author:'本地文件', src:URL.createObjectURL(file)
  }));
  films.push(...additions);
  event.target.value = '';
  byId('search').value = '';
  render();
  byId('catalog').scrollIntoView();
};
render();

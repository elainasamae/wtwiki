import { vehicleMatcher } from './nicknames';
import type { Vehicle } from '../tree/types';
import { chineseSite, siteLanguage, uiText, type SiteLanguage } from './site-language';

declare const VEHICLE_FINDER_INDEX: string;
type Entry = [string,string,string,string,string,string,string,string,string];
const cn = () => chineseSite || /^zh/.test(document.documentElement.lang);
const SEARCH_PLACEHOLDER: Record<SiteLanguage, string> = {
  zh: '搜索全站载具，支持中文名、绰号和 ID',
  'zh-TW': '搜尋全站載具，支援中文名、綽號與 ID',
  en: 'Find a vehicle by name, nickname or ID',
  ru: 'Поиск техники по названию, прозвищу или ID',
  de: 'Fahrzeug nach Name, Spitzname oder ID suchen',
  fr: 'Rechercher un véhicule par nom, surnom ou ID',
  es: 'Buscar un vehículo por nombre, apodo o ID',
  pt: 'Buscar um veículo por nome, apelido ou ID',
  pl: 'Szukaj pojazdu po nazwie, pseudonimie lub ID',
  ja: '名称・愛称・ID で兵器を検索',
  ko: '이름, 별명 또는 ID로 차량 검색',
};
const tr = (a: string, b: string) => {
  if (siteLanguage === 'zh') return a;
  const translated = uiText(a);
  return translated !== a ? translated : (cn() ? a : b);
};
const searchPlaceholder = () => {
  const key = '搜索全站载具，支持中文名、绰号和 ID';
  const translated = uiText(key);
  if (siteLanguage === 'zh') return key;
  if (translated !== key) return translated;
  return SEARCH_PLACEHOLDER[siteLanguage] ?? SEARCH_PLACEHOLDER.en;
};
const label = (v:Entry) => v[cn()?3:4];
const nation = (v:Entry) => v[cn()?5:6];
const cache = new Map<string, Promise<any>>();
async function read<T>(path:string):Promise<T> {
  if (!cache.has(path)) cache.set(path,fetch('/'+path).then(res=>{
    if(!res.ok) throw Error('Data unavailable');
    return res.json();
  }).catch(error=>{cache.delete(path);throw error;}));
  return cache.get(path)!;
}
type Country = {code:string;name:string;name_en:string;types:Record<string,unknown>};
async function directory():Promise<Entry[]> {
  if(typeof VEHICLE_FINDER_INDEX !== 'undefined') return read(VEHICLE_FINDER_INDEX);
  const [index,names]=await Promise.all([read<{countries:Country[]}>('countries.json'),read<any>('vehicle-names-zh.json')]);
  return (await Promise.all(index.countries.flatMap(c=>Object.keys(c.types).map(async type=>{
    const tree=await read<{vehicles:Vehicle[]}>(c.code+'-'+type+'.json');
    return tree.vehicles.map(v=>[v.unit_id,c.code,type,names.vehicles[v.unit_id]||v.vehicle,
      names.english?.[v.unit_id]||v.vehicle,c.name,c.name_en,v.rank,v.battle_rating_rb] as Entry);
  })))).flat();
}
function node<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',text=''){
  const el=document.createElement(tag);el.className=cls;el.textContent=text;return el;
}
const prefix=()=>location.pathname.match(/^\/(zh-tw|en|ja|ko|ru|de|fr|pl|pt|es)\//)?.[0] || '/';
function href(v:Entry,mode='rb'){
  return prefix()+'tree/?'+new URLSearchParams({vehicle:v[0],country:v[1],type:v[2],mode});
}
function picker(root:HTMLElement){
  root.classList.add('vf-picker');
  const input=node('input'),list=node('div','vf-list'),status=node('div','vf-status');
  input.type='search';input.autocomplete='off';
  const syncPlaceholder=()=>{input.placeholder=searchPlaceholder();input.setAttribute('aria-label',input.placeholder);};
  syncPlaceholder();
  window.addEventListener('wt-site-texts',syncPlaceholder);
  status.setAttribute('role','status');
  const icon=node('span','vf-magnifier');icon.setAttribute('aria-hidden','true');
  root.append(icon,input,list);list.hidden=true;
  let generation=0,active=-1;
  const close=()=>{++generation;list.hidden=true;active=-1;};
  async function update(){
    const q=input.value.trim();close();if(!q)return;
    const stamp=generation;
    status.textContent=tr('正在查找…','Searching…');list.replaceChildren(status);list.hidden=false;
    try {
      const data=await directory();if(generation!==stamp)return;
      const match=vehicleMatcher(q);
      const hits=data.filter(v=>match(v[0],v[3],v[4]));
      const score=(v:Entry)=>[v[3],v[4],v[0]].some(n=>n.toLowerCase()===q.toLowerCase())?0:
        label(v).toLowerCase().startsWith(q.toLowerCase())?1:2;
      hits.sort((a,b)=>score(a)-score(b)||label(a).localeCompare(label(b)));
      status.textContent=hits.length? (cn()?`找到 ${hits.length} 个结果`:`${hits.length} results`) : tr('没有匹配的载具','No matching vehicles');
      let start=0;
      function more(){
        for (const v of hits.slice(start,start+35)){
          const row=node('a');
          row.href=href(v);
          row.append(node('strong','',label(v)),node('small','',[nation(v),v[7],v[8]?'RB '+v[8]:''].filter(Boolean).join(' · ')));
          list.append(row);
        }
        start+=35;
      }
      more();list.onscroll=()=>{if(list.scrollTop+list.clientHeight>=list.scrollHeight-64&&start<hits.length)more()};
    } catch {if(stamp===generation)status.textContent=tr('载具目录暂时不可用，请重试','Vehicle list unavailable. Try again.')}
  }
  input.oninput=update;input.onfocus=update;
  root.addEventListener('focusout',e=>{if(!root.contains(e.relatedTarget as Node|null))close()});
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'&&!list.hidden){e.preventDefault();e.stopPropagation();close();return}
    const rows=list.querySelectorAll('a');if(list.hidden||!rows.length)return;
    if(e.key==='Enter'){e.preventDefault();rows[Math.max(active,0)].click();return}
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();rows[active]?.classList.remove('is-active');
    active=(active+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
    rows[active].classList.add('is-active');rows[active].scrollIntoView({block:'nearest'});
  };
}
export function mountFinder(el:HTMLDivElement|null){if(el&&!el.childElementCount)picker(el)}

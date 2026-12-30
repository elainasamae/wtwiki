import packs from '../tree/storePacks.json';
import { vehicleMatcher } from './nicknames';
import { battleRatingLabel } from '../tree/battleRatings';
import type { Mode, Vehicle } from '../tree/types';
import { readVehicleDetail } from '../tree/detailData';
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
const OTHER_PLACEHOLDER: Record<SiteLanguage, string> = {
  zh: '搜索另一辆载具',
  'zh-TW': '搜尋另一輛載具',
  en: 'Find the other vehicle',
  ru: 'Найти другую технику',
  de: 'Zweites Fahrzeug suchen',
  fr: 'Rechercher un autre véhicule',
  es: 'Buscar otro vehículo',
  pt: 'Buscar outro veículo',
  pl: 'Znajdź drugi pojazd',
  ja: '比較する兵器を検索',
  ko: '비교할 차량 검색',
};
const tr = (a: string, b: string) => {
  if (siteLanguage === 'zh') return a;
  const translated = uiText(a);
  return translated !== a ? translated : (cn() ? a : b);
};
const searchPlaceholder = (choose: boolean) => {
  const key = choose ? '搜索另一辆载具' : '搜索全站载具，支持中文名、绰号和 ID';
  const translated = uiText(key);
  if (siteLanguage === 'zh') return key;
  if (translated !== key) return translated;
  return (choose ? OTHER_PLACEHOLDER : SEARCH_PLACEHOLDER)[siteLanguage] ?? (choose ? OTHER_PLACEHOLDER.en : SEARCH_PLACEHOLDER.en);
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
function picker(root:HTMLElement,choose?:(v:Entry)=>void,exclude=''){
  root.classList.add('vf-picker');
  const input=node('input'),list=node('div','vf-list'),status=node('div','vf-status');
  input.type='search';input.autocomplete='off';
  const syncPlaceholder=()=>{input.placeholder=searchPlaceholder(!!choose);input.setAttribute('aria-label',input.placeholder);};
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
      const hits=data.filter(v=>v[0]!==exclude&&match(v[0],v[3],v[4]));
      const score=(v:Entry)=>[v[3],v[4],v[0]].some(n=>n.toLowerCase()===q.toLowerCase())?0:
        label(v).toLowerCase().startsWith(q.toLowerCase())?1:2;
      hits.sort((a,b)=>score(a)-score(b)||label(a).localeCompare(label(b)));
      status.textContent=hits.length? (cn()?`找到 ${hits.length} 个结果`:`${hits.length} results`) : tr('没有匹配的载具','No matching vehicles');
      let start=0;
      function more(){
        for (const v of hits.slice(start,start+35)){
          const row=choose?node('button'):node('a');
          if(row instanceof HTMLAnchorElement)row.href=href(v);
          else {row.type='button';row.onclick=()=>{close();input.value='';choose!(v)}}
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
    const rows=list.querySelectorAll<HTMLElement>('a,button');if(list.hidden||!rows.length)return;
    if(e.key==='Enter'){e.preventDefault();rows[Math.max(active,0)].click();return}
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();rows[active]?.classList.remove('is-active');
    active=(active+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
    rows[active].classList.add('is-active');rows[active].scrollIntoView({block:'nearest'});
  };
  return input;
}
export function mountFinder(el:HTMLDivElement|null){if(el&&!el.childElementCount)picker(el)}
function text(v:unknown,suffix=''){
  return v==null||v===''?'—':(typeof v==='number'?v.toLocaleString('en-US'):String(v))+suffix;
}
async function facts(v:Entry,mode:Mode){
  const id=v[0], tree=await read<{vehicles:Vehicle[]}>(v[1]+'-'+v[2]+'.json');
  const item=tree.vehicles.find(x=>x.unit_id===id);if(!item)throw Error('Missing vehicle');
  const tab=(name:string)=>readVehicleDetail(read,name,id,'vehicle-'+name+'.json').catch(()=>null);
  const [s,a]:any[]=await Promise.all([tab('specifications'),v[2]==='ground'?tab('ammunition'):null]);
  const br=mode==='trb'?'rb':mode==='tsb'?'sb':mode;
  const speed=(val:any)=>{const x=val?.[br]??val?.rb??val;const max=x?.maximum??x;return typeof max==='object'?'—':text(max,' km/h')};
  const pen=(distance:number)=>{
    let value=0,round='';
    for(const r of a?.ammunition||[]){
      if(r.weapon_index>0) continue;
      for(const p of r.penetration_profiles||[]){
        const mm=p.penetration_mm?.find((x:any)=>x.distance_m===distance)?.by_angle?.['0'];
        if(typeof mm==='number'&&mm>value){value=mm;round=cn()?r.name_zh||r.name:r.name;}
      }
    }
    return value?`${value} mm · ${round}`:'—';
  };
  const reload=s?.reload;
  const pack=Object.entries(packs.units).find(([,ids])=>(ids as string[]).includes(id))?.[0];
  const usd=pack&&(packs.prices as Record<string,number>)[pack];
  const cost=item.purchase_ge?text(item.purchase_ge,' GE'):usd?'$'+usd.toFixed(2):text(item.purchase_sl,' SL');
  return [nation(v)+' · '+v[7],battleRatingLabel(item,br),text((cn()?s?.main_gun?.name_zh:null)??s?.main_gun?.name??a?.weapon),
    pen(10),pen(500),pen(1000),text(s?.protection?.hull,' mm'),text(s?.protection?.turret,' mm'),
    speed(s?.forward_speed??s?.maximum_speed),speed(s?.reverse_speed),reload?text(reload.basic)+' / '+text(reload.aces,' s'):'—',
    text(item.squadron_research_rp||item.research_rp,item.squadron_research_rp?tr(' 联队经验',' squadron points'):' RP'),
    cost];
}
export async function openCompare(id:string,initial:Mode) {
  const dlg=node('dialog','vf-dialog'),top=node('div','vf-top'),exit=node('button','','×');
  const title=tr('载具对比','Compare vehicles');dlg.setAttribute('aria-label',title);exit.setAttribute('aria-label',tr('关闭','Close'));
  const mode=node('select');mode.setAttribute('aria-label',tr('战斗模式','Battle mode'));
  for(const code of ['ab','rb','sb'])mode.add(new Option(code.toUpperCase(),code));
  mode.value=initial==='trb'?'rb':initial==='tsb'?'sb':initial;
  top.append(node('h2','',title),mode,exit);exit.onclick=()=>dlg.close();
  const pick=node('div'),table=node('div','vf-table'),note=node('p','vf-note');
  dlg.append(top,pick,table,note);document.body.append(dlg);dlg.onclose=()=>dlg.remove();dlg.showModal();
  const labels=cn()?['国家 · 等级','权重','主武器','穿深 · 10 m','穿深 · 500 m','穿深 · 1 km','车体装甲','炮塔装甲','最高速度','倒车速度','装填 · 基础 / 王牌','研发','购买原价']:
   ['Nation · Rank','BR','Primary weapon','Pen. · 10 m','Pen. · 500 m','Pen. · 1 km','Hull armor','Turret armor','Top speed','Reverse speed','Reload · Base / Ace','Research','List price'];
  let generation=0;
  try{
    const first=(await directory()).find(v=>v[0]===id);
    if(!first)throw Error();
    const pair=[first];
    const draw=async()=>{
      const stamp=++generation;table.replaceChildren(node('span','',tr('载具','Vehicle')));
      for(const v of pair){const a=node('a','',label(v));a.href=href(v,mode.value);table.append(a)}
      if(!pair[1])table.append(node('span','',tr('请选择第二辆','Choose another')));
      note.textContent=tr('正在读取资料…','Loading…');
      const values=await Promise.all(pair.map(v=>facts(v,mode.value as Mode).catch(()=>null)));
      if(generation!==stamp)return;
      labels.forEach((name,i)=>table.append(node('span','',name),node('b','',values[0]?.[i]??'—'),node('b','',values[1]?.[i]??'—')));
      note.textContent=values.some(v=>!v)?tr('部分资料加载失败，请重新选择。','Some data failed to load. Try again.'):
        tr('穿深取主炮在 0° 时各距离的最高值。装甲按正面 / 侧面 / 背面列出。— 表示无数据或不适用。','Highest primary gun penetration at 0° at each distance. Armor is front / side / rear. — means unavailable or not applicable.');
    };
    mode.onchange=draw;picker(pick,v=>{pair[1]=v;void draw()},id).focus();void draw();
  }catch{note.textContent=tr('载具目录暂时不可用，请重试','Vehicle list unavailable. Try again.')}
}

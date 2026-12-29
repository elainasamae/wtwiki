export {proceeds} from '../market/proceeds';
export const difficulties=['arcade','realistic','simulation'];
export const translate=(a:string,b:string)=>/^zh/.test(document.documentElement.lang)?a:b;
export function modeName(diff:string) {
 const i=difficulties.indexOf(diff);
 const words:Record<string,string[]>={'zh-CN':['街机','历史','全真'],zh:['街机','历史','全真'],'zh-TW':['街機','歷史','全真'],en:['Arcade','Realistic','Simulator'],ru:['Аркада','Реализм','Симулятор'],ja:['アーケード','リアリスティック','シミュレーター'],ko:['아케이드','리얼리스틱','시뮬레이터'],fr:['Arcade','Réaliste','Simulation'],de:['Arcade','Realistisch','Simulator'],es:['Arcade','Realista','Simulador'],pt:['Arcade','Realista','Simulador'],pl:['Zręcznościowe','Realistyczne','Symulacyjne']};
 return (words[document.documentElement.lang]||words.en)[i]+' '+['AB','RB','SB'][i];
}
export function rateMode(mode:string) {
 const [type,diff]=mode.split('_');
 return translate(type==='air'?'空战':'陆战',type==='air'?'Air ':'Ground ')+modeName(diff);
}
export function validDifficulty(v:string|null){return v&&difficulties.includes(v)?v:'realistic'}
export const ratings=Array.from({length:44},(_,i)=>(1+i/3).toFixed(1));
export function accepts(label:string|undefined,br:string) {
 if(!br)return true;
 const values=label?.match(/\d+(?:\.\d+)?/g)?.map(Number);
 return !!values?.length&&Number(br)>=values[0]&&(label?.endsWith('+')||Number(br)<=(values[1]??values[0]));
}

import * as T from 'three';
import { listDrafts } from './drafts';
import { fleet } from './fleet';
import { englishWorkshop, paintText } from './language';

export const say = (cn:string,en:string) => {
  if (!englishWorkshop) return cn;
  const translated = paintText(cn);
  return translated !== cn ? translated : en;
};
export const scenes = () => [say('标准','Studio'),say('雪地','Snow'),say('沙漠','Desert'),say('丛林','Jungle')];
export function controlsForStudio(current:string,change:(id:string)=>void) {
  const row=document.createElement('div');row.className='studio-bar';
  const select=document.createElement('select');
  select.setAttribute('aria-label',say('预览场景','Preview scene'));
  scenes().forEach((title,i)=>select.add(new Option(title,String(i))));
  select.disabled=true;
  function control(cn:string,en:string){
    const el=document.createElement('button');el.type='button';el.textContent=say(cn,en);return el;
  }
  const label=document.createElement('label');
  label.append(say('场景','Scene'),select);
  const list=control('我的草稿','My drafts'),files=control('本地涂装','Local skin');
  files.title=say('预览 WT Live ZIP 或 UserSkins 文件夹','Preview a WT Live ZIP or UserSkins folder');
  files.disabled=true;
  row.append(label,files,list);
  document.querySelector('.paint-panel')!.prepend(row);
  list.onclick=async()=>{
    const dialog=document.createElement('dialog');
    dialog.className='paint-dialog studio-drafts';
    dialog.setAttribute('aria-label',list.textContent!);
    const header=document.createElement('h2'),close=control('关闭','Close');
    close.onclick=()=>dialog.close();
    header.append(list.textContent!,close);dialog.append(header);
    const hint=document.createElement('p');hint.textContent=say('正在读取本机草稿…','Reading drafts on this device…');
    dialog.append(hint);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
    try{
      const items=(await listDrafts()).filter(([id])=>Object.hasOwn(fleet,id));
      hint.textContent=items.length?say('保存在当前浏览器，点击载具继续编辑。','Saved in this browser. Choose a vehicle to resume.'):say('此浏览器还没有草稿。','No drafts in this browser yet.');
      for(const [id,time] of items) {
        const b=control(fleet[id].name,fleet[id].name),stamp=document.createElement('small');
        stamp.textContent=(current===id?say('当前 · ','Current · '):'')+new Date(time).toLocaleString(englishWorkshop?'en-US':'zh-CN');
        b.append(stamp);b.onclick=()=>{dialog.close();if(id!==current)change(id)};
        dialog.append(b);
      }
    }catch{hint.textContent=say('浏览器无法读取草稿。','Draft storage is unavailable.')}
  };
  return {select,files};
}

/** Match the light on both sides of the model in the editor and in local skin previews. */
export function studioLights(scene: T.Scene, underfill: number) {
  const light = new T.DirectionalLight(0xfff6ed, 2.4);
  const skyLight = new T.HemisphereLight(0xffffff, 0xc3c9da, 2.1);
  const look = new T.Vector3();
  scene.onBeforeRender = (_, __, eye) => {
    const { x, z } = eye.getWorldDirection(look).negate();
    const level = Math.hypot(x, z) || 1;
    light.position.set((x / level) * 5, 6, (z / level) * 5);
    light.updateMatrixWorld();
  };
  scene.add(light, skyLight);
  if (underfill) {
    const glow = new T.DirectionalLight(0xffffff, underfill);
    glow.position.set(-2, -6, -2);
    scene.add(glow);
  }
  return { light, skyLight };
}

// Static scenery is rendered behind the actual 3D model, never into its UV layers.
export function environment(scene:T.Scene, sun:T.DirectionalLight, sky:T.HemisphereLight, grid:T.GridHelper, bounds:T.Box3) {
  const back=scene.background,original={color:sun.color.clone(),hemisphere:sky.color.clone(),ground:sky.groundColor.clone(),
    sun:sun.intensity,sky:sky.intensity};
  const scenery=new T.Group();
  scene.add(scenery);
  let background:T.CanvasTexture|undefined;
  const textures:T.Texture[]=[];
  function clear(){
    background?.dispose();background=undefined;
    for(const texture of textures)texture.dispose();textures.length=0;
    const disposed=new Set<T.Material|T.BufferGeometry>();
    scenery.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose();if(o instanceof T.Mesh){disposed.add(o.geometry);disposed.add(o.material)}});
    for(const obj of disposed)obj.dispose();
    scenery.clear();
  }
  function apply(index:number){
    clear();
    grid.visible=index===0;
    if(!index){
      scene.background=back;sun.color.copy(original.color);sky.color.copy(original.hemisphere);sky.groundColor.copy(original.ground);
      sun.intensity=original.sun;sky.intensity=original.sky;return;
    }
    const snow=index===1, sand=index===2;
    const [zenith,horizon,soil,far,near,top,bottom,direct]=[
      ['#78a7d2','#f1f7ff','#d9e6f2','#a8bed6','#7792ae','#e1eeff','#ccdcee','#fff9ef'],
      ['#839fb0','#ffdfaa','#d8ad76','#d6a26c','#ae7349','#e6efff','#c58a55','#ffe2ae'],
      ['#6696aa','#d4dfb8','#566240','#7e9b74','#3b624a','#c6ddd6','#55714a','#f7eac1']
    ][index-1];
    const c=document.createElement('canvas');c.width=1536;c.height=768;
    const ctx=c.getContext('2d')!, grad=ctx.createLinearGradient(0,65,0,475);
    grad.addColorStop(0,zenith);grad.addColorStop(.74,horizon);grad.addColorStop(1,soil);
    ctx.fillStyle=grad;ctx.fillRect(0,0,c.width,c.height);
    let seed=93;const rand=()=>((seed=seed*16807%2147483647)/2147483647);
    for(let i=0;i<3;i++){
      ctx.fillStyle=[far,near,soil][i];ctx.beginPath();ctx.moveTo(0,c.height);
      for(let x=0;x<=c.width;x+=4){
        const a=x*Math.PI*2/c.width;
        ctx.lineTo(x,340+i*37+(Math.sin(a*4+i)+Math.cos(a*9+i))*(sand?10:21)/(1+i)+(sand?0:rand()*8));
      }
      ctx.lineTo(c.width,c.height);ctx.fill();
    }
    background=new T.CanvasTexture(c);background.colorSpace=T.SRGBColorSpace;
    background.mapping=T.EquirectangularReflectionMapping;scene.background=background;
    sky.color.set(top);sky.groundColor.set(bottom);sun.color.set(direct);
    sun.intensity=sand?3.25:snow?2.5:1.9;sky.intensity=snow?2.26:sand?1.82:1.58;
    const size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
    const spacing=Math.max(1,Math.max(size.x,size.z)/21);
    const earth=document.createElement('canvas');earth.width=earth.height=512;
    const base=earth.getContext('2d')!;
    base.fillStyle=soil;base.fillRect(0,0,512,512);
    for(let i=0;i<5600;i++){
      const x=rand()*512,y=rand()*512,r=rand()**5*24+1;
      base.fillStyle=rand()<.5?'rgba(255,255,255,0.068)':'rgba(39,47,56,0.05)';
      base.beginPath();base.ellipse(x,y,r,sand?r*.19:r*.62,0,0,Math.PI*2);base.fill();
    }
    const grain=new T.CanvasTexture(earth);grain.wrapS=grain.wrapT=T.RepeatWrapping;
    grain.repeat.set(14,14);grain.colorSpace=T.SRGBColorSpace;textures.push(grain);
    const plane=new T.Mesh(new T.CircleGeometry(115*spacing,80),new T.MeshBasicMaterial({map:grain}));
    plane.rotation.x=-Math.PI/2;plane.position.y=grid.position.y-.04;scenery.add(plane);
    const contact=document.createElement('canvas');contact.width=contact.height=128;
    const shade=contact.getContext('2d')!,fade=shade.createRadialGradient(64,64,8,64,64,64);
    fade.addColorStop(0,'#101a29b0');fade.addColorStop(.5,'#101a2966');fade.addColorStop(1,'#101a2900');
    shade.fillStyle=fade;shade.fillRect(0,0,128,128);
    const shadowMap=new T.CanvasTexture(contact);textures.push(shadowMap);
    const shadow=new T.Mesh(new T.PlaneGeometry(size.x*1.4,size.z*1.48),new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false}));
    shadow.rotation.x=-Math.PI/2;shadow.position.set(center.x,plane.position.y+.008,center.z);scenery.add(shadow);
    const mat=new T.MeshLambertMaterial({color:'white',flatShading:true});
    const count=sand?100:snow?120:180;
    const landscape=new T.InstancedMesh(sand?new T.IcosahedronGeometry(1,1):snow?new T.ConeGeometry(1,2,7):new T.IcosahedronGeometry(1,1),mat,count);
    const caps=snow?new T.InstancedMesh(new T.ConeGeometry(1,2,7),mat,count):undefined;
    const matrix=new T.Object3D();
    for(let j=0;j<count;j++){
      const angle=rand()*Math.PI*2, r=(31+rand()*44)*spacing,h=.8+rand()*(sand?2:snow?5:9);
      matrix.position.set(Math.cos(angle)*r,grid.position.y+(sand?-.55:h*.65),Math.sin(angle)*r);
      matrix.scale.set(h*(sand?4:snow?.35:.75),h,h*(sand?2:snow?.35:.76));
      matrix.rotation.y=angle;matrix.updateMatrix();
      landscape.setMatrixAt(j,matrix.matrix);
      if(caps){
        matrix.position.y+=h*.3;matrix.scale.multiplyScalar(.78);matrix.updateMatrix();
        caps.setMatrixAt(j,matrix.matrix);caps.setColorAt(j,new T.Color('#bccfde'));
      }
      landscape.setColorAt(j,new T.Color(sand?'#e3b27b':snow?'#577d83':'#426539').multiplyScalar(.7+rand()*.55));
    }
    scenery.add(landscape);if(caps)scenery.add(caps);
  }
  return {apply,clear,scenery};
}

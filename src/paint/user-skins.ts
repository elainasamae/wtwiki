import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { DDSLoader } from 'three/addons/loaders/DDSLoader.js';
import { unzipSync } from 'fflate';
import { environment, scenes, say } from './studio';

const MiB=1024*1024;
const leaf=(path:string)=>path.replace(/\\/g,'/').split('/').pop()!.toLowerCase();
const normal=(path:string)=>leaf(path).replace(/\*$/,'').replace(/\.(tga|dds|png|jpe?g)$/,'').replace(/(_c|_d|_a)$/,'');
const bad=()=>new Error(say('涂装文件过大、格式不受支持或已损坏。','Skin is too large, unsupported or damaged.'));
type Source=Map<string,Blob>;
export async function userFiles(files: File[]):Promise<Source>{
  const entries:Source=new Map();
  let total=0;
  const keep=(file:string,size:number)=>{
    if(!/\.(blk|dds|tga|png|jpe?g)$/i.test(file)||/(?:^|\/)(__MACOSX|\.{1,2})\//i.test(file))return false;
    if(size>(/\.blk$/i.test(file)?1:100)*MiB||(total+=size)>240*MiB)throw bad();
    return true;
  };
  if(files.length===1&&/\.zip$/i.test(files[0].name)) {
    if(files[0].size>200*MiB)throw bad();
    const archive=unzipSync(new Uint8Array(await files[0].arrayBuffer()),{
      filter:({name,originalSize})=>keep(name,originalSize)
    });
    for(const [name,bytes] of Object.entries(archive)){
      if(entries.has(leaf(name)))throw Error(say('请选择只包含一套涂装的文件夹。','Please select a single skin folder.'));
      entries.set(leaf(name),new Blob([bytes.slice()]));
    }
  } else for(const f of files) if(keep(f.name,f.size)){
    if(entries.has(leaf(f.name)))throw Error(say('请选择一套涂装的子文件夹。','Choose one skin subfolder.'));
    entries.set(leaf(f.name),f);
  }
  return entries;
}
export async function bindingsForSkin(files:Source,parts:string[]){
  const rules=new Map<string,string>();
  const add=(from:string,to:string)=>{
    if(!files.has(leaf(to))||/_(n|normal|norm|ao|damaged|damage|mg|nm)\*?$/i.test(from))return;
    const part=parts.find(p=>p.toLowerCase()===normal(from)||normal(p)===normal(from));
    if(part)rules.set(part,leaf(to));
  };
  for(const path of files.keys())if(!path.endsWith('.blk'))add(path,path);
  for(const [path,file] of files)if(path.endsWith('.blk')){
    const source=(await file.text()).replace(/\/\/[^\r\n]*/g,'');
    for(const block of source.matchAll(/(?:replace_tex|set_tex)\s*\{([^{}]*)\}/gi)){
      const from=block[1].match(/\bfrom\s*:\s*t\s*=\s*"([^"]+)"/i)?.[1];
      const to=block[1].match(/\bto\s*:\s*t\s*=\s*"([^"]+)"/i)?.[1];
      if(from&&to)add(from,to);
    }
  }
  return rules;
}
async function texture(file:Blob,path:string,renderer:T.WebGLRenderer) {
  let map:T.Texture;
  const check=(w:number,h:number)=>{if(!w||!h||Math.max(w,h)>Math.min(renderer.capabilities.maxTextureSize,8192)||w*h>20e6)throw bad()};
  if(path.endsWith('.dds')){
    const bytes=await file.arrayBuffer(),header=new DataView(bytes);
    check(header.getUint32(16,true),header.getUint32(12,true));
    if(header.getUint32(28,true)>16)throw bad();
    const data=new DDSLoader().parse(bytes,true);
    if(!data.mipmaps.length||data.isCubemap)throw bad();
    if(data.format===T.RGBAFormat){
      map=new T.DataTexture(data.mipmaps[0].data as Uint8Array<ArrayBuffer>,data.width,data.height);
    } else {
      renderer.extensions.has('WEBGL_compressed_texture_s3tc');
      renderer.extensions.has('EXT_texture_compression_bptc');
      const formats=renderer.getContext().getParameter(renderer.getContext().COMPRESSED_TEXTURE_FORMATS);
      if(!Array.from(formats).includes(data.format))throw Error(say('此设备不支持该 DDS 压缩格式。','This DDS format is unsupported on this device.'));
      map=new T.CompressedTexture(data.mipmaps,data.width,data.height,data.format as T.CompressedPixelFormat);
    }
  } else if(path.endsWith('.tga')){
    const bytes=await file.arrayBuffer(),header=new DataView(bytes);
    check(header.getUint16(12,true),header.getUint16(14,true));
    if(![2,10].includes(header.getUint8(2))||![24,32].includes(header.getUint8(16)))throw bad();
    const data=new TGALoader().parse(bytes);
    map=new T.DataTexture(data.data as Uint8Array<ArrayBuffer>,data.width,data.height);
    map.flipY=true;
  } else {
    const image=await createImageBitmap(file);
    check(image.width,image.height);
    map=new T.Texture(image);
  }
  map.wrapS=map.wrapT=T.RepeatWrapping;map.minFilter=map.magFilter=T.LinearFilter;
  map.colorSpace=T.SRGBColorSpace;map.needsUpdate=true;return map;
}

/** A separate viewer shares geometry only. It never writes to project layers or the draft store. */
export async function previewSkin(files:File[], model:T.Object3D, slots:Record<string,string>, camo:(mat:string)=>string|undefined, sceneIndex:number){
  const source=await userFiles(files),parts=[...new Set(Object.values(slots))];
  const names=Object.keys(slots).map(camo).filter((c):c is string=>!!c);
  const rules=await bindingsForSkin(source,parts.concat(names));
  if(!rules.size)throw Error(say('未匹配到当前载具的彩色贴图，请先选择对应载具。','No color textures matched. Select the corresponding vehicle first.'));
  const view=document.createElement('dialog');view.className='paint-dialog studio-skin';
  const head=document.createElement('h2'),close=document.createElement('button'),select=document.createElement('select');
  close.textContent=say('关闭','Close');head.append(say('涂装预览','Skin preview'),select,close);
  scenes().forEach((s,i)=>select.add(new Option(s,String(i))));select.value=String(sceneIndex);
  select.setAttribute('aria-label',say('场景','Scene'));
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  const tip=document.createElement('p'),scene=new T.Scene(),copy=model.clone(true),box=new T.Box3().setFromObject(copy);
  const maps=new Map<string,T.Texture>(),materials=new Set<T.Material>();
  const grid=new T.GridHelper(40,40,0x8796a6,0xb8c3cf);grid.position.y=box.min.y-.02;
  const sun=new T.DirectionalLight(0xfff6ed,2.4),sky=new T.HemisphereLight(0xffffff,0xc3c9da,2.1);
  sun.position.set(5,8,6);scene.add(copy,grid,sun,sky);
  const env=environment(scene,sun,sky,grid,box);
  const camera=new T.PerspectiveCamera(36,1,.03,500),controls=new OrbitControls(camera,renderer.domElement);
  const free=()=>{
    controls.dispose();env.clear();grid.dispose();
    for(const mat of materials)mat.dispose();
    for(const m of maps.values()){(m.image as ImageBitmap)?.close?.();m.dispose()}
    renderer.dispose();view.remove();
  };
  try{
    if(rules.size>36)throw bad();
    let pixels=0;
    for(const name of new Set(rules.values())){
      const tex=await texture(source.get(name)!,name,renderer);maps.set(name,tex);
      const size=tex.image as {width:number;height:number}; pixels+=size.width*size.height;
      if(pixels>64e6)throw bad();
    }
    const used=new Set<string>();
    copy.traverse(obj=>{
      if(!(obj instanceof T.Mesh))return;
      const mat=obj.material as T.MeshStandardMaterial;
      const part=slots[mat.name];if(!part)return;
      const key=rules.get(part)||rules.get(camo(mat.name)||'');
      if(key)used.add(part);
      const next=new T.MeshStandardMaterial({map:key?maps.get(key):mat.map,color:key?0xffffff:mat.color,roughness:.78,side:mat.side});
      if(key&&!rules.has(part)&&obj.geometry.attributes.uv1){
        const repeated=next.map!.clone();repeated.channel=1;repeated.needsUpdate=true;next.map=repeated;
        next.addEventListener('dispose',()=>repeated.dispose());
      }
      materials.add(next);obj.material=next;
    });
    if(!used.size)throw bad();
    tip.textContent=say(`已匹配 ${used.size}/${parts.length} 个部件 · 拖动旋转，滚轮缩放。只预览彩色贴图，不覆盖草稿。`,
      `${used.size}/${parts.length} parts · Drag to rotate, scroll to zoom. Color preview only. Draft unchanged.`);
    view.append(head,renderer.domElement,tip);document.body.append(view);view.showModal();
    close.onclick=()=>view.close();const center=box.getCenter(new T.Vector3()),radius=box.getSize(new T.Vector3()).length()/2;
    controls.target.copy(center);controls.minDistance=radius*.25;controls.maxDistance=radius*7;
    const draw=()=>renderer.render(scene,camera);
    const resize=()=>{
      const width=renderer.domElement.clientWidth,height=renderer.domElement.clientHeight;if(!width||!height)return;
      renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();draw();
    };
    env.apply(sceneIndex);resize();
    camera.position.copy(center).addScaledVector(new T.Vector3(1,.55,1.2).normalize(),radius*3.25/Math.min(camera.aspect,1));
    controls.update();draw();select.onchange=()=>{env.apply(+select.value);draw()};
    controls.addEventListener('change',draw);window.addEventListener('resize',resize);
    view.onclose=()=>{window.removeEventListener('resize',resize);free()};
  }catch(e){free();throw e}
}

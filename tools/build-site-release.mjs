import { build } from 'vite';
import { build as bundle } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const commit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if (execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim()) throw Error('Commit changes before building a release');
const out = path.resolve('artifacts/releases',commit);
if (fs.existsSync(out)) throw Error('Use an empty staging directory for each commit');
fs.mkdirSync(out,{recursive:true});
const routes = ['', 'account','blacklist','replays','player','market','map','tree','gamedata','missiles','missiles/3d'];
// Build without copying public data or running plugins that write to the development dist directory.
await build({plugins:[{name:'stage-only',configResolved(c){
 c.plugins = c.plugins.filter(p=>!['moved-pages-build','copy-third-party-notices'].includes(p.name));
}}],build:{outDir:out,copyPublicDir:false,rollupOptions:{output:{
 entryFileNames:'assets/release-[name]-[hash].js',chunkFileNames:'assets/release-[name]-[hash].js',assetFileNames:'assets/release-[name]-[hash][extname]'
}}}});
const entries={};
for(const route of routes){
 const html=fs.readFileSync(path.join(out,route,'index.html'),'utf8');
 const entry=html.match(/<script[^>]+src="(\/assets\/release-[\w.-]+\.js)"/)?.[1];
 if(!entry)throw Error(route);
 entries[route]={entry,preloads:[...html.matchAll(/<link rel="modulepreload"[^>]*href="(\/assets\/release-[\w.-]+\.js)"/g)].map(m=>m[1])};
}
await bundle({entryPoints:['src/self-host/official-player-profiles.ts'],platform:'node',target:'node22',format:'esm',bundle:true,outfile:path.join(out,'profile.mjs')});
for (const file of ['Data/weapon-icons/cache','tools/update-modifications.mjs','deploy/site-release.py']) fs.cpSync(file,path.join(out,path.basename(file)),{recursive:true});
const paintOut=out+'-paint';
execFileSync(process.execPath,['tools/build-paint-preview.mjs',paintOut]);
const editor='paint/'+fs.readdirSync(path.join(paintOut,'paint')).find(x=>x.endsWith('.js'));
fs.mkdirSync(path.join(out,'paint'),{recursive:true});
fs.copyFileSync(path.join(paintOut,editor),path.join(out,editor));
const mistel=JSON.parse(fs.readFileSync('Data/germany-aviation-mods.json')).vehicles.ju_88g_1_mistel;
const hashes={};
for (const dir of ['assets','cache','paint']) for (const f of fs.readdirSync(path.join(out,dir))) {
 if (dir === 'paint' && 'paint/'+f !== editor) continue;
 const body=fs.readFileSync(path.join(out,dir,f));
 hashes[dir+'/'+f]=createHash('sha256').update(body).digest('hex');
}
fs.writeFileSync(path.join(out,'release.json'), JSON.stringify({commit,entries,hashes,editor,mistel,catalog:JSON.parse(fs.readFileSync('deploy/catalog/revision.json'))}));
console.log(out);

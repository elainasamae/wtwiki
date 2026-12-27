"""Apply one verified client and profile adapter to an existing WTWIKI release."""
import os,sys,re,gzip,hashlib,json,subprocess as sp,fcntl,time,datetime,http.client
from pathlib import Path as P
root=P('/var/www/war-thunder-tech-tree')
current=root/'current'
old=current.resolve(strict=True)
stage=P(__file__).resolve().parent
meta=json.loads((stage/'release.json').read_bytes())
commit=meta['commit']
assert re.fullmatch('[0-9a-f]{40}',commit)
new=root/'releases'/(datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ-')+commit[:12])
server=P('/opt/wt-accounts/app/site-server.mjs')
updater=P('/opt/wt-datamine-update/tools/update-modifications.mjs')
def run(*a):sp.run(a,check=True,timeout=240)
def sha(b):return hashlib.sha256(b).hexdigest()
def replace(p,b):
 tmp=p.with_name('.'+p.name+'.'+commit[:12])
 with tmp.open('xb') as f:f.write(b)
 tmp.chmod(0o644)
 if p.exists():
  st=p.stat()
  os.chown(tmp,st.st_uid,st.st_gid)
  tmp.chmod(st.st_mode&0o777)
  run('chcon','--reference='+str(p),tmp)
 os.replace(tmp,p)
def switch(target):
 tmp=root/('.link-'+commit[:12])
 os.symlink(target,tmp)
 run('chcon','-h','--reference='+str(current),tmp)
 os.replace(tmp,current)
def request(url):
 c=http.client.HTTPConnection('127.0.0.1',11444,timeout=10)
 try:
  c.request('GET',url,headers={'Host':'wtwikiapp.com','Accept-Encoding':'identity'})
  r=c.getresponse()
  return r.status,r.read()
 finally:c.close()
def verify():
 for attempt in range(25):
  try:
   if request('/api/player-profile?nickname=')[0]==400:break
  except OSError: pass
  time.sleep(1)
 else:raise RuntimeError('profile route not ready')
 for route,item in meta['entries'].items():
  status,html=request('/'+(route+'/' if route else ''))
  assert status==200 and item['entry'].encode() in html,route
  status,b=request(item['entry'])
  assert status==200 and sha(b)==meta['hashes'][item['entry'][1:]],route
 run('/usr/local/sbin/wt-pages','verify')
def page(path,item):
 h=path.read_text()
 h,n=re.subn(r'(<script type="module" crossorigin src=")/assets/[\w.-]+\.js"',lambda m:m[1]+item['entry']+'"',h)
 assert n==1,(path,n)
 h=re.sub(r'<link rel="modulepreload"[^>]*href="/assets/[\w.-]+\.js"[^>]*>','',h)
 links=''.join('<link rel="modulepreload" crossorigin href="'+s+'">' for s in item['preloads'])
 return h.replace('</head>',links+'</head>').encode()
def prepare():
 assert old.parent==root/'releases' and current.resolve()==old and not new.exists()
 assert old.name==sys.argv[2]
 for key,f in [('model','shot/.wtwiki-model-set'),('vehicle','.wtwiki-vehicle-data')]:
  assert (old/f).resolve().name==meta['catalog'][key],key
 changes={}
 for route,item in meta['entries'].items():
  for lang in ['','de','en','fr','ja','ko','pl','pt','ru','es','zh-tw']:
   p=old/lang/route/'index.html'
   changes[p.relative_to(old)]=page(p,item)
 editor=meta['editor']
 paint=(old/'paint/index.html').read_text()
 paint,n=re.subn(r'/paint/editor-[\w-]+\.js','/'+editor,paint)
 assert n>=1
 changes[P('paint/index.html')]=paint.encode()
 for file,h in meta['hashes'].items():
  assert re.fullmatch(r'(assets|cache|paint)/[\w.-]+',file)
  b=(stage/file).read_bytes()
  assert sha(b)==h
  p=P('weapon-icons')/file if file.startswith('cache/') else P(file)
  if (old/p).is_file() and sha((old/p).read_bytes())==h: continue
  assert not (old/p).exists() or file=='cache/index.json',file
  changes[p]=b
 p=P('germany-aviation-mods.json')
 d=json.loads((old/p).read_bytes())
 if not d['vehicles'].get('ju_88g_1_mistel'):
  d['vehicles']['ju_88g_1_mistel']=meta['mistel']
  changes[p]=(json.dumps(d,ensure_ascii=False,indent=2)+'\n').encode()
 before=server.read_bytes()
 text=before.decode()
 # Keep the production-only routing, quotas, maps and replay integrations.
 marker='// WTWIKI public profile adapter'
 if marker not in text:
  key='path.pathname === "/api/player-profile/admin" ?'
  assert text.count(key)==1 and 'path.pathname === "/api/player-profile" ?' not in text
  text=marker+'\nimport { createOfficialPlayerProfiles as wtProfiles } from "./wt-public-profile.mjs";\nconst publicProfiles=wtProfiles();\n'+text.replace(key,'path.pathname === "/api/player-profile" ? await publicProfiles.handler(request) : '+key)
  key='await squadronNames(await replaySession.query(request))'
  assert text.count(key)==1
  text=text.replace(key,'await publicProfiles.enrich('+key+')')
 (stage/'check.mjs').write_text(text)
 run('node','--check',stage/'check.mjs')
 run('node','--check',stage/'profile.mjs')
 run('node','--check',stage/'update-modifications.mjs')
 print('validated',old.name,len(changes),flush=True)
 return changes,text.encode()
assert sys.argv[1] in ('check','apply')
with open('/run/wt-release.lock','r') as lock:
 fcntl.flock(lock,fcntl.LOCK_EX)
 changes,backend=prepare()
 if sys.argv[1]=='check':sys.exit()
 run('cp','-a','--reflink=auto','-T',old,new)
 files=[]
 for rel,b in changes.items():
  p=new/rel
  assert p.resolve()==p and new in p.parents
  replace(p,b)
  files.append(p)
  gz=P(str(p)+'.gz')
  if gz.exists() or p.suffix in ('.js','.css'):
   replace(gz,gzip.compress(b,mtime=0))
   files.append(gz)
  assert not P(str(p)+'.br').exists(),p
 run('restorecon','-F',new,*files)
 # Service files and web versions are kept together for rollback.
 module=server.with_name('wt-public-profile.mjs')
 updates={module:(stage/'profile.mjs').read_bytes(),server:backend,updater:(stage/'update-modifications.mjs').read_bytes()}
 saved={p:p.read_bytes() if p.exists() else None for p in updates}
 backup=P('/var/backups/wtwiki')/new.name
 backup.mkdir(mode=0o700,parents=True)
 for p,b in saved.items():
  if b is not None:(backup/p.name).write_bytes(b)
 (backup/'previous').write_text(str(old))
 (backup/'release.json').write_bytes((stage/'release.json').read_bytes())
 try:
  for p,b in updates.items():replace(p,b)
  run('restorecon','-F',module)
  run('systemctl','restart','wt-site.service')
  switch(new)
  fcntl.flock(lock,fcntl.LOCK_UN)
  for attempt in range(3):
   assert current.resolve()==new
   try:
    run('/usr/local/sbin/wt-pages','sync')
    break
   except sp.CalledProcessError:
    if attempt==2:raise
    time.sleep(4)
  assert current.resolve()==new
  verify()
 except BaseException:
  fcntl.flock(lock,fcntl.LOCK_EX)
  assert current.resolve() in (old,new)
  if current.resolve()==new:switch(old)
  for p,b in saved.items():
   if b is not None:replace(p,b)
   elif p.exists():p.unlink()
  run('systemctl','restart','wt-site.service')
  fcntl.flock(lock,fcntl.LOCK_UN)
  run('/usr/local/sbin/wt-pages','sync')
  print('rollback',old.name,flush=True)
  raise
 print('ACTIVE',new.name,'previous',old.name,flush=True)


"""Send a verified build over an existing SSH connection. Default is a dry run."""
import argparse,hashlib,io,json,re,subprocess,tarfile
from pathlib import Path
def publish(cmd,previous,apply=False):
    root=Path(__file__).resolve().parents[1]
    assert re.fullmatch(r'[a-zA-Z0-9._-]+',previous)
    revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root).decode().strip()
    bundle=root/'artifacts/releases'/revision
    manifest=json.loads((bundle/'release.json').read_bytes())
    assert manifest['commit']==revision
    assert not subprocess.check_output(['git','status','--porcelain'],cwd=root)
    content=io.BytesIO()
    with tarfile.open(fileobj=content,mode='w:gz') as tar:
        for file in ['site-release.py','release.json','profile.mjs','update-modifications.mjs',*manifest['hashes']]:
            assert re.fullmatch(r'(?:assets/|paint/|cache/)?[\w.-]+',file)
            tar.add(bundle/file,arcname=file,recursive=False)
    raw=content.getvalue()
    digest=hashlib.sha256(raw).hexdigest()
    mode='apply' if apply else 'check'
    command=('set -eu; umask 077; d=$(mktemp -d /var/tmp/wtwiki-release-XXXXXXXX); cd "$d"; '
             f'cat > bundle.tgz; echo "{digest}  bundle.tgz" | sha256sum -c -; '
             f'tar xzf bundle.tgz; umask 022; python3 -I -u site-release.py {mode} {previous}')
    subprocess.run([*cmd,command],input=raw,check=True,timeout=1100)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('host')
    parser.add_argument('previous')
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    publish(['ssh','-o','BatchMode=yes','--',args.host],args.previous,args.apply)

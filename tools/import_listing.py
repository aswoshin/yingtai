"""Convert a saved or publicly accessible listing into a local catalog."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import urljoin, urlencode, urlsplit
from urllib.request import Request, urlopen

ROOT=Path(__file__).resolve().parents[1]

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('source',help='Saved HTML file or public HTTPS list URL')
    parser.add_argument('--site',help='HTTPS site root for links in a saved document')
    parser.add_argument('--output',type=Path,default=ROOT/'media'/'imported.json')
    args=parser.parse_args()
    remote=args.source.startswith('https://')
    site=args.site or (args.source if remote else '')
    if urlsplit(site).scheme!='https' or not urlsplit(site).hostname: parser.error('Supply an HTTPS site with --site')
    if remote:
        req=Request(args.source,headers={'User-Agent':'Yingtai/1.0 catalog reader','Accept':'text/html'})
        with urlopen(req,timeout=15) as response:
            raw=response.read(8*1024*1024+1)
            if len(raw)>8*1024*1024: parser.error('Listing exceeds 8 MiB')
    else: raw=Path(args.source).read_bytes()
    with tempfile.NamedTemporaryFile(suffix='.html') as temp:
        temp.write(raw);temp.flush()
        result=subprocess.run(['cargo','run','--quiet','--locked','--manifest-path',str(ROOT/'rust/Cargo.toml'),'--',temp.name],check=True,stdout=subprocess.PIPE)
    rows=json.loads(result.stdout)
    if not rows: parser.error('No supported film cards in this document. Existing catalog preserved.')
    output=args.output
    existing=json.loads(output.read_text()) if output.exists() else []
    catalog={r['key']:r for r in existing}
    for row in rows:
        page=urljoin(site,'/view_video.php?'+urlencode({'viewkey':row['key']}))
        key='page-'+hashlib.sha256(page.encode()).hexdigest()[:24]
        card={field:row[field] for field in ('title','author','duration','views','comments','favorites','sourceTags','hd','original') if row.get(field) is not None}
        thumb=urljoin(site,row['thumb']) if row.get('thumb') else ''
        card.update(key=key,page=page,thumb=thumb if thumb.startswith('https://') else '')
        catalog[key]=card
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=output.parent,delete=False) as tmp:
        json.dump(list(catalog.values()),tmp,ensure_ascii=False,indent=2)
    os.replace(tmp.name,output)
    print(f'{len(rows)} cards imported into {output}')
if __name__=='__main__': main()

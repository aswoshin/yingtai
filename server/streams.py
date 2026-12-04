"""Serve original or low-bandwidth HLS for media owned by this installation."""
import shutil
from types import SimpleNamespace
from pathlib import Path

import library
from mobile_stream import MobileStreams

class LocalMedia:
    def entry(self, version):
        key,_,stamp=version.rpartition('-')
        pair=library.index().files.get('/media/'+key+'/src')
        path=library.within(*pair) if pair else None
        if not path: return SimpleNamespace(started=False)
        st=path.stat()
        signature=library.identifier(f'{st.st_ino}:{st.st_mtime_ns}:{st.st_size}')
        return SimpleNamespace(started=stamp==signature,path=path)
    def wait_total(self, entry, timeout):
        return entry.path.stat().st_size

cache=LocalMedia()
engines={mode:MobileStreams(cache,library.DATA/('hls-'+mode),original=mode=='original') for mode in ('original','mobile')}
def status(mode,key):
    pair=library.index().files.get('/media/'+key+'/src')
    path=library.within(*pair) if pair else None
    if not path or not shutil.which('ffmpeg'): return {'state':'unavailable'}
    st=path.stat()
    version=key+'-'+library.identifier(f'{st.st_ino}:{st.st_mtime_ns}:{st.st_size}')
    state=engines[mode].status(version,allow_growing=True)
    return {'state':state, 'playlist':f'/hls/{mode}/{version}/index.m3u8'}

"""Generate a small HLS rendition on demand from the authenticated media cache."""
import logging
import re
from pathlib import Path
import shutil
import subprocess
import threading
import time

PLAYLIST = 'index.m3u8'


class MobileStreams:
    def __init__(self, cache, root, *, original=False):
        self.original = original
        self.cache = cache
        self.root = Path(root)
        self.lock = threading.Lock()
        self.active = None
        self.publishing = None
        self.failed = {}

    def status(self, key, allow_growing=False):
        directory = self.root / key
        with self.lock:
            if (directory / 'complete').is_file():
                return 'ready'
            if self.active == key:
                if allow_growing and self.publishing == key and (directory / PLAYLIST).is_file():
                    return 'ready'
                return 'preparing'
            if time.monotonic() < self.failed.get(key, 0):
                return 'failed'
            entry = self.cache.entry(key)
            if not entry.started:
                return 'failed'
            if self.active is None:
                self.active = key
                threading.Thread(target=self._build, args=(key, entry), daemon=True).start()
            return 'preparing'

    def _build(self, key, entry):
        directory = self.root / key
        try:
            # An unfinished rendition from a stopped service cannot be reused.
            self.root.mkdir(parents=True, exist_ok=True)
            if directory.exists():
                shutil.rmtree(directory)
            directory.mkdir()
            if self.original:
                with self.lock:
                    self.publishing = key
            self._prune(directory)
            total = self.cache.wait_total(entry, timeout=45)
            if not total:
                raise OSError('视频长度暂不可用')
            progressive = False
            if not entry.path.is_file():
                start = b''.join(self.cache.read_range(entry, 0, min(total,4096)-1))
                progressive = b'moov' in start
                if not progressive:
                    with entry.cond:
                        if not entry.cond.wait_for(lambda: entry.done, timeout=240) or entry.error:
                            raise OSError('视频索引尚未就绪')
            args = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error',
                    '-protocol_whitelist','file,pipe','-threads','2','-i', 'pipe:0' if progressive else str(entry.path),
                    '-map','0:v:0','-map','0:a:0?']
            if self.original:
                args += ['-c','copy']
            else:
                args += ['-vf',
                    'fps=20,scale=320:320:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1',
                    '-filter_threads','1','-threads','2','-c:v','libx264','-preset','veryfast',
                    '-profile:v','baseline','-pix_fmt','yuv420p','-b:v','128k','-maxrate','150k',
                    '-bufsize','240k','-g','40','-sc_threshold','0',
                    '-c:a','aac','-ac','1','-ar','32000','-b:a','24k']
            args += ['-f','hls','-hls_time','2','-hls_playlist_type','event' if self.original else 'vod',
                    '-hls_flags','independent_segments+temp_file',
                    '-hls_segment_filename','s%06d.ts',PLAYLIST]
            with subprocess.Popen(args, cwd=directory,
                                  stdin=subprocess.PIPE if progressive else subprocess.DEVNULL) as proc:
                try:
                    if progressive:
                        for block in self.cache.read_range(entry, 0, total-1, idle_timeout=90):
                            proc.stdin.write(block)
                        proc.stdin.close()
                    if proc.wait(timeout=1800):
                        raise OSError('转码失败')
                finally:
                    if proc.poll() is None:
                        proc.kill()
            if '#EXT-X-ENDLIST' not in (directory / PLAYLIST).read_text():
                raise OSError('分段未完成')
            (directory / 'complete').touch()
        except (OSError, subprocess.SubprocessError) as exc:
            logging.warning('Mobile rendition %s: %s', key, exc)
            with self.lock:
                self.failed[key] = time.monotonic() + 45
        finally:
            with self.lock:
                self.publishing = None
                self.active = None

    def _prune(self, active):
        used = 0
        # Keep the newest finished renditions within a separate 1 GiB budget.
        for folder in sorted(self.root.iterdir(), key=lambda p:p.stat().st_mtime, reverse=True):
            if folder == active or not folder.is_dir():
                continue
            size = sum(p.stat().st_size for p in folder.iterdir() if p.is_file())
            if used+size > 1024**3 or folder.stat().st_mtime < time.time()-7*86400:
                shutil.rmtree(folder)
            else:
                used += size

    def file(self, key, filename):
        directory = self.root / key
        with self.lock:
            if not (directory / 'complete').is_file() and self.publishing != key:
                raise FileNotFoundError(filename)
        return directory / filename

    def with_sizes(self, key, data):
        directory=self.root/key
        def add_size(match):
            name=match[0].decode()
            return f'{name}?bytes={(directory/name).stat().st_size}'.encode()
        return re.sub(rb'(?m)^s[0-9]+\.ts$',add_size,data)

    def read(self, key, filename):
        data = self.file(key, filename).read_bytes()
        if filename == PLAYLIST:
            # Completed renditions made by the previous encoder use an EVENT header.
            if b'#EXT-X-ENDLIST' in data:
                data = data.replace(b'PLAYLIST-TYPE:EVENT', b'PLAYLIST-TYPE:VOD')
            else:
                data = data.replace(b'#EXT-X-PLAYLIST-TYPE:EVENT', b'#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-START:TIME-OFFSET=0')
            return 'application/vnd.apple.mpegurl', data
        return 'video/mp2t', data

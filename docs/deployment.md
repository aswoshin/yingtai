# Deploy Yingtai · 映台部署手册

[English overview](../README.md) · [中文概览](../README.zh-CN.md)

## Start

Run `python3 server/serve.py` from the checkout with Python 3.10 or newer. The default address is `127.0.0.1:9171`. Use `--port` to change it. FFmpeg on the service PATH enables optional HLS renditions. Original files play independently of FFmpeg when the browser supports their codec.

容器部署执行 `docker compose up -d --build`，随后打开 [本机映台](http://127.0.0.1:9171/)。更新代码后再次执行同一命令。Compose 将媒体以只读方式挂载并单独保存数据。Python 直跑时可用 `YINGTAI_MEDIA_DIR` 与 `YINGTAI_DATA_DIR` 指定绝对路径。

| Setting | Default | Contents |
| --- | --- | --- |
| `YINGTAI_MEDIA_DIR` | `./media` | Films, posters, sidecars, catalogs |
| `YINGTAI_DATA_DIR` | `./data` | SQLite database, optional password hash and HLS cache |
| `YINGTAI_PUBLIC_X` | disabled | Set to `1` to enable the external directory |
| `X_BEARER_TOKEN` | unset | Optional official X API token for recent search |

## Catalog

例：将 `media/Studio A/Evening.mp4`、`Evening.jpg` 和 `Evening.json` 放在同一文件夹。扫描支持 MP4、M4V、WebM、MOV 与 OGV；具体解码支持由浏览器决定。侧车文件内容如下：

```json
{
  "title": "Evening train",
  "author": "Studio A",
  "duration": "04:12",
  "publishedAt": "2026-11-19",
  "sourceTags": ["摄影", "旅行"]
}
```

For external media, create `media/catalog.json`. Replace the reserved example addresses with HTTPS URLs you have permission to publish. Choose a unique stable key of 1–64 ASCII letters, digits, underscores or hyphens. A source-page URL can stand alone. Dates accept ISO strings or epoch milliseconds. Supply numerical metrics such as `views`, `comments` or `favorites` only when known. HLS generation applies to local files.

```json
[
  {
    "key": "evening-train",
    "title": "Evening train",
    "author": "Studio A",
    "src": "https://media.example.org/evening.mp4",
    "thumb": "https://media.example.org/evening.jpg",
    "page": "https://media.example.org/films/evening",
    "sourceTags": ["旅行"]
  }
]
```

Click **片库 → 重新扫描媒体目录** after changes. Local IDs derive from the relative video path. Keep that path stable to preserve links and historical associations.

支持的 HTML 卡片结构见 [Rust 示例](../rust/example.html)。用源站首页地址替换下面的示例域名。命令优先使用已构建的 Rust release 程序，否则使用 Python 标准库解析。指定 `--engine rust` 会通过 Cargo 构建锁定依赖。结果按作品页地址合并去重，写入 `media/imported.json`。也可将文件参数换成有权读取的公开 HTTPS 列表 URL。

```sh
python3 tools/import_listing.py rust/example.html --site https://media.example.org
```

The importer records metadata and a canonical work-page link. It makes no request for a work’s protected media. To use a custom media directory, supply `--output /path/to/media/imported.json`.

## HTTPS and login

By default the app is a private loopback service. Anonymous local profiles are tied to an HTTP-only browser cookie. To share one password-protected installation through a public hostname, set a site password, restart, then put an HTTPS reverse proxy in front of the loopback service. The site credential represents one shared owner profile. Browser sessions expire after seven days and are cleared by service restarts.

```sh
# Python installation, using the same data directory as the service
python3 server/serve.py --set-password curator

# Existing Compose installation
docker compose exec yingtai python server/serve.py --set-password curator
docker compose restart yingtai
```

Passwords are read interactively. Use the same account name when rotating the password. The login cookie requires HTTPS. Pass the public Host header through the reverse proxy. Example Caddy configuration (replace the hostname and point its DNS at the deployment):

```caddyfile
films.example.org {
    reverse_proxy 127.0.0.1:9171
}
```

Optional X pages display an adult-content entry prompt. The public directory and archive use ordinary third-party HTTP APIs. Official recent search requires a token with suitable access. Private browser sessions, CAPTCHA/challenge automation and site credentials from the hosted instance are outside this distribution.

## Persistence and backup

个人页默认关闭观看记录，开启后才开始统计。收藏、作者关注和播放器设置单独保存。主机部署可停止服务后备份整个数据目录和媒体目录；保留 `login.json` 与 SQLite 文件。Docker 部署先停止容器，备份命名卷 `yingtai-data` 及绑定的媒体目录，恢复后再启动。HLS 子目录是可重新生成的缓存。用 `docker compose down` 停止服务即可；加上 `-v` 会删除命名卷。

GitHub is used for version control and open-source releases. Run Yingtai on your own server using Python or Docker Compose. 映台由部署者自己的服务器运行，GitHub 用于代码管理和开源发布。

### Catalog and playback performance

The self-hosted library and creator pages fetch 48 titles per page. The watch page loads one work and up to 12 related titles. A rescan builds a replacement index while other requests keep using the last successful snapshot. Allow enough memory for both indexes during a rescan.

Existing clients can still request the full list from `GET /api/library`. New clients can request `/api/library?page=1`, add `creator`, `examples=1` or `q`, and use `/api/work?key=example-screening` for one item. The favorites endpoint accepts `compact=1` for membership checks, `works=1` for current catalog cards and `delta: true` in a JSON update for just the changed record. A deletion returns `{"item": null}`.

Keep the data volume when upgrading. The first profile request adds a history index and preference refresh metadata. The first dashboard visit after a history change may still aggregate the full history. Subsequent date filters reuse the lifetime ranking until the history changes or a new day starts.

Run the offline regression checks from the repository root with `python3 -m unittest discover -s tests`.

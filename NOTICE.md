# Third-party notices · 开源项目与影像署名

The MIT license in this repository covers original project code. Third-party works retain their respective terms. 本仓库的 MIT 许可证适用于项目原创代码，第三方作品保留各自条款。

| Project 项目 | Use | 用途 |
|---|---|---|
| [Python](https://www.python.org/) | Local HTTP serving and production backend | 本机静态服务与生产 Web 后端 |
| [Rust · Cargo](https://www.rust-lang.org/) | Offline catalog parser and build system | 离线卡片解析器与构建 |
| [regex](https://github.com/rust-lang/regex) | Catalog field matching | 卡片字段匹配 |
| [serde_json](https://github.com/serde-rs/json) | Structured JSON output | 结构化目录输出 |
| [rust-anything](https://github.com/erkamyaman/rust-anything) | Rust migration toolkit | Rust 迁移开发工具 |
| [FFmpeg](https://ffmpeg.org/) | Demo encoding and production media processing | 演示短片编码与生产媒体处理 |
| [PyO3](https://pyo3.rs/) | Production Python bindings | 生产服务的 Python / Rust 绑定 |
| [hls.js](https://github.com/video-dev/hls.js) | Production HLS playback | 生产网页 HLS 播放 |
| [videojs-contrib-hls](https://github.com/videojs/videojs-contrib-hls) | Upstream of portions of hls.js | hls.js 的部分封装与解码代码来源 |
| [NGINX](https://nginx.org/) | Production reverse proxy | 生产 HTTPS 反向代理 |
| [Playwright](https://playwright.dev/) | Developer tooling and documentation screenshots | 开发工具与文档截图 |

The self-hosted app includes Yingtai’s production page components, SQLite personal data and tag logic, mobile HLS generation and hls.js. Python’s standard library serves HTTP. The small static player preview remains available separately. Cargo resolves Rust dependencies from the lockfile. The production service also uses PyO3, hls.js and NGINX. hls.js credits Dailymotion and Brightcove and includes code derived from videojs-contrib-hls. The bundled hls.js distribution retains its [original copyright notice](notices/hls-1.7.4.LICENSE) and [Apache 2.0 license](notices/Apache-2.0.txt).

## Images and demo films · 影像与演示短片

The three silent six-second studies are animated crops of the following photographs. The stills and derivative clips retain the [Unsplash License](https://unsplash.com/license).

- [Andy Arbeit — 温海午后](https://unsplash.com/photos/JQ1wQMMPajo)
- [Seungmin Yoon — 富士山的黄昏](https://unsplash.com/photos/cdVJkgjkHvA)
- [Marco D’Abramo — 驶过镰仓](https://unsplash.com/photos/mXVm31Owiys)

The projector and contact-sheet illustrations were generated for this release using OpenAI ImageGen. The two interface screenshots were captured from the running public web app.

The named-character reference data in the parser is derived from Python’s html.entities.html5 table. See [Python licensing](https://docs.python.org/3/license.html) and the [HTML named character references](https://html.spec.whatwg.org/multipage/named-characters.html).

The bundled Python license text is available in [notices/python-LICENSE.txt](notices/python-LICENSE.txt).

The summer interface photographs are credited individually in [the asset list](ui/assets/summer-photography.md). Optional directory and search services include XPINK, NV-Pu-Sa, FxTwitter, Internet Archive and the official X API. These services are operated by their respective providers.

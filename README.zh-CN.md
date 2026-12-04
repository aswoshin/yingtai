[English](README.md) · **简体中文**

# 映台 Yingtai

**自托管的视频工作台。** 从媒体文件夹或授权片单建立自己的片库，在创作者首页和选片台发现作品，按标签检索，到详情页播放，并把收藏、关注和观看进度保存在自己的服务器上。

![自托管映台的创作者放映室首页](docs/media/home.jpg)

### 启动自己的映台

需要 **Python 3.10+**，核心服务只用标准库。在仓库根目录运行：

```sh
git clone https://github.com/aswoshin/yingtai.git
cd yingtai
python3 server/serve.py
```

打开 [本机映台](http://127.0.0.1:9171/)。将 MP4、WebM 等影片放入 `media/`，进入 **片库 → 重新扫描媒体目录**。也可以在片库中选「示例片库」先看播放效果。文件无需上传给第三方。

使用 Docker Compose 时，在同一目录执行 `docker compose up -d --build`。容器带 FFmpeg，默认端口绑定本机，`./media` 以只读方式挂载，收藏、历史和 HLS 缓存使用持久卷。升级时保留该卷。域名、HTTPS、登录与备份步骤见[部署手册](docs/deployment.md)。

### 从源文件到放映室

| 页面 | 可用功能 |
|---|---|
| 创作者放映室与选片台 | 作品精选、时间范围、最新发布、来源与片长筛选、排序、增量显示 |
| 创作者画廊与主页 | 按作者归组、搜索作品、关注作者、查看其余作品 |
| 标签与搜索 | 标题和作者检索、标签交集、标签计数、片库重扫 |
| 详情与播放 | 原文件、HTTP Range 跳转、时间线单帧预览、倍速、音量、键盘操作、本机媒体原画或省流 HLS |
| 收藏与个人数据 | 收藏作品、关注作者、播放器偏好、可开启或暂停的观看历史、覆盖率与偏好统计 |
| 可选 X 精选与搜索 | 公开榜单与博主目录、公开帖子、归档搜索；有官方 API 权限时可检索近期视频 |

![生产版选片台组件读取自托管媒体目录](docs/media/discovery.jpg)

### 接入自己的片源

- **本地媒体。** 子目录名作为默认作者。同名图片作为封面，同名 JSON 可补充标题、作者、发布时间、时长和标签。
- **授权 HTTPS 片单。** 在 `media/catalog.json` 声明媒体直链或原站作品页。只有作品页的条目会保留来源链接。[片单示例与字段](docs/deployment.md#catalog)
- **已有 HTML 列表。** `tools/import_listing.py` 调用仓库里的 Rust 解析器，读取兼容格式的本地 HTML 或公开 HTTPS 列表，追加到片库。默认可用生产版 Python 卡片读取器；加 `--engine rust` 可构建并使用 Rust 内核（Rust 1.97+）。
- **可选在线目录。** 设置 `YINGTAI_PUBLIC_X=1` 开启 X 页面。官方近期搜索可通过环境变量配置部署者自己的令牌。第三方可用性和访问权限由各服务决定。

<img src="docs/media/watch.jpg" width="215" alt="窄屏播放详情"> <img src="docs/media/personal.jpg" width="530" alt="个人数据与观看覆盖率">

### 源码与致谢

[生产界面组件](ui/) · [Python 服务](server/) · [Rust 卡片解析](rust/) · [导入工具](tools/) · [部署手册](docs/deployment.md) · [许可与署名](NOTICE.md)

公开仓库复用映台生产版的页面、播放器、标签、SQLite 个人数据、登录和 HLS 代码；自托管数据入口由部署者配置。线上站点的既有账号、会话、私有采集服务及第三方作品库均不随仓库分发。原创代码采用 [MIT](LICENSE)。

![放映机投出海岸光影](docs/media/projection.jpg)

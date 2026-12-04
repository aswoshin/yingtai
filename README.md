**English** · [简体中文](README.zh-CN.md)

# Yingtai 映台

**Yingtai is a self-hosted video workbench for 91Hub catalogs and curated X (Twitter) media.** Open a creator’s profile to explore more of their work, sort the discovery shelf by date or filter by duration, or visit the X directory to see which videos are trending.

| What you want to browse | How it works in Yingtai |
|---|---|
| **91Hub works and creators** | Import a compatible listing you have permission to use. Cards show the available title, cover, creator and duration. Select a creator to browse their cataloged works. Page-only entries link to the original work. Entries with an authorized media URL play in Yingtai. |
| **X (Twitter) picks** | Enable the X section to browse public rankings and featured accounts. Paste a public post link to view its images and videos, save a video, or open the original post for context. Search covers public archives and, with an eligible official API token, recent videos. |
| **Your own collection** | Local files and licensed HTTPS catalogs also appear in discovery. Favorites, followed creators and opt-in viewing history stay on your server. |

![The production screening-room home page running against a local media library](docs/media/home.jpg)

### Run Yingtai

Install **Python 3.10+**. The core server uses the standard library.

```sh
git clone https://github.com/aswoshin/yingtai.git
cd yingtai
python3 server/serve.py
```

Open [your local installation](http://127.0.0.1:9171/). Put videos in `media/`, open **片库** (Library), then choose **重新扫描媒体目录** (Rescan). Select **示例片库** for the bundled sample collection. The application UI is in Chinese.

For Docker, run `docker compose up -d --build` in the same directory. Compose binds the port to loopback, mounts your media read-only and persists SQLite data and HLS renditions in a named volume. FFmpeg is included in the image. See the [deployment guide](docs/deployment.md) for HTTPS, site login and backups.

### Across the workbench

| Page | Features |
|---|---|
| Screening room and discovery | Curated shelves, publication windows, newest first, source and duration filters, progressive display |
| Creators | Directory, creator profiles, work search, sorting and following |
| Tags and search | Work and creator search, intersecting tags, counts and library rescans |
| Player | Range seeking, single-frame hover preview, speed and volume, keyboard controls, original and low-bandwidth HLS for local files |
| Collections and personal dashboard | Favorites, followed creators, player preferences, opt-in history, viewing coverage and preferences |
| Optional X directory | Public rankings, creator directory, public posts, archive search and official recent search with an eligible token |

![The discovery page with production filters and cards](docs/media/discovery.jpg)

### Bring your sources

- **Local media.** Subfolders supply default creator names. Put matching poster images and JSON metadata beside each film.
- **Licensed catalogs.** Define HTTPS media or original work pages in `media/catalog.json`. Page-only entries link to the source player. See the [catalog format](docs/deployment.md#catalog).
- **Saved and public listings.** The included Rust parser and `tools/import_listing.py` import cards from compatible HTML files or public HTTPS listing pages. The production Python card reader is included as a fallback. Pass `--engine rust` to build and use the Rust parser (Rust 1.97+).
- **External directories.** Enable the X section with `YINGTAI_PUBLIC_X=1`. Official recent search accepts the operator’s own token. Provider availability and permissions apply.

<img src="docs/media/watch.jpg" width="215" alt="Compact work details and transport"> <img src="docs/media/personal.jpg" width="530" alt="Personal viewing dashboard">

### Source and credits

[Production UI components](ui/) · [Python service](server/) · [Rust parser](rust/) · [Import tools](tools/) · [Deployment](docs/deployment.md) · [Notices](NOTICE.md)

The distribution reuses Yingtai’s production views, player, tagging, SQLite personal-data modules, login and HLS code. Self-hosted source adapters read the operator’s own catalogs. Hosted accounts, sessions, private collection services and third-party media libraries are excluded. Original code is available under [MIT](LICENSE).

![Projector and coastline illustration](docs/media/projection.jpg)

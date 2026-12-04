[English](README.md) · [简体中文](README.zh-CN.md)

# Yingtai 映台

![A vintage projector casts a coastal landscape onto the wall](docs/media/projection.jpg)

**A small screening room for films you keep close.** Browse three coastal photo studies, bring in your own videos, and hover over the timeline to see a single frame. The public edition runs locally with a browser and a handful of static files. A separate Rust tool reads saved HTML film catalogs.

**[▶ Open the screening room](https://aswoshin.github.io/yingtai/)**

### Take a seat

1. Clone the repository and start a local web server.

   ```sh
   git clone https://github.com/aswoshin/yingtai.git
   cd yingtai
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

2. Open [the screening room](http://127.0.0.1:8000/). Select **放映第一部** to play the first six-second study, or choose a film from the shelf.
3. Choose **＋ 打开本地视频** to add your own browser-playable files. They stay on your device. Refreshing the tab clears these selections. Playback preferences are saved in your browser.

![The public edition’s desktop film shelf with three coastal studies](docs/media/library.jpg)

### Inside the player

<p align="center"><img src="docs/media/player.jpg" alt="The compact player showing a sunset, with seek, volume and speed controls" width="265"></p>

Scrub, change playback speed, set the forward and backward jump lengths, or enter full screen. With the player focused, use **Space** to play or pause and **← / →** to jump. On a desktop, hovering over the timeline opens a frame preview while the film continues to play. The mobile screenshot shows the same web app at a narrow viewport.

### Read a catalog with Rust

The optional command-line tool extracts visible film cards from a saved listing. The static screening room runs independently of Cargo. With Rust 1.97 or newer, from the repository root run

```sh
cargo run --locked --manifest-path rust/Cargo.toml -- rust/example.html
```

The command writes a JSON array to standard output. Each row has a stable key and title, plus available cover, author and duration fields. See the [sample HTML](rust/example.html) for the expected card markup and the [discovery parser](rust/src/port/listing.rs) for the extraction rules.

### Source and credits

| Entry | What lives here |
| --- | --- |
| [index.html](index.html) · [room.js](room.js) | Film shelf, title search, local files and screening room |
| [player.js](player.js) | Transport controls, single-frame preview and browser preferences |
| [rust/](rust/) | Rust source, lockfile and offline catalog CLI |
| [assets/](assets/) | Three silent six-second studies and their poster frames |

Rust, Cargo, regex and serde_json power the catalog reader. FFmpeg encoded the demo films, rust-anything supported the migration, and Playwright captured the interface. The hosted project also uses Python, PyO3, hls.js and NGINX. Photographer credits, upstream project links and third-party terms are listed [in the notices](NOTICE.md) and [inside the app](credits.html). Original code is available under the [MIT License](LICENSE).

![A strip of film winds through a lighthouse, a breaking wave and a sunset](docs/media/contact-sheet.jpg)

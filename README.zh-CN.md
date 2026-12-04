[English](README.md) · [简体中文](README.zh-CN.md)

# 映台 Yingtai

![放映机的光束在墙上铺开一幅海岸风景](docs/media/projection.jpg)

**给自己的影片留一间放映室。** 片架上有三段海岸光影习作，也可以放入电脑或手机里的视频。鼠标在时间线上停一停，就能看到那个时刻的画面。公开版用浏览器和静态文件即可运行，另附一个用 Rust 编写的离线 HTML 片单读取工具。

**[▶ 直接打开放映室](https://aswoshin.github.io/yingtai/)**

### 开始放映

1. 下载源码，在仓库目录启动本地服务。

   ```sh
   git clone https://github.com/aswoshin/yingtai.git
   cd yingtai
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

2. 打开[本机放映室](http://127.0.0.1:8000/)，点击 **放映第一部**，或从片架上选择一部六秒的海岸习作。
3. 点击 **＋ 打开本地视频** 可加入浏览器支持的影片。文件留在自己的设备上，刷新标签页会清空这一批选择，播放器偏好保存在浏览器里。

![公开版的真实桌面截图，片架展示温海、富士山和镰仓三个摄影习作](docs/media/library.jpg)

### 坐进放映室

<p align="center"><img src="docs/media/player.jpg" alt="窄屏播放器的实拍截图，可见时间线、跳转、音量和倍速控件" width="265"></p>

播放时可以拖动进度、调整倍速、分别设定快进与快退的秒数，也可以全屏观看。焦点位于播放器时，按**空格**播放或暂停，按 **← / →** 跳转。桌面端将鼠标悬停在时间线上即可预览该时刻的单帧，当前影片仍继续播放。上图是同一应用在手机宽度下的实际布局。

### 用 Rust 读取离线片单

附带的命令行工具可从已保存的 HTML 列表中提取可见卡片。安装 Rust 1.97 或更新版本后，在仓库根目录执行以下命令。网页放映室本身可以单独运行。

```sh
cargo run --locked --manifest-path rust/Cargo.toml -- rust/example.html
```

结果以 JSON 数组写入标准输出。每张卡片含有标识和标题，页面提供的封面、作者与时长也会保留。[示例 HTML](rust/example.html) 展示了片单结构，[卡片解析源码](rust/src/port/listing.rs) 给出了具体规则。

### 源码与致谢

| 入口 | 内容 |
| --- | --- |
| [index.html](index.html) · [room.js](room.js) | 发现片库、片名搜索、本机文件选择与放映室 |
| [player.js](player.js) | 播放器控件、单帧预览与本地偏好 |
| [rust/](rust/) | Rust 源码、依赖锁文件与离线片单命令行工具 |
| [assets/](assets/) | 三段六秒无声摄影习作及其封面 |

片单工具使用 Rust、Cargo、regex 和 serde_json。演示短片由 FFmpeg 编码，迁移开发使用了 rust-anything，界面截图由 Playwright 拍摄。线上项目还使用 Python、PyO3、hls.js 和 NGINX。摄影师、上游项目与第三方条款列在[署名清单](NOTICE.md)和[应用内致谢页](credits.html)。项目原创代码采用 [MIT 许可证](LICENSE)。

![胶片里依次映出灯塔、浪头与日落](docs/media/contact-sheet.jpg)

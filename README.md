# QuickASR · 语音转字幕

**[在线使用 QuickASR](https://gwozai.github.io/shengmu/)** · [可用语言列表](docs/languages.md) · [GitHub Pages 部署指南](docs/github-pages.md)

把音频或视频拖进浏览器，QuickASR 会用 [Telegram TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) 生成带时间轴的字幕。你可以逐句回放、修改文字和时间，再导出 **SRT、VTT 或 TXT**。

**音视频留在本机。** 识别在浏览器中完成，无需 API 密钥。打开网页时不下载模型，首次转写时才由浏览器直连模型仓库。自托管服务器只提供网页、推理引擎和示例音频。

![QuickASR 首页，可以拖入文件、录音或试用示例音频](docs/images/home.png)

## 在本机启动（可选）

安装 Git 和支持 Compose 的 Docker，运行以下命令。如果已经下载了源码，直接在项目根目录执行最后一行即可。

```sh
git clone https://github.com/gwozai/shengmu.git
cd shengmu
docker compose up -d --build --wait
```

打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)，点击 **试用示例音频**。首次使用需要联网下载约 39 MB 的中文识别和语音检测模型。识别完成后，点击 **导出字幕 → SRT** 就能得到第一份字幕文件。

<details>
<summary>macOS 双击启动或使用 Python</summary>

**macOS** 可以双击 [启动QuickASR.command](启动QuickASR.command)。脚本会先检查网站是否已经运行，再尝试使用 Docker Compose。Docker 不可用时，脚本会使用本机的 Python 3。

**使用 Python 3** 时，在项目根目录运行以下命令。已激活 Conda 环境时也可以将 `python3` 换成 `python`。

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory web
```

用同一网址访问，保留终端窗口，按 `Ctrl+C` 停止服务。直接双击 `index.html` 无法正常加载识别引擎。

</details>

## 从录音到字幕

1. **选择语言。** 可以选择「自动检测语言」，或从 [37 个语言包](docs/languages.md) 中手动指定语言、方言和书写形式。每次转写使用一种语言。默认输出简体中文，示例音频固定使用简体中文。
2. **导入或实时录音。** 支持 MP3、WAV、M4A、MP4、MOV 等常见格式；点击「录音」后，浏览器会通过 `AudioWorklet` 实时采集并重采样为 16 kHz 音频，边说边显示已确认文字与临时识别结果（前 2 秒几乎无声时会自动切换浏览器默认音频处理重试）。点击「结束并编辑」即可直接进入字幕编辑器，并可下载 16 kHz 单声道 WAV 录音。
3. **校对时间轴。** 点击每条字幕左侧的播放键，从对应位置回听。可直接修改文字、增删字幕，或按 `00:01:23.450` 的格式调整起止时间。播放视频时可预览同步字幕。
4. **复制或导出。** 剪辑软件通常用 SRT，网页播放器用 VTT，只需要文字可选 TXT 或点击「复制文本」。导出文件采用 UTF-8 编码。

![示例音频的实际转写结果，左侧可回放并调整起止时间，右侧可编辑字幕](docs/images/editor.png)

> **离开编辑器前，请先下载需要保留的录音。** 当前浏览器最多保留最近 20 条转写记录，包含文件名、语言、时长和字幕等信息。重新打开历史记录可以继续编辑和导出，但无法回放原始音视频。

## 模型下载与缓存

打开首页、切换语言和查看历史记录都不会触发模型下载。开始文件转写或录音后，浏览器只获取缺少的文件。所有语言共用约 1.94 MB 的 Silero VAD 语音检测模型。自动检测模式额外使用约 3.88 MB 的 TinyLID；文件模式下如果无法确定语言，可以保留原文件并手动选择；实时录音模式下会先用上次确认的语言（默认简体中文）开始识别，并在后台并行检测语言，确认后自动切换语言包并重放已录音频。

以下是常用语言包，完整的 95 个手动选项和下载大小见 [可用语言列表](docs/languages.md)。

| 识别语言 | 语言包 | 压缩大小 |
| --- | --- | ---: |
| 普通话（简体、繁体） | `zh.tzf.gz` | 37.25 MB |
| 粤语 | `yue.tzf.gz` | 39.73 MB |
| 英语、俄语、乌克兰语 | `en-ru-uk.tzf.gz` | 33.40 MB |

浏览器优先从 [HF Mirror](https://hf-mirror.com/TelegramMessenger/TinyASR) 下载。若网络、跨域限制或文件校验导致下载失败，会自动尝试 [Hugging Face 官方仓库](https://huggingface.co/TelegramMessenger/TinyASR) 的同一版本。**Docker 镜像不包含模型，Nginx 也不转发模型下载流量。**

下载完成后，浏览器校验文件大小和 SHA-256，再将模型写入 Cache Storage。缓存有效时，简体切换到繁体无需重新下载。清除网站数据、切换浏览器或更换访问地址后，可能需要重新下载。

## 部署与维护

**[GitHub Pages 部署指南](docs/github-pages.md)** 包含从 Fork、启用 Actions、首次发布到验证网址和排查错误的完整步骤。

线上版使用 [GitHub Pages](https://gwozai.github.io/shengmu/)。当 `main` 分支的 `web/` 目录或 [发布工作流](.github/workflows/pages.yml) 更新时，GitHub Actions 先运行字幕测试，再发布 `web/` 的内容。也可以在 [Actions](https://github.com/gwozai/shengmu/actions/workflows/pages.yml) 中手动发布。在线版和本机版的模型缓存、字幕历史各自独立。

Docker 版默认仅允许本机访问。部署到其他服务器时，可通过 HTTPS 反向代理到 `127.0.0.1:8765`，也可以直接托管 [web/](web/) 目录。请确保服务器以 JavaScript 类型提供 `.js` 和 `.mjs` 文件，并将 `.wasm` 作为 `application/wasm` 提供。

| 操作 | 命令 |
| --- | --- |
| 查看运行状态 | `docker compose ps` |
| 查看日志 | `docker compose logs -f` |
| 改用 8766 端口（macOS / Linux） | `SHENGMU_PORT=8766 docker compose up -d --wait` |
| 更新源码后重新构建 | `docker compose up -d --build --wait` |
| 停止并移除容器 | `docker compose down` |

## 常见问题

### 能离线使用吗？
本机服务正在运行、浏览器已缓存所需模型时，可以断开外网转写。首次使用新语言包仍需联网。如果使用远程部署的网站，浏览器还需要能访问网页和推理引擎。

### 模型下载失败怎么办？
确认浏览器能访问上面的模型仓库，恢复网络后点击「重新下载」，无需重新选择音视频。远程部署请使用 HTTPS，确保浏览器可以校验模型并访问麦克风。

### 为什么有些视频能播放，却无法转写？
能否读取音轨取决于浏览器对具体音频编码的支持。建议先用新版 Chrome 尝试，或将音轨转为 WAV、MP3。浏览器解码时需要把文件和音轨载入内存，长视频可以先提取音轨或分段处理。

## 开发与测试

[app.js](web/app.js) 负责音视频解码、`AudioWorklet` 实时录音（含 WAV 导出）、实时字幕显示和编辑器交互。[worker.js](web/worker.js) 在后台线程中下载模型并调用 TinyASR WebAssembly 引擎（输入为 16 kHz 单声道音频），同时支持文件离线识别、流式会话实时识别和独立的 TinyLID 语言检测。[subtitles.mjs](web/subtitles.mjs) 根据识别时间戳、停顿和标点分段，并生成字幕文件。

- 使用 Node.js 运行 `node --test tests/*.test.mjs`，检查字幕分段、时间戳与导出格式。
- 在默认端口启动网站后，使用已安装 Playwright 和 Chromium 的 Python 环境运行 `python tests/browser.py`。也可以运行 `python tests/browser.py https://gwozai.github.io/shengmu/` 验证线上版。测试使用全新的浏览器配置，联网下载真实模型，验证按需加载、缓存复用、字幕编辑、历史记录和导出。

## 第三方资源

| 资源 | 用途 | 许可证 |
| --- | --- | --- |
| [TinyASR](https://github.com/dkaraush/tinyasr) | WebAssembly 推理引擎与语言模型 | [Apache 2.0](web/vendor/LICENSE) |
| [Silero VAD](https://github.com/snakers4/silero-vad) | 语音活动检测 | [MIT](web/vendor/LICENSE-Silero) |
| [FunASR](https://github.com/modelscope/FunASR) | 中文示例音频 | [MIT](web/vendor/LICENSE-FunASR) |

具体版本和文件出处见 [第三方资源清单](web/vendor/credits.txt)。

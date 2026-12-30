# 声幕

用 Telegram TinyASR 在浏览器内转写音视频。Mac 上双击「启动声幕.command」即可打开网站。脚本会复用已启动的网站，或在 Docker Desktop 已运行时通过 Compose 启动，Docker 不可用时回退到本地 Python。

## Docker 启动

在本目录运行以下命令，首次构建需要获取 Nginx 基础镜像。

```sh
docker compose up -d --build --wait
```

打开 http://127.0.0.1:8765/ 。容器只监听本机映射端口，使用 Nginx 提供网页、示例音频和 WebAssembly 推理引擎。Docker 镜像不含模型，Nginx 不代理模型下载。无需在宿主机安装 Python、Node.js 或 GPU 驱动。

- 查看状态用 `docker compose ps`，查看日志用 `docker compose logs -f`。
- 停止并移除容器用 `docker compose down`。已构建的镜像和浏览器历史记录会保留。
- 再次启动用 `docker compose up -d --wait`。修改 web 目录或 Nginx 配置后，加上 `--build` 重新构建。
- 默认端口若被 Python 版占用，可先在其终端按 Control+C，或用 `SHENGMU_PORT=8766 docker compose up -d --wait` 改端口。不同端口的浏览器历史记录彼此独立。

## Python 启动

无需 Docker 时，也可以在本目录运行以下命令。

```sh
/opt/anaconda3/bin/python -m http.server 8765 --bind 127.0.0.1 --directory web
```

Python 仅提供静态文件。请使用本地网址打开，直接双击 HTML 无法加载模块。部署到其他服务器时仅发布 web 目录并启用 HTTPS，以支持模型校验、浏览器缓存和录音。确保 .mjs 和 .js 使用 JavaScript MIME 类型。

## 使用

1. 选择录音所用语言。支持普通话（简体或繁体输出）、粤语、英语、俄语、乌克兰语。示例始终使用普通话简体识别。
2. 选择文件、拖入文件或录音。录音时请授权麦克风。识别完成后可下载录音，离开编辑器会释放媒体文件。
3. 点击字幕左侧的播放键从该句开始播放。可以编辑文字、时间、增删字幕。输入时间如 00:01:23.450。视频会显示同步字幕。
4. 导出 UTF-8 编码的 SRT、VTT 或 TXT。空行不导出。历史记录仅保留此浏览器、此网址下最近 20 个项目的名称、时间、语言、时长与字幕。请及时导出重要内容。

浏览器需要支持 WebAssembly SIMD、Web Audio、DecompressionStream。建议使用新版 Chrome。容器内音轨的编码决定能否读取。网页解码时需要将整个文件及音轨载入内存，大视频建议先提取音轨或分段。语音嘈杂、多人重叠或长时间无停顿时请人工核对文字与时间。

## 模型与实现

打开网页、切换语言和查看历史记录时均不下载模型。开始转写并成功解码后，浏览器按需直接请求 [HF 镜像](https://hf-mirror.com/TelegramMessenger/TinyASR)。若网络、跨域策略或文件校验导致镜像不可用，浏览器会尝试 [Hugging Face 官方仓库](https://huggingface.co/TelegramMessenger/TinyASR) 的同一版本。两者均不可用时可在页面重试，无需重新选择文件。音视频和字幕不会发送给模型下载站点。

首次使用需要联网获取约 1.94 MB 的 Silero VAD 和一个语言包。简繁中文共用约 37.25 MB，粤语约 39.73 MB，英语、俄语和乌克兰语共用约 33.40 MB。下载后校验 SHA-256，保存在当前浏览器的 Cache Storage 中。缓存命中后无需再联网获取模型，但网页与推理引擎仍须可访问。清除网站数据、浏览器回收空间或禁用存储时会重新下载。模型版本与授权信息见 [来源文件](web/vendor/credits.txt)。

- web/worker.js 调用官方 WebAssembly 文件识别接口，输入为 16 kHz 单声道浮点音频。优先在安静间隔分段，逐词时间转换为原始音轨的绝对时间。
- web/subtitles.mjs 处理分词、字幕断行、时间和导出。
- web/app.js 处理文件和录音、编辑器、回放与历史记录。

运行 `node --test tests/*.test.mjs` 检查分段与字幕格式。启动网站后也可以在已经安装 Playwright 和 Chromium 的 Conda 环境中运行 `python tests/browser.py` 进行真实模型的端到端测试。

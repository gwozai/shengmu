# QuickASR Live · 视频实时翻译

在桌面版 Google Chrome 138 或更高版本中观看视频时，QuickASR Live 可以识别当前标签页的声音，在画面上显示原文、译文或双语字幕。默认将英语译成简体中文。无需启动网站、Docker 或配置 API 密钥。

## 安装

1. [下载 QuickASR-Live.zip](https://github.com/gwozai/shengmu/releases/latest/download/QuickASR-Live.zip) 并解压，把 `QuickASR-Live` 文件夹放到打算长期保留的位置。如果已经有构建好的文件夹，可直接用它。
2. 在 Chrome 地址栏打开 `chrome://extensions/`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择含有 `manifest.json` 和 `vendor` 的 **QuickASR-Live** 文件夹。
4. 点击工具栏中的拼图图标，将 QuickASR Live 固定到工具栏。

## 更新插件

在 [Releases](https://github.com/gwozai/shengmu/releases) 查看版本说明并下载新版 `QuickASR-Live.zip`。先导出要保留的字幕并关闭控制窗口，再把解压后的插件文件复制到原来的安装目录，确保 `manifest.json` 路径没变。打开 `chrome://extensions/`，点击 QuickASR Live 卡片上的重新加载按钮，刷新视频页。

## 从源码构建（可选）

如果下载的是仓库源码，先在仓库根目录运行以下命令。需要支持 POSIX shell 和 zip 的环境，如 macOS、Linux 或 WSL。

```sh
sh scripts/build-extension.sh
```

加载生成的 `dist/QuickASR-Live`，不要直接选择源码目录 `extension/`，因为识别引擎和语言表由构建脚本复制。更新源码后重新构建，再到扩展程序页面点击插件卡片上的重新加载按钮。

## 第一次翻译

1. 打开视频页面，先暂停视频，然后点击工具栏中的 QuickASR Live 图标。确认控制窗口显示了正确的页面标题。
2. 已知原声语言时直接选择，想让插件从开头几秒的语音判断时选择「自动检测」。每次捕获使用一种原声语言。
3. 选择目标语言和「双语」，点击「开始实时翻译」。看到「请播放视频」时开始播放。如出现「启用翻译」，再点击一次以授权 Chrome 准备翻译包。
4. 控制窗口可以最小化。普通播放时可拖动字幕，双击恢复默认位置。窗口中可随时切换字幕模式和字号。
5. 点击「停止捕获」等待最后一句完成，再选择所需显示模式并点击「导出 SRT」。关闭控制窗口会停止捕获并清空字幕，下次开始也会清空上一段记录。

字幕时间从开始捕获算起。暂停视频期间计时会继续，快进、回退或倍速播放都会影响导出时间与源视频的对应关系。实时识别和翻译有少量延迟，句子结束前文字可能变化。

## 下载与隐私

- 打开控制窗口不会下载模型。开始后，插件按需从 [HF 镜像](https://hf-mirror.com/TelegramMessenger/TinyASR) 下载语音模型。镜像不可用时直接重试 [Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR)，校验文件后缓存在浏览器中。网页版与扩展的缓存相互独立。
- 翻译依赖 [Chrome 内置翻译](https://developer.chrome.com/docs/ai/translator-api)，首次使用某个语言组合可能另需下载翻译包。识别支持 [37 个语言包](https://github.com/gwozai/shengmu/blob/main/docs/languages.md)，翻译范围取决于 Chrome 对具体语言组合的支持。无法翻译时保留原文。仅需识别时可选「原文」。
- 插件通过 [tabCapture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) 获取选中标签页的全部声音，包括广告及其他播放器。不会请求麦克风，不上传音视频和字幕。插件保留语言、字号、字幕模式和模型缓存，字幕记录只在控制窗口中保留，除非手动导出。
- 点击插件时才为所选页面申请访问权限。刷新页面或跳转后，请在视频页重新点击插件图标。

## 常见问题

- **没有字幕**　确认播放的是控制窗口标题对应的标签页，视频有可听的人声。音乐、长静音或多种语言混杂时，尝试手动选择原声。浏览器内部页面、受保护的媒体或限制捕获的网站可能无法使用。
- **只有原文**　查看控制窗口提示，确认翻译包已就绪且所选语言组合可用。如果出现「启用翻译」，联网后点击重试。
- **全屏时看不到字幕**　原生全屏视频使用浏览器字幕轨道，外观由播放器决定。部分跨域嵌入播放器无法显示覆盖层，可改用网页全屏、影院模式或查看控制窗口。

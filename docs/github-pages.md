# 用 GitHub Pages 部署 QuickASR

只想使用字幕工具，可以直接打开 [QuickASR 在线版](https://gwozai.github.io/shengmu/)。如果希望有一个自己的网址，并能随时修改页面，按下面的步骤部署到自己的 GitHub 账号即可。整个过程都可以在浏览器中完成。

QuickASR 使用 GitHub Actions 将 [web/](../web/) 目录发布到 GitHub Pages。无需租用服务器、安装 Docker 或填写 API 密钥。语音识别和字幕编辑在访客的浏览器里完成，模型由浏览器按需直连下载。

## 1. 创建自己的仓库

1. 登录 GitHub，打开 [gwozai/shengmu](https://github.com/gwozai/shengmu)，点击右上角的 **Fork**。
2. 在 **Owner** 中选择自己的账号。仓库名可以保留 `shengmu`，也可以改成 `quickasr`。保留默认分支 `main` 即可。
3. 点击 **Create fork**。确认页面左上角的仓库所有者已经是你的账号。以下操作都在你自己的仓库内完成。

如果已有一份包含完整源码的仓库，可以跳过这一步。请确认默认分支中同时包含 [发布工作流](../.github/workflows/pages.yml)、[字幕测试](../tests/) 和 [网站文件](../web/)。

## 2. 选择发布方式

1. 进入仓库顶部的 **Actions**。如果 GitHub 提示工作流尚未启用，先查看工作流内容，再点击页面上的启用按钮。
2. 打开仓库的 **Settings → Pages**。
3. 在 **Build and deployment** 下找到 **Source**，选择 **GitHub Actions**。仓库已包含发布工作流，无需再创建模板。

> 本项目的网页入口在 `web/index.html`。从分支发布时只能选根目录或 `/docs`，这两个目录都没有网站入口。现有工作流会把 `web/` 的内容放在站点根目录。[GitHub 发布源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 3. 首次上线

1. 回到 **Actions**，在左侧选择 **Deploy QuickASR to GitHub Pages**。
2. 点击右侧的 **Run workflow**，选择分支 `main`，再点击 **Run workflow** 确认。
3. 打开新出现的运行记录。先等 `package` 通过字幕测试并打包，再等 `deploy` 发布成功。
4. 点击 `deploy` 下方显示的网址，或回到 **Settings → Pages** 点击 **Visit site**。

默认项目网址是 `https://用户名.github.io/仓库名/`。例如账号为 `alice`、仓库名为 `quickasr` 时，地址是 `https://alice.github.io/quickasr/`。如果配置了自定义域名，以 Pages 页面显示的网址为准。

原仓库 README 中的在线链接仍指向原站。分享自己的版本时，请复制上一步的部署地址，并按需更新 README 及仓库 **About** 中的 **Website**。

## 4. 验证网站

打开新网址，确认浏览器地址栏使用 HTTPS，并依次完成以下检查。

- **首页**。切换几种识别语言。此时不会请求模型文件。
- **转写**。点击「试用示例音频」。浏览器首次下载语音检测模型和中文语言包，共约 39 MB。完成后应能看到中文内容和起止时间。
- **导出**。修改一条字幕，选择「导出字幕 → SRT」，打开下载文件确认修改已生效。
- **自动检测**。返回首页，选择「自动检测语言」并导入自己的语音文件。首次使用该模式还需下载约 3.88 MB 的 TinyLID。录音时需要授予麦克风权限。

网页和推理引擎由 Pages 提供。模型优先从 [HF Mirror](https://hf-mirror.com/TelegramMessenger/TinyASR) 获取，失败后再尝试 [Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR)。两条路径都不经过 Pages。音视频和字幕不会被上传到这两个下载站点。

## 5. 后续更新

修改 `web/` 或 `.github/workflows/pages.yml` 并将更改推送到 `main` 后，GitHub Actions 会自动重新发布。只修改 README 或部署指南不会触发发布。需要手动重新发布时，重复第 3 步即可。

如果修改了默认分支名，请同步修改工作流中 `on.push.branches` 的分支名。若使用 Fork，合并上游更新前请先检查改动，并保留自己对配置和页面所做的修改。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 找不到 Settings 或 Pages | 确认打开的是自己的仓库，且账号具有管理权限。组织仓库还需要管理员允许使用 Pages。 |
| 看不到 Run workflow | 确认已启用 Actions，在左侧点进指定工作流。默认分支必须包含带有 `workflow_dispatch` 的工作流文件。[手动运行说明](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) |
| 发布失败 | 先看 Actions 中第一个失败步骤。检查 Source 是否已选 GitHub Actions、仓库是否允许官方 Actions，以及 `deploy` 是否保留了 `pages: write` 和 `id-token: write` 权限。 |
| 页面显示 README 或 404 | 核对项目网址中的仓库名和末尾斜杠，确认发布流程已完成，打包路径是 `web`。首次发布后可稍等片刻再刷新。 |
| 首页可打开，但模型下载失败 | 检查访客网络能否访问模型仓库及其下载域名，恢复连接后点击「重新下载」。无需重新部署网站。 |
| 历史记录或模型缓存没有同步 | 浏览器按来源保存数据，本机地址和 Pages 域名之间不共享。切换设备或清理站点数据前请先导出字幕。 |

[返回 README](../README.md) · [GitHub Pages 自定义工作流文档](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

# Basalt Launcher

[下载 Windows x64](https://github.com/cdsama/BasaltLauncher/releases/latest) · [English](README.en.md) · [更新记录](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md)

Basalt Launcher 是 Basalt 本地推理引擎的桌面启动器。它从官方 Releases 安装预编译引擎，可在同一界面下载模型、管理启动参数、运行服务和测试模型。界面支持简体中文、英文和日文。[Basalt 引擎项目](https://github.com/jesdga95/basalt)

![Basalt Launcher 工作台，显示运行中的服务、引擎版本、模型、显存占用和运行日志](docs/screenshots/dashboard.png)

截图使用演示配置，日志、会话和性能数值仅用于展示界面。

## 快速上手

1. 下载 Windows x64 便携包，完整解压后运行 `BasaltLauncher.exe`。[最新版本](https://github.com/cdsama/BasaltLauncher/releases/latest)
2. 打开「引擎版本」，安装并启用一个 Basalt 发行版。运行官方 Windows 预编译引擎需要兼容的 NVIDIA Blackwell GPU、CUDA 13 运行库和 Python 3.12+。首次启动会从 PyPI 安装该版本声明的 Python 依赖，可在「设置」中指定 Python。[引擎平台要求](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives)
3. 在「Hugging Face」搜索并下载 `.basalt` 模型，或在「模型库」导入本地模型，然后点击「选用」。
4. 回到「工作台」，点击「一键启动」。默认服务地址是 `127.0.0.1:8080`。服务就绪后，可打开「服务状态」「API」或「模型测试」。

## 引擎、模型和文档

| 入口 | 功能 |
| --- | --- |
| 引擎版本 | 检查并校验官方发行包，切换或移除已安装版本。支持通过发行链接、HTTPS 镜像、本地压缩包或解压目录手动加载 |
| 模型库与 Hugging Face | 按关键词或 `作者/仓库名` 搜索，下载或引用本地 `.basalt` 模型。下载支持续传和 LFS 校验，显示当前速度、平均速度、已用时间和预计剩余时间 |
| 服务状态与 API | 查看服务状态，或按接口分类编辑参数、发送请求，检查响应状态、响应头及流式输出 |
| 引擎文档 | 阅读所选发行包的 Markdown 文档，支持常用 HTML 标签、包内图片、关键词和正则搜索。模型加载后，可翻译文档或解释选中的段落 |

受限模型仓库支持使用系统凭据存储保存只读 Hugging Face 令牌，也可通过 `HF_TOKEN` 提供。GitHub 和 Hugging Face 的查询与下载可使用「设置 → 代理设置」。

## 启动配置

在「全局」选择主模型、附加模型和公共服务参数。切到某个模型的编辑范围，可以覆盖该模型的上下文、KV 缓存、GPU 或视觉设置。参数卡片会标明当前值的来源，也可以将其他模型的值复制到当前草稿。

支持搜索、按文档适用范围筛选、「仅显示已修改」和导入 Basalt v2 JSON。配置可在下次启动时应用，也可以在同一页保存并重启。对外监听需要设置 API 密钥或指定密钥文件。[Basalt 官方配置参考](https://github.com/jesdga95/basalt/blob/main/docs/configuration/index.md)

![启动配置页，展示模型专属的上下文值、继承的 KV 设置和可复制的其他模型参数](docs/screenshots/launch-configuration.png)

## 模型测试

用多轮会话测试当前模型，查看上下文、首 Token 延迟和生成速度。模型回复支持 Markdown，附件支持图片、视频、PDF、Office 和文本。视觉输入需要模型支持并启用视觉模式，视频解码还需要 FFmpeg。

可为会话选择工作区，配置文件工具、网页搜索和读取、预设只读命令以及工具权限。回复中的工具记录可展开查看，消息可复制、重新生成或分支成新会话。

![模型测试页，显示会话列表、多轮对话、文件列表工具记录和生成指标](docs/screenshots/model-test.png)

## 更新与托盘

点击左下角版本号，可以从 GitHub Releases 检查更新，也可以导入离线 ZIP。校验后会预览版本和更新内容。确认更新后，启动器会停止当前服务，替换应用文件并重新打开。

从 v0.1.24 或更早版本升级时，请退出旧版，将新 ZIP 完整解压到新目录后打开 `BasaltLauncher.exe`。新版会沿用已有应用数据。

「设置 → 启动器设置」可调整项目仓库地址和关闭窗口行为。最小化到托盘后，服务和下载会继续运行。Fork 可以修改 `package.json` 的 `repository.url` 指定随包提供的默认仓库。

「设置 → 启动行为」可分别启用登录 Windows 后打开启动器，以及打开启动器后使用已保存的配置启动服务。两项默认关闭。

## 开发与打包

需要 Node.js 22.12+。Windows 打包使用系统 .NET Framework 4.x 的 C# 编译器构建更新组件。运行开发版时，可用 `BASALT_LAUNCHER_DATA` 指定独立的应用数据目录。

```sh
npm ci
npm start
npm run check
npm test
npm run build
```

Windows 构建输出位于 `dist/`，包含 ZIP 和同名 `.sha256` 文件。[发布流程](RELEASING.md)

## 许可证

启动器源码采用 MIT 许可证。Basalt 引擎、模型和依赖适用各自的许可证。[项目许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [安全报告](SECURITY.md)

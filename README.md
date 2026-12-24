# Basalt Launcher

[下载 Windows x64](https://github.com/cdsama/BasaltLauncher/releases/latest) · [English](README.en.md) · [更新记录](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md)

Basalt Launcher 是 Basalt 本地推理引擎的桌面启动器。它从官方 Releases 安装预编译引擎，可在同一界面下载模型、管理启动参数、运行服务和测试模型。界面支持简体中文、英文和日文。[Basalt 引擎项目](https://github.com/jesdga95/basalt)

![Basalt Launcher 工作台，显示运行中的服务、引擎版本、模型、显存占用和运行日志](docs/screenshots/dashboard.png)

截图使用演示配置，日志、会话和性能数值仅用于展示界面。

## 快速上手

1. 下载 Windows x64 便携包，完整解压后运行 `BasaltLauncher.exe`。[最新版本](https://github.com/cdsama/BasaltLauncher/releases/latest)
2. 打开「引擎版本」，安装并启用一个 Basalt 发行版。运行官方 Windows 预编译引擎需要兼容的 NVIDIA Blackwell GPU、CUDA 13 运行库和 Python 3.12+。0.8.0 起首次启动使用 uv 按 uv.lock 同步独立环境，未找到 uv 时尝试用 Python 安装。旧版仍通过 pip 安装 requirements.txt。可在「启动配置」检查配置、规划显存和恢复快照。设置独立 web-port 后，服务状态使用 Web 端口，推理请求使用 API 端口。[引擎平台要求](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives)
3. 在「Hugging Face」搜索并下载 `.basalt` 模型，或在「模型库」导入本地模型，然后点击「选用」。
4. 回到「工作台」，点击「一键启动」。默认服务地址是 `127.0.0.1:8080`。服务就绪后，可打开「服务状态」「API」或「模型测试」。

## 转换原模型

在 Hugging Face 打开仓库的「查看文件」，展开输入文件清单，核对分片、配套权重和总大小后点击「下载并转换」。也可以「仅下载」，以后从模型库发起转换。请为原文件和输出各预留空间。自动识别范围参考 [Basalt 打包说明](https://github.com/jesdga95/basalt/blob/main/docs/model-file.md)。

转换方案随已选引擎版本变化。以下为主要条件，完整清单见模型库的转换说明。

| 模型 | 输入与配套文件 |
| --- | --- |
| Mistral 5 Nano（0.9+） | params.json、tekken.json 及全部 consolidated-*.safetensors |
| Muse Glimmer 1.5（0.10+） | NVFP4，可选配套 Assistant。0.11 的 BF16 → MXFP8 方案需要 NVFP4 视觉权重目录和 Assistant |
| DeepSeek V4.1 Flash | GGUF 可附加 mmproj、DSpark。0.8+ 支持 1017 / 1214 官方原生权重，旧版 NVIDIA NVFP4 需要同模型基础包 |
| GLM 5.3 Flash | GGUF，或 NVIDIA NVFP4 加基础包 |
| Qwen3.8 Flash-Next | GGUF 加 mmproj，或 NVFP4、QAD、FP4-Local、EXL3 加基础包 |
| Qwen3.8 27B | QUASAR / NVIDIA NVFP4，可选 DFlash2 或 UBTree |
| Qwen4 35B A3B | BF16、FP8、NVFP4，或 Q8_0 GGUF、EXL3 加基础包 |
| Qwen3.6 35B A3B | BF16 checkpoint |
| Hy4 Flash | BF16 或 Q4_K_M GGUF 加原始 HF 目录。BF16 还需 mmproj |
| Inkling 2 Mini | 官方 checkpoint 含 MTP，或 GGUF |
| ERNIE 5.5 Flash | MXFP4 Preview checkpoint |
| Gemma 4 12B、26B A4B、31B | Google BF16 checkpoint，可选对应 Assistant |

本地模型通过「模型库 → 导入原模型」选择 GGUF、Safetensors 或 config.json。分片放在同一目录。点击「转换」确认方案，无法识别时可手动选择。自动匹配依赖仓库、文件名和分片，最终兼容性由脚本检查。需要其他仓库的基础包或权重时，请按提示选择本地文件。可选配套文件可通过「仅下载」后在模型库的转换菜单添加。

「模型库 → 转换说明」按模型列出各方案的必需文件和可选权重。首次转换会自动获取当前引擎版本对应的官方脚本，也可点击「下载转换脚本」提前准备。脚本和依赖直接安装到引擎目录，保留已有文件。离线安装时，按「手动下载清单」中的相对路径放置文件，入口为 `tools/convert/convert.py`。

转换成功后可选用生成的 .basalt 或将它加入启动配置。下载的原模型可单独移到回收站，本地导入的原模型仅移除记录。

## 引擎、模型和文档

| 入口 | 功能 |
| --- | --- |
| 引擎版本 | 检查并校验官方发行包，打开当前引擎目录，切换或移除已安装版本。服务运行时确认切换会中断当前请求并用已保存的配置自动重启。支持通过发行链接、HTTPS 镜像、本地压缩包或解压目录手动加载 |
| 模型库与 Hugging Face | 按关键词或 `作者/仓库名` 搜索，下载或引用本地 `.basalt` 模型。下载支持续传和 LFS 校验，显示当前速度、平均速度、已用时间和预计剩余时间 |
| 服务状态与 API | 查看服务状态，或按接口分类编辑参数、发送请求，检查响应状态、响应头及流式输出 |
| 引擎文档 | 阅读所选发行包的 Markdown 文档，支持常用 HTML 标签、包内图片、关键词和正则搜索。模型加载后，可翻译文档或解释选中的段落 |

受限模型仓库支持使用系统凭据存储保存只读 Hugging Face 令牌，也可通过 `HF_TOKEN` 提供。GitHub 和 Hugging Face 的查询与下载可使用「设置 → 代理设置」。

## 启动配置

Basalt 0.11 的服务控制台可编辑引擎配置。启动器生成配置后每 5 秒检查外部变化，在覆盖前也会检查。点击「查看差异」选择导入或保留，原文件备份在同目录。导入替换当前草稿，重启服务后生效。重新生成参数时，原有行内注释会移至文件顶部。

存在较旧的本地引擎且两版包含配置 Schema 时，可在启动配置页比较参数变化。Windows 显存规划显示系统内存与提交额度，两项分别读取。

在「全局」选择主模型、附加模型和公共服务参数。切到某个模型的编辑范围，可以覆盖该模型的上下文、KV 缓存、GPU 或视觉设置。参数卡片会标明当前值的来源，也可以将其他模型的值复制到当前草稿。

支持搜索、按文档适用范围筛选、「仅显示已修改」和导入 Basalt v2 JSON。配置可在下次启动时应用，也可以在同一页保存并重启。对外监听需要设置 API 密钥或指定密钥文件。[Basalt 官方配置参考](https://github.com/jesdga95/basalt/blob/main/docs/configuration/index.md)

启动器按引擎版本缓存 `--list-flags`、`--help`、`serve --help` 的输出，并结合配置文档生成「新发现参数」。可点击「重新扫描参数」刷新。命令行不能完整描述配置作用域或约束时，请核对选项类型及写入位置。扫描完整时，切换到不识别这些新增选项的引擎会保留已存值并跳过输出。诊断和一次性命令不自动加入配置。

底部「预览最终启动命令」使用当前草稿生成命令和 Basalt 配置 JSON，不写入配置文件或启动服务。命令引用的配置文件与临时密钥文件由启动器在启动服务时生成。

![启动配置页，展示模型专属的上下文值、继承的 KV 设置和可复制的其他模型参数](docs/screenshots/launch-configuration.png)

## AI 调参助手

服务可用后，在「工作台」下打开「AI 调参助手」。使用 0.8.0 及以上引擎并加载模型，选择目标模型，描述优化目标，点击「生成并验证」。助手通过 Harness 使用当前服务模型，关闭文件、网络和命令工具。可继续输入目标细化上一次方案。

启动器仅接受指定的模型性能参数，依次运行引擎配置检查和显存规划。规划按当前可用资源估算，未扣除正在运行的模型占用。核对差异后点击「应用并重启」，在弹窗中确认才会保存快照、写入模型设置并重启。即使服务未能重启，仍可在「启动配置」页回滚上一次调参。已另行更改的参数请通过配置历史核对后恢复。

## 模型测试

用多轮会话测试当前模型，查看上下文、首 Token 延迟和生成速度。模型回复支持 Markdown，附件支持图片、视频、PDF、Office 和文本。视觉输入需要模型支持并启用视觉模式，视频解码还需要 FFmpeg。

可为会话选择工作区，配置文件工具、网页搜索和读取、预设只读命令以及工具权限。回复中的工具记录可展开查看，消息可复制、重新生成或分支成新会话。

![模型测试页，显示会话列表、多轮对话、文件列表工具记录和生成指标](docs/screenshots/model-test.png)

### 会话、队列和数据管理

- 每个会话有独立队列。生成期间可以切换会话，当前请求继续运行。引擎一次处理一个测试请求，完成后只自动发送当前窗口所选会话中未暂停且模型匹配的下一条消息。其他会话的待发消息可切回后手动继续。
- 待发消息和附件路径保存在本机，重启后暂停。原附件需保留在原位置。未发送的输入框草稿只在本次打开期间保留。
- 聊天记录每次加载 30 轮，点击「加载更早的消息」查看历史。模型实际收到的上下文仍受上下文预算和压缩设置限制。
- 首次升级会将旧版 `test-sessions.json` 迁移到 `test-sessions.json.d/`，原文件保留为独立备份。旧版程序只能看到原文件里的内容。确认迁移完成后可在「设置 → 会话与数据管理」中删除备份。
- 轨迹可能包含对话、工作区文件内容和工具结果。可分别控制新消息的轨迹和思考内容保存。保留期限默认永久，启用后在启动时清理过期轨迹。清理轨迹保留聊天正文和思考内容，删除会话不会删除旧版备份。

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

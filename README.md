# Basalt Launcher

[English quick start](README.en.md) · [下载启动器](https://github.com/cdsama/BasaltLauncher/releases) · [更新记录](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md)

Basalt Launcher 是 [Basalt](https://github.com/jesdga95/basalt) 本地推理引擎的独立桌面启动器。它从官方 Releases 获取预编译引擎，在同一个界面管理模型、配置和本地服务。应用采用 Electron 和 Node.js，界面支持简体中文、英文和日文。

## 平台要求

- **启动器**提供 Windows x64 便携包。开发时可在目标平台从源码运行 Electron 应用。
- **推理引擎**提供 Windows x64、Linux x64 和 Linux ARM64（DGX Spark）预编译包，需要兼容的 NVIDIA Blackwell GPU、CUDA 运行库和 Python 3.12+。Windows 需能从 `PATH` 或 CUDA Toolkit 安装目录找到 CUDA DLL。Linux 预编译包另有 glibc 和 libstdc++ 要求。[Basalt 平台文档](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives)
- **模型**使用 `.basalt` 格式。模型消耗的内存和显存取决于量化、上下文和所启用的引擎特性。

## 开始使用

1. 从 [启动器 Releases](https://github.com/cdsama/BasaltLauncher/releases) 下载 Windows x64 ZIP，完整解压后双击 `BasaltLauncher.exe`。
2. 打开「引擎版本」，安装并选中适合当前平台的引擎。首次启用需从 PyPI 安装该版本声明的 Python 依赖。可在「设置」中选择 Python。
3. 在「Hugging Face」搜索并下载 `.basalt` 文件，或在「模型库」引用已有模型，然后选中模型。
4. 在「工作台」点击「一键启动」。服务默认监听 `127.0.0.1:8080`，就绪后可以打开「服务状态」「API」和「模型测试」。

## 模型测试

支持多会话、多轮对话、Markdown、消息复制和重新生成，可从已有消息分支成新会话。支持附加图片、视频、PDF、Office 和文本文件。图片和视频需要模型支持视觉，并在「启动配置」中启用视觉模式。视频解码需要 FFmpeg。

思考强度菜单以英文列出当前模型的可用档位。已知档位来自 Basalt 模型文档，未知模型通过本地模板接口探测。无法确认时提供 Default。测试结果显示流式输出、首 Token 延迟、总耗时和生成速度，Token 指标取决于引擎响应中的 usage。[Basalt 模型文档](https://github.com/jesdga95/basalt/blob/v0.7.0/docs/models/index.md)

可为会话选择工作区文件夹和技能，启用网络搜索、网页读取、文件操作及预设只读命令。权限支持「仅聊天」「先询问」「只读」和「自动」。自动模式按本地白名单及工具参数检查放行，命令可按 `run_command:<预设名>` 分别设置。工具额度和上下文压缩可在「设置」中调整。

## 启动配置

「启动配置」分组显示参数值、默认值、范围和用途。模型参数可以设置全局默认值，也可以在单个模型条目上覆盖。清除覆盖后会沿用全局值或引擎默认值。保存后在下次启动生效。[Basalt 官方配置参考](https://github.com/jesdga95/basalt/blob/main/docs/configuration/index.md)

「适用范围」标签来自当前发行文档的 Where 栏，多个标签按匹配任一项筛选。「全局」提供主模型、公共服务参数和全局默认值，模型范围仅显示该模型可编辑的参数。当前值下方标明来源，点击其他模型的值可复制到当前草稿，保存后生效。

启动器保存一套启动配置，包含主模型、附加模型、服务器设置、全局参数、各模型覆盖及加密的服务访问密钥。升级时沿用原先选中的方案，多份旧方案备份到应用数据目录的 `launch-profiles-backup-*.json`。可在工作台重启服务，或在启动配置页直接保存并重启。

填写支持自定义输入的参数时，候选值会按输入筛选。可点击候选值，也可用方向键和 Enter 或 Tab 补全。「仅显示已修改」可跨分页查看已设置的参数。参数和所在分类会用绿色标记。

导入已有 v2 JSON 时，启动器会导入其中的参数和模型路径，并在自身数据目录生成启动副本。启动器会检索发行包根目录和 `docs` 下的 Markdown 文件。找到主分支新增的参数时，悬停参数名可查看文档位置。文档不可用或检查不完整时会单独提示，实际支持情况由当前引擎校验。对外监听需要配置 API 密钥或密钥文件。应用内输入的 API 密钥独立加密保存。

## 版本和模型

- 启动时和运行期间每小时自动检查官方发行。可在设置开启空闲时自动安装。旧版本保存在引擎目录，可停止服务后切回。
- GitHub API 不可用时，启动器读取官方 Releases 页面及其资产列表。引擎安装前验证官方 SHA-256。
- Hugging Face 支持关键词和 `作者/仓库名` 搜索。模型文件按提交下载，有 LFS SHA-256 时会校验。重新打开应用或更换便携版后，未完成的任务会以暂停状态恢复，可在「下载任务」续传。
- 升级旧版时，启动器会找回当前模型下载目录和应用下载目录中的旧分片。旧模型分片需要打开原 Hugging Face 仓库，找到对应文件后续传。
- 「下载任务」显示当前速度、已用时间、预计剩余时间和平均速度。剩余时间以当前速度估算，暂停期间不累计已用时间。
- 受限仓库需先在 Hugging Face 获取访问权限。应用可通过系统凭据存储加密保存只读令牌，也可读取 `HF_TOKEN` 环境变量。使用旧版时仅保存在内存的令牌需重新输入一次。
- 导入本地模型会引用原路径。通过启动器下载的模型可从模型库移除，也可送入回收站。
- 「设置 → 代理设置」可跟随系统、直连或指定 HTTP、HTTPS、SOCKS5 代理。设置用于 Hugging Face 搜索与下载和 GitHub Releases 更新与下载。
- 「引擎版本 → 手动加载」支持官方 Release 链接、HTTPS 镜像、本地压缩包和已解压目录。官方发行包按官方 SHA-256 校验。使用镜像时可手动填写 SHA-256。本地目录会直接注册到引擎列表。

## 服务、API 与引擎文档

- 「服务状态」随当前监听地址和端口更新，可以从工作台、侧栏、模型测试或默认浏览器打开。测试前也可在工作台查看显存占用。
- 选择已安装的引擎后，侧栏显示「引擎文档」，默认打开 README。可在目录树里阅读发行包内容，用关键词或正则跳转到匹配处，也可从启动参数的「查看文档」按钮进入。加载模型后，可以用本地服务翻译文档或解释选中的段落。
- 服务就绪后侧栏显示「API」，可从左侧列表切换分类。请求体表单和 JSON 双向同步，还可编辑路径参数、查询参数及请求头。「恢复默认值」会重置该接口的请求示例。界面显示 HTTP 状态、响应头和流式输出，已配置的访问密钥会自动附带。

## 开发

需要 Node.js 22.12+。Windows 还使用系统 .NET Framework 4.x 的 C# 编译器构建更新组件。在对应的目标系统运行以下命令。Windows 构建生成 `dist/BasaltLauncher-<版本>-windows-<架构>.zip` 和 SHA-256 校验文件。

```sh
npm ci
npm run start
npm run check
npm run build
```

应用数据位于 Electron 的用户数据目录，从「设置」可直接打开。以下 Windows PowerShell 命令通过 `BASALT_LAUNCHER_DATA` 为开发环境指定独立目录。

```powershell
$env:BASALT_LAUNCHER_DATA = Join-Path $PWD '.basalt-launcher-data'
npm.cmd start
```

`src/` 包含 Electron 主进程、引擎管理和模型测试逻辑，`src/ui/` 包含界面，`scripts/` 包含打包脚本和 Windows 更新程序。发布流程见 [RELEASING.md](RELEASING.md)。

## 更新启动器

点击左下角版本号，可从 GitHub Releases 检查并下载更新，也可直接拖入或选择离线 ZIP。校验通过会显示版本和更新内容，确认后停止服务、替换应用文件并重新打开。顶部 GitHub 图标和在线更新都使用「设置 → 启动器设置」中的项目仓库地址。Fork 可修改 `package.json` 中的 `repository.url` 来设置默认地址。

从 v0.1.24 或更早版本迁移时，先退出旧应用，将新版 ZIP 完整解压到新目录，再打开 `BasaltLauncher.exe`。旧版的更新器只识别旧包格式。新版会继续使用已有的应用数据目录。

关闭窗口默认会询问是否退出或最小化到系统托盘。可在询问窗口记住选择，也可在「设置 → 启动器设置」随时调整。隐藏到托盘后，服务和下载会继续运行。

## 许可证与致谢

启动器源码采用 [MIT 许可证](LICENSE)。Basalt 引擎和模型适用各自的许可证。引擎、依赖与上游参考见 [第三方声明](THIRD_PARTY_NOTICES.md)。

安全问题请参阅 [SECURITY.md](SECURITY.md)。

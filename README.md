<p align="center">
  <img src="src/ui/assets/basalt-mark.png" width="76" alt="">
</p>
<h1 align="center">Basalt Launcher</h1>

<p align="center">在 Windows 上管理 Basalt 版本、模型和启动方案，直接在桌面端测试与调参。</p>

<p align="center">
  <a href="https://github.com/cdsama/BasaltLauncher/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/cdsama/BasaltLauncher?label=release&amp;color=218566"></a>
  <a href="https://github.com/cdsama/BasaltLauncher/releases"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-2563eb"></a>
  <a href="https://github.com/cdsama/BasaltLauncher/actions/workflows/check.yml"><img alt="Check workflow" src="https://github.com/cdsama/BasaltLauncher/actions/workflows/check.yml/badge.svg"></a>
  <a href="https://github.com/cdsama/BasaltLauncher/releases"><img alt="GitHub downloads" src="https://img.shields.io/github/downloads/cdsama/BasaltLauncher/total?color=5865b1"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-526279"></a>
</p>

<p align="center">
  <a href="https://github.com/cdsama/BasaltLauncher/releases/latest"><strong>下载 Windows x64 便携版</strong></a> ·
  <a href="README.en.md">English</a> ·
  <a href="CHANGELOG.md">更新记录</a> ·
  <a href="https://github.com/cdsama/BasaltLauncher/issues">反馈问题</a>
</p>

![工作台显示服务状态、已选模型、显存占用和适配器挂载关系](docs/screenshots/dashboard.png)

> 截图来自 Launcher v0.1.58 的中文界面。模型、对话和性能数据均为演示数据，不代表实测性能。

[快速上手](#快速上手) · [模型与下载](#模型与下载) · [启动配置](#启动配置) · [模型测试](#模型测试) · [性能与调参](#性能与调参) · [更新与设置](#更新与设置) · [开发与打包](#开发与打包)

## 快速上手

1. **打开启动器。** 下载 [最新发行版](https://github.com/cdsama/BasaltLauncher/releases/latest) 的 Windows x64 ZIP，完整解压到可写目录，运行 `BasaltLauncher.exe`。界面可切换简体中文、英语和日语。
2. **安装引擎。** 打开「引擎版本」，下载并启用一个版本。启动器从官方 Releases 获取预编译包，不需要克隆源码。安装前请核对[上游平台要求](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives)。
3. **选择模型。** 已有 `.basalt` 文件时，在「模型库」导入并点击「选用」。也可以通过「Hugging Face」搜索和下载。
4. **启动并试用。** 点击工作台的「一键启动」。首次启动可能需要准备依赖，可在运行日志查看进度。服务就绪后，进入「模型测试」发送第一条消息。

要接入其他应用，打开工作台右上角的 **连接与诊断**，复制当前服务地址、模型名或 Python、Node.js、PowerShell、cURL 示例。启动器会根据当前配置生成示例，密钥通过环境变量提供。

## 模型与下载

| 想做什么 | 在启动器里怎么操作 |
| --- | --- |
| 查找模型 | 在「Hugging Face」输入关键词或 `作者/仓库名`，查看文件和大小，或在浏览器中打开原仓库。 |
| 跟踪大文件下载 | 在「下载任务」查看即时速度、平均速度、已用时间和预计剩余时间。支持暂停、续传和校验。 |
| 转换已有模型 | 在「模型库」导入原模型，或在搜索结果中选择「下载并转换」。启动器列出所需文件、获取转换脚本并预填参数。也可以先下载、稍后再转换。 |
| 检查模型文件 | 在「模型库」打开详情，核对文件大小、分片关系和文件段。文件头检查不能代替完整哈希校验。 |
| 管理适配器 | 在「模型库 → 适配器管理」登记本地文件或 PEFT 文件夹，选择基础模型和别名，编辑权重并保存。移除登记会保留磁盘文件。 |

<details>
<summary>查看适配器管理界面与转换注意事项</summary>

![适配器管理页中为基础模型设置别名、文件、权重和生效层](docs/screenshots/adapters.png)

转换前请为原文件和输出文件分别预留空间。打开「模型库 → 转换说明」核对当前版本可用的方案。转换完成后可选用生成的模型，或将它加入启动配置。下载的原模型可单独移到回收站，本地导入的原模型仅移除记录。

</details>

## 启动配置

**先选编辑范围，再改参数。** 在「全局」选主模型、附加模型和公共设置。切到具体模型时，只编辑它的覆盖项。参数卡片会标明值的来源。点击其他模型的已保存值，可以复制到当前草稿，编辑范围保持不变。

![启动配置页选择单个模型，查看参数当前值、默认值和可复用设置](docs/screenshots/launch-configuration.png)

- **查找参数**　按名称、释义或标签筛选，勾选「仅显示已修改」复查变更。从参数卡片跳转到对应文档，也可在「引擎文档」中按目录、关键词或正则搜索。加载模型后可翻译文档、选中段落继续提问。
- **保存多套方案**　在页面底部将草稿另存为命名方案。载入方案只更新编辑区，保留当前引擎版本。可以先预览最终命令和 JSON，再保存或重启。
- **升级前检查**　在「引擎版本」对比两个已安装版本的配置差异，筛选已设置的参数。切换运行中的引擎会在确认后中断请求并重启服务。

<details>
<summary>版本扫描、外部修改与配置恢复</summary>

启动器结合所选发行包的命令行帮助和文档发现新参数。切换版本后可点击「重新扫描参数」。如果引擎未提供完整的配置描述，部分差异可能无法判定。

启动器生成配置后会定期检查外部修改，覆盖前也会检查。点击「查看差异」选择导入或保留，原文件会备份在同一目录。导入会替换当前草稿，重新生成配置时行内注释会移至文件顶部。可通过「配置快照」恢复历史设置。

</details>

## 模型测试

选择服务中已加载的模型，创建会话，添加图片、视频或文件。每条回复下方都能查看首字延迟、生成速度、思考耗时和总耗时。切换会话不会中断正在生成的回复。

![模型测试界面显示多轮对话、逐条性能指标和输入区的工具与权限选项](docs/screenshots/model-test.png)

| 入口 | 用途 |
| --- | --- |
| 会话与消息 | 设置会话系统提示词，搜索标题或正文，复制、重新生成、删除消息，或从某条消息分支到新会话。可导出 Markdown。 |
| 工作区与工具 | 选择工作目录，按需启用文件操作、命令、网页搜索和读取。权限模式可选仅聊天、先询问、只读或自动。 |
| 轨迹 | 按顺序检查请求、模型回复、工具参数和执行结果，定位一次测试在哪一步出现问题。 |
| 工作台 → API | 按分类选择接口，填写参数并查看自动生成的 JSON，直接发送请求、检查响应头和流式结果。 |

<details>
<summary>会话队列、隐私与旧版数据迁移</summary>

- 每个会话有独立队列。生成期间可以切换会话，当前请求继续运行。请求结束后，启动器只会自动发送当前会话里未暂停且模型匹配的下一条消息。其他会话的待发消息可切回后手动继续。
- 待发消息和附件路径保存在本机，重启后暂停。原附件需保留在原位置。未发送的输入框草稿只在本次打开期间保留。
- 聊天记录每次加载 30 轮，点击「加载更早的消息」查看历史。模型实际收到的上下文仍受上下文预算和压缩设置限制。
- 首次升级会将旧版 `test-sessions.json` 迁移到 `test-sessions.json.d/`，原文件保留为独立备份。旧版程序只能看到原文件里的内容。确认迁移完成后可在「设置 → 会话与数据管理」中删除备份。
- 轨迹可能包含对话、工作区文件内容和工具结果。可分别控制新消息的轨迹和思考内容保存。保留期限默认永久，启用后在启动时清理过期轨迹。清理轨迹保留聊天正文和思考内容，删除会话不会删除旧版备份。

</details>

## 性能与调参

### 怎样比较两套配置

1. 在「模型测试 → 性能测试」固定测试内容、输出上限和并发数。设置预热与正式轮数，预热不计入结果。
2. 运行第一套配置。测试结束后会直接弹出结果，记录保存在本机。更换启动方案后，复用相同测试设置再次运行。自定义提示词和图片需要重新提供。
3. 在历史记录中勾选两条，查看启动参数差异、生成速度和首字延迟。可导出 CSV 或 JSON，也可以把测试配置另存为启动方案。

![性能测试的场景选择、预热轮次、并发设置及可对比的历史记录](docs/screenshots/benchmark.png)

### 观察负载

进入「工作台 → 性能监控」查看最近 15 分钟或 1 小时的曲线。启动器每 5 秒采样，按模型和日期汇总用量，可导出近 30 天的 CSV。未上报的指标显示为「—」。启动器未运行期间的用量不会补记。

![性能监控展示吞吐量、显存、系统内存、GPU 指标和请求槽位](docs/screenshots/monitor.png)

### 生成建议或自动跑分

| | AI 调参助手 | 自动调优 |
| --- | --- | --- |
| 入口 | 工作台 → AI 调参助手 | 模型测试 → 性能测试 |
| 适合 | 想知道哪些设置值得改 | 已有候选值，想用同一组测试比较 |
| 操作 | 选择目标模型，锁定不想改的参数，描述目标 | 输入候选值，留空的参数沿用当前配置，最多组合 24 组 |
| 结果 | 查看参数差异、配置检查和显存规划，确认后应用。验证推理失败会尝试恢复原方案 | 按速度、延迟或显存排序，手动选择要保留的方案。支持用相同条件续测 |

> **请在服务空闲时运行自动调优。** 确认后，启动器会暂停其管理的服务，当前请求会中断。测试结束或取消时会尝试恢复原配置。仅生成 AI 建议不会重启服务。

![AI 调参助手展示锁定项、拟修改的参数和应用前后的显存规划](docs/screenshots/tuning.png)

## 更新与设置

- **更新启动器**　点击左下角版本号，从 GitHub Releases 下载更新，或拖入离线 ZIP。核对校验结果、版本号和更新说明，确认后启动器会停止服务、更新文件并重新打开。
- **管理引擎**　在「引擎版本」单独安装、切换或移除未启用的版本。支持手动指定发行链接、HTTPS 镜像、本地压缩包或解压目录。
- **配置网络**　在「设置」保存代理并测试 GitHub、Hugging Face 的连接。受限仓库可使用保存的只读令牌或 `HF_TOKEN`。
- **控制启动和关闭行为**　登录 Windows 后打开启动器、打开后自动启动服务可分别开启，默认均关闭。关闭窗口可选择询问、退出或最小化到托盘，托盘模式下服务和下载继续运行。

从 v0.1.24 或更早版本升级，请退出旧版并将新 ZIP 完整解压到新目录。Fork 可在设置中修改项目仓库地址，或调整 `package.json` 的 `repository.url` 作为默认值。

## 开发与打包

需要 Node.js 22.12+。Windows 打包使用系统 .NET Framework 4.x 的 C# 编译器构建更新组件。运行开发版时，可用 `BASALT_LAUNCHER_DATA` 指定独立的应用数据目录。

```sh
npm ci
npm start
npm run check
npm test
npm run build
```

Windows 构建输出位于 `dist/`，包含 ZIP 和同名 `.sha256` 文件。[参与贡献](CONTRIBUTING.md) · [发布流程](RELEASING.md)

## 许可证

启动器源码采用 MIT 许可证。Basalt 引擎、模型和依赖适用各自的许可证。[项目许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [安全报告](SECURITY.md)

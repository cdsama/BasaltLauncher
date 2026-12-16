# 第三方声明 / Third-party notices

Basalt Launcher 是独立的社区启动器，通过官方 Releases 使用 Basalt 推理引擎的预编译发行包。启动器的使用流程参考了 Strata。

Basalt Launcher is an independent community launcher. It uses the prebuilt Basalt binaries from the upstream releases, and its workflow is informed by Strata.

- [Basalt](https://github.com/jesdga95/basalt) · MIT. 引擎发行包内含其自身的许可证和第三方声明。
- 界面、程序和托盘的图形图标取自 [Basalt 官方深色版标识](https://github.com/jesdga95/basalt/blob/main/assets/basalt-lockup-dark.png) 的六边形图案，参见 [上游许可证](https://github.com/jesdga95/basalt/blob/main/LICENSE)。
- [Strata](https://github.com/Niko1221/Strata) · MIT. 桌面启动流程参考。
- [blakejs](https://www.npmjs.com/package/blakejs) · MIT · Copyright (c) 2022 Blakejs contributors. 用于官方发行清单的 BLAKE2b 摘要。
- [Hugging Face](https://huggingface.co/) · 模型由各仓库提供。模型和权重遵循其各自的许可及访问条件。

## 随应用分发 / Distributed with the app

| Component | License |
| --- | --- |
| [Electron](https://github.com/electron/electron) | MIT |
| [Phosphor Icons for Web](https://github.com/phosphor-icons/web) | MIT |
| [markdown-it](https://github.com/markdown-it/markdown-it) | MIT |
| [yauzl](https://github.com/thejoshwolfe/yauzl) | MIT |
| argparse | PSF-2.0 |
| entities | BSD-2-Clause |
| linkify-it, mdurl, pend, punycode.js, uc.micro | MIT |

Electron 随附的 `LICENSE` 和 `LICENSES.chromium.html` 位于便携包根目录。npm 运行依赖的原始许可证随各自模块保留在 `resources/app.asar` 中，版本以 [package-lock.json](package-lock.json) 为准。

Electron's `LICENSE` and `LICENSES.chromium.html` are in the portable package root. Each bundled npm module retains its license in `resources/app.asar`. See [package-lock.json](package-lock.json) for pinned versions.

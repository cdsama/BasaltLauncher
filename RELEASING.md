# 发布 Basalt Launcher

## 首次建立公开仓库

- 建议仓库名使用 `basalt-launcher`，描述可用 **Desktop launcher for the Basalt local inference engine**。
- 将本地 `main` 推送到项目所有者的仓库后，启用 Issues、Actions 和私密漏洞报告。工作流在推送和 PR 上检查依赖锁文件和 JavaScript 语法。[启用私密漏洞报告](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository)

## 每次发版

1. 更新 `package.json` 和 `package-lock.json` 中的版本，在 [release-notes.json](release-notes.json) 写入同一版本号、日期、本次变更，并更新 [CHANGELOG.md](CHANGELOG.md)。应用窗口中的升级预览读取打包进 ZIP 的这份发行说明。
2. 在 Windows x64 上使用 Node.js 22.12+ 及系统 .NET Framework 4.x 执行检查和打包。

   ```powershell
   npm.cmd ci
   npm.cmd run check
   npm.cmd run package
   Get-FileHash '.\dist\BasaltDesktop-<版本>-windows-x64.zip' -Algorithm SHA256
   ```

   执行哈希命令时，将 `<版本>` 替换为实际版本号。保留 ZIP 文件名及内部目录结构，供旧版的离线更新功能识别。
3. 从空目录解压启动，核对版本号和窗口标题。从上一版的离线更新窗口导入新 ZIP，核对更新预览和重启行为。对联网或推理功能的改动，验证对应下载或服务入口。
4. 在 GitHub Releases 创建与源码版本对应的 `v<版本>` 标签和条目，附上便携 ZIP、SHA-256 和发行说明。ZIP 作为 Releases 资产上传。

ZIP 内的 `basalt-desktop-release.json` 列出发行说明及每个文件的大小和 SHA-256。校验清单随 ZIP 生成，目前没有发布者签名。

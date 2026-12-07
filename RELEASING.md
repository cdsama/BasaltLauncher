# 发布 Basalt Launcher

## 首次建立公开仓库

- 默认项目地址由 `package.json` 的 `repository.url` 定义，当前为 [cdsama/BasaltLauncher](https://github.com/cdsama/BasaltLauncher)。Fork 发布前可更改默认地址。
- 将本地 `main` 推送到项目所有者的仓库后，启用 Issues、Actions 和私密漏洞报告。工作流在推送和 PR 上检查依赖锁文件和 JavaScript 语法。[启用私密漏洞报告](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository)

## 每次发版

1. 更新 `package.json`、`package-lock.json` 和 [release-notes.json](release-notes.json) 的版本号，在 [CHANGELOG.md](CHANGELOG.md) 追加这次修改的版本和变更。同步补充 `release-notes.json` 的日期和变更，供直接运行源码时预览。构建会汇总 `sinceVersion` 之后的变更并写入 ZIP，用于版本窗口和更新预览。只有上一版已经正式发布到 GitHub Releases，才将 `sinceVersion` 改为该版本并开始新的累计说明。
2. 在 Windows x64 上使用 Node.js 22.12+ 及系统 .NET Framework 4.x 执行检查和打包。

   ```powershell
   npm.cmd ci
   npm.cmd run check
   npm.cmd run build
   Get-FileHash '.\dist\BasaltLauncher-<版本>-windows-x64.zip' -Algorithm SHA256
   ```

   执行哈希命令时，将 `<版本>` 替换为实际版本号。保留 ZIP 文件名及内部目录结构，供旧版的离线更新功能识别。
3. 从空目录解压启动，核对版本和程序图标。对 v0.1.25 之后的版本，从上一版分别测试在线下载和离线导入新 ZIP，核对预览及重启行为。
4. 在 GitHub Releases 创建与源码版本对应的 `v<版本>` 标签和稳定版条目，上传构建生成的 ZIP、同名 `.sha256` 和发行说明。启动器按版本和架构查找 ZIP，版本号和资产名需要与构建输出一致。

ZIP 内的 `basalt-launcher-release.json` 列出发行说明及每个文件的大小和 SHA-256。校验清单随 ZIP 生成，目前没有发布者签名。

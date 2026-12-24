# Basalt Launcher

[简体中文](README.md) · [Download for Windows x64](https://github.com/cdsama/BasaltLauncher/releases/latest) · [Changelog](CHANGELOG.md)

Basalt Launcher is a desktop app for the Basalt local inference engine. Install prebuilt engine releases, download models from Hugging Face, adjust launch settings, and test the running model from the same interface. The app supports English, Simplified Chinese, and Japanese. [Basalt engine](https://github.com/jesdga95/basalt)

![Basalt Launcher dashboard showing the local service, engine and model status, GPU memory, and runtime log](docs/screenshots/dashboard.png)

The screenshots use sample settings, logs, and metrics. [Launch configuration and model test screenshots](README.md#启动配置)

## Quick start

1. Download the Windows x64 ZIP, extract the full archive, and run `BasaltLauncher.exe`. [Latest release](https://github.com/cdsama/BasaltLauncher/releases/latest)
2. Open **Engine releases** and install an engine release. The official Windows build requires a compatible NVIDIA Blackwell GPU, CUDA 13 runtime libraries, and Python 3.12+. Basalt 0.8.0 uses uv with the bundled lockfile. The launcher attempts to install uv via Python if missing. Older engines still use pip and requirements.txt. Launch settings include diagnostics, GPU planning and configuration snapshots. A separate web-port serves the dashboard while inference stays on the API port. [Basalt platform requirements](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives)
3. Download a `.basalt` model from **Hugging Face**, or import a local model into the model library and select it.
4. Start the service from the dashboard. The default address is `127.0.0.1:8080`. Once the service is ready, open **Service status**, **API**, or **Model test**.

Launch settings support per-model overrides and show where each value comes from. Model Test supports multiple chats, attachments, workspace tools, and streaming performance metrics. The engine documentation is searchable inside the app.

## Basalt 0.11

After generating the engine configuration, the launcher checks for external edits every five seconds and before overwriting it. Review changes from the web console under Launch settings. Importing replaces your draft. Both choices back up the original file. Comments move to the top when the file is regenerated. Restart the service to apply changes.

Launch settings compare the selected release with an older installed engine when both provide schemas. GPU planning reports available physical memory and remaining commit separately on Windows. Model testing reads effort tiers, supported inputs and timing data from the running server.

## AI tuning assistant

When the service is reachable, open the assistant under Dashboard. With a model loaded on Basalt 0.8.0 or newer, choose the target model and describe a goal. The local Harness session has no file, command or web tools. Review the proposed model overrides, configuration check and GPU plans before confirming a restart. The planner uses currently available memory. Undo the last tuning from Launch settings even if the service fails to start.

## Session storage and queues

Each session has a separate queue. Switching sessions keeps the running request alive. Only the selected session continues automatically when its model matches. Resume other queues manually. Queued messages and attachment paths survive a restart in a paused state. Drafts stay in memory.

History loads 30 turns at a time. Model context limits still apply. On first upgrade, the launcher migrates conversations and traces to `test-sessions.json.d/` and keeps the original `test-sessions.json` as a separate backup. Settings lets you remove that backup, manage trace retention, and choose whether to save new traces and reasoning. Trace data may include file contents.

## Updates

Click the version number in the lower-left corner to download a GitHub release or select an offline ZIP. Both paths preview the verified version and release notes before installing. The project repository and close-to-tray behavior are configurable in Settings.

Under **Settings → Startup behavior**, you can open the portable launcher at Windows sign-in and start the service with its saved configuration when the launcher opens. Both options default to off.

To migrate from v0.1.24 or earlier, quit the old app and extract the new archive into a fresh directory. The new launcher can use your existing data.

## Development

Use Node.js 22.12 or later.

```sh
npm ci
npm start
npm run check
npm test
npm run build
```

See the [contributing guide](CONTRIBUTING.md) and [release instructions](RELEASING.md). The launcher is licensed under [MIT](LICENSE). The engine, models, and bundled dependencies have their own licenses. [Third-party notices](THIRD_PARTY_NOTICES.md)

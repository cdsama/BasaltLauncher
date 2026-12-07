# Basalt Launcher

[简体中文](README.md) · [Download for Windows x64](https://github.com/cdsama/BasaltLauncher/releases/latest) · [Changelog](CHANGELOG.md)

Basalt Launcher is a desktop app for the Basalt local inference engine. Install prebuilt engine releases, download models from Hugging Face, adjust launch settings, and test the running model from the same interface. The app supports English, Simplified Chinese, and Japanese. [Basalt engine](https://github.com/jesdga95/basalt)

![Basalt Launcher dashboard showing the local service, engine and model status, GPU memory, and runtime log](docs/screenshots/dashboard.png)

The screenshots use sample settings, logs, and metrics. [Launch configuration and model test screenshots](README.md#启动配置)

## Quick start

1. Download the Windows x64 ZIP, extract the full archive, and run `BasaltLauncher.exe`. [Latest release](https://github.com/cdsama/BasaltLauncher/releases/latest)
2. Open **Engine releases** and install an engine release. The official Windows build requires a compatible NVIDIA Blackwell GPU, CUDA 13 runtime libraries, and Python 3.12+. The first launch installs the engine's Python dependencies. [Basalt platform requirements](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives)
3. Download a `.basalt` model from **Hugging Face**, or import a local model into the model library and select it.
4. Start the service from the dashboard. The default address is `127.0.0.1:8080`. Once the service is ready, open **Service status**, **API**, or **Model test**.

Launch settings support per-model overrides and show where each value comes from. Model Test supports multiple chats, attachments, workspace tools, and streaming performance metrics. The engine documentation is searchable inside the app.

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

# Basalt Launcher

[简体中文](README.md) · [Releases](https://github.com/cdsama/BasaltLauncher/releases) · [Changelog](CHANGELOG.md)

An independent desktop launcher for the [Basalt](https://github.com/jesdga95/basalt) local inference engine. Install prebuilt engine releases, download models from Hugging Face, manage launch settings, test the running model, and explore its API. The interface supports English, Simplified Chinese, and Japanese.

## Quick start

1. Download the Windows x64 ZIP from [Releases](https://github.com/cdsama/BasaltLauncher/releases), extract the full archive, and run `BasaltLauncher.exe`.
2. Open **Engine releases** and install an engine release. Basalt requires compatible hardware, CUDA libraries, and Python 3.12+. See the [Basalt platform requirements](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives).
3. Download a `.basalt` model from **Hugging Face**, or import a local model into the model library.
4. Start the service from the dashboard. The default address is `127.0.0.1:8080`. Once the service is ready, open **Service status**, **API**, or **Model test**.

Model Test supports multiple chats, attachments, and optional workspace and web tools. Tool permissions range from chat-only to automatic approval by a local allowlist.

Click the version number in the lower-left corner to download a GitHub release or select an offline ZIP. Both paths preview the verified version and release notes before installing. The project repository and close-to-tray behavior are configurable in Settings. To migrate from v0.1.24 or earlier, quit the old application and extract the new archive into a fresh directory. The new launcher can use your existing data.

## Development

Install Node.js 22.12 or later, then run:

```sh
npm ci
npm run check
npm start
```

See the [contributing guide](CONTRIBUTING.md) and [release instructions](RELEASING.md) for packaging. The launcher is licensed under [MIT](LICENSE). The inference engine and model files have their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.md).

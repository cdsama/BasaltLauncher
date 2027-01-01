<p align="center">
  <img src="src/ui/assets/basalt-mark.png" width="76" alt="">
</p>
<h1 align="center">Basalt Launcher</h1>

<p align="center">A Windows desktop app for managing Basalt installations, models, launch settings and tests.</p>

<p align="center">
  <a href="https://github.com/cdsama/BasaltLauncher/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/cdsama/BasaltLauncher?label=release&amp;color=218566"></a>
  <a href="https://github.com/cdsama/BasaltLauncher/releases"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-2563eb"></a>
  <a href="https://github.com/cdsama/BasaltLauncher/actions/workflows/check.yml"><img alt="Check workflow" src="https://github.com/cdsama/BasaltLauncher/actions/workflows/check.yml/badge.svg"></a>
  <a href="https://github.com/cdsama/BasaltLauncher/releases"><img alt="GitHub downloads" src="https://img.shields.io/github/downloads/cdsama/BasaltLauncher/total?color=5865b1"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-526279"></a>
</p>

<p align="center">
  <a href="https://github.com/cdsama/BasaltLauncher/releases/latest"><strong>Download for Windows x64</strong></a> ·
  <a href="README.md">简体中文</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/cdsama/BasaltLauncher/issues">Report an issue</a>
</p>

![Launcher dashboard with the active model, GPU memory use and adapter bindings](docs/screenshots/dashboard.png)

> Screenshots show the Chinese interface in Launcher v0.1.58. Models, conversations and measurements are illustrative. They are not benchmark results.

[Quick start](#quick-start) · [Models](#models-and-downloads) · [Settings](#launch-settings) · [Chat](#model-testing) · [Benchmarks](#benchmarks-and-tuning) · [Updates](#updates-and-desktop-settings) · [Development](#development)

## Quick start

1. Download the [Windows x64 ZIP](https://github.com/cdsama/BasaltLauncher/releases/latest), extract it into a writable directory and run `BasaltLauncher.exe`. Choose English, Simplified Chinese or Japanese in Settings.
2. Open **Engine releases** and install a version. The launcher downloads prebuilt release archives. Check [upstream platform requirements](https://github.com/jesdga95/basalt/blob/main/docs/platforms.md#release-archives) before installing.
3. Import a local `.basalt` file in the model library or download one from Hugging Face. Select it as the primary model.
4. Start the service from the dashboard. The first launch may take longer while dependencies are prepared. Follow the log, then open **Model test** and send a message.

To connect another app, open the connection and diagnostics panel on the dashboard. Copy the current address and model name, or use the generated Python, Node.js, PowerShell or cURL example. The examples read the API key from an environment variable.

## Models and downloads

| Task | In the launcher |
| --- | --- |
| Find a model | Search Hugging Face by keyword or `owner/repository`. Inspect files and sizes before downloading. |
| Track a download | Pause or resume transfers and compare current speed, average speed, elapsed time and estimated time remaining. |
| Convert a model | Import source files or select download and convert. The launcher lists required inputs, fetches conversion scripts and fills out the command options. Keep room for both source and output files. |
| Inspect a model | Check file size, shards and named sections. Header checks do not verify the full contents of the weights. |
| Manage adapters | Register a local file or PEFT directory, select the base model, assign an alias and edit weights. Removing a registration leaves files on disk. |

<details>
<summary>View adapter management</summary>

![Adapter editor with a base model, alias, local file and weight controls](docs/screenshots/adapters.png)

</details>

## Launch settings

Choose **Global** to select primary and additional models and edit shared settings. Select a specific model to edit its overrides. Each field shows where its value comes from. Clicking a saved value from another model copies it into the current draft without switching scope.

![Launch settings showing a per-model override and inherited values](docs/screenshots/launch-configuration.png)

- Search by parameter name or description, filter by scope and show only modified values. Jump to the matching documentation, search with regular expressions, translate a document or ask the loaded model to explain a selection.
- Save a draft as a named preset. Loading a preset keeps the current engine version. Preview the command and JSON before saving or restarting.
- Compare two installed versions when both provide configuration schemas. Rescan to discover new options. Review external edits before overwriting the generated configuration, or restore a snapshot.

## Model testing

Switch models and sessions, attach files, set a session prompt and inspect timing metrics below each reply. Search messages, regenerate a reply, branch into another conversation or export Markdown.

![Chat sessions with per-message timings, tools and permissions](docs/screenshots/model-test.png)

Choose a workspace and enable only the tools you need. The trace view shows requests, responses, tool arguments and results. For direct API testing, select an endpoint, edit parameters and inspect the generated JSON, headers and streamed response.

<details>
<summary>Session storage, queues and privacy</summary>

Each session has a separate queue. Switching sessions keeps the running request alive. Only the selected session continues automatically when its model matches. Resume other queues manually. Queued messages and attachment paths survive a restart in a paused state. Drafts stay in memory.

History loads 30 turns at a time. Model context limits still apply. On first upgrade, the launcher migrates conversations and traces to `test-sessions.json.d/` and keeps the original `test-sessions.json` as a separate backup. Settings lets you remove that backup, manage trace retention, and choose whether to save new traces and reasoning. Trace data may include file contents.

</details>

## Benchmarks and tuning

In **Model test → Performance test**, fix the prompt, output limit and concurrency. Set warm-up and measured rounds. Warm-up rounds are excluded from the statistics. Run once per preset, then select two records to compare the settings and results. Re-enter custom prompts and images when reusing a test.

![Benchmark settings and comparison history](docs/screenshots/benchmark.png)

The dashboard monitor samples every five seconds. Inspect throughput, memory, GPU activity and request slots over 15 minutes or one hour. Export up to 30 days of observed usage by model. Missing metrics appear as dashes.

![Performance monitor with time series and active request slots](docs/screenshots/monitor.png)

| Goal | Tool | What happens |
| --- | --- | --- |
| Get suggestions | Dashboard → AI tuning assistant | Choose a model, lock parameters and describe a goal. Review the proposed changes, configuration check and memory plan before confirming a restart. The launcher attempts rollback if the verification request fails. |
| Compare candidate values | Model test → Performance test → Automatic tuning | Test up to 24 combinations, rank results and save a preferred configuration. Resume unfinished runs with the same settings. |

> **Run automatic tuning when the service is idle.** After confirmation, the launcher stops the managed service and interrupts active requests. It attempts to restore the previous configuration when testing finishes or is cancelled. Generating an AI proposal alone does not restart the service.

![AI tuning proposal with locked parameters and a memory plan](docs/screenshots/tuning.png)

## Updates and desktop settings

- Click the version in the bottom-left corner to download a launcher release or drop in an offline ZIP. Review the version and changes before confirming. Installation stops the service and reopens the launcher.
- Manage engine versions separately. Install from a release link, HTTPS mirror, archive or extracted folder. Switching versions while serving requires confirmation and interrupts active requests.
- Configure a proxy and test connectivity to GitHub and Hugging Face. Use a saved read-only token or `HF_TOKEN` for restricted repositories.
- Windows sign-in startup and automatic service startup are independent and off by default. Closing the window can prompt, exit or minimize to the tray.

For upgrades from v0.1.24 or earlier, quit the old launcher and extract the new archive to a fresh directory. Forks can change the update repository in Settings or set the default in `package.json` under `repository.url`.

## Development

Use Node.js 22.12 or later. Set `BASALT_LAUNCHER_DATA` to a separate directory to isolate development data. Windows packaging uses the .NET Framework 4.x C# compiler.

```sh
npm ci
npm start
npm run check
npm test
npm run build
```

See the [contributing guide](CONTRIBUTING.md) and [release instructions](RELEASING.md). The launcher is licensed under [MIT](LICENSE). The engine, models, and bundled dependencies have their own licenses. [Third-party notices](THIRD_PARTY_NOTICES.md)

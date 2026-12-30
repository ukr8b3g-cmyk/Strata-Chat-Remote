# Strata Chat

Light, Standard and Advanced differ only in the recommended LLM. All features are available in the same download.

[日本語で読む](README.md) · [Japanese setup guide](Standard/docs/human/START.md) · [AI editing instructions](Standard/AGENTS.md)

A Windows x64 template for spoken Japanese conversations. Run recognition and speech synthesis on your PC. Choose a built-in GGUF model, a local server or a second PC on your LAN.

[Greeting](Standard/docs/demo/01-start.mp3) · [Memory correction](Standard/docs/demo/03-meeting.mp3) · [Interruption and arithmetic](Standard/docs/demo/04-switch.mp3) · [Male input](Standard/docs/demo/02-flowers.mp3) · [Female input](Standard/docs/demo/05-flowers.mp3)

[![Voice conversation, singing and image creation](docs/standard-preview.jpg)](https://ukr8b3g-cmyk.github.io/Strata-Chat-Remote/)

[Play the demo](https://ukr8b3g-cmyk.github.io/Strata-Chat-Remote/) · [MP4](docs/standard-preview.mp4). The Windows app uses Qwen3.5 4B and Vulkan. Irodori synthesized the spoken requests. The app generated the replies, song and picture during recording. Generation waits are shortened on screen.

We tested corrections, interruptions and recovery using synthetic Japanese speech. Development logs include 7,120 inputs across 331 runs. The 319 runs with timing logs total approximately 22 hours including setup, waiting and overlapping runs. [Results and timing methodology (Japanese)](docs/VOICE-TESTS.md) · [Run data](docs/voice-runs.csv) · [Turn data](docs/voice-turns.csv)

## Try it

[Download the Windows x64 preview](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.3/Strata-Chat-1.0.0-preview.3-Windows-x64.zip) · [SHA-256](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.3/Strata-Chat-1.0.0-preview.3-Windows-x64.zip.sha256)

This is preview 1.0.0-preview.3. Use an AVX2 CPU and a recent Edge or Chrome. The app runs from the extracted folder.

1. Extract the portable ZIP (~59.3 MB) to a writable directory. Open `Strata Chat\Strata Chat.exe`. In a source checkout, open `Standard\Strata Chat.exe`.
2. Choose **LLMなしで音声を試す** to test speech only (~2.11 GB). For recorded examples without models, open `app/docs/demo/index.html` in the portable folder or `Standard/docs/demo/index.html` in a checkout.
3. Choose **このPCだけで始める** and **準備して使う** for built-in llama.cpp. The default 4B model, Vulkan, Haas and Irodori require about 4.85 GB of downloads when absent. Automatic mode tries installed CUDA, Vulkan and CPU in that order.
4. Click **音声会話を始める** to talk. The default voice is ミュー. Use the power button to exit.

Web search starts enabled. Disable it and use the built-in model for offline chat after setup. Remote servers receive conversation text and relevant history. Keep your working folder private.

## Run Strata on another PC

1. On the PC running Strata, quit the old helper from the system tray. Replace it with [Model Switch R5](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.3/StrataModelSwitch-LAN.exe) and launch it. The same EXE is in `optional/strata_switch/` in the ZIP. Keep Strata open in its desktop window.
2. In Strata Chat, select **接続設定 → リモート → Strata**, check the address and shared API key, then click **一覧を更新**. Existing registrations can be reused.
3. Select a saved model and click **読み込んで使う**. If it is already running, click **このモデルを使う**.

Use a trusted LAN. The remote PC receives the conversation and relevant history. HTTP traffic is unencrypted. [First-time pairing and troubleshooting (Japanese)](Standard/docs/human/REMOTE.md)

## Customize

Light (Qwen3.5 2B Japanese iMatrix), Standard (Qwen3.5 4B HauhauCS) and Advanced (Gemma 4 12B HauhauCS) share the speech, turn-taking and memory components. LM Studio and Ollama can also serve other models. [Voice and avatar](Standard/docs/human/CUSTOMIZE.md) · [Optional image and song tools](Standard/docs/human/CREATE.md) · [Adapters](Standard/ARCHITECTURE.md) · [Porting](Standard/docs/llm/PORTABILITY.md)

Run `.\build.ps1` from the checkout root to build a portable preview in `Standard/out`. [Release checks](docs/RELEASE.md) · [Migration](Standard/docs/human/UPDATE.md) · [Code license](Standard/LICENSE) · [Third-party components and media](Standard/THIRD_PARTY.md)

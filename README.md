# Strata Chat Standard

[日本語で読む](README.ja.md) · [Japanese setup guide](Standard/docs/human/START.md) · [AI editing instructions](Standard/AGENTS.md)

A Windows x64 template for spoken Japanese conversations. Run recognition and speech synthesis on your PC. Choose a built-in GGUF model, a local server or a second PC on your LAN.

[Greeting](Standard/docs/demo/01-start.mp3) · [Memory correction](Standard/docs/demo/03-meeting.mp3) · [Interruption and arithmetic](Standard/docs/demo/04-switch.mp3) · [Male input](Standard/docs/demo/02-flowers.mp3) · [Female input](Standard/docs/demo/05-flowers.mp3)

[![Conversation in the Windows app](docs/standard-preview.jpg)](docs/standard-preview.mp4)

[Watch the 106-second demo](docs/standard-preview.mp4). The screen recording is synchronized with synthetic input and output audio. Open docs/index.html locally for playback and chapter controls.

## Try it

[Download the Windows x64 preview](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.1/Strata-Chat-1.0.0-preview.1-Windows-x64.zip) · [SHA-256](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.1/Strata-Chat-1.0.0-preview.1-Windows-x64.zip.sha256)

This is preview 1.0.0-preview.1. Use an AVX2 CPU and a recent Edge or Chrome. The old Remote installer does not install Standard.

1. Extract the portable ZIP (~59.3 MB) to a writable directory. Open `Strata Chat\Strata Chat.exe`. In a source checkout, open `Standard\Strata Chat.exe`.
2. Choose **LLMなしで音声を試す** to test speech only (~2.11 GB). For recorded examples without models, open `app/docs/demo/index.html` in the portable folder or `Standard/docs/demo/index.html` in a checkout.
3. Choose **このPCだけで始める** and **準備して使う** for built-in llama.cpp. The default 4B model, Vulkan, Haas and Irodori require about 4.85 GB of downloads when absent. Automatic mode tries installed CUDA, Vulkan and CPU in that order.
4. Click **音声会話を始める** to talk. The default voice is ミュー. Use the power button to exit.

Web search starts enabled. Disable it and use the built-in model for offline chat after setup. Remote servers receive conversation text and relevant history. Keep your working folder private.

## Customize

Light (Qwen3.5 2B Japanese iMatrix), Standard (Qwen3.5 4B HauhauCS) and Advanced (Gemma 4 12B HauhauCS) share the speech, turn-taking and memory components. LM Studio and Ollama can also serve other models. [Voice and avatar](Standard/docs/human/CUSTOMIZE.md) · [Optional image and song tools](Standard/docs/human/CREATE.md) · [Adapters](Standard/ARCHITECTURE.md) · [Porting](Standard/docs/llm/PORTABILITY.md)

Run `.\build.ps1` from the checkout root to build a portable preview in `Standard/out`. [Release checks](docs/RELEASE.md) · [Migration](Standard/docs/human/UPDATE.md) · [Code license](Standard/LICENSE) · [Third-party components and media](Standard/THIRD_PARTY.md)

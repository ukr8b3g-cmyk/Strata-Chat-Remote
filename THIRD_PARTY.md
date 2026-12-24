# 同梱物と利用条件

## アプリ本体

Strata Chat Remote と Strata Model Switch の独自コードには [MIT ライセンス](LICENSE) を適用します。第三者のコードとバイナリには、それぞれの配布元のライセンスが適用されます。音声・イラスト・画面写真・商標は本体コードの MIT 許諾の対象外です。

## 音声と画像

- `voices/` の見本は Irodori-TTS の音声合成で作成した14本の WAV と1本の MP3 です。アプリでの試聴、読み上げ、声の固定に利用できます。元の録音、個人の会話や保存したマイボイスは同梱していません。
- 標準音声「ミュー」は、[Irodori-TTS v5 Small PDD 4step の GGUF](https://huggingface.co/sakasegawa/Irodori-TTS-v5-Small-PDD-4step-GGUF) を CPU で使用し、声の説明、演技指示と新しい台詞だけで合成しました。参照録音は使用していません。見本は48 kHz、モノラル、約6.6秒です。
- [原モデルの利用上の注意](https://huggingface.co/Aratako/Irodori-TTS-v5-Small)を確認してください。本人の明示的な同意がない声の複製やなりすまし、誤認を誘う虚偽音声の作成を避けてください。生成音声が偶然実在の声に似る場合があります。生成物を利用する方が、権利と法令への適合を確認してください。
- `pet-beret.png` と `avatar-full.png` には、提供者が配布を許可した原画と表情素材、その加工・追加ポーズを使用しています。画面写真はアプリと各接続先の設定を解説するために掲載しています。記載された製品名・ロゴ等は各権利者に帰属します。これらの素材単体について別途の再配布許諾は付与しません。

## 本体に含まれる第三者コード

| ソフトウェア | ライセンスと同梱場所 |
|---|---|
| [irodori-cpu v0.2.0](https://github.com/nyosegawa/irodori-cpu/tree/v0.2.0) の [Windows x64 移植版 v0.1.0](https://github.com/ukr8b3g-cmyk/irodori-cpu-windows/tree/v0.1.0)（メインアプリのみ） | Apache-2.0。ファイル読み込み、CPU 判定、スレッド制御、CLI を変更。詳細とライセンスは native/NOTICE.md、native/LICENSE、native/UNICODE-LICENSE.txt |
| [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) | MIT、`gpu/LICENSE`。PDD 対応、保存場所、音声入出力、透かしモデルの読み込みを本アプリ向けに調整 |
| [DACVAE](https://github.com/facebookresearch/dacvae) | Apache-2.0、`gpu/dacvae/LICENSE` |
| [SilentCipher](https://github.com/sony/silentcipher) | MIT、`gpu/silentcipher/LICENSE` |
| [speech.cpp](https://github.com/foxn2000/speech.cpp/tree/85c9461cbeb22b7c7a6af01d34c5bf0200e30358) と [ggml](https://github.com/ggml-org/ggml/tree/2e0321200c448d94b3528ff69e432125967a8430) の Windows x64 用 DLL（CPU / Vulkan） | MIT、`haas15/speech-LICENSE` と `haas15/ggml-LICENSE`。診断用のソースパスをビルド元のリビジョン表記に変更 |
| [Haas-ja-v1.0-Ternary](https://huggingface.co/StudioYebisu-ship-it/Haas-ja-v1.0-Ternary) の推論コード | Apache-2.0、`haas_ja/LICENSE` |
| [CPython 3.12.10 Windows embeddable x64](https://www.python.org/downloads/release/python-31210/) | PSF および構成要素別の条件、`runtime/LICENSE.txt`。モジュール検索パスを本体用に設定 |
| pip 25.3、pypdf 6.12.0、Pillow 13.0.0 | 順に MIT、BSD-3-Clause、MIT-CMU。依存ソフトを含む通知は `runtime/` の各 `.dist-info/licenses/` 以下 |
| argbind 0.3.9、randomname 0.2.1 | MIT、`wheels/` 内の各 wheel の `.dist-info/licenses/` 以下 |

Pillow の一部に FreeType Project (https://freetype.org/) のソフトウェアを使用しています。JPEG の処理には Independent JPEG Group の成果が含まれています。著作権表示と条件は Pillow の LICENSE を参照してください。

Windows 用 Python バイナリ内の Microsoft 再頒布可能コードについては `runtime/LICENSE.txt` の条件を守ってください。権利表示の改変、Microsoft による提供・推奨と誤解させる商標利用、Microsoft の対象外プラットフォームへの配布、悪意ある・欺瞞的・違法なプログラムへの組み込みは認められません。再配布の際も条件と権利表示を引き継いでください。

## 必要に応じて別途取得するもの

音声機能の追加時に選んだモデルと実行環境だけを取得します。モデルファイルの取得元とハッシュは `models.json`、ライブラリの指定は `gpu.txt`、`haas15.txt`、`haas.txt`、`whisper.txt`、CPU 実行環境は `native/` に記載しています。

- 上記の GGUF（MIT）と、必要な場合の Microsoft Visual C++ x64 再頒布可能パッケージ。CPU と GPU の透かし処理は異なり、CPU 版には GPU 版と同じ透かし処理はありません。
- [DeNA PDD 4step](https://huggingface.co/dena-ai/Irodori-TTS-v5-Small-PDD-4step)、[PDD 2step](https://huggingface.co/dena-ai/Irodori-TTS-v5-Small-PDD-2step)、[Semantic DACVAE](https://huggingface.co/Aratako/Semantic-DACVAE-Japanese-32dim)、[SilentCipher モデル](https://huggingface.co/Sony/SilentCipher)。GPU 版では透かし処理を維持しています。
- [Haas-ja v1.5 GGUF](https://huggingface.co/Holy-fox/haas-ja-v1.5-GGUF)（Apache-2.0）の Q8_0 または Q4_K。モデルはインストーラーに含みません。
- 上記の Haas-ja v1.0 モデル、[faster-whisper-base](https://huggingface.co/Systran/faster-whisper-base)、各依存ライブラリ。各配布元の条件が適用されます。

Strata Model Switch のインストーラーには、本体用の Python、音声処理コード、音声見本、追加モデルは含まれません。

## v0.3.0 の追加機能

- 歌唱の音声処理には [WORLD](https://github.com/mmorise/World) を利用しています。著作権と再配布条件は同梱の `native/WORLD-LICENSE.txt` に記載しています。FFmpeg は別途ご用意ください。
- CPU 読み上げ用に連続発話と処理速度を改良したワーカーを追加しています。ライセンスは `native/LICENSE` と `native/NOTICE.md`、ビルド手順と差分はリポジトリ内の `native/continuity` を参照してください。
- 画像生成の追加時に [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp)、[Anima Turbo v1.2b GGUF](https://huggingface.co/EternalDragon/Anima-Turbo-V1.2b-GGUF)、[Qwen3 0.6B Base GGUF](https://huggingface.co/mradermacher/Qwen3-0.6B-Base-GGUF)、[TAEHV](https://github.com/madebyollin/taehv)、[TagComplete-Neo の辞書](https://github.com/ukr8b3g-cmyk/TagComplete-Neo-Multi-CSV) を取得します。NVIDIA 版は CUDA ランタイムを含む配布物を取得します。
- [Meguru-30M ONNX](https://huggingface.co/alfredplpl/Meguru-30M-onnx) を選んだ場合のみ、INT8 モデル、トークナイザー、ONNX Runtime などを取得します。
- 上記の追加モデル・画像エンジン・ユーザー指定の LoRA はセットアップ EXE に含めていません。各配布元の利用条件を確認してご利用ください。モデルの取得先と SHA-256 は `models.json` を参照してください。

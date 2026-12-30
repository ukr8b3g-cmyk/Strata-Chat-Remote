# 同梱物と取得先の確認

このテンプレートは手元での試験用です。モデルと素材の再配布条件を確認した公開パッケージではありません。公開を検討するときは、採用する版ごとに出典、条件、必要な表記を確認してください。

| 対象 | 参照するファイル |
| --- | --- |
| Strata Chatの既存コード | [LICENSE](LICENSE) |
| 任意の画像生成 | [Anima Lite](optional/creation/notices/Anima-Lite-MIT.txt)・[stable-diffusion.cpp](optional/creation/notices/stable-diffusion.cpp.txt)・[TAEHV](optional/creation/notices/TAEHV.txt)・[CircleStone](optional/creation/notices/CircleStone.md)・[NVIDIA](optional/creation/notices/NVIDIA-Open-Model.txt)・[Apache 2.0](optional/creation/notices/Apache-2.0.txt)。利用条件は部品やモデルごとに異なります。 |
| 任意の音楽生成 | [歌唱補正のソース](optional/creation/native/sing_live.cpp)と実行ファイル。音声の分析と合成に [WORLD](optional/creation/notices/WORLD.txt) を使用します。FFmpegは利用者のPCにある版を参照します。 |
| オプションの依存関係 | [部品表と照合値](optional/creation/components.json)。PillowとNumPyは選択時に専用フォルダーへ展開し、各wheelの同梱表記を保持します。取得したモデル、実行環境、作品、学習結果は軽量ZIPに含めません。 |
| Windows用Python 3.12、pip | [Python](runtime/LICENSE.txt)・[pip](runtime/pip-25.3.dist-info/licenses/LICENSE.txt) とその同梱表記 |
| 音声処理バイナリ | [speech.cpp](notices/speech-LICENSE)・[ggml](notices/ggml-LICENSE)・[Irodori](notices/irodori-LICENSE)・[Unicode](notices/UNICODE-LICENSE.txt) |
| Irodori移植版の由来 | [元のNOTICE](notices/irodori-NOTICE.md) は移植元での記述です。このテンプレートの取得・起動手順は [利用マニュアル](docs/human/START.md) に記載しています。 |
| Mecari・pymecari 0.4.0 | [ライセンスと同梱表記](adapters/reading_runtime/pymecari-0.4.0/pymecari-0.4.0.dist-info/licenses/) |
| 音声モデル・追加モデル | [Haas](https://huggingface.co/Holy-fox/haas-ja-v1.5-GGUF)・[Irodori](https://huggingface.co/sakasegawa/Irodori-TTS-v5-Small-PDD-4step-GGUF)・[Meguru](https://huggingface.co/alfredplpl/Meguru-30M-onnx)。取得版と照合値は [downloads.json](downloads.json) に記載 |
| 任意のPythonパッケージ | [Meguruの直接依存](optional/meguru/requirements.txt)。間接依存と同梱表記は追加導入時に確認 |
| 推奨LLM | [モデル候補](models.json)。内蔵で選択できる [Qwen3.5 4B HauhauCS Aggressive](https://huggingface.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive) の Q4_K_M は任意取得です。 |
| 内蔵LLMの実行環境 | [llama.cpp b13731](https://github.com/ggml-org/llama.cpp/releases/tag/b13731) のWindows x64 CPU版を確認後に取得します。取得元とSHA-256は [downloads.json](downloads.json) に記載しています。軽量ZIPにはランタイムとLLM本体を含めません。 |
| アバターと話者素材 | `assets/avatar.png` と `assets/voices/yui.voice.gguf` はデモ用。画像、参照音声、派生した話者の扱いを個別に確認 |
| 試聴用の音声 | [5本の会話例](docs/demo/index.html)。Irodoriで合成したケイとユイの入力、ユイの読み上げを試験時刻に合わせてMP3に変換。実マイクの録音は不使用です。公開前に両話者の元音声、生成音声、会話例の利用範囲を確認してください。 |

軽量ZIPには読み辞書、音声用の実行ファイル、デモの画像と話者を含みます。Haas・Irodoriの本体、Meguruの重みや追加パッケージ、個人の履歴と検証出力は含みません。

# Strata Chat

Windowsで動く日本語の音声会話アプリです。返事の途中で話しかけたり、一度伝えた予定を言い直したりできます。

**Light・Standard・Advancedの違いは、推奨する会話モデル（LLM）だけです。** ダウンロードするZIPは一つ。音声認識、読み上げ、割り込み、記憶、アバター、画像や歌の作成機能は共通です。

音声認識と読み上げは手元のPCで動きます。会話モデル（LLM）はZIPに含めていません。初回に推奨モデルを取得するか、普段使っているLLMに接続してください。

**[Windows x64 版をダウンロード（59.3 MB）](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.3/Strata-Chat-1.0.0-preview.3-Windows-x64.zip)**　[リリースと照合値](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/tag/v1.0.0-preview.3)　[English](README.en.md)

[![声でミューに歌と画像を頼む様子。クリックで再生ページへ](docs/standard-preview.jpg)](https://ukr8b3g-cmyk.github.io/Strata-Chat-Remote/)

**[動画を見る（1分7秒）・5つの会話例を聞く](https://ukr8b3g-cmyk.github.io/Strata-Chat-Remote/)**　[動画ファイル](docs/standard-preview.mp4)　[セットアップ](Standard/docs/human/START.md)

## 声で歌と絵を頼んでみる

> 「今日はちょっと疲れたな。寝る前に何かほっとする話を一言お願い」

> 「雨上がりの虹の歌を歌って」

> 「青空に大きな虹がかかっている花畑の画像を作成して」

動画では、ミューが返事をしたあと、10秒の歌を歌い、虹のかかった花畑を描きます。途中で設定画面を開く必要はありません。撮影前に「作成」で画像と音楽を有効にしています。

会話モデルは内蔵のQwen3.5 4B、画像生成はAnima Turbo、処理先はVulkanです。Irodoriで作ったケイの声を通常の会話画面に入力しました。歌と画像の生成待ちは一部短縮しています。

## 言い直しと割り込みを聞く

[待ち合わせ場所を北口から南口に訂正する](Standard/docs/demo/03-meeting.mp3) ／ [京都の案内に割り込んで計算を頼む](Standard/docs/demo/04-switch.mp3)

## 会話のどこを調整したか

「少し楽しみ」と言ったときに、返事が「ワクワクした気持ちが溢れて」まで膨らむことがありました。調整後の同じ場面では「そっか、少し楽しみになってきたんだね」と返しています。

言い直した時刻だけを覚え直すことや、返事の途中で話しかけたときに読み上げを止めて次の話を聞くことも、男女の合成音声で繰り返し試しました。

開発中の自動試験で記録した音声入力は **7,120件**。実行時間を確認できた319回分の累計は **約22時間** です。準備や待機、並行実行を含みます。

[修正前後の結果と時間の内訳](docs/VOICE-TESTS.md) ・ [試験ごとのCSV](docs/voice-runs.csv) ・ [発話ごとのCSV](docs/voice-turns.csv)

## 最初の会話まで

Windows x64、AVX2対応CPU、EdgeまたはChromeを使います。ZIPをすべて展開し、三日月の **Strata Chat.exe** を開いてください。GitHubのソースから起動する場合は `Standard\Strata Chat.exe` です。

| 試したいこと | 最初に選ぶ項目 | 追加で取得する容量の目安 |
|---|---|---:|
| 会話例を聞く | 展開先の `app/docs/demo/index.html` を開く | なし |
| LLMを入れずに音声認識と読み上げを試す | 「LLMなしで音声を試す」→「音声を準備」 | 約2.11 GB |
| このPCで自由に話す | 「このPCだけで始める」→「準備して使う」 | 音声、4B、Vulkanを合わせて約4.85 GB |
| 手元のLM StudioやOllamaを使う | 「ローカル」または「リモート」 | 音声が未導入なら約2.11 GB。会話モデルは接続先で用意 |

接続先とモデル名が出たら「音声会話を始める」を押します。初期の声はミューです。アバターの下にある名前を押すと、10人の声から選べます。

**Web検索は初期状態でオンです。** 検索時は検索語が外部に送られます。モデルの準備後にPC内で会話するには、内蔵モデルを選んでWeb検索をオフにしてください。別PCに接続すると、会話の文章と参照する履歴が接続先に送られます。

[接続とモデルの管理](Standard/docs/human/REMOTE.md) ／ [設定の引き継ぎと復旧](Standard/docs/human/UPDATE.md)

## 話すタイミングと声の調整

話の途中で少し黙ったとき、まだ続きがあるのか、返事をしていいのか。読み上げ中に入った「うん」は相づちか、それとも話したいのか。こうした発話の区切りや割り込みは、音声会話の側で処理しています。固有名詞の聞き取りと読み方は辞書で直せます。

音声認識はHaas、読み上げはIrodoriです。どちらもこのPCで動作します。内蔵の会話モデルは導入済みのCUDA、Vulkan、CPUの順に試し、処理先を手動でも選べます。

## 会話モデルの選び方

配布するZIPは一つです。名前の横の2B・4B・12Bはモデルの規模を表します。

| 推奨構成 | LLM |
|---|---|
| Light | Qwen3.5 2B 日本語 iMatrix |
| Standard | Qwen3.5 4B HauhauCS |
| Advanced | Gemma 4 12B HauhauCS |

推奨以外のモデルも指定できます。手元での動作例と対象条件は[検証表](Standard/README.md)に記載しています。

## 別PCのStrataでモデルを読み込む

1. **Strataを動かすPC**で、通知領域から古い補助アプリを終了します。[Model Switch R5](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.3/StrataModelSwitch-LAN.exe) に入れ替えて起動し、タイトルの「R5」を確認します。ZIPの `optional/strata_switch/` にも同じEXEがあります。Strata本体は専用画面のままで使えます。
2. **手元のStrata Chat**で「接続設定」→「リモート」→「Strata」を選びます。共有アドレスとAPIキーを確認し、「一覧を更新」を押します。登録済みなら番号の再発行は不要です。
3. 未読込のモデルを選び「読み込んで使う」を押します。読み込み済みなら「このモデルを使う」を押してください。

別PCには会話の文章と必要な履歴が送られます。HTTP通信は暗号化されないため、信頼できるLANで使ってください。[初回登録と接続の確認方法](Standard/docs/human/REMOTE.md)

## おまけ

画面上部の「作成」から、使いたい機能だけ追加できます。初期状態ではどちらもオフです。

- 画像を描く　[作例を見る](Standard/docs/demo/window.png)
- 曲を作って歌を歌う（下手）　[10秒だけ聞く](Standard/docs/demo/after-rain.mp3)

## 自分の環境に合わせる

Codexなどに変更を頼む場合は、[AGENTS.md](AGENTS.md) と [実装の手引き](Standard/docs/llm/INSTRUCTIONS.md) を最初に読ませてください。

- [自分の声や画像に変更](Standard/docs/human/CUSTOMIZE.md) ・ [会話の調整](Standard/docs/human/CONVERSATION.md)
- [画像、音楽を追加](Standard/docs/human/CREATE.md) ・ [追加学習の仕組み](Standard/docs/llm/OUTPUT_LORA.md)
- [通常画面と詳細画面](Standard/docs/human/WORKSPACE.md) ・ [日常利用向けの拡張](Standard/docs/llm/DAILY.md)
- [構造と入出力](Standard/ARCHITECTURE.md) ・ [他の環境への移植](Standard/docs/llm/PORTABILITY.md)

リポジトリ直下で `.\build.ps1` を実行すると検査済みZIPとSHA-256を `Standard/out` に作成します。[配布前の確認](docs/RELEASE.md) ・ [更新履歴](CHANGELOG.md) ・ [コードの利用条件](Standard/LICENSE) ・ [同梱物と素材](Standard/THIRD_PARTY.md)

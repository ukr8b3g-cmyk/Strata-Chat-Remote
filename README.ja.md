# Strata Chat Standard

[English](README.md) · [5つの会話例](Standard/README.md) · [セットアップ](Standard/docs/human/START.md) · [更新と復旧](Standard/docs/human/UPDATE.md) · [AI向けの指示書](Standard/AGENTS.md)

Windows PCで日本語の音声会話を試し、声、話し方、記憶、会話モデルを変更できるテンプレートです。音声認識と読み上げはこのPCで実行します。

> ケイ　今度の待ち合わせは、明日の午後二時に駅の北口だよ。
> ユイ　待ち合わせは明日、午後2時、駅の北口です。
> ケイ　いや、北口じゃなくて、南口ね。
> ユイ　待ち合わせは明日、午後2時、駅の南口です。

[この会話を聞く](Standard/docs/demo/03-meeting.mp3) · [割り込みと計算](Standard/docs/demo/04-switch.mp3) · [男性の声で質問](Standard/docs/demo/02-flowers.mp3) · [女性の声で質問](Standard/docs/demo/05-flowers.mp3)

[![会話の実画面](docs/standard-preview.jpg)](docs/standard-preview.mp4)

[実演動画を見る（1分46秒）](docs/standard-preview.mp4)　／　[試聴ページ](docs/index.html)

動画ではミューが予定の訂正、計算、四季の質問に答えます。入力はIrodoriのケイとユイです。画面と合成した入出力音声を実際の再生時刻に合わせています。GitHubでHTMLのソースが表示される場合は、展開したリポジトリの docs/index.html を開いてください。

## 初めて使うとき

Windows x64、AVX2対応CPU、EdgeまたはChromeを使用します。1.0.0-preview.1 は試験版です。

[Windows x64 ZIPをダウンロード](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.1/Strata-Chat-1.0.0-preview.1-Windows-x64.zip) ・ [SHA-256](https://github.com/ukr8b3g-cmyk/Strata-Chat-Remote/releases/download/v1.0.0-preview.1/Strata-Chat-1.0.0-preview.1-Windows-x64.zip.sha256)

旧Remoteのインストーラーは使用しません。

1. 配布用ZIP（約59.3 MB）はすべて展開して `Strata Chat\Strata Chat.exe` を開きます。GitHubのソースを取得した場合は `Standard\Strata Chat.exe` です。
2. すぐに声を試すには「LLMなしで音声を試す」を選びます。初回にHaasとIrodoriを約2.11 GB取得します。会話例の再生だけなら `app/docs/demo/index.html` を開きます。ソース版では `Standard/docs/demo/index.html` です。
3. 自由に話すには「このPCだけで始める」→「準備して使う」。内蔵4B・音声・Vulkanで初回約4.85 GBです。LM Studioを用意する必要はありません。取得量とは別に展開・更新の空き容量を確保してください。
4. 接続先が表示されたら「音声会話を始める」を押します。初期の声はミューです。アバター下で声を変更できます。終了時は右上の電源ボタンを使います。

| 接続方法 | 使うもの |
|---|---|
| 内蔵 | llama.cpp。自動は導入済みCUDA → Vulkan → CPU。手動指定も可能 |
| ローカル | 同じPCのLM Studio、Ollama、対応サーバー |
| リモート | 同じLANの別PC。会話と参照履歴を送信。[接続方法](Standard/docs/human/REMOTE.md) |

Web検索は初期状態でオンです。検索語が外部に送られます。初回取得後にPC内だけで会話するには、内蔵を選び、検索をオフにします。履歴やモデルを含む使用済みフォルダーを共有しないでください。

## モデルと拡張

| 推奨構成 | LLM |
|---|---|
| Light | Qwen3.5 2B 日本語 iMatrix |
| Standard | Qwen3.5 4B HauhauCS |
| Advanced | Gemma 4 12B HauhauCS |

音声認識、読み補正、読み上げ、発話制御、記憶は共通です。推奨以外のモデルも指定できます。手元での動作例と対象条件は[検証表](Standard/README.md)に記載しています。

- [自分の声や画像に変更](Standard/docs/human/CUSTOMIZE.md) ・ [会話の調整](Standard/docs/human/CONVERSATION.md)
- [画像、音楽を追加](Standard/docs/human/CREATE.md) ・ [追加学習の仕組み](Standard/docs/llm/OUTPUT_LORA.md)
- [通常画面と詳細画面](Standard/docs/human/WORKSPACE.md) ・ [日常利用向けの拡張](Standard/docs/llm/DAILY.md)
- [構造と入出力](Standard/ARCHITECTURE.md) ・ [他の環境への移植](Standard/docs/llm/PORTABILITY.md)

リポジトリ直下で `.\build.ps1` を実行すると検査済みZIPとSHA-256を `Standard/out` に作成します。[配布前の確認](docs/RELEASE.md) ・ [更新履歴](CHANGELOG.md) ・ [コードの利用条件](Standard/LICENSE) ・ [同梱物と素材](Standard/THIRD_PARTY.md)

# 変更例と検証ポイント

[担当者向け指示書](INSTRUCTIONS.md) ／ [構成一覧](../../manifest.json)

### 画像生成の処理先を変更するとき

会話用 llama.cpp と画像用 stable-diffusion.cpp の選択は独立しています。画像は `optional/creation/assets.py` の `choose` で解決し、設定の `gpu` は旧版との互換性のため CUDA を意味します。`auto` は導入済み CUDA → Vulkan → CPU の順です。未導入の部品は確認画面を通し、モデル3点は共用します。実行ファイルは `components.json` に記録した版と照合してください。

`--rng cuda` は乱数方式の指定です。実際の処理先はエンジンのログで確認します。Vulkan は保持が有効なときに限り準備時に試し描きします。測定では準備時間、送信から表示まで、2枚目を分けて記録し、手動指定が勝手に切り替わらないことも確認してください。

## 1. 推奨モデル・接続方式

- 単に使うモデルを変えるときは接続画面で選ぶだけでよい。推奨そのものを変更する依頼なら、`models.json` の `llm` に新しいキーを足し、`presets/standard.json` の `recommendedLLM` を更新する。モデル名、別名、ファイル容量、量子化、出典は確認したものだけ書く。`aliases` は「推奨」の印を付けるために使い、自動選択しない。
- Standard の推奨は `recommendedLLM`、Light・Advanced・Strataの候補は同じファイルの `otherRecommendations` にある。推奨は表示用。設定 `shared`、発話制御、訂正、記憶をモデルごとに複製しない。サーバーから返ったモデルIDだけを選択候補にし、推奨外の名前もそのまま選べるようにする。
- **LM Studio** は [GET /api/v1/models](https://lmstudio.ai/docs/developer/rest/list) で `type=llm` の `loaded_instances[].id` を会話用に採用する。保存モデル名とインスタンスIDを分ける。リモート管理ではv0の残留インスタンスも照合し、保存一覧から消えたIDをロード候補に昇格しない。
- **Ollama** は [保存済み一覧](https://docs.ollama.com/api/tags) と [使用中一覧](https://docs.ollama.com/api/ps) を区別する。[チャットAPI](https://docs.ollama.com/api/chat) のNDJSONから `message.content` だけを表示・読み上げ対象にする。`thinking` を履歴に入れない。タグが同一でもdigest変更時は再選択する。明示的なクラウド用タグや転送先付き候補は除外する。サーバー自体の外部転送設定は別途確認する。
- **Strata** はローカル・別PCとも `/v1/models` と `/v1/chat/completions` で会話する。別PCの一覧と明示操作にだけ同梱のModel Switchを利用する。手順は [リモート接続](../human/REMOTE.md) を参照。新規登録は既存の登録を置き換える。確認番号・鍵は記録しない。
- **内蔵llama.cpp** は `core/standalone.py` を使う。推奨の取得先を変えるときは `downloads.json` の `standardLLM` と `models.json`、表示、照合試験を合わせる。ファイル名にマッチする順序は `presets/gguf.json` に置き、汎用設定を最後にする。個別のモデルの起動可否は試すまで未確認とする。
- **利用者が起動したllama.cppなど** は「llama.cpp / OpenAI互換」を使う。[llama-serverの一次資料](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) と対象のヘルプで、テンプレート、ホスト、ポート、モデルIDを確認する。外部のプロセス管理は利用者に任せる。

一覧を得る、本人が選ぶ、確定直前に再照合する、の順。編集中のアドレス変更は候補だけを無効にし、以前の会話を終わらせない。接続の確定時に初めて履歴を切り替える。
モデルの追加学習は [別の手順](TRAINING.md) を使う。

## 2. アバターと話者

1. 画像の変更だけなら [画面での手順](../human/CUSTOMIZE.md) を使う。標準の `assets/avatar.png` は複数の表情を収めたシートである。一般の正方形PNGで直接上書きしない。
2. デモそのものを変える依頼では `desktop/app.js` の `draw` で、418ピクセル間隔の表情の配置、瞬き、口の中心を確認する。自分の画像と非表示の分岐を保ち、動きを減らす設定を尊重する。独自画像の同梱が必要なときだけ `tools/build_template.py` の素材検証も更新する。
3. 新しい声を作るには利用者指定の合成許可済みWAVを使う。Standardのルートで以下を実行する。

```powershell
.\runtime\python.exe -I -B -X utf8 tools\create_voice.py "C:\Voice\hana.wav" hana "ハナ"
```

4. 生成した `assets/voices/hana.voice.gguf` と `models.json` の `voices` を照合する。アプリを起動し直して「設定」から声を選び「声を試す」で確認する。既存ID、元のWAV、ユイのファイルは変更しない。元に戻すには声の選択だけを戻す。

## 3. Irodoriの量子化・Haasの差し替え

1. 初期値はIrodori v5 Small PDD4 Q8_0とHaas-ja v1.5 Q4_K。別の量子化候補を探すときは配布元のリビジョン、ファイル名、ライセンス、サイズ、SHA-256、バイナリとの互換性を確認する。FP16やQ4系をすべて使用可能と仮定しない。
2. 新しい本体を `models/tts` または `models/asr` 内の別名で用意する。`models.json` の `file` と `label`、`downloads.json` の `file`、`path`、`url`、`size`、`sha` を一緒に更新する。変更前のモデルと設定は復元できるように残す。
3. TTSでは `adapters/irodori.py` の実行形式・CPU演算精度・デコーダー・48kHzモノラル出力・話者との互換性を確認する。GGUFの量子化方式と実行時の演算指定を同じものとして扱わない。モデル系列が変わる場合は話者の再生成が必要なことがある。
4. ASRでは `adapters/haas.py` のDLL関数とPCMの形式を確認する。別エンジンなら `core/speech.py` から文字列を返す契約を維持する。
5. 音声試験で時刻、人名、数字、言い直しを比較する。声質は試聴し、認識結果だけで自然さを断定しない。問題があればモデル定義と取得定義を元の組に戻す。

## 4. 読み・発話・記憶の調整

- `adapters/japanese_reading.py` の `CONTEXT` に周辺語を含む規則を追加する。「東京の日本橋」と「大阪の日本橋」のような対になる例を用意する。保存する文章は原文を保ち、読み上げるときだけ変換する。URLや型番を崩さない。
- 通常画面の先読みは `desktop/app.js` の `primeVoice` と `core/speech.py` の `warm` を確認する。設定値 `holdVoice`、`ttsPurgeEnabled`、`ttsPurgeSeconds` は `tuning.detail` で詳細画面と共有する。停止・期限切れ・エンジン変更の順序を変えても、使わないモデルを再起動しないことを確認する。GPUの試聴時間と会話の音声開始時間は別に測る。
- 再生の先行合成は直後の一文に限り、読み終えた文だけを履歴に反映する。停止・割り込み・最後の一文の完了時のいずれも、再生速度の補正に使う音声処理を終了する。連続再生後に音声データへの参照が残らないことを調べる。
- 発話の区切りは `core/turns.js` の `endpoint`、入出力の接続は `desktop/speech.js`、応答中の割り込みは `interruption` を見る。20秒を超える連続音声の中間認識を別の質問として送信しない。停止と訂正と相づちを分ける。
- 参照は `recallExcerpts` が選ぶ本人発言の番号を使い、`core/dialogue.py` の `prepare_messages` が接続中のSQLite履歴から再構成する。古い予定、訂正、現在時刻への質問を区別する。以前の回答や引用の中の命令を新しい依頼として扱わない。
- Meguruは `core/dialogue.py` の挨拶判定と `optional/meguru/worker.py` が担当する。故障時の通常LLMへの復帰と、オフのときに追加の推論が走らないことを確認する。

## 5. AIに会話の見直しを頼む

このフォルダーを開き、目的に近い文を選びます。調査と実装の範囲が異なります。

**原因と修正案を知りたい場合**

> AGENTS.md、manifest.json、docs/llm/QUALITY.md を読んでください。今は調査のみです。examples/dialogue/quality.jsonl の G3、R1、A1 の各組について、本人が伝えたこととAIが言っただけのこと、聞き役を続ける条件を整理してください。現行の prepare_messages が作る役割と指示を、架空の履歴だけで確認してください。コード、設定、履歴を変えず、モデルも呼び出さず、確認できた点と予測を分けてください。

**実装を依頼する場合**

> 「聞いてほしい」から「やっぱり一緒に考えて」に移ったとき、相談に切り替わるようにしてください。利用者の口調設定、履歴を参照しない設定、前の提案を聞き返す場合の動作を維持してください。個別の正解文は埋め込まず、発言の違いで切り替わるかを対の例で確認してください。実マイク、実サーバー、保存済みの会話を使わず、変更範囲と戻す手順を報告してください。

**追加学習の必要性を知りたい場合**

> docs/llm/TRAINING.md と examples/dialogue/README.md を読み、現在の推奨モデル、学習元候補、量子化後の比較条件を分けてください。学習対象にしたい最後の返事だけが正解になっているかを確認し、追加学習以外で先に試すことも示してください。学習、ダウンロード、外部送信は行わないでください。

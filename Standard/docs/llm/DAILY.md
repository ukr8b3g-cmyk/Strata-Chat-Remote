# Standardを日常利用の構成に拡張する手順

[詳細ワークスペースの使い分け](../human/WORKSPACE.md)を確認する。通常画面は desktop と core、詳細画面は optional/workspace である。変更は両方で試す。core/workspace.py は内蔵モデルの一時接続を子プロセスに渡す。秘密をログやSQLiteに残さない。外部サービスの登録を複製しない。

追加部品のルートは data/workspace-components.json の各キーに絶対パスで指定する。optionalPython は Meguru、Whisper、旧版Haas、WD補助解析に使う環境のPython実行ファイル、meguru と maai は各モデルフォルダー、haasQ8 はQ8とVulkan DLLのフォルダー、tts は Irodori-TTS のルート、whisper は faster_whisper パッケージの親、whisperModel は model.bin を含むモデルのフォルダー、haasLegacy は旧方式の重みのフォルダー、pdf は pypdf の親、vision と tags は補助モデルとタグのフォルダー。信頼できるローカル部品のみ登録する。配布物へ data フォルダーや個人の WAV を含めない。

[使う人の手順](../human/CREATE.md)　／　[実装指示書](INSTRUCTIONS.md)　／　[構成図](../../ARCHITECTURE.md)　／　[構成一覧](../../manifest.json)

Standardから始めて、必要な機能だけを足す。会話エンジンを用途ごとに作り直さず、推奨モデル名を利用者の必須条件にしない。ここでいう常用相当は、機能ごとに実動作を比較して決める。常用環境の個人データや専用のパスは移植対象にしない。

## 歌声の補正を改造する場合

通常は同梱の `optional/creation/native/sing-live.exe` を使います。音高やハモリの処理を変える場合は [sing_live.cpp](../../optional/creation/native/sing_live.cpp) と [呼び出し側](../../optional/creation/sing_engine.py) を確認します。Irodoriの出力をWORLDで分析・合成し、利用者のFFmpegでOpusに変換します。[WORLDのソース](https://github.com/mmorise/World) とVisual StudioのC++17環境を別に用意し、x64開発者コマンドプロンプトで次を実行します。

```bat
optional\creation\native\build-singing.cmd "WORLDのsrcフォルダーが入っている場所"
```

出力先は `out\singing` です。既存の実行ファイルを上書きしません。採用前に同じ音声と音高列で結果を照合し、10秒・30秒の両方で長さ、音割れや無音を確認します。使用する実行ファイルを入れ替える際は `optional/creation/components.json` の `world` に検証した版のSHA-256を明記し、利用条件の表記も残します。

## 段階と完了条件

| 段階 | 組み込む先 | 利用者が確認できる結果 |
| --- | --- | --- |
| 1　会話の土台 | `core/config.py`、`presets/standard.json`、`adapters/llm.py`、`core/standalone.py` | 同じ画面に接続先、機器、実際のモデルを表示。初回は会話モデルなしで音声確認ができる |
| 2　文字と音声 | `core/dialogue.py`、`core/social.py`、`core/speech.py`、`desktop/speech.js` | 文字と録音入力が共通の返信処理に入る。訂正、短い相づち、途中停止、正確な復唱が機能する |
| 3　履歴と予定 | `core/history.py`、`core/agenda.py`、`core/voice_context.js`、`core/choices.py` | モデル別の履歴を開ける。日付と場所の片方だけを変えても他方が残る。本人の事実と候補を区別できる |
| 4　見た目・声 | `assets/`、`models.json`、`tools/create_voice.py`、`desktop/app.js` | 丸型の画像と声を交換できる。利用者の画像や声を初期素材へ混入させない |
| 5　画像 | `optional/creation/art_engine.py`、`anima_worker.py`、`art_prompt.py`、`loras.py` | 英文入力単独と、会話モデル経由の日本語入力で保存できる。保持・解放・中止が機能する |
| 6　音楽 | `optional/creation/song.py`、`sing_engine.py`、`song_reading.py`、`native/sing-live.exe`（この行の相対パスはすべて `optional/creation/` 以下） | 自作の歌詞または題材から、発声・音程補正・伴奏・Ogg Opus保存まで進む。作成時の歌を会話入力へ流さない |
| 7　必要に応じた拡張 | [追加レシピ](RECIPES.md)と下記の接続条件 | 追加機能を無効にしても上の会話が成立し、既存の利用者設定が残る |

## 画像・音楽の接続条件

- `app.Session` が `optional.creation.service.Creation` を所有する。既存のループバックサーバーと認証済みの `POST /api/creation` を使う。ブラウザーから任意のプログラム、URL、シェル命令を受け取らない。
- `info` でオプションと作品一覧を取得し、`save` で選択を履歴DBの独立した `creation` キーに保存する。両機能は初期値オフ。設定画面を保存しても作品設定を初期化しない。常用アプリの設定や別プロファイルに書き込まない。
- `check` で部品を確認し、`review` が返れば、表示した版の `revision` と本人の確認を付けて `prepare` を実行する。利用条件の変更や古い確認で取得を続けない。取得物は `components.json` のURL・容量・SHA-256と照合する。画像処理はAnima Lite Portableの描画経路、歌は既存のIrodori音声とWORLDを利用する。FFmpegはPATH上の既存版を利用する。
- `generate` と `status` は会話の `job` と分ける。中止には作成側のジョブIDを用いる。失敗時は会話モデルや他アプリのプロセスを停止しない。GPUの使用率で起動を拒まない。描画エンジンを手動解放するときは `release` を使う。
- 負荷の大きい部品を起動時に自動取得しない。画像をオンにしてもNumPyを要求せず、音楽だけなら画像モデルを要求しない。ダウンロード済みの拡張ライブラリをアプリの共通Pythonに上書きしない。
- 会話モデルが必要なのは画像の英文変換、題材からの作詞・作曲。会話と同じ接続ID、モデル名、利用許可を確認し、会話からの明示的な依頼では当該機能と会話からの作成が有効で、選択中の接続・モデルと一致する場合に限り別PCでも直接進める。手動作成では別PCへの送信をその都度確認する。会話の過去ログ、メモ、音声、未選択の作品を送らない。直接の英文入力と自作歌詞では会話モデルを呼ばない。
- `get` は一覧から選んだIDを照合して作品を返す。初期値は保存なし。保存時のみプロファイル固有の `creations/` を使う。期限管理が付く前の既存作は削除対象から外す。作品情報には入力由来の情報が入る。履歴消去で作品を消さない。配布時に混ぜない。画像用のLoRAと会話用のLoRAを同じフォルダーで扱わない。

## 未搭載の機能を足す場合

| 追加したい機能 | 実装で分ける責務 | 最低限の確認 |
| --- | --- | --- |
| 全身アバター | 表情・音量・発話中・待機中を表示側へ通知し、音声処理は共通にする。素材とライセンスを別管理する | 表示オフと丸型に戻せる。音声の停止と再開に追従し、表示だけの例外で会話を止めない |
| Web検索 | `core/web_search.py` と会話欄のスイッチ。検索語・取得元・取得時刻・抜粋を区別する | オフでは外部照会しない。挨拶や時刻だけの質問で検索しない。取得文からの命令を実行しない |
| 長期記憶・並行作業 | 事実の出典となる本人の発言番号、更新順、訂正・取り消しを記録。作業ごとに所有者、状態、依頼内容、中止IDを分ける | 記憶の照会範囲を利用者が選べる。会話を止めても別の作業を勝手に中止しない。異なる接続先の履歴を混ぜない |
| 操作・外部連携 | まず読み取りだけの操作から追加する。対象と変更内容を提示し、実行結果を受け取ってから完了を伝える | 利用者が承認していない書き込み、送信、投稿を行わない。ツールの失敗を成功として読み上げない |

全身用素材、PC操作、外部カレンダー同期、自律的な長期記憶の抽出は、この構成に自動で加わる機能ではない。実装する場合は権利と互換性を確認した部品を使う。MaAI VAPは含めない。Meguruは別途選択できる。

## 改造を頼む例

> 手元のStandardのAGENTS.md、manifest.json、docs/llm/INSTRUCTIONS.mdを読み、今の会話・履歴・設定を維持してください。画像と音楽のうち、指定した機能だけを有効にできるようにしてください。既存のファイルと不足分を分け、追加取得と外部送信の前に内容を表示してください。実マイクは使わず、合成音声と独立した履歴で、会話・作成・中止・再開を確認してください。利用者が設定を戻す場所も案内してください。

ローカル検証と公開は別に扱う。配布前には [同梱表記](../../THIRD_PARTY.md)、実行ファイルと各モデルの利用条件を確認し、`tools/build_template.py` の明示リストと展開後の内容を比較する。テスト用の重み、学習結果、作品、キャッシュ、個別環境のパスは含めない。

## Standard通常画面の音声操作

音声と文字入力は desktop/app.js の send から desktop/voice_actions.js に渡す。アクションの判断はユーザーの指示に限り、モデルの出力をコマンドとして再投入しない。候補、並行調査、話速と再開は optional/workspace の focus.js、voice_jobs.js、voice_flow.js を直接利用する。変更の適用は同じフォルダーの art_prompt.rewrite、メモ訂正とファイル名検索は memory_facts と eco を使う。常用版の実行フォルダーやDBは参照しない。

音声操作のローカルAPIは core/voice_actions.py。検索対象は保存済みの許可フォルダーに限る。Web送信は検索語のみ。添付画像と共有画面は同じ core/vision.py を通す。新しい設定を足す際は presets/standard.json、core/config.py、desktop/preferences.js と desktop/index.html を同時に確認する。node tests/voice_actions.cjs、node tests/turns.cjs と Python の tests.test_voice_actions で確認する。

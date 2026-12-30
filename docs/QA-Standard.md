# Strata Chat の確認記録

## 1.0.0-preview.2

公開用ZIPを別フォルダーに展開し、取得済みの音声、4B、Vulkan、画像・音楽用の追加ファイルを用意。初回画面から内蔵4Bに接続し、Irodoriのケイの声を入力してミューの返答、10秒の歌の自動再生、512×512画像の生成と拡大を確認しました。実マイクは使用していません。自動テストは296件合格、9件スキップ。

## 1.0.0-preview.1 で確認した項目

対象は Windows x64 で動く Strata Chat。通常利用の環境には上書きしていません。配布ZIPの SHA-256 は同名の .sha256 に記録します。ZIPの作成時刻が変わると同じソースでもハッシュが変わります。

## 実行条件

- Edge の専用プロファイルでブラウザーの入力を合成WAVから作った MediaStream に置き換え、実マイクを使わずに通常画面の「音声会話を始める」を操作。スピーカー出力はミュート。音声認識・読み上げ・ローカル推論にモックを使っていません。
- 合成したケイとユイのWAVは入力記録のSHA-256に一致。初期の応答音声はミュー。Qwen3.5 4B HauhauCS Aggressive Q4_K_M、Vulkan、33層。稼働中のPCで速度の比較は行っていません。
- 予備試験では既存LM Studioモデルの共用と新規取得を別に確認。通信経路で一時的にTLS証明書の期限エラーを検出。検証を無効にせず、同じハッシュのVulkan取得済みZIPを使う経路を確認。別の新規展開先では全ファイルを通常取得。
- 自由回答は実行ごとに表現が異なる場合があります。

## 採用した40項目の確認方法

| 対象 | 確認箇所と合格条件 |
|---|---|
| 1–2 | ルートの日英README、build.ps1 が Standard を指す。旧版への直接インストールリンクがない |
| 3–5 | THIRD_PARTY、話者の照合値、manifest の版、固定ファイル一覧、ZIP検査。個人用の設定やDBを入れない |
| 6 | UPDATE.md。旧版のDBは別形式として保護。新規展開して移行し、旧版に戻せる手順。旧DBの自動変換は対象外 |
| 7–9 | tests/test_distribution.py と test_standard.py。壊れたモデル、途中ファイル、誤った削除指定、取得量・再開・SHA-256照合 |
| 10–14 | 実際の処理先、GPU層数、切り替え理由の秘匿、接続復元、環境の確認、ポートの再利用。実マイク許可は検証対象外 |
| 15–17 | test_dialogue_scope.py、test_preview.py。発言にない内容、オウム返し、求められていない助言を確認。自由回答の自然さは別途目視 |
| 18 | ケイが木曜日の午前10時、青葉会館を登録。ユイが午後3時半に訂正。日時と場所を質問して木曜日・午後3時半・青葉会館を確認 |
| 19–21 | プリセット一覧、JS発話判定、音声割り込みを確認。各話者の方言の聴感、実室の反響は未評価 |
| 22 | 応答終了、会話履歴と接続の復元を確認。長時間の遅延分布は今回の短い試験から推定しない |
| 23 | 120円×3個、500円支払いで140円。予定訂正と検索のオン・オフは自動試験。実際の検索結果の品質は別試験 |
| 24 | creation.cjs、test_creation.py、voice_actions.cjs で画面・生成指示・保存・フォールバックを確認。新規のモデル取得と作品生成は別試験 |
| 25 | 試験用サーバーと内蔵モデルが終了し、次回起動できること。既存のサービスは対象外 |
| 26–32 | START、CREATE、UPDATE、LLM指示書とZIPの実パス、復元、容量、通信、データ管理 |
| 33–37 | docs/index.html の5本と実演動画をEdgeで再生。推奨構成と拡張例、DAILY.md、PORTABILITY.md。公開先での再生は公開後に確認 |
| 38–40 | ローカル自動試験、最終ZIPの展開・初回起動、配布検査。GitHub Actionsは未実行 |

## ローカルの検証結果

- 最終候補のファイル数は856、ZIPは59,279,156バイト。展開直後の全ファイルがZIP内の内容と一致。ZIPのハッシュは `2e61bd4ed48b39050d3068e4e2ce2723dcd2004cafe4cfd35e3cff658d48edcc`。
- 同梱Pythonの305件のうち296件合格、9件スキップ。音声モデルの導入後に音声統合1件を追加実行して合格。未実行の8件は追加学習用の数値試験。JSは turns、skills、voice_actions と Edge の作成・設定・タイマー・通常画面を確認。
- 試験中にGPUフォールバックのメッセージに任意のパスが混入する問題と、終了後のタブ破棄時に作業一覧を更新する問題を検出。修正後に両方の回帰試験に合格。
- 終了時修正前の候補で再起動後の訂正内容を確認。知らないロッカー番号は補わず、観光案内の途中で「6かける7は」に対して42と返答。最終版との差は作業一覧ボタンの存在確認とテストの診断表示だけです。
- Edgeで試聴ページの5本と実演動画の再生、チャプター移動を確認済み。実サーバーを使ったLAN・Ollama・実室マイク・長時間負荷・新しい画像と歌の生成・全話者の聴感比較はこの試験の実測対象に含みません。

## 再現手順

開発用は Standard で `.\runtime\python.exe -I -B -X utf8 -m unittest discover -s tests` と `node tests/turns.cjs`、`node tests/voice_actions.cjs`、`node tests/skills.cjs` を実行します。追加学習の8件はNumPyとggufが必要です。展開版は使用者の履歴を含まない専用フォルダーに用意し、`tools\Check-Standard.cmd --quiet` を実行します。音声機能の準備後に app へ移動して次を実行します。

```powershell
.\runtime\python.exe -I -B -X utf8 -m unittest tests.test_standard.Standard.test_speech_and_voice_creation
node tests/ui.cjs portable
node tests/creation.cjs portable-create
node tests/unified.cjs portable-settings
node tests/uptime.cjs portable-clock
```

画面試験は Node.js と playwright-core と Edge を使います。接続先切り替えの障害試験はローカルのテスト用サービスを使用し、実際の別PCを操作しません。再現試験の出力を配布物に追加しないでください。

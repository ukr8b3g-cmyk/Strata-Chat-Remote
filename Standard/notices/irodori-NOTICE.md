# Windows CPU 版の同梱物と利用条件

この独立移植版は nyosegawa / irodori-cpu v0.2.0（f81ef58）を基にしています。公式ビルドではありません。エンジンと本移植版は Apache License 2.0。全文は LICENSE に収録しています。上流の同タグのルートに別の NOTICE ファイルはありません。

- https://github.com/nyosegawa/irodori-cpu/tree/v0.2.0
- Windows x64 用にファイルマッピング、CPU 判定、スレッド数、ヘッダー、CLI とビルドを変更しました。元ファイルの変更箇所はファイル冒頭で明示しています。HTTP サーバー・自動更新・モデル別名取得は提供しません。Windows 用の試聴画面とモデル取得処理を追加しました。
- 正規化テーブルは上流の Unicode 15.0.0 由来です。UNICODE-LICENSE.txt も添付しています。https://www.unicode.org/license.txt
- Microsoft Visual C++ 再頒布可能パッケージは同梱しません。不足時に利用者の同意を得て Microsoft から取得します。署名を検証し、インストーラーを自動再起動なしで実行します。Microsoft の条件が適用されます。https://learn.microsoft.com/ja-jp/cpp/windows/latest-supported-vc-redist

## 初回取得するモデル

GGUF、元録音、話者データは単体版 ZIP に含みません。ダウンロードするモデルはプログラムの Apache ライセンスとは別扱いです。以下の公開メタデータで MIT の表示を確認しました。モデル自体を再梱包する場合は各著作権表示と許諾文を別途確認・添付してください。

- GGUF https://huggingface.co/sakasegawa/Irodori-TTS-v5-Small-PDD-4step-GGUF/tree/555e378bc9b97d75ea17888bfc2c03dcd256d479
- PDD4 https://huggingface.co/dena-ai/Irodori-TTS-v5-Small-PDD-4step
- 蒸留デコーダー https://huggingface.co/dena-ai/Semantic-DACVAE-Japanese-32dim-Distilled-Decoder
- コーデック https://huggingface.co/Aratako/Semantic-DACVAE-Japanese-32dim

[原モデルの利用上の注意](https://huggingface.co/Aratako/Irodori-TTS-v5-Small)も確認してください。本人の明示的な同意のない声の複製、なりすまし、人を欺く目的での音声作成は避けてください。CPU 版は公式 GPU 実装と同じ透かし処理を行いません。生成物の利用や公開に必要な権利は利用者が確認してください。

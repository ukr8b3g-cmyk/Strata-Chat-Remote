"""Validate two explicitly selected UTF-8 JSONL files. Never reads the app database."""
import argparse
import json
from pathlib import Path
import re
import unicodedata


def normalized(text):
    return re.sub(r"[\s。、,.!?]", "", unicodedata.normalize("NFKC", text).casefold())


def inspect_dataset(path):
    """Validate conversation boundaries. Errors name lines, never their personal content."""
    if path.suffix.lower() != ".jsonl":
        raise ValueError("UTF-8の .jsonl を指定してください。")
    count = turns = 0
    prompts = {}
    with path.open(encoding="utf-8-sig") as file:
        for number, raw in enumerate(file, start=1):
            prefix = f"{number}行目"
            try:
                record = json.loads(raw)
            except json.JSONDecodeError:
                raise ValueError(prefix+"のJSONを確認してください。") from None
            if not isinstance(record, dict) or set(record) != {"messages"} or not isinstance(record["messages"], list):
                raise ValueError(prefix+"は messages 配列だけを持つオブジェクトにしてください。")
            messages = record["messages"]
            context = []
            expected = "user"
            for i, item in enumerate(messages):
                if not isinstance(item, dict) or set(item) != {"role", "content"}:
                    raise ValueError(prefix+"の発言の形式を確認してください。")
                text, role = item["content"], item["role"]
                if not isinstance(text, str) or not text.strip() or "\x00" in text:
                    raise ValueError(prefix+"に空または不正な発言があります。")
                if any(t in text.lower() for t in ("<think>", "</think>", "<|im_start|>", "<|im_end|>")):
                    raise ValueError(prefix+"に内部の思考タグまたは書式トークンが含まれています。")
                if not i and role == "system":
                    continue
                if role != expected:
                    raise ValueError(prefix+"は user と assistant を交互に並べてください。")
                if role == "user":
                    context.append(normalized(text))
                    expected = "assistant"
                else:
                    expected = "user"
                    turns += 1
            if not context or expected != "user":
                raise ValueError(prefix+"は質問と返答を1組以上含め、assistant で終えてください。")
            identity = tuple(context)
            if identity in prompts:
                raise ValueError(prefix+f"の質問列が{prompts[identity]}行目と重複しています。")
            prompts[identity] = number
            count += 1
    if not count:
        raise ValueError("データが空です。")
    return count, turns, prompts


def verify(train, validation):
    a, b, train_prompts = inspect_dataset(train)
    x, y, validation_prompts = inspect_dataset(validation)
    known = {seq[:i] for seq in train_prompts for i in range(1, len(seq)+1)}
    for seq, number in validation_prompts.items():
        # Do not mistake a shared opening (e.g. こんにちは) for a whole conversation.
        if seq in known or any(seq[:i] in train_prompts for i in range(1,len(seq))):
            raise ValueError(f"評価用{number}行目と学習用で、同一または先頭からの質問列が重複しています。")
    return {"train": {"conversations":a,"turns":b}, "validation":{"conversations":x,"turns":y}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="会話JSONLを検査します。ファイルの変更や学習は行いません。")
    parser.add_argument("train", type=Path)
    parser.add_argument("validation", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.train, args.validation), ensure_ascii=False))
    except UnicodeError:
        parser.exit(1,"ファイルをUTF-8で保存してください。\n")
    except ValueError as exc:
        parser.exit(1, str(exc)+"\n")
    except OSError:
        parser.exit(1,"指定したJSONLを開けません。パスと読み取り権限を確認してください。\n")

"""Check the shipped dialogue examples offline. Never contacts a model."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import sys
import unicodedata

HERE = Path(__file__).resolve().parent
PAIR_ID = re.compile(r"([GRAC]\d+)([ab])")
AXES = {"G": "grounding", "R": "response", "A": "advice", "C": "control"}
TAGS = ("<think>", "</think>", "<|im_start|>", "<|im_end|>")


def check(condition, at, problem):
    if not condition:
        raise ValueError(f"{at}　{problem}")


def string(x, at):
    check(isinstance(x, str) and x.strip() and "\x00" not in x, at, "空欄や不正な文字があります。")
    check(not any(tag in x.lower() for tag in TAGS), at, "会話の制御用タグが含まれています。")
    return x


def normalize(x):
    return re.sub(r"[\s、。,.!?]", "", unicodedata.normalize("NFKC", x).casefold())


def parse_records(folder, name, fields):
    with (folder / (name + ".jsonl")).open(encoding="utf-8-sig") as f:
        count = 0
        for count, line in enumerate(f, 1):
            at = f"{name}.jsonl {count}行目"
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                raise ValueError(f"{at}　JSONが不正です。") from None
            expected=set(fields.split())
            if name=="practice" and isinstance(row,dict) and "rejected" in row:
                expected.update(("reason","rejected"))
            check(isinstance(row, dict) and set(row) == expected, at, "項目名を確認してください。")
            yield row, at
        check(count, name, "データが空です。")


def dialogue(messages, at, start="user", end="assistant", empty=False):
    check(isinstance(messages, list) and (messages or empty), at, "発言の配列が必要です。")
    users = []
    role = start
    for i, part in enumerate(messages):
        check(isinstance(part, dict) and set(part) == {"role", "content"}, at, "発言の書式が不正です。")
        text = string(part["content"], at)
        if start == "user" and not i and part["role"] == "system":
            continue
        check(part["role"] == role, at, f"次は {role} です。")
        if role == "user":
            users.append(normalize(text))
        role = "assistant" if role == "user" else "user"
    if messages:
        check(messages[-1]["role"] == end, at, f"末尾は {end} にします。")
    return tuple(users)


def inspect(folder=HERE):
    counts, groups, axes, seen = Counter(), defaultdict(set), Counter(), set()
    practice,contrasts,training_ids=Counter(),0,set()
    train, evaluation, export = [], [], []
    for name, fields in (
        ("sample", "messages"), ("validation", "messages"),
        ("completion", "prompt completion"), ("preference", "prompt chosen rejected"),
        ("practice","id group axis prompt chosen"),
        ("quality", "id pair axis history input expect avoid"),
    ):
        for row, at in parse_records(folder, name, fields):
            counts[name] += 1
            if name == "quality":
                pair = string(row["pair"], at)
                key = string(row["id"], at)
                match = PAIR_ID.fullmatch(key)
                check(match and match[1] == pair and key not in seen, at, "対のIDが不正か重複しています。")
                check(row["axis"] == AXES[key[0]], at, "評価項目とIDの対応を確認してください。")
                seen.add(key)
                groups[pair].add(match[2])
                axes[row["axis"]] += 1
                dialogue(row["history"], at, empty=True)
                check(all(p["role"] != "system" for p in row["history"]), at, "評価履歴にsystemは入れません。")
                string(row["expect"], at)
                string(row["avoid"], at)
                messages = [*row["history"], {"role": "user", "content": string(row["input"], at)}]
                questions = dialogue(messages, at, end="user")
                export.append({"id": key, "messages": messages})
            elif name=="practice":
                key=string(row["id"],at)
                check(key not in training_ids,at,"練習例のIDが重複しています。")
                training_ids.add(key)
                group=string(row["group"],at)
                string(row["axis"],at)
                practice[group]+=1
                questions=dialogue(row["prompt"],at,end="user")
                check(row["prompt"][0]["role"]=="user",at,"練習例は利用者の発言から始めます。")
                ok=string(row["chosen"],at)
                if "rejected" in row:
                    string(row["reason"],at)
                    check(normalize(ok)!=normalize(string(row["rejected"],at)),at,"選好の対が同じです。")
                    contrasts+=1
            elif name in ("completion", "preference"):
                questions = dialogue(row["prompt"], at, end="user")
                for field in (("completion",) if name == "completion" else ("chosen", "rejected")):
                    dialogue(row[field], at, start="assistant")
                    check(len(row[field]) == 1, at, "候補の返答は一つだけにします。")
                if name == "preference":
                    check(normalize(row["chosen"][0]["content"]) != normalize(row["rejected"][0]["content"]),
                          at, "二つの候補が同じです。")
            else:
                questions = dialogue(row["messages"], at)
            (evaluation if name in ("quality", "validation") else train).append((questions, at))
    for pair, sides in groups.items():
        check(sides == {"a", "b"}, pair, "比較の片方がありません。")
    check(set(axes) == set(AXES.values()), "quality", "評価項目が不足しています。")
    for q, at in evaluation:
        for t, origin in train:
            size = min(len(q), len(t))
            check(t[:size] != q[:size], at, f"練習用の {origin} と質問列の先頭から重複しています。")
    return {"records": dict(counts), "pairs": len(groups), "axes": dict(axes),
            "practice":dict(practice),"contrasts":contrasts}, export


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="同じフォルダーの会話例を検査します。学習や推論は行いません。")
    parser.add_argument("--inputs", action="store_true", help="確認用にIDと会話だけをJSONLで表示します。")
    try:
        args = parser.parse_args()
        summary, inputs = inspect()
        for item in (inputs if args.inputs else [summary]):
            print(json.dumps(item, ensure_ascii=False))
    except (OSError, UnicodeError):
        sys.exit("会話例のファイルとUTF-8の文字コードを確認してください。")
    except ValueError as exc:
        sys.exit(str(exc))

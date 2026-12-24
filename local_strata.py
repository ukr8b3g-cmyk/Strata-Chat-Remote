"""Loopback-only adapter for the Strata model picker. Never use LAN credentials here."""
import http.client
import json
import re


def request(port, path="", body=None):
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=45 if body is not None else 15)
    try:
        data = None if body is None else json.dumps(body).encode() if body else b""
        client.request("GET" if body is None else "POST", "/api/native" + path, data,
                       {"Content-Type": "application/json"})
        response = client.getresponse()
        if not 200 <= response.status < 300:
            raise ValueError(f"このPCのStrataでモデル操作に失敗しました（HTTP {response.status}）。一覧を更新してください。")
        raw = response.read()
        return json.loads(raw) if raw else {}
    except (OSError, http.client.HTTPException, json.JSONDecodeError) as exc:
        raise ValueError("このPCのStrata本体と通信できません。起動状態とポートを確認してください。") from exc
    finally:
        client.close()


def inventory(state):
    if not isinstance(state.get("installed", {}).get("models"), list) or not isinstance(state.get("instances"), list):
        raise ValueError("Strata本体からモデル一覧を取得できません。")
    builds = {size["id"]: (f, size) for f in state.get("catalog", {}).get("families", [])
              for size in f.get("sizes", []) if size.get("id")}
    jobs = state.get("jobs", [])
    result = dict(models=[], live=[], instances={}, actual={}, images={}, drafting={},
                  busy=any(j.get("state") == "running" for j in jobs), visionSetup=True)
    for job in reversed(jobs):
        if job.get("kind") in ("load", "install"):
            status = job.get("state")
            result.update(operationId=job.get("id"), operation=status if status in ("running", "done") else "failed")
            break
    for row in state["installed"]["models"]:
        mid = row.get("model")
        if not mid or not row.get("ready") or mid in result["models"]:
            continue
        result["models"].append(mid)
        family, size = builds.get(mid, ({}, {}))
        q = size.get("qwen4") or {}
        if size.get("images", family.get("images")) and q.get("engine_images") is not False and q.get("vision_ready") is not False:
            result["images"][mid] = dict(enabled=row.get("visionEnabled") is True, prepared=row.get("visionPrepared"), reader=size.get("images_reader"))
        if q and q.get("engine_exists") is not False:
            modes = ["auto", "on", "off"]
            if q.get("dflash2_ready"):
                modes.append("dflash2")
            result["drafting"][mid] = dict(current=row.get("lingMtp"), choices={mode:f"@q4/{mode}/{mid}" for mode in modes})
    # Strata retains stopped instances with their last phase after a stop timeout.
    current = [i for i in state["instances"] if i.get("status") not in ("stopped", "error", "failed", "exited")]
    result["reading"] = any(i.get("phase") == "reading" for i in current)
    for item in current:
        if item.get("status") != "ready" or item.get("phase") not in (None, "idle"):
            result["busy"] = True
        if item.get("status") != "ready":
            continue
        mid = item["model"]
        result["live"].append(mid)
        if item.get("id"):
            result["instances"][mid] = item["id"]
        vision = item.get("vision")
        if vision is True:
            result["images"].setdefault(mid, {}).update(enabled=True, prepared=True)
        result["actual"][mid] = dict(profile=item.get("resourceProfile"), context=item.get("context"),
                                     parallel=item.get("parallel"), vision={True:"yes", False:"no"}.get(vision))
    return result


def control(port, command="list"):
    state = request(port)
    info = inventory(state)
    if command == "list":
        return info
    if info["busy"] or len(info["live"]) > 1:
        raise ValueError("Strataは処理中または複数起動中です。完了後に一覧を更新してください。")
    action, _, token = command.partition(":")
    if action == "unload":
        if token not in info["instances"].values() or not re.fullmatch(r"[a-zA-Z0-9-]+", token):
            raise ValueError("Strataの読み込み状態が変わりました。一覧を更新してください。")
        try:
            request(port, "/instances/" + token + "/unload", {})
        except ValueError:
            # A slow stop may finish before the HTTP reply. Never send a second unload.
            latest = inventory(request(port))
            if latest["live"] or latest["busy"]:
                raise
        return {"accepted": True}
    mid = token.split("/")[-1]
    if action != "load" or mid not in info["models"]:
        raise ValueError("このPCのStrataのモデル一覧を更新してください。")
    row = next(m for m in state["installed"]["models"] if m["model"] == mid and m.get("ready"))
    profile = row.get("resourceProfile") or info["actual"].get(mid, {}).get("profile")
    args = dict(model=mid, multiple=False, resourceProfile=profile or "work")
    if token.startswith("@image/") and mid in info["images"]:
        _, mode, token = token.split("/", 2)
        if mode not in ("on", "off"):
            raise ValueError("画像設定を確認してください。")
        args["vision"] = "yes" if mode == "on" else "no"
    if token != mid:
        choices = info["drafting"].get(mid, {}).get("choices", {})
        mode = next((k for k, v in choices.items() if v == token), None)
        if not mode:
            raise ValueError("このモデルの先読み設定を確認してください。")
        args.update(values={"q4_mtp": mode}, retrySafer=False, downloadDrafter=mode in ("on", "dflash2"))
    job = request(port, "/operations", {"kind":"load", "args":args})
    if not job.get("id") or job.get("state") in ("error", "failed", "cancelled", "canceled"):
        raise ValueError("Strata本体で読み込みを開始できませんでした。")
    return dict(accepted=True, operationId=job["id"])

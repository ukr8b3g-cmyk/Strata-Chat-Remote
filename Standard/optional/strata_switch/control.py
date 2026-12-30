"""Model operations on one explicitly selected server. Never change another model implicitly."""
import http.client
import json
import re
import secrets
import time
from . import switch_client
from .registered import pair_name, protect


def strata_request(endpoint, command):
    if not endpoint.remote:
        if not endpoint.control:
            raise ValueError("このPCのStrataには 127.0.0.1 のHTTPポートを指定してください。")
        from adapters import local_strata
        return local_strata.control(endpoint.port, command)
    if not endpoint.pair_key:
        raise ValueError("先にStrata Model Switchを登録してください。")
    return switch_client.request(endpoint.host, endpoint.pair_key, command)


def strata_status(endpoint):
    data = strata_request(endpoint, "list")
    if not isinstance(data.get("models"), list) or not isinstance(data.get("live"), list):
        raise ValueError("補助アプリの一覧を確認してください。")
    return data


def lm_status(endpoint):
    # The runtime view may contain orphaned instances absent from the catalog.
    active = endpoint.models()
    extra = []
    try:
        rows = endpoint.read_json("/api/v0/models",None)["data"]
    except ValueError as error:
        if getattr(error,"status",0) not in (404,405,501):
            raise
    else:
        for row in rows:
            if (row.get("type") in ("llm","vlm") and row.get("state")=="loaded"
                    and row["id"] not in active):
                extra.append(row["id"])
    return {"models": list(endpoint.installed), "live":active+extra, "extra":extra, "busy":False}


def inventory(endpoint):
    if endpoint.protocol == "strata":
        data = strata_status(endpoint)
        mapped = data.get("instances") or {}
        active = data["live"]
        entries = [{"model":m, "instance":mapped.get(m)} for m in active]
        available = [m for m in data["models"] if m not in active and not m.startswith("@")]
        busy = data.get("busy") is not False
    else:
        data = lm_status(endpoint)
        entries = [{"model":endpoint.instances.get(i,i),"instance":i,
                    "unlisted":i in data.get("extra",[])} for i in data["live"]]
        available = [m for m in data["models"] if m not in endpoint.instances.values()]
        busy = False
    result = dict(active=entries, available=available, busy=busy)
    if endpoint.protocol == "strata" and (data.get("management") or data.get("switchBuild")):
        result.update(switchBuild=data.get("switchBuild"), management=data.get("management"))
    return result


def lm_action(target, op, model, iid):
    # Only these two control operations are supported. Never forward browser payloads.
    client = http.client.HTTPSConnection if target.secure else http.client.HTTPConnection
    conn = client(target.host, target.port, timeout=180)
    body = {"model":model} if op=="load" else {"instance_id":iid}
    try:
        conn.request("POST", "/api/v1/models/"+op, json.dumps(body).encode(),
                     headers={**target.headers, "User-Agent":"StrataChat/Standard"})
        res = conn.getresponse()
        if res.status not in (200,201):
            raise ValueError("LM Studioで操作できませんでした。一覧を更新してください。")
        result = json.loads(res.read(1_000_000)).get("instance_id")
        if not isinstance(result,str) or not result or (op=="unload" and result!=iid):
            raise ValueError("LM Studioの操作結果を確認できません。")
        return result
    finally:
        conn.close()


def apply(endpoint, op, model, iid, expected, *, replacement=None):
    if op not in ("load","unload") or not isinstance(model,str) or not model or not model.isprintable():
        raise ValueError("操作するモデルを選び直してください。")
    state = inventory(endpoint)
    if state!=expected or state["busy"]:
        raise ValueError("状態が変わったか処理中です。一覧を更新してください。")
    if state.get("management") == "own-window":
        raise ValueError("専用画面でモデルを操作し、Chatで「配信を確認」を押してください。")
    strata = endpoint.protocol=="strata"
    if replacement is not None:
        if (op!="unload" or len(state["active"])!=1 or replacement not in state["available"]
                or not replacement or replacement.startswith("@")):
            raise ValueError("切り替え先を再確認してください。")
        if endpoint.peer:
            peer=inventory(endpoint.peer)
            if peer["active"] or peer["busy"]:raise ValueError("同じPCの別のサーバーが使用中です。")
    if op=="load":
        if state["active"] or model not in state["available"] or iid or model.startswith("@"):
            raise ValueError("使用中のモデルと読み込み対象を確認してください。")
        if endpoint.peer:
            peer = inventory(endpoint.peer)
            if peer["active"] or peer["busy"]:
                raise ValueError("同じPCの別のサーバーが使用中です。使用状況を確認してください。")
    elif (not iid or not any(x["model"]==model and x["instance"]==iid and not x.get("unlisted")
                             for x in state["active"])):
        raise ValueError("解放対象が一致しません。サーバー側で読み込み状態を確認してください。")
    if strata:
        if op=="unload" and (len(state["active"])!=1 or not re.fullmatch("[a-z0-9-]+",iid)):
            raise ValueError("Strata側で対象を確認してください。")
        cmd = "load:"+model if op=="load" else "unload:"+iid
        if not strata_request(endpoint,cmd).get("accepted"):
            raise ValueError("Strataで操作を受け付けられませんでした。")
    else:
        iid = lm_action(endpoint, op, model, iid)
    deadline = time.monotonic()+(330 if state.get("management")=="owner-local" else 35)
    while time.monotonic()<deadline:
        status = inventory(endpoint)
        if status.get("management")=="owner-local" and not status["busy"] and op=="load" and not status["active"]:
            detail=strata_status(endpoint)
            if detail.get("controlError"):
                raise ValueError("Strata Control で読み込めませんでした。"+str(detail["controlError"])[:100])
        if not status["busy"]:
            live = status["active"]
            if op=="unload" and all(x["instance"]!=iid for x in live):
                return iid
            if op=="load" and len(live)>1:
                raise ValueError("複数のモデルが検出されました。再読み込みせず一覧を確認してください。")
            if op=="load" and any(x["model"]==model and (strata or x["instance"]==iid) for x in live):
                return model if strata else iid
        time.sleep(1 if state.get("management")=="owner-local" else .45)
    raise ValueError("完了をまだ確認できません。再実行せず、少し待って一覧を更新してください。")


def manage(endpoint, db, args):
    if not endpoint.control:
        raise ValueError("この接続ではモデル操作を利用できません。")
    op = args.get("operation")
    if op=="list":
        snap = inventory(endpoint)
        token = secrets.token_hex(16)
        endpoint.snapshot = (token, snap)
        return {**snap, "revision":token}
    if op in ("load","unload"):
        previous,endpoint.snapshot = endpoint.snapshot,None
        if not previous or args.get("revision") != previous[0] or args.get("confirmed") is not True:
            raise ValueError("一覧を更新して、対象を確認してください。")
        changed = apply(endpoint,op,args.get("model"),args.get("instance"),previous[1],
                        replacement=args.get("replacement"))
        return {"ok":True,"changed":changed}
    if endpoint.remote and endpoint.protocol=="strata":
        if op=="preview":
            endpoint.preview = None
            endpoint.preview = switch_client.preview(endpoint.host)
            return {"number":endpoint.preview}
        if op=="register" and endpoint.preview and args.get("number")==endpoint.preview and args.get("confirmed") is True:
            number,endpoint.preview = endpoint.preview,None
            key = switch_client.register(endpoint.host, number, True)
            endpoint.snapshot = None
            endpoint.pair_key = key
            with db.db() as conn:
                conn.execute("INSERT OR REPLACE INTO settings VALUES(?,?)",(pair_name(endpoint),protect(key)))
            return {"ok":True}
    raise ValueError("操作を確認してください。")

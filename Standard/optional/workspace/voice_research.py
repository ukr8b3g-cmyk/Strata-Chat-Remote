"""Cancellable public retrieval for an ongoing voice session.

No model, memory access, application database or transcript in this phase.
A ticket can be redeemed once by the matching foreground voice request.
"""
import re
import threading
import time
import unicodedata
import uuid

import agent_loop as agent


_guard = threading.RLock()
_jobs = {}
_cancelled = {}
_retention = 30 * 60


def _key(value):
    if not isinstance(value, str) or len(value) != 36:
        raise ValueError("調査の識別情報を確認してください。")
    return str(uuid.UUID(value))


def _target(args):
    target = args.get('target')
    if not isinstance(target, list) or len(target) != 4 or not all(
            isinstance(x, str) and x for x in (target[0], target[1], target[3])) or type(target[2]) is not int:
        raise ValueError("調査の接続先を確認してください。")
    return target


def _question(args):
    value = args.get("question")
    if not isinstance(value, str) or len(value) > 300:
        raise ValueError("公開情報の質問を短く指定してください。")
    question = unicodedata.normalize("NFKC", value).strip()
    plain = agent.URL.sub(' ', question)
    scope = agent.scope(question, args.get('scope'))
    if (args.get('allowWeb') is not True or scope == 'none' or not question
            or agent.PRIVATE.search(plain) or re.search(
                r"【|[\x60]|うちの|友だちの|友達の|連絡先|口座|社員番号|病歴|自宅|合言葉|勤務先|カルテ|私たち|予約は|担当は|さっき|先ほど|会話履歴|暗証"
                r"|(?:今から|これから|前に|先日)(?:話す|話した|伝える|相談した|教えた|言った).{0,14}(?:予定|会議|約束|名前|担当)"
                r"|(?:調べ|検索し|調査し)(?:ずに|ないで|なくて(?:も)?(?:いい|よい|大丈夫)|てほしくな|て欲しくな)"
                r"|(?:参加人数|集合時刻|集合場所|待ち合わせ|交通手段|移動手段)(?:を|は|が).{0,16}(?:変更|確定|決定|修正|直して|訂正)"
                r"|(?:今度|明日|今日|今週|来週)の.{0,14}(?:集合時刻|集合時間|参加人数|出欠)|未決定事項|まだ(?:あなたに|君に)?(?:教え|話し|伝え|言っ)て(?:いません|いない|ない)", plain)):
        raise ValueError("個人情報や会話の内容を含むため、検索しませんでした。")
    return question, scope


def _forget(entry):
    timer = getattr(entry, 'expiry', None)
    if timer:
        timer.cancel()
        entry.expiry = None


def _expire(key, expected):
    # Do not retain page contents after closing the browser or losing a tab.
    with _guard:
        if _jobs.get(key) is not expected:
            return
        _jobs.pop(key)
        _forget(expected)
    expected.control.cancel()


def _prune():
    now = time.monotonic()
    for key, until in list(_cancelled.items()):
        if until <= now:
            _cancelled.pop(key, None)


def stop(key):
    key = _key(key)
    with _guard:
        entry = _jobs.pop(key, None)
        if entry:
            _forget(entry)
        else:
            # A quick toggle can race the request worker. Keep no query here.
            _prune()
            _cancelled[key] = time.monotonic() + 30
    if entry:
        entry.control.cancel()


def _explicit_url(value, question):
    if not isinstance(value, str) or not value:
        return False
    for match in agent.URL.finditer(question):
        candidate = match.group()
        if candidate.startswith(value) and re.match(
                r"^(?:$|[.,;!?'’)}\]]+$|(?:を(?:読|見|開|教|調べ|要約|確認|分析|解析|比較|翻訳)|について|の内容|の要点|こちら|これを|まとめて))",
                candidate[len(value):]):
            return True
    return False


def fetch(args, emit):
    key = _key(args.get("job"))
    question, scope = _question(args)
    target = _target(args)
    urls = args.get("urls", [])
    if not isinstance(urls, list) or not all(_explicit_url(u, question) for u in urls):
        raise ValueError("質問に指定した公開URLのみを利用できます。")
    if not urls and (scope == "urls_only" or agent.URL.search(question)):
        raise ValueError("確認する公開ページを指定してください。")
    if not urls:
        term = args.get("term")
        # A search term must be a contiguous fragment of this user question.
        term = unicodedata.normalize("NFKC", term).strip() if isinstance(term, str) else ''
        if not term or term not in question or not agent.safe_term(term, question):
            raise ValueError("調べる対象を一般に公開された名称で指定してください。")
    loop = args.get('loop') is True
    spec = dict(question=question, chat=args.get('chat'), maxSteps=args.get('max') if loop else 1,
                webAllowed=True, scope=scope, channel='voice')
    request = dict(job=key, agent=spec)
    control = agent.Control()
    work = agent.Research(request, control, emit, None, tuple(target), None)
    work.target = question
    work.ready = False
    work.loop = loop
    with _guard:
        _prune()
        if key in _cancelled:
            return
        if key in _jobs:
            raise ValueError("この調査は開始済みです。")
        _jobs[key] = work
    try:
        try:
            if urls:
                for u in dict.fromkeys(urls):
                    if work.step == work.limit:
                        break
                    work.execute('fetch_page', work.register(u))
            else:
                work.focus = term
                work.execute('web_search', term)
                if work.step < work.limit and work.rows:
                    work.compare_pages(work.limit - work.step)
        except agent.Expired:
            work.notes.append("取得できた資料に基づいて回答します。")
        control.check()
        if not any(r["kind"] in ("snippet", "page") for r in work.rows.values()):
            raise ValueError("資料を確認できませんでした。検索語や公開ページを確認してください。")
        # Drop the bound HTTP handler. No socket or task thread on standby.
        work.emit = None
        with _guard:
            if _jobs.get(key) is not work:
                return
            work.ready = True
            work.expiry = threading.Timer(max(0, _retention - (time.monotonic() - work.start)),
                                          _expire, args=(key, work))
            work.expiry.daemon = True
            work.expiry.start()
        emit({"done": True, "pages": work.pages, "searches": work.searches,
              "validForMs": max(1, int((_retention - (time.monotonic() - work.start)) * 1000))})
    except agent.Cancelled:
        pass
    except Exception:
        _expire(key, work)
        raise
    finally:
        control.finished.set()
        if not work.ready:
            _expire(key, work)


def attach(ticket, target, body, cancel, emit, job, identity, context):
    if not isinstance(ticket, dict):
        raise ValueError("調査の参照情報がありません。")
    key = _key(ticket.get("key"))
    question, scope = _question(ticket)
    with _guard:
        work = _jobs.pop(key, None)
        _forget(work)
    if (not work or not work.ready or work.control.is_set() or tuple(target) != work.identity or
            work.spec["question"] != question or scope != work.spec["scope"] or
            work.spec.get("chat") not in (None, ticket.get("chat")) or
            work.loop and ticket.get("loop") is not True or
            work.step > work.limit or time.monotonic() - work.start > _retention):
        if work:
            work.control.cancel()
        raise ValueError("調査の条件が変わったため結果を破棄しました。")
    cancel.check()
    work.job, work.control, work.emit = job, cancel, emit
    work.identity, work.context = identity, context
    work.spec['chat'] = ticket.get("chat")
    # Intervening conversation is unrelated to the evidence. Do not include
    # private follow-ups or the rest of the conversation in this prompt.
    body["messages"] = [m for m in body["messages"][:1] if m.get('role') == 'system']
    body["messages"].append(dict(role='user', content=question))
    work.finish(body)
    return work

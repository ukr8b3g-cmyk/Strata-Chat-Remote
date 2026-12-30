"""Explicit server connections. Listing a server never requests model loading."""
import http.client
import ipaddress
import json
from urllib.parse import urlsplit

SERVICES = {"lmstudio":"LM Studio", "ollama":"Ollama", "strata":"Strata", "openai":"OpenAI互換 API"}


class Endpoint:
    def __init__(self, url, protocol, key, permit):
        if protocol not in SERVICES:
            raise ValueError("接続するサービスを選んでください。")
        url = url.strip()
        if not url:
            raise ValueError("別PCのIPアドレスを入力するか、登録済みの接続先を選んでください。" if permit
                             else "このPCのサーバーのURLを入力してください。")
        # Permit a bare LAN IP or IP:port. A fully specified URL keeps its HTTP(S) port.
        bare = "://" not in url
        try:
            address = urlsplit("http://"+url if bare else url)
            port = address.port
        except ValueError:
            raise ValueError("IPアドレスとポート番号を確認してください。") from None
        if (address.scheme not in ("http", "https") or port == 0
                or address.path.rstrip("/") not in (("", "/api") if protocol=="ollama" else ("", "/v1")) or address.query or address.fragment
                or address.username is not None or address.password is not None or not address.hostname):
            raise ValueError("サーバーのIPアドレスとポートを入力してください。URLに認証情報は含められません。")
        host = address.hostname
        try:
            ip = ipaddress.ip_address("127.0.0.1" if host == "localhost" else host)
        except ValueError:
            raise ValueError("localhost または LAN 内の IP アドレスを指定してください。") from None
        if ip.is_loopback and permit is True:
            raise ValueError("別PCの欄には相手のLAN内IPを入力してください。127.0.0.1 と localhost はこのPCです。")
        if not ip.is_loopback:
            allowed = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7")
            if not any(ip in ipaddress.ip_network(cidr) for cidr in allowed) or permit is not True:
                raise ValueError("LAN内の別PCを使う場合は「リモート」を選び、相手のLAN内IPを入力してください。")
        self.host, self.protocol = host, protocol
        self.remote = not ip.is_loopback
        self.peer = self.preview = self.snapshot = None
        self.pair_key = ""
        self.instances, self.installed = {}, []
        # A runtime alias may be re-used by the server for a different GGUF.
        self.bound_model = None
        default = {"ollama":11434,"lmstudio":1234,"openai":8080,"strata":47832 if self.remote else 47831}
        self.port = port or (default[protocol] if bare else 443 if address.scheme == "https" else 80)
        self.secure = address.scheme == "https"
        self.no_reasoning = set()
        self.reasoning_modes = {}
        self.running = set()
        self.catalog = None
        self.registered = False
        self.headers = {"Content-Type": "application/json", "Cache-Control": "no-store"}
        if key:
            if not key.isascii() or not key.isprintable():
                raise ValueError("APIキーを確認してください。")
            self.headers["Authorization"] = "Bearer " + key

    def scope(self, model):
        scope = [self.protocol, self.host, self.port, self.secure, model]
        if self.protocol == "lmstudio":
            key = self.bound_model[1] if self.bound_model and self.bound_model[0] == model else self.instances.get(model)
            if key and key != model:
                scope.append(key)
        return json.dumps(scope)

    @property
    def url(self):
        host = f"[{self.host}]" if ":" in self.host else self.host
        return ("https" if self.secure else "http")+f"://{host}:{self.port}"

    @property
    def control(self):
        return self.protocol == "lmstudio" or (self.protocol == "strata" and
            (self.remote or (not self.secure and self.host in ("127.0.0.1", "localhost"))))

    def unavailable(self):
        where = "リモート（別PC）" if self.remote else "ローカル（このPC）"
        hint = "サーバーの起動とポート番号を確認してください。"
        if self.remote:
            hint = ("相手のLM Studioでサーバーの起動、Serve on Local Network、ポート番号を確認してください。"
                    if self.protocol == "lmstudio" else "相手のサーバーの起動、LAN公開設定とポート番号を確認してください。")
        return ValueError(f"{where}の{SERVICES[self.protocol]}（{self.url}）に接続できません。{hint}")

    def request(self, path, job=None, body=None):
        client = http.client.HTTPSConnection if self.secure else http.client.HTTPConnection
        conn = client(self.host, self.port, timeout=90 if body else 8)
        if body and self.protocol=="strata" and self.remote and self.pair_key and not self.secure and path=="/v1/chat/completions":
            from optional.strata_switch import switch_client
            conn = switch_client.chat_connection(self.host,self.pair_key,300) or conn
        if job:
            job.attach(conn)
        try:
            conn.request("POST" if body else "GET", path, json.dumps(body).encode() if body else None,
                         headers=self.headers)
            res = conn.getresponse()
            if res.status != 200:
                hint = ("認証に失敗しました。共有用APIキーを入力し直してください。" if res.status == 401
                        else "この接続先でのアクセスが拒否されました。共有設定と権限を確認してください。" if res.status == 403
                        else "サーバーの種類とポートを確認してください。")
                error = ValueError(f"{SERVICES[self.protocol]}（{self.url}）が HTTP {res.status} を返しました。{hint}")
                error.status = res.status
                raise error
            return conn, res
        except (OSError, http.client.HTTPException):
            conn.close()
            if job:
                job.check()
            raise self.unavailable() from None
        except BaseException:
            conn.close()
            raise

    def read_json(self, path, job):
        conn, res = self.request(path, job)
        try:
            return json.loads(res.read(4_000_000))
        except (OSError, http.client.HTTPException):
            if job:
                job.check()
            raise self.unavailable() from None
        finally:
            res.close()
            conn.close()

    def models(self, job=None):
        if self.protocol == "ollama":
            tags = self.read_json("/api/tags", job)["models"]
            local = {}
            for row in tags:
                name = row.get("name") or row.get("model")
                if not isinstance(name, str) or not name.strip() or not name.isprintable():
                    continue
                if (row.get("remote_host") or row.get("remote_model")
                        or name.lower().endswith((":cloud", "-cloud"))
                        or "embedding" in (row.get("capabilities") or [])):
                    continue
                local[name] = row.get("digest")
            if self.catalog is None:
                running = self.read_json("/api/ps", job)["models"]
                self.running = {i.get("name") or i.get("model") for i in running}
                self.catalog = local
            # A tag can change targets. Re-select before using a replaced model.
            return [name for name in local if name in self.catalog and local[name] == self.catalog[name]]
        if self.protocol == "lmstudio":
            data = self.read_json("/api/v1/models", job)
            ids, no_reasoning, installed, instances, reasoning = [], set(), [], {}, {}
            for row in data["models"]:
                if row.get("type") != "llm":
                    continue
                mid = row.get("key")
                if isinstance(mid,str) and mid.strip() and mid.isprintable() and not mid.endswith("@?") and mid not in installed:
                    installed.append(mid)
                caps = row.get("capabilities") or {}
                modes = (caps.get("reasoning") or {}).get("allowed_options") or []
                for instance in row.get("loaded_instances") or []:
                    key = instance.get("id")
                    if not isinstance(key, str) or not key.strip() or not key.isprintable() or key in ids:
                        raise ValueError("モデルの識別子を確認してください。")
                    ids.append(key)
                    instances[key] = mid or key
                    reasoning[key] = modes
                    if "off" in modes or "none" in modes:
                        no_reasoning.add(key)
            self.no_reasoning = no_reasoning
            self.reasoning_modes = reasoning
            self.installed, self.instances = installed, instances
            self.running = set(ids)
            return ids
        data = self.read_json("/v1/models", job)
        if self.protocol=="strata" and self.remote and self.pair_key and not self.secure and isinstance(data.get("data"),list):
            from optional.strata_switch import switch_client
            data["data"]=switch_client.model_rows(self.host,self.pair_key,data["data"])
        ids = []
        for entry in data["data"]:
            status = entry.get("status")
            if isinstance(status,dict):
                status = status.get("value")
            arch = entry.get("architecture")
            if self.protocol=="strata" and status not in (None,"loaded","ready","running"):
                continue
            if isinstance(arch,dict) and "text" not in (arch.get("output_modalities") or ["text"]):
                continue
            if entry.get("type") not in ("embedding","embeddings"):
                ids.append(entry.get("id"))
        return list(dict.fromkeys(x for x in ids if isinstance(x, str) and x and x.isprintable()))

    def sampling(self, prefs):
        result = {}
        for ui, field in (("topP","top_p"),("topK","top_k"),("minP","min_p"),("repeatPenalty","repeat_penalty")):
            if not prefs[ui]:
                continue
            if self.protocol=="strata" and field not in ("top_p","top_k"):
                continue
            if self.protocol=="openai" and field!="top_p" and not getattr(self,"native",False):
                continue
            if field=="top_k" and self.protocol=="strata" and prefs[ui]>64:
                raise ValueError("StrataのTop Kは64以下に設定してください。")
            result[field] = prefs[ui]
        if prefs["seed"]>=0 and self.protocol!="strata":
            result["seed"] = prefs["seed"]
        return result

    @staticmethod
    def output_budget(prefs):
        if prefs["maxTokens"]:
            return prefs["maxTokens"]
        # Reasoning can use the entire spoken-answer allowance before emitting
        # any visible content. A user-specified limit still takes precedence.
        if prefs["reasoning"]!="off":
            return 2048
        return 384 if prefs["length"]=="brief" else 1024

    @staticmethod
    def length_error(prefs):
        if prefs["reasoning"]!="off":
            return ValueError("回答の途中で出力上限に達しました。「設定」→「モデル・生成」で「思考の深さ」をオフにするか、出力トークン上限を増やしてください。")
        return ValueError("回答が途中で切れました。「設定」→「モデル・生成」で出力トークン上限を増やすか、質問を分けてください。")

    @staticmethod
    def _record(raw):
        """Check the response envelope before exposing any text to the caller."""
        try:
            item = json.loads(raw)
        except (ValueError, UnicodeError):
            raise ValueError("回答を最後まで読み取れませんでした。もう一度送信してください。") from None
        if not isinstance(item, dict):
            raise ValueError("モデルからの応答形式を確認してください。")
        if (item.get("error") not in (None, False, "") or
                item.get("type") in ("error", "response.error", "response.failed", "response.incomplete")):
            # Error details can contain a private prompt, key or server path.
            raise ValueError("モデル側で応答が中断されました。接続先とモデルの状態を確認してください。")
        return item

    def _part(self, choice, field, prefs, reason_key="finish_reason"):
        if not isinstance(choice, dict):
            raise ValueError("モデルからの応答形式を確認してください。")
        reason = choice.get(reason_key)
        if reason in ("length", "max_tokens", "max_output_tokens"):
            raise self.length_error(prefs)
        if reason in ("content_filter", "safety", "blocked"):
            raise ValueError("接続先のフィルターにより回答が中断されました。")
        message = choice.get(field) or {}
        if not isinstance(message, dict):
            raise ValueError("モデルからの応答形式を確認してください。")
        if (reason in ("tool_calls", "function_call") or
                message.get("tool_calls") or message.get("function_call")):
            raise ValueError("モデルがツール呼び出しを要求しました。操作は実行していません。")
        if (choice.get("error") or reason in
                ("error", "failed", "failure", "aborted", "cancelled", "canceled", "timeout", "incomplete")):
            raise ValueError("モデル側で応答が中断されました。接続先とモデルの状態を確認してください。")
        content = message.get("content")
        if content is not None and not isinstance(content, str):
            raise ValueError("モデルからの応答形式を確認してください。")
        return content

    @staticmethod
    def _interrupted(job):
        # A cancelled job must still report cancellation. A broken upstream
        # socket is separate from the browser going away.
        job.check()
        raise ValueError("回答の途中で接続が切れました。もう一度送信してください。") from None

    def ollama_chat(self, model, messages, job, prefs):
        payload = dict(model=model, messages=messages, stream=True,
                       options={"temperature":prefs["temperature"], "num_predict":self.output_budget(prefs)})
        payload["options"].update(self.sampling(prefs))
        if prefs["reasoning"]!="auto":
            payload["think"]=prefs["reasoning"]!="off"
        conn, res = self.request("/api/chat", job, payload)
        try:
            for line in res:
                job.check()
                if not line.strip():
                    continue
                data = self._record(line)
                content = self._part(data, "message", prefs, "done_reason")
                if content:
                    yield content
                if data.get("done") is True:
                    return
            self._interrupted(job)
        except (OSError, http.client.HTTPException):
            self._interrupted(job)
        finally:
            res.close()
            conn.close()

    def complete(self, model, messages, job, preferences=None):
        from core.config import tuning
        prefs=tuning(preferences if preferences is not None else {})
        if model not in self.models(job):
            raise ValueError("選択したモデルが見つかりません。接続設定で一覧を取得し直してください。")
        if self.bound_model and self.bound_model != (model, self.instances.get(model)):
            raise ValueError("同じ識別子で別のモデルが読み込まれました。接続先で選び直してください。")
        job.check()
        if self.protocol == "ollama":
            yield from self.ollama_chat(model, messages, job, prefs)
            return
        payload = dict(model=model, messages=messages, temperature=prefs["temperature"],
                       max_tokens=self.output_budget(prefs), stream=True)
        payload.update(self.sampling(prefs))
        effort="none" if prefs["reasoning"]=="off" else prefs["reasoning"]
        if self.protocol == "strata":
            # Use Strata's own output budget, as in the daily client.
            # A short spoken-answer ceiling can end the stream before speech.
            if not prefs["maxTokens"]:
                del payload["max_tokens"]
            if effort!="auto":
                payload["reasoning_effort"] = effort
        elif self.protocol=="lmstudio" and effort!="auto":
            modes=self.reasoning_modes.get(model,[])
            if effort=="none" and model in self.no_reasoning:
                payload["reasoning_effort"]="none"
            elif effort!="none" and (effort in modes or "on" in modes):
                payload["reasoning_effort"]="medium" if "on" in modes else effort
        elif getattr(self,"native",False):
            if effort=="auto":
                effort=getattr(self,"profile_reasoning","auto")
            if effort!="auto":
                payload["chat_template_kwargs"]={"enable_thinking":effort not in ("off","none")}
        conn, res = self.request("/v1/chat/completions", job, payload)
        try:
            if "application/json" in (res.getheader("content-type") or "").lower():
                choices = self._record(res.read(2_000_000)).get("choices")
                if not isinstance(choices, list) or not choices:
                    raise ValueError("モデルから回答を受け取れませんでした。")
                content = self._part(choices[0], "message", prefs)
                if content:
                    yield content
                return
            while True:
                job.check()
                line = res.readline(1_000_000)
                if not line:
                    self._interrupted(job)
                if line.startswith(b"event:") and line[6:].strip().lower() in (
                        b"error", b"response.error", b"response.failed", b"response.incomplete"):
                    raise ValueError("モデル側で応答が中断されました。接続先とモデルの状態を確認してください。")
                if not line.startswith(b"data:"):
                    continue
                raw = line[5:].strip()
                if raw == b"[DONE]":
                    return
                if not raw:
                    continue
                chunk = self._record(raw)
                choices = chunk.get("choices", [])
                if not isinstance(choices, list):
                    raise ValueError("モデルからの応答形式を確認してください。")
                for choice in choices:
                    delta = self._part(choice, "delta", prefs)
                    if delta:
                        yield delta
                    if choice.get("finish_reason"):
                        return
        except (OSError, http.client.HTTPException):
            self._interrupted(job)
        finally:
            res.close()
            conn.close()

"""Vision readiness, Strata errors and in-memory Anima attachments."""
import base64
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class Vision(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(app.voice_bank.configure, app.DATA)
        data = patch.object(app, 'DATA', Path(tmp.name))
        data.start()
        self.addCleanup(data.stop)
        app.init()
        with io.BytesIO() as buf:
            Image.new("RGB", (512, 512), "green").save(buf, "WEBP")
            self.url = "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()

    def test_modalities(self):
        modes = app.image_inputs([
            dict(id="a", architecture={"input_modalities":["text"]}),
            dict(id="b", architecture={"input_modalities":["image","text"]}),
            dict(id="c", architecture={"input_modalities":[]}),
            dict(id="d", architecture=None),
        ])
        self.assertEqual(modes, {"a":False, "b":True})

    def test_ephemeral(self):
        msgs = [dict(role="user", content="説明", images=[dict(temporary=self.url)])]
        app.with_images(msgs)
        url = msgs[0]["content"][1]["image_url"]["url"]
        self.assertTrue(url.startswith("data:image/jpeg;base64,"))
        with Image.open(io.BytesIO(base64.b64decode(url.split(",")[1]))) as frame:
            self.assertEqual(frame.size, (512,512))
            self.assertGreater(frame.getpixel((0,0))[1], 120)
        with app.db() as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM pictures").fetchone()[0], 0)
            for source in ["file:///tmp/test", "https://example.org", "data:image/webp;base64,broken"]:
                with self.assertRaises(ValueError):
                    app.vision_image(c, dict(temporary=source))

    def request(self, flags, error, history=False):
        client = Mock()
        client.getresponse.return_value.status = 400
        client.getresponse.return_value.read.return_value = error
        self.client = client
        msgs = [dict(role="user", content="説明", images=[dict(temporary=self.url)])]
        if history:
            msgs.extend([dict(role="assistant",content="絵です"),dict(role="user",content="こんにちは")])
        data = dict(model="test",contexts={},imageInputs=flags)
        args = dict(job="test",model="test",messages=msgs,temperature=.7,top_p=.9,max_tokens=0,reasoning_effort="none")
        with patch.object(app, "verify_strata", return_value=data), patch.object(app,"connect", return_value=(client,{})):
            app.generate(args, lambda event: None)

    def test_reference_prompt(self):
        for endpoint in ["strata","lm-lan"]:
            model="test"
            args=dict(job="picture",model=model,endpoint=endpoint,host="lan",port=1234,source="この画像に似た絵を描いて",
                      referenceImage={"temporary":self.url},scene={"request":"似た絵"},device="cpu")
            selected=dict(model=model,host="lan",port=1234,imageInputs={model:True},instances={model:model},reasoning={model:["off"]})
            client=Mock()
            client.getresponse.return_value.status=200
            client.getresponse.return_value.read.return_value=json.dumps({"choices":[{"message":{"content":"Poster, a racing car on the left, a woman on the right."}}]}).encode()
            events=[]
            with patch.object(app,"active_endpoint",return_value=endpoint), patch.object(app,"verify_strata",return_value=selected), \
                 patch.object(app,"lm_verify",return_value=(selected,"")), patch.object(app,"lm_connect",return_value=(client,{})), \
                 patch.object(app,"config",return_value=(1234,"","lan","")), patch.object(app,"protect",return_value=""), \
                 patch.object(app,"connect",return_value=(client,{})), patch.object(app.art_engine,"draw",return_value="image") as draw:
                app.make_art(args,events.append)
                method,path,payload,_=client.request.call_args.args
                self.assertEqual(path,"/v1/chat/completions")
                body=json.loads(payload)
                self.assertTrue(body["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,"))
                self.assertIn("racing car on the left",draw.call_args.args[0])
                self.assertNotIn("base64",str(events))
                if endpoint=="strata":
                    selected["imageInputs"][model]=False
                    with self.assertRaisesRegex(ValueError,"画像読み取りがオフ"):
                        app.make_art(args,events.append)
                    draw.assert_called_once()

    def test_preflight(self):
        with self.assertRaisesRegex(ValueError, '画像読み取りがオフ'):
            self.request({"test":False}, b"")
        self.client.request.assert_not_called()

    def test_detail_retry_only_once(self):
        selected=dict(model='v',contexts={},host='test',port=1234,instances={'v':'v'},reasoning={'v':[]})
        msg=dict(role='user',content='表の合計は？',images=[dict(temporary=self.url)])
        args=dict(job='test',model='v',messages=[msg],temperature=0,top_p=1,max_tokens=100,reasoning_effort='none')
        conns=[Mock() for _ in range(3)]
        for client,code in zip(conns,[200,400,200]):
            client.getresponse.return_value.status=code
        conns[0].getresponse.return_value.read.return_value=json.dumps({'choices':[{'message':{'content':'商品,数\n甲,3\n乙,4'}}]}).encode()
        conns[2].getresponse.return_value.__iter__=Mock(return_value=iter([b'data: {"choices":[{"delta":{"content":"7"}}]}\n',b'data: [DONE]\n']))
        events=[]
        with patch.object(app,'active_endpoint',return_value='lm-local'),patch.object(app,'lm_verify',return_value=(selected,'')),patch.object(app,'lm_connect',side_effect=[(c,{}) for c in conns]):
            app.generate(args,events.append)
        requests=[json.loads(c.request.call_args.args[2]) for c in conns]
        self.assertIn('商品',requests[1]['messages'][0]['content'][0]['text'])
        self.assertEqual(requests[2]['messages'][0]['content'][0]['text'],'表の合計は？')
        self.assertEqual(msg['content'][0]['text'],'表の合計は？')
        self.assertTrue(events[-1]['done'])
        self.assertNotIn('test',app.active)

    def test_missing_encoder(self):
        with self.assertRaisesRegex(ValueError, '画像読み取りがオフ'):
            self.request({}, b'this server was started without the vision encoder')
        self.client.request.assert_called_once()

    def test_large_context(self):
        with self.assertRaisesRegex(ValueError, '会話が長すぎ'):
            self.request({"test":True}, b"context length exceeded")

    def test_old_upload_does_not_block_text(self):
        with self.assertRaises(ValueError):
            self.request({"test":False}, b"", history=True)
        payload = json.loads(self.client.request.call_args.args[2])
        self.assertEqual(payload['messages'][-1]['content'], 'こんにちは')
        self.assertNotIn('image_url', str(payload))

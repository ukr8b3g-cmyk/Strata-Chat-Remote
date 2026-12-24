import base64
import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app


class Screen(unittest.TestCase):
    def test_arbitrary_ratio(self):
        for size in [(1140,657),(1920,2),(1921,1)]:
            b=io.BytesIO()
            Image.new("RGB",size,"blue").save(b,"WEBP")
            screen='data:image/webp;base64,'+base64.b64encode(b.getvalue()).decode()
            if max(size)>1920:
                with self.assertRaises(ValueError):app.vision_image(None,dict(screen=screen))
            else:
                x=app.vision_image(None,dict(screen=screen))
                self.assertEqual(Image.open(io.BytesIO(base64.b64decode(x.split(',')[1]))).size,size)
        with self.assertRaises(ValueError):app.vision_image(None,dict(screen='https://example.org'))

    def call(self,live=True,target=None):
        host='127.0.0.1'
        data=dict(model="v",contexts={},host=host,port=1234,instances={'v':'v'} if live else {},live=['v'] if live else [],reasoning={'v':[]})
        args=dict(job="test",model="v",messages=[dict(role='user',content='test')],temperature=.7,top_p=.9,max_tokens=0,reasoning_effort="none",
                  shareTarget=target or ['lm-local',host,1234,'v'],agent={'enabled':True},recall={'mode':'all'}, web={'query':'private'})
        client=Mock()
        client.getresponse.return_value.status=400
        client.getresponse.return_value.read.return_value=b'bad input'
        with patch.object(app,'active_endpoint',return_value='lm-local'),patch.object(app,'lm_verify',return_value=(data,'')),patch.object(app,'lm_connect',return_value=(client,{})),patch.object(app,'with_images'),patch.object(app.recall,'lookup') as recall,patch.object(app.web_lookup,'enrich') as web,patch.object(app.agent_loop,'Research') as loop:
            with self.assertRaises(ValueError):app.generate(args,lambda e:None)
            recall.assert_not_called()
            web.assert_not_called()
            loop.assert_not_called()
            self.assertFalse(app.active)
            return client

    def test_no_tools(self):
        self.call().request.assert_called_once()

    def test_changed(self):
        for dest in [['lm-lan','192.0.2.10',1234,'v'],['lm-local','127.0.0.1',1234,'other'],['lm-local','127.0.0.1',4321,'v']]:
            self.call(target=dest).request.assert_not_called()

    def test_no_autoload(self):
        self.call(live=False).request.assert_not_called()


if __name__=='__main__':unittest.main()

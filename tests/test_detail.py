import base64,io,sys,unittest
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import vision_detail as v


class Detail(unittest.TestCase):
    def setUp(self):
        b=io.BytesIO()
        Image.new('RGB',(800,600),'white').save(b,'JPEG')
        self.image=dict(type='image_url',image_url={'url':'data:image/jpeg;base64,'+base64.b64encode(b.getvalue()).decode()})
        self.rows=[dict(type='text',text='細かい文字を読み取って'),self.image]

    def test_routing(self):
        self.assertEqual(v.classify('港の写真は何時頃？','auto'),None)
        for q,k in [('予約票の文字起こし','ocr'),('北側の列目は','table'),('折れ線の推移','chart'),('右側の人の服は？','people')]:
            self.assertEqual(v.classify(q,'auto'),k)
        self.assertIsNone(v.classify('折れ線','off'))
        self.assertEqual(v.classify('折れ線','ocr'),'ocr')

    def test_skip(self):
        for content,mode in [(self.rows,'off'),(self.rows+[self.image],'ocr'),('Hello','ocr'),([dict(type='image_url',image_url={'url':'https://invalid'})],'table')]:
            self.assertIsNone(v.enrich(content,mode,self.fail,self.fail))

    def test_crops(self):
        parts=[]
        def read(url,q):
            with Image.open(io.BytesIO(base64.b64decode(url.split(',')[1]))) as im:
                self.assertGreater(im.width,800)
                parts.append(q)
            return '文字'
        v.enrich(self.rows,'auto',read,lambda x:None)
        self.assertEqual(len(parts),2)
        self.assertIn('下段',self.rows[0]['text'])
        self.assertIs(self.image,self.rows[1])

    def test_computation(self):
        raw='日,来店,注文\n月,2,3\n火,4,5\n水,5,5'
        for data in (raw,raw[2:],'月,来店:2,注文:3\n火,来店:4,注文:5\n水,来店:5,注文:5'):
            notes=v.grid_notes(data,'月の来店、注文が最多の日、注文が来店を上回った日数、火の来店と注文の合計')
            for term in ['月の来店は2','火の来店と注文の合計=9','計2件','火、水']:
                self.assertIn(term,notes)
        for data in [raw+'円',raw+'\n木,3',raw+'\n水,100,10',raw.replace('注文','来店')]:
            self.assertEqual(v.grid_notes(data,'注文が最多'),data)

    def test_positions(self):
        facts=v.people_notes('左,杏,青,なし,あり\n中央,林,桃,あり,なし\n右,星,白,なし,あり')
        self.assertIn('中央の左=杏',facts)
        self.assertIn('眼鏡の人の服の色=桃',facts)
        self.assertIn('手を上げた人=杏、星',facts)
        self.assertNotIn('中央=',v.people_notes('左,杏,青,なし,あり\n右,星,白,なし,あり'))

if __name__=='__main__':unittest.main()

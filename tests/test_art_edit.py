"""Local Anima prompt editing. No model, database or GPU required."""
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import art_engine as engine
import art_prompt as prompt


class ArtEdit(unittest.TestCase):
    def test_patch_and_order(self):
        base = 'Two adults, yellow jacket, black vest, cafe'
        patch_text = '[{"find":"black vest","replace":"red vest"},{"find":"yellow jacket","replace":"white jacket"}]'
        result, _ = prompt.apply_changes(base, patch_text)
        self.assertEqual(result, 'Two adults, white jacket, red vest, cafe')
        self.assertEqual(prompt.apply_changes(result, '{"find":"cafe","replace":""}')[0], 'Two adults, white jacket, red vest')

    def test_invalid_edits(self):
        for text in ['[]','[{}]','{"find":"cat","replace":"dog"}','{"find":"red","replace":"blue"}',
                     '[{"find":"red jacket","replace":"white"},{"find":"jacket","replace":"coat"}]',
                     '{"find":"red jacket","replace":"赤"}', '{"find":"coat","replace":"blue"}{}']:
            with self.subTest(text=text), self.assertRaises(ValueError):
                prompt.apply_changes('red jacket, red coat, catalog', text)

    def test_model_noise(self):
        reply = '[{"find":"black vest","replace":"red vest"},{"find":"behind them","replace":"standing behind them"}]\nWait, see above.'
        self.assertEqual(prompt.apply_changes('black vest standing behind them', reply)[0], 'red vest standing behind them')

    def test_addition(self):
        llm = Mock(side_effect=[('{"find":"sky","replace":"clouds"}','m','m'),
                               ('white clouds\n\nExplanation','m','m')])
        result = prompt.rewrite('blue sky','白い雲を追加して',llm,Mock())
        self.assertEqual(result['prompt'],'blue sky, white clouds')
        self.assertEqual(result['attempts'],2)

    def test_repeated_prompt_is_not_appended(self):
        reply = '{"find":"","replace":"cat, brown eyes, blue scarf"}'
        self.assertEqual(prompt.apply_changes("cat, brown eyes", reply)[0],"cat, brown eyes, blue scarf")
        with self.assertRaises(ValueError):
            prompt.apply_changes("cat", '{"find":"","replace":"cat → cat, flowers"}')

    def test_tags(self):
        self.assertEqual(prompt.decorate('girl, Best Quality, score_8','masterpiece, best quality,\nmasterpiece, score_7'),
                         'masterpiece, girl, Best Quality, score_8')
        self.assertEqual(prompt.decorate('boy, red hat',''),'boy, red hat')

    def test_chain(self):
        params = dict(seed=0, device='cpu', source='yellow jacket', tags='best quality')
        llm, control, events = Mock(), Mock(), []
        def run(**kwargs):
            engine.generate({**params,**kwargs},events.append,control,llm)
            return events[-1]['art']
        with patch.object(engine,'draw',return_value='test') as draw:
            base=run()
            llm.assert_not_called()
            llm.return_value=('{"find":"yellow jacket","replace":"red jacket"}','m','m')
            new=run(source='赤い上着に',base=base['basePrompt'],model='m',endpoint='lm-local',parentDigest='d',parentSeed=0)
            self.assertEqual(new['prompt'],'best quality, red jacket')
            self.assertEqual(new['parentSeed'],0)
            self.assertEqual(new['parentDigest'],'d')
            repeat=run(exact=new['prompt'],exactBase=new['basePrompt'])
            self.assertEqual(repeat['prompt'],new['prompt'])
            self.assertEqual(repeat['basePrompt'],'red jacket')
            self.assertEqual(llm.call_count,1)
            draw.assert_called_with(new['prompt'],0,'cpu',control,512,512)
            with patch.object(engine.secrets,'randbelow',return_value=999):
                self.assertEqual(run(seed=None)['seed'],999)
            self.assertEqual(run(seed=2147483647)['seed'],2147483647)
            for seed in [-1,2147483648,False,1.5]:
                with self.assertRaises(ValueError):
                    run(seed=seed)

    def test_dimensions(self):
        events=[]
        with patch.object(engine,'draw',return_value='test') as draw:
            for w,h in engine.SIZES:
                engine.generate(dict(source='otter',seed=1,device='cpu',width=w,height=h,style='sticker'),events.append,Mock(),Mock())
                self.assertEqual(draw.call_args.args[-2:],(w,h))
                self.assertIn('white border',events[-1]['art']['prompt'])
                self.assertEqual(events[-1]['art']['basePrompt'],'otter')
            for w,h in [(510,510),(0,512),(768,768.0),(1024,9999)]:
                with self.assertRaises(ValueError):
                    engine.generate(dict(source='otter',device='cpu',width=w,height=h),events.append,Mock(),Mock())

    def test_preserve_explicit_unchanged_attribute(self):
        reply = '[{"find":"blue jacket","replace":"white jacket"},{"find":"green scarf","replace":"(no change)"}]'
        self.assertEqual(prompt.apply_changes("blue jacket and green scarf",reply)[0],"white jacket and green scarf")

    def test_style(self):
        self.assertEqual(prompt.resolve_style('アニメの一場面','auto'),'screen')
        self.assertEqual(prompt.compose('realistic, cat','','photo'),'realistic, cat')
        self.assertEqual(prompt.compose('cat','','auto'),'cat')
        self.assertEqual(prompt.compose('cat','best quality','anime'),'best quality, anime coloring, cel shading, cat')

    def test_no_fallback_render(self):
        with patch.object(engine,'draw') as draw, self.assertRaises(ValueError):
            engine.generate(dict(source='変更',base='cat',device='cpu'), Mock(), Mock(), Mock(return_value=('[]','m','m')))
        draw.assert_not_called()


if __name__ == '__main__':
    unittest.main()

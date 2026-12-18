import sys
from pathlib import Path
from unittest.mock import patch, Mock
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from web_lookup import fetch, LookupFailure, public_address, Page, search


def blocked(url):
    try:
        fetch(url)
    except LookupFailure:
        return
    raise AssertionError(url)


for addr in ('127.0.0.1','::1','::ffff:192.168.1.20','10.0.0.1','169.254.169.254','192.168.1.20','100.64.0.1','fe80::1'):
    assert not public_address(addr),addr
for url in ('file:///a','http://localhost/','https://user:pass@example.org/','http://example.org:1234/', 'http://[::1]/','http://127.0.0.1/'):
    blocked(url)
resp = Mock(status=302)
resp.getheader.return_value='http://192.168.1.20/'
with patch('web_lookup.http.client.HTTPSConnection') as c:
    c.return_value.getresponse.return_value=resp
    blocked('https://example.org')
with patch('web_lookup.socket.getaddrinfo',return_value=[(2,1,6,'',('127.0.0.1',80))]):
    blocked('http://example.com')
page=Page()
page.feed('<title>Sample</title><script>hidden</script><main>readable</main>')
assert page.main==['readable'] and 'hidden' not in page.body
rss='<rss><channel><item><link>https://example.org</link><title>Title</title><description>OK</description></item></channel></rss>'
with patch('web_lookup.fetch',side_effect=[OSError(),OSError(),('', '',rss)]):
    assert search('Title')[0]=='Bing'
print('PASS private network, credentials, redirects, HTML, fallback')


sample='<a href="https://example.org/shrine" class="sw-Card__titleInner"><h3><b>生石神社</b>の浮石</h3></a><p class="sw-Card__summary">高砂市の<b>石の宝殿</b></p>'
with patch('web_lookup.fetch',return_value=('', '',sample)):
    name, links=search('生石神社')
    assert name=='Yahoo! JAPAN' and links[0]['text']=='高砂市の石の宝殿'
with patch('web_lookup.fetch',side_effect=[OSError(),OSError(),('', '',rss)]):
    try: search('生石神社')
    except LookupFailure: pass
    else: raise AssertionError('unrelated results accepted')
print('PASS Japanese search and unrelated result rejection')

import json
import threading
import web_lookup as web
thread = 'https://www.reddit.com/r/demo/comments/abc123/example/?share=private'
assert web.reddit_id(thread) == 'abc123'
assert not web.reddit_id(thread.replace('reddit.com', 'reddit.com.invalid'))
assert not web.reddit_id(thread.split('?')[0] + 'replyid/')
post = {'id':'abc123', 'title':'Test', 'selftext':'body'*2800, 'author':'sample'}
comments = [{'id':'a','link_id':'t3_abc123','body':'comment'*500},
            {'id':'b','link_id':'t3_other','body':'unrelated'}]
def archived(rows):
    return ('', 'application/json', json.dumps({'data':rows}))
events = []
messages = [dict(role='user', content='要約して')]
with patch('web_lookup.fetch',side_effect=[LookupFailure('403'),(thread,'text/html','<title>Reddit</title>'),
                                         archived([post]),archived(comments)]) as read:
    web.enrich(messages,[thread],events.append)
    assert all('private' not in call.args[0] for call in read.call_args_list[2:])
    assert 'コメント1件' in events[-1]['web']['sources'][0]['scope']
    assert 'comment'*500 in messages[-1]['content'] and 'unrelated' not in messages[-1]['content']
    assert 'bodybody' not in str(events)
hits = [dict(url=thread,title='Target',text='snippet'),dict(url=thread.replace('abc123','xyz789'),title='Other',text='bad')]
with patch('web_lookup.fetch',side_effect=OSError()),patch('web_lookup.search',return_value=('Example',hits)) as search_mock:
    sources=web.lookup(thread)[1]
    assert len(sources)==1 and '抜粋' in sources[0]['scope']
    search_mock.assert_called_once_with('site:reddit.com "abc123"')
cancel = threading.Event()
with patch('web_lookup.fetch',side_effect=OSError()) as read:
    web.enrich(messages,[thread],lambda e:cancel.set(),cancel)
    assert read.call_count<=1
print('PASS Reddit archive, ID filtering, progress, snippets, cancellation')

direct = dict(title='公開記事',url='https://example.org/a?secret=private',text='text'*2500)
hits = [direct,dict(title='追加資料',url='https://example.org/b',text='excerpt')]
for failed in (False,True):
    events=[]
    messages=[dict(role='user',content='まとめて')]
    with patch('web_lookup.page',return_value=direct.copy()),patch('web_lookup.search',return_value=('Example',hits),side_effect=LookupFailure('offline') if failed else None) as searched:
        web.enrich(messages,dict(urls=[direct['url']],search=True),events.append)
        searched.assert_called_once_with('公開記事')
        report=events[-1]['web']
        assert report['combined']!=failed and len(report['sources'])==(1 if failed else 2)
        assert direct['text'] in messages[-1]['content']
        assert ('excerpt' in messages[-1]['content'])!=failed
print('PASS combined URL and Web search, deduplication and partial failure')

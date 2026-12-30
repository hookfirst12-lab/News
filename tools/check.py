#!/usr/bin/env python3
"""하루치 뉴스 파일이 앱에서 열리는 모양인지 검사하고, 이상이 없으면 날짜 목록(data/index.json)과 단어장(data/words.json), 한 줄 요약 목록(data/lines.json)을 새로 만든다.
쓰는 법: python3 tools/check.py 2026-12-29"""
import json, re, sys
from datetime import date
from difflib import SequenceMatcher
from pathlib import Path
from urllib.parse import urlparse

DATA = Path(__file__).resolve().parent.parent / 'data'
PRESS = json.loads(Path(__file__).with_name('press.json').read_text('utf-8'))
bad = []
tips = []  # 고치지 않아도 통과하지만 한 번 더 살펴볼 것


def press(url):
    """기사 주소로 언론사를 찾음: (이름, 영문인지). 목록에 없으면 None"""
    host = (urlparse(url).hostname or '').lower()
    for group in ('국내', '해외'):
        for site, name in PRESS[group].items():
            if host == site or host.endswith('.' + site):
                return name, (group == '해외' and '/korean' not in url) or host.startswith(('en.', 'english.')) or '/en/' in url
    for site in PRESS['공식']:
        if host == site or host.endswith('.' + site):
            return None, not site.endswith('.kr')
    return None


def need(ok, msg):
    if not ok:
        bad.append(msg)


def abroad(url):
    host = (urlparse(url).hostname or '').lower()
    return any(host == site or host.endswith('.' + site) for site in PRESS['해외'])


def text(v, name, most):
    need(isinstance(v, str) and v.strip(), f'{name}: 비어 있음')
    if isinstance(v, str):
        need(len(v) <= most, f'{name}: {len(v)}자, {most}자 이하로')
        need(not re.search(r'<[a-zA-Z/]|\*\*|\]\(', v), f'{name}: HTML이나 마크다운 기호가 들어 있음')


def check(day):
    n = json.loads((DATA / f'{day}.json').read_text('utf-8'))
    need(set(n) <= {'date', 'made', 'brief', 'market', 'moves', 'big', 'week', 'items', 'schedule', 'word', 'note'}, '모르는 항목이 있음')
    need(n.get('date') == day, 'date가 파일 이름과 다름')
    need(re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d\+09:00', n.get('made', '')), 'made는 2026-12-30T06:55+09:00 꼴')
    need(set(n.get('brief', {})) == {'line', 'back', 'ahead'}, 'brief에는 line, back, ahead가 있어야 함')
    for k, most in (('line', 45), ('back', 85), ('ahead', 85)):
        text(n.get('brief', {}).get(k), f'brief {k}', most)
    need(4 <= len(n.get('market', [])) <= 10, 'market은 4~10개')
    for m in n.get('market', []):
        for k in ('name', 'value', 'change', 'at'):
            text(m.get(k), f'market {k}', 20)
        d, c = m.get('dir'), str(m.get('change'))
        need(re.fullmatch(r'[+-][\d,.]*[1-9][\d,.]*(%p|%|원|달러)|0(\.0+)?(%p|%|원|달러)|휴장', c),
             f"{m.get('name')} change '{c}': 말로 쓰지 말고 +1.93%, -5.5원, 0.00%p, 휴장 꼴로. 국채 금리는 %p로 소수 둘째 자리까지, 0.005%p보다 작게 움직였으면 0.00%p와 dir 0")
        need(d in (1, 0, -1), f"{m.get('name')}: dir은 1, 0, -1")
        need(not (c.startswith('+') and d != 1) and not (c.startswith('-') and d != -1), f"{m.get('name')}: 부호와 dir이 다름")
    need([x[0] for x in n.get('moves', [])] == ['국내', '미국'], 'moves는 국내, 미국 순서로 2개')
    for x in n.get('moves', []):
        text(x[1], f'moves {x[0]}', 130)
        need('(' not in x[1], f'moves {x[0]}: 괄호 설명 빼기 (순매도, 순매수 같은 시장 용어는 그대로)')
    items = n.get('items', [])
    sunday = date.fromisoformat(day).weekday() == 6
    need((3 if sunday else 5) <= len(items) <= 14, f"items는 {3 if sunday else 5}~14개")
    need(('week' in n) == sunday, 'week(이번 주 정리)는 일요일에만, 일요일에는 꼭 넣기')
    if sunday:
        need(isinstance(n.get('week'), list) and 3 <= len(n['week']) <= 5, 'week는 3~5개')
        for x in n.get('week') or []:
            need(set(x) == {'title', 'start', 'now', 'next'}, 'week 항목은 title, start, now, next')
            for a, most in (('title', 42), ('start', 110), ('now', 110), ('next', 90)):
                text(x.get(a), f"week {x.get('title')} {a}", most)
    need(n.get('big') in (3, 4, 5), 'big은 3, 4, 5 중 하나')
    cats = {x.get('cat') for x in items}
    need(cats <= {'경제', '해외', '사회'} and (sunday or len(cats) == 3), 'cat은 경제, 해외, 사회 중 하나. 일요일이 아니면 셋이 모두 있어야 함')
    need(len({x.get('title') for x in items}) == len(items), '같은 제목이 두 번 있음')
    # 지난 브리핑의 글을 새 뉴스처럼 다시 싣지 않도록 최근 7일치와 견줌
    past = [(p.stem, y) for p in sorted(DATA.glob('????-??-??.json')) if p.stem < day for y in json.loads(p.read_text('utf-8'))['items']]
    since = sorted({d for d, _ in past})[-7:]
    for x in items:
        t = x.get('title', '?')
        for d, y in past:
            if d in since and (t == y['title'] or SequenceMatcher(None, str(x.get('body')), y['body'], autojunk=False).ratio() > .6):
                need(False, f"{t}: {d} 브리핑의 '{y['title']}'와 거의 같음. 그 뒤 새로 나온 내용이 없으면 이 소식을 빼고 다른 새 소식을 싣기. 있으면 오늘 기사를 다시 찾아 읽고, 달라진 점을 중심으로 제목부터 새로 쓰기")
                break
        need(set(x) <= {'cat', 'title', 'short', 'body', 'market', 'why', 'sources'}, f'{t}: 모르는 항목이 있음')
        text(x.get('title'), 'title', 42)
        text(x.get('short'), f'{t} short', 45)
        text(x.get('body'), f'{t} body', 330)
        text(x.get('why'), f'{t} why', 130)
        if 'market' in x:
            text(x['market'], f'{t} market', 260)
        need(1 <= len(x.get('sources', [])) <= 4, f'{t}: sources는 1~4개')
        for s in x.get('sources', []):
            text(s.get('name'), f'{t} 출처 이름', 30)
            hit = press(str(s.get('url')))
            need(re.match(r'https?://', str(s.get('url'))) and hit, f"{t}: '{s.get('name')}'({s.get('url')})는 tools/press.json 목록에 없는 곳. 목록에 있는 언론사 기사를 찾아 읽고 바꾸거나 이 출처를 빼기. 목록에서 하나도 못 찾으면 이 소식을 빼기")
            if hit:
                s['name'] = hit[0] or s['name']  # 이름을 통일하고, 영문 기사면 앱에 '영문'이라고 표시
                s.pop('en', None)
                if hit[1]:
                    s['en'] = True
    for x in items:
        if x.get('cat') == '해외':
            need(any(abroad(str(o.get('url'))) for o in x.get('sources', [])), f"{x.get('title')}: 해외 소식에는 해외 언론사 기사가 하나 이상 있어야 함. 영어로 다시 검색해 읽고 붙이기. 검색어를 바꿔 두 번 찾아도 없으면 외국 기사가 있는 다른 해외 소식으로 바꾸기")
    top = items[:n.get('big') or 0]
    if sum(x.get('cat') == '해외' for x in top) * 2 > len(top):
        tips.append('빅뉴스에 해외 소식이 절반을 넘음. 경제와 사회에서 더 중요한 소식을 앞으로 옮겨 국내 소식이 절반은 되게 하기. 세계적으로 아주 큰 일이 겹친 날만 그대로 두기')
    for x in top:
        if len({o.get('name') for o in x.get('sources', [])}) < 2:
            tips.append(f"{x.get('title')}: 빅뉴스인데 언론사가 한 곳뿐. 한 번 더 찾아보고, 없으면 그대로 두기")
    need(isinstance(n.get('schedule'), list) and len(n['schedule']) <= 5, 'schedule은 0~5개 (없으면 빈 목록)')
    for x in n.get('schedule', []):
        need(len(x) == 2, 'schedule은 [언제, 무엇]')
        need(re.fullmatch(r'\d{1,2}\.\d{1,2}\.( \d\d:\d\d)?', x[0]), f"schedule '{x[0]}': 12.30. 또는 12.30. 08:00 꼴로")
        text(x[1], 'schedule 무엇', 40)
        need(not re.search(r'[요다]\.?$', x[1]), f"schedule '{x[1]}': 문장 말고 단어로 끝내기")
    w = n.get('word', {})
    need(set(w) == {'term', 'mean', 'now'}, 'word에는 term, mean, now가 있어야 함')
    for k, most in (('term', 20), ('mean', 110), ('now', 80)):
        text(w.get(k), f'word {k}', most)
    old = [json.loads(p.read_text('utf-8')).get('word', {}).get('term') for p in sorted(DATA.glob('????-??-??.json')) if p.stem < day][-60:]
    need(w.get('term') not in old, f"word: '{w.get('term')}'은 최근에 나온 단어. 다른 단어로")
    if n.get('note'):
        text(n['note'], 'note', 160)
    return n


if __name__ == '__main__':
    day = sys.argv[1]
    date.fromisoformat(day)
    try:
        news = check(day)
    except Exception as e:  # 모양이 크게 어긋나도 무엇이 문제인지 알려줌
        bad.append(f'읽을 수 없음: {type(e).__name__} {e}')
    if bad:
        print('고칠 것:\n- ' + '\n- '.join(bad))
        sys.exit(1)
    (DATA / f'{day}.json').write_text(json.dumps(news, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    days = sorted((p.stem for p in DATA.glob('????-??-??.json')), reverse=True)
    (DATA / 'index.json').write_text(json.dumps(days) + '\n', 'utf-8')
    words = []  # 단어장: 날짜 파일에 있는 경제 단어를 최근 것부터 모음
    for d in days:
        w = json.loads((DATA / f'{d}.json').read_text('utf-8')).get('word')
        if w:
            words.append({'date': d, **w})
    lines = {}  # 지난 브리핑 목록에 보여줄 그날의 한 줄 요약
    for d in days:
        n = json.loads((DATA / f'{d}.json').read_text('utf-8'))
        lines[d] = n['brief']['line']
    (DATA / 'lines.json').write_text(json.dumps(lines, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    (DATA / 'words.json').write_text(json.dumps(words, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    if tips:
        print('한 번 더 볼 것:\n- ' + '\n- '.join(tips))
    print(f'좋아요. 브리핑 {len(days)}일치')

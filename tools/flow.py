#!/usr/bin/env python3
"""'흐름' 탭 파일(data/flow-날짜.json)이 앱에서 열리는 모양인지 검사하고, 이상이 없으면 날짜 목록(data/flows.json)을 새로 만든다.
쓰는 법: python3 tools/flow.py 2027-01-03

top(맨 위 종합 카드, 각 100자 이하)은 네 기간을 이어서 본 결론이다. 네 칸의 line을 되풀이하지 않는다.
- now(지금): 길게 본 방향과 요즘 달라진 점.
- ahead(전망): 정부, 한국은행, 연준, IMF 같은 기관의 전망. 누가 말했는지 밝히고, 직접 예측하지 않는다.
- key(갈림길): 방향을 가를 지표나 발표 한두 가지와, 그게 어떻게 되면 어떻게 달라질 수 있는지. 단정하지 않고 '~할 수 있어요'로 쓴다.
매번 새로 나온 발표에 맞춰 고쳐 쓰고, 여기 쓴 숫자의 근거 기사는 네 칸의 sources 어딘가에 있어야 한다. 주가나 환율이 얼마가 된다고 쓰거나 투자를 권하지 않는다."""
import json, re, sys
from datetime import date
import check as c

SPAN = {'week': (4, 10), 'month': (26, 36), 'half': (170, 195), 'year': (355, 380)}
NAMES = ['코스피', '코스닥', 'S&P 500', '나스닥', '원/달러', '브렌트유', '한국 기준금리', '미국 기준금리']


def look(day):
    n = json.loads((c.DATA / f'flow-{day}.json').read_text('utf-8'))
    c.need(set(n) == {'date', 'made', 'top', *SPAN}, 'date, made, top, week, month, half, year가 있어야 함')
    c.need(set(n.get('top', {})) == {'now', 'ahead', 'key'}, 'top에는 now, ahead, key가 있어야 함. 쓰는 법은 tools/flow.py 맨 위에 있음')
    for k in ('now', 'ahead', 'key'):
        c.text(n.get('top', {}).get(k), f'top {k}', 100)
    c.need(n.get('date') == day, 'date가 파일 이름과 다름')
    for k, (lo, hi) in SPAN.items():
        p = n.get(k, {})
        c.need(set(p) == {'from', 'to', 'line', 'nums', 'flows', 'next', 'sources'} | ({'stories'} if k == 'week' else set()), f'{k}: 항목이 다름')
        gap = (date.fromisoformat(p['to']) - date.fromisoformat(p['from'])).days
        c.need(lo <= gap <= hi and p['to'] <= day, f'{k}: from과 to 사이가 {gap}일. {lo}~{hi}일이어야 함')
        c.text(p.get('line'), f'{k} line', 45)
        c.text(p.get('next'), f'{k} next', 130)
        got = [x[0] for x in p.get('nums', [])]
        c.need(len(got) >= 6 and got == [x for x in NAMES if x in got], f'{k} nums: {NAMES} 순서로. 확인 못 한 것만 빼기')
        for name, a, b in p.get('nums', []):
            unit = '원' if name == '원/달러' else '달러' if name == '브렌트유' else '%' if '금리' in name else ''
            for v in (a, b):
                c.need(re.fullmatch(r'[\d,]+(\.\d+)?' + unit, v), f"{k} {name} '{v}': 숫자 뒤에 '{unit}'만")
        c.need([x[0] for x in p.get('flows', [])] == ['물가·금리', '경기·일자리', '증시·환율'], f'{k} flows: 물가·금리, 경기·일자리, 증시·환율 순서로')
        for name, way, t in p.get('flows', []):
            c.text(way, f'{k} {name} 상태', 8)
            c.text(t, f'{k} {name} 설명', 130)
        c.need(1 <= len(p.get('sources', [])) <= 6, f'{k} sources는 1~6개')
        for s in p.get('sources', []):
            hit = c.press(str(s.get('url')))
            c.need(re.match(r'https?://', str(s.get('url'))) and hit, f"{k}: {s.get('url')}는 tools/press.json 목록에 없는 곳")
            if hit:
                s['name'] = hit[0] or s['name']
                s.pop('en', None)
                if hit[1]:
                    s['en'] = True
    c.need(3 <= len(n['week'].get('stories', [])) <= 5, 'week stories는 3~5개')
    for x in n['week'].get('stories', []):
        c.need(set(x) == {'title', 'start', 'now', 'next'}, 'stories 항목은 title, start, now, next')
        for a, most in (('title', 42), ('start', 110), ('now', 110), ('next', 90)):
            c.text(x.get(a), f"stories {x.get('title')} {a}", most)
    # 같은 날의 값은 네 칸에서 모두 같아야 함
    for name in NAMES:
        c.need(len({x[2] for k in SPAN for x in n[k]['nums'] if x[0] == name}) <= 1, f'{name}: 지금 값이 칸마다 다름')
    return n


if __name__ == '__main__':
    day = sys.argv[1]
    try:
        flow = look(day)
    except Exception as e:
        c.bad.append(f'읽을 수 없음: {type(e).__name__} {e}')
    if c.bad:
        print('고칠 것:\n- ' + '\n- '.join(c.bad))
        sys.exit(1)
    (c.DATA / f'flow-{day}.json').write_text(json.dumps(flow, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    days = sorted((p.stem[5:] for p in c.DATA.glob('flow-????-??-??.json')), reverse=True)
    (c.DATA / 'flows.json').write_text(json.dumps(days) + '\n', 'utf-8')
    for k in SPAN:  # 앱에 보일 변화. 언론에 나온 등락률과 맞는지 눈으로 확인
        print(k, flow[k]['from'], '→', flow[k]['to'], ' / '.join(
            f"{a} {float(re.sub(r'[^0-9.]', '', z)) - float(re.sub(r'[^0-9.]', '', y)):+.2f}{'%p' if '금리' in a else '원'}" if a == '원/달러' or '금리' in a
            else f"{a} {(float(re.sub(r'[^0-9.]', '', z)) / float(re.sub(r'[^0-9.]', '', y)) - 1) * 100:+.1f}%" for a, y, z in flow[k]['nums']))
    print('한 번 더 볼 것: top은 지난번 글을 그대로 두지 말고 새 발표에 맞게 고쳤는지. 쓰는 법은 tools/flow.py 맨 위에 있음')
    print('좋아요.')

'use strict';
// 앱은 그대로 두고, 매일 바뀌는 뉴스는 data 폴더의 날짜 파일 하나에서 읽어 옴
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const DEMO = window.RECONOMY_DEMO; // 시험판에서만 들어 있음
const mem = {
  get(k, d) { try { const v = localStorage.getItem('reconomy-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('reconomy-' + k, JSON.stringify(v)); } catch { /* 저장이 막혀 있어도 읽는 데는 지장 없음 */ } },
};
const load = async f => { if (DEMO) return DEMO[f]; const r = await fetch('data/' + f + '.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(f); return r.json(); };

// 한국 시간으로 본 오늘
const korea = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const dayName = d => { const [y, m, n] = d.split('-').map(Number); return `${m}월 ${n}일 ${'일월화수목금토'[new Date(y, m - 1, n).getDay()]}요일`; };
const starSvg = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/></svg>';
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';

let news, days = [], flow = null, span = 'week', tab = mem.get('first', '빅뉴스'), more = false, stars = mem.get('stars', []), seen = new Set(mem.get('seen', [])), queue = [], at = 0, from = null;
const keyOf = x => x.date + ' ' + x.title;
const isStar = x => stars.some(s => keyOf(s) === keyOf(x));
function toggleStar(x) { stars = isStar(x) ? stars.filter(s => keyOf(s) !== keyOf(x)) : [x, ...stars]; mem.set('stars', stars); drawList(); }
function paintStar(b, x) { b.innerHTML = starSvg; b.classList.toggle('starred', isStar(x)); b.setAttribute('aria-pressed', isStar(x)); }

// 가운뎃점(·)에서 줄이 어색하게 나뉘지 않도록 붙여 둠
const neat = t => t.replace(/(\S)·(?=\S)/g, '$1\u2060·\u2060').replace(/([%°”’)\]])(?=[가-힣])/g, '$1\u2060').replace(/(\d[만억조천]*) (?=[원명개])/g, '$1\u00a0'); // '5%로'도 나뉘지 않게
// 마지막 줄에 한 글자만 남지 않도록 마지막 낱말을 붙여 둠
const tail = t => t.replace(/\S+$/, w => w.length > 12 ? w : [...w].join('\u2060'));
// 줄은 끝까지 채우되, 짧은 마지막 낱말 하나만 다음 줄에 남지 않게 앞 낱말과 붙임
const pair = t => neat(t).replace(/ (\S{1,6})$/, '\u00a0$1');
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const stuck = () => parseFloat(getComputedStyle($('tabs').parentNode).top) || 0; // 탭이 멈춰 서는 높이
// 탭이 위에 붙었을 때만 그 위쪽(시계 부분까지)을 바탕색으로 덮음
const cover = () => { const h = $('tabs').parentNode; h.classList.toggle('stuck', scrollY > 0 && h.getBoundingClientRect().top <= stuck() + 1); };
addEventListener('scroll', cover, { passive: true }); addEventListener('resize', cover);
// 탭을 누르면 화면은 그대로 두고, 이미 아래로 내려와 있을 때만 새 목록의 처음으로
const toList = was => scrollTo(0, Math.min(was, $('list').offsetTop - $('tabs').offsetHeight - stuck()));

// ---------- 시장 숫자: 한 줄로 천천히 흐르고, 손으로 밀 수도 있음 ----------
const rail = { x: 0, one: 0, hold: false, rest: 0, v: 0, last: 0 };
function layRail() {
  const lane = $('rail'), set = () => { const s = el('span', 'lap'); s.append(...news.market.map(m => { const d = el('span'); d.append(el('i', '', m.name), el('b', '', m.value), el('em', 'p' + m.dir, m.change)); return d; })); return s; };
  lane.replaceChildren(set());
  rail.one = lane.firstChild.getBoundingClientRect().width;
  if (rail.one) for (let n = Math.ceil(lane.parentNode.clientWidth / rail.one); n > 0; n--) lane.append(set()); // 끊김 없이 이어지도록 뒤에 더 붙임
}
function rollRail(now) {
  const dt = Math.min(now - rail.last, 60) / 1000; rail.last = now;
  if (rail.one && !rail.hold && $('mv').hidden && $('read').hidden) {
    if (Math.abs(rail.v) > 20) { rail.x -= rail.v * dt; rail.v *= Math.exp(-4 * dt); rail.rest = now + 1200; } // 밀었을 때 미끄러지는 느낌
    else if (now > rail.rest && look.roll && !calm.matches) rail.x += 30 * dt;
  }
  if (rail.one) { rail.x = (rail.x % rail.one + rail.one) % rail.one; $('rail').style.transform = `translate3d(${-rail.x}px,0,0)`; }
  requestAnimationFrame(rollRail);
}
{
  const b = $('mk'); let from = null, dragged = false;
  b.onpointerdown = e => { from = { x: e.clientX, at: rail.x, px: e.clientX, t: e.timeStamp }; dragged = false; rail.hold = true; rail.v = 0; };
  b.onpointermove = e => {
    if (!from || !$('mv').hidden) return;
    const dx = e.clientX - from.x;
    if (!dragged && Math.abs(dx) > 6) { dragged = true; b.setPointerCapture(e.pointerId); }
    if (!dragged) return;
    rail.x = from.at - dx;
    const dt = e.timeStamp - from.t; if (dt > 0) rail.v = (e.clientX - from.px) / dt * 1000;
    from.px = e.clientX; from.t = e.timeStamp;
  };
  const end = e => { if (!from) return; if (e.timeStamp - from.t > 80) rail.v = 0; from = null; rail.hold = false; rail.rest = performance.now() + 1200; };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  b.onclick = () => { if (dragged) { dragged = false; return; } const open = $('mv').hidden; $('mv').hidden = !open; b.setAttribute('aria-expanded', open); };
}
addEventListener('resize', () => { if (news) layRail(); });

const sumAt = () => Math.round($('sum').scrollLeft / ($('sum').clientWidth || 1));
function sumPage() { $('sumN').textContent = `${sumAt() + 1}/${$('sum').children.length}`; $('sumN').setAttribute('aria-label', sumAt() ? '요약으로 돌아가기' : '오늘의 경제 단어 보기'); }
$('sum').addEventListener('scroll', sumPage, { passive: true });
$('sumN').onclick = () => $('sum').scrollTo({ left: sumAt() ? 0 : $('sum').clientWidth, behavior: calm.matches ? 'auto' : 'smooth' });

// '29일 마감' → '12.29. Close' (브리핑 날짜보다 큰 날이면 지난달)
const when = t => t.replace(/^(\d+)일\s*/, (_, d) => { const [, m, n] = news.date.split('-').map(Number); return `${+d > n ? m === 1 ? 12 : m - 1 : m}.${d}. `; }).replace('마감', 'Close').trim();

const isSun = d => new Date(d + 'T00:00Z').getUTCDay() === 0;
function draw() {
  $('day').textContent = dayName(news.date);
  const b = news.brief || { line: news.summary.join(' ') }; // 예전 모양으로 저장된 날도 읽을 수 있게
  // 옆으로 밀면 두 번째 장에 오늘의 경제 단어
  const one = el('div', 'slide'), slides = [one], w = news.word;
  // 이름표는 두 장 모두 같은 자리, 내용은 남는 공간의 가운데
  const fill = (page, name, ...body) => { const mid = el('div', 'mid'); mid.append(...body); page.append(el('h3', '', name), mid); };
  fill(one, isSun(news.date) ? 'This week' : 'Bottom line', el('p', 'line', pair(b.line)), ...[['Look back', b.back], ['Think ahead', b.ahead]].filter(x => x[1]).map(([h, t]) => { const p = el('p'); p.append(el('b', '', h), tail(t)); return p; }));
  if (isSun(news.date)) { const go = el('button', 'all goWeek', '이번 주 자세히 보기'); go.onclick = () => { if (!flow) return; tab = '흐름'; span = 'week'; drawList(); toList(1e9); }; one.append(go); }
  if (w) { const two = el('div', 'slide'), all = el('button', 'all', '단어장 보기'); all.onclick = () => openBox('단어장'); fill(two, 'Word of the day', el('p', 'line', w.term), el('p', '', tail(w.mean)), el('p', '', tail(w.now))); two.append(all); slides.push(two); }
  $('sum').replaceChildren(...slides); $('sum').scrollLeft = 0; $('sumN').hidden = slides.length < 2; sumPage();
  layRail(); rail.x = 0; rail.v = 0; rail.rest = performance.now() + 1800;
  $('mk').setAttribute('aria-label', 'Markets. 눌러서 전체 지수와 움직인 이유 보기');
  const grid = el('dl'); grid.append(...news.market.map(m => { const d = el('div'), v = el('dd'); v.append(el('b', '', m.value), el('em', 'p' + m.dir, m.change)); const n = el('dt', '', m.name); n.append(el('small', '', when(m.at))); d.append(n, v); return d; }));
  $('mv').replaceChildren(...(isSun(news.date) ? [el('p', '', '한 주 동안 얼마나 변했는지 보여줘요.')] : []), grid, el('h3', '', '왜 움직였나요?'), ...news.moves.map(([w, t]) => { const p = el('p'); p.append(el('b', '', w), tail(t)); return p; }));
  const stale = !DEMO && news.date !== korea() && news.date === days[0];
  $('late').hidden = !stale;
  $('late').textContent = stale ? `오늘 브리핑이 아직 올라오지 않았어요. ${dayName(news.date)} 브리핑을 보여드릴게요.` : '';
  $('foot').textContent = 'Summarized by AI from multiple news sources.';
  drawList(); getFlow();
}
// 흐름: 보고 있는 날짜까지 나온 것 중 가장 최근 것
async function getFlow() {
  const of = news;
  try { const d = (await load('flows')).find(x => x <= of.date), got = d ? flow && flow.date === d ? flow : await load('flow-' + d) : null; if (news === of && got !== flow) { flow = got; drawList(); } }
  catch { /* 못 받으면 탭을 안 보여줌 */ }
}
function drawList() {
  if (tab === '흐름' && !flow) tab = look.first;
  $('tabs').replaceChildren(...['빅뉴스', '경제', '해외', '사회', ...(news.schedule.length ? ['일정'] : []), ...(flow ? ['흐름'] : [])].map(t => { const b = el('button', t === tab ? 'on' : '', t); b.setAttribute('aria-pressed', t === tab); b.onclick = () => { const was = scrollY; tab = t; more = false; drawList(); toList(was); }; return b; }));
  const all = news.items.map(x => ({ ...x, date: news.date })), big = Math.min(news.big || 4, all.length), home = tab === '빅뉴스';
  const list = home ? all.slice(0, more ? all.length : big) : all.filter(x => x.cat === tab); // 앞에서부터 중요한 순서
  const out = tab === '일정' || tab === '흐름' ? [] : list.map((x, i) => card(x, list, i, home ? all.slice(list.length) : []));
  if (home && list.length < all.length) { const m = el('button', 'more', `다른 뉴스 ${all.length - list.length}개 더 보기`); m.onclick = () => { more = true; drawList(); }; out.push(m); }
  if (tab === '일정') out.push(plan());
  if (tab === '흐름') out.push(trend());
  $('list').replaceChildren(...out);
  $('list').style.minHeight = home ? '' : `calc(100dvh - ${$('tabs').offsetHeight + $('foot').offsetHeight + stuck() + 60}px)`; // 소식이 적은 칸도 위까지 올라오게
}
// 주요 일정: 같은 날끼리 묶어서 날짜는 위에 한 번, 시각은 오른쪽 끝에
function plan() {
  const box = el('section', 'plan'), [y, m] = news.date.split('-').map(Number), tomorrow = new Date(Date.parse(korea()) + 864e5).toISOString().slice(0, 10);
  box.append(el('h3', '', '주요 일정'));
  let last = '', day;
  for (const [t, what] of news.schedule) {
    const [, mo, d, time] = /^(\d+)\.(\d+)\.\s*(.*)$/.exec(t) || [, 0, 0, t], key = `${+mo < m ? y + 1 : y}-${String(mo).padStart(2, 0)}-${String(d).padStart(2, 0)}`;
    if (key !== last) {
      day = el('div', 'day'); last = key;
      if (+mo) { const h = el('h4', '', dayName(key)), near = key === korea() ? '오늘' : key === tomorrow ? '내일' : ''; if (near) h.append(el('em', '', near)); day.append(h); }
      box.append(day);
    }
    const p = el('p', '', what); if (time) p.append(el('time', '', time)); day.append(p);
  }
  return box;
}
// 흐름: 기간을 고르면 한 줄 결론, 숫자 변화, 분야별 방향, 앞으로 볼 것
const numOf = t => +t.replace(/[^\d.]/g, '');
function moved(name, a, b) {
  const x = numOf(a), y = numOf(b), rate = name.includes('금리'), v = +(name === '원/달러' ? y - x : rate ? y - x : (y / x - 1) * 100).toFixed(rate ? 2 : 1);
  return el('em', 'p' + Math.sign(v), v ? (v > 0 ? '+' : '-') + Math.abs(v).toFixed(rate ? 2 : 1) + (name === '원/달러' ? '원' : rate ? '%p' : '%') : '그대로');
}
function trend() {
  const box = el('div', 'flow'), p = flow[span], dot = d => d.replaceAll('-', '.').replace(/\.0/g, '.').slice(2) + '.';
  const seg = el('div', 'seg');
  seg.append(...[['week', '주간'], ['month', '월간'], ['half', '반년'], ['year', '연간']].map(([k, t]) => { const b = el('button', k === span ? 'on' : '', t); b.setAttribute('aria-pressed', k === span); b.onclick = () => { const was = scrollY; span = k; drawList(); toList(was); }; return b; }));
  const part = (name, ...body) => { const s = el('section', 'plan'); s.append(el('h3', '', name), ...body); return s; };
  const top = part(`${dot(p.from)} ~ ${dot(p.to)}`, el('p', 'big', pair(p.line)));
  const nums = el('dl'); nums.append(...p.nums.map(([n, a, b]) => { const d = el('div'), v = el('dd'); v.append(el('small', '', a === b ? b : `${a} → ${b}`), moved(n, a, b)); d.append(el('dt', '', n), v); return d; }));
  const ways = p.flows.map(([n, w, t]) => { const d = el('div', 'way'), h = el('h4', '', n); h.append(el('em', '', w)); d.append(h, el('p', '', tail(t))); return d; });
  const src = el('p', 'refs'); src.append('참고한 기사 ');
  p.sources.forEach((o, i) => { const u = safeUrl(o.url); if (!u) return; const a = el('a', '', o.name); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; src.append(i ? ', ' : '', a, o.en ? ' (영문)' : ''); });
  const tales = (p.stories || []).map(x => { const d = el('section', 'wk'); d.append(el('h4', '', pair(x.title)), ...[['시작', x.start], ['지금', x.now], ['앞으로', x.next]].map(([h, t]) => { const q = el('p'); q.append(el('b', '', h), tail(t)); return q; })); return d; });
  if (flow.top) {
    const all = el('section', 'sum whole');
    all.append(el('h3', '', 'Big picture'), ...[['지금', flow.top.now], ['전망', flow.top.ahead], ['갈림길', flow.top.key]].map(([h, t]) => { const q = el('p'); q.append(el('b', '', h), tail(t)); return q; }));
    box.append(all);
  }
  box.append(seg, top, part('방향', ...ways), part('숫자로 보면', nums), ...(tales.length ? [part('이번 주 큰 뉴스', ...tales)] : []), part('앞으로 볼 것', el('p', 'say', tail(p.next))), src);
  return box;
}
function card(x, list, i, rest) {
  const c = el('div', 'card' + (seen.has(keyOf(x)) ? ' read' : '')), b = el('button');
  b.append(el('span', 'cat c' + x.cat, x.cat), el('h3', '', pair(x.title)), el('p', '', pair(x.short || x.why)));
  b.onclick = () => openRead(list, i, rest);
  c.append(b);
  return c;
}

// ---------- 자세히 보기: 옆으로 밀면 다음 소식 ----------
function pageOf(x) {
  const p = el('article', 'page'), d = el('div'), part = (h, t) => t && d.append(el('h3', '', h), el('p', '', tail(t)));
  d.append(el('span', 'cat c' + x.cat, x.cat), el('h2', '', neat(x.title)));
  part('무슨 일인가요?', x.body); part('시장 영향은요?', x.market);
  const w = el('div', 'why'); w.append(el('h3', '', '왜 중요한가요?'), el('p', '', tail(x.why))); d.append(w);
  const s = el('div', 'src');
  const link = (u, t) => { const a = el('a', '', t); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
  s.append(...(x.sources || []).map(o => {
    const u = safeUrl(o.url), box = el('span', 'src1');
    if (!u) { box.textContent = o.name; return box; }
    box.append(link(u, o.name));
    if (o.en) box.firstChild.append(el('small', '', '영문'));
    return box;
  }));
  if (s.children.length) d.append(el('h3', 'srcT', '기사 원문'), s);
  p.append(d); return p;
}
let later = []; // 빅뉴스를 다 읽은 뒤 이어서 볼 나머지 뉴스
function openRead(list, i, rest = []) {
  queue = list; later = rest; at = -1; from = scrollY;
  $('bar').replaceChildren(...list.map(() => el('i')));
  $('pages').replaceChildren(...list.map(pageOf));
  $('read').hidden = false;
  document.body.style.overflow = 'hidden';
  $('pages').style.scrollBehavior = 'auto';
  $('pages').scrollLeft = i * $('pages').clientWidth;
  turned(i);
  $('pages').focus({ preventScroll: true });
}
function turned(i) {
  if (i === at || !queue[i]) return;
  at = i;
  const x = queue[i];
  [...$('bar').children].forEach((b, k) => b.classList.toggle('on', k <= i));
  $('at').textContent = `${i + 1} / ${queue.length}`;
  paintStar($('rStar'), x);
  $('prev').style.visibility = i ? '' : 'hidden';
  $('next').textContent = i === queue.length - 1 ? '다 읽었어요' : '다음';
  $('rest').hidden = !(later.length && i === queue.length - 1); $('next').classList.toggle('soft', !$('rest').hidden);
  seen.add(keyOf(x)); mem.set('seen', [...seen].slice(-600));
}
const go = i => { if (i >= queue.length) return closeRead(); if (i < 0) return; $('pages').children[i].scrollTop = 0; $('pages').scrollTo({ left: i * $('pages').clientWidth, behavior: calm.matches ? 'auto' : 'smooth' }); };
function closeRead() { $('read').hidden = true; document.body.style.overflow = ''; drawList(); scrollTo(0, from); }
$('pages').addEventListener('scroll', () => { const w = $('pages').clientWidth; if (w && !$('read').hidden) turned(Math.round($('pages').scrollLeft / w)); }, { passive: true });
addEventListener('resize', () => { if (!$('read').hidden) $('pages').scrollLeft = at * $('pages').clientWidth; });
$('rest').onclick = () => {
  const k = at;
  queue = [...queue, ...later]; $('pages').append(...later.map(pageOf)); $('bar').append(...later.map(() => el('i'))); later = [];
  at = -1; turned(k); go(k + 1);
};
$('next').onclick = () => go(at + 1);
$('prev').onclick = () => go(at - 1);
$('rClose').onclick = closeRead;
$('rShare').onclick = async () => {
  const x = queue[at], url = safeUrl((x.sources.find(o => !o.en) || x.sources[0] || {}).url) || '', text = `${x.title}\n${x.short || x.why}`;
  try { if (navigator.share) await navigator.share(url ? { text, url } : { text }); else { await navigator.clipboard.writeText(`${text}\n${url}`); $('at').textContent = '복사했어요'; } } catch { /* 보내기를 그만둔 경우 */ }
};
$('rStar').onclick = () => { toggleStar(queue[at]); paintStar($('rStar'), queue[at]); };
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!$('sheet').hidden) $('sheet').hidden = true; else if (!$('read').hidden) closeRead(); }
  if ($('read').hidden || !$('sheet').hidden) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); if (at < queue.length - 1) go(at + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
});

// ---------- 아래에서 올라오는 창: 별표, 지난 브리핑, 보기 설정 ----------
function sheet(title, ...body) { $('shB').className = ''; $('shT').textContent = title; $('shB').replaceChildren(...body); $('sheet').hidden = false; $('shX').focus({ preventScroll: true }); }
$('shX').onclick = () => { $('sheet').hidden = true; };
// 창을 아래로 밀면 닫힘 (안의 글이 맨 위까지 올라와 있을 때만)
{
  const box = $('sheet').firstElementChild; let y0 = null, dy = 0, t0 = 0;
  const back = () => { box.style.transition = 'transform .2s'; box.style.transform = ''; };
  box.addEventListener('touchstart', e => { y0 = e.touches.length === 1 && box.scrollTop <= 0 && !/^(TEXTAREA|SELECT)$/.test(e.target.tagName) ? e.touches[0].clientY : null; dy = 0; t0 = e.timeStamp; box.style.transition = ''; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 && !box.style.transform) { if (dy < -6) y0 = null; return; }
    if (e.cancelable) e.preventDefault();
    box.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  box.addEventListener('touchend', e => {
    if (y0 === null) return;
    y0 = null;
    if (dy > 110 || (dy > 40 && dy / (e.timeStamp - t0) > .5)) { $('sheet').hidden = true; box.style.transition = box.style.transform = ''; } else back();
  });
  box.addEventListener('touchcancel', () => { y0 = null; back(); });
}
$('sheet').onclick = e => { if (e.target === $('sheet')) $('sheet').hidden = true; };
const row = (t, s, act) => { const b = el('button', 'ln', t); b.append(el('small', '', s)); b.onclick = () => { $('sheet').hidden = true; act(); }; return b; };
// 보관함: 별표한 뉴스, 지난 브리핑, 단어장을 한곳에서
const starList = () => stars.length ? stars.map((x, i) => row(x.title, `${dayName(x.date)} · ${x.cat}`, () => openRead(stars, i))) : [el('p', 'none', '뉴스를 열고 별표를 누르면 여기에 모여요')];
const dayList = lines => days.map(d => row(`${dayName(d)}${dayName(d).endsWith('일요일') ? ' · 이번 주 정리' : ''}${d === news.date ? ' · 보는 중' : ''}`, lines[d] || '', async () => { try { news = await load(d); tab = look.first; more = false; draw(); scrollTo(0, 0); } catch { sheet('보관함', el('p', 'none', '불러오지 못했어요. 인터넷 연결을 확인해주세요.')); } }));
async function openBox(now = '지난 브리핑') {
  const body = el('div', 'boxed'), bar = el('div', 'seg'), names = ['지난 브리핑', '별표', '단어장'];
  let turn = 0;
  const pick = async name => {
    const my = ++turn;
    [...bar.children].forEach(b => { const on = b.textContent === name; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    const parts = name === '별표' ? starList() : name === '단어장' ? await wordList() : dayList(DEMO ? {} : await load('lines').catch(() => ({}))); // 날짜와 그날의 한 줄 요약
    if (my === turn) body.replaceChildren(...parts);
  };
  bar.append(...names.map(t => { const b = el('button', '', t); b.onclick = () => pick(t); return b; }));
  sheet('보관함', bar, body); $('sheet').firstElementChild.scrollTop = 0;
  await pick(now);
}
$('bBox').onclick = () => openBox();
// 단어장: 날마다 나온 경제 단어를 모은 파일(data/words.json)을 읽어 옴
async function wordList() {
  let words;
  try { words = DEMO ? [] : await load('words'); } catch { return [el('p', 'none', '불러오지 못했어요. 인터넷 연결을 확인해주세요.')]; }
  const list = el('div'), find = el('input'); find.type = 'search'; find.placeholder = '단어 찾기'; find.setAttribute('aria-label', '단어 찾기');
  const fill = () => {
    const q = find.value.replace(/\s/g, '').toLowerCase(), hit = words.filter(w => !q || (w.term + w.mean).replace(/\s/g, '').toLowerCase().includes(q));
    list.replaceChildren(...(hit.length ? hit.map(w => { const d = el('div', 'wi'), h = el('h4', '', w.term); h.append(el('small', '', dayName(w.date))); d.append(h, el('p', '', tail(w.mean)), el('p', 'now', tail(w.now))); return d; }) : [el('p', 'none', '찾는 단어가 없어요')]));
  };
  find.oninput = fill; fill();
  return [...(words.length > 5 ? [find] : []), list];
}
const look = { theme: 'light', size: 1, first: '빅뉴스', short: true, roll: true, tone: 'kr' }, night = matchMedia('(prefers-color-scheme:dark)');
for (const k in look) look[k] = mem.get(k, look[k]);
const keep = (k, v) => { mem.set(k, v); look[k] = v; dress(); };
const dress = () => { const dark = look.theme === 'dark' || (look.theme === 'auto' && night.matches); const c = document.documentElement.classList; c.toggle('dark', dark); c.toggle('us', look.tone === 'us'); c.toggle('noshort', !look.short); document.querySelector('meta[name=theme-color]').content = dark ? '#12161d' : '#f3f5f8'; document.documentElement.style.setProperty('--z', look.size); };
night.addEventListener('change', dress);

// ---------- 오늘 날씨: 고른 지역의 위치만 보내서 받아 옴 (Open-Meteo, 가입 없이 무료) ----------
const PLACES = {
  '수도권': [['서울', 37.57, 126.98], ['인천', 37.46, 126.71], ['수원', 37.26, 127.03], ['성남', 37.42, 127.13], ['고양', 37.66, 126.83], ['용인', 37.24, 127.18], ['부천', 37.5, 126.77], ['안산', 37.32, 126.83], ['안양', 37.39, 126.95], ['남양주', 37.64, 127.22], ['화성', 37.2, 126.83], ['평택', 36.99, 127.11], ['의정부', 37.74, 127.03], ['파주', 37.76, 126.78], ['김포', 37.62, 126.72]],
  '강원': [['춘천', 37.88, 127.73], ['원주', 37.34, 127.92], ['강릉', 37.75, 128.88], ['속초', 38.21, 128.59]],
  '충청': [['대전', 36.35, 127.38], ['세종', 36.48, 127.29], ['청주', 36.64, 127.49], ['충주', 36.99, 127.93], ['천안', 36.82, 127.11], ['아산', 36.79, 127], ['서산', 36.78, 126.45]],
  '전라': [['광주', 35.16, 126.85], ['전주', 35.82, 127.15], ['군산', 35.97, 126.74], ['익산', 35.95, 126.96], ['목포', 34.81, 126.39], ['여수', 34.76, 127.66], ['순천', 34.95, 127.49]],
  '경상': [['부산', 35.18, 129.08], ['대구', 35.87, 128.6], ['울산', 35.54, 129.31], ['창원', 35.23, 128.68], ['김해', 35.23, 128.89], ['진주', 35.18, 128.11], ['거제', 34.88, 128.62], ['포항', 36.02, 129.34], ['경주', 35.86, 129.22], ['구미', 36.12, 128.34], ['안동', 36.57, 128.73]],
  '제주': [['제주', 33.5, 126.53], ['서귀포', 33.25, 126.56]],
};
const SKY = {
  sun: '<circle cx="12" cy="12" r="4.3"/><path d="M12 2.800v2M12 19.200v2M2.8 12h2M19.2 12h2M5.5 5.500l1.4 1.400M17.1 17.100l1.4 1.400M18.5 5.500l-1.4 1.400M6.9 17.100l-1.4 1.4"/>',
  part: '<path d="M9.5 7.200a3.6 3.6 0 0 1 6.7 1.600M10.8 2.600v1.200M5.9 4.700l.9.900M16.7 4.700l-.9.900M7.5 19.500h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6-.6 3.9 3.9 0 0 0 .2 7.600z"/>',
  cloud: '<path d="M7 18.500h10a4 4 0 0 0 .4-8 5.7 5.7 0 0 0-10.9-.7A4.4 4.4 0 0 0 7 18.500z"/>',
  fog: '<path d="M4 8h16M6 12h12M4 16h16"/>',
  rain: '<path d="M7 14.500h10a3.7 3.7 0 0 0 .4-7.4 5.4 5.4 0 0 0-10.4-.6A4 4 0 0 0 7 14.500zM8.5 17.500l-1 3M12.5 17.500l-1 3M16.5 17.500l-1 3"/>',
  snow: '<path d="M7 14.500h10a3.7 3.7 0 0 0 .4-7.4 5.4 5.4 0 0 0-10.4-.6A4 4 0 0 0 7 14.500zM8 18v.01M12 18v.01M16 18v.01M10 21v.01M14 21v.01"/>',
  bolt: '<path d="M7 14.500h10a3.7 3.7 0 0 0 .4-7.4 5.4 5.4 0 0 0-10.4-.6A4 4 0 0 0 7 14.500zM12.5 12l-2.5 4.500h3.500L11 21"/>',
};
const sky = c => c === 0 ? ['sun', '맑음'] : c === 1 ? ['sun', '대체로 맑음'] : c === 2 ? ['part', '구름 조금'] : c === 3 ? ['cloud', '흐림'] : c < 50 ? ['fog', '안개'] : c < 60 ? ['rain', '이슬비'] : c === 66 || c === 67 ? ['rain', '어는 비'] : c < 70 ? ['rain', '비'] : c < 80 ? ['snow', '눈'] : c < 83 ? ['rain', '소나기'] : c < 90 ? ['snow', '소낙눈'] : ['bolt', '천둥번개'];
// 미세먼지와 초미세먼지 중 더 나쁜 쪽 (환경부 등급 기준)
const dust = (a, b) => a == null || b == null ? '' : ['좋음', '보통', '나쁨', '매우 나쁨'][Math.max([30, 80, 150].filter(x => a > x).length, [15, 35, 75].filter(x => b > x).length)];
const place = () => { const n = mem.get('place', '서울'); return Object.values(PLACES).flat().find(p => p[0] === n) || PLACES['수도권'][0]; };
const deg = n => Math.round(n) + '°';
let shown;
function showWx(w) {
  const [pic, word] = sky(w.code), b = $('wx'), t = el('span');
  const warn = w.rain >= 30 ? `비·눈 확률 ${w.rain}%` : /나쁨/.test(w.dust) ? `미세먼지 ${w.dust}` : ''; // 챙길 게 있을 때만 앞에 보여줌
  b.innerHTML = `<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true">${SKY[pic]}</svg>`;
  t.append(el('b', '', `${w.name} ${deg(w.now)}`), el('small', '', `${deg(w.low)} / ${deg(w.high)}`)); if (warn) t.append(el('small', 'warn', warn));
  b.append(t);
  b.setAttribute('aria-label', `${w.name} ${word}, 지금 ${deg(w.now)}, 최저 ${deg(w.low)}, 최고 ${deg(w.high)}. ${warn} 눌러서 자세히 보기`);
  shown = w;
  b.hidden = false;
}
async function weather() {
  const [name, lat, lon] = place();
  if (DEMO) return showWx({ ...DEMO.weather, name });
  const old = mem.get('wx', null), fresh = old && old.name === name && old.day === korea();
  if (fresh) showWx(old); // 받아 오는 동안 조금 전 날씨를 먼저 보여줌
  if (fresh && Date.now() - old.at < 6e5) return;
  const ask = async u => { const r = await fetch(u); if (!r.ok) throw new Error('날씨'); return r.json(); }, spot = `latitude=${lat}&longitude=${lon}&timezone=Asia%2FSeoul`;
  try {
    const [f, d] = await Promise.all([
      ask(`https://api.open-meteo.com/v1/forecast?${spot}&current=temperature_2m,apparent_temperature,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1`),
      ask(`https://air-quality-api.open-meteo.com/v1/air-quality?${spot}&current=pm10,pm2_5`).catch(() => null), // 미세먼지만 안 되면 빼고 보여줌
    ]);
    const w = { name, day: korea(), at: Date.now(), code: f.daily.weather_code[0], now: f.current.temperature_2m, feel: f.current.apparent_temperature, low: f.daily.temperature_2m_min[0], high: f.daily.temperature_2m_max[0], rain: f.daily.precipitation_probability_max[0], dust: d ? dust(d.current.pm10, d.current.pm2_5) : '' };
    if (place()[0] !== name) return; // 그사이 지역을 바꿈
    mem.set('wx', w); showWx(w);
  } catch {
    if (fresh) return;
    $('wx').replaceChildren(el('small', '', '날씨를 불러오지 못했어요')); $('wx').hidden = false;
  }
}
// 현재 위치: 폰 안에서 가장 가까운 도시만 고르고, 정확한 위치는 저장하거나 보내지 않음
function nearest(lat, lon) {
  const far = ([, a, b]) => Math.hypot(a - lat, (b - lon) * Math.cos(lat * Math.PI / 180)) * 111; // km
  const best = Object.values(PLACES).flat().reduce((x, y) => far(y) < far(x) ? y : x);
  return far(best) < 130 ? best[0] : '';
}
const locate = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, no, { timeout: 10000, maximumAge: 6e5 }) : no({}))
  .then(r => { const n = nearest(r.coords.latitude, r.coords.longitude); if (!n) throw { far: true }; mem.set('place', n); mem.set('here', true); mem.set('noHere', ''); });
// '현재 위치'를 골라 둔 사람은 앱을 열 때마다 새로 확인 (잠깐 나갔다 온 정도면 건너뜀)
let looked = 0;
async function follow() {
  if (!mem.get('here', false) || mem.get('noHere', '') === korea() || Date.now() - looked < 6e5) return;
  looked = Date.now();
  const was = place()[0];
  try { await locate(); if (place()[0] !== was) weather(); } catch (e) { if (e.code === 1) mem.set('noHere', korea()); } // 허락하지 않으면 그날은 다시 묻지 않음
}
// 설정 한 줄: 왼쪽에 이름, 오른쪽에 고르기나 스위치
const line1 = (name, right) => { const r = el('label', 'opt'); r.append(el('span', '', name), right); return r; };
const swit = name => { const b = el('button', 'sw'); b.setAttribute('role', 'switch'); b.append(el('span', '', name), el('i')); return b; };
const pick = (name, k, opts, then) => { const s = el('select'); opts.forEach(([v, n], i) => { const o = el('option', '', n); o.value = i; s.append(o); }); s.value = Math.max(0, opts.findIndex(o => o[0] === look[k])); s.onchange = () => { keep(k, opts[s.value][0]); if (then) then(); }; return line1(name, s); };
const flip = (name, k) => { const b = swit(name), show = () => b.setAttribute('aria-checked', look[k]); b.onclick = () => { keep(k, !look[k]); show(); }; show(); return b; };
const group = (...rows) => { const g = el('div', 'group'); g.append(...rows); return g; };
// 지역 고르기와 현재 위치 버튼. 버튼이 켜져 있으면 앱을 열 때마다 따라감
function placePick(then = weather, rows = false) {
  const box = el('div', rows ? 'group' : ''), line = el('div', 'spot'), s = el('select'), b = rows ? swit('현재 위치 따라가기') : el('button'), say = el('p', rows ? 'hint' : 'from'); s.id = 'place'; s.setAttribute('aria-label', '날씨 지역');
  for (const [area, list] of Object.entries(PLACES)) { const g = el('optgroup'); g.label = area; g.append(...list.map(([n]) => el('option', '', n))); s.append(g); }
  if (!rows) b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 4L4 11l7 2 2 7z"/></svg>현재 위치';
  const show = () => { s.value = place()[0]; b.setAttribute(rows ? 'aria-checked' : 'aria-pressed', mem.get('here', false)); };
  b.onclick = async () => {
    if (rows && mem.get('here', false)) { mem.set('here', false); return show(); }
    if (rows) b.setAttribute('aria-checked', true);
    s.disabled = b.disabled = true; say.hidden = true;
    try { await locate(); say.hidden = true; show(); then(); } catch (e) {
      say.hidden = false; say.textContent = e.far ? '가까운 지역을 찾지 못했어요. 목록에서 골라주세요.' : e.code === 1 ? (/iPhone|iPad/.test(navigator.userAgent) ? '위치 사용이 막혀 있어요. 폰 설정 → 개인정보 보호 및 보안 → 위치 서비스 → Safari 웹사이트에서 허용해주세요.' : '위치 사용이 막혀 있어요. 폰 설정에서 이 앱이나 브라우저의 위치를 허용해주세요.') : '위치를 찾지 못했어요. 잠시 뒤에 다시 눌러주세요.'; show();
    }
    s.disabled = b.disabled = false;
  };
  s.onchange = () => { mem.set('here', false); mem.set('place', s.value); say.hidden = true; show(); then(); };
  say.hidden = true; show();
  if (rows) box.append(line1('지역', s), b, say); else { line.append(s, b); box.append(line, say); }
  return box;
}
// ---------- 아침 알림: 이 폰의 등록 코드를 만들어 보여줌 (보내는 일은 GitHub가 함) ----------
const PUSH_KEY = 'BIzTQDvfNOjGMVxx7quplpcS6iB63e5EjKL9YvLKO6z8hB0Sy3Cua841dxCeMnVeGM87t4bjDnqwQOTUn55YqrU'; // 공개해도 되는 쪽 열쇠
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const codeOf = s => 'RE1.' + b64(new TextEncoder().encode(JSON.stringify([s.endpoint, b64(s.getKey('p256dh')), b64(s.getKey('auth'))])));
async function pushBox(box, busy) {
  const say = t => el('p', 'hint', t), btn = (t, act, cls = 'act') => { const b = el('button', cls, t); b.onclick = act; return b; };
  const sw = swit('아침 알림');
  const show = (on, ...rest) => { sw.setAttribute('aria-checked', on); sw.disabled = !sw.onclick; box.replaceChildren(sw, ...rest); };
  if (busy) return show(false, say(busy));
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return show(false, say('홈 화면에 추가한 뒤, 그 앱에서 켜주세요. 아이폰은 iOS 16.4 이상이어야 해요.'));
  if (Notification.permission === 'denied') return show(false, say('알림이 막혀 있어요. 폰 설정 → 알림에서 RECONOMY를 켠 뒤 앱을 다시 열어주세요.'));
  const reg = await navigator.serviceWorker.getRegistration(), had = reg && await reg.pushManager.getSubscription();
  if (!had) {
    sw.onclick = async () => {
      sw.disabled = true; sw.setAttribute('aria-checked', true);
      try {
        if (await Notification.requestPermission() !== 'granted') return pushBox(box);
        const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUSH_KEY });
        mem.set('pushSent', ''); mem.set('push', codeOf(sub)); pushBox(box);
      } catch { show(false, say('알림을 켜지 못했어요. 인터넷 연결을 확인하고 다시 눌러주세요.')); }
    };
    return show(false, ...(mem.get('push', '') ? [say('알림 등록이 해제됐어요. 다시 켜고 새 코드를 보내주세요.')] : []));
  }
  // 코드는 처음 켰을 때와 바뀌었을 때만 크게 보여주고, 한 번 복사하면 접어 둠
  const code = codeOf(had), old = mem.get('push', ''), sent = mem.get('pushSent', old) === code;
  const openCode = why => {
    const area = el('textarea', 'code'); area.readOnly = true; area.value = code; area.rows = 3; area.setAttribute('aria-label', '등록 코드'); area.onfocus = () => area.select();
    const copy = btn('코드 복사', async () => {
      try { await navigator.clipboard.writeText(code); } catch { area.focus(); area.select(); if (!document.execCommand('copy')) { copy.textContent = '코드를 길게 눌러 복사해주세요'; return; } }
      mem.set('push', code); mem.set('pushSent', code); copy.textContent = '복사했어요';
    });
    show(true, say(why), area, copy);
  };
  sw.onclick = () => show(true, say('끄면 다음에 켤 때 새 코드를 보내야 해요. 잠깐만 끄고 싶다면 폰 설정에서 꺼주세요.'), btn('알림 끄기', async () => { try { await had.unsubscribe(); mem.set('push', ''); mem.set('pushSent', ''); } catch { /* 그대로 둠 */ } pushBox(box); }), btn('그대로 두기', () => pushBox(box), 'off'));
  if (sent) show(true, btn('등록 코드 보기', () => openCode('알림이 안 올 때만 이 코드를 다시 보내주세요.'), 'off'));
  else openCode(old && old !== code ? '등록 코드가 바뀌었어요. 새 코드를 다시 보내주세요.' : '마지막 한 단계예요. 코드를 복사해서 앱을 만든 사람에게 보내주세요.');
}
const pushPart = () => { const box = el('div', 'push group'); pushBox(box, '확인하는 중…'); pushBox(box).catch(() => pushBox(box, '알림 상태를 확인하지 못했어요. 앱을 닫았다가 다시 열어주세요.')); return box; };
// 사용법: 번호가 붙은 화면 사진과 그 번호의 설명
const HELP = [
  ['첫 화면', 'help-home.webp', [['날씨', '누르면 자세히 보고 지역을 바꿔요.'], ['보관함', '지난 브리핑, 별표한 뉴스, 단어장이 있어요.'], ['설정', '알림, 화면, 뉴스 보기를 바꿔요.'], ['요약', '옆으로 밀면 오늘의 경제 단어가 나와요. 일요일에는 한 주를 정리해요.'], ['지수', '누르면 전체 지수와 움직인 이유가 나와요.'], ['분야', '빅뉴스부터 보고, 분야별로 골라 봐요. 흐름에서는 주간부터 연간까지 경제가 어디로 가는지 봐요.'], ['기사', '누르면 자세히 읽어요.']], '뉴스와 지수는 매일 아침 7시쯤 한 번 바뀌어요.'],
  ['기사', 'help-read.webp', [['넘기기', '옆으로 밀면 다음 기사로 가요.'], ['공유', '친구에게 제목과 원문 링크를 보내요.'], ['별표', '다시 볼 뉴스를 보관함에 모아요.'], ['기사 원문', '언론사 이름을 누르면 원문이 열려요.'], ['다음', '마지막 빅뉴스에서는 나머지 뉴스도 이어서 볼 수 있어요.']], 'AI가 정리해서 틀릴 수 있으니 중요한 내용은 원문을 확인해주세요.'],
  ['알림', 'help-push.webp', [['켜기', '스위치를 누르고 ‘허용’을 골라요.'], ['코드 보내기', '코드를 복사해 앱을 알려준 사람에게 보내요. 등록되면 다음 날부터 와요.']], '별표와 설정은 내 폰에만 저장돼요. 앱을 지우면 사라져요.'],
];
// 설정 안에서 펼치고 접기. 펼치면 내용이 보일 만큼만 살짝 내려감
const helpPart = () => {
  const d = el('details', 'help'), h = el('summary', '', '사용법'), box = $('sheet').firstElementChild, tabs = el('div', 'seg'), body = el('div');
  h.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9.500l6 6 6-6"/></svg>');
  const show = k => {
    const [name, src, list, end] = HELP[k], img = el('img'), ol = el('ol');
    img.src = src; img.alt = `${name} 화면에 번호를 붙인 사진`;
    ol.append(...list.map(([t, x]) => { const li = el('li'); li.append(el('b', '', t), el('span', '', tail(x))); return li; }));
    body.replaceChildren(img, ol, el('p', 'hint', tail(end)));
    [...tabs.children].forEach((b, i) => { b.classList.toggle('on', i === k); b.setAttribute('aria-pressed', i === k); });
  };
  tabs.append(...HELP.map(([t], i) => { const b = el('button', '', t); b.onclick = () => show(i); return b; }));
  d.append(h, tabs, body);
  d.ontoggle = () => { if (!d.open) return; show(0); box.scrollBy({ top: Math.min(300, h.getBoundingClientRect().top - box.getBoundingClientRect().top), behavior: calm.matches ? 'auto' : 'smooth' }); };
  return d;
};
const openSet = () => {
  sheet('설정',
    el('h3', '', '알림'), pushPart(),
    el('h3', '', '화면'), group(pick('화면 모드', 'theme', [['light', '밝게'], ['dark', '어둡게'], ['auto', '폰 설정대로']]), pick('글자 크기', 'size', [[1, '보통'], [1.12, '크게'], [1.25, '아주 크게']], layRail)),
    el('h3', '', '뉴스'), group(pick('처음 보이는 탭', 'first', ['빅뉴스', '경제', '해외', '사회'].map(t => [t, t]), () => { tab = look.first; more = false; drawList(); }), flip('제목 아래 설명', 'short')),
    el('h3', '', '지수'), group(flip('자동으로 넘기기', 'roll'), pick('오르내림 색', 'tone', [['kr', '빨강 · 파랑'], ['us', '초록 · 빨강']])),
    el('h3', '', '날씨'), placePick(weather, true),
    el('h3', '', '도움말'), group(helpPart()));
  $('shB').classList.add('set'); $('sheet').firstElementChild.scrollTop = 0;
};
$('bSet').onclick = openSet;
function openWx() {
  const d = el('dl', 'wd'), w = shown && shown.name === place()[0] ? shown : null;
  if (w) d.append(...[['날씨', sky(w.code)[1]], ['지금', `${deg(w.now)} (체감 ${deg(w.feel)})`], ['최저 / 최고', `${deg(w.low)} / ${deg(w.high)}`], ['비·눈 확률', w.rain == null ? '' : w.rain + '%'], ['미세먼지', w.dust]].filter(x => x[1]).map(([a, b]) => { const r = el('div'); r.append(el('dt', '', a), el('dd', '', b)); return r; }));
  const src = el('p', 'from', '날씨 제공: '), a = el('a', '', 'Open-Meteo'); a.href = 'https://open-meteo.com/'; a.target = '_blank'; a.rel = 'noopener noreferrer'; src.append(a);
  sheet('오늘 날씨', placePick(async () => { await weather(); if (!$('sheet').hidden && $('shT').textContent === '오늘 날씨') openWx(); }), d, src);
}
$('wx').onclick = openWx;

async function start() {
  try { days = await load('index'); news = await load(days[0]); draw(); }
  catch { $('late').hidden = false; $('late').textContent = '브리핑을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어주세요.'; }
}
dress();
start();
weather();
follow();
requestAnimationFrame(rollRail);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { weather(); follow(); } if (!document.hidden && !DEMO && $('read').hidden && news && news.date === days[0] && news.date !== korea()) start(); });

// 새 버전이 있으면 알아서 바꿈. 기사나 창을 보는 중이면 닫은 뒤에
let fresh = false, checked = Date.now();
function renew() {
  if (!fresh || !$('read').hidden || !$('sheet').hidden) return;
  let last = 0; try { last = +sessionStorage.getItem('renew') || 0; sessionStorage.setItem('renew', Date.now()); } catch { return; }
  if (Date.now() - last > 6e4) location.reload(); // 되풀이해서 새로고침하지 않게 1분에 한 번만
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'new') { fresh = true; renew(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    renew();
    if (Date.now() - checked > 6e5) { checked = Date.now(); for (const f of ['./', 'app.js', 'style.css']) fetch(f + '?check').catch(() => {}); }
  });
  new MutationObserver(renew).observe($('read'), { attributeFilter: ['hidden'] }); new MutationObserver(renew).observe($('sheet'), { attributeFilter: ['hidden'] });
}

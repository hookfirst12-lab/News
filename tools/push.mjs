// 등록된 폰으로 알림을 보냄 (웹 푸시 표준 RFC 8291, 8292). 다른 꾸러미 없이 Node만으로 동작.
// 실행 기록은 누구나 볼 수 있으므로 폰 코드나 열쇠, 받는 주소는 절대 출력하지 않음
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SITE = 'https://hookfirst12-lab.github.io/News/';
const b64 = b => Buffer.from(b).toString('base64url'), raw = s => Buffer.from(s, 'base64url');

// 받는 폰만 풀 수 있게 잠금
export function seal(text, p256dh, auth, salt = randomBytes(16), mine) {
  const me = createECDH('prime256v1');
  if (mine) me.setPrivateKey(mine); else me.generateKeys();
  const theirs = raw(p256dh), pub = me.getPublicKey();
  const ikm = hkdfSync('sha256', me.computeSecret(theirs), raw(auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, pub]), 32);
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const c = createCipheriv('aes-128-gcm', key, nonce), size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([pub.length]), pub, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

// 이 앱이 보냈다는 서명
export function vapid(endpoint, secret) {
  const me = createECDH('prime256v1');
  me.setPrivateKey(raw(secret));
  const pub = me.getPublicKey();
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(me.getPrivateKey()), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const body = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE }));
  return `vapid t=${body}.${b64(sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${b64(pub)}`;
}

export function readCode(code) {
  const m = /RE1\.([\w-]+)/.exec(code.replace(/\s+/g, ''));
  const [endpoint, p256dh, auth] = JSON.parse(raw(m[1]).toString());
  if (!endpoint.startsWith('https://') || raw(p256dh).length !== 65 || raw(auth).length !== 16) throw new Error();
  return { endpoint, p256dh, auth };
}

const wait = s => new Promise(ok => setTimeout(ok, s * 1000));
async function send(phone, note, secret) {
  for (let turn = 1; ; turn++) {
    let status = 0;
    try {
      const r = await fetch(phone.endpoint, { method: 'POST', signal: AbortSignal.timeout(20000), body: seal(JSON.stringify(note), phone.p256dh, phone.auth), headers: { Authorization: vapid(phone.endpoint, secret), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' } });
      status = r.status;
    } catch { /* 연결 실패는 아래에서 다시 시도 */ }
    if ((status && status !== 429 && status < 500) || turn === 3) return status;
    await wait(turn * 10);
  }
}

async function main() {
  const { VAPID_KEY, BEFORE, TEST_PHONE, WATCH } = process.env;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), file = `data/${today}.json`, [, m, d] = today.split('-').map(Number);
  let note, only = Number(TEST_PHONE) || 0;
  if (only) note = { title: 'RECONOMY 시험 알림', body: '알림이 잘 와요. 이제 아침마다 알려드릴게요.' };
  else if (WATCH) {
    if (existsSync(file)) return console.log('오늘 브리핑이 올라와 있어요.');
    only = 1;
    note = { title: '오늘 브리핑이 아직 없어요', body: 'Claude에서 아침 작업이 멈췄는지 확인해주세요.', tag: 'watch' };
  } else {
    const added = execFileSync('git', ['diff', '--name-only', '--diff-filter=A', BEFORE, 'HEAD', '--', 'data'], { encoding: 'utf8' }).split('\n');
    if (!added.includes(file)) return console.log('오늘 뉴스가 새로 생긴 게 아니라서 알림을 보내지 않았어요.');
    const news = JSON.parse(readFileSync(file, 'utf8'));
    note = { title: new Date(today + 'T00:00Z').getUTCDay() === 0 ? '이번 주 정리가 왔어요' : `${m}월 ${d}일 브리핑이 왔어요`, body: news.brief.line, tag: today };
  }
  if (!VAPID_KEY) throw new Error('Secrets에 VAPID_KEY가 없어요.');
  const phones = Object.keys(process.env).filter(k => /^PUSH_\d+$/.test(k) && process.env[k].trim() && (!only || k === 'PUSH_' + only)).sort((a, b) => a.slice(5) - b.slice(5));
  if (!phones.length) { console.log('등록된 폰이 없어요.'); if (only) process.exitCode = 1; return; }
  if (!only) for (let i = 0; i < 40; i++) { // 알림을 눌렀을 때 새 뉴스가 보이도록 앱 주소에 올라올 때까지 기다림
    try { if ((await (await fetch(`${SITE}data/index.json?t=${Date.now()}`, { cache: 'no-store' })).json())[0] === note.tag) break; } catch { /* 다시 확인 */ }
    await wait(15);
  }
  for (const k of phones) {
    let phone;
    try { phone = readCode(process.env[k]); } catch { console.log(`${k}: 코드가 잘못됐어요. 앱에서 다시 복사해 넣어주세요.`); process.exitCode = 1; continue; }
    const status = await send(phone, note, VAPID_KEY.trim());
    if (status >= 200 && status < 300) console.log(`${k}: 보냈어요.`);
    else if (status === 404 || status === 410) { console.log(`${k}: 폰에서 알림이 꺼졌거나 앱이 지워졌어요. 이 칸은 지워도 돼요.`); if (only) process.exitCode = 1; }
    else { console.log(`${k}: 보내지 못했어요. (번호 ${status})`); process.exitCode = 1; }
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();

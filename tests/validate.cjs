// 공개 데이터 검사: 전술판(data/plays.js)과 노트 목록(data/notes.js), 암호화 파일 형식.
// 실행: node tests/validate.cjs  (CI 와 tools/site.py check 가 부른다)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const errors = [];
const fail = (m) => errors.push(m);
const load = (rel) => { const w = {}; vm.runInNewContext(fs.readFileSync(path.join(root, rel), 'utf8'), { window: w }); return w; };

// 전술판
const PLAYS = load('data/plays.js').PLAYS || {};
const ids = Object.keys(PLAYS);
// 팀 플레이북 전술(data/teams.js, tools/import_playbook.cjs 가 만든다): 전술판에만 들어가고 노트·연습 계획에서는 쓰지 않는다
const TEAM = {}; { const w = { PLAYS: TEAM }; vm.runInNewContext(fs.readFileSync(path.join(root, 'data/teams.js'), 'utf8'), { window: w }); }
for (const [id, p] of Object.entries(TEAM)) {
  if (PLAYS[id]) fail(`teams.${id}: data/plays.js 와 id 가 겹칩니다`);
  if (!['SSIT', 'MORE'].includes(p.team) || !p.cat) fail(`teams.${id}: team(SSIT·MORE)·cat 필요`);
  if (!p.ref || !/^https:\/\//.test(p.ref.url || '')) fail(`teams.${id}.ref: 원본 https 링크 필요`);
  for (const v of p.video || []) if (!/^https:\/\//.test(v)) fail(`teams.${id}.video: https 주소만`);
}
if (!ids.length) fail('data/plays.js: 플레이가 없습니다');
// 추천 전술(data/recommend.js)도 같은 규칙으로 본다
const REC = load('data/recommend.js').RECOMMEND || { items: [] };
const recPlays = {};
for (const r of REC.items) {
  if (!/^rec-[a-z0-9-]+$/.test(r.id || '')) fail(`recommend: id 는 rec- 로 시작 (${r.id})`);
  if (PLAYS[r.id]) fail(`recommend.${r.id}: data/plays.js 와 id 가 겹칩니다`);
  if (!r.why || !r.role || !r.ref || !/^https:\/\//.test(r.ref.url || '')) fail(`recommend.${r.id}: why·role·ref(https) 필요`);
  recPlays[r.id] = r.play || {};
}
for (const [id, p, w] of [...ids.map((i) => [i, PLAYS[i], `plays.${i}`]), ...Object.entries(recPlays).map(([i, x]) => [i, x, `recommend.${i}`]), ...Object.entries(TEAM).map(([i, x]) => [i, x, `teams.${i}`])]) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(id)) fail(`${w}: id 는 영문·숫자·- 만`);
  if (!['offense', 'defense'].includes(p.type)) fail(`${w}.type: offense 또는 defense`);
  if (!p.name) fail(`${w}.name 필요`);
  if (!Array.isArray(p.focus)) fail(`${w}.focus 배열 필요`);
  if (!Array.isArray(p.steps) || !p.steps.length) { fail(`${w}.steps 필요`); continue; }
  const first = Object.keys(p.steps[0].pos || {}).sort().join(',');
  p.steps.forEach((s, i) => {
    const sw = `${w}.steps[${i}]`, pos = s.pos || {};
    if (Object.keys(pos).sort().join(',') !== first) fail(`${sw}: 선수 구성이 첫 단계와 다릅니다`);
    for (const [k, v] of Object.entries(pos)) {
      if (!/^x?[1-5]$/.test(k)) fail(`${sw}.pos.${k}: 1~5 또는 x1~x5`);
      if (!Array.isArray(v) || v.length !== 2 || v[0] < 0 || v[0] > 50 || v[1] < 0 || v[1] > 47) fail(`${sw}.pos.${k}: 코트(0~50, 0~47) 밖`);
    }
    if (!(String(s.ball) in pos)) fail(`${sw}.ball: 코트에 없는 선수 ${s.ball}`);
    if (s.pass && !(s.pass.length === 2 && s.pass.every((x) => String(x) in pos))) fail(`${sw}.pass: [보낸 선수, 받은 선수]`);
    for (const sc of [].concat(s.screen === undefined ? [] : s.screen)) if (!(String(sc) in pos)) fail(`${sw}.screen: 코트에 없는 선수`);
    if (typeof s.note !== 'string' || !s.note.trim()) fail(`${sw}.note 필요`);
    if (s.alt !== undefined && (typeof s.alt !== 'string' || !s.alt.trim())) fail(`${sw}.alt: 막혔을 때 대안 한 줄(글자)`);
  });
}

// 노트 목록
const NW = load('data/notes.js'), NOTES = NW.SITE_NOTES, CATS = NW.NOTE_CATEGORIES || [];
const anyPlay = (id) => PLAYS[id] || recPlays[id];
if (!Array.isArray(NOTES)) fail('data/notes.js: SITE_NOTES 배열이 아닙니다');
else for (const n of NOTES) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.date) || !n.title || !n.slug) fail(`notes.${n.slug}: date·title·slug 필요`);
  if (n.play && !anyPlay(n.play)) fail(`notes.${n.slug}.play: 전술판·추천 전술에 없는 플레이 ${n.play}`);
  if (!CATS.includes(n.category)) fail(`notes.${n.slug}.category: ${CATS.join(', ')} 중 하나`);
  for (const v of n.video || []) if (!/^https:\/\//.test(v)) fail(`notes.${n.slug}.video: https 주소만`);
}

// 연습 계획
const PRACTICE = load('data/practice.js').SITE_PRACTICE;
if (!Array.isArray(PRACTICE)) fail('data/practice.js: SITE_PRACTICE 배열이 아닙니다');
else for (const pl of PRACTICE) {
  for (const s of pl.slots) {
    if (s.play && !anyPlay(s.play)) fail(`practice.${pl.slug}: 없는 전술 ${s.play}`);
    if (s.note && !NOTES.some((n) => n.slug === s.note)) fail(`practice.${pl.slug}: 없는 노트 ${s.note}`);
  }
}

// 팀원 전용 메뉴: 암호화 파일만 있어야 한다
const priv = path.join(root, 'data', 'private');
for (const f of fs.existsSync(priv) ? fs.readdirSync(priv) : []) {
  if (!f.endsWith('.enc.json')) { fail(`data/private/${f}: 암호화 파일이 아닙니다`); continue; }
  const b = JSON.parse(fs.readFileSync(path.join(priv, f), 'utf8'));
  const keys = Object.keys(b).sort().join(',');
  if (keys !== 'data,fp,iv,kdf,section,slots,v') fail(`data/private/${f}: 형식이 다릅니다 (${keys})`);
  if (b.kdf && b.kdf.iter < 300000) fail(`data/private/${f}: 반복 횟수가 너무 적습니다`);
  if (!b.slots || !Object.keys(b.slots).length) fail(`data/private/${f}: 볼 수 있는 팀원이 없습니다`);
  for (const s of Object.keys(b.slots || {})) if (!/^[0-9a-f]{16}$/.test(s)) fail(`data/private/${f}: slot 이름은 해시여야 합니다`);
}

if (errors.length) { console.error('검사 실패\n- ' + errors.join('\n- ')); process.exit(1); }
console.log(`검사 통과: 플레이 ${ids.length}개, 팀 전술 ${Object.keys(TEAM).length}개, 추천 ${REC.items.length}개, 노트 ${NOTES.length}개, 연습 계획 ${PRACTICE.length}개`);

// 팀 플레이북(SSIT·MORE, bjpark-lab/basketball) 전술을 이 사이트 전술판 형식으로 바꿔 data/teams.js 를 만든다.
// 실행: node tools/import_playbook.cjs [플레이북 저장소 폴더]   (기본: ../basketball)
// 원본은 읽기만 한다. 원본 좌표(500x470 화면 단위)를 10으로 나눠 ft(50x47)로 옮기고,
// 원본의 단계별 설명·팁·영상 주소를 그대로 가져오며, 모든 전술에 원본 링크(ref)를 붙인다.
// 변환 규칙
//  - 갈라지는 전술(옵션 A/B…)은 한 줄 단계 목록만 지원하므로, 갈래마다 따로 전술을 만든다(이름 뒤에 갈래 이름).
//  - 패스는 공을 가진 선수가 바뀐 단계에서 [이전 선수, 새 선수] 로 만든다.
//  - 존 공략 전술의 수비수는 x1~x5 로 넣는다. 공은 가진 선수 위치에 그린다.
//  - 단계 0개인 '참고 영상 전용' 전술은 건너뛴다.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const repo = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'basketball'));
const out = path.join(__dirname, '..', 'data', 'teams.js');
const TEAMS = [{ key: 'ssit', name: 'SSIT' }, { key: 'more', name: 'MORE' }];
const BASE = 'https://bjpark-lab.github.io/basketball/';

let clamped = 0;
const pt = (p) => {
  const x = Math.min(50, Math.max(0, +(p[0] / 10).toFixed(1))), y = Math.min(47, Math.max(0, +(p[1] / 10).toFixed(1)));
  if (Math.abs(x - p[0] / 10) > 0.06 || Math.abs(y - p[1] / 10) > 0.06) clamped++;
  return [x, y];
};

function convertStep(s, prev) {
  const pos = {};
  s.pos.forEach((p, i) => { pos[i + 1] = pt(p); });
  (s.defenders || []).forEach((p, i) => { pos['x' + (i + 1)] = pt(p); });
  const o = { pos, ball: s.ball, note: `${s.label}: ${s.detail}` };
  if (prev && prev.ball !== s.ball) o.pass = [prev.ball, s.ball];
  const screens = (s.screen || []).filter((n) => n >= 1 && n <= 5);
  if (screens.length === 1) o.screen = screens[0];
  else if (screens.length > 1) o.screen = screens;
  if (s.shot) { o.shot = true; o.ball = s.shot; }
  return o;
}

// 단계마다 부모 단계를 찾아 트리로 보고, 잎(끝 단계)마다 뿌리부터의 한 줄 경로를 만든다.
function paths(steps) {
  const parent = steps.map((s, i) => (s.branchFrom !== undefined ? s.branchFrom : s.continueFrom !== undefined ? s.continueFrom : i - 1));
  const hasChild = new Set(parent);
  const leaves = steps.map((_, i) => i).filter((i) => !hasChild.has(i));
  return leaves.map((leaf) => {
    const line = [];
    for (let i = leaf; i >= 0; i = parent[i]) line.unshift(i);
    return line;
  });
}

const result = {};
const stats = { plays: 0, variants: 0, skipped: [] };
for (const team of TEAMS) {
  const w = {};
  vm.runInNewContext(fs.readFileSync(path.join(repo, team.key, 'plays.js'), 'utf8'), { window: w });
  for (const p of w.PLAYBOOK_PLAYS) {
    if (!p.steps || !p.steps.length) { stats.skipped.push(`${team.name} ${p.title}`); continue; }
    const lines = paths(p.steps);
    for (const line of lines) {
      // 갈래 이름: 경로에서 처음 갈라지는 단계(branch 가 있는 단계)의 이름과 글자
      const bi = line.find((i) => p.steps[i].branch);
      const multi = lines.length > 1;
      let id = `${team.key}-${p.id}`, name = p.title;
      if (multi) {
        if (bi !== undefined) { id += '-' + String(p.steps[bi].branch).toLowerCase(); name += ` · ${p.steps[bi].label}`; }
        else { id += '-main'; name += ' · 기본'; }
        stats.variants++;
      }
      const steps = line.map((si, k) => convertStep(p.steps[si], k ? p.steps[line[k - 1]] : null));
      const focus = [p.summary, p.tip].filter((x, i, a) => x && a.indexOf(x) === i);
      const play = { type: 'offense', team: team.name, cat: p.cat, call: p.call, name, focus, ref: { label: `${team.name} 플레이북 · ${p.title}`, url: `${BASE}${team.key}/?play=${p.id}` } };
      const vids = [].concat(p.video || []).filter((v) => /^https:\/\//.test(v));
      if (vids.length) play.video = vids;
      play.steps = steps;
      result[id] = play;
      stats.plays++;
    }
  }
}

// 읽기 쉽게: 전술 머리말은 한 줄씩, 단계는 한 단계를 한 줄로
const lines = [];
for (const [id, p] of Object.entries(result)) {
  const { steps, ...rest } = p;
  lines.push(` ${JSON.stringify(id)}: {`);
  for (const [k, v] of Object.entries(rest)) lines.push(`  ${k}: ${JSON.stringify(v)},`);
  lines.push('  steps: [', ...steps.map((s) => `   ${JSON.stringify(s)},`), '  ]', ' },');
}
let head = '';
try { head = require('child_process').execSync('git rev-parse --short HEAD', { cwd: repo }).toString().trim(); } catch (e) { /* git 없음 */ }
const body = `// 팀 플레이북(SSIT·MORE) 전술 ${stats.plays}개: tools/import_playbook.cjs 가 만든 파일이라 직접 고치지 않는다(다시 만들면 덮어쓴다).\n` +
  `// 원본: https://bjpark-lab.github.io/basketball/ (bjpark-lab/basketball${head ? ' @' + head : ''}). 좌표는 원본 값을 50x47ft 로 옮겼고, 전술마다 ref 에 원본 링크가 있다.\n` +
  `// 갈라지는 전술은 갈래마다 따로 들어 있다. team·cat 은 전술판의 팀 필터와 분류에 쓴다.\n` +
  `window.PLAYS = window.PLAYS || {};\nObject.assign(window.PLAYS, {\n${lines.join('\n')}\n});\n`;
fs.writeFileSync(out, body);
console.log(`전술 ${stats.plays}개(갈래 ${stats.variants}개 포함) → data/teams.js, ${(body.length / 1024).toFixed(0)}KB; 건너뜀: ${stats.skipped.join(', ') || '없음'}; 코트 밖 좌표 보정 ${clamped}개`);

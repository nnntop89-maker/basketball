// 전술판 렌더러 (SVG). 데이터는 data/plays.js 의 window.PLAYS (개인 전술판과 같은 형식).
// 좌표: 하프코트 50ft x 47ft, 골대 (25, 5.25), 위쪽이 엔드라인. 화면은 1ft = 10.
// step: { pos:{id:[x,y]}, ball:id, pass:[from,to], screen:id, shot:true, note }
//  - id 1~5 = 우리 팀(파랑), x1~x5 = 상대(회색). 이전 단계와 위치가 다르면 이동 화살표를 그린다.
(function () {
  'use strict';
  const PLAYS = window.PLAYS || {};
  let keys = Object.keys(PLAYS);  // 추천 전술을 추가하면 Board.refresh() 로 다시 센다
  const NS = 'http://www.w3.org/2000/svg';
  const S = 10, HOOP = [250, 52.5];
  const $ = (id) => document.getElementById(id);
  const esc = window.SiteUtil.esc;
  const byType = (t) => keys.filter((k) => PLAYS[k].type === t);

  let key = keys[0], step = 0, mirror = false, timer = null, anim = null, tab = 'offense', shown = {};
  const steps = () => PLAYS[key].steps;
  const mx = (x) => (mirror ? 50 - x : x);
  function posAt(i) { const p = {}, src = steps()[i].pos; for (const k in src) p[k] = [mx(src[k][0]), src[k][1]]; return p; }

  function el(tag, attrs, text) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function court(g) {
    const line = (d, w = 2.5, extra = {}) => g.append(el('path', { d, stroke: '#9a7952', 'stroke-width': w, fill: 'none', ...extra }));
    g.append(el('rect', { x: 0, y: 0, width: 500, height: 470, fill: '#f2ddbb' }));
    for (let i = 1; i < 12; i++) g.append(el('path', { d: `M0 ${i * 40}H500`, stroke: '#e5cda9', 'stroke-width': 1 }));
    g.append(el('rect', { x: 1.5, y: 1.5, width: 497, height: 467, fill: 'none', stroke: '#977754', 'stroke-width': 3 }));
    g.append(el('rect', { x: 170, y: 0, width: 160, height: 190, fill: '#d0a676', 'fill-opacity': .2 }));
    line('M170 0V190H330V0');
    line('M190 190A60 60 0 0 0 310 190');
    line('M190 190A60 60 0 0 1 310 190', 1.8, { 'stroke-dasharray': '8 6' });
    // 3점 라인: 코너 30·470, 반지름 237.5 (골대 중심 기준)
    const r = 237.5, dy = Math.sqrt(r * r - 220 * 220), y = (HOOP[1] + dy).toFixed(1);
    line(`M30 0V${y}A${r} ${r} 0 0 0 470 ${y}V0`, 3);
    line('M210 52.5A40 40 0 0 0 290 52.5', 2);
    g.append(el('line', { x1: 220, y1: 40, x2: 280, y2: 40, stroke: '#5a4737', 'stroke-width': 5, 'stroke-linecap': 'round' }));
    g.append(el('circle', { cx: 250, cy: 52.5, r: 8, fill: 'none', stroke: '#be6832', 'stroke-width': 3 }));
    line('M190 470A60 60 0 0 1 310 470', 2);
  }

  function arrow(g, a, b, color, dashed, marker) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), r = 17;
    g.append(el('line', {
      x1: a[0] + Math.cos(ang) * r, y1: a[1] + Math.sin(ang) * r, x2: b[0] - Math.cos(ang) * (r + 2), y2: b[1] - Math.sin(ang) * (r + 2),
      stroke: color, 'stroke-width': 3, 'stroke-dasharray': dashed ? '8 6' : 'none', 'marker-end': `url(#${marker})`
    }));
  }

  function render() {
    const svg = $('court'), n = steps().length, st = steps()[step];
    const g = $('layer');
    g.replaceChildren();
    court(g);
    const P = (p) => [p[0] * S, p[1] * S];
    const fin = posAt(step), pv = posAt(Math.max(0, step - 1));
    if (step > 0) {
      for (const id in st.pos) {
        const a = pv[id], b = fin[id];
        if (a && Math.hypot(a[0] - b[0], a[1] - b[1]) > .5) arrow(g, P(a), P(b), '#2361b2', false, 'mMove');
      }
      if (st.pass && pv[st.pass[0]] && pv[st.pass[1]]) arrow(g, P(pv[st.pass[0]]), P(pv[st.pass[1]]), '#d4554c', true, 'mPass');
      if (st.screen && pv[st.screen]) {
        const [x, y] = P(pv[st.screen]);
        g.append(el('path', { d: `M${x - 14} ${y - 22}H${x + 14}M${x} ${y - 22}V${y - 14}`, stroke: '#7b4bd6', 'stroke-width': 4, fill: 'none' }));
      }
    }
    if (st.shot && shown[st.ball]) arrow(g, P(shown[st.ball]), HOOP, '#c89429', true, 'mShot');
    const ids = Object.keys(st.pos).sort((a, b) => (String(b)[0] === 'x') - (String(a)[0] === 'x'));
    for (const id of ids) {
      if (!shown[id]) continue;
      const [x, y] = P(shown[id]), opp = String(id)[0] === 'x';
      g.append(el('circle', { cx: x, cy: y, r: 15, fill: opp ? '#7b8494' : '#2a6df4', stroke: '#fff', 'stroke-width': 2 }));
      g.append(el('text', { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 700, fill: '#fff' }, String(id).replace('x', '')));
    }
    if (shown[st.ball]) {
      const [bx, by] = P(shown[st.ball]);
      g.append(el('circle', { cx: bx + 14, cy: by - 14, r: 7, fill: '#e8702a', stroke: '#222', 'stroke-width': 1.5 }));
    }
    $('count').textContent = `${step + 1} / ${n}`;
    $('note').textContent = st.note || '';
    [...$('steps').children].forEach((li, i) => li.classList.toggle('cur', i === step));
    svg.setAttribute('aria-label', `${PLAYS[key].name} ${step + 1}단계: ${st.note || ''}`);
  }

  function go(i) {
    if (i < 0 || i >= steps().length) return false;
    const from = { ...shown }, to = posAt(i);
    step = i;
    cancelAnimationFrame(anim);
    const t0 = performance.now(), dur = 700;
    const tick = (t) => {
      const e = Math.min(1, (t - t0) / dur), k = e < .5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2;
      for (const id in to) { const f = from[id] || to[id]; shown[id] = [f[0] + (to[id][0] - f[0]) * k, f[1] + (to[id][1] - f[1]) * k]; }
      render();
      if (e < 1) anim = requestAnimationFrame(tick);
    };
    anim = requestAnimationFrame(tick);
    return true;
  }
  function stop() { clearInterval(timer); timer = null; $('auto').textContent = '▶ 자동 재생'; }
  function auto() {
    if (timer) return stop();
    $('auto').textContent = '⏸ 정지';
    if (step >= steps().length - 1) { shown = posAt(0); step = 0; render(); }
    timer = setInterval(() => { if (!go(step + 1)) stop(); }, 1500);
  }

  function list() {
    const mark = (p) => p.picked ? '★ ' : p.preview ? '👁 ' : '';
    $('playlist').innerHTML = byType(tab).map((k) => `<li><button type="button" data-k="${esc(k)}" class="${k === key ? 'active' : ''}">${mark(PLAYS[k])}${esc(PLAYS[k].name)}</button></li>`).join('');
    $('tabOff').classList.toggle('on', tab === 'offense');
    $('tabDef').classList.toggle('on', tab === 'defense');
  }
  function load(k, push = true) {
    if (!PLAYS[k]) k = keys[0];
    key = k; step = 0; stop(); tab = PLAYS[k].type; shown = posAt(0);
    if (push) { const u = new URL(location); u.searchParams.set('play', k); history.replaceState(null, '', u); }
    $('title').textContent = (tab === 'offense' ? '공격 · ' : '수비 · ') + PLAYS[k].name;
    $('focus').innerHTML = (PLAYS[k].focus || []).map((t) => `<li>${esc(t)}</li>`).join('');
    $('steps').innerHTML = steps().map((s) => `<li>${esc(s.note || '')}</li>`).join('');
    list();
    render();
  }

  function counts() {
    $('tabOff').textContent = `공격 ${byType('offense').length}`;
    $('tabDef').textContent = `수비 ${byType('defense').length}`;
  }
  counts();
  $('playlist').onclick = (e) => { const b = e.target.closest('button'); if (b) load(b.dataset.k); };
  $('steps').onclick = (e) => { const li = e.target.closest('li'); if (li) { stop(); go([...li.parentNode.children].indexOf(li)); } };
  $('tabOff').onclick = () => { tab = 'offense'; load(byType('offense')[0]); };
  $('tabDef').onclick = () => { tab = 'defense'; load(byType('defense')[0]); };
  $('next').onclick = () => { stop(); go(step + 1); };
  $('prev').onclick = () => { stop(); go(step - 1); };
  $('first').onclick = () => { stop(); cancelAnimationFrame(anim); shown = posAt(0); step = 0; render(); };
  $('auto').onclick = auto;
  $('mirror').onclick = () => { mirror = !mirror; cancelAnimationFrame(anim); shown = posAt(step); render(); };
  $('copy').onclick = () => navigator.clipboard.writeText(location.href).then(() => { $('copy').textContent = '복사됨 ✓'; setTimeout(() => ($('copy').textContent = '링크 복사'), 1200); }, () => {});
  addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea')) return;
    if (e.key === 'ArrowRight') $('next').click();
    if (e.key === 'ArrowLeft') $('prev').click();
    if (e.key === ' ') { e.preventDefault(); auto(); }
  });
  if (keys.length) load(new URLSearchParams(location.search).get('play') || keys[0], false);

  // 다른 스크립트(추천 전술)가 쓰는 창구
  window.Board = {
    refresh() { keys = Object.keys(PLAYS); counts(); if (!PLAYS[key]) load(keys[0]); else list(); },
    load(k) { keys = Object.keys(PLAYS); counts(); load(k); document.getElementById('title').scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    current: () => key
  };
})();

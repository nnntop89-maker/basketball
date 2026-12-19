// 전술판 화면. 데이터는 data/plays.js 의 window.PLAYS (개인 전술판과 같은 형식), 그리기는 shared/court-draw.js.
// step: { pos:{id:[x,y]}, ball:id, pass:[from,to], screen:id, shot:true, note, alt }
//  - id 1~5 = 우리 팀(파랑), x1~x5 = 상대(회색). 이전 단계와 위치가 다르면 이동(공을 계속 가진 선수는 드리블) 화살표.
//  - alt: 이 단계가 막혔을 때의 대안 한 줄(선택).
(function () {
  'use strict';
  const PLAYS = window.PLAYS || {};
  const CD = window.CourtDraw;
  let keys = Object.keys(PLAYS);  // 추천 전술을 추가하면 Board.refresh() 로 다시 센다
  const $ = (id) => document.getElementById(id);
  const esc = window.SiteUtil.esc;
  // 팀 필터: all 전체, mine 기본(내 전술·추천), SSIT, MORE (data/teams.js 의 전술은 team 이 있다)
  let team = 'all';
  const teamOf = (k) => PLAYS[k].team || 'mine';
  const byType = (t) => keys.filter((k) => PLAYS[k].type === t && (team === 'all' || teamOf(k) === team));
  const TEAM_BTNS = [['all', '전체'], ['mine', '기본'], ['SSIT', 'SSIT'], ['MORE', 'MORE']];

  let key = keys[0], step = 0, mirror = false, timer = null, anim = null, tab = 'offense', shown = {};
  const steps = () => PLAYS[key].steps;
  const posAt = (i) => CD.positions(steps()[i], mirror);

  function render() {
    const n = steps().length, st = steps()[step];
    CD.frame($('layer'), st, step > 0 ? steps()[step - 1] : null, posAt(Math.max(0, step - 1)), posAt(step), shown);
    $('count').textContent = `${step + 1} / ${n}`;
    $('note').textContent = st.note || '';
    [...$('steps').children].forEach((li, i) => li.classList.toggle('cur', i === step));
    $('court').setAttribute('aria-label', `${PLAYS[key].name} ${step + 1}단계: ${st.note || ''}`);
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
    let cat = null;
    $('playlist').innerHTML = byType(tab).map((k) => {
      const p = PLAYS[k], head = p.team && team !== 'all' && p.cat !== cat ? `<li class="grp">${esc(p.cat)}</li>` : '';
      cat = p.cat;
      const tag = p.team && team === 'all' ? `<span class="tag">${esc(p.team)}</span>` : '';
      return `${head}<li><button type="button" data-k="${esc(k)}" class="${k === key ? 'active' : ''}">${mark(p)}${tag}${esc(p.name)}</button></li>`;
    }).join('') || '<li class="muted">이 조건의 전술이 없습니다</li>';
    $('tabOff').classList.toggle('on', tab === 'offense');
    $('tabDef').classList.toggle('on', tab === 'defense');
  }
  function load(k, push = true) {
    if (!PLAYS[k]) k = keys[0];
    key = k; step = 0; stop(); tab = PLAYS[k].type; shown = posAt(0);
    if (team !== 'all' && teamOf(k) !== team) team = teamOf(k);   // 다른 팀 전술을 열면 필터를 따라간다
    counts();
    if (push) { const u = new URL(location); u.searchParams.set('play', k); history.replaceState(null, '', u); }
    $('title').textContent = (PLAYS[k].team ? PLAYS[k].team + ' · ' : '') + (tab === 'offense' ? '공격 · ' : '수비 · ') + PLAYS[k].name;
    const r = PLAYS[k].ref, vids = PLAYS[k].video || [];
    $('playRef').innerHTML = (r ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">원본: ${esc(r.label)} ↗</a>` : '') +
      vids.map((v, i) => `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">참고 영상${vids.length > 1 ? ' ' + (i + 1) : ''} ↗</a>`).join('');
    $('focus').innerHTML = (PLAYS[k].focus || []).map((t) => `<li>${esc(t)}</li>`).join('');
    $('steps').innerHTML = steps().map((s) => `<li>${esc(s.note || '')}${s.alt ? `<small class="alt">막히면: ${esc(s.alt)}</small>` : ''}</li>`).join('');
    list();
    render();
  }

  function counts() {
    $('tabOff').textContent = `공격 ${byType('offense').length}`;
    $('tabDef').textContent = `수비 ${byType('defense').length}`;
    const n = (t) => keys.filter((k) => t === 'all' || teamOf(k) === t).length;
    $('teamFilter').innerHTML = TEAM_BTNS.filter(([t]) => n(t)).map(([t, label]) => `<button type="button" data-t="${t}" class="${t === team ? 'on' : ''}">${label} ${n(t)}</button>`).join('');
  }
  CD.ensureDefs();
  counts();
  $('playlist').onclick = (e) => { const b = e.target.closest('button'); if (b) load(b.dataset.k); };
  $('steps').onclick = (e) => { const li = e.target.closest('li'); if (li) { stop(); go([...li.parentNode.children].indexOf(li)); } };
  const openTab = (t) => { const first = byType(t)[0]; if (first) load(first); else { tab = t; list(); } };
  $('tabOff').onclick = () => openTab('offense');
  $('tabDef').onclick = () => openTab('defense');
  $('teamFilter').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    team = b.dataset.t; counts();
    const list_ = byType(tab).length ? byType(tab) : byType(tab === 'offense' ? 'defense' : 'offense');
    if (!list_.includes(key) && list_.length) load(list_[0]); else list();
  };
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

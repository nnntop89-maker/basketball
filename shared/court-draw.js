// 코트 그리기 공통 모듈: 전술판(court.js)과 노트 안 미니 코트(mini-court.js)가 같이 쓴다.
// 좌표: 하프코트 50ft x 47ft, 골대 (25, 5.25), 위쪽이 엔드라인. 화면은 1ft = 10 (viewBox 0 0 500 470).
// 기호(HoopTactics 범례와 같은 뜻): 실선 화살표 = 이동·컷, 지그재그 = 드리블, 빨간 점선 = 패스, 노란 점선 = 슛,
// 보라 T자 = 스크린, 파란 원 = 우리 팀(번호), 회색 원 = 상대, 주황 점 = 공.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const S = 10, HOOP = [250, 52.5];
  const COLORS = { move: '#2361b2', pass: '#d4554c', shot: '#c89429', screen: '#7b4bd6', us: '#2a6df4', them: '#7b8494', ball: '#e8702a' };

  function el(tag, attrs, text) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // 화살촉은 문서에 한 번만 정의하고 모든 코트가 같이 쓴다.
  function ensureDefs() {
    if (document.getElementById('cd-defs')) return;
    const svg = el('svg', { id: 'cd-defs', width: 0, height: 0, style: 'position:absolute', 'aria-hidden': 'true' });
    const defs = el('defs', {});
    for (const [id, c] of [['mMove', COLORS.move], ['mPass', COLORS.pass], ['mShot', COLORS.shot]]) {
      const m = el('marker', { id, markerWidth: 12, markerHeight: 12, refX: 9, refY: 6, orient: 'auto', markerUnits: 'userSpaceOnUse' });
      m.append(el('path', { d: 'M1 1L11 6L1 11Z', fill: c }));
      defs.append(m);
    }
    svg.append(defs);
    document.body.prepend(svg);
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
    const r = 237.5, dy = Math.sqrt(r * r - 220 * 220), y = (HOOP[1] + dy).toFixed(1);   // 3점 라인
    line(`M30 0V${y}A${r} ${r} 0 0 0 470 ${y}V0`, 3);
    line('M210 52.5A40 40 0 0 0 290 52.5', 2);
    g.append(el('line', { x1: 220, y1: 40, x2: 280, y2: 40, stroke: '#5a4737', 'stroke-width': 5, 'stroke-linecap': 'round' }));
    g.append(el('circle', { cx: 250, cy: 52.5, r: 8, fill: 'none', stroke: '#be6832', 'stroke-width': 3 }));
    line('M190 470A60 60 0 0 1 310 470', 2);
  }

  function ends(a, b, r = 17) {
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return [[a[0] + Math.cos(ang) * r, a[1] + Math.sin(ang) * r], [b[0] - Math.cos(ang) * (r + 2), b[1] - Math.sin(ang) * (r + 2)], ang];
  }
  function arrow(g, a, b, color, dashed, marker) {
    const [s, e] = ends(a, b);
    g.append(el('line', { x1: s[0], y1: s[1], x2: e[0], y2: e[1], stroke: color, 'stroke-width': 3, 'stroke-dasharray': dashed ? '8 6' : 'none', 'marker-end': `url(#${marker})` }));
  }
  // 드리블: 지그재그 선 + 끝은 짧은 직선과 화살촉
  function dribble(g, a, b) {
    const [s, e, ang] = ends(a, b);
    const len = Math.hypot(e[0] - s[0], e[1] - s[1]), ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
    const wave = 12, amp = 5, zig = Math.max(0, len - 14);
    let d = `M${s[0].toFixed(1)} ${s[1].toFixed(1)}`;
    for (let t = wave / 2, i = 0; t < zig; t += wave / 2, i++) {
      const side = i % 2 ? -amp : amp;
      d += `L${(s[0] + ux * t + nx * side).toFixed(1)} ${(s[1] + uy * t + ny * side).toFixed(1)}`;
    }
    d += `L${(s[0] + ux * zig).toFixed(1)} ${(s[1] + uy * zig).toFixed(1)}L${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
    g.append(el('path', { d, stroke: COLORS.move, 'stroke-width': 2.5, fill: 'none', 'stroke-linejoin': 'round', 'marker-end': 'url(#mMove)' }));
  }

  // 한 장면 그리기.
  // st: 현재 단계, prevSt: 이전 단계(없으면 null), pv·fin: 이전·현재 최종 위치(ft), shown: 지금 화면 위치(ft, 애니메이션 중간값)
  function frame(g, st, prevSt, pv, fin, shown) {
    g.replaceChildren();
    court(g);
    const P = (p) => [p[0] * S, p[1] * S];
    if (prevSt) {
      for (const id in st.pos) {
        const a = pv[id], b = fin[id];
        if (!a || Math.hypot(a[0] - b[0], a[1] - b[1]) <= .5) continue;
        const dribbling = String(prevSt.ball) === String(id) && String(st.ball) === String(id);
        if (dribbling) dribble(g, P(a), P(b)); else arrow(g, P(a), P(b), COLORS.move, false, 'mMove');
      }
      if (st.pass && pv[st.pass[0]] && pv[st.pass[1]]) arrow(g, P(pv[st.pass[0]]), P(pv[st.pass[1]]), COLORS.pass, true, 'mPass');
      for (const sc of [].concat(st.screen || [])) {   // 스크린은 한 명 또는 여러 명(배열)
        if (!pv[sc]) continue;
        const [x, y] = P(pv[sc]);
        g.append(el('path', { d: `M${x - 14} ${y - 22}H${x + 14}M${x} ${y - 22}V${y - 14}`, stroke: COLORS.screen, 'stroke-width': 4, fill: 'none' }));
      }
    }
    if (st.shot && shown[st.ball]) arrow(g, P(shown[st.ball]), HOOP, COLORS.shot, true, 'mShot');
    const ids = Object.keys(st.pos).sort((a, b) => (String(b)[0] === 'x') - (String(a)[0] === 'x'));
    for (const id of ids) {
      if (!shown[id]) continue;
      const [x, y] = P(shown[id]), opp = String(id)[0] === 'x';
      g.append(el('circle', { cx: x, cy: y, r: 15, fill: opp ? COLORS.them : COLORS.us, stroke: '#fff', 'stroke-width': 2 }));
      g.append(el('text', { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 700, fill: '#fff' }, String(id).replace('x', '')));
    }
    if (shown[st.ball]) {
      const [bx, by] = P(shown[st.ball]);
      g.append(el('circle', { cx: bx + 14, cy: by - 14, r: 7, fill: COLORS.ball, stroke: '#222', 'stroke-width': 1.5 }));
    }
  }

  // 단계 위치(좌우 반전 포함)
  const positions = (st, mirror) => { const p = {}; for (const k in st.pos) p[k] = [mirror ? 50 - st.pos[k][0] : st.pos[k][0], st.pos[k][1]]; return p; };

  // 범례 HTML (노트·전술판 공통)
  const LEGEND = '<span class="lg"><i style="background:#2a6df4"></i>우리 팀(번호)</span><span class="lg"><i style="background:#7b8494"></i>상대</span>' +
    '<span class="lg"><i style="background:#e8702a"></i>공</span><span class="lg"><b style="color:#2361b2">→</b> 이동·컷</span>' +
    '<span class="lg"><b style="color:#2361b2">〰→</b> 드리블</span><span class="lg"><b style="color:#d4554c">┄▶</b> 패스</span>' +
    '<span class="lg"><b style="color:#7b4bd6">┳</b> 스크린</span><span class="lg"><b style="color:#c89429">┄▶</b> 슛</span>';

  window.CourtDraw = { el, ensureDefs, frame, positions, LEGEND };
})();

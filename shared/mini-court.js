// 노트 안 미니 코트: 노트 본문 안에서 전술을 단계별로 재생한다. 그리기는 shared/court-draw.js.
// MiniCourt.mount(container, play, { link }) → 코트 + 조작 버튼 + 번호 단계(막히면 대안 포함)
(function () {
  'use strict';
  const CD = window.CourtDraw;
  const esc = window.SiteUtil.esc;

  function mount(box, play, opts = {}) {
    CD.ensureDefs();
    const steps = play.steps;
    let step = 0, mirror = false, timer = null, anim = null, shown = CD.positions(steps[0], false);
    box.innerHTML = `<div class="mini">
      <div class="mini-court"><svg viewBox="0 0 500 470" role="img" aria-label="${esc(play.name)} 코트"><g></g></svg>
        <p class="mini-note"></p>
        <div class="transport"><button type="button" data-m="first" title="처음으로">↺</button><button type="button" data-m="prev">←</button>
          <button type="button" class="primary" data-m="auto">▶ 재생</button><button type="button" data-m="next">→</button>
          <button type="button" data-m="mirror" title="좌우 반전">⇄</button><span class="count"></span></div>
        ${opts.link ? `<a class="mini-link" href="${opts.link}">큰 전술판에서 보기 →</a>` : ''}</div>
      <ol class="mini-steps">${steps.map((s) => `<li><span>${esc(s.note || '')}</span>${s.alt ? `<small class="alt">막히면: ${esc(s.alt)}</small>` : ''}</li>`).join('')}</ol>
    </div>`;
    const g = box.querySelector('g'), q = (m) => box.querySelector(`[data-m="${m}"]`);
    const posAt = (i) => CD.positions(steps[i], mirror);

    function render() {
      CD.frame(g, steps[step], step > 0 ? steps[step - 1] : null, posAt(Math.max(0, step - 1)), posAt(step), shown);
      box.querySelector('.mini-note').textContent = `${step + 1}. ${steps[step].note || ''}`;
      box.querySelector('.count').textContent = `${step + 1} / ${steps.length}`;
      box.querySelectorAll('.mini-steps li').forEach((li, i) => li.classList.toggle('cur', i === step));
    }
    function go(i) {
      if (i < 0 || i >= steps.length) return false;
      const from = { ...shown }, to = posAt(i);
      step = i;
      cancelAnimationFrame(anim);
      const t0 = performance.now();
      const tick = (t) => {
        const e = Math.min(1, (t - t0) / 700), k = e < .5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2;
        for (const id in to) { const f = from[id] || to[id]; shown[id] = [f[0] + (to[id][0] - f[0]) * k, f[1] + (to[id][1] - f[1]) * k]; }
        render();
        if (e < 1) anim = requestAnimationFrame(tick);
      };
      anim = requestAnimationFrame(tick);
      return true;
    }
    const stop = () => { clearInterval(timer); timer = null; q('auto').textContent = '▶ 재생'; };
    q('next').onclick = () => { stop(); go(step + 1); };
    q('prev').onclick = () => { stop(); go(step - 1); };
    q('first').onclick = () => { stop(); cancelAnimationFrame(anim); step = 0; shown = posAt(0); render(); };
    q('mirror').onclick = () => { mirror = !mirror; cancelAnimationFrame(anim); shown = posAt(step); render(); };
    q('auto').onclick = () => {
      if (timer) return stop();
      q('auto').textContent = '⏸ 정지';
      if (step >= steps.length - 1) { step = 0; shown = posAt(0); render(); }
      timer = setInterval(() => { if (!go(step + 1)) stop(); }, 1500);
    };
    box.querySelector('.mini-steps').onclick = (e) => { const li = e.target.closest('li'); if (li) { stop(); go([...li.parentNode.children].indexOf(li)); } };
    render();
    return { stop };
  }

  window.MiniCourt = { mount };
})();

// 추천 전술 화면: data/recommend.js 의 전술을 카드로 보여 주고, 고른 전술을 전술판 목록에 넣는다.
// 고른 목록은 이 기기(localStorage)에만 저장된다. court.js 보다 먼저 실행돼, 고른 전술을 window.PLAYS 에 미리 넣는다.
(function () {
  'use strict';
  const REC = window.RECOMMEND || { items: [], source: [] };
  const PLAYS = window.PLAYS = window.PLAYS || {};
  const KEY = 'bb-site-picked';
  const esc = window.SiteUtil.esc;
  const byId = Object.fromEntries(REC.items.map((r) => [r.id, r]));

  const picked = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]').filter((id) => byId[id])); } catch (e) { return new Set(); } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify([...s])); } catch (e) { /* 저장 불가 기기 */ } };
  const put = (id, flag) => { PLAYS[id] = { ...byId[id].play, [flag]: true }; };

  // 1) 고른 전술은 전술판이 뜨기 전에 목록에 넣는다. 주소가 ?play=rec-… 면 고르지 않았어도 미리보기로 넣는다.
  const mine = picked();
  mine.forEach((id) => put(id, 'picked'));
  const asked = new URLSearchParams(location.search).get('play');
  if (asked && byId[asked] && !PLAYS[asked]) put(asked, 'preview');

  // 2) 카드 화면
  function render() {
    const el = document.getElementById('recommend');
    if (!el) return;
    const sel = picked();
    const src = REC.source.map((s) => `<a href="${s.url}" target="_blank" rel="noopener noreferrer">${esc(s.name)} ↗</a>`).join(' · ');
    el.innerHTML = `<div class="rec-head"><div><p class="eyebrow">RECOMMENDED · 참고: ${src}</p><h2>내게 맞는 추천 전술</h2>
      <p class="muted">팀 플레이북(SSIT·MORE)에서 골밑 마무리·리바운드·패스가 강점인 4번 역할에 맞는 전술을 골랐습니다. <b>전술판에 추가</b>를 누르면 위 공격 목록에 ★로 들어갑니다(이 기기에만 저장).</p></div></div>
      <div class="cards rec-cards">${REC.items.map((r) => {
        const on = sel.has(r.id);
        return `<article class="card rec ${on ? 'on' : ''}"><span class="badge">${esc(r.call)}</span><h3>${esc(r.play.name)}</h3>
          <p class="rec-role">${esc(r.role)}</p><p>${esc(r.why)}</p>
          <div class="rec-actions"><button type="button" data-act="view" data-id="${esc(r.id)}">전술판에서 보기</button>
          <button type="button" class="${on ? '' : 'primary'}" data-act="toggle" data-id="${esc(r.id)}">${on ? '추가됨 ✓ (빼기)' : '전술판에 추가'}</button></div>
          <a class="rec-ref" href="${r.ref.url}" target="_blank" rel="noopener noreferrer">원본: ${esc(r.ref.label)} ↗</a></article>`;
      }).join('')}</div>`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-act]');
    if (!b || !byId[b.dataset.id] || !window.Board) return;
    const id = b.dataset.id, sel = picked();
    if (b.dataset.act === 'view') {
      if (!PLAYS[id]) put(id, 'preview');
      window.Board.load(id);
    } else if (sel.has(id)) {
      sel.delete(id); save(sel); delete PLAYS[id];
      window.Board.refresh();
    } else {
      sel.add(id); save(sel); put(id, 'picked');
      window.Board.load(id);
    }
    render();
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render); else render();
})();

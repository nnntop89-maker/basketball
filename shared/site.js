// 사이트 공통: 설정, 머리말 메뉴, 안전한 글자 출력, 짧은 마크다운 변환.
// 메뉴 권한: public 은 누구나, members 는 등록된 팀원만(shared/lock.js 로 복호화).
(function () {
  'use strict';
  const SITE = {
    team: 'OCEANS',
    subtitle: 'BASKETBALL',
    menus: [
      { id: 'plays', path: 'plays/', name: '전술판', access: 'public', desc: '단계별로 움직이는 공격·수비 플레이.' },
      { id: 'notes', path: 'notes/', name: '전술 노트', access: 'public', desc: '연습 계획과 전술 설명 모음.' },
      { id: 'games', path: 'games/', name: '경기 기록', access: 'members', desc: '경기 결과와 개인 기록 추세. 팀원 전용.' },
      { id: 'schedule', path: 'schedule/', name: '일정·공지', access: 'members', desc: '경기·연습 일정과 공지. 팀원 전용.' }
    ],
    links: [
      { name: 'SSIT 플레이북', url: 'https://bjpark-lab.github.io/basketball/ssit/' },
      { name: 'MORE 플레이북', url: 'https://bjpark-lab.github.io/basketball/more/' }
    ]
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 링크는 http(s)·상대 주소만 허용한다. 그 밖(javascript: 등)은 글자로만 남긴다.
  function inline(t) {
    t = esc(t);
    t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
    t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, url) => {
      const raw = url.replace(/&amp;/g, '&');
      if (!/^(https?:\/\/|\.{0,2}\/|\?|#)/.test(raw)) return txt;
      const ext = /^https?:/.test(raw) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${url}"${ext}>${txt}</a>`;
    });
    return t;
  }
  function markdown(src) {
    const out = [];
    let list = null, para = [];
    const flush = () => {
      if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; }
      if (list) { out.push(`</${list}>`); list = null; }
    };
    for (const line of String(src || '').split(/\r?\n/)) {
      const h = line.match(/^(#{1,3})\s+(.*)/);
      const ul = line.match(/^\s*[-*]\s+(.*)/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
      if (!line.trim()) { flush(); continue; }
      if (h) { flush(); const n = h[1].length + 1; out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue; }
      if (ul || ol) {
        if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; }
        const kind = ul ? 'ul' : 'ol';
        if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; }
        out.push('<li>' + inline((ul || ol)[1]) + '</li>');
        continue;
      }
      if (list) { out.push(`</${list}>`); list = null; }
      para.push(line.trim());
    }
    flush();
    return out.join('\n');
  }

  // 머리말: <header id="masthead" data-root="../" data-active="plays"></header>
  function masthead() {
    const el = document.getElementById('masthead');
    if (!el) return;
    const root = el.dataset.root || './';
    const active = el.dataset.active || '';
    const menu = SITE.menus.map((m) =>
      `<a href="${root}${m.path}" class="${m.id === active ? 'active' : ''}">${esc(m.name)}${m.access === 'members' ? '<span class="lock-mark" title="팀원 전용">🔒</span>' : ''}</a>`
    ).join('');
    el.className = 'masthead';
    el.innerHTML = `<a class="brand" href="${root}"><span class="brand-mark">${esc(SITE.team[0])}</span><span><strong>${esc(SITE.team)}</strong><small>${esc(SITE.subtitle)}</small></span></a><nav class="menu" aria-label="메뉴">${menu}</nav>`;
    const foot = document.getElementById('footer');
    if (foot) {
      foot.className = 'footer';
      foot.innerHTML = `<span>${esc(SITE.team)} ${esc(SITE.subtitle)}</span><span>${SITE.links.map((l) => `<a href="${l.url}" target="_blank" rel="noopener noreferrer">${esc(l.name)} ↗</a>`).join(' · ')}</span>`;
    }
  }

  window.SITE = SITE;
  window.SiteUtil = { esc, markdown, inline };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', masthead); else masthead();
})();

// 팀원 전용 메뉴의 잠금 해제.
// 데이터는 tools/site.py build 가 메뉴별로 암호화해 data/private/<메뉴>.enc.json 에 둔다.
//  - 메뉴마다 새 데이터 키(AES-256-GCM)로 내용을 암호화한다.
//  - 그 데이터 키를 팀원마다 각자 비밀번호(PBKDF2-SHA256)로 감싸 slots 에 넣는다. 권한 없는 팀원은 slot 이 없다.
//  - 아이디는 해시(slot id)로만 저장해 공개 파일에 이름이 보이지 않게 한다.
// 공개 저장소에 올라가므로, 비밀번호가 없으면 내용을 읽을 수 없는 것이 이 설계의 전부다(서버 인증 아님).
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const subtle = () => (root.crypto || globalThis.crypto).subtle;

  async function slotId(id) {
    const h = await subtle().digest('SHA-256', enc.encode('bb-site|' + String(id).trim().toLowerCase()));
    return [...new Uint8Array(h)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function unlock(bundle, id, password) {
    const slot = bundle.slots[await slotId(id)];
    if (!slot) throw new Error('denied');
    const aad = enc.encode(bundle.section);
    const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const kek = await subtle().deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt: b64(slot.salt), iterations: bundle.kdf.iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let raw;
    try { raw = await subtle().decrypt({ name: 'AES-GCM', iv: b64(slot.iv), additionalData: aad }, kek, b64(slot.key)); }
    catch (e) { throw new Error('denied'); }
    const key = await subtle().importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: b64(bundle.iv), additionalData: aad }, key, b64(bundle.data));
    return JSON.parse(dec.decode(plain));
  }

  // 화면: 로그인 폼 → 성공하면 render(data). 아이디·비밀번호는 이 탭(sessionStorage)에만 기억한다.
  const CRED = 'bb-site-cred';
  function mount({ section, url, el, render }) {
    const esc = root.SiteUtil.esc;
    let bundle = null;
    const saved = () => { try { return JSON.parse(sessionStorage.getItem(CRED) || 'null'); } catch (e) { return null; } };

    function showForm(msg) {
      el.innerHTML = `<form class="panel lockbox" autocomplete="on">
        <h2>🔒 팀원 전용</h2><p class="muted">등록된 팀원만 볼 수 있는 메뉴입니다. 받은 아이디와 비밀번호를 넣어 주세요.</p>
        <label for="lk-id">아이디</label><input id="lk-id" name="username" autocomplete="username" required>
        <label for="lk-pw">비밀번호</label><input id="lk-pw" name="password" type="password" autocomplete="current-password" required>
        <p class="error" role="alert">${esc(msg || '')}</p>
        <button class="primary" type="submit">열기</button></form>`;
      el.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.target.querySelector('button');
        btn.disabled = true; btn.textContent = '확인 중…';
        await tryOpen(el.querySelector('#lk-id').value, el.querySelector('#lk-pw').value, true);
      });
    }

    async function tryOpen(id, pw, fromForm) {
      try {
        const data = await unlock(bundle, id, pw);
        sessionStorage.setItem(CRED, JSON.stringify({ id, pw }));
        el.innerHTML = `<div class="session"><span>${esc(id)} 님으로 보는 중</span><button type="button" id="lk-out">닫기</button></div><div id="lk-body"></div>`;
        el.querySelector('#lk-out').onclick = () => { sessionStorage.removeItem(CRED); showForm(''); };
        render(data, el.querySelector('#lk-body'), bundle);
      } catch (e) {
        if (fromForm) showForm('아이디나 비밀번호가 맞지 않거나, 이 메뉴를 볼 권한이 없습니다.');
        else showForm('');
      }
    }

    el.innerHTML = '<p class="empty">불러오는 중…</p>';
    fetch(url, { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((b) => {
        if (b.section !== section) throw new Error('section');
        bundle = b;
        const c = saved();
        if (c) tryOpen(c.id, c.pw, false); else showForm('');
      })
      .catch(() => { el.innerHTML = '<p class="empty">데이터가 아직 없습니다.</p>'; });
  }

  const api = { slotId, unlock, mount };
  root.SiteLock = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

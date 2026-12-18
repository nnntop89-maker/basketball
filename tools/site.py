# -*- coding: utf-8 -*-
"""농구 사이트 관리 도구 (빌드·검사·팀원 권한·반영).

메뉴 권한
  공개(누구나): 전술판(data/plays.js), 전술 노트(content/notes/*.md → data/notes.js)
  팀원 전용   : 경기 기록(games), 일정·공지(schedule)
               원본은 비공개 폴더(basketball-tactics-board/site-private/)에만 두고,
               사이트에는 메뉴별로 암호화한 data/private/<메뉴>.enc.json 만 올린다.

팀원 명단·비밀번호는 저장소 밖(C:/dev_env/basketball-site/members.json)에 둔다.
  python tools/site.py member add <아이디> [--label "표시 이름"] [--sections games,schedule] [--show]
  python tools/site.py member list            # 비밀번호는 보이지 않음
  python tools/site.py member show <아이디>   # 비밀번호 확인 (팀원에게 전달할 때, PC 에서 사용자만)
  python tools/site.py member reset <아이디>  # 새 비밀번호 발급
  python tools/site.py member remove <아이디> # 권한 회수 (그 뒤 build·publish 필요)
  python tools/site.py member access <아이디> --sections schedule   # 볼 수 있는 메뉴 변경
  (reset·add 에 --password 또는 환경변수 BB_SITE_NEW_PASSWORD 로 비밀번호 지정 가능)
  텔레그램: 농구 봇에서 /팀원 … (브리지가 이 명령을 대신 실행한다)

  python tools/site.py build [--force]  # 노트 목록 생성 + 팀원 전용 메뉴 암호화
  python tools/site.py check [--ci]     # 형식·개인정보·평문 유출 검사 (--ci: 비밀값 없이 가능한 검사만)
  python tools/site.py publish [--note "한 줄"]  # check → build → check → data·content 만 커밋 → 푸시 승인 요청
  python tools/site.py calendar [--publish]      # 캘린더 [농구] 일정을 일정·공지 메뉴에 맞춤 (calendar_sync.py 가 매일 아침 호출)
"""
import argparse
import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
HOME = SITE.parent
PRIVATE_SRC = Path(os.environ.get("BB_SITE_PRIVATE", HOME / "basketball-tactics-board" / "site-private"))
MEMBERS = Path(os.environ.get("BB_SITE_MEMBERS", "C:/dev_env/basketball-site/members.json"))
SECTIONS = {"games": "games.json", "schedule": "schedule.json"}
ITER = 600_000
NOTES_DIR = SITE / "content" / "notes"
NOTES_JS = SITE / "data" / "notes.js"
ENC_DIR = SITE / "data" / "private"
PUBLIC_FILES = ["data/plays.js", "data/notes.js", "data/practice.js", "data/recommend.js"]  # 내용이 바뀌는 공개 데이터(화면 코드는 제외)
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PII = [(re.compile(r"01[016789][- .]?\d{3,4}[- .]?\d{4}"), "전화번호"), (re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"), "이메일")]


class Fail(Exception):
    pass


# ---------------- 팀원 ----------------
def load_members(required=True):
    if not MEMBERS.exists():
        if required:
            raise Fail(f"팀원 명단이 없습니다: {MEMBERS}  →  python tools/site.py member add <아이디>")
        return None
    return json.loads(MEMBERS.read_text(encoding="utf-8"))


def save_members(m):
    MEMBERS.parent.mkdir(parents=True, exist_ok=True)
    MEMBERS.write_text(json.dumps(m, ensure_ascii=False, indent=1), encoding="utf-8")


def new_password():
    # 헷갈리는 글자(0 O 1 l I)를 뺀 12자, 약 70비트
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    raw = "".join(secrets.choice(alphabet) for _ in range(12))
    return f"{raw[:4]}-{raw[4:8]}-{raw[8:]}"


def chosen_password(a):
    # 지정 비밀번호: --password 또는 환경변수 BB_SITE_NEW_PASSWORD(명령줄에 남기지 않을 때). 없으면 자동 생성.
    pw = a.password or os.environ.get("BB_SITE_NEW_PASSWORD") or ""
    if not pw:
        return new_password()
    if len(pw) < 8 or any(c.isspace() for c in pw):
        raise Fail("비밀번호는 공백 없이 8자 이상으로 정해 주세요")
    return pw


def parse_sections(s):
    alias = {"기록": "games", "경기": "games", "일정": "schedule", "공지": "schedule", "전체": "games,schedule", "all": "games,schedule"}
    secs = []
    for part in s.split(","):
        for v in alias.get(part.strip(), part.strip()).split(","):
            if v and v not in secs:
                secs.append(v)
    bad = [v for v in secs if v not in SECTIONS]
    if bad or not secs:
        raise Fail(f"메뉴는 games(기록), schedule(일정), 전체 중에서 골라 주세요: {s}")
    return secs


def norm_id(s):
    s = s.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]{1,31}", s):
        raise Fail("아이디는 영문 소문자·숫자·_.- 2~32자로 정해 주세요")
    return s


def cmd_member(a):
    m = load_members(required=False) or {"secret": secrets.token_hex(32), "privateWords": [], "members": []}
    by = {x["id"]: x for x in m["members"]}
    if a.action == "list":
        if not m["members"]:
            print("등록된 팀원이 없습니다.")
        for x in m["members"]:
            print(f"- {x['id']} ({x.get('label', '')}) : {', '.join(x['sections'])}")
        return
    if not a.id:
        raise Fail("아이디를 적어 주세요")
    mid = norm_id(a.id)
    if a.action == "add":
        if mid in by:
            raise Fail(f"이미 있는 아이디입니다: {mid}")
        secs = parse_sections(a.sections)
        x = {"id": mid, "label": a.label or mid, "sections": secs, "password": chosen_password(a)}
        m["members"].append(x)
        save_members(m)
        print(f"추가: {mid} → {', '.join(secs)}. build·publish 뒤부터 열립니다.")
        print(f"비밀번호: {x['password']}" if a.show else f"비밀번호 확인: python tools/site.py member show {mid}")
    elif a.action == "access":
        if mid not in by:
            raise Fail(f"없는 아이디: {mid}")
        by[mid]["sections"] = parse_sections(a.sections)
        save_members(m)
        print(f"권한 변경: {mid} → {', '.join(by[mid]['sections'])}. build·publish 뒤 적용됩니다.")
    elif a.action == "show":
        if mid not in by:
            raise Fail(f"없는 아이디: {mid}")
        print(f"아이디 {mid} / 비밀번호 {by[mid]['password']} / 메뉴 {', '.join(by[mid]['sections'])}")
    elif a.action == "reset":
        if mid not in by:
            raise Fail(f"없는 아이디: {mid}")
        by[mid]["password"] = chosen_password(a)
        save_members(m)
        print(f"비밀번호를 바꿨습니다: {mid} (build·publish 뒤 적용)")
        print(f"비밀번호: {by[mid]['password']}" if a.show else f"확인: python tools/site.py member show {mid}")
    elif a.action == "remove":
        if mid not in by:
            raise Fail(f"없는 아이디: {mid}")
        m["members"] = [x for x in m["members"] if x["id"] != mid]
        save_members(m)
        print(f"삭제: {mid}. build·publish 하면 새 키로 다시 암호화되어 앞으로의 내용은 못 봅니다.")


# ---------------- 데이터 검사 ----------------
def need(cond, msg):
    if not cond:
        raise Fail(msg)


def triple(v, where):
    need(isinstance(v, list) and len(v) == 2 and all(isinstance(n, int) and n >= 0 for n in v) and v[0] <= v[1],
         f"{where}: [성공, 시도] 형식이어야 합니다 (성공 ≤ 시도)")


def check_line(me, w):
    for k in ("min", "pts", "reb", "ast", "stl", "blk", "to", "oreb", "dreb", "pf", "eff"):
        if k in me:
            need(isinstance(me[k], (int, float)) and me[k] >= 0, f"{w}.{k}: 0 이상 숫자")
    if "pm" in me:
        need(isinstance(me["pm"], (int, float)), f"{w}.pm: 숫자")
    for k in ("fg2", "fg3", "ft"):
        if k in me:
            triple(me[k], f"{w}.{k}")
    if all(k in me for k in ("pts", "fg2", "fg3", "ft")):
        calc = me["fg2"][0] * 2 + me["fg3"][0] * 3 + me["ft"][0]
        need(calc == me["pts"], f"{w}: 득점 {me['pts']} ≠ 2점×2+3점×3+자유투 = {calc}. 기록표를 다시 확인하세요")
    if all(k in me for k in ("oreb", "dreb", "reb")):
        need(me["oreb"] + me["dreb"] == me["reb"], f"{w}: 리바운드 {me['reb']} ≠ 공격 {me['oreb']} + 수비 {me['dreb']}")


def validate_games(d):
    # 경기: date(YYYY-MM-DD) 또는 event(기록지의 경기 이름, 날짜를 모를 때) 중 하나는 있어야 한다. 날짜를 지어내지 않는다.
    need(isinstance(d.get("games"), list), "games.json: games 배열이 필요합니다")
    for i, g in enumerate(d["games"]):
        w = f"games[{i}]"
        need(g.get("date") or g.get("event"), f"{w}: date 또는 event 가 필요합니다")
        if g.get("date"):
            need(DATE.match(str(g["date"])), f"{w}.date: YYYY-MM-DD")
        need(g.get("result") in (None, "W", "L", "D"), f"{w}.result: W, L, D 중 하나")
        if "score" in g:
            need(isinstance(g["score"], list) and len(g["score"]) == 2, f"{w}.score: [우리, 상대]")
        if g.get("me"):
            check_line(g["me"], f"{w}.me")
    for i, s in enumerate(d.get("seasons", [])):
        w = f"seasons[{i}]"
        need(s.get("name") and isinstance(s.get("gp"), int) and s["gp"] > 0, f"{w}: name·gp 필요")
        check_line(s.get("totals", {}), f"{w}.totals")


def validate_schedule(d):
    need(isinstance(d.get("events", []), list) and isinstance(d.get("notices", []), list), "schedule.json: events·notices 배열")
    for i, e in enumerate(d.get("events", [])):
        need(DATE.match(str(e.get("date", ""))), f"events[{i}].date: YYYY-MM-DD")
        need(isinstance(e.get("title"), str) and e["title"].strip(), f"events[{i}].title 필요")
    for i, n in enumerate(d.get("notices", [])):
        need(DATE.match(str(n.get("date", ""))), f"notices[{i}].date: YYYY-MM-DD")
        need(isinstance(n.get("title"), str) and n["title"].strip(), f"notices[{i}].title 필요")


VALIDATE = {"games": validate_games, "schedule": validate_schedule}


# ---------------- 노트 ----------------
NOTE_CATEGORIES = ["하프코트 세트", "모션", "지역방어 공략", "속공·압박 탈출", "인바운드", "수비", "기본기"]
PRACTICE_DIR = SITE / "content" / "practice"
PRACTICE_JS = SITE / "data" / "practice.js"
SLOT = re.compile(r"^-\s*(\d{1,3})\s*분\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*(?:\|\s*(note|play):([\w-]+)\s*)?$")


def split_front(p):
    text = p.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    meta, body = {}, text
    if text.startswith("---\n"):
        end = text.find("\n---", 4)
        need(end > 0, f"{p.name}: 머리말(---) 끝이 없습니다")
        for line in text[4:end].splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = text[end + 4:].lstrip("\n")
    need(re.fullmatch(r"[a-z0-9][a-z0-9-]*", p.stem), f"{p.name}: 파일 이름은 영문 소문자·숫자·- 만")
    need(meta.get("title"), f"{p.name}: title 필요")
    date = meta.get("date") or p.stem[:10]
    need(DATE.match(date), f"{p.name}: date(YYYY-MM-DD) 필요")
    return meta, body, date


def parse_note(p):
    # 머리말: title, date, category(NOTE_CATEGORIES 중 하나), tags(쉼표), play(전술판·추천 전술 id), video(https 주소, 쉼표)
    meta, body, date = split_front(p)
    cat = meta.get("category", "")
    need(cat in NOTE_CATEGORIES, f"{p.name}: category 는 {NOTE_CATEGORIES} 중 하나")
    tags = [t.strip() for t in meta.get("tags", "").strip("[]").split(",") if t.strip()]
    videos = [v.strip() for v in meta.get("video", "").split(",") if v.strip()]
    for v in videos:
        need(v.startswith("https://"), f"{p.name}: video 는 https 주소만")
    n = {"slug": p.stem, "date": date, "title": meta["title"], "category": cat, "tags": tags, "body": body.strip()}
    if meta.get("play"):
        n["play"] = meta["play"]
    if videos:
        n["video"] = videos
    return n


def parse_practice(p):
    # 연습 계획: 머리말 title, date, focus(한 줄) / 본문의 "- 10분 | 제목 | 설명 | note:노트이름 또는 play:전술id" 줄이 시간표, 나머지는 메모
    meta, body, date = split_front(p)
    slots, memo = [], []
    for line in body.splitlines():
        if line.lstrip().startswith("-") and "분" in line and "|" in line:
            m = SLOT.match(line.strip())
            need(m, f"{p.name}: 시간표 줄 형식은 '- 10분 | 제목 | 설명 | note:이름(선택)' 입니다 → {line.strip()}")
            s = {"min": int(m.group(1)), "title": m.group(2), "desc": m.group(3)}
            if m.group(4):
                s[m.group(4)] = m.group(5)
            slots.append(s)
        else:
            memo.append(line)
    need(slots, f"{p.name}: 시간표 줄이 없습니다")
    return {"slug": p.stem, "date": date, "title": meta["title"], "focus": meta.get("focus", ""),
            "total": sum(s["min"] for s in slots), "slots": slots, "memo": "\n".join(memo).strip()}


def notes_js():
    notes = [parse_note(p) for p in sorted(NOTES_DIR.glob("*.md"))]
    notes.sort(key=lambda n: (n["date"], n["slug"]), reverse=True)
    return "// 자동 생성: python tools/site.py build (원본은 content/notes/*.md). 직접 고치지 마세요.\nwindow.SITE_NOTES = " + \
        json.dumps(notes, ensure_ascii=False, indent=1) + ";\nwindow.NOTE_CATEGORIES = " + json.dumps(NOTE_CATEGORIES, ensure_ascii=False) + ";\n"


def practice_js():
    plans = [parse_practice(p) for p in sorted(PRACTICE_DIR.glob("*.md"))]
    slugs = {p.stem for p in NOTES_DIR.glob("*.md")}
    for pl in plans:
        for s in pl["slots"]:
            need("note" not in s or s["note"] in slugs, f"{pl['slug']}: 없는 노트 {s.get('note')}")
    plans.sort(key=lambda n: (n["date"], n["slug"]), reverse=True)
    return "// 자동 생성: python tools/site.py build (원본은 content/practice/*.md). 직접 고치지 마세요.\nwindow.SITE_PRACTICE = " + \
        json.dumps(plans, ensure_ascii=False, indent=1) + ";\n"


# ---------------- 암호화 ----------------
def b64(b):
    return base64.b64encode(b).decode()


def slot_id(mid):
    return hashlib.sha256(("bb-site|" + mid.strip().lower()).encode()).hexdigest()[:16]


def encrypt_section(section, plain_bytes, members, secret, force):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

    allowed = sorted((x for x in members if section in x["sections"]), key=lambda x: x["id"])
    need(allowed, f"{section}: 이 메뉴를 볼 팀원이 없습니다 (member add ... --sections {section})")
    # 내용·명단·비밀번호가 그대로면 다시 암호화하지 않는다(매번 커밋 차이가 생기지 않게). 지문은 비밀값으로 HMAC.
    fp_src = section.encode() + b"\0" + plain_bytes + b"\0" + json.dumps(
        [[x["id"], x["password"]] for x in allowed]).encode() + b"\0" + str(ITER).encode()
    fp = hmac.new(bytes.fromhex(secret), fp_src, hashlib.sha256).hexdigest()[:32]
    out = ENC_DIR / f"{section}.enc.json"
    if out.exists() and not force:
        try:
            if json.loads(out.read_text(encoding="utf-8")).get("fp") == fp:
                return out, False
        except ValueError:
            pass
    aad = section.encode()
    dek = AESGCM.generate_key(bit_length=256)
    iv = os.urandom(12)
    data = AESGCM(dek).encrypt(iv, plain_bytes, aad)
    slots = {}
    for x in allowed:
        salt = os.urandom(16)
        kek = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITER).derive(x["password"].encode())
        wiv = os.urandom(12)
        slots[slot_id(x["id"])] = {"salt": b64(salt), "iv": b64(wiv), "key": b64(AESGCM(kek).encrypt(wiv, dek, aad))}
    bundle = {"v": 1, "section": section, "kdf": {"name": "PBKDF2", "hash": "SHA-256", "iter": ITER},
              "slots": slots, "iv": b64(iv), "data": b64(data), "fp": fp}
    ENC_DIR.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(bundle, indent=1) + "\n", encoding="utf-8")
    return out, True


def load_private(section):
    p = PRIVATE_SRC / SECTIONS[section]
    need(p.exists(), f"원본이 없습니다: {p}")
    d = json.loads(p.read_text(encoding="utf-8-sig"))
    VALIDATE[section](d)
    d.setdefault("updated", dt.date.today().isoformat())
    return d


def cmd_build(a):
    NOTES_JS.write_text(notes_js(), encoding="utf-8")
    PRACTICE_JS.write_text(practice_js(), encoding="utf-8")
    print(f"노트 {len(list(NOTES_DIR.glob('*.md')))}개, 연습 계획 {len(list(PRACTICE_DIR.glob('*.md')))}개 → data/notes.js, data/practice.js")
    m = load_members()
    for section in SECTIONS:
        d = load_private(section)
        plain = json.dumps(d, ensure_ascii=False, sort_keys=True).encode()
        out, changed = encrypt_section(section, plain, m["members"], m["secret"], a.force)
        print(f"{section}: {'암호화함' if changed else '변경 없음'} → {out.relative_to(SITE)}")


# ---------------- 검사 ----------------
def cmd_check(a):
    problems = []

    def bad(msg):
        problems.append(msg)

    # 1) 노트 목록이 원본과 같은지
    try:
        if not NOTES_JS.exists() or NOTES_JS.read_text(encoding="utf-8").replace("\r\n", "\n") != notes_js():
            bad("data/notes.js 가 content/notes 와 다릅니다 → python tools/site.py build")
        if not PRACTICE_JS.exists() or PRACTICE_JS.read_text(encoding="utf-8").replace("\r\n", "\n") != practice_js():
            bad("data/practice.js 가 content/practice 와 다릅니다 → python tools/site.py build")
    except Fail as e:
        bad(str(e))

    # 2) data/private 에는 암호화 파일만, 형식 확인
    for p in ENC_DIR.glob("*"):
        if not p.name.endswith(".enc.json"):
            bad(f"data/private 에 암호화되지 않은 파일: {p.name}")
    for section in SECTIONS:
        p = ENC_DIR / f"{section}.enc.json"
        if not p.exists():
            bad(f"{p.relative_to(SITE)} 없음 → build")
            continue
        b = json.loads(p.read_text(encoding="utf-8"))
        if set(b) != {"v", "section", "kdf", "slots", "iv", "data", "fp"} or b["section"] != section or b["kdf"]["iter"] < 300_000 or not b["slots"]:
            bad(f"{p.name}: 암호화 형식이 맞지 않습니다")

    # 3) 저장소에 평문 원본·명단이 들어가지 않았는지
    for p in SITE.rglob("*"):
        if ".git" in p.parts:
            continue
        if p.name in ("members.json", "games.json", "schedule.json") or "site-private" in p.parts:
            bad(f"비공개 파일이 사이트 폴더에 있습니다: {p.relative_to(SITE)}")

    # 4) 공개 파일에 개인정보가 없는지 (전화번호·이메일, 그리고 명단의 팀원 아이디·이름·privateWords)
    words = []
    m = None if a.ci else load_members(required=False)
    if m:
        words = [w for x in m["members"] for w in (x["id"], x.get("label", ""))] + m.get("privateWords", [])
        words = [w for w in words if len(w) >= 2]
    public = [SITE / f for f in PUBLIC_FILES] + sorted(NOTES_DIR.glob("*.md")) + sorted(PRACTICE_DIR.glob("*.md"))
    for p in public:
        if not p.exists():
            continue
        t = p.read_text(encoding="utf-8")
        for rx, what in PII:
            if rx.search(t):
                bad(f"{p.relative_to(SITE)}: {what}처럼 보이는 글자가 있습니다")
        for w in words:
            if re.search(r"(?<![\w])" + re.escape(w) + r"(?![\w])", t, re.I):
                bad(f"{p.relative_to(SITE)}: 팀원 이름·아이디(명단의 단어)가 공개 파일에 있습니다")
                break

    # 5) 비공개 원본 형식 (PC 에서만)
    if not a.ci:
        for section in SECTIONS:
            try:
                load_private(section)
            except Fail as e:
                bad(str(e))

    # 6) 전술판 데이터 (node 가 있으면)
    node = shutil.which("node")
    if node:
        r = subprocess.run([node, str(SITE / "tests" / "validate.cjs")], capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            bad("tests/validate.cjs 실패:\n" + (r.stdout + r.stderr).strip())
    elif not a.ci:
        print("참고: node 가 없어 전술판 데이터 검사는 건너뜀")

    if problems:
        raise Fail("검사 실패:\n- " + "\n- ".join(problems))
    print("검사 통과")


# ---------------- 캘린더 ----------------
CALENDAR = Path(os.environ.get("BB_CALENDAR", "C:/dev_env/calendar/basketball.json"))


def event_kind(title):
    if re.search(r"경기|대회|리그|플레이오프|시합|토너먼트", title):
        return "경기"
    if re.search(r"연습|훈련|레슨|픽업", title):
        return "연습"
    return "농구"


def cmd_calendar(a):
    """캘린더의 [농구] 일정(calendar_sync.py 가 만든 basketball.json)을 schedule.json 에 맞춘다.
    가져온 기간(from~to) 안의 캘린더 일정은 캘린더 기준으로 바꾸고(지워진 일정은 빠짐), 기간 밖·직접 넣은 일정은 그대로 둔다.
    장소는 넣지 않는다(공개 저장소에 암호문이 영구히 남으므로). 사용자가 직접 schedule.json 에 적은 것만 보인다."""
    need(CALENDAR.exists(), f"캘린더 파일이 없습니다: {CALENDAR} (calendar_sync.py 를 먼저 실행)")
    cal = json.loads(CALENDAR.read_text(encoding="utf-8"))
    start, end = cal["from"], cal["to"]
    path = PRIVATE_SRC / SECTIONS["schedule"]
    d = json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else {"events": [], "notices": []}
    keep = [e for e in d.get("events", []) if e.get("source") != "calendar" or not (start <= e["date"] < end)]
    fresh = []
    for e in cal.get("events", []):
        ev = {"date": e["date"], "title": e["title"], "kind": event_kind(e["title"]), "source": "calendar"}
        if e.get("start") and e["start"] != "종일":
            ev["time"] = e["start"] + (f"~{e['end']}" if e.get("end") else "")
        fresh.append(ev)
    new_events = sorted(keep + fresh, key=lambda e: (e["date"], e.get("time", ""), e["title"]))
    sig = lambda evs: json.dumps(evs, ensure_ascii=False, sort_keys=True)
    if sig(new_events) == sig(d.get("events", [])):
        print(f"캘린더 [농구] 일정 {len(fresh)}건: 바뀐 것 없음")
        return
    d["events"] = new_events
    d["updated"] = dt.date.today().isoformat()
    validate_schedule(d)
    path.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"캘린더 [농구] 일정 {len(fresh)}건 반영 ({start}~{end})")
    if a.publish:
        cmd_publish(argparse.Namespace(note="캘린더 [농구] 일정 반영"))


# ---------------- 반영 ----------------
def git(*args):
    r = subprocess.run(["git", "-C", str(SITE), *args], capture_output=True, text=True, encoding="utf-8")
    return r.returncode, (r.stdout + r.stderr).strip()


def cmd_publish(a):
    ns = argparse.Namespace(ci=False, force=False)
    cmd_build(ns)
    cmd_check(ns)
    rc, out = git("diff", "--cached", "--name-only")
    need(rc == 0 and not out, "이미 스테이징된 변경이 있습니다. 사이트 폴더를 사용자가 정리해야 합니다:\n" + out)
    git("add", "--", "data", "content")
    rc, staged = git("diff", "--cached", "--name-only")
    files = [f for f in staged.splitlines() if f]
    if not files:
        print("바뀐 내용이 없어 커밋하지 않았습니다.")
        return
    outside = [f for f in files if not f.startswith(("data/", "content/"))]
    if outside:
        git("reset", "-q")
        raise Fail(f"data·content 밖 파일이 섞였습니다: {outside}")
    msg = "사이트 반영" + (f": {a.note}" if a.note else "")
    rc, out = git("commit", "-q", "-m", msg)
    need(rc == 0, "커밋 실패: " + out)
    print(f"커밋함 ({len(files)}개 파일): {msg}")
    rc, remote = git("remote", "get-url", "origin")
    if rc:
        print("원격 저장소가 아직 없어 푸시 승인 요청은 만들지 않았습니다(사용자가 GitHub 저장소를 만든 뒤 가능).")
        return
    req = HOME / "MainassistantAI" / "tools" / "request_push.py"
    r = subprocess.run([sys.executable, str(req), SITE.name] + (["--note", a.note] if a.note else []),
                       capture_output=True, text=True, encoding="utf-8")
    print((r.stdout + r.stderr).strip())


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="농구 사이트 관리")
    sub = ap.add_subparsers(dest="cmd", required=True)
    pm = sub.add_parser("member")
    pm.add_argument("action", choices=["add", "list", "show", "reset", "remove", "access"])
    pm.add_argument("--password", help="지정 비밀번호(add·reset). 생략하면 자동 생성")
    pm.add_argument("id", nargs="?")
    pm.add_argument("--label")
    pm.add_argument("--sections", default="games,schedule")
    pm.add_argument("--show", action="store_true", help="add·reset 때 비밀번호를 바로 출력")
    pb = sub.add_parser("build")
    pb.add_argument("--force", action="store_true")
    pc = sub.add_parser("check")
    pc.add_argument("--ci", action="store_true")
    pcal = sub.add_parser("calendar")
    pcal.add_argument("--publish", action="store_true", help="바뀌면 바로 publish")
    pp = sub.add_parser("publish")
    pp.add_argument("--note", default="")
    a = ap.parse_args()
    try:
        {"member": cmd_member, "build": cmd_build, "check": cmd_check, "publish": cmd_publish, "calendar": cmd_calendar}[a.cmd](a)
    except Fail as e:
        print(e, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()

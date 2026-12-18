# OCEANS Basketball 사이트

전술판과 전술 노트는 누구나, 경기 기록과 일정·공지는 등록된 팀원만 볼 수 있는 정적 사이트입니다.
GitHub Pages(Actions 배포)로 올리며, 빌드 도구 없이 HTML·JS 만으로 동작합니다.
구성과 배포 방식은 [bjpark-lab/basketball](https://github.com/bjpark-lab/basketball)을 참고했고, 코드는 새로 작성했습니다.

## 메뉴와 권한

| 메뉴 | 주소 | 권한 | 고치는 곳 |
|---|---|---|---|
| 전술판 | `plays/` | 공개 | `data/plays.js` (개인 전술판과 같은 형식) |
| 전술 노트 | `notes/` | 공개 | `content/notes/YYYY-MM-DD-이름.md` → build 가 `data/notes.js` 생성 |
| 경기 기록 | `games/` | 팀원 전용 | 비공개 원본 `basketball-tactics-board/site-private/games.json` |
| 일정·공지 | `schedule/` | 팀원 전용 | 비공개 원본 `basketball-tactics-board/site-private/schedule.json` |

팀원 전용 메뉴의 동작
- 원본은 비공개 저장소에만 있고, 이 저장소에는 `data/private/<메뉴>.enc.json`(암호문)만 올라갑니다.
- 메뉴마다 데이터 키(AES-256-GCM)로 암호화하고, 그 키를 팀원별 비밀번호(PBKDF2-SHA256 60만 회)로 감싸 둡니다. 권한이 없는 메뉴는 그 팀원 몫의 키가 아예 없습니다.
- 브라우저가 아이디·비밀번호로 직접 풀어서 보여 줍니다(서버 없음). 아이디는 해시로만 저장돼 공개 파일에 명단이 보이지 않습니다.
- 팀원 명단·비밀번호: 저장소 밖 `C:/dev_env/basketball-site/members.json`.

알아 둘 한계
- 서버 로그인 방식이 아니라 "비밀번호가 없으면 못 읽는 암호문"입니다. 비밀번호가 새면 그 사람 권한으로 읽힙니다 → `member reset` 후 publish.
- 팀원을 빼면 다음 publish 부터 새 키로 암호화되지만, 이전에 올라간 암호문(git 이력)은 그 사람이 예전 비밀번호로 계속 풀 수 있습니다. 민감한 내용은 처음부터 올리지 않는 것이 원칙입니다.

## 명령 (`python tools/site.py …`)

| 명령 | 하는 일 |
|---|---|
| `member add <아이디> [--label 이름] [--sections games,schedule]` | 팀원 추가(비밀번호 자동 생성) |
| `member list` / `member show <아이디>` | 명단 보기 / 비밀번호 확인(팀원에게 전달할 때) |
| `member reset <아이디>` / `member remove <아이디>` | 비밀번호 재발급 / 권한 회수 |
| `build [--force]` | 노트 목록 생성, 팀원 전용 메뉴 암호화(내용·명단이 그대로면 건너뜀) |
| `check [--ci]` | 형식, 평문 유출, 공개 파일의 개인정보(전화·이메일·명단 단어) 검사 |
| `publish [--note "한 줄"]` | build → check → `data/`·`content/` 만 커밋 → 메인 봇으로 푸시 승인 요청 |

`members.json` 의 `privateWords` 에 실명 등을 넣어 두면 공개 파일에 그 단어가 있을 때 check 가 막습니다.

## 처음 올리기 (사용자)
1. GitHub 에 공개 저장소를 만들고 연결: `gh repo create nnntop89-maker/basketball-site --public --source . --push` (주소는 원하는 이름으로)
2. 저장소 Settings → Pages → Source: GitHub Actions
3. 배포 주소: `https://nnntop89-maker.github.io/<저장소 이름>/`

## 로컬 미리보기
`python -m http.server 8000` 후 http://127.0.0.1:8000/ (팀원 전용 메뉴는 파일을 직접 열면 fetch 가 막히므로 서버로 여세요)

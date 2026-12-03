# 바이블로그 — 성경 통독 · 묵상 트래커

통독 플랜(하루 분량·읽는 순서 선택) · 데일리 묵상 노트 · 설교 노트를 한 곳에서 기록하는 웹앱.

- 배포: **[DEPLOY.md](DEPLOY.md)** (Supabase 무료 DB + Render 무료 서버)

## 로컬 실행

```bash
npm install
cp .env.example .env    # 필요한 값만 채우기 (비워 두면 로컬 SQLite)
node server.js          # http://localhost:3000
```

Node 22.12 이상.

## 기능

- **통독 플랜 설계**: 처음 접속 때 질문(통독 상황 · 읽는 순서 · 하루 분량 · 어디까지 읽었는지 · 자유 메모)으로 플랜 생성
  - 순서: 성경순 / 신약 먼저 / 구약·신약 함께(≈2:1) / 역사 흐름순 / 내가 고른 책 순서 / 순서 없이 자유롭게
  - 하루 1~30장, 통독 중간이면 앞부분을 "이전에 읽음"으로 채움 (통계·연속일엔 미포함)
  - `GEMINI_API_KEY`(무료) 또는 `ANTHROPIC_API_KEY`가 있으면 AI가 메모까지 반영해 다듬음. 없거나 실패하면 선택지 기반 기본 설계
  - 설정 → 플랜 바꾸기: 지금 읽기표를 **이어서 유지**하거나 **새로 시작**(이전 기록은 보관)
- **홈**: 66권 1189장 읽기표, 오늘 분량, 7일 계획, 진행률·연속일·예상 완독일 — 읽은 만큼 실시간으로 계획 재계산
- **위클리 플랜 리포트**: 매주 일요일(한국 시간) 자동 생성
- **데일리 묵상**: 날짜별 읽은 범위 + 제목 · 마음에 남은 구절 · 자유 묵상
- **설교 노트**: 직접 만드는 카테고리, 본문(장:절 범위), 메모, 절 단위 접이식 성경 표에 본문 하이라이트
- **아침 리포트**: 가장 최근 설교 본문을 다음 설교가 기록될 때까지 리포트 맨 위에 걸어 두고 재묵상 메모 저장
- **통독 횟수 · 완독 축하**: 1189장을 다 읽으면 프로필 통독 횟수 +1과 축하 화면. 사이트 이전 통독도 프로필에서 직접 수정
- **성경 본문**: bolls.life (개역한글, ESV, NKJV, NLT, KJV) + 개역개정·새번역은 대한성서공회 사이트로 연결

## 구조

```
server.js              진입점 (HTTP 서버, 스케줄러)
src/config.js          환경 설정
src/db/                DB — DATABASE_URL 있으면 Postgres(Supabase), 없으면 SQLite
  schema.js            테이블 정의 (Postgres는 RLS 켜고 공개 API 권한 회수)
  postgres.js          node-postgres 연결 풀
  sqlite.js            node:sqlite (로컬 개발)
  bulk.js              여러 행 한 번에 넣기
src/auth.js            비밀번호(scrypt)·세션·시도 제한
src/bible.js           성경 구조·통독 순서·본문
src/plan.js            계획 계산·리포트·완독·플랜 제안
src/ai.js              AI 플랜 설계 (Gemini / Claude)
src/backup.js          자동 백업 (SQLite 스냅샷 / Supabase Storage)
src/http.js            응답·라우터·정적 파일·CSRF
src/routes/            API (auth, tracking, plan, reports, notes, data)
scripts/               migrate-to-postgres.js(로컬→Supabase), backup.js(백업·복원)
public/                화면 (index.html, app.js, style.css, bible-data.js)
```

### 데이터베이스 테이블

| 테이블 | 내용 |
|---|---|
| `users` | 계정, 현재 트래킹 번호(`current_round`), 플랜(JSON), 설교 카테고리, 통독 횟수 |
| `sessions` | 로그인 세션 (토큰은 SHA-256 해시만 저장) |
| `chapter_reads` | 읽은 장 (트래킹 번호별, 출처: manual / daily / prior) |
| `daily_logs` | 데일리 묵상 노트 |
| `sermons` | 설교 노트 |
| `weekly_reports` | 주간 플랜 리포트 스냅샷 |
| `completions` | 완독 기록 |
| `bible_cache` | 성경 본문 캐시 |

## 보안

- 비밀번호 scrypt + 솔트, 타이밍 공격 방지 비교 · 세션 쿠키 HttpOnly · SameSite=Strict · 배포 시 Secure + HSTS
- CSRF: 상태 변경 요청에 커스텀 헤더 + Origin 검사 · 로그인 시도 제한(IP·아이디별 15분 8회)
- CSP 등 보안 헤더 · Supabase 테이블은 RLS + 공개 API 권한 회수 · `ALLOW_SIGNUP=false`로 가입 차단

## 개역개정에 대해

개역개정은 대한성서공회 저작권 본문이라 공개 API가 없습니다. 본문 창의 "개역개정으로 보기" 버튼이 대한성서공회 사이트의 같은 장을 엽니다. 사용 허가를 받은 본문 파일이 있다면 `data/bible/NKRV.json`(`[{"book":1,"chapter":1,"verse":1,"text":"…"}]`)에 두면 기본 번역본으로 쓰입니다(로컬 실행 시).

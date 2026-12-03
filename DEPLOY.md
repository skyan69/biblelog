# 바이블로그 배포 가이드 (Supabase 무료 DB + Render 무료 서버)

전체 흐름: **Supabase에 DB 만들기 → 지금 로컬 데이터 옮기기 → GitHub에 코드 올리기 → Render에서 배포**

비용: 둘 다 무료 플랜 (카드 등록 없이 가능)

---

## 1. Supabase 프로젝트 만들기

1. [supabase.com](https://supabase.com) 로그인 → **New project**
2. 설정
   - Name: `bibleblog` (아무거나)
   - Database Password: 긴 비밀번호 생성 후 **따로 보관** (접속 문자열에 들어갑니다)
   - Region: **Southeast Asia (Singapore)** — Render 서버도 싱가포르라 DB 왕복이 가장 짧아요
3. 프로젝트가 준비되면(1~2분) 아래 값 세 가지를 챙깁니다.

| 값 | 어디서 | 넣을 곳 |
|---|---|---|
| **접속 문자열** | 상단 **Connect** 버튼 → **Session pooler** 탭의 URI (`postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`) — `[YOUR-PASSWORD]`를 2번 비밀번호로 바꿈 | `DATABASE_URL` |
| **프로젝트 URL** | Project Settings → Data API (또는 API) → Project URL (`https://xxxx.supabase.co`) | `SUPABASE_URL` |
| **secret 키** | Project Settings → API Keys → **Secret keys** (`sb_secret_…`), 예전 화면이면 `service_role` 키 | `SUPABASE_SERVICE_KEY` |

> **Direct connection이 아니라 Session pooler**를 쓰세요. Direct connection은 IPv6 전용이라 Render에서 접속이 안 됩니다.

선택(권장) — **SSL 인증서 검증**: Project Settings → Database → SSL Configuration → **Download certificate** → 받은 `.crt` 파일 내용을 통째로 `DATABASE_CA_CERT`에 넣으면 서버 인증서까지 확인합니다. 없어도 연결은 암호화돼요.

### 테이블은 자동으로 만들어져요
서버가 처음 켜질 때 필요한 테이블을 만들고, **모든 테이블에 RLS를 켜고 anon/authenticated 권한을 회수**합니다. 그래서 Supabase의 공개 REST API(anon 키)로는 데이터에 접근할 수 없고, 이 서버만 DB를 씁니다. (SQL Editor에서 따로 실행할 것 없음)

---

## 2. 지금 로컬 데이터를 Supabase로 옮기기

지금까지 쓴 기록(`data/tracker.db`: 계정·플랜·읽은 장 등)을 그대로 옮깁니다. 원본 파일은 바꾸지 않아요.

```bash
cd bible-tracker
DATABASE_URL="postgresql://postgres.xxxx:비밀번호@aws-…pooler.supabase.com:5432/postgres" node scripts/migrate-to-postgres.js
```

성공하면 `users: 1, chapter_reads: 903 …`처럼 옮긴 개수가 나옵니다. 대상 DB에 이미 데이터가 있으면 멈추고, 덮어쓰려면 `--force`를 붙입니다.

비밀번호에 `@ : / ? #` 같은 문자가 있으면 접속 문자열에서 URL 인코딩이 필요해요 (예: `@` → `%40`). 가장 쉬운 방법은 영문·숫자만으로 된 긴 비밀번호를 쓰는 것.

---

## 3. GitHub에 코드 올리기

Render는 GitHub 저장소에서 코드를 가져갑니다. **비공개(Private) 저장소**를 추천해요.

`.gitignore`에 `.env`(키), `data/`(로컬 DB), `node_modules/`가 들어 있어 비밀 값과 개인 데이터는 올라가지 않습니다.

```bash
cd bible-tracker
git init
git add .
git commit -m "바이블로그"
git branch -M main
git remote add origin https://github.com/<내아이디>/bibleblog.git
git push -u origin main
```

---

## 4. Render에 배포

1. [render.com](https://render.com) 로그인 → **New → Blueprint** → 3번 저장소 선택
   (저장소의 `render.yaml`을 읽어서 설정을 채웁니다)
2. 입력란이 나오면 값 넣기

| 키 | 값 |
|---|---|
| `DATABASE_URL` | 1번 Session pooler 접속 문자열 |
| `DATABASE_CA_CERT` | (선택) 인증서 내용 |
| `SUPABASE_URL` | 1번 프로젝트 URL |
| `SUPABASE_SERVICE_KEY` | 1번 secret 키 |
| `GEMINI_API_KEY` | (선택) 지금 `.env`에 있는 Gemini 키 |

3. **Apply** → 빌드·배포가 끝나면 `https://bibleblog-xxxx.onrender.com` 주소가 생깁니다.
4. 로그 확인: `[db] Supabase(Postgres) 연결됨`, `[backup] Supabase Storage에 저장: …`
5. 접속해서 2번에서 옮긴 계정으로 로그인
6. **혼자 쓸 거라면**: Render → Environment에서 `ALLOW_SIGNUP`을 `false`로 바꾸면 다른 사람이 가입할 수 없어요.

---

## 백업

- 서버가 **24시간마다** 전체 데이터를 압축(JSON.gz)해서 Supabase Storage의 **비공개 버킷 `backups`**에 저장하고, 최근 30개를 보관합니다. (Supabase 무료 플랜에는 자동 DB 백업이 없어서 앱이 직접 합니다)
- 무료 서버는 잠들었다 깨어나므로, 켜질 때마다 마지막 백업이 24시간 넘었는지 확인해서 필요하면 바로 백업해요.
- 각자 설정 탭에서 **내 데이터 내려받기(JSON)**도 할 수 있어요.

백업 도구 (로컬에서 `.env`에 Supabase 값들을 넣고 실행):

```bash
node scripts/backup.js list                       # 백업 목록
node scripts/backup.js download <이름>             # 내려받기
node scripts/backup.js now                        # 지금 백업
node scripts/backup.js restore <파일.json.gz> --force   # 복원 (기존 데이터 덮어씀)
```

---

## 알아두면 좋은 점

- **Render 무료 서버는 15분 동안 접속이 없으면 잠들어요.** 다음 접속 때 깨어나는 데 30초~1분 걸립니다. 매주 일요일 리포트·아침 리포트는 접속할 때 만들어지므로 잠들어 있어도 빠지지 않아요.
- **Supabase 무료 프로젝트는 7일 동안 요청이 없으면 일시정지**됩니다. 매일 쓰면 문제없고, 멈췄다면 Supabase 대시보드에서 Restore를 누르면 돼요.
- 무료 용량: DB 500MB · Storage 1GB — 묵상 기록 용도로는 몇 년을 써도 충분합니다.
- 로컬에서 개발할 때는 `.env`의 `DATABASE_URL`을 비워 두면 예전처럼 `data/tracker.db`(SQLite)를 씁니다.

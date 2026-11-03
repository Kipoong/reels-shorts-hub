# 릴스·쇼츠 저장 링크 통합 앱 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 릴스·쇼츠·DM 속 링크를 공유 버튼·붙여넣기·Meta 내보내기 파일로 모아 자동 분류하고, 부부가 각자 목록 + 공유 항목을 휴대폰·PC에서 함께 보는 무료 PWA를 만든다.

**Architecture:** React PWA(Vercel)가 Supabase(구글 로그인·Postgres+RLS·Realtime)를 직접 읽는다. 저장은 전부 Edge Function을 거치며, 순수 TypeScript 파이프라인(`processInputs`: 정규화 → 중복 확인 → 키워드 분류 → Gemini 보조 → 저장)을 의존성 주입으로 공유해 웹앱 경로(`save-items`)와 아이폰 단축어 경로(`ingest`)가 같은 로직을 쓴다. 파이프라인과 파서는 Vitest로 테스트하고, 보안 규칙은 SQL 테스트로 원격 개발 DB에서 롤백 트랜잭션으로 검증한다.

**Tech Stack:** Vite + React 19 + TypeScript, react-router-dom, Tailwind CSS v4(@tailwindcss/vite), vite-plugin-pwa, @supabase/supabase-js v2, JSZip, idb-keyval, Vitest(+ fake-indexeddb), Supabase CLI(npx supabase@3), Deno Edge Functions, Gemini REST API, pg(테스트 실행기).

**Spec:** `docs/superpowers/specs/2026-11-03-saved-links-hub-design.md`

## Global Constraints

- 운영 비용 0원: Supabase·Vercel·Gemini 모두 무료 플랜/티어만 사용.
- 개발 PC: Windows, Node v24, Docker 없음 → 로컬 Supabase를 띄우지 않고 원격 개발 프로젝트에 `db push`, Edge Function은 `npx supabase functions deploy <name> --use-api`로 배포.
- 화면 문구는 모두 한국어. 휴대폰(가로 360px 이상) 우선, PC에서는 최대 폭 960px로 가운데 정렬.
- 초기 카테고리 5개와 키워드는 spec 8장 값을 그대로 쓴다(DB 트리거에만 존재, 앱 코드에 복제하지 않음).
- 추적용 쿼리 제거 목록: `utm_*`, `igsh`, `igshid`, `si`, `fbclid`, `mibextid`, `feature`, `ref`.
- AI 일괄 요청은 한 번에 최대 20개.
- 한 사람당 파트너 1명, 초대 코드 6자리 숫자, 24시간 유효.
- Meta 내보내기 ZIP은 브라우저 안에서만 처리하고 서버로 올리지 않는다.
- Edge Function과 앱이 공유하는 순수 코드는 `supabase/functions/_shared/`에 두고, 외부 패키지 import 없이 상대경로 + `.ts` 확장자로 import한다(Deno·Vite 양쪽 호환). 앱에서는 `@shared/*` 별칭으로 가져온다.
- 비밀 값(DB 접속 문자열, Gemini 키 등)은 사용자가 직접 `.env.local` 또는 `supabase secrets`에 넣는다. `.env.local`은 `.gitignore`에 포함.

## Review Focus

1. 안드로이드 공유가 `url`을 비우고 `text`에 "이 릴스 봐 https://www.instagram.com/reel/ABC/?igsh=xyz" 처럼 문장과 섞어 보낸다 → 링크를 찾아 저장해야 한다. (Task 12 `parseSharePayload` 테스트)
2. 같은 릴스를 추적 꼬리표만 다르게 두 번 저장 → 새 항목이 아니라 "이미 ○○에 있어요". 한 번의 붙여넣기/가져오기 안에서 같은 링크가 여러 번 나와도 1개만. (Task 6 파이프라인 테스트)
3. 링크가 없는 텍스트를 붙여넣거나 단축어로 보냄 → 조용히 무시하지 않고 "링크를 찾지 못했어요". (Task 6, Task 7)
4. Gemini가 JSON이 아닌 응답이나 목록에 없는 카테고리 이름을 돌려줌 → 오류 없이 미분류. (Task 6 `geminiClassify` 테스트)
5. 링크 수천 개짜리 내보내기 파일 → AI 요청이 20개 단위로 나뉘고, 화면이 멈추지 않도록 미리보기는 분류 결과가 오는 대로 표시. (Task 4 파서 중복 제거 테스트, Task 6 청크 테스트)

---

## 사전 준비 (사용자가 직접 할 일)

계정 생성과 비밀 키 입력은 사용자가 직접 한다. 각 항목이 필요한 시점에 실행자가 안내하고 기다린다.

| # | 할 일 | 필요한 시점 |
|---|---|---|
| P1 | supabase.com 가입 → 새 프로젝트 생성(리전: Seoul). Project URL, anon key를 `.env.local`의 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`에, DB 접속 문자열(Session pooler)을 `DATABASE_URL`에 입력 | Task 5 |
| P2 | 터미널에서 `npx supabase login` → `npx supabase link --project-ref <ref>` | Task 5 |
| P3 | aistudio.google.com에서 Gemini API 키 발급 → `npx supabase secrets set GEMINI_API_KEY=<키> GEMINI_MODEL=<무료 Flash 모델 이름>` | Task 7 |
| P4 | Google Cloud Console에서 OAuth 클라이언트(웹) 생성 → Supabase Auth > Providers > Google에 등록, Redirect URL에 `http://localhost:5173` 추가 | Task 8 |
| P5 | vercel.com 가입(GitHub 연동) | Task 14 |

---

## 파일 구조

```
reels-shorts-hub/
├─ index.html, vite.config.ts, tsconfig.json, vitest.config.ts, vercel.json, package.json
├─ .env.example                       # 키 이름만
├─ public/icons/                      # PWA 아이콘 192/512
├─ supabase/
│  ├─ config.toml                     # ingest: verify_jwt = false
│  ├─ migrations/20261103000000_init.sql
│  ├─ tests/rls_test.sql
│  └─ functions/
│     ├─ _shared/                     # 순수 TS (앱과 공유)
│     │  ├─ types.ts                  # 공통 타입
│     │  ├─ urls.ts                   # extractUrls, normalizeUrl, detectSource
│     │  ├─ classify.ts               # classifyByKeywords, buildClassifyText
│     │  ├─ gemini.ts                 # geminiClassify
│     │  ├─ meta.ts                   # parseMetaHtml, fetchPageMeta
│     │  ├─ pipeline.ts               # processInputs
│     │  └─ db.ts                     # makeDeps (Deno 전용, supabase-js 사용)
│     ├─ save-items/index.ts
│     ├─ ingest/index.ts
│     └─ refresh-meta/index.ts
├─ scripts/run-sql-test.mjs
├─ src/
│  ├─ main.tsx, App.tsx, index.css
│  ├─ lib/supabase.ts, lib/api.ts, lib/types.ts
│  ├─ auth/AuthProvider.tsx, auth/LoginPage.tsx
│  ├─ components/BottomNav.tsx, ItemCard.tsx, CategoryChips.tsx, Toast.tsx
│  └─ features/
│     ├─ items/useItems.ts, useCategories.ts, filterItems.ts, partitionItems.ts, MyListPage.tsx, ItemDetailPage.tsx
│     ├─ shared/SharedPage.tsx
│     ├─ add/AddPage.tsx, PastePanel.tsx, ImportPanel.tsx, PreviewList.tsx, parseMetaExport.ts, fixMetaEncoding.ts
│     ├─ share/SharePage.tsx, parseSharePayload.ts, offlineQueue.ts
│     └─ settings/SettingsPage.tsx, CategorySettings.tsx, PartnerSettings.tsx, ShortcutSettings.tsx
└─ tests/
   ├─ shared/urls.test.ts, classify.test.ts, gemini.test.ts, meta.test.ts, pipeline.test.ts
   └─ app/parseMetaExport.test.ts, filterItems.test.ts, partitionItems.test.ts, parseSharePayload.test.ts, offlineQueue.test.ts
```

## 공통 타입 (`supabase/functions/_shared/types.ts`, Task 2에서 생성)

```ts
export type Source = 'instagram' | 'facebook' | 'threads' | 'youtube' | 'dm' | 'other';
export type Via = 'share' | 'shortcut' | 'paste' | 'import_saved' | 'import_dm' | 'copy';
export type ClassifiedBy = 'keyword' | 'ai' | 'manual' | 'none';
export type MetaStatus = 'pending' | 'done' | 'failed';

export interface CategoryRef { id: string; name: string; keywords: string[] }
export interface RawInput {
  url: string; text?: string; title?: string; via: Via;
  categoryId?: string | null;   // 미리보기에서 사용자가 고른 값. undefined면 자동 분류
  copiedFrom?: string;
}
export interface PageMeta { title: string | null; description: string | null; thumbnailUrl: string | null }
export interface ItemDraft {
  url: string; normalizedUrl: string; source: Source; rawText: string | null;
  title: string | null; description: string | null; thumbnailUrl: string | null;
  categoryId: string | null; classifiedBy: ClassifiedBy; copiedFrom: string | null; metaStatus: MetaStatus;
}
export type SavedItem = ItemDraft & { id: string };
export type SaveResult =
  | { status: 'saved'; item: SavedItem }
  | { status: 'duplicate'; existingId: string; categoryId: string | null; normalizedUrl: string }
  | { status: 'preview'; item: ItemDraft; suggestion: string | null };
export interface AiEntry { key: string; text: string }
export type AiVerdict = { category: string } | { suggestion: string };
```

---

### Task 1: 프로젝트 뼈대

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `.gitignore`, `.env.example`, `tests/app/smoke.test.ts`

**Interfaces:**
- Produces: `@shared/*` → `supabase/functions/_shared/*` 별칭(Vite·TS·Vitest 모두), `npm test`, `npm run build`, `npm run dev`

- [ ] **Step 1:** `npm create vite@latest . -- --template react-ts`로 생성 후 의존성 설치: `react-router-dom @supabase/supabase-js jszip idb-keyval`, dev: `tailwindcss @tailwindcss/vite vite-plugin-pwa vitest fake-indexeddb pg dotenv`.
- [ ] **Step 2:** `tsconfig`에 `"allowImportingTsExtensions": true`, `"noEmit": true`, `paths: { "@shared/*": ["supabase/functions/_shared/*"] }`, include `src`, `tests`. `vite.config.ts`에 같은 alias + `@tailwindcss/vite` 플러그인. `vitest.config.ts`는 `include: ['tests/**/*.test.ts']`, `environment: 'node'`.
- [ ] **Step 3:** `.gitignore`에 `.env.local`, `node_modules`, `dist`. `.env.example`에 `VITE_SUPABASE_URL=`, `VITE_SUPABASE_ANON_KEY=`, `DATABASE_URL=`.
- [ ] **Step 4:** `tests/app/smoke.test.ts`: `expect(1 + 1).toBe(2)`. `App.tsx`는 "릴스·쇼츠 모음" 제목만 렌더.
- [ ] **Step 5:** Run: `npm test` → 1 passed. Run: `npm run build` → 오류 없이 `dist/` 생성.
- [ ] **Step 6: Commit** — `git add -A && git commit -m "chore: scaffold vite react pwa project"`

### Task 2: 링크 추출·정규화·출처 판단

**Files:**
- Create: `supabase/functions/_shared/types.ts` (위 공통 타입), `supabase/functions/_shared/urls.ts`
- Test: `tests/shared/urls.test.ts`

**Interfaces:**
- Produces: `extractUrls(text: string): string[]`, `normalizeUrl(url: string): string`, `detectSource(url: string, via: Via): Source`

- [ ] **Step 1: Write the failing tests**

```ts
import { extractUrls, normalizeUrl, detectSource } from '@shared/urls.ts';

test('extractUrls finds every link and trims trailing punctuation', () => {
  expect(extractUrls('자료 여기요 https://a.com/x). 그리고 http://b.kr/y, 끝'))
    .toEqual(['https://a.com/x', 'http://b.kr/y']);
  expect(extractUrls('링크 없음')).toEqual([]);
});
test('normalizeUrl strips tracking params, www/m, trailing slash', () => {
  expect(normalizeUrl('https://www.instagram.com/reel/ABC/?igsh=xyz&utm_source=ig'))
    .toBe('https://instagram.com/reel/ABC');
  expect(normalizeUrl('https://m.facebook.com/reel/123?mibextid=abc')).toBe('https://facebook.com/reel/123');
  expect(normalizeUrl('https://youtu.be/dQw4w9WgXcQ?si=zz')).toBe('https://youtube.com/watch?v=dQw4w9WgXcQ');
  expect(normalizeUrl('https://www.youtube.com/shorts/abc123?feature=share')).toBe('https://youtube.com/shorts/abc123');
  expect(normalizeUrl('https://shop.com/p?id=7&utm_medium=x')).toBe('https://shop.com/p?id=7');
});
test('detectSource uses domain first, then via', () => {
  expect(detectSource('https://www.threads.net/@a/post/1', 'share')).toBe('threads');
  expect(detectSource('https://www.threads.com/@a/post/1', 'share')).toBe('threads');
  expect(detectSource('https://fb.watch/abc', 'share')).toBe('facebook');
  expect(detectSource('https://youtu.be/x', 'paste')).toBe('youtube');
  expect(detectSource('https://smartstore.naver.com/x', 'paste')).toBe('dm');
  expect(detectSource('https://smartstore.naver.com/x', 'import_dm')).toBe('dm');
  expect(detectSource('https://smartstore.naver.com/x', 'share')).toBe('other');
});
```

- [ ] **Step 2:** Run: `npx vitest run tests/shared/urls.test.ts` → FAIL (module not found)
- [ ] **Step 3:** `urls.ts` 구현. `URL` 객체로 파싱, 호스트 앞 `www.`/`m.` 제거, `youtu.be/<id>` → `youtube.com/watch?v=<id>`, Global Constraints의 추적 쿼리 제거, 끝 `/` 제거, 해시 제거. 잘못된 URL은 원문 그대로 반환. `detectSource`: 도메인이 instagram/facebook·fb.watch/threads.net·threads.com/youtube·youtu.be면 해당 값, 아니면 via가 `paste`·`import_dm`이면 `dm`, 그 외 `other`.
- [ ] **Step 4:** Run: `npx vitest run tests/shared/urls.test.ts` → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: url extraction, normalization, source detection"`

### Task 3: 키워드 분류

**Files:**
- Create: `supabase/functions/_shared/classify.ts`
- Test: `tests/shared/classify.test.ts`

**Interfaces:**
- Consumes: `CategoryRef` (Task 2 types)
- Produces: `classifyByKeywords(text: string, categories: CategoryRef[]): { categoryId: string } | { ambiguous: true }`, `buildClassifyText(parts: { url: string; text?: string | null; title?: string | null; description?: string | null }): string`

- [ ] **Step 1: Write the failing tests**

```ts
import { classifyByKeywords, buildClassifyText } from '@shared/classify.ts';
const cats = [
  { id: 'v', name: '바이브코딩', keywords: ['클로드', 'ai코딩', 'cursor'] },
  { id: 'c', name: '차량용품', keywords: ['블랙박스', '차량용'] },
  { id: 'l', name: '생활용품', keywords: ['수납', '주방'] },
];
test('single top score wins, case and spaces ignored', () => {
  expect(classifyByKeywords('Cursor 로 AI 코딩 하는 법', cats)).toEqual({ categoryId: 'v' });
  expect(classifyByKeywords('차량용 블랙박스 추천', cats)).toEqual({ categoryId: 'c' });
});
test('zero score or tie is ambiguous', () => {
  expect(classifyByKeywords('오늘 날씨', cats)).toEqual({ ambiguous: true });
  expect(classifyByKeywords('차량용 수납함', cats)).toEqual({ ambiguous: true });
});
test('buildClassifyText joins non-empty parts', () => {
  expect(buildClassifyText({ url: 'https://a.com', text: '메시지', title: null, description: '설명' }))
    .toBe('메시지 설명 https://a.com');
});
```

- [ ] **Step 2:** Run: `npx vitest run tests/shared/classify.test.ts` → FAIL
- [ ] **Step 3:** 구현. 비교 전 양쪽을 소문자화하고 모든 공백 제거. 점수 = 텍스트에 포함된 키워드 개수. `buildClassifyText` 순서: title, text, description, url.
- [ ] **Step 4:** Run → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: keyword classifier"`

### Task 4: Meta 내보내기 파일 해석 (브라우저)

**Files:**
- Create: `src/features/add/fixMetaEncoding.ts`, `src/features/add/parseMetaExport.ts`
- Test: `tests/app/parseMetaExport.test.ts`

**Interfaces:**
- Consumes: `extractUrls`, `normalizeUrl` (Task 2), `RawInput` (types)
- Produces: `fixMetaEncoding(s: string): string`, `parseMetaExport(zip: Blob | ArrayBuffer): Promise<{ inputs: RawInput[]; unrecognizedFiles: number; isHtmlExport: boolean }>`

파일 구조가 플랫폼·시기마다 달라서 **경로 키워드 + 재귀 탐색** 방식으로 해석한다:
- `.json` 파일만 본다. `.html` 파일만 있고 `.json`이 없으면 `isHtmlExport: true`.
- 경로에 `saved`가 있으면: JSON 안의 모든 문자열 값을 재귀로 훑어 URL을 수집 → `via: 'import_saved'`, `text`는 그 URL을 감싼 가장 가까운 상위 객체 중 `title` 문자열을 가진 것의 값(`fixMetaEncoding` 적용, 없으면 생략).
- 경로에 `messages`가 있고 최상위에 `messages` 배열이 있으면: 각 메시지의 `content`와 `share.link`에서 URL 수집 → `via: 'import_dm'`, `text`는 `fixMetaEncoding(content)`.
- 위 둘에 해당하지 않는 JSON은 `unrecognizedFiles`에 세지 않는다(정상적으로 무관한 파일). `saved`/`messages` 경로인데 URL을 하나도 못 찾은 파일만 센다.
- 결과는 `normalizeUrl` 기준으로 중복 제거(먼저 나온 것 유지).

- [ ] **Step 1: Write the failing tests** (JSZip으로 테스트 안에서 ZIP 생성)

```ts
import JSZip from 'jszip';
import { parseMetaExport } from '../../src/features/add/parseMetaExport';
import { fixMetaEncoding } from '../../src/features/add/fixMetaEncoding';

const mojibake = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));

test('fixMetaEncoding restores double-encoded Korean and leaves normal text', () => {
  expect(fixMetaEncoding(mojibake('충전기 자료'))).toBe('충전기 자료');
  expect(fixMetaEncoding('이미 정상')).toBe('이미 정상');
});

test('parses saved posts and DM links, dedupes, ignores unrelated', async () => {
  const zip = new JSZip();
  zip.file('your_instagram_activity/saved/saved_posts.json', JSON.stringify({
    saved_saved_media: [{ title: 'shop_kr', string_map_data: { 'Saved on': { href: 'https://www.instagram.com/reel/AAA/' } } }],
  }));
  zip.file('your_instagram_activity/messages/inbox/shop_1/message_1.json', JSON.stringify({
    messages: [
      { content: mojibake('자료입니다 https://smartstore.naver.com/x?utm_source=ig') },
      { content: '고마워요' },
      { share: { link: 'https://instagram.com/reel/AAA?igsh=1' } },
    ],
  }));
  zip.file('personal_information/profile.json', JSON.stringify({ name: 'x' }));
  const r = await parseMetaExport(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(r.inputs.map(i => [i.url, i.via])).toEqual([
    ['https://www.instagram.com/reel/AAA/', 'import_saved'],
    ['https://smartstore.naver.com/x?utm_source=ig', 'import_dm'],
  ]);
  expect(r.inputs[1].text).toBe('자료입니다 https://smartstore.naver.com/x?utm_source=ig');
  expect(r.unrecognizedFiles).toBe(0);
  expect(r.isHtmlExport).toBe(false);
});

test('flags HTML-format exports', async () => {
  const zip = new JSZip();
  zip.file('your_instagram_activity/saved/saved_posts.html', '<html></html>');
  const r = await parseMetaExport(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(r.isHtmlExport).toBe(true);
  expect(r.inputs).toEqual([]);
});
```

- [ ] **Step 2:** Run: `npx vitest run tests/app/parseMetaExport.test.ts` → FAIL
- [ ] **Step 3:** 구현. `fixMetaEncoding`: 모든 문자 코드가 255 이하이고 `TextDecoder('utf-8', { fatal: true })` 디코딩이 성공하면 디코딩 결과, 아니면 원문.
- [ ] **Step 4:** Run → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: meta export zip parser"`

### Task 5: 데이터베이스 스키마와 보안 규칙

> 시작 전 사전 준비 P1, P2가 끝났는지 사용자에게 확인한다.

**Files:**
- Create: `supabase/config.toml`(`npx supabase init`), `supabase/migrations/20261103000000_init.sql`, `supabase/tests/rls_test.sql`, `scripts/run-sql-test.mjs`
- Modify: `package.json` (script `"test:rls": "node scripts/run-sql-test.mjs supabase/tests/rls_test.sql"`)

**Interfaces:**
- Produces (DB): 테이블 `profiles, categories, items, partners, partner_invites, hidden_shares, category_suggestions` (spec 5장 컬럼, 컬럼명 snake_case). `items`에 `meta_status text not null default 'pending'` 추가. RPC: `create_partner_invite() returns text`, `accept_partner_invite(p_code text) returns void`, `unlink_partner() returns void`, `regenerate_share_token() returns text`, 헬퍼 `partner_of(uid uuid) returns uuid`.

마이그레이션에서 정할 것:
- `items.category_id` → `categories(id) on delete set null`; `items.copied_from` → `items(id) on delete set null`; `unique(user_id, normalized_url)`.
- `partners`: `user_a < user_b` check, 각 사용자는 한 행에만 존재(두 컬럼 각각 unique).
- 트리거 `on auth.users insert`: `profiles` 행(`share_token = encode(gen_random_bytes(24), 'hex')`) + spec 8장 카테고리 5개와 키워드, `sort_order` 1~5.
- RLS는 spec 5장 "보안 규칙" 그대로. `partner_of`, RPC는 `security definer` + `set search_path = public`.
- `accept_partner_invite` 오류 메시지(한국어): 코드 없음/만료 → `'초대 코드가 올바르지 않거나 만료되었어요'`, 자기 코드 → `'내 초대 코드는 입력할 수 없어요'`, 이미 연결 → `'이미 파트너와 연결되어 있어요'`. 성공 시 해당 초대 삭제.
- `alter publication supabase_realtime add table items, categories, category_suggestions;`

- [ ] **Step 1: Write the failing SQL test** `supabase/tests/rls_test.sql` — `begin;` … `rollback;`. `auth.users`에 사용자 A·B·C를 직접 insert하고 A-B를 `partners`로 연결한 뒤, `set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub', <id>)::text, true);`로 사용자를 바꿔가며 `do $$ ... assert ... $$` 블록으로 확인:
  - 가입 트리거로 A의 카테고리가 5개 생성됨
  - B는 A의 `shared=true` 항목을 보고, `shared=false` 항목은 못 봄
  - C는 A의 항목을 하나도 못 봄
  - B의 A 항목 `update`/`delete`는 0행
  - B가 `hidden_shares`에 A 공유 항목을 넣으면 B에게서 사라지고 A에게는 계속 보임
  - B는 A의 비공유 항목·C의 항목에 대해 `hidden_shares` insert 실패
  - A가 카테고리를 삭제하면 그 카테고리 항목의 `category_id`가 null
  - `accept_partner_invite`: 자기 코드·만료 코드는 위 오류 메시지로 실패
- [ ] **Step 2:** `scripts/run-sql-test.mjs`: `dotenv`로 `.env.local` 로드 → `pg` Client로 `DATABASE_URL` 접속 → 파일 실행 → 성공 시 `RLS tests PASSED`, 실패 시 오류 메시지 출력 후 exit 1.
- [ ] **Step 3:** Run: `npm run test:rls` → FAIL (`relation "categories" does not exist`)
- [ ] **Step 4:** 마이그레이션 작성 → Run: `npx supabase db push`
- [ ] **Step 5:** Run: `npm run test:rls` → `RLS tests PASSED`
- [ ] **Step 6: Commit** — `git commit -m "feat: database schema, rls policies, partner rpcs"`

### Task 6: 저장 파이프라인, Gemini 분류, 링크 정보 가져오기

**Files:**
- Create: `supabase/functions/_shared/gemini.ts`, `supabase/functions/_shared/meta.ts`, `supabase/functions/_shared/pipeline.ts`
- Test: `tests/shared/gemini.test.ts`, `tests/shared/meta.test.ts`, `tests/shared/pipeline.test.ts`

**Interfaces:**
- Consumes: Task 2·3 함수와 타입
- Produces:
  - `geminiClassify(entries: AiEntry[], categoryNames: string[], opts: { apiKey: string; model: string; fetchFn?: typeof fetch }): Promise<Map<string, AiVerdict>>`
  - `parseMetaHtml(html: string): PageMeta`, `fetchPageMeta(url: string, opts?: { fetchFn?: typeof fetch; timeoutMs?: number }): Promise<PageMeta | null>`
  - `interface PipelineDeps { loadCategories(): Promise<CategoryRef[]>; findExisting(normalizedUrls: string[]): Promise<Map<string, { id: string; categoryId: string | null }>>; insertItems(drafts: ItemDraft[]): Promise<SavedItem[]>; aiClassify(entries: AiEntry[], categoryNames: string[]): Promise<Map<string, AiVerdict>>; fetchMeta(url: string): Promise<PageMeta | null>; addSuggestion(name: string, exampleItemId: string): Promise<void> }`
  - `processInputs(inputs: RawInput[], deps: PipelineDeps, opts: { dryRun: boolean; fetchMetaInline: boolean }): Promise<SaveResult[]>`

`processInputs` 순서: 입력을 `normalizeUrl`로 중복 제거(먼저 나온 것 유지) → `findExisting`으로 이미 저장된 것은 `duplicate` → `fetchMetaInline`이면 새 항목마다 `fetchMeta`(실패 시 `metaStatus: 'failed'`, 성공 시 `'done'`), 아니면 `'pending'` → `categoryId`가 주어진 입력(`null` 포함)은 그대로 쓰고 `classifiedBy`는 값이 있으면 `manual`, `null`이면 `none` → 나머지는 `classifyByKeywords` → `ambiguous`만 모아 `aiClassify` 한 번 호출(`key` = normalizedUrl; 예외 시 전부 미분류) → AI가 고른 이름을 categoryId로 변환, `suggestion`은 미분류 + 제안 → `dryRun`이면 `preview` 반환, 아니면 `insertItems` 후 제안마다 `addSuggestion` → 결과는 입력 순서대로.

- [ ] **Step 1: Write the failing tests**

```ts
// gemini.test.ts
const reply = (text: string) => async () =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
test('maps verdicts and drops unknown categories', async () => {
  const fetchFn = reply(JSON.stringify([
    { key: 'a', category: '전자기기', suggestion: null },
    { key: 'b', category: null, suggestion: '반려동물' },
    { key: 'c', category: '없는카테고리', suggestion: null },
  ]));
  const m = await geminiClassify([{ key: 'a', text: '' }, { key: 'b', text: '' }, { key: 'c', text: '' }],
    ['전자기기', '생활용품'], { apiKey: 'k', model: 'm', fetchFn });
  expect(m.get('a')).toEqual({ category: '전자기기' });
  expect(m.get('b')).toEqual({ suggestion: '반려동물' });
  expect(m.has('c')).toBe(false);
});
test('non-JSON reply yields empty map', async () => {
  const m = await geminiClassify([{ key: 'a', text: '' }], ['전자기기'], { apiKey: 'k', model: 'm', fetchFn: reply('죄송합니다') });
  expect(m.size).toBe(0);
});
test('splits into requests of at most 20', async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] })); };
  await geminiClassify(Array.from({ length: 45 }, (_, i) => ({ key: `${i}`, text: '' })), ['x'], { apiKey: 'k', model: 'm', fetchFn });
  expect(calls).toBe(3);
});

// meta.test.ts
test('parseMetaHtml prefers og tags, falls back to <title>', () => {
  expect(parseMetaHtml('<meta property="og:title" content="무선 충전기"><meta property="og:image" content="https://i/x.jpg"><title>t</title>'))
    .toEqual({ title: '무선 충전기', description: null, thumbnailUrl: 'https://i/x.jpg' });
  expect(parseMetaHtml('<title>그냥 제목</title>')).toEqual({ title: '그냥 제목', description: null, thumbnailUrl: null });
});
test('fetchPageMeta uses youtube oembed and returns null on failure', async () => {
  const seen: string[] = [];
  const ok = async (u: string) => { seen.push(u); return new Response(JSON.stringify({ title: '쇼츠', thumbnail_url: 'https://y/t.jpg' })); };
  expect(await fetchPageMeta('https://youtube.com/shorts/abc', { fetchFn: ok as typeof fetch }))
    .toEqual({ title: '쇼츠', description: null, thumbnailUrl: 'https://y/t.jpg' });
  expect(seen[0]).toContain('youtube.com/oembed');
  const bad = async () => new Response('', { status: 403 });
  expect(await fetchPageMeta('https://instagram.com/reel/x', { fetchFn: bad as typeof fetch })).toBeNull();
});

// pipeline.test.ts — fakeDeps(): 메모리 배열로 PipelineDeps 구현, 호출 기록 보관
const cats = [{ id: 'e', name: '전자기기', keywords: ['충전기'] }, { id: 'l', name: '생활용품', keywords: ['수납'] }];
test('dedupes within batch and against existing', async () => {
  const deps = fakeDeps({ categories: cats, existing: { 'https://instagram.com/reel/OLD': { id: 'x', categoryId: 'l' } } });
  const r = await processInputs([
    { url: 'https://instagram.com/reel/NEW?igsh=1', text: '충전기', via: 'paste' },
    { url: 'https://www.instagram.com/reel/NEW/', text: '충전기', via: 'paste' },
    { url: 'https://instagram.com/reel/OLD?igsh=2', via: 'paste' },
  ], deps, { dryRun: false, fetchMetaInline: false });
  expect(r.map(x => x.status)).toEqual(['saved', 'duplicate']);
  expect(deps.inserted).toHaveLength(1);
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'e', classifiedBy: 'keyword', metaStatus: 'pending', source: 'instagram' });
});
test('ambiguous goes to AI once; AI failure leaves unclassified', async () => {
  const deps = fakeDeps({ categories: cats, ai: async () => { throw new Error('quota'); } });
  const r = await processInputs([{ url: 'https://a.com/1', text: '?', via: 'share' }, { url: 'https://a.com/2', via: 'share' }],
    deps, { dryRun: false, fetchMetaInline: false });
  expect(deps.aiCalls).toBe(1);
  expect(r.every(x => x.status === 'saved' && x.item.categoryId === null && x.item.classifiedBy === 'none')).toBe(true);
});
test('AI suggestion is stored after insert, not in dryRun', async () => {
  const ai = async () => new Map([['https://a.com/1', { suggestion: '반려동물' }]]);
  const live = fakeDeps({ categories: cats, ai });
  await processInputs([{ url: 'https://a.com/1', via: 'share' }], live, { dryRun: false, fetchMetaInline: false });
  expect(live.suggestions).toEqual([['반려동물', live.inserted[0].id]]);
  const dry = fakeDeps({ categories: cats, ai });
  const r = await processInputs([{ url: 'https://a.com/1', via: 'share' }], dry, { dryRun: true, fetchMetaInline: false });
  expect(r[0]).toMatchObject({ status: 'preview', suggestion: '반려동물' });
  expect(dry.inserted).toHaveLength(0);
  expect(dry.suggestions).toHaveLength(0);
});
test('explicit categoryId from preview is respected', async () => {
  const deps = fakeDeps({ categories: cats });
  await processInputs([{ url: 'https://a.com/3', text: '충전기', via: 'import_dm', categoryId: 'l' }], deps, { dryRun: false, fetchMetaInline: false });
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'l', classifiedBy: 'manual', source: 'dm' });
});
test('inline meta feeds classification; failure marks failed', async () => {
  const deps = fakeDeps({ categories: cats, meta: async () => ({ title: '고속 충전기', description: null, thumbnailUrl: null }) });
  await processInputs([{ url: 'https://a.com/4', via: 'share' }], deps, { dryRun: false, fetchMetaInline: true });
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'e', metaStatus: 'done', title: '고속 충전기' });
});
```

- [ ] **Step 2:** Run: `npx vitest run tests/shared` → FAIL
- [ ] **Step 3:** `gemini.ts` 구현. `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={apiKey}`, `generationConfig.responseMimeType = 'application/json'`. 프롬프트(한국어): 카테고리 목록과 각 항목 `{key, text}`(text는 최대 500자)를 주고, 맞는 카테고리 이름 또는 어디에도 맞지 않으면 2~6글자 새 카테고리 이름을 `[{"key","category","suggestion"}]` 배열로만 답하게 한다. 파싱 실패·HTTP 오류는 해당 청크를 빈 결과로 처리.
- [ ] **Step 4:** `meta.ts` 구현. YouTube는 `https://www.youtube.com/oembed?format=json&url=<url>`; 그 외는 HTML을 받아 `parseMetaHtml`. 브라우저형 `User-Agent` 헤더, `AbortController`로 `timeoutMs`(기본 3000). 비정상 응답·예외·제목과 이미지 모두 없음 → `null`. HTML 엔티티(`&amp;` `&quot;` `&#39;`)는 복원.
- [ ] **Step 5:** `pipeline.ts` 구현(위 순서).
- [ ] **Step 6:** Run: `npx vitest run tests/shared` → PASS
- [ ] **Step 7: Commit** — `git commit -m "feat: save pipeline with gemini fallback and page meta"`

### Task 7: Edge Functions

> 시작 전 사전 준비 P3 확인.

**Files:**
- Create: `supabase/functions/_shared/db.ts`, `supabase/functions/save-items/index.ts`, `supabase/functions/ingest/index.ts`, `supabase/functions/refresh-meta/index.ts`
- Modify: `supabase/config.toml` (`[functions.ingest] verify_jwt = false`)

**Interfaces:**
- Consumes: `processInputs`, `PipelineDeps`, `geminiClassify`, `fetchPageMeta`, `extractUrls`
- Produces (HTTP):
  - `POST /functions/v1/save-items` (Authorization: 사용자 JWT) body `{ inputs: RawInput[]; dryRun?: boolean }` → `200 { results: SaveResult[] }`. `fetchMetaInline = inputs.length <= 3`.
  - `POST /functions/v1/ingest` body `{ token: string; text?: string; url?: string }` → `200 text/plain` 한 줄: `"✅ {카테고리명|미분류}에 저장됨"` / `"이미 {카테고리명|미분류}에 있어요"` / `"링크를 찾지 못했어요"`; 토큰 오류 `401 "설정에서 단축어 주소를 다시 복사해 주세요"`. 여러 링크면 첫 결과 문구 + `" 외 N개"`.
  - `POST /functions/v1/refresh-meta` (사용자 JWT) body `{ itemId: string }` → `200 { metaStatus }`. `meta_status='pending'`인 본인 항목만 갱신.
  - `makeDeps(client: SupabaseClient, userId: string, env: { geminiKey: string; geminiModel: string }): PipelineDeps` (`db.ts`, `npm:@supabase/supabase-js@2`)
- 모든 함수: `OPTIONS` CORS 응답(`Access-Control-Allow-Origin: *`, 헤더 `authorization, content-type, apikey`).

- [ ] **Step 1:** `db.ts` 구현 — camelCase `ItemDraft` ↔ snake_case 컬럼 변환은 이 파일에서만.
- [ ] **Step 2:** `save-items`: 요청 JWT로 클라이언트 생성(RLS 적용) → `auth.getUser()` → `processInputs`.
- [ ] **Step 3:** `ingest`: service role 클라이언트로 `profiles.share_token` 조회 → `extractUrls(url + ' ' + text)` → `via: 'shortcut'` 입력들로 `processInputs(..., { dryRun: false, fetchMetaInline: true })`.
- [ ] **Step 4:** `refresh-meta` 구현.
- [ ] **Step 5:** Deploy: `npx supabase functions deploy save-items --use-api` (ingest, refresh-meta 동일)
- [ ] **Step 6: Verify** — 테스트 계정이 아직 없으므로 `ingest`만 확인:
  - `curl -X POST <URL>/functions/v1/ingest -H "content-type: application/json" -d '{"token":"wrong","text":"x"}'` → `401`
  - 사용자 본인 토큰으로 확인하는 것은 Task 13에서 단축어로 수행.
- [ ] **Step 7: Commit** — `git commit -m "feat: edge functions save-items, ingest, refresh-meta"`

### Task 8: 로그인과 앱 골격

> 시작 전 사전 준비 P4 확인.

**Files:**
- Create: `src/lib/supabase.ts`, `src/lib/types.ts`, `src/lib/api.ts`, `src/auth/AuthProvider.tsx`, `src/auth/LoginPage.tsx`, `src/components/BottomNav.tsx`, `src/components/Toast.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Produces:
  - `supabase` 클라이언트 (env `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`)
  - `src/lib/types.ts`: `ItemRow`, `CategoryRow`, `SuggestionRow` — DB 컬럼 그대로(snake_case)
  - `useAuth(): { user: User | null; loading: boolean; signIn(): Promise<void>; signOut(): Promise<void> }`
  - `saveItems(inputs: RawInput[], dryRun?: boolean): Promise<SaveResult[]>`, `refreshMeta(itemId: string): Promise<void>` (`supabase.functions.invoke`)
  - `useToast(): { show(msg: string, actions?: { label: string; onClick(): void }[], ms?: number): void }` (기본 4000ms)
  - 라우트: `/`(내 목록) `/item/:id` `/shared` `/add` `/share` `/settings`, 로그인 전에는 모두 `LoginPage`. `/share`는 로그인 후 원래 쿼리를 유지한 채 복귀.
- [ ] **Step 1:** 구현. `LoginPage`: 앱 이름, "구글로 시작하기" 버튼(`signInWithOAuth({ provider: 'google', options: { redirectTo: location.href } })`). `BottomNav`: 내 목록 · 공유 · 추가 · 설정.
- [ ] **Step 2: Verify** — `npm run dev` → `http://localhost:5173` 에서 사용자가 구글 로그인 → 하단 탭 4개 표시. 사용자에게 로그인 결과 확인 요청.
- [ ] **Step 3:** Run: `npm test && npm run build` → 통과
- [ ] **Step 4: Commit** — `git commit -m "feat: google login and app shell"`

### Task 9: 내 목록과 상세 화면

**Files:**
- Create: `src/features/items/useItems.ts`, `useCategories.ts`, `filterItems.ts`, `partitionItems.ts`, `MyListPage.tsx`, `ItemDetailPage.tsx`, `src/components/ItemCard.tsx`, `src/components/CategoryChips.tsx`
- Test: `tests/app/filterItems.test.ts`, `tests/app/partitionItems.test.ts`

**Interfaces:**
- Consumes: `supabase`, `ItemRow`, `CategoryRow`, `refreshMeta`, `useToast`
- Produces:
  - `useItems(): { items: ItemRow[]; loading: boolean }` — RLS로 보이는 전체(내 것 + 파트너 공유), Realtime `items` 변경 시 다시 조회
  - `useCategories(): { categories: CategoryRow[]; suggestions: SuggestionRow[] }` — `sort_order` 순, Realtime
  - `filterItems(items: ItemRow[], f: { categoryId: string | 'all' | 'none'; query: string }): ItemRow[]`
  - `partitionItems(items: ItemRow[], myId: string): { mine: ItemRow[]; sharedByMe: ItemRow[]; sharedWithMe: ItemRow[] }`
  - `<ItemCard item showOwner? onClick />`, `<CategoryChips categories value onChange />`

- [ ] **Step 1: Write the failing tests**

```ts
const item = (o: Partial<ItemRow>) => ({ id: '1', user_id: 'me', title: null, raw_text: null, memo: null, url: 'https://a.com',
  category_id: null, shared: false, created_at: '2026-11-03', ...o }) as ItemRow;
test('filterItems by category and case-insensitive search over title/raw_text/memo/url', () => {
  const items = [item({ id: '1', title: '무선 충전기', category_id: 'e' }), item({ id: '2', memo: 'Car 거치대' }), item({ id: '3', url: 'https://shop.com/yoga' })];
  expect(filterItems(items, { categoryId: 'e', query: '' }).map(i => i.id)).toEqual(['1']);
  expect(filterItems(items, { categoryId: 'none', query: '' }).map(i => i.id)).toEqual(['2', '3']);
  expect(filterItems(items, { categoryId: 'all', query: 'car' }).map(i => i.id)).toEqual(['2']);
  expect(filterItems(items, { categoryId: 'all', query: 'YOGA' }).map(i => i.id)).toEqual(['3']);
});
test('partitionItems', () => {
  const items = [item({ id: '1' }), item({ id: '2', shared: true }), item({ id: '3', user_id: 'wife', shared: true })];
  const p = partitionItems(items, 'me');
  expect(p.mine.map(i => i.id)).toEqual(['1', '2']);
  expect(p.sharedByMe.map(i => i.id)).toEqual(['2']);
  expect(p.sharedWithMe.map(i => i.id)).toEqual(['3']);
});
```

- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** `filterItems`, `partitionItems` 구현 → Run → PASS
- [ ] **Step 4:** 화면 구현 (spec 6장 1번):
  - `MyListPage`: 검색창 + `CategoryChips`(전체·카테고리들·미분류) + `ItemCard` 목록, 최신순.
  - `ItemCard`: 썸네일 없으면 출처 아이콘 + `raw_text` 첫 줄. `meta_status === 'pending'`이고 화면에 보이면(`IntersectionObserver`) `refreshMeta` 1회 호출.
  - `ItemDetailPage`: 링크 열기(`target=_blank`), 카테고리 선택(변경 시 `classified_by='manual'`), 메모(입력 멈춘 뒤 800ms 저장), "공유하기"/"공유 취소"(`shared` 토글), 삭제(확인창 → delete). 다른 사람 항목이면 Task 10의 받은 사람용 버튼을 보여준다.
- [ ] **Step 5: Verify** — Supabase 대시보드 SQL 편집기에서 사용자 본인 계정에 항목 2개를 insert하는 SQL을 사용자에게 제공 → 목록·필터·상세 수정이 동작하고, 다른 브라우저 창에서 즉시 반영(Realtime)되는지 확인.
- [ ] **Step 6: Commit** — `git commit -m "feat: my list, filters, item detail"`

### Task 10: 공유 탭

**Files:**
- Create: `src/features/shared/SharedPage.tsx`
- Modify: `src/features/items/ItemDetailPage.tsx`

**Interfaces:**
- Consumes: `useItems`, `partitionItems`, `filterItems`, `saveItems`, `useToast`

- [ ] **Step 1:** `SharedPage`: `sharedByMe` + `sharedWithMe`를 최신순으로 합쳐 표시, 카드에 "나" / "파트너" 표시, `CategoryChips` 필터. 파트너가 없으면 "설정에서 파트너를 연결하면 함께 볼 수 있어요" + 설정 링크.
- [ ] **Step 2:** 받은 항목의 상세 화면 버튼:
  - **삭제** → `hidden_shares` insert, 토스트 "내 화면에서 지웠어요"
  - **내 목록에 담기** → `saveItems([{ url, text: raw_text, title, via: 'copy', copiedFrom: id }])`. 결과가 `duplicate`면 "이미 내 목록에 있어요", `saved`면 "{카테고리}에 담았어요"
  - 카테고리·메모·공유 토글은 숨김
- [ ] **Step 3: Verify** — 아내 계정 없이도: SQL 편집기에서 두 번째 테스트 계정 대신, 사용자에게 Task 13 파트너 연결 후 재확인하도록 체크리스트에 기록. 지금은 `sharedByMe`가 보이는지와 `npm test && npm run build` 통과만 확인.
- [ ] **Step 4: Commit** — `git commit -m "feat: shared tab with hide and copy"`

### Task 11: 추가 화면 (붙여넣기·파일 가져오기)

**Files:**
- Create: `src/features/add/AddPage.tsx`, `PastePanel.tsx`, `ImportPanel.tsx`, `PreviewList.tsx`

**Interfaces:**
- Consumes: `extractUrls`, `parseMetaExport`, `saveItems`, `useCategories`
- Produces: `<PreviewList inputs={RawInput[]} onDone(savedCount: number) />` — 내부에서 `saveItems(chunk, true)`로 미리보기를 받아 표시, 사용자가 항목별 카테고리 변경·체크 해제, "N개 저장" → 선택된 항목의 `categoryId`를 채워 `saveItems(..., false)`.

- [ ] **Step 1:** `PastePanel`: 텍스트 영역 → "링크 찾기" → `extractUrls`가 비면 "링크를 찾지 못했어요", 아니면 각 링크를 `{ url, text: 붙여넣은 전체 텍스트, via: 'paste' }`로 `PreviewList`에 전달.
- [ ] **Step 2:** `ImportPanel`: 사용법 안내(인스타·페북·쓰레드 "내 정보 다운로드" → **JSON 형식** 선택) + ZIP 파일 선택 → `parseMetaExport` → `isHtmlExport`면 "HTML 형식이에요. JSON 형식으로 다시 받아 주세요", 0개면 "가져올 링크가 없어요", `unrecognizedFiles > 0`이면 "인식하지 못한 파일 N개" 표시 → `PreviewList`.
- [ ] **Step 3:** `PreviewList`: 입력을 50개씩 나눠 순서대로 미리보기 요청하고 도착한 것부터 표시(진행률 "120 / 800"). `duplicate`는 "이미 저장됨"으로 회색 표시·체크 해제. AI 제안이 있으면 "새 카테고리 제안: ○○" 표시(미분류로 저장, 제안은 Task 13 설정에서 승인).
- [ ] **Step 4: Verify** — 붙여넣기에 "자료 https://www.youtube.com/shorts/abc 그리고 https://smartstore.naver.com/x?utm_source=ig" 입력 → 미리보기 2개 → 저장 → 내 목록에 2개. `npm test && npm run build` 통과.
- [ ] **Step 5: Commit** — `git commit -m "feat: paste and meta export import with preview"`

### Task 12: 안드로이드 공유 받기와 오프라인 대기열

**Files:**
- Create: `src/features/share/parseSharePayload.ts`, `src/features/share/offlineQueue.ts`, `src/features/share/SharePage.tsx`, `public/icons/icon-192.png`, `public/icons/icon-512.png`
- Modify: `vite.config.ts` (PWA manifest), `src/App.tsx` (시작 시·`online` 이벤트 때 `flushQueue`)
- Test: `tests/app/parseSharePayload.test.ts`, `tests/app/offlineQueue.test.ts`

**Interfaces:**
- Produces:
  - `parseSharePayload(p: { title?: string | null; text?: string | null; url?: string | null }): RawInput[]` (`via: 'share'`)
  - `enqueue(inputs: RawInput[]): Promise<void>`, `flushQueue(send: (inputs: RawInput[]) => Promise<void>): Promise<number>` (보낸 묶음 수 반환, 실패한 묶음은 남김)
- Manifest: `name: '릴스·쇼츠 모음'`, `short_name: '모음'`, `display: 'standalone'`, `start_url: '/'`, `share_target: { action: '/share', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } }`

- [ ] **Step 1: Write the failing tests**

```ts
test('finds link mixed into text when url is empty', () => {
  expect(parseSharePayload({ title: null, text: '이 릴스 봐 https://www.instagram.com/reel/ABC/?igsh=xyz', url: '' }))
    .toEqual([{ url: 'https://www.instagram.com/reel/ABC/?igsh=xyz', text: '이 릴스 봐 https://www.instagram.com/reel/ABC/?igsh=xyz', title: undefined, via: 'share' }]);
});
test('dedupes the same link in url and text', () => {
  expect(parseSharePayload({ url: 'https://youtu.be/x', text: 'https://youtu.be/x?si=1', title: '쇼츠' })).toHaveLength(1);
});
test('no link → empty', () => {
  expect(parseSharePayload({ text: '그냥 글' })).toEqual([]);
});

// offlineQueue.test.ts
import 'fake-indexeddb/auto';
test('keeps failed batches and removes sent ones', async () => {
  await enqueue([{ url: 'https://a.com/1', via: 'share' }]);
  await enqueue([{ url: 'https://a.com/2', via: 'share' }]);
  let n = 0;
  const sent = await flushQueue(async () => { if (n++ === 1) throw new Error('offline'); });
  expect(sent).toBe(1);
  expect(await flushQueue(async () => {})).toBe(1);
  expect(await flushQueue(async () => {})).toBe(0);
});
```

- [ ] **Step 2:** Run → FAIL
- [ ] **Step 3:** 구현 → Run → PASS. `parseSharePayload`의 `text`는 공유된 `text`가 있으면 그것, 없으면 `title`. `offlineQueue`는 `idb-keyval`로 `Date.now()` 키에 묶음 저장.
- [ ] **Step 4:** `SharePage`: 쿼리 파싱 → 링크 없으면 "링크를 찾지 못했어요" + 홈 버튼. 있으면 `saveItems` → 성공 시 토스트 `"{카테고리|미분류}에 저장됨"` + [카테고리 바꾸기 → `/item/:id`] [취소 → 해당 항목 delete], 중복이면 `"이미 {카테고리}에 있어요"`. 네트워크 실패면 `enqueue` 후 "오프라인이라 연결되면 저장할게요". 처리 후 `/`로 이동(토스트 유지).
- [ ] **Step 5:** 아이콘 2개(단색 배경 + "모음" 글자) 생성 후 manifest에 등록.
- [ ] **Step 6:** Run: `npm test && npm run build` → 통과 (실기기 확인은 Task 14)
- [ ] **Step 7: Commit** — `git commit -m "feat: android share target and offline queue"`

### Task 13: 설정 화면

**Files:**
- Create: `src/features/settings/SettingsPage.tsx`, `CategorySettings.tsx`, `PartnerSettings.tsx`, `ShortcutSettings.tsx`

**Interfaces:**
- Consumes: `useCategories`, RPC `create_partner_invite`, `accept_partner_invite`, `unlink_partner`, `regenerate_share_token`, `useAuth().signOut`

- [ ] **Step 1:** `CategorySettings`: 카테고리 목록(이름·아이콘 이모지·키워드를 쉼표로 편집, 순서 위/아래, 추가, 삭제 확인창 "이 카테고리의 항목은 미분류가 돼요"). `pending` 제안: [추가] → 같은 이름 카테고리 생성(키워드에 이름 포함) + 예시 항목을 그 카테고리로 이동 + 제안 `approved`; [무시] → `rejected`.
- [ ] **Step 2:** `PartnerSettings`: 연결 전 — [초대 코드 만들기](6자리 표시, 24시간 유효 안내) / [코드 입력] (RPC 오류 메시지를 그대로 표시). 연결 후 — 파트너 이메일 표시, [연결 끊기] 확인창 "서로 공유한 항목이 보이지 않게 돼요. 내 목록에 담은 항목은 남아요".
- [ ] **Step 3:** `ShortcutSettings`(아이폰 안내): 저장 주소 `<SUPABASE_URL>/functions/v1/ingest`와 내 `share_token`을 각각 복사 버튼으로 제공. 단축어 만드는 법 3단계: ① 새 단축어 → 공유 시트에 표시, 입력은 URL·텍스트 ② "URL의 콘텐츠 가져오기": 방법 POST, 본문 JSON `token`=복사한 값, `text`=단축어 입력 ③ "알림 보기"에 결과 표시. [주소 다시 만들기] → `regenerate_share_token` (기존 단축어는 다시 설정해야 함 안내).
- [ ] **Step 4:** 로그아웃 버튼.
- [ ] **Step 5: Verify** — 카테고리 키워드를 바꾼 뒤 붙여넣기 분류가 바뀌는지 확인. `curl`로 본인 토큰 `ingest` 호출 → `"✅ …에 저장됨"` (사용자가 토큰을 직접 붙여 실행). `npm test && npm run build` 통과.
- [ ] **Step 6: Commit** — `git commit -m "feat: settings for categories, partner, ios shortcut"`

### Task 14: 배포와 실기기 확인

> 시작 전 사전 준비 P5 확인.

**Files:**
- Create: `vercel.json` (`{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }`), `README.md` (설치·설정·단축어 안내 요약)

- [ ] **Step 1:** GitHub 저장소 생성·push는 사용자 확인 후 진행(비공개 저장소). Vercel에서 저장소 가져오기 → 환경변수 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` 입력(사용자).
- [ ] **Step 2:** Supabase Auth의 Site URL·Redirect URL에 Vercel 주소 추가(사용자).
- [ ] **Step 3: 실기기 체크리스트** (사용자와 함께)
  - [ ] 안드로이드 크롬에서 열기 → 홈 화면에 설치 → 인스타 릴스 공유 → "모음" 선택 → 토스트로 저장 확인
  - [ ] 비행기 모드에서 공유 → 연결 후 자동 저장
  - [ ] 아이폰에서 로그인 → 설정의 안내대로 단축어 생성 → 릴스 공유 → 알림 확인
  - [ ] 파트너 연결 → 한쪽에서 공유 → 상대 공유 탭에 표시 → 상대가 삭제해도 원본 유지 → "내 목록에 담기"
  - [ ] PC 브라우저에서 같은 계정 → 휴대폰 저장이 즉시 보임
  - [ ] Meta 내보내기 ZIP(JSON) 가져오기
- [ ] **Step 4: Commit** — `git commit -m "chore: vercel deploy config and readme"`

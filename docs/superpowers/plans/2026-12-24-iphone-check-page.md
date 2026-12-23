# 아이폰 확인 화면(0단계) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 새 학습 앱에 필요한 기기 기능이 사용자의 아이폰 홈 화면 앱에서 되는지 5분 안팎에 확인하고, 결과를 한 번에 복사하게 한다.

**Architecture:** `check/` 아래의 독립 정적 페이지. 판정은 화면 없는 순수 함수(`logic.js`), 저장은 `store.js`(IndexedDB), 화면 흐름은 `app.js`가 맡는다. 진행 상태를 저장하므로 앱을 닫았다 열어도 이어진다. 저장소 최상위의 옛 앱 파일은 건드리지 않는다.

**Tech Stack:** HTML, CSS, ES 모듈 자바스크립트(빌드 없음, 외부 라이브러리 없음). 시험은 `node --test`와 Playwright(Chromium, iPhone 프로필).

**Spec:** `docs/superpowers/specs/2026-12-23-language-learning-app-design.md` 10장 0단계, 3장, 11장

## Global Constraints

- 배포 주소는 `https://<계정>.github.io/cemsvoca/check/`이다. 모든 경로는 상대 경로로 쓴다. 외부 글꼴, CDN, 분석 도구를 쓰지 않는다.
- 판 번호 `0.1.0`. `package.json`의 `version`과 화면 하단 표시가 같다.
- 열쇠와 개인 정보를 받지 않는다. 녹음은 기기 밖으로 보내지 않고 저장하지 않는다.
- 화면 문구는 한국어이다. 제목, 항목, 단추는 명사형, 안내는 '~합니다'로 쓴다. 쓰지 않는 말: 고르다, 끝나다, 바로, 꼭, 따로, 보통. 이모지와 엠대시를 쓰지 않는다. 문구는 이 문서의 것을 그대로 쓴다.
- 누르는 영역 44px 이상, 간격 8px 이상, 본문 16px 이상, 글자 대비 4.5:1 이상(밝은 화면과 어두운 화면 모두). 색만으로 상태를 나타내지 않는다. `prefers-reduced-motion`을 지킨다. 확대를 막지 않는다. 안전 영역(`env(safe-area-inset-*)`)을 지킨다.
- 단추 모양의 요소는 `<button>`을 쓰고, 초점 표시를 지우지 않는다. 상태 변화는 `aria-live="polite"` 영역에 알린다.
- 문자열은 `textContent`로만 넣는다(`innerHTML` 금지).

## 화면 설계

소재는 중국어 글씨 연습장의 田字格이다. 이 화면에서 기억에 남을 것은 이것 하나이고, 나머지는 조용하게 둔다.

- 색(밝은 화면 / 어두운 화면): 종이 `#FFFFFF` / `#16211E`, 바탕 `#F1F6F3` / `#0F1715`, 글자 `#1B2A26` / `#E9F1ED`, 보조 글자 `#4C5F58` / `#A9BBB3`, 칸 선 `#A9CDBB` / `#3D5A4E`, 주 단추 `#1F6B4C`(글자 흰색) / `#86D1AC`(글자 `#0F1715`), 문제 표시 `#B3261E` / `#FFB4A9`. CSS 변수로만 쓴다.
- 글꼴: 한국어와 영어는 기기 글꼴(`-apple-system, "Apple SD Gothic Neo", sans-serif`), 중국어는 `lang="zh-Hant-TW"`와 `"PingFang TC", "Noto Sans TC", sans-serif`. `html`에 `font: -apple-system-body`를 두어 아이폰의 글자 크기 설정을 따르고, 크기는 모두 `rem`으로 쓴다.
- 배치: 한 화면에 한 단계. 왼쪽 정렬. 맨 위에 진행 표시(칸 6개, 지난 칸은 채움, 화면 낭독용 글 '6단계 가운데 2단계'), 가운데에 할 일, 아래에 주 단추 하나. 폭은 최대 32rem.
- 중국어 문장은 글자마다 정사각형 칸(가운데 점선 십자)에 한 자씩 넣는다. 한 줄이 화면 폭을 넘지 않게 칸 크기를 줄인다(`min(2.75rem, (100vw - 여백) / 글자 수)`). 문장부호도 한 칸을 쓴다. 소리가 나는 줄만 칸 선이 주 단추 색으로 진해진다.
- 카드 상자, 그림자, 그러데이션, 장식용 라벨을 두지 않는다. 구분은 여백으로 한다.

```
 ■■□□□□
 중국어 음성
 대화 다섯 줄을 이어서 들려줍니다.

 ┌─┬─┬─┬─┬─┬─┬─┬─┐
 │你│好│，│請│問│要│…
 └─┴─┴─┴─┴─┴─┴─┴─┘
 (줄마다 반복)

 [ 대화 듣기 ]
 들린 소리
 [대만 중국어] [대륙 중국어] [구별하기 어려움] [소리 없음]
 이 아이폰의 음성: Meijia, zh-TW
```

## 단계와 문구

| 단계 | 제목 | 안내 | 하는 일 | 통과 / 문제 |
|---|---|---|---|---|
| 1 | 홈 화면에 추가 | Safari로 연 화면에서 공유 메뉴를 열고 '홈 화면에 추가'를 선택합니다. 공유 단추가 보이지 않으면 더 보기(…) 안에 있습니다. 추가한 후에는 홈 화면의 '아이폰 확인' 아이콘으로 다시 엽니다. | 홈 화면 앱으로 열렸는지 자동 확인. 열렸으면 '홈 화면 앱으로 열렸습니다.'와 `[다음]`. 아니면 보조 단추 `[추가하지 않고 계속]` | standalone이면 통과, 건너뛰면 문제 |
| 2 | 중국어 음성 | 대화 다섯 줄을 이어서 들려줍니다. | `[대화 듣기]`. 한 번 누르면 다섯 줄이 1초 간격으로 저절로 이어짐. 후에 '들린 소리' 선택: 대만 중국어, 대륙 중국어, 구별하기 어려움, 소리 없음 | zh-TW 음성이 있고 다섯 줄이 재생되었고 '소리 없음', '대륙 중국어'가 아니면 통과 |
| 3 | 영어 음성 | 영어 한 문장을 들려줍니다. | `[문장 듣기]`. 후에 '들린 소리': 자연스러움, 어색함, 소리 없음 | en-US 음성이 있고 '소리 없음'이 아니면 통과 |
| 4 | 녹음 | 3초 동안 녹음하고 다시 들려줍니다. 녹음한 소리는 저장하지 않습니다. | `[3초 녹음]` → 자동 정지 → `[녹음 듣기]` → '내 목소리': 들림, 들리지 않음 → `[중국어 다시 듣기]` → '녹음 전과 비교한 크기': 같음, 작아짐, 소리 없음 | 들림이고 같음이면 통과. 나머지는 문제 |
| 5 | 파일 가져오기 | 시험 파일을 '파일' 앱에 저장한 후 다시 가져옵니다. | `[시험 파일 저장]`(파일 공유가 되면 공유 창, 아니면 내려받기) → `[저장한 파일 선택]` | 내용이 저장한 것과 같으면 통과 |
| 6 | 저장 유지 | 확인용 값을 이 아이폰에 저장했습니다. 앱을 완전히 닫은 후 홈 화면 아이콘으로 다시 엽니다. | 다시 열리면 자동 판정하고 결과 화면으로 이동. `[지금 결과 보기]`는 보조 단추(미확인으로 기록) | 이전 실행에서 저장한 값이 읽히면 통과 |
| 결과 | 확인 결과 | 결과를 복사해 대화창에 붙여 넣어 주세요. | 항목별 결과 목록, `[결과 복사]`, 보조 단추 `[처음부터 다시]` | |

- 모든 단계에 보조 단추 `[건너뛰기]`(1, 6단계 제외). 건너뛴 항목은 '미확인'이다.
- 결과 화면에 'AI 직접 연결' 한 줄이 더 있다. 화면을 열 때 열쇠 없이 `https://generativelanguage.googleapis.com/v1beta/models?key=check`를 한 번 부르고, 응답 본문을 읽을 수 있으면 상태 코드와 관계없이 통과, 네트워크 오류면 문제이다.
- 중국어 다섯 줄(설계서 6.8의 자체 작성 문장): `你好，請問要喝什麼？` `我要一杯珍珠奶茶。` `要大杯還是小杯？` `大杯，謝謝。多少錢？` `六十塊。`
- 영어 문장(설계서 6.9): `He got up at three every morning, burned the first few batches, and kept at it.`

결과 복사 형식(줄 순서와 이름 고정)

```
아이폰 확인 0.1.0
홈 화면 앱: 통과
중국어 음성: 통과 (대만 중국어, Meijia zh-TW, 5/5줄)
영어 음성: 통과 (자연스러움, Samantha en-US)
녹음: 문제 (들림, 녹음 후 작아짐)
파일 가져오기: 통과
저장 유지: 통과 (유지 요청 허용)
AI 직접 연결: 통과 (400)
기기: iOS 19.1, 393x852
```

## Review Focus

- 음성 목록이 처음에 비어 있다가 늦게 채워진다: `voiceschanged` 또는 최대 2초 재시도 후 판정한다.
- 음성 합성이 종료 신호를 주지 않는다: 줄마다 제한 시간(글자 수 × 600ms + 3초)이 지나면 다음 줄로 넘어가고 재생된 줄 수에 넣지 않는다. 화면이 멈추지 않는다.
- 마이크 권한이 거부되거나 녹음 기능이 없다: 이유와 해결 방법을 보여 주고 다음 단계로 갈 수 있다.
- 같은 화면을 새로 고침만 한다: 저장 유지 통과로 판정하지 않는다(`navigation.type === 'reload'`).
- 다른 앱 안의 브라우저나 사파리 탭에서 연다: 1단계에서 머물며 안내하고, 건너뛰어도 끝까지 갈 수 있다.

---

### Task 1: 판정과 결과 문구

**Files:**
- Create: `package.json` (`{"name":"cemsvoca","version":"0.1.0","private":true,"type":"module","scripts":{"test":"node --test tests/","test:ui":"node tests/check/flow.mjs"}}`)
- Create: `check/logic.js`
- Test: `tests/check/logic.test.mjs`

**Interfaces:**
- Produces:
  - `VERSION: '0.1.0'`, `ZH_LINES: string[5]`, `EN_LINE: string`, `STEPS: ['install','zh','en','record','file','keep']`
  - `pickVoice(voices: {name,lang,localService,default}[], lang: string): voice|null` 정확히 같은 `lang`(대소문자와 `_`/`-` 차이 무시), 그중 `localService` 우선, 없으면 `null`
  - `lineTimeoutMs(text: string): number` = 글자 수 × 600 + 3000
  - `verdict(step: string, data: object): 'pass'|'fail'|'unknown'` 데이터가 없거나 `skipped: true`면 `unknown`
  - `reopenOk({savedRunId, currentRunId, navType}): boolean`
  - `testFileText(token: string): string`(JSON, `{"format":"cems-check-1","token":…}`), `checkFileText(text: string, token: string): boolean`(깨진 JSON이면 `false`)
  - `resultText(state: object, env: {ios, width, height}): string` 위의 형식
- 상태 모양: `{runId, step, token, install:{standalone}, zh:{voice,lang,played,answer}, en:{voice,lang,answer}, record:{error,heard,after}, file:{ok}, keep:{ok,persisted}, ai:{ok,status}}`

- [ ] 시험 작성: `pickVoice`(빈 목록 → null, `zh_TW` 표기, zh-CN만 있으면 null, 로컬 우선), `verdict`(표의 통과 조건마다 하나, 건너뜀 → unknown), `reopenOk`(같은 runId → false, 다른 runId이고 `reload` → false, 다른 runId이고 `navigate` → true), `checkFileText`(같음, 다른 token, 깨진 JSON), `resultText`(위 예시와 글자까지 같음, 미확인 항목은 `미확인`)
- [ ] `npm test` 실패 확인 → 구현 → 통과 확인 → 커밋

### Task 2: 화면과 흐름

**Files:**
- Create: `check/index.html`, `check/check.css`, `check/app.js`, `check/store.js`, `check/manifest.webmanifest`, `check/icon.svg`, `check/icon-180.png`, `check/icon-512.png`
- Test: `tests/check/flow.mjs`

**Interfaces:**
- Consumes: Task 1의 모든 이름
- Produces: `store.js`의 `load(): Promise<object|null>`, `save(state): Promise<void>`, `clear(): Promise<void>` (IndexedDB `cems-check`, 저장소 `state`, 키 `current`). 저장이 안 되면 메모리로 계속하고 '저장 유지'를 문제로 기록한다.

- [ ] 시험 작성(Playwright, iPhone 프로필, `speechSynthesis`·`getUserMedia`·`MediaRecorder`·AI 요청을 대역으로 교체, 모든 `evaluate`에 제한 시간):
  1. 전체 흐름: 홈 화면 앱 상태로 1단계부터 결과까지 실제로 누르고, 새 문서로 다시 열면 저장 유지가 통과하고 복사 내용이 형식과 같음
  2. 음성 목록이 1초 늦게 채워져도 zh-TW를 찾음
  3. 종료 신호가 없는 음성에서도 제한 시간 후 선택 단추가 나타나고 `0/5줄`로 기록(시계는 `page.clock`으로 앞당김)
  4. 마이크 거부 시 안내 문구가 나오고 `[건너뛰기]`로 진행
  5. 새로 고침만 하면 저장 유지가 통과가 아님
  6. 사파리 탭 상태에서 `[추가하지 않고 계속]`으로 결과까지 진행
  7. 375px, 393px, 1024px 폭과 글자 크기 200%에서 가로 스크롤 없음, 누르는 영역 44px 이상, 밝은·어두운 화면에서 글자 대비 4.5:1 이상
- [ ] 실패 확인 → 구현 → `npm test && npm run test:ui` 통과 확인
- [ ] 화면 사진(밝은·어두운 화면, 단계별)을 직접 보고 '화면 설계'와 다른 곳, 잘린 곳, 겹친 곳을 고침
- [ ] 문구 점검: 화면 글자를 모아 쓰지 않는 말과 이모지, 엠대시를 찾음 → 커밋

아이콘은 田字格 한 칸 안에 `文` 한 글자이다(바탕 `#1F6B4C`, 선 `#A9CDBB`, 글자 흰색). `icon.svg`를 Chromium으로 그려 PNG를 만든다. 애플 아이콘에는 투명한 부분이 없어야 한다.

## 배포와 실제 확인

- 이 저장소의 사이트는 `main`에서 배포된다. 따라서 실제 아이폰 확인은 PR을 합친 후에 한다. 옛 앱 파일은 바뀌지 않으므로 기존 주소는 그대로 동작한다.
- 사용자가 결과를 붙여 넣으면 설계서 11장의 해당 줄을 갱신하고 1단계 계획에 반영한다.

# 자료실, 엑셀 가져오기, 목적별 덱(0.3.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사용자가 가진 엑셀 자료를 자료실로 들여 사전, 필터, 덱의 재료로 쓰고, 공부 목적별 덱이 '오늘 시작'의 내용을 정하게 한다.

**Architecture:** 올린 행은 자료실(`library`)에만 있다가 처음 쓰일 때 항목이 된다. 엑셀 읽기와 저장은 `src/store`, 규칙은 `src/engine`, 화면은 덱 시트, 가져오기 미리 보기, 낱말 확인 세 개다. 단추는 '오늘 시작' 하나 그대로다.

**Tech Stack:** `2026-12-24-first-app.md`와 같다. 엑셀 읽기는 자료 점검 보고서의 측정으로 정한 방법 하나를 `readTable()` 뒤에 둔다.

**Spec:** `docs/superpowers/specs/2026-12-23-language-learning-app-design.md` 5.17과 그에 딸린 수정

## Global Constraints

- `2026-12-24-first-app.md`의 Global Constraints를 그대로 따른다. 판 번호는 `0.3.0`.
- 사용자의 엑셀 파일과 그 글자는 저장소, `app/`, 시험 자료 어디에도 넣지 않는다. 시험 자료는 새로 만든 작은 파일로 하고, 실제 파일 시험은 저장소 밖에서 한다.
- 급수, 빈도, 우선순위, 목록 소속은 AI로 채우지 않는다. AI 추정값은 표시하고 필터에서 기본으로 뺀다.
- 자료실의 행을 표현장과 새 카드 줄에 직접 넣지 않는다.
- 자료실에서 올라온 항목은 묶음에 속하지 않으므로 `Item`에 선택 필드 `lang`을 더하고, 엔진(문장 목록)과 저장소(`lang+lemma` 색인)가 함께 쓴다. ID에서 언어를 읽지 않는다.

## 12. 세 층: 자료실, 만남, 복습

사용자에게는 예문이 달린 영어 약 8,800항목과 중국어 약 11,000항목이 이미 있습니다. 이것을 그대로 표현장과 새 카드 줄에 넣으면 옛 앱의 9,447행 문제가 돌아옵니다. 그래서 세 층으로 나눕니다.

| 층 | 무엇 | 어디에 저장 | 어디에 보임 |
|---|---|---|---|
| 자료실 | 올린 파일의 모든 행 | `library` 저장소(색인 있음). 엔진에 넘기는 Snapshot에 넣지 않음 | 글에서 낱말을 눌렀을 때의 뜻, 표현장 검색의 '자료실' 결과, 덱의 수(확인 전 n) |
| 만남 | 시작한 묶음의 항목 + 자료실에서 올라온 항목(눌러 봤거나 덱의 확인을 거친 것) | `items` 저장소(지금과 같음) | 표현장 |
| 복습 | 후보와 카드 | `cards`(지금과 같음) | 복습 구간, 표현장의 상태 |

- 올라오기: 자료실의 행이 처음 쓰이는 순간(글에서 눌러 그 뜻을 선택, 덱의 확인, '복습에 넣기') 같은 ID의 항목(`Item`)과 예문(`Variant`)으로 `items`, `variants`에 복사됩니다. 그 후는 묶음의 항목과 똑같이 다룹니다.
- '확인을 거쳤고 카드가 없는 항목'이 곧 아는 것으로 둔 낱말입니다. 표현장의 '복습 밖' 상태와 같아 새 상태 저장이 필요 없습니다.
- 자료실은 세 가지로 쓰입니다.
  1. 사전: 붙여 넣은 글과 영어 글(`coverage: selected`)에서 항목이 없는 곳을 누르면 자료실에서 찾아 사용자의 뜻, 속성, 예문을 보여 줍니다. AI 없이 됩니다. 설계서 5.7의 '뜻 입력' 칸은 자료실에 없을 때만 나옵니다.
  2. 덱: 목적별 범위(HSK 4급, TOEFL High, 구동사, 관용어)의 재료(14장).
  3. 교체 문장: 올라온 항목의 Example1, Example2가 5.6의 문장 후보가 됩니다. 기기에서 만든 항목의 교체 문장을 AI 호출 B 없이 채웁니다.
- 대만 기준과 대륙 기준: HSK 파일은 대륙 표준입니다. 올릴 때 파일에 '기준'(대만, 대륙, 없음)을 붙이고, 뜻 표시에 `HSK 목록 · 대륙 기준`을 함께 보여 줍니다. 묶음에 항목이 있는 낱말은 묶음의 뜻과 병음이 먼저이고, 대륙 기준 예문은 대만 대화 묶음에서 온 카드의 교체 문장으로 쓰지 않습니다 [판단].

### 12.1 속성과 출처

```ts
export type AttrValue = { v: string; by: 'source' | 'user' | 'ai'; src?: string };  // src: 공개 목록 이름, 파일 이름, 모델 이름
// Item.attrs?: Record<string, AttrValue>      키는 열 이름을 정리한 것: freq, priority, register, formality, currency, medium, cefr, toefl, coca, hsk, tocfl, l1, l2, pos ...
// Item.extra?: Record<string, string>         표시만 하는 열: en(영어 풀이), syn, ant, colloc, error, measure, simp, formal, literal, origin ...
```

| 출처 | 뜻 | 생기는 곳 | 필터에서 |
|---|---|---|---|
| `source` | 공개 목록의 값. 목록 이름이 붙음 | 올릴 때 그 열에 출처 이름을 적은 경우(예: Frequency 열 ← 'COCA'), 공개 목록 적용(12.2), 묶음 제작자가 준 `exam` | 기본 포함 |
| `user` | 사용자의 파일이나 입력에서 온 값 | 출처 이름 없이 올린 열, 자세히에서 직접 고친 값 | 기본 포함 |
| `ai` | AI의 추정 | 12.4의 호출만 | 기본 제외. 필터 시트의 'AI 추정 포함'을 켜면 포함. 화면에서는 값 옆에 'AI' |

- 사용자의 옛 파일은 공개 자료로 채운 행과 옛 앱의 AI 프롬프트(21개 열을 한 번에 채우는 지시문, 우선순위 계산식 포함)로 채운 행이 한 열에 섞여 있고 구분하는 표시가 없습니다 [판독: 영어 v8.6 `AI_PROMPTS`]. 그래서 열 전체를 `user`(출처는 파일 이름)로 들이고, 사용자가 출처 이름을 적은 열만 `source`가 됩니다.
- 값의 우선순위: 같은 항목의 같은 속성에 값이 여럿이면 `user` → `source` → `ai` 순서로 하나만 씁니다. 묶음의 `exam`은 `source`(출처는 묶음의 `source.name`)로 읽습니다.
- 묶음에서 온 항목에 붙인 속성은 묶음을 다시 가져와도 남도록 `Mark.attrs`에 저장합니다.

### 12.2 공개 목록을 기존 항목에 적용

빈도 목록이나 시험 낱말 목록(엑셀, CSV)을 '속성만 적용'으로 올리는 경우입니다.

1. 열 지정: 낱말 열 하나, 값 열(여러 개 가능)과 속성 이름, 출처 이름(필수).
2. 맞추기: 언어별 정리 키로 자료실과 만난 항목을 찾습니다. 영어는 소문자, 앞뒤 공백 제거, 끝의 뜻 번호 제거(`bank1` → `bank`). 중국어는 NFC, 뜻 번호(`行¹`) 제거, 번체 글자 그대로. 활용형 추정은 하지 않습니다(항목이 기본형).
3. 미리 보기: 맞은 수, 값이 바뀌는 수, 뜻이 여럿인 어형 수, 맞지 않은 수.
   - 뜻이 여럿인 어형(`bank1`, `bank2`): [모두 적용](기본) 또는 [건너뛰기]. 모두 적용한 값은 자세히에 '어형 기준'으로 표시합니다. 빈도와 시험 목록은 어형 단위 값이기 때문입니다.
   - 맞지 않은 낱말: 항목을 만들지 않습니다. 목록 파일로 내려받을 수 있고, 뜻 열이 있는 파일이면 '자료실로 가져오기'(13장)로 다시 올립니다.
   - 간체만 있는 목록은 번체 항목과 맞추지 못하고 '맞지 않음'으로 나옵니다(기기에 변환 표를 두지 않음).

### 12.3 속성 필터

- 표현장의 필터 시트에 '속성' 묶음이 생깁니다. 지금 보이는 표현 가운데 값이 있는 속성만, 값이 12종 이하인 것만 그룹으로 나옵니다. 그룹이 6개를 넘으면 채움 수가 많은 6개를 보이고 나머지는 [더 보기].
- 값마다 수를 보이고 '미지정'을 둡니다. 조합은 3.2와 같습니다.
- 급수(`exam`) 그룹은 속성 그룹의 하나가 됩니다.

### 12.4 AI가 채워도 되는 것

| 구분 | 속성 | 규칙 |
|---|---|---|
| 목록에서만 | 빈도, 우선순위, CEFR, TOEFL, COCA, HSK, TOCFL 같은 급수·목록 소속 | AI에 묻지 않음. 값이 없으면 '미지정' |
| AI 추정 가능 | 격식도, 매체, 시대성(정의가 있는 판단형) | 아래 호출 F로만 |
| 사용자만 | 주제 분류(L1, L2), 태그 | AI에 묻지 않음 |

호출 F(속성 추정, 5단계 AI 연결 후)

- 한 번에 속성 하나. 입력: 속성 이름, 허용 값과 각 값의 정의, 항목 최대 40개(기본형, 뜻, 문장 하나). 출력: 항목마다 허용 값 하나 또는 `모름`.
- 검사 ① 허용 값 밖이면 버림 ② 묶음마다 값을 아는 항목 5개를 섞어 넣고 4개 이상 맞지 않으면 그 묶음 전체를 버림 ③ 검토 호출 D가 같은 항목에 같은 값을 낼 때만 저장.
- 저장 값은 `by: 'ai'`. 사용자가 자세히에서 값을 눌러 확정하면 `user`가 됩니다.
- 한 행의 모든 열을 한 번에 채우는 호출은 두지 않습니다. 뜻과 예문은 속성이 아니라 콘텐츠이며 7.3의 A, B, C로만 만듭니다.

## 13. 엑셀·CSV 가져오기

### 13.1 실제 파일에서 확인한 것 [측정]

이 문서의 시험용 읽기 코드(13.5)로 머리글과 행 수만 읽었습니다.

| 파일 | 크기, 읽는 시간 | 시트(행 수는 머리글 포함) |
|---|---|---|
| 내 자료.xlsx | 1.39MB, 184ms | Vocabulary 6,214 / Idioms 830 / Collocations 586 / Grammar 106 / Phrasal_Verbs 616 / Expressions 518. 자료가 아닌 시트: 프롬포트, Dashboard, Taxonomy, Dropdown_Lists, Sheet2(49행, 다른 열 구성) |
| 옛 업로드 형식 | 0.02MB, 3ms | Vocabulary 20 / Phrasal_Verbs 4 / Expressions 3 (옛 앱의 21, 19, 17열) |
| HSK 목록 | 1.35MB, 125ms | Chinese 11,129 (14열) |

설계에 반영할 사실

- 머리글이 첫 줄이 아닙니다(영어 파일은 첫 줄이 '📘 어휘 (Vocabulary)' 같은 제목, 머리글은 둘째 줄).
- 머리글에 설명이 붙어 있습니다: `Measure_CHT(명사일 경우)`, `Synonym_CHT (가능한 다양하게..)`, `Traditional_CH(CHT)`.
- 같은 뜻의 열 이름이 파일마다 다릅니다: `Register`(v18)와 `Formality`·`Currency`·`Medium`(옛 업로드 형식), `Meaning1_KO`와 `Meaning_KO`.
- 시트마다 열이 다릅니다: Idioms(`Literal_Meaning`, `Origin`, `Korean_Equiv`), Collocations(`Base_Word`, `Collocate`, `Korean_Error`, `Correct_Form`), Grammar(`Form`, `Meaning`, `Use`, `Example_Correct1`, `Example_Wrong`, 복습 열 `Next_Review`·`Interval`·`Ease_Factor`·`Mastery`).

### 13.2 열 인식

1. 시트마다 처음 10줄에서 아는 열 이름이 가장 많이 맞는 줄을 머리글로 잡습니다. 3개 미만이면 '쓰지 않는 시트'입니다.
2. 열 이름 정리: `(` 앞까지만, 공백과 `_` 제거, 소문자.
3. 시트 종류는 열쇠 열로 정합니다.

| 열쇠 열 | 항목 종류 | 기본형 | 뜻 | 예문 |
|---|---|---|---|---|
| `Word` | `word` | Word | Meaning1_KO, Meaning_KO | Example1, Example2 |
| `Phrasal_Verb`, `Idiom`, `Collocation`, `Expression` | `expr` | 그 열 | Meaning1_KO, Meaning_KO | Example1, Example2 |
| `Form`(문법) | `pattern` | Form | Meaning | Example_Correct1, Example_Correct2, Conversation_Example |
| `Traditional_CH` | `word`(4글자 이상이거나 문장부호가 있으면 `expr`) | Traditional_CH, 읽기는 Pinyin | Meaning_KO | Example_CHT + Example_KO |

4. 나머지 열의 배정
   - 속성(필터가 됨): CEFR, Frequency, Priority, Register, Formality, Currency, Medium, TOEFL_Rel, COCA_Genre, HSK, TOCFL, L1, L2, L3, POS, Category, Transparency, Separable, Function, Style_Tags(쉼표로 나눈 여러 값).
   - 표시만(`extra`): Meaning1_EN, Synonyms, Antonyms, Key_Collocation, Common_Error, Korean_Error, Correct_Form, Formal_Equivalent, Similar_Expr, Literal_Meaning, Origin, Korean_Equiv, Measure_CHT, Simplified_CH, Collocation_CHT, Use, Signal_Words, Korean_Comparison, Example_Wrong, 비고.
   - 들이지 않음: 옛 학습 기록 열(reviewCount, stability, nextReview, Interval, Ease_Factor, Mastery 등). 옛 기록은 이전하지 않는다는 결정대로입니다. `starred`와 `tags`만 북마크와 메모(`#말`)로 들입니다.
   - 모르는 열: 미리 보기에 '쓰지 않는 열'로 보이고, 열마다 '속성으로' 또는 '표시만'으로 바꿀 수 있습니다.
5. 한 행은 한 뜻입니다. `Meaning2_KO`가 있으면(영어 낱말의 32%) 같은 항목의 쓰임 설명에 '다른 뜻: …'으로 넣고 항목을 나누지 않습니다. Example2가 둘째 뜻의 예문인지 기계가 알 수 없기 때문입니다 [판단]. 완전히 다른 뜻은 옛 앱처럼 `bank1`, `bank2`로 행을 나눈 것을 따릅니다.

### 13.3 미리 보기와 저장

저장 전에 화면 하나로 보여 주고, [가져오기]를 눌러야 저장합니다.

- 시트별: 종류, 행 수, 새 항목, 바뀜, 그대로.
- 문제(행은 들이되 표시): 예문 없음, 예문에 그 낱말이 없음(자리 표시용 예문 포함. 문장으로 쓰지 않음), 병음 없음(중국어), 둘째 뜻 있음.
- 문제(행을 들이지 않음): 기본형 없음, 뜻 없음, 파일 안에서 같은 열쇠가 두 번, 칸이 2,000자 초과, 오류 값(`#N/A`).
- 속성 열별 채움 수와 값 종류, 출처 이름 입력 칸(비우면 '내 파일').
- 파일의 기준(중국어): 대만, 대륙, 없음.

ID와 다시 올리기

- ID는 파일 내용에서 정해집니다: `<언어>:<열쇠 칸 그대로>:u<시트 종류 한 글자>`(예: `en:bank1:uw`, `en:give up:up`, `zh:還是:uw`). 설계서 6.1의 '만든 곳'에 `u`(사용자 파일)를 더합니다.
- 같은 파일을 다시 올리거나 고친 파일을 올리면 같은 열쇠는 같은 ID가 됩니다. 뜻이나 예문이 달라진 행은 `rev`를 올려 바꾸고, 카드와 기록은 ID에 붙어 있으므로 그대로입니다. 파일에서 없어진 행은 자료실에서 지우되 이미 올라온 항목은 남깁니다.
- 묶음에 같은 기본형의 항목이 이미 있는 경우: 합치지 않고 둘 다 둡니다(뜻이 같은지 기계가 알 수 없음). 미리 보기에 수를 보이고, 자세히 시트의 [같은 뜻으로 합치기](`aliasOf`)는 다음 판에 둡니다.

한도와 형식

- 파일 10MB, 시트당 20,000행, 60열. `.xlsx`와 `.csv`(UTF-8, 실패하면 EUC-KR로 다시 읽음). `.xls`와 암호가 걸린 파일은 사유와 함께 거절합니다.
- 올린 기록(`uploads`): 파일 이름, 크기, SHA-256, 날짜, 시트별 행 수와 열 배정, 열별 출처 이름, 기준. 파일 자체는 저장하지 않습니다.
- 올린 자료는 `private`로 취급합니다. 앱이 AI에 보낼 수 있는 것은 기본형, 읽기, 뜻뿐입니다(7.6).
- 양식 내려받기: 앱에 함께 넣은 고정 파일 `양식-영어.xlsx`, `양식-중국어.xlsx`(열 이름과 예시 두 줄). 내보내기는 CSV로 합니다. 엑셀 파일을 쓰는 코드는 두지 않습니다.

### 13.4 크기와 저장

- 약 20,000행. 원문 글자 기준 6~10MB로 어림합니다(영어 한 행 약 500바이트, 중국어 약 250바이트) [어림. 정확한 값은 자료 점검 결과로 확정].
- `library` 저장소: 키 `id`. 색인 `lang+key`(정리한 기본형: 사전 찾기와 맞추기), `tags`(여러 값 색인: `hsk:4`, `toefl:High`, `sheet:Idioms`, `kind:expr` 같은 토막. 덱의 조건 검색), `upload`.
- Snapshot에는 자료실을 넣지 않습니다. 엔진이 받는 것은 켜진 낱말 덱마다 다음에 확인할 행 60개(`feed`)와 수(`counts`)뿐이며 저장 층이 색인으로 읽어 줍니다.
- 사전 찾기는 저장 층의 비동기 함수입니다. 누른 낱말 → 정리 키 → 영어는 활용 꼬리(-s, -es, -ed, -d, -ing, -ies, 겹자음)를 뗀 후보, 여러 낱말 표현은 누른 자리 앞뒤 5낱말 이내에서 가장 긴 일치. 중국어 초안 글은 누른 글자에서 시작하는 가장 긴 일치(6글자까지). 뜻이 여럿이면 모두 보여 주고 사용자가 선택한 뜻이 올라옵니다.
- 백업은 자료실을 포함합니다(6.7의 '모든 저장소'). 파일이 약 10MB가 됩니다.
- 아이폰의 저장 유지(0단계 ③)가 아직 '미확인'입니다. 저장소가 지워져도 자료실은 원본 파일로 다시 만들 수 있고 ID가 같으므로, 카드와 기록만 백업에서 되살리면 됩니다.

### 13.5 엑셀 읽기 방법

| 선택지 | 확인한 사실 | 판단 |
|---|---|---|
| SheetJS(npm `xlsx`) | npm의 최신이 0.18.5(2022.3.24.)에서 멈춤 [측정: npm 등록 정보]. 그 후 판은 제작사 자체 배포처에서만 받는데 이 환경에서 열지 못함 [미확인]. 옛 앱은 0.18.5를 CDN으로 불러 씀 | 쓰지 않음 |
| ExcelJS 4.4.0 | 2023.10.19. 이후 새 판 없음, 풀린 크기 21.8MB, Node용 의존성 9개 | 쓰지 않음 |
| read-excel-file 9.3.32 | MIT, 2026.12.22. 갱신, 읽기 전용, 의존성 4개(fflate 포함) | 대안 |
| 직접 만든 읽기 | xlsx는 zip + XML. 54줄(3.6KB)로 시험: zip 목록 읽기, `DecompressionStream('deflate-raw')`, 공유 문자열과 시트 XML. 사용자의 실제 파일 3종, openpyxl·LibreOffice·SheetJS 0.18.5로 만든 파일을 모두 읽음(위 표의 시간). 의존성 없음, Node에서 그대로 시험 가능 | 권고 |

- 권고: 직접 만든 읽기를 `readTable(bytes, name) → Table[]` 뒤에 두고, 사용자의 실제 파일을 비공개 시험 자료로(저장소 밖) 고정합니다. 읽지 못하는 파일이 나오면 같은 함수 뒤에서 read-excel-file로 바꿉니다.
- 이유: 필요한 것이 문자열 칸 읽기뿐이고, 외부 요청과 CDN이 없어야 하며(계획의 전역 제약), 화면 없이 Node에서 시험할 수 있습니다. `DecompressionStream`의 `deflate-raw`는 Safari 16.4부터 있고 사용자의 기기는 iOS 27.2입니다.
- 하지 않는 것: `.xls`, 암호, 수식 계산(저장된 값만 읽음), 날짜 서식. Numbers와 Google 스프레드시트에서 내보낸 파일은 시험하지 못했습니다 [미확인].
- 시험 코드: `(저장소 밖)`

## 14. 목적별 덱

### 14.1 덱이 정하는 것

덱은 '지금 무엇을 위해 공부하는가'의 답이고 하루 흐름을 정합니다.

| 종류 | 담는 것 | 만드는 길 | 하루 흐름에서 정하는 것 |
|---|---|---|---|
| 글·대화 덱(`packs`) | 과정 하나(언어 + 대화 또는 읽기) 또는 지정한 묶음들 | 과정을 선택하면 자동(지금의 과정이 곧 기본 덱), 가져온 묶음 파일에서 | 오늘의 글·대화(5.7의 다음 묶음 순서)와 써 보기 |
| 낱말 덱(`words`) | 자료실의 조건(예: 중국어, HSK 4 / 영어, TOEFL High, 우선순위 P1 / 시트 Phrasal_Verbs), 순서(파일 순, 빈도순, 우선순위순), 목표일(선택) | 가져오기 완료 화면의 [덱 만들기], 덱 시트의 [새 덱] | 새 카드가 될 낱말과 그 순서, 하루 새 카드 수, 복습 구간 후의 '낱말 확인' |
| 필터 덱(`filter`) | 표현장의 필터 | 표현장의 [덱으로 저장] | 표현장의 저장 필터. 켜 두면 조건에 맞는 후보가 같은 우선순위 안에서 먼저 카드가 됨 |

여러 덱을 켰을 때

- 글·대화 덱: 설계서 5.3의 과정과 같이 학습일마다 번갈아 하나만 합니다.
- 낱말 덱: 번갈아 하지 않고 매일 복습 구간 안에서 돌아갑니다. 한 번에 하나만 켭니다 [판단]. 둘째 낱말 덱을 켜면 앞의 것은 '대기'가 됩니다(카드의 복습은 계속됨).
- 필터 덱: 시간을 쓰지 않으므로 수 제한이 없습니다.

하루 시간의 배분(낱말 덱이 켜진 날. 켜져 있지 않으면 지금과 같고 5.11이 적용됨)

| 켜진 덱 | 복습 | 글·대화 | 써 보기 | 낱말 덱의 몫 |
|---|---|---|---|---|
| 낱말 덱만 | 70% | 30%(낱말 확인, AI가 쓴 글) | 0 | 복습 전체 |
| 낱말 덱 + 글·대화 덱 | 60% | 30% | 10% | 복습 상한의 절반까지(하루 20분이면 6분). 쓰지 않은 몫은 다른 카드가 씀 |

- 새 카드 하루 20개(5.1)는 그대로이며 모든 덱이 함께 씁니다. 순서: 써 보기에서 막힌 것(우선순위 1) → 낱말 덱의 오늘 몫 → 나머지 후보.

### 14.2 낱말 덱의 하루 규칙

낱말만 있고 글이 없는 덱을 낱말 카드로 되돌리지 않고 돌리는 방법입니다.

1. 낱말 확인(복습 구간 다음 단계): 덱의 순서대로 아직 확인하지 않은 낱말을 그 낱말의 예문(Example1) 속에서 보여 줍니다. 낱말에 밑줄, 뜻은 가림. [답 보기] 후 [알았음] 또는 [몰랐음].
   - 알았음: 항목으로 올라오고 카드는 만들지 않습니다(표현장의 '복습 밖'). 이후 글에서 그 뜻을 열어 보면 5.9대로 후보가 됩니다.
   - 몰랐음: 항목으로 올라오고 후보가 됩니다(우선순위 2, 방향 `read`, 증거가 생긴 문장은 그 예문).
   - 확인의 결과는 FSRS 판정이 아닙니다. 첫 복습은 다음 학습일의 실제 떠올리기입니다(5.9와 같음).
   - 멈추는 때: 기다리는 후보가 하루 몫의 2배가 되었거나, 글·대화 구간의 시간이 다 되었거나, 덱의 낱말이 떨어졌을 때. 낱말 하나에 약 6초로 봅니다.
2. 하루 몫: `올림(남은 낱말 추정 ÷ 목표일까지 남은 학습일)`, 최대 20. 남은 낱말 추정 = 기다리는 후보 + 확인 전 낱말 × 지금까지의 '몰랐음' 비율(확인 30개 전에는 1). 목표일이 없으면 몫은 '복습 몫의 시간에 들어가는 만큼'입니다.
3. 복습: 후보는 5.4의 대상 목록에 들어가 문장 화면으로 나옵니다. 문장은 1·2회째가 Example1, 3회째부터 Example2와 그 밖의 문장(5.6 그대로). 다른 덱의 묶음에 그 낱말이 나오면 그 줄도 문장 후보입니다.
4. 예문이 없는 낱말: 확인은 낱말만 보여 주고 합니다. '몰랐음'이면 '문장 대기'로 두고 카드로 만들지 않습니다. 문장이 생기면(파일에 예문을 넣어 다시 올림, AI 호출 B, 시작한 묶음에 그 낱말이 나옴) 후보가 됩니다. 덱 시트에 `문장 대기 n`을 보여 줍니다. 낱말만으로 카드를 만들지는 사용자 결정입니다(19장).
5. AI가 연결된 경우(5단계 후, 영어부터): 하루 한 번, 다음에 확인할 낱말 8~10개를 넣은 150~250낱말의 글을 만들어(호출 E에 낱말 목록 입력을 더함, 이어서 A와 D) 그날의 글로 냅니다. 이 글에서는 누르지 않은 낱말이 '알았음', 누른 낱말이 후보입니다(5.9 그대로). 글이 있는 날은 그 낱말들의 낱말 확인을 건너뜁니다. 하루 10회 한도 안입니다.
6. 4회 보류(5.9): 낱말 덱에서도 같습니다. 덱 시트에 `보류 n`과 [다시 복습]을 둡니다.

### 14.3 부하 [측정]

모의 실행(`decksim.cjs`, ts-fsrs 5.4.2, 난수 5종). 가정: 확인에서 아는 낱말 30%, 첫 복습 성공 60%, 이후 FSRS의 기억 확률대로, 확인 6초, 새 카드 14초, 복습 11초(예문이 낱말마다 달라 한 화면에 대상 하나). 표의 분은 낱말 덱에 드는 시간만입니다.

| 경우 | 소개를 마친 날 | 덱에 드는 하루 시간(처음 30일 → 마지막 14일, 최대) | 카드, 아는 것, 보류 | 목표일 후 30일의 하루 시간 |
|---|---|---|---|---|
| 1,000개, 60일, 낱말 덱만(20분) | 59일째 | 9.1~10.0 → 11.6~13.0분, 최대 14.9분 | 683~721, 279~317, 39~52 | 4.1~4.8분 |
| 1,000개, 90일, 낱말 덱만 | 89일째 | 6.1~7.0 → 8.6~9.3분, 최대 12.0분 | 687~726, 274~313, 40~49 | 3.9~4.3분 |
| 1,000개, 120일, 낱말 덱만 | 119일째 | 4.6~5.4 → 6.6~7.9분, 최대 10.3분 | 705~715, 285~295, 47~53 | 3.1~3.9분 |
| 1,000개, 60일, 아는 낱말 0% | 65~68일째(5~8일 늦음) | 12.0~12.3 → 14.8~15.3분 | 1,000, 0, 53~67 | 8.2~9.4분 |
| 1,000개, 60일, 아는 낱말 50% | 59일째 | 7.1~7.8 → 8.8~9.6분 | 477~527, 473~523, 27~35 | 3.1~3.6분 |
| 1,000개, 글·대화 덱과 함께(20분, 몫 6분), 60일 | 못 마침: 60일째 확인 전 120~155개와 후보 40개 남음 | 6.6~6.8분(몫에 닿음) | | |
| 같은 조건, 90일 | 못 마침: 0~25개와 후보 21~40개 남음 | 5.6~6.2 → 6.5~6.7분 | | |
| 같은 조건, 120일 | 129~136일째(9~16일 늦음) | 4.6~5.2 → 6.6~6.9분 | | |
| 같은 조건, 180일 | 179일째 | 3.2~3.7 → 4.4~5.4분 | | |
| 1,000개, 글·대화 덱과 함께(30분, 몫 9분), 60일 | 70~72일째 | 8.5~9.2 → 10.1~10.5분 | | |
| 같은 조건, 90일 / 120일 | 89~90일째 / 119일째 | 6.1~7.0 → 8.5~9.4분 / 4.6~5.4 → 6.6~7.9분 | | |
| 2,000개, 60일, 낱말 덱만 | 못 마침: 72~141개와 후보 40개 남음 | 13.9~14.3 → 15.3~16.0분 | | |
| 2,000개, 120일, 낱말 덱만 | 119~122일째 | 9.1~9.9 → 14.8~15.4분 | | 6.6~7.9분 |
| 3,000개, 180일, 낱말 덱만 | 185~189일째 | 9.0~9.9 → 15.3~15.5분 | 2,061~2,115, 885~939, 175~184 | 9.3~10.4분 |
| 500개, 60일 / 300개, 30일 | 59일째 / 29일째 | 4.6~5.1 → 5.9~6.6분 / 5.5~5.9 → 6.3~6.8분 | | 2.4~2.5분 / 1.7~2.1분 |

읽는 법

- 하루 20분에 낱말 덱만 켜면 1,000개는 60일에 들어갑니다. 글·대화 덱과 함께면 180일, 하루 30분이면 90일이 맞는 목표입니다.
- '마친다'는 모든 낱말을 확인했고 모르는 것이 모두 카드가 되었다는 뜻입니다. 그날 카드의 평균 기억 확률은 0.95였지만, 카드의 6~7%는 4회 틀려 보류되었습니다. 시험용 덱이면 이 낱말들을 [다시 복습]으로 되돌려야 합니다.
- 목표일 후에도 복습은 계속됩니다(1,000개에 하루 3~5분).
- TOEFL High는 5,140행이라 그대로는 덱이 되지 못합니다. 3,000개가 180일인 것으로 보아 하루 20분으로는 1년에 가깝습니다. 우선순위와 CEFR로 좁히고 빈도순으로 놓는 것이 속성의 쓰임입니다(예: TOEFL High, P1, CEFR B2~C1).
- 가정의 한계: 아는 낱말 비율과 첫 복습 성공률은 가정값입니다. 사용자가 옛 앱에서 이미 익힌 낱말이 많으면 표보다 빠릅니다.

### 14.4 목표를 맞출 수 없을 때

- 덱을 만들 때: 어림 = 덱의 복습 몫(초) ÷ 70초 = 하루에 소화하는 새 카드 수(위 모의 실행에서 새 카드 1개당 하루 50~70초). 필요한 하루 몫이 이보다 크면 만들기 화면에 가능한 날짜를 함께 보여 줍니다.
- 진행 중: 덱을 한 날이 7일을 넘으면 최근 7일에 실제로 카드가 된 수의 평균으로 다시 계산합니다.
- 화면(덱 시트와 홈의 덱 줄):

```
 TOEFL 낱말   312 / 1,000
 목표 2.22. · 예상 3.5.(11일 늦음)
 [목표일 3.5.로] [하루 30분으로] [이 덱만 켜기]
```

- 세 단추는 각각 목표일 변경, 설정의 하루 시간 변경, 글·대화 덱 끄기입니다. 누르지 않아도 학습은 막지 않고 같은 줄만 계속 보입니다. 새 카드 20개와 복습 상한은 목표 때문에 넘기지 않습니다.

### 14.5 홈과 화면

- 홈의 단추는 '오늘 시작' 하나 그대로입니다. 머리의 한 줄(지금의 '중국어 대화 여섯째 날')이 오늘의 덱 이름이 되고, 누르면 덱 시트가 열립니다.
- 낱말 덱이 켜져 있으면 시간 막대에 `낱말` 칸이 생기고 그 아래 한 줄: `TOEFL 낱말 312 / 1,000 · 목표 2.22.`
- 새 화면: 덱 시트 1, 가져오기 미리 보기 1, 낱말 확인(읽기 복습 화면의 변형) 1, 낱말 뜻 시트의 자료실 표시(기존 뜻 풍선의 확장). 가져오기는 설정의 기존 [가져오기] 하나로 들어가며 파일 종류(묶음 JSON, 엑셀, CSV)를 보고 갈립니다.

## 17. 데이터와 엔진(둘째 부분)

### 17.1 0.2.0에 넣을 것: 형과 저장소만(나중에 데이터를 옮기지 않기 위해)

Task 7을 구현 중인 엔진의 형에 더하는 것입니다. 모두 선택 필드이거나 새 형이라 기존 코드가 그대로 돌아갑니다.

```ts
// types.ts 에 추가(동작 변경 없음)
export type AttrValue = { v: string; by: 'source' | 'user' | 'ai'; src?: string };
// Item:     attrs?: Record<string, AttrValue>;  extra?: Record<string, string>
// Variant:  origin 에 'user' 추가.  ko 는 '' 허용
// Mark:     attrs?: Record<string, AttrValue>          // 묶음 항목에 붙인 속성
// Filter:   attrs?: Record<string, string[]>;  aiToo?: boolean;  deck?: string
// Card:     priority 2 의 뜻에 '낱말 확인에서 몰랐음', '복습에 넣기' 추가(값은 그대로)
// DayRecord: deck?: string                              // 그날의 글·대화 덱
// Changes:  items?: Item[];  variants?: Variant[];  decks?: Deck[]     // 올라오기와 덱 변경
// Snapshot: decks?: Deck[];  feed?: Record<string, LibEntry[]>;  counts?: Record<string, { total: number; unseen: number }>

export type DeckQuery = { lang: Lang; sheet?: string[]; kind?: Item['kind'][]; attrs?: Record<string, string[]>; upload?: string[] };
export type Deck = {
  id: string; name: string; kind: 'packs' | 'words' | 'filter'; on: boolean; order: number; createdDay: number;
  course?: string; packIds?: string[];                              // packs
  query?: DeckQuery; sort?: ('file' | string)[]; targetDay?: number; // words. sort 의 문자열은 속성 이름
  filter?: Filter;                                                  // filter
};
export type LibEntry = {
  id: string; rev: number; lang: Lang; kind: Item['kind']; lemma: string; key: string; read?: string; ko: string; pos?: string; note?: string;
  attrs: Record<string, string>;        // 출처는 Upload.cols 에 열 단위로
  extra?: Record<string, string>;
  ex: { text: string; ko?: string; bad?: boolean }[];   // bad: 예문에 낱말이 없음
  tags: string[]; upload: string; n: number;            // n: 파일 안 순서
};
export type Upload = { id: string; name: string; bytes: number; sha256: string; at: number; lang: Lang; region?: 'TW' | 'CN';
  sheets: { name: string; kind: string; rows: number; cols: Record<string, { to: string; by: 'source' | 'user'; src?: string }> }[] };
```

- 저장소(IndexedDB 판 1에 함께 만듦, 0.2.0에서는 비어 있음): `library`, `uploads`, `decks`. 백업 형식에 세 자리.
- 0.2.0의 `notebook()`은 `Filter.attrs`, `deck`, `aiToo`를 받아도 무시해도 됩니다(값이 있는 자료가 없음).

### 17.2 0.3.0의 함수

```ts
// src/store/table.ts
export type Table = { name: string; rows: string[][] };
readTable(bytes: Uint8Array, fileName: string): Promise<Table[]>;                 // xlsx, csv
// src/engine/upload.ts (순수 함수)
recognize(tables: Table[]): { sheet: string; kind: 'word' | 'expr' | 'pattern' | 'zh' | 'skip'; headerRow: number;
  cols: { name: string; to: 'lemma' | 'read' | 'ko' | 'ex' | 'exKo' | 'attr' | 'extra' | 'star' | 'tags' | 'ignore'; key?: string }[] }[];
planUpload(rec: ReturnType<typeof recognize>, tables: Table[], opts: { lang: Lang; region?: 'TW' | 'CN'; name: string; srcNames: Record<string, string>;
  old: Record<string, number> /* id → rev */ }): { entries: LibEntry[]; upload: Upload; removed: string[];
  counts: { rows: number; added: number; changed: number; same: number }; problems: { sheet: string; row: number; kind: string }[] };
planAttrList(table: Table, map: { form: number; attrs: { col: number; key: string; src: string }[] }, lang: Lang,
  known: { id: string; key: string; inPack: boolean }[], onMany: 'all' | 'skip'):
  { set: { id: string; key: string; value: AttrValue; wide: boolean }[]; unmatched: string[]; many: number; changed: number };
// src/store/library.ts
saveUpload(plan): Promise<void>;                                                    // 한 번에 전부 저장되거나 전혀 저장되지 않음
lookupLibrary(lang: Lang, text: string, at: number): Promise<LibEntry[]>;           // 사전 찾기(13.4)
deckFeed(deck: Deck, metIds: Set<string>, n: number): Promise<{ feed: LibEntry[]; total: number; unseen: number }>;
// src/engine/decks.ts
promote(e: LibEntry, up: Upload): { item: Item; variants: Variant[] };
makeDeck(s: Snapshot, d: Omit<Deck, 'id' | 'order' | 'createdDay'>, c: Clock): Changes;
setDeck(s: Snapshot, id: string, patch: Partial<Pick<Deck, 'name' | 'on' | 'targetDay' | 'order'>>, c: Clock): Changes;
deckStatus(s: Snapshot, id: string, c: Clock): { total: number; unseen: number; known: number; waiting: number; cards: number; held: number; noSentence: number;
  quota: number; reviewSecs: number; finishDay: number | null; lateDays: number };
```

하루 흐름에 더하는 것(0.3.0)

```ts
// Step 에 추가
| { kind: 'check'; deck: Deck; entry: LibEntry; sentence: Sentence | null; index: number; total: number }
// DayEvent 에 추가
| { type: 'check'; known: boolean }
| { type: 'adopt'; entry: LibEntry; line: number; pos?: number }     // 글에서 자료실의 뜻을 선택
// Stage 에 추가
| { sec: 'text'; kind: 'CHECK'; deck: string }
// homeSummary 반환에 추가
deck: { id: string; name: string } | null;  words: { id: string; name: string; done: number; total: number; targetDay?: number; lateDays: number } | null;
minutes: { review: number; words: number; text: number; tryout: number };
```

## 18. 계획에 더할 작업(둘째 부분)

| 판 | 들어가는 것 |
|---|---|
| 0.2.0 | 17.1의 형과 빈 저장소 세 개, 백업 형식의 자리. 화면과 동작은 없음 |
| 0.3.0-가 | 엑셀·CSV 읽기, 열 인식, 미리 보기, 자료실 저장, 속성 필터, 표현장 검색의 자료실 결과, 글에서 누르면 자료실의 뜻(읽기 과정과 함께) |
| 0.3.0-나 | 덱 시트, 낱말 덱의 하루 규칙과 낱말 확인, 목표일과 예상 완료일, 필터 덱, 홈의 덱 줄, 공개 목록 적용 |
| AI 단계(5단계) 후 | 낱말 덱의 AI 글, 호출 F(속성 추정), 예문 없는 낱말의 문장 생성 |

### Task 11(0.2.0, Task 7·8에 덧붙임): 형과 저장소

- [ ] 17.1의 형 추가. 시험: 기존 시험 전부 통과, 새 필드가 없는 Snapshot과 있는 Snapshot의 `startDay` 결과가 같음, 백업 → 복원 후 `decks`, `uploads`, `library`의 빈 배열이 유지됨

### Task 12(0.3.0-가): 가져오기와 자료실 (엔진 규칙은 Fable, 읽기와 저장은 Opus)

- [ ] `readTable`: 사용자의 실제 파일 3종(저장소 밖 비공개 시험 자료)에서 시트 수와 행 수가 13.1의 표와 같음. openpyxl, LibreOffice로 만든 파일, 공유 문자열 없는 파일, `&`·`<`·따옴표·줄바꿈이 든 칸, EUC-KR CSV. 10MB 초과와 `.xls`는 사유와 함께 거절
- [ ] `recognize`: 영어 파일의 머리글이 둘째 줄로 잡힘, `Measure_CHT(명사일 경우)`가 `measure`로, 자료가 아닌 시트 4개는 `skip`, 옛 업로드 형식의 21·19·17열이 모두 배정됨
- [ ] `planUpload`: 같은 파일 두 번 → 둘째는 추가 0, 바뀜 0. 뜻을 고친 행 → `rev` 1 오름, 그 항목의 카드와 기록 그대로. 행 삭제 → 자료실에서 빠지고 올라온 항목은 남음. `bank1`, `bank2`는 두 항목. 예문에 낱말이 없으면 `bad`
- [ ] 저장 도중 실패하면 이전 상태 유지. 20,000행 저장 후 `lookupLibrary` 1회 50ms 이내(아이폰 크기 프로필의 브라우저 시험)
- [ ] 공개 저장소와 `app/`에 사용자 파일의 글자가 없음(검색 시험)
- [ ] 화면 시험: 파일 선택 → 미리 보기의 수 → 가져오기 → 표현장에 줄이 늘지 않음 → 검색에 '자료실' 결과 → 뜻 시트 → 복습에 넣기 → 상태 '대기'

### Task 13(0.3.0-나): 덱 (엔진 Fable, 화면 Opus)

- [ ] 낱말 확인: 알았음 → 항목 생김, 카드 없음. 몰랐음 → 후보(우선순위 2), 다음 학습일 복습에 Example1 문장으로 나옴, 3회째 복습에 Example2
- [ ] 하루 몫: 남은 700개, 남은 60일 → 12. 최대 20. 기다리는 후보가 몫의 2배면 확인 단계 종료
- [ ] 예문 없는 낱말의 '몰랐음' → 카드 없음, `noSentence` 1 증가. 예문을 넣어 다시 올리면 후보
- [ ] 배분: 낱말 덱만 70, 30, 0. 함께면 60, 30, 10이고 낱말 덱 카드의 복습 시간이 상한의 절반 이내
- [ ] 모의 실행을 엔진 함수로 다시 돌림: 1,000개 60일(낱말 덱만) 59일째 ±3일 완료, 복습 시간 상한 이내, 같은 문장 하루 2회 0건
- [ ] 예상 완료일: 몫을 못 채우는 기록 7일 → `lateDays` > 0, 화면에 세 단추. 목표일 변경 후 `lateDays` 0
- [ ] 덱 둘(글·대화)이 학습일마다 번갈아 나옴. 낱말 덱 둘째를 켜면 첫째가 대기
- [ ] 화면 시험: 홈에 단추가 하나, 덱 시트에서 켜고 끄기, 문구 규칙

## 19. 화면 스케치(둘째 부분)

```
[홈] 낱말 덱이 켜진 날
 12월 24일
 대만 회화 여섯째 날  ›                    ← 누르면 덱 시트
 (오늘의 대화 물건)

 오늘 20분                  오늘 기한 18
 ━━━━━━━━━━━━ ━━━━━━ ━━
 복습 12분     대화 6분   써 보기 2분
 TOEFL 낱말 ············ 312 / 1,000      ← 늦으면 '11일 늦음'이 붉은 글자로
 표현장 ················ 142  ›
 ┌──────────────────────────────┐
 │            오늘 시작            │
 └──────────────────────────────┘


[덱 시트]
 덱                                    ✕
 글·대화                     하루씩 번갈아
 ● 대만 회화   買飲料 2일째            켬
 ○ 영어 원문   다음 글 3편             끔
 낱말                        매일 복습에서
 ● TOEFL 낱말  312 / 1,000            켬
   목표 2.22. · 하루 12개 · 6분
   아는 것 96 · 복습 204 · 보류 12 · 문장 대기 0
 ○ HSK 4       0 / 1,000              끔
 필터
 ● 약한 문형                           켬
 [새 덱]

 (새 덱)  이름 ______
          자료  [영어 ▾]  시트 [Vocabulary]
          조건  TOEFL [High]  우선순위 [P1]  CEFR [B2][C1]
          순서  (파일 순) (빈도순) (우선순위순)
          낱말 1,180개
          목표일  [없음] [60일] [90일] [120일] [날짜]
          하루 20분 기준 예상 완료 5.2.          ← 목표보다 늦으면 붉은 글자
          [만들기]


[가져오기 미리 보기]
 ‹  내 자료.xlsx · 1.4MB
 시트            종류        행      새로    바뀜
 Vocabulary      낱말      6,212   6,212     0
 Idioms          굳은 표현    829     829     0
 Collocations    굳은 표현    585     585     0
 Grammar         문형        105     105     0
 Phrasal_Verbs   굳은 표현    615     615     0
 Expressions     굳은 표현    517     517     0
 쓰지 않는 시트 5  ›
 문제
 예문에 낱말 없음 117 · 문장으로 쓰지 않음  ›
 둘째 뜻 1,988 · 쓰임 설명으로            ›
 속성                          출처 이름
 Frequency  6,212  K1~K6      [________]
 Priority   6,212  P1~P3      [________]
 CEFR       6,212  A1~C2      [________]
 Register   6,212  5종        [________]
 TOEFL_Rel  6,212  3종        [________]
 쓰지 않는 열 2  ›
 ┌──────────────────────────────┐
 │        8,863개 가져오기         │
 └──────────────────────────────┘
 (완료)  자료실 8,863 · 표현장에는 만난 후 표시   [덱 만들기] [닫기]


[낱말 확인] 복습 후의 단계
 ✕  TOEFL 낱말 확인               4 / 17
 The new policies were designed to
 ameliorate living conditions.
 ─────────                               ← 밑줄 친 낱말의 뜻 떠올리기
 ┌──────────────────────────────┐
 │             답 보기             │
 └──────────────────────────────┘
 (답)  ameliorate  개선하다, 향상시키다
       C1 · K5 · Formal
       [몰랐음  내일부터 복습]   [알았음]


[글에서 낱말을 누름: 자료실의 뜻]
 ┌ take for granted ─────────────────┐
 │ 당연하게 여기다          내일부터 복습 │
 │ 내 자료 · Idioms · B2 · P1         │
 └───────────────────────────────────┘
 (뜻이 여럿)  bank¹ 은행 / bank² 둑, 강기슭   ← 맞는 뜻 선택
 (중국어)     HSK 목록 · 대륙 기준


[필터 시트의 속성 묶음]
 속성
 빈도      [K1 12][K2 48][K3 51][K4 30][미지정 1]
 우선순위   [P1 96][P2 41][P3 5]
 CEFR     [B1][B2][C1][C2]
 TOEFL    [High][Medium][Low]
 격식도    [Formal][Neutral][Casual]
 [더 보기]                  AI 추정 포함 ( )
```

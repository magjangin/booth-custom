# booth-music-finder-mcp — 에이전트 진입점 (AGENTS.md)

> 최종 갱신: 2027-01-02 (v1.4.19) | MCP 서버명: `booth-custom`
> BOOTH.pm 음악 카테고리에서 디지털 다운로드(DL) 보컬 곡(동방 어레인지·버튜버·보컬로이드·SynthV)을 검색하고 상품 이용 규약을 분석하는 MCP 서버. 게임 모드가 아니므로 Build ID/DepotDownloader/`.acf`/Mono·Il2Cpp 백엔드는 해당 없음.

## 핵심 스택 및 빌드
- **런타임:** TypeScript + Node.js ESM (`@modelcontextprotocol/sdk`, `axios`, `cheerio`, `zod`).
- **빌드 명령:** `npm run build` (`tsc` 뒤 `scripts/bundle.mjs`가 의존성까지 묶어 `dist/index.js` 하나로 만든다. 묶지 않으면 H 드라이브에서 처음 켤 때 40초가 걸려 연결 제한 시간을 넘긴다). Antigravity/Claude Code는 `dist/index.js`를 실행하므로 `src/` 수정 후 반드시 빌드해야 한다.

## 상시 불변식 & 설계 의도
1. **디지털 DL 우선·원본 키워드 검색·오프보컬 전용 차단:** 리다이렉트 없는 정규 경로 `https://booth.pm/ja/browse/{音楽|ボカロ|音楽一般|ゲーム音楽}?q=...&type=digital&in_stock=true`(`subCategory` 지원)로 **검색당 1회 HTTP 요청**만 수행한다. `ボーカル` 단어를 임의로 덧붙이지 않고 사용자가 입력한 원본 `keyword` 그대로 검색해 `feat.雨衣` 등 누락을 방지하며, `vocalOnly: true`일 때는 `isOffVocalOnlyTitle()`로 `-off vocal-` / `オフボーカル` / 전각 괄호 `（オフボーカル）`·`［Off Vocal］` 반주 전용 상품을 제외한다(`inst付`/`off vocal付き` 반주 부록 포함 보컬 곡은 유지). 정밀 버레이션/트랙 검증은 단건 `inspect_booth_item`에서 공식 JSON API(`/ja/items/{id}.json`)로 수행한다.
2. **SSRF 방어 (`assertValidBoothUrl` + `getBoothAxiosConfig().beforeRedirect`):** `inspect_booth_item` 및 모든 BOOTH HTTP 요청/리다이렉트는 `http(s)` 프로토콜의 `booth.pm` / `*.booth.pm` 도메인·표준 포트(`80`/`443`)만 허용하고 자격 증명·제어 문자·비허용 리다이렉트를 차단하며, 매 요청마다 `AbortSignal.timeout` 및 `maxContentLength`/`maxBodyLength`(5MB)로 제한한다. 검색 카드의 `shopUrl`도 `assertValidBoothUrl`로 검증해 비허용 링크를 제거하며, `thumbnailUrl`도 `toSafeImageUrl`로 `http(s)`만 허용하고 자격 증명(`user:pass@`)을 차단하며 프로토콜 상대 URL(`//...`)을 정규화한다(`data-original` → `data-src` → `img[src]` 개별 검증 폴백). HTML 응답은 문자열 검증 후 Cheerio로 파싱하며, 빈 `{}` JSON 응답은 HTML 폴백으로 넘기고 제목·가격·설명이 모두 비어 있는 HTTP 200 HTML 폴백 화면은 실패로 반환하고 캐시하지 않는다.
3. **정확한 보컬·규약 판정:** `VOCALOID_REGEX`의 `IA`, `HUMAN_VOCAL_REGEX`·`VOCAL_HINT_REGEX`의 `EP`/`vo.`, `BGM_SE_VOCAL_OVERRIDE_REGEX`의 `Vo`는 영단어(`Piano`, `Illustration`, `Deep`, `Sleep`, `Vol.1`, `Voice`) 오탐 방지를 위해 단어 경계(`(?<![a-zA-Z])...(?![a-zA-Z])`)를 사용한다. 모든 검색·상세 분석용 정규식은 모듈 스코프에서 사전 컴파일하며, 상세 분석에서는 보컬 정규식을 1회만 계산한다. 순수 BGM/효과음 판정은 멀티라인 본문 대응 및 백트래킹 방지를 위해 `isBgmOrSeText` 선형 매칭을 사용한다. 가격 파싱은 앞자리 숫자 필수(`\d[\d,]*`) 및 `0円`/`0 JPY` 숫자 경계 검사를 적용해 `500円` 무료 오탐·`¥,` `NaN`을 방지한다. `inspectBoothItem`은 공식 JSON API(`variations`, `tags`, `tracks`, `description`)를 우선 사용하고 HTML 크롤링을 폴백으로 두며, 상업(`商用不可`/`営利不可` 포함)·방송(`収益化不可`/`配信NG` 포함)·크레딧 규약은 더 엄격한 조건(금지/필수)이 허용/불필요보다 우선한다.
4. **캐시 & 투명 오류:** 검색(5분 TTL, 최대 50건)·상품 JSON/상세(5분 TTL, 최대 100건)·로컬 라이브러리(60초 TTL, 최대 16건) 상한 인메모리 캐시를 사용하며, 오류는 `isError: true`로 보고한다. **BOOTH는 점검·확인 화면도 200으로 준다.** 상품 카드도 0건 문구도 없으면 "결과 없음"이 아니라 실패로 알리고 담아 두지 않는다(`test/search-page.test.mjs`, `npm run build` 뒤 `npm test`).
5. **로컬 보유 음원 선조회 & 자동 제외 (`src/localLibrary.ts`, `excludeOwned: true` 기본값):** 검색 시작 시 `excludeOwned: true`일 때만 `ROYALTY_FREE_LIBRARY_DIR`(기본 `H:\유튜브 곡 모음\음악원본 저작권 X`)를 60초 TTL 캐시로 스캔해 오디오 파일명과 depth ≥ 2 앨범 폴더명을 정규화 인덱싱한다(`excludeOwned: false`면 `filterOwnedItems`에서도 경로 검증·스캔을 건너뜀. 카테고리/일반 폴더·심볼릭 링크·깊이 20/항목 200,000 초과 제외, 상한 도달/경로 차단 시 선택적 `warning` 기록, UNC/NT 디바이스/ADS/제어 문자/`..` 경로 순회·`CONIN$`/`CONOUT$` 등 끝 점·공백 포함 Windows 예약 장치명 차단). 검색 캐시에는 필터 전 후보 풀을 저장하고 매 조회마다 최신 인덱스로 보유 곡을 걸러 `libraryScan`에 제외 목록(`excludedItems`), 한/일/영 별칭 확장 기반 관련 보유 목록(`relatedOwnedCount`, `relatedOwnedNames`, 최대 30건), 그리고 `displayInstruction` / 최상단 `agentDisplayNotice`를 반환해 에이전트가 보유 목록을 먼저 명확히 표시하도록 강제한다. **폴더가 없거나 읽지 못하면 결과에 경고를 단다(2027-01-01).** 조용히 빈 목록으로 넘기면 이미 가진 곡을 새 곡으로 추천한다. **이 파일과 `test/local-library.test.mjs`는 booth·japan·western 세 레포가 같은 파일을 쓴다(2027-01-02).** 고치면 세 곳에 모두 복사한다. 읽지 못한 폴더가 있으면 `warning`에 몇 곳인지 적는다(예전에는 건너뛰고 다 확인했다고 답했다). 흔한 말뿐인 이름(`フリーBGM`, `オリジナル曲`)은 비교하지 않는다(`isGenericName`, 2027-01-02): 제목이 `フリーBGM｜…｜사이트 이름`인 처음 보는 사이트가 보유 곡으로 빠지던 것을 막는다.
6. **모르는 인자는 거절한다(`z.strictObject`, 2026-12-27).** 버리고 실행하면 `limit`와 `maxResults`처럼 이름을 잘못 적은 조건이 빠진 채 검색해 맞는 답처럼 보인다. 새 도구도 `server.registerTool`과 `z.strictObject`로 등록한다.
7. **도구 표시(`annotations`, 2026-12-30):** 조회 도구는 `readOnlyHint: true`, 나머지는 `destructiveHint`·`idempotentHint`를 사실대로 적는다. 앱이 조회와 변경을 구분해 묻고, 조회는 함께 부를 수 있다. 새 도구를 넣을 때도 빼먹지 않는다.

## 검증 명령
```powershell
npm run build
npm test
'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | node "H:\source\repos\booth-music-finder-mcp\dist\index.js"
```

## 남아 있는 `npm audit` 경고 (2026-12-29)
- `parse5` 계열 세 개는 `package.json`의 `overrides`로 고친 판(8.1.1)을 쓴다. 실제 화면 15개와 일부러 망가뜨린 180개에서 글자·링크·속성이 예전 판과 같았다. 다른 점은 `$.html()`이 속성 안의 `<`·`>`를 `&lt;`·`&gt;`로 적는 것 하나이고, 이 서버는 `$.html()`을 쓰지 않는다. 10만 겹으로 중첩된 화면이 40초 넘게 걸리던 것은 약 5초 만에 오류로 끝난다.
- `npm audit`에 남는 6건은 `cheerio` 1.2.0(최신)이 끌어오는 `domutils`·`css-what`이다. `domutils` 4를 `overrides`로 올리면 `adapter.isTag is not a function`으로 검색이 깨지고, `css-select` 7은 묶기(`npm run build`)부터 실패한다(2026-12-29 확인). `css-what`은 우리가 코드에 적어 둔 선택자만 읽으므로 밖에서 건드릴 수 없다. `cheerio` 새 버전이 나오면 `overrides`를 지우고 `npm audit fix`로 올린다.
- **깊은 화면은 입구에서 막는다(`src/html.ts`의 `loadHtml`, 2026-12-30).** 위 6건 가운데 밖에서 건드릴 수 있는 것은 태그를 아주 깊게 중첩한 화면이다. 1만 겹이면 글자를 뽑다 스택이 넘치고, 겹이 늘수록 선택자마다 느려진다. 1,000겹을 넘으면 읽지 않고 오류로 알린다(브라우저도 512겹까지만 만든다). `cheerio.load`를 직접 부르지 말고 `loadHtml`을 쓴다(`test/html.test.mjs`).

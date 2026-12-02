# booth-music-finder-mcp — 에이전트 진입점 (AGENTS.md)

> 최종 갱신: 2026-12-02 (v1.2.0) | MCP 서버명: `booth-custom`
> BOOTH.pm 음악·보컬 곡(보컬로이드/SynthV/버튜버) 검색 및 상품 이용 규약 분석 MCP 서버. 게임 모드가 아니므로 Build ID/DepotDownloader/`.acf`/Mono·Il2Cpp 백엔드는 해당 없음.

## 핵심 스택 및 빌드
- **런타임:** TypeScript + Node.js ESM (`@modelcontextprotocol/sdk`, `axios`, `cheerio`, `zod`).
- **빌드 명령:** `npm run build` (`tsc` → `dist/index.js`). Antigravity/Claude Code는 `dist/index.js`를 실행하므로 `src/` 수정 후 반드시 빌드해야 한다.

## 상시 불변식 & 설계 의도
1. **SSRF 방어 (`assertValidBoothUrl`):** `inspect_booth_item`은 `http(s)` 프로토콜의 `booth.pm` / `*.booth.pm` 도메인만 허용한다.
2. **DOM 정제 (`inspectBoothItem`):** `$("script, style, noscript").remove()` 후 텍스트를 추출하며, 제목은 `$("h2.font-bold").first()`(폴백 `og:title`)를 사용해 페이지 내 다른 `h2.font-bold` 섹션 제목이 붙는 현상을 차단한다.
3. **정확한 가격·규약 판정:** 가격 미매칭 시 `"가격 확인 필요"`(`numericPrice: -1`, `isFree: false`)로 처리해 무료 오분류를 방지한다. 상업/방송 규약은 금지 패턴이 허용 패턴보다 우선한다.
4. **캐시 & 투명 오류:** 검색·상세 모두 5분 TTL(최대 50건) 인메모리 캐시를 사용하며, HTTP/네트워크 오류는 무음 삼킴 대신 `isError: true`로 보고한다.

## 검증 명령
```powershell
npm run build
'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | node "H:\source\repos\booth-music-finder-mcp\dist\index.js"
```

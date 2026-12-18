# 🎤 BOOTH Vocal Music MCP (`booth-custom`)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-v18%2B-green.svg)](https://nodejs.org/)
[![MCP](https://img.shields.io/badge/Model%20Context%20Protocol-SDK%201.25%2B-blue.svg)](https://modelcontextprotocol.io/)

**BOOTH.pm (pixiv 마켓)**에서 **보컬 곡(가창곡 / 보컬로이드 / 버튜버 오리지널 음원)**을 집중적으로 검색하고, **오프보컬(inst/반주) 수록 여부** 및 **상업적 이용 / 방송 송출 규약**을 실시간으로 정밀 분석해 주는 AI 에이전트용 **Model Context Protocol (MCP) 서버**입니다.

---

## ✨ 핵심 기능

* 🎤 **보컬 곡 특화 필터링 (`vocalOnly: true`)**: 단순 BGM이나 효과음(SE)을 지능적으로 걸러내고, 인간 보컬/버튜버 가창곡/보컬로이드(하츠네 미쿠 등)/Synthesizer V/CeVIO 등 완곡 보컬 트랙을 최우선 발굴.
* 🏷️ **가격 & 0엔 무료 배포 필터링**: `maxPrice: 0` 설정 시 0원 무료 배포 보컬 싱글/앨범만 추출, 100~500엔대 가성비 동인 음원 정렬 지원.
* 🎧 **오프보컬(Off Vocal / Inst / カラオケ / 伴奏) 감지**: 2차 창작 영상, 노래 커버, 쇼츠 제작에 필수적인 반주 음원 수록 여부 자동 분석.
* ⚖️ **상업 및 방송 송출 라이선스 판정**: 상세 페이지 본문의 이용 규약(利用規約)을 분석하여 **유튜브 영상 송출**, **수익화 허용(商用利用OK)**, **크레딧 표기 의무**를 판별.
* 💡 **보컬 특화 프리셋 내장**: 버튜버 오리지널 곡, 미쿠 보컬 & 오프보컬 팩, Synthesizer V 앨범 등 인기 태그 즉시 호출.

---

## 🛠️ 제공 도구 (Tools)

| Tool | Parameters | 설명 |
| :--- | :--- | :--- |
| `search_booth_music` | `keyword` (string)<br>`maxPrice` (number ≥ 0, 기본: 500, 0=무료)<br>`sort` ("popular" \| "new" \| "price_asc")<br>`limit` (1~20, 기본: 10)<br>`vocalOnly` (boolean, 기본: true)<br>`digitalOnly` (boolean, 기본: true)<br>`excludeOwned` (boolean, 기본: true)<br>`libraryDir` (string, 옵션)<br>`subCategory` ("all" \| "vocaloid" \| "general" \| "game", 기본: "all") | 가장 먼저 로컬 보유 음원(`H:\유튜브 곡 모음\음악원본 저작권 X`)을 조회해 중복 곡/앨범을 제외하고 관련 보유 곡 이름(`excludedItems`, `relatedOwnedNames`)을 선행 나열하도록 표시 지시(`agentDisplayNotice`, `displayInstruction`)와 함께, 입력한 원본 키워드 그대로 `browse/{카테고리}?type=digital&in_stock=true`로 **오프보컬 전용 반주를 제외한 순수 DL 보컬 곡 우선 검색** (검색 5분·로컬 60초 캐시) |
| `inspect_booth_item` | `itemUrl` (string, `booth.pm` 도메인 URL) | BOOTH 상품 JSON API + HTML로 디지털/물리 버레이션(`distributionType`), 트랙 목록, 보컬 유형, 오프보컬 유무, 상업/방송 규약 정밀 분석 (`booth.pm` 외 도메인·리다이렉트 차단) |
| `get_booth_music_presets` | *(없음)* | 동방 DL 보컬 어레인지, 버튜버 여성 보컬 DL, 0엔 보컬 팩, 미쿠 앨범 등 보컬 특화 프리셋 제공 |

---

## 🚀 빠른 시작

### 1. 빌드
```bash
cd booth-music-finder-mcp
npm run build
```

### 2. Antigravity / Claude Code 설정
```json
{
  "mcpServers": {
    "booth-custom": {
      "command": "node",
      "args": ["H:/source/repos/booth-music-finder-mcp/dist/index.js"]
    }
  }
}
```

---

## 📄 License
MIT License © 2026 [magjangin](https://github.com/magjangin)

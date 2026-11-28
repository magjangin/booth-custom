# 🎵 BOOTH Custom MCP (`booth-custom`)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-v18%2B-green.svg)](https://nodejs.org/)
[![MCP](https://img.shields.io/badge/Model%20Context%20Protocol-SDK%201.25%2B-blue.svg)](https://modelcontextprotocol.io/)

**BOOTH.pm (pixiv 마켓)**에서 저렴한 **하츠네 미쿠(初音ミク) / 보컬로이드 패키지 음원**, **인디 버튜버(VTuber) 오리지널 곡**, 0원 무료 배포 동인 앨범을 검색하고 **상업적 이용 및 방송 송출 BGM 이용 규약**을 실시간으로 분석해 주는 AI 에이전트용 **Model Context Protocol (MCP) 서버**입니다.

Claude, Antigravity, Cursor 등 MCP를 지원하는 모든 AI 에이전트에서 바로 호출할 수 있습니다.

---

## ✨ 핵심 기능

* 🏷️ **가격 & 정렬 맞춤 필터링**: `maxPrice: 0` 설정 시 **100% 무료(0엔) 배포 패키지만 추출**, 100~500엔대 가성비 동인 싱글/EP 정렬 지원.
* 🎤 **보컬 & 오프보컬 정밀 분석**: 보컬 완곡 트랙 여부 및 노래 커버/영상 편집용 **오프보컬(Off Vocal / Inst / カラオケ / 伴奏)** 수록 여부 자동 감지.
* ⚖️ **상업 및 방송 송출 라이선스 판정**: 상세 페이지 본문의 이용 규약(利用規約)을 분석하여 **유튜브 영상 송출(配信での使用)**, **수익화 허용(商用利用OK)**, **크레딧 표기 의무**를 판별.
* 💡 **보컬로이드 & 버튜버 프리셋 내장**: 미쿠 무료 음원 팩, 버튜버 테마송, 상업 허용 보컬 트랙 등 자주 찾는 검색 태그 즉시 호출.

---

## 🛠️ 제공 도구 (Tools)

| Tool | Parameters | 설명 |
| :--- | :--- | :--- |
| `search_booth_music` | `keyword` (string)<br>`maxPrice` (number, 기본: 500, 0=무료)<br>`sort` ("new" \| "price_asc" \| "popular")<br>`limit` (number) | BOOTH 음악 카테고리에서 저렴한 보컬로이드/버튜버 음원 검색 및 추출 |
| `inspect_booth_item` | `itemUrl` (string, URL) | BOOTH 상품 페이지를 크롤링하여 오프보컬 유무, 상업/방송 BGM 규약 정밀 분석 |
| `get_booth_music_presets` | *(없음)* | 0엔 미쿠 팩, 가성비 보컬로이드 앨범, 버튜버 오리지널 곡 등 유용한 검색 프리셋 제공 |

---

## 🚀 빠른 시작

### 1. 클론 및 빌드
```bash
git clone https://github.com/magjangin/booth-custom.git
cd booth-custom
npm install
npm run build
```

### 2. Antigravity / Claude Code / Claude Desktop 연동

설정 파일(`config.json`의 `mcpServers` 블록)에 아래 구성을 추가합니다:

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

## 💬 에이전트 대화 예시

> 👤 **사용자**: "부스(BOOTH)에서 500엔 이하로 살 수 있는 하츠네 미쿠 보컬 팩 찾아줘. 오프보컬 있는 곡이면 좋겠어."  
> 🤖 **에이전트 (`search_booth_music` 호출)**:  
> "BOOTH에서 500엔 이하 하츠네 미쿠 음원을 검색했습니다.  
> 1. **Undertow【다운로드 카드판】** (¥ 500 / 샵: やんかな)  
> 2. **보컬로이드 싱글 팩 vol.1** (0 JPY 무료 / 샵: ...)  
> 각 음원의 방송 송출 및 상업 이용 라이선스를 `inspect_booth_item`으로 바로 확인해 드릴까요?"

---

## 📄 License
MIT License © 2026 [magjangin](https://github.com/magjangin)

# BOOTH Music Finder MCP (booth-music-finder-mcp)

**BOOTH.pm (pixiv 마켓)**에서 저렴한 **하츠네 미쿠(初音ミク)/보컬로이드 패키지 음원**, **인디 버튜버(VTuber) 오리지널 곡**, 0원 무료 배포 동인 앨범을 검색하고 **상업 이용 및 방송 송출 BGM 규약**을 정밀 분석해 주는 **Model Context Protocol (MCP) 서버**입니다.

---

## 🎯 주요 도구 (Tools)

1. **`search_booth_music`**
   * 키워드, 최대 가격(`maxPrice`, 기본값: 500엔, 0엔 설정 시 무료 배포 팩만 필터), 정렬(`new`, `price_asc`, `popular`)을 지원하여 가성비 패키지 음원 발굴.
   * 예: `"初音ミク"`, `"VTuber オリジナル曲"`, `"フリーBGM 歌"`, `"ボカロ 0円"`
2. **`inspect_booth_item`**
   * BOOTH 상품 상세 URL을 크롤링하여 오프보컬(inst) 수록 여부, 상업적 이용 허용 여부, 유튜브/방송 송출 BGM 허용 여부, 크레딧 조건 정밀 분석.
3. **`get_booth_music_presets`**
   * 0원 보컬로이드 팩, 버튜버 테마곡 등 유용한 검색 프리셋 제공.

---

## ⚙️ Antigravity / Claude Code 설정

```json
{
  "mcpServers": {
    "booth-music": {
      "command": "node",
      "args": ["H:/source/repos/booth-music-finder-mcp/dist/index.js"]
    }
  }
}
```

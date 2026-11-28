import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { inspectBoothItem, searchBoothMusic } from "./booth.js";

const server = new McpServer({
  name: "booth-music-finder-mcp",
  version: "1.0.0"
});

// 도구 1: BOOTH 가성비/무료 음악 검색
server.tool(
  "search_booth_music",
  "BOOTH(pixiv 마켓)에서 저렴한 하츠네 미쿠/보컬로이드 패키지 음원, 인디 버튜버/유튜버 오리지널 곡 및 BGM을 검색하고 필터링합니다.",
  {
    keyword: z.string().describe("검색 키워드 (예: '初音ミク', 'VTuber オリジナル曲', 'フリーBGM 歌', 'ボカロ アルバム')"),
    maxPrice: z.number().optional().default(500).describe("최대 가격(JPY). 0으로 설정 시 완전 무료(0엔) 배포 패키지만 필터링 (기본값: 500)"),
    sort: z.enum(["new", "price_asc", "popular"]).optional().default("new").describe("정렬: 'new'(최신순), 'price_asc'(가격낮은순), 'popular'(인기순)"),
    limit: z.number().optional().default(10).describe("가져올 아이템 개수 (최대 20)")
  },
  async ({ keyword, maxPrice, sort, limit }) => {
    const items = await searchBoothMusic(keyword, maxPrice, sort, limit);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            keyword,
            maxPrice,
            sort,
            totalFound: items.length,
            items: items.map(it => ({
              id: it.id,
              title: it.title,
              price: it.price,
              isFree: it.isFree,
              shop: it.shopName,
              itemUrl: it.itemUrl,
              thumbnail: it.thumbnailUrl
            }))
          }, null, 2)
        }
      ]
    };
  }
);

// 도구 2: BOOTH 상품 상세 및 이용 규약(상업/방송 BGM) 정밀 분석
server.tool(
  "inspect_booth_item",
  "BOOTH 상품 상세 페이지 URL을 직접 크롤링하여 오프보컬(inst) 포함 여부, 상업 이용 허용 여부, 유튜브/방송 BGM 송출 규약, 크레딧 조건을 정밀 분석합니다.",
  {
    itemUrl: z.string().url().describe("분석할 BOOTH 상품 상세 페이지 URL (예: 'https://booth.pm/ja/items/...')")
  },
  async ({ itemUrl }) => {
    const detail = await inspectBoothItem(itemUrl);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(detail, null, 2)
        }
      ]
    };
  }
);

// 도구 3: 추천 BOOTH 보컬/BGM 검색 태그 프리셋
server.tool(
  "get_booth_music_presets",
  "BOOTH에서 인기 있는 가성비 보컬로이드 팩, 버튜버 음원, 0원 앨범을 빠르게 찾을 수 있는 검색 태그 프리셋을 제공합니다.",
  {},
  async () => {
    const presets = [
      { name: "하츠네 미쿠 무료 음원 팩", query: "初音ミク 無料", maxPrice: 0, description: "인디 작곡가들이 0원에 배포하는 미쿠 보컬 완곡 및 오프보컬 팩" },
      { name: "500엔 이하 미쿠 보컬 앨범", query: "初音ミク", maxPrice: 500, description: "가성비 뛰어난 동인 보컬로이드 EP/싱글 패키지" },
      { name: "VTuber 오리지널 곡 및 테마", query: "VTuber オリジナル", maxPrice: 1000, description: "버튜버 오리지널 곡, 오프보컬 및 테마송 패키지" },
      { name: "동인 음악 0엔 배포", query: "同人音楽 0円", maxPrice: 0, description: "전곡 무료로 공개된 동인 앨범 및 싱글" },
      { name: "상업 이용 가능 보컬 BGM", query: "商用利用可 ボーカル", maxPrice: 500, description: "영상 및 게임에 바로 쓸 수 있는 상업 허용 보컬 트랙" }
    ];
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ presets }, null, 2)
        }
      ]
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error running booth-music-finder-mcp:", err);
  process.exit(1);
});

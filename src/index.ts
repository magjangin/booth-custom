import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { inspectBoothItem, searchBoothMusicWithMeta } from "./booth.js";

const server = new McpServer({
  name: "booth-music-finder-mcp",
  version: "1.2.0"
});

// 도구 1: BOOTH 보컬 곡 위주 음악 검색
server.tool(
  "search_booth_music",
  "BOOTH(pixiv 마켓)에서 저렴한 하츠네 미쿠/보컬로이드 패키지 음원, 인디 버튜버/유튜버 오리지널 가창곡, 보컬 앨범을 보컬 곡 위주로 우선 검색하고 필터링합니다.",
  {
    keyword: z.string().min(1).describe("검색 키워드 (예: '初音ミク', 'VTuber オリジナル曲', '歌入り アルバム', 'Synthesizer V')"),
    maxPrice: z.number().min(0).optional().default(500).describe("최대 가격(JPY). 0으로 설정 시 완전 무료(0엔) 배포 패키지만 필터링 (기본값: 500)"),
    sort: z.enum(["new", "price_asc", "popular"]).optional().default("popular").describe("정렬: 'popular'(인기순, 기본값), 'new'(최신순), 'price_asc'(가격낮은순)"),
    limit: z.number().int().min(1).max(20).optional().default(10).describe("가져올 아이템 개수 (1~20, 기본값: 10)"),
    vocalOnly: z.boolean().optional().default(true).describe("보컬/가창곡 위주로 필터링 및 우선 정렬할지 여부 (기본값: true)")
  },
  async ({ keyword, maxPrice, sort, limit, vocalOnly }) => {
    const { items, cached, error } = await searchBoothMusicWithMeta(keyword, maxPrice, sort, limit, vocalOnly);
    if (error) {
      return {
        content: [{ type: "text", text: JSON.stringify({ keyword, maxPrice, sort, vocalOnly, error }, null, 2) }],
        isError: true
      };
    }
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            keyword,
            maxPrice,
            sort,
            vocalOnly,
            cached: !!cached,
            totalFound: items.length,
            items: items.map(it => ({
              id: it.id,
              title: it.title,
              price: it.price,
              isFree: it.isFree,
              isVocal: it.isVocal,
              vocalType: it.vocalType,
              hasOffVocal: it.hasOffVocal,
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

// 도구 2: BOOTH 상품 상세 및 이용 규약(보컬/오프보컬/상업/방송) 정밀 분석
server.tool(
  "inspect_booth_item",
  "BOOTH 상품 상세 페이지 URL을 직접 크롤링하여 보컬 유형, 오프보컬(inst) 포함 여부, 상업 이용 허용 여부, 유튜브/방송 송출 규약, 크레딧 조건을 정밀 분석합니다.",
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
      ],
      ...(detail.error ? { isError: true } : {})
    };
  }
);

// 도구 3: 추천 BOOTH 보컬 곡 검색 태그 프리셋
server.tool(
  "get_booth_music_presets",
  "BOOTH에서 인기 있는 가성비 보컬로이드 팩, 버튜버 오리지널 곡, 0원 보컬 앨범을 빠르게 찾을 수 있는 보컬 특화 검색 태그 프리셋을 제공합니다.",
  {},
  async () => {
    const presets = [
      { name: "VTuber 오리지널 보컬 싱글/EP", query: "VTuber オリジナル曲 ボーカル", maxPrice: 1000, description: "버튜버 오리지널 가창곡, 오프보컬 반주 및 테마송 패키지" },
      { name: "하츠네 미쿠/보컬로이드 완곡 & 오프보컬 팩", query: "初音ミク ボーカル オフボーカル", maxPrice: 500, description: "미쿠 가창 완곡 및 2차 창작/커버용 인스트루멘탈 수록 앨범" },
      { name: "Synthesizer V / CeVIO 인디 보컬 앨범", query: "Synthesizer V ボーカル アルバム", maxPrice: 1000, description: "카후(可不), 테토(重音テト) 등 차세대 음성 합성 엔진 보컬 곡" },
      { name: "0엔 무료 배포 보컬 곡 및 노래방 음원", query: "歌入り 無料 0円", maxPrice: 0, description: "전곡 0원에 배포된 인디 동인 보컬 싱글 및 오프보컬" },
      { name: "상업 이용 가능 인디 보컬 트랙", query: "商用利用可 ボーカル 歌入り", maxPrice: 500, description: "영상 및 게임에 바로 쓸 수 있는 상업 허용 보컬 완곡" }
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

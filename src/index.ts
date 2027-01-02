import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { inspectBoothItem, searchBoothMusicWithMeta } from "./booth.js";

// 도구 인자는 z.strictObject로 받는다. 모르는 인자를 버리면 이름을 잘못 적은 조건(limit ↔ maxResults 등)이 빠진 채 검색해 맞는 답처럼 보인다.
const server = new McpServer({
  name: "booth-music-finder-mcp",
  version: "1.4.17"
});

// 도구 1: BOOTH 디지털 DL 보컬 곡 위주 음악 검색
server.registerTool(
  "search_booth_music",
  {
    description: "가장 먼저 로컬 보유 음원 폴더(기본: H:\\유튜브 곡 모음\\음악원본 저작권 X)를 스캔해 이미 다운받은 곡/앨범을 제외하고 관련 보유 곡 이름(libraryScan.excludedItems 및 libraryScan.relatedOwnedNames)을 함께 수집한 뒤, BOOTH(pixiv 마켓) 음악 카테고리에서 물리 CD 전용·오프보컬 전용 반주를 배제하고 디지털 다운로드(DL) 가능한 보컬 곡을 원본 키워드 그대로 우선 검색합니다. 에이전트는 응답 시 반드시 [이미 보유 중인 곡/앨범 (제외됨)] 목록을 먼저 표시한 뒤 신규 추천 목록을 안내해야 합니다.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: z.strictObject({
      keyword: z.string().trim().min(1).describe("검색 키워드 (예: '東方 ボーカル アレンジ', 'VTuber オリジナル曲 女性ボーカル', '初音ミク', '雨衣')"),
      maxPrice: z.number().min(0).optional().default(500).describe("최대 가격(JPY). 0으로 설정 시 완전 무료(0엔) 배포 패키지만 필터링 (기본값: 500)"),
      sort: z.enum(["new", "price_asc", "popular"]).optional().default("popular").describe("정렬: 'popular'(인기순, 기본값), 'new'(최신순), 'price_asc'(가격낮은순)"),
      limit: z.number().int().min(1).max(20).optional().default(10).describe("가져올 아이템 개수 (1~20, 기본값: 10)"),
      vocalOnly: z.boolean().optional().default(true).describe("보컬/가창곡 위주로 필터링(-off vocal- 등 반주 전용 제외) 여부 (기본값: true)"),
      digitalOnly: z.boolean().optional().default(true).describe("디지털 다운로드(DL) 가능한 음원만 검색하고 물리 CD 전용 상품 제외 (기본값: true)"),
      excludeOwned: z.boolean().optional().default(true).describe("로컬 보유 음원 폴더에 이미 있는 곡/앨범 제외 여부 (기본값: true)"),
      libraryDir: z.string().optional().describe("보유 음원 확인 폴더 경로 (생략 시 기본 H:\\유튜브 곡 모음\\음악원본 저작권 X)"),
      subCategory: z.enum(["all", "vocaloid", "general", "game"]).optional().default("all").describe("BOOTH 음악 서브카테고리: 'all'(音楽 전체, 기본값), 'vocaloid'(ボカロ), 'general'(音楽一般), 'game'(ゲーム音楽)")
    })
  },
  async ({ keyword, maxPrice, sort, limit, vocalOnly, digitalOnly, excludeOwned, libraryDir, subCategory }) => {
    const { items, cached, error, libraryScan } = await searchBoothMusicWithMeta(
      keyword,
      maxPrice,
      sort,
      limit,
      vocalOnly,
      digitalOnly,
      excludeOwned,
      libraryDir,
      subCategory
    );
    if (error) {
      return {
        content: [{ type: "text", text: JSON.stringify({ keyword, maxPrice, sort, vocalOnly, digitalOnly, excludeOwned, subCategory, error }, null, 2) }],
        isError: true
      };
    }
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            agentDisplayNotice: libraryScan?.displayInstruction || "사용자에게 안내할 때 반드시 [이미 보유 중인 곡/앨범 (제외됨)] 목록(excludedItems 및 relatedOwnedNames)을 먼저 나열한 뒤, [보유 곡 제외 신규 추천 목록]을 구분해 표시하세요.",
            keyword,
            maxPrice,
            sort,
            vocalOnly,
            digitalOnly,
            excludeOwned,
            subCategory,
            cached: !!cached,
            libraryScan,
            totalFound: items.length,
            items: items.map(it => ({
              id: it.id,
              title: it.title,
              price: it.price,
              digitalPrice: it.digitalPrice,
              isFree: it.isFree,
              isDigital: it.isDigital,
              distributionType: it.distributionType,
              isVocal: it.isVocal,
              vocalType: it.vocalType,
              hasOffVocal: it.hasOffVocal,
              trackCount: it.trackCount,
              tags: it.tags,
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
server.registerTool(
  "inspect_booth_item",
  {
    description: "BOOTH 상품 상세 페이지 URL을 직접 크롤링하여 보컬 유형, 오프보컬(inst) 포함 여부, 상업 이용 허용 여부, 유튜브/방송 송출 규약, 크레딧 조건을 정밀 분석합니다.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: z.strictObject({
      itemUrl: z.string().url().describe("분석할 BOOTH 상품 상세 페이지 URL (예: 'https://booth.pm/ja/items/...')")
    })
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
server.registerTool(
  "get_booth_music_presets",
  {
    description: "BOOTH에서 인기 있는 가성비 보컬로이드 팩, 버튜버 오리지널 곡, 0원 보컬 앨범을 빠르게 찾을 수 있는 보컬 특화 검색 태그 프리셋을 제공합니다.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: z.strictObject({})
  },
  async () => {
    const presets = [
      { name: "동방 Project DL 보컬 어레인지", query: "東方 ボーカル アレンジ", maxPrice: 1000, digitalOnly: true, description: "물리 CD 제외, 즉시 다운로드 가능한 동방 보컬 어레인지 및 오프보컬" },
      { name: "버튜버 여성 보컬 오리지널 DL", query: "VTuber オリジナル曲 女性ボーカル", maxPrice: 1000, digitalOnly: true, description: "버튜버/Vsinger 여성 가창 오리지널 싱글·EP 디지털 음원" },
      { name: "VTuber 오리지널 보컬 싱글/EP", query: "VTuber オリジナル曲 ボーカル", maxPrice: 1000, digitalOnly: true, description: "버튜버 오리지널 가창곡, 오프보컬 반주 및 테마송 패키지" },
      { name: "하츠네 미쿠/보컬로이드 완곡 & 오프보컬 팩", query: "初音ミク ボーカル オフボーカル", maxPrice: 500, digitalOnly: true, description: "미쿠 가창 완곡 및 2차 창작/커버용 인스트루멘탈 수록 앨범" },
      { name: "Synthesizer V / CeVIO 인디 보컬 앨범", query: "Synthesizer V ボーカル アルバム", maxPrice: 1000, digitalOnly: true, description: "카후(可不), 테토(重音テト) 등 차세대 음성 합성 엔진 보컬 곡" },
      { name: "0엔 무료 배포 보컬 곡 및 노래방 음원", query: "歌入り 無料 0円", maxPrice: 0, digitalOnly: true, description: "전곡 0원에 배포된 인디 동인 보컬 싱글 및 오프보컬" },
      { name: "상업 이용 가능 인디 보컬 트랙", query: "商用利用可 ボーカル 歌入り", maxPrice: 500, digitalOnly: true, description: "영상 및 게임에 바로 쓸 수 있는 상업 허용 보컬 완곡" }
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
  process.stdout.on("error", (err: NodeJS.ErrnoException) => {
    if (err?.code === "EPIPE") process.exit(0);
    console.error("stdout error in booth-music-finder-mcp:", err);
    process.exit(1);
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error running booth-music-finder-mcp:", err);
  process.exit(1);
});

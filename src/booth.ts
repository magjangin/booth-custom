import axios from "axios";
import * as cheerio from "cheerio";
import { BoothItemDetail, BoothMusicItem } from "./types.js";

const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/**
 * BOOTH(pixiv) 음악 카테고리 검색:
 * 가격 필터(maxPrice), 정렬, 키워드로 저렴한 보컬로이드 패키지 및 인디 오리지널 곡 발굴
 */
export async function searchBoothMusic(
  keyword: string,
  maxPrice: number = 500,
  sort: "new" | "price_asc" | "popular" = "new",
  limit: number = 12
): Promise<BoothMusicItem[]> {
  const items: BoothMusicItem[] = [];

  let sortParam = "new";
  if (sort === "price_asc") sortParam = "price_asc";
  else if (sort === "popular") sortParam = "wish_list_count";

  // 음악 카테고리(音楽) 검색 URL
  const query = `${keyword} 音楽`;
  const url = `https://booth.pm/ja/search/${encodeURIComponent(query)}?max_price=${maxPrice}&sort=${sortParam}`;

  try {
    const res = await axios.get(url, {
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept-Language": "ja-JP,ja;q=0.9,ko;q=0.8,en;q=0.7"
      },
      timeout: 10000
    });

    const $ = cheerio.load(res.data);

    $(".item-card__wrap").each((_, wrap) => {
      if (items.length >= limit) return false;

      // 1. 아이템 상세 링크 및 제목 찾기
      let itemUrl = "";
      let title = "";
      $(wrap).find("a[href*='/items/']").each((_, a) => {
        const t = $(a).text().trim();
        const h = $(a).attr("href") || "";
        if (t.length > title.length) {
          title = t;
          itemUrl = h;
        } else if (!itemUrl && h) {
          itemUrl = h;
        }
      });

      if (!itemUrl || !title) return;

      if (itemUrl.startsWith("/")) {
        itemUrl = `https://booth.pm${itemUrl}`;
      }

      // 2. 샵 정보
      const shopLink = $(wrap).find("a[href*='.booth.pm']").first();
      const shopName = shopLink.text().trim() || "BOOTH Shop";
      const shopUrl = shopLink.attr("href") || "";

      // 3. 가격 정보
      const wrapText = $(wrap).text().replace(/\s+/g, " ");
      const priceMatch = wrapText.match(/¥\s*([0-9,]+)/) || wrapText.match(/([0-9,]+)\s*JPY/);
      let rawPrice = "0 JPY";
      let numericPrice = 0;

      if (priceMatch) {
        rawPrice = `¥ ${priceMatch[1]}`;
        numericPrice = parseInt(priceMatch[1].replace(/,/g, ""), 10);
      } else if (wrapText.includes("無料") || wrapText.includes("0円") || wrapText.includes("0 JPY")) {
        rawPrice = "0 JPY (무료)";
        numericPrice = 0;
      }

      const isFree = numericPrice === 0 || rawPrice.includes("무료");

      // 4. 썸네일
      const thumb = $(wrap).find("[data-original]").attr("data-original") ||
        $(wrap).find("img").attr("src") || "";

      const idMatch = itemUrl.match(/items\/([0-9]+)/);
      const id = idMatch ? idMatch[1] : itemUrl;

      // 중복 방지
      if (!items.some(it => it.id === id)) {
        items.push({
          id,
          title,
          price: rawPrice,
          numericPrice,
          isFree,
          shopName,
          shopUrl,
          itemUrl,
          thumbnailUrl: thumb,
          category: "music"
        });
      }
    });
  } catch (error: any) {
    // console.error("BOOTH search error:", error.message);
  }

  return items;
}

/**
 * BOOTH 상품 상세 페이지 정밀 크롤링:
 * 오프보컬(inst) 포함 여부, 상업 이용, 스트리밍(방송) 사용 가능 여부, 이용 규약 분석
 */
export async function inspectBoothItem(itemUrl: string): Promise<BoothItemDetail> {
  const detail: BoothItemDetail = {
    url: itemUrl,
    title: "",
    price: "",
    shopName: "",
    descriptionSnippet: "",
    hasOffVocal: false,
    audioFormats: [],
    commercialUse: "CheckDescription",
    streamingUse: "CheckDescription",
    creditRequirement: "NotMentioned",
    termsClues: [],
    summary: "",
    recommendation: ""
  };

  try {
    const res = await axios.get(itemUrl, {
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept-Language": "ja-JP,ja;q=0.9,ko;q=0.8,en;q=0.7"
      },
      timeout: 10000
    });

    const $ = cheerio.load(res.data);
    detail.title = $("h2.font-bold").text().trim() || $("title").text().split(" - ")[0] || "";
    detail.price = $(".item-price").first().text().trim() || $(".price").first().text().trim();
    detail.shopName = $(".shop-name").text().trim() || $("title").text().split(" - ")[1] || "";

    const descText = $(".description").text().trim() || $("body").text();
    detail.descriptionSnippet = descText.slice(0, 300).replace(/\s+/g, " ") + "...";

    // 1. 오프보컬(오케스트라/inst) 포함 여부
    if (/off\s*vocal|インスト|inst|カラオケ|伴奏|オケ音源/i.test(descText)) {
      detail.hasOffVocal = true;
      detail.termsClues.push("오프보컬(Off Vocal/Inst/반주) 수록 확인");
    }

    // 2. 포맷 감지
    if (/wav/i.test(descText)) detail.audioFormats.push("WAV");
    if (/mp3/i.test(descText)) detail.audioFormats.push("MP3");
    if (/flac/i.test(descText)) detail.audioFormats.push("FLAC");

    // 3. 상업적 이용 및 규약
    if (/商用利用可|営利利用可|商用OK/i.test(descText)) {
      detail.commercialUse = "Allowed";
      detail.termsClues.push("상업적 이용 허용(商用利用OK)");
    } else if (/商用利用不可|非営利のみ|営利目的での使用禁止/i.test(descText)) {
      detail.commercialUse = "Prohibited";
      detail.termsClues.push("상업적 이용 금지(非営利のみ)");
    }

    // 4. 방송 및 스트리밍 송출
    if (/配信(での)?使用(OK|可)|配信BGM|動画BGM(OK|可)|YouTube(での)?使用(OK|可)/i.test(descText)) {
      detail.streamingUse = "Allowed";
      detail.termsClues.push("유튜브 영상 및 스트리밍 방송 BGM 사용 허용");
    } else if (/配信での使用禁止|動画使用不可/i.test(descText)) {
      detail.streamingUse = "Prohibited";
      detail.termsClues.push("영상 및 방송 송출 BGM 사용 금지");
    }

    // 5. 크레딧 표기
    if (/クレジット表記不要|クレジット任意/i.test(descText)) {
      detail.creditRequirement = "Optional";
      detail.termsClues.push("크레딧 표기 불필요(任意)");
    } else if (/クレジット(表記)?必須|クレジットを記載/i.test(descText)) {
      detail.creditRequirement = "Required";
      detail.termsClues.push("크레딧 표기 필수");
    }

    // 종합 요약
    detail.summary = `[${detail.title}] 가격: ${detail.price || "무료/확인필요"} | 샵: ${detail.shopName}. ` +
      (detail.hasOffVocal ? "오프보컬(반주) 포함됨. " : "보컬 트랙. ") +
      `상업이용: ${detail.commercialUse}, 방송BGM: ${detail.streamingUse}`;

    if (detail.commercialUse === "Allowed" || detail.streamingUse === "Allowed") {
      detail.recommendation = "유튜브 영상, 커버곡 반주, 인디 게임 BGM으로 안심하고 사용하기에 적합합니다.";
    } else {
      detail.recommendation = "상세 설명란의 개별 이용 규약을 확인하거나 비영리 용도로 사용을 권장합니다.";
    }

  } catch (error: any) {
    detail.summary = `BOOTH 상품 정보 조회 실패: ${error.message}`;
  }

  return detail;
}

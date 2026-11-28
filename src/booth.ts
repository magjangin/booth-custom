import axios from "axios";
import * as cheerio from "cheerio";
import { BoothItemDetail, BoothMusicItem } from "./types.js";

const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// 보컬 유형 판별 정규식
const VOCALOID_REGEX = /初音ミク|重音テト|鏡音|巡音|Megpoid|GUMI|IA|カゲプロ|vocaloid|ボカロ|KAITO|MEIKO/i;
const AI_SYNTH_REGEX = /Synthesizer\s*V|SynthV|可不|花隈千冬|小春六花|夏色花梨|重音テトSV|NEUTRINO|CeVIO|VoiSona|星界|裏命|狐子/i;
const HUMAN_VOCAL_REGEX = /歌：|Vocal：|Vo：|歌唱|ボーカル|シンガー|歌ってみた|フィーチャリング|feat\.|VTuber|Vsinger|オリジナル曲|シングル|EP/i;
const OFF_VOCAL_REGEX = /off\s*vocal|インスト|inst|カラオケ|伴奏|オケ音源|karaoke/i;

// 순수 악기/효과음 (보컬 단서가 없을 때 걸러내기 위한 단서)
const BGM_SE_REGEX = /^(?=.*(?:BGM素材|効果音|SE素材|環境音|ジングル))(?!(?:.*(?:ボーカル|歌|Vo|ミク|テト|Vocal|歌唱))).*$/i;

function detectVocalType(text: string): "Vocaloid" | "Human" | "AI/SynthV" | "Instrumental" | "Unknown" {
  if (VOCALOID_REGEX.test(text)) return "Vocaloid";
  if (AI_SYNTH_REGEX.test(text)) return "AI/SynthV";
  if (HUMAN_VOCAL_REGEX.test(text)) return "Human";
  if (BGM_SE_REGEX.test(text)) return "Instrumental";
  return "Unknown";
}

/**
 * BOOTH(pixiv) 음악 카테고리 검색:
 * 보컬 곡(보컬로이드/버튜버/가창곡) 위주로 검색 및 우선 필터링
 */
export async function searchBoothMusic(
  keyword: string,
  maxPrice: number = 500,
  sort: "new" | "price_asc" | "popular" = "new",
  limit: number = 12,
  vocalOnly: boolean = true
): Promise<BoothMusicItem[]> {
  const items: BoothMusicItem[] = [];

  let sortParam = "new";
  if (sort === "price_asc") sortParam = "price_asc";
  else if (sort === "popular") sortParam = "wish_list_count";

  // 보컬 위주 검색일 경우 쿼리에 보컬 관련 키워드를 지능적으로 보강
  let query = keyword;
  const hasVocalKeyword = /ボーカル|歌|初音ミク|ボカロ|VTuber|Vsinger|Vocal/i.test(keyword);
  if (vocalOnly && !hasVocalKeyword) {
    query = `${keyword} 歌 ボーカル 音楽`;
  } else {
    query = `${keyword} 音楽`;
  }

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
      if (items.length >= limit * 2) return false; // 필터링 고려하여 넉넉히 수집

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

      // 4. 보컬 감지 및 판별
      const fullItemText = `${title} ${wrapText}`;
      const vocalType = detectVocalType(fullItemText);
      const isVocal = vocalType !== "Instrumental" && (
        vocalType !== "Unknown" ||
        /歌|ボーカル|vocal|vo\.|曲|シングル|ep|アルバム/i.test(fullItemText)
      );
      const hasOffVocal = OFF_VOCAL_REGEX.test(fullItemText);

      // vocalOnly 옵션이 활성화된 경우 순수 악기/효과음 제외
      if (vocalOnly && (vocalType === "Instrumental" || (!isVocal && BGM_SE_REGEX.test(fullItemText)))) {
        return;
      }

      // 5. 썸네일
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
          category: "music",
          isVocal,
          vocalType,
          hasOffVocal
        });
      }
    });

    // 보컬 우선 정렬 (보컬 곡이 상단에 오도록)
    if (vocalOnly) {
      items.sort((a, b) => {
        if (a.isVocal && !b.isVocal) return -1;
        if (!a.isVocal && b.isVocal) return 1;
        return 0;
      });
    }

  } catch (error: any) {
    // console.error("BOOTH search error:", error.message);
  }

  return items.slice(0, limit);
}

/**
 * BOOTH 상품 상세 페이지 정밀 크롤링:
 * 보컬 유무 및 유형, 오프보컬(inst) 포함 여부, 상업 이용, 스트리밍(방송) 사용 가능 여부, 이용 규약 분석
 */
export async function inspectBoothItem(itemUrl: string): Promise<BoothItemDetail> {
  const detail: BoothItemDetail = {
    url: itemUrl,
    title: "",
    price: "",
    shopName: "",
    descriptionSnippet: "",
    isVocal: false,
    vocalType: "Unknown",
    vocalClues: [],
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
    detail.descriptionSnippet = descText.slice(0, 350).replace(/\s+/g, " ") + "...";

    const fullAnalysisText = `${detail.title} ${descText}`;

    // 1. 보컬 유무 및 보컬 유형 판별
    detail.vocalType = detectVocalType(fullAnalysisText);

    if (VOCALOID_REGEX.test(fullAnalysisText)) {
      detail.vocalClues.push("보컬로이드(하츠네 미쿠/테토 등) 보컬 곡");
    }
    if (AI_SYNTH_REGEX.test(fullAnalysisText)) {
      detail.vocalClues.push("Synthesizer V / CeVIO 음성 합성 보컬 곡");
    }
    if (HUMAN_VOCAL_REGEX.test(fullAnalysisText)) {
      detail.vocalClues.push("버튜버 / 인디 아티스트 가창 보컬 트랙");
    }

    detail.isVocal = detail.vocalType !== "Instrumental" && (
      detail.vocalClues.length > 0 ||
      /歌|ボーカル|vocal|歌唱|歌入り/i.test(fullAnalysisText)
    );

    // 2. 오프보컬(오케스트라/inst) 포함 여부
    if (OFF_VOCAL_REGEX.test(fullAnalysisText)) {
      detail.hasOffVocal = true;
      detail.vocalClues.push("오프보컬(Off Vocal/Inst/노래방 반주) 수록 확인");
      detail.termsClues.push("노래 커버/2차 창작 영상 제작용 반주 음원 제공");
    }

    // 3. 오디오 포맷 감지
    if (/wav/i.test(descText)) detail.audioFormats.push("WAV");
    if (/mp3/i.test(descText)) detail.audioFormats.push("MP3");
    if (/flac/i.test(descText)) detail.audioFormats.push("FLAC");

    // 4. 상업적 이용 및 규약
    if (/商用利用可|営利利用可|商用OK/i.test(descText)) {
      detail.commercialUse = "Allowed";
      detail.termsClues.push("상업적 이용 허용(商用利用OK)");
    } else if (/商用利用不可|非営利のみ|営利目的での使用禁止/i.test(descText)) {
      detail.commercialUse = "Prohibited";
      detail.termsClues.push("상업적 이용 금지(非営利のみ)");
    }

    // 5. 방송 및 스트리밍 송출
    if (/配信(での)?使用(OK|可)|配信BGM|動画BGM(OK|可)|YouTube(での)?使用(OK|可)/i.test(descText)) {
      detail.streamingUse = "Allowed";
      detail.termsClues.push("유튜브 영상 및 스트리밍 방송 송출 허용");
    } else if (/配信での使用禁止|動画使用不可/i.test(descText)) {
      detail.streamingUse = "Prohibited";
      detail.termsClues.push("영상 및 방송 송출 사용 금지");
    }

    // 6. 크레딧 표기
    if (/クレジット表記不要|クレジット任意/i.test(descText)) {
      detail.creditRequirement = "Optional";
      detail.termsClues.push("크레딧 표기 불필요(任意)");
    } else if (/クレジット(表記)?必須|クレジットを記載/i.test(descText)) {
      detail.creditRequirement = "Required";
      detail.termsClues.push("크레딧 표기 필수");
    }

    // 종합 요약
    const vocalDesc = detail.isVocal
      ? `보컬 곡 (${detail.vocalType})`
      : "악기/인스트루멘탈 트랙";
    const instDesc = detail.hasOffVocal ? " [오프보컬 반주 포함]" : "";

    detail.summary = `[${detail.title}] 가격: ${detail.price || "무료/확인필요"} | 샵: ${detail.shopName}. ` +
      `${vocalDesc}${instDesc}. 상업이용: ${detail.commercialUse}, 방송송출: ${detail.streamingUse}`;

    if (detail.commercialUse === "Allowed" || detail.streamingUse === "Allowed") {
      detail.recommendation = "유튜브 영상, 커버곡 가창 반주, 인디 방송 BGM으로 안심하고 사용하기에 매우 적합합니다.";
    } else {
      detail.recommendation = "상세 설명란의 개별 이용 규약을 확인하거나 비영리/개인 감상 용도로 사용을 권장합니다.";
    }

  } catch (error: any) {
    detail.summary = `BOOTH 상품 정보 조회 실패: ${error.message}`;
  }

  return detail;
}

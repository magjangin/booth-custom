import axios from "axios";
import * as cheerio from "cheerio";
import { BoothItemDetail, BoothMusicItem, BoothSearchResult } from "./types.js";

const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;
const searchCache = new Map<string, { fetchedAt: number; items: BoothMusicItem[] }>();
const inspectCache = new Map<string, { fetchedAt: number; detail: BoothItemDetail }>();

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

// 보컬 유형 판별 정규식
const VOCALOID_REGEX = /初音ミク|重音テト|鏡音|巡音|Megpoid|GUMI|IA|カゲプロ|vocaloid|ボカロ|KAITO|MEIKO/i;
const AI_SYNTH_REGEX = /Synthesizer\s*V|SynthV|可不|花隈千冬|小春六花|夏色花梨|重音テトSV|NEUTRINO|CeVIO|VoiSona|星界|裏命|狐子/i;
const HUMAN_VOCAL_REGEX = /歌：|Vocal：|Vo：|歌唱|ボーカル|シンガー|歌ってみた|フィーチャリング|feat\.|VTuber|Vsinger|オリジナル曲|シングル|EP/i;
const OFF_VOCAL_REGEX = /off\s*vocal|インスト|\binst\.?\b|カラオケ|伴奏|オケ音源|karaoke/i;

// 순수 악기/효과음 (보컬 단서가 없을 때 걸러내기 위한 단서)
const BGM_SE_REGEX = /^(?=.*(?:BGM素材|効果音|SE素材|環境音|ジングル))(?!(?:.*(?:ボーカル|歌|Vo|ミク|テト|Vocal|歌唱))).*$/i;

function detectVocalType(text: string): "Vocaloid" | "Human" | "AI/SynthV" | "Instrumental" | "Unknown" {
  if (VOCALOID_REGEX.test(text)) return "Vocaloid";
  if (AI_SYNTH_REGEX.test(text)) return "AI/SynthV";
  if (HUMAN_VOCAL_REGEX.test(text)) return "Human";
  if (BGM_SE_REGEX.test(text)) return "Instrumental";
  return "Unknown";
}

export function assertValidBoothUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`유효하지 않은 URL입니다: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`허용되지 않는 URL 프로토콜입니다: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "booth.pm" && !host.endsWith(".booth.pm")) {
    throw new Error(`BOOTH 도메인(booth.pm 또는 *.booth.pm)만 검사할 수 있습니다: ${host}`);
  }
  return parsed;
}

async function fetchBoothSearchPage(
  query: string,
  maxPrice: number,
  sortParam: string,
  limit: number,
  vocalOnly: boolean
): Promise<BoothMusicItem[]> {
  const items: BoothMusicItem[] = [];
  const url = `https://booth.pm/ja/search/${encodeURIComponent(query)}?max_price=${maxPrice}&sort=${sortParam}`;

  const res = await axios.get(url, {
    headers: {
      "User-Agent": DEFAULT_USER_AGENT,
      "Accept-Language": "ja-JP,ja;q=0.9,ko;q=0.8,en;q=0.7"
    },
    timeout: 10000
  });

  const $ = cheerio.load(res.data);

  $(".item-card__wrap").each((_, wrap) => {
    if (items.length >= limit * 2) return false;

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

    // 3. 가격 정보 (미매칭 시 무료로 오분류하지 않고 확인 필요로 처리)
    const wrapText = $(wrap).text().replace(/\s+/g, " ");
    const priceMatch = wrapText.match(/¥\s*([0-9,]+)/) || wrapText.match(/([0-9,]+)\s*JPY/);
    let rawPrice = "가격 확인 필요";
    let numericPrice = -1;

    if (priceMatch) {
      rawPrice = `¥ ${priceMatch[1]}`;
      numericPrice = parseInt(priceMatch[1].replace(/,/g, ""), 10);
    } else if (wrapText.includes("無料") || wrapText.includes("0円") || wrapText.includes("0 JPY")) {
      rawPrice = "0 JPY (무료)";
      numericPrice = 0;
    }

    const isFree = numericPrice === 0;

    // 4. 보컬 감지 및 판별
    const fullItemText = `${title} ${wrapText}`;
    const vocalType = detectVocalType(fullItemText);
    const isVocal = vocalType !== "Instrumental" && (
      vocalType !== "Unknown" ||
      /歌|ボーカル|vocal|vo\.|曲|シングル|ep|アルバム/i.test(fullItemText)
    );
    const hasOffVocal = OFF_VOCAL_REGEX.test(fullItemText);

    if (vocalOnly && (vocalType === "Instrumental" || (!isVocal && BGM_SE_REGEX.test(fullItemText)))) {
      return;
    }

    // 5. 썸네일
    const thumb = $(wrap).find("[data-original]").attr("data-original") ||
      $(wrap).find("img").attr("src") || "";

    const idMatch = itemUrl.match(/items\/([0-9]+)/);
    const id = idMatch ? idMatch[1] : itemUrl;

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

  if (vocalOnly) {
    items.sort((a, b) => {
      if (a.isVocal && !b.isVocal) return -1;
      if (!a.isVocal && b.isVocal) return 1;
      return 0;
    });
  }

  return items.slice(0, limit);
}

/**
 * BOOTH(pixiv) 음악 카테고리 검색 (메타/오류 포함 버전)
 */
export async function searchBoothMusicWithMeta(
  keyword: string,
  maxPrice: number = 500,
  sort: "new" | "price_asc" | "popular" = "popular",
  limit: number = 12,
  vocalOnly: boolean = true
): Promise<BoothSearchResult> {
  const cleanLimit = Math.max(1, Math.min(Math.trunc(limit) || 12, 20));
  const cleanMaxPrice = Math.max(0, Math.trunc(maxPrice ?? 500));
  const cacheKey = `${keyword.trim().toLowerCase()}::${cleanMaxPrice}::${sort}::${cleanLimit}::${vocalOnly}`;

  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { items: cached.items, cached: true };
  }

  let sortParam = "wish_list_count";
  if (sort === "new") sortParam = "new";
  else if (sort === "price_asc") sortParam = "price_asc";

  const hasVocalKeyword = /ボーカル|歌|初音ミク|ボカロ|VTuber|Vsinger|Vocal/i.test(keyword);
  const primaryQuery = (vocalOnly && !hasVocalKeyword) ? `${keyword} ボーカル` : keyword;

  try {
    let items = await fetchBoothSearchPage(primaryQuery, cleanMaxPrice, sortParam, cleanLimit, vocalOnly);
    // 과도한 키워드 보강으로 0건인 경우 원본 키워드로 1회 폴백 검색
    if (items.length === 0 && primaryQuery !== keyword) {
      items = await fetchBoothSearchPage(keyword, cleanMaxPrice, sortParam, cleanLimit, vocalOnly);
    }
    setBoundedCache(searchCache, cacheKey, { fetchedAt: Date.now(), items });
    return { items, cached: false };
  } catch (error: any) {
    const status = error?.response?.status;
    return {
      items: [],
      error: `BOOTH 검색 실패${status ? ` (HTTP ${status})` : ""}: ${error?.message || String(error)}`
    };
  }
}

/**
 * BOOTH(pixiv) 음악 카테고리 검색 (배열 반환 호환 래퍼)
 */
export async function searchBoothMusic(
  keyword: string,
  maxPrice: number = 500,
  sort: "new" | "price_asc" | "popular" = "popular",
  limit: number = 12,
  vocalOnly: boolean = true
): Promise<BoothMusicItem[]> {
  const res = await searchBoothMusicWithMeta(keyword, maxPrice, sort, limit, vocalOnly);
  return res.items;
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
    assertValidBoothUrl(itemUrl);
  } catch (err: any) {
    detail.error = err?.message || String(err);
    detail.summary = `BOOTH 상품 정보 조회 차단: ${detail.error}`;
    return detail;
  }

  const cached = inspectCache.get(itemUrl);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { ...cached.detail, cached: true };
  }

  try {
    const res = await axios.get(itemUrl, {
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept-Language": "ja-JP,ja;q=0.9,ko;q=0.8,en;q=0.7"
      },
      timeout: 10000
    });

    const $ = cheerio.load(res.data);
    $("script, style, noscript").remove();

    const ogTitle = $("meta[property='og:title']").attr("content") || "";
    const ogTitlePart = ogTitle.includes(" - ") ? ogTitle.split(" - ")[0].trim() : ogTitle.trim();
    detail.title = $("h2.font-bold").first().text().trim() || ogTitlePart || $("title").text().split(" - ")[0].trim() || "";
    detail.price = $(".item-price").first().text().trim() || $(".price").first().text().trim();
    detail.shopName = $(".shop-name").first().text().trim() || $("title").text().split(" - ")[1]?.trim() || "";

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

    // 3. 오디오 포맷 감지 (단어 경계 적용)
    if (/\bwav\b/i.test(descText)) detail.audioFormats.push("WAV");
    if (/\bmp3\b/i.test(descText)) detail.audioFormats.push("MP3");
    if (/\bflac\b/i.test(descText)) detail.audioFormats.push("FLAC");

    // 4. 상업적 이용 및 규약 (금지 패턴 우선)
    const commProhibited = /商用利用不可|商用利用禁止|非営利のみ|非商用のみ|営利目的での使用(は)?禁止|営利利用禁止/i.test(descText);
    const commAllowed = /商用利用(可|OK|可能)|営利利用(可|OK|可能)|商用OK/i.test(descText);
    if (commProhibited) {
      detail.commercialUse = "Prohibited";
      detail.termsClues.push("상업적 이용 금지(商用利用不可/非営利のみ)");
    } else if (commAllowed) {
      detail.commercialUse = "Allowed";
      detail.termsClues.push("상업적 이용 허용(商用利用OK)");
    }

    // 5. 방송 및 스트리밍 송출 (금지 패턴 우선)
    const streamProhibited = /配信での使用禁止|配信禁止|動画使用不可|動画での使用禁止/i.test(descText);
    const streamAllowed = /配信(での)?使用(OK|可|可能)|配信BGM|動画BGM(OK|可)|YouTube(での)?(使用|収益化)(OK|可|可能)|収益化(OK|可|可能)/i.test(descText);
    if (streamProhibited) {
      detail.streamingUse = "Prohibited";
      detail.termsClues.push("영상 및 방송 송출 사용 금지");
    } else if (streamAllowed) {
      detail.streamingUse = "Allowed";
      detail.termsClues.push("유튜브 영상 및 스트리밍 방송 송출 허용");
    }

    // 6. 크레딧 표기
    if (/クレジット表記(は)?不要|クレジット不要|クレジット任意/i.test(descText)) {
      detail.creditRequirement = "Optional";
      detail.termsClues.push("크레딧 표기 불필요(任意/不要)");
    } else if (/クレジット(表記)?必須|クレジットを記載/i.test(descText)) {
      detail.creditRequirement = "Required";
      detail.termsClues.push("크레딧 표기 필수");
    }

    // 종합 요약
    const vocalDesc = detail.isVocal
      ? `보컬 곡 (${detail.vocalType})`
      : "악기/인스트루멘탈 트랙";
    const instDesc = detail.hasOffVocal ? " [오프보컬 반주 포함]" : "";

    detail.summary = `[${detail.title}] 가격: ${detail.price || "확인필요"} | 샵: ${detail.shopName}. ` +
      `${vocalDesc}${instDesc}. 상업이용: ${detail.commercialUse}, 방송송출: ${detail.streamingUse}`;

    if (detail.commercialUse === "Prohibited" || detail.streamingUse === "Prohibited") {
      detail.recommendation = "상업적 이용 또는 방송 송출 제한 사항이 감지되었습니다. 상세 규약을 반드시 확인하세요.";
    } else if (detail.commercialUse === "Allowed" || detail.streamingUse === "Allowed") {
      detail.recommendation = "유튜브 영상, 커버곡 가창 반주, 인디 방송 BGM으로 안심하고 사용하기에 적합합니다.";
    } else {
      detail.recommendation = "상세 설명란의 개별 이용 규약을 확인하거나 비영리/개인 감상 용도로 사용을 권장합니다.";
    }

    setBoundedCache(inspectCache, itemUrl, { fetchedAt: Date.now(), detail });
    return { ...detail, cached: false };
  } catch (error: any) {
    const status = error?.response?.status;
    detail.error = `BOOTH 상품 정보 조회 실패${status ? ` (HTTP ${status})` : ""}: ${error?.message || String(error)}`;
    detail.summary = detail.error;
    return detail;
  }
}

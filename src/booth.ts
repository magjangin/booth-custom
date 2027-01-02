import axios from "axios";
import { loadHtml } from "./html.js";
import { filterOwnedItems, scanOwnedLibrary } from "./localLibrary.js";
import { BoothItemDetail, BoothMusicItem, BoothMusicSubCategory, BoothSearchResult, BoothTrackInfo, DistributionType } from "./types.js";

const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const ALLOWED_HOST_REGEX = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;
const BOOTH_REQUEST_TIMEOUT_MS = 15000;

function isAllowedBoothHost(host: string): boolean {
  return ALLOWED_HOST_REGEX.test(host) && (host === "booth.pm" || host.endsWith(".booth.pm"));
}

function isAllowedPort(port: unknown): boolean {
  if (port === undefined || port === null || port === "") return true;
  const portStr = String(port);
  return portStr === "80" || portStr === "443";
}

const ITEM_ID_REGEX = /items\/([0-9]+)/;
const ITEM_PATH_ID_REGEX = /\/items\/(\d+)(?:\/|$)/;
const SE_CATEGORY_REGEX = /効果音|SE素材|ASMR専用/i;
const WHITESPACE_REGEX = /\s+/g;
const PRICE_YEN_REGEX = /¥\s*(\d[\d,]*)/;
const PRICE_JPY_REGEX = /(\d[\d,]*)\s*JPY/;
const FREE_YEN_REGEX = /(?<![0-9,])0円/;
const FREE_JPY_REGEX = /(?<![0-9,])0\s*JPY/i;
const EMPTY_SEARCH_RESULT_REGEX = /見つかりませんでした|商品は0件/;
const OFF_VOCAL_GLOBAL_REGEX = /off\s*vocal|オフボーカル/gi;
const VOCAL_HINT_REGEX = /歌|ボーカル|vocal|(?<![a-zA-Z])vo\.|曲|シングル|(?<![a-zA-Z])ep(?![a-zA-Z])|アルバム|feat\./i;
const VOCAL_FALLBACK_REGEX = /歌|ボーカル|vocal|歌唱|歌入り|歌あり/i;
const CD_MARKER_REGEX = /【CD】|CD・パッケージ版|CDのみ|送料無料|パッケージ版|郵送/i;
const DL_MARKER_REGEX = /DL版|Digital|デジタル|データ版|ダウンロード|\bDL\b/i;
const FORMAT_WAV_REGEX = /\bwav\b/i;
const FORMAT_MP3_REGEX = /\bmp3\b/i;
const FORMAT_FLAC_REGEX = /\bflac\b/i;
const COMM_PROHIBITED_REGEX = /商用利用不可|商用利用禁止|商用不可|非営利のみ|非商用のみ|営利目的での使用(は)?禁止|営利利用禁止|営利不可/i;
const COMM_ALLOWED_REGEX = /商用利用(可|OK|可能)|営利利用(可|OK|可能)|商用OK/i;
const STREAM_PROHIBITED_REGEX = /配信での使用禁止|配信禁止|配信NG|動画使用不可|動画利用不可|動画での使用禁止|動画利用禁止|収益化不可|収益化禁止|YouTube(?:での)?(?:使用|収益化)(?:不可|禁止|NG)/i;
const STREAM_ALLOWED_REGEX = /配信(での)?使用(OK|可|可能)|配信BGM|動画BGM(OK|可)|YouTube(での)?(使用|収益化)(OK|可|可能)|収益化(OK|可|可能)/i;
const CREDIT_REQUIRED_REGEX = /クレジット(表記)?必須|クレジットを記載/i;
const CREDIT_OPTIONAL_REGEX = /クレジット表記(は)?不要|クレジット不要|クレジット任意/i;

function getBoothAxiosConfig() {
  return {
    headers: {
      "User-Agent": DEFAULT_USER_AGENT,
      "Accept-Language": "ja-JP,ja;q=0.9,ko;q=0.8,en;q=0.7"
    },
    timeout: BOOTH_REQUEST_TIMEOUT_MS,
    signal: AbortSignal.timeout(BOOTH_REQUEST_TIMEOUT_MS),
    maxRedirects: 5,
    maxContentLength: 5 * 1024 * 1024,
    maxBodyLength: 5 * 1024 * 1024,
    beforeRedirect: (options: { hostname?: string; host?: string; protocol?: string; port?: string | number; auth?: string }) => {
      if (options.protocol && options.protocol !== "http:" && options.protocol !== "https:") {
        throw new Error(`허용되지 않는 리다이렉트 프로토콜입니다: ${options.protocol}`);
      }
      if (options.auth) {
        throw new Error("자격 증명(user:pass@)이 포함된 리다이렉트는 허용되지 않습니다.");
      }
      if (!isAllowedPort(options.port)) {
        throw new Error(`허용되지 않는 리다이렉트 포트입니다: ${String(options.port)}`);
      }
      const rawHost = String(options.hostname || options.host || "").split(":")[0].trim().toLowerCase();
      if (!isAllowedBoothHost(rawHost)) {
        throw new Error(`BOOTH 도메인 외부로의 리다이렉트가 차단되었습니다: ${rawHost}`);
      }
    }
  };
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_SEARCH_CACHE = 50;
const MAX_ITEM_CACHE = 100;
const searchCache = new Map<string, { fetchedAt: number; items: BoothMusicItem[] }>();
const inspectCache = new Map<string, { fetchedAt: number; detail: BoothItemDetail }>();
const itemJsonCache = new Map<string, { fetchedAt: number; data: any }>();

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T, maxSize: number) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxSize) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

const SUBCATEGORY_SLUG: Record<BoothMusicSubCategory, string> = {
  all: "音楽",
  vocaloid: "ボカロ",
  general: "音楽一般",
  game: "ゲーム音楽"
};

// 보컬 유형 판별 정규식 (영단어 Piano/Illustration 오탐 방지를 위해 IA는 단어 경계 적용)
const VOCALOID_REGEX = /初音ミク|重音テト|鏡音|巡音|Megpoid|GUMI|(?<![a-zA-Z])IA(?![a-zA-Z])|カゲプロ|vocaloid|ボカロ|KAITO|MEIKO/i;
const AI_SYNTH_REGEX = /Synthesizer\s*V|SynthV|可不|花隈千冬|小春六花|夏色花梨|重音テトSV|NEUTRINO|CeVIO|VoiSona|星界|裏命|狐子|雨衣|双葉湊音|知声|羽累|機流音/i;
const HUMAN_VOCAL_REGEX = /歌：|Vocal：|Vo：|歌唱|ボーカル|シンガー|歌ってみた|フィーチャリング|feat\.|VTuber|Vsinger|オリジナル曲|シングル|(?<![a-zA-Z])EP(?![a-zA-Z])|東方ボーカル|女性ボーカル|男性ボーカル|歌あり|歌入り|On\s*Vocal|ボーカルアレンジ/i;
const OFF_VOCAL_REGEX = /off\s*vocal|オフボーカル|インスト|\binst\.?\b|カラオケ|伴奏|オケ音源|karaoke/i;
const OFF_VOCAL_BONUS_REGEX = /(?:off\s*vocal|オフボーカル|インスト|\binst\.?|カラオケ|伴奏)\s*(?:付|付き|あり|有り|入|入り|含|収録|同梱|付属)/i;
const HAS_MAIN_VOCAL_HINT_REGEX = /ボーカル入り|歌入り|歌あり|on\s*vocal|歌唱版|フル(?:版|音源|ver)/i;
const OFF_VOCAL_ONLY_REGEX = /(?:^|[\s\-–—_(/【\[［（「『&＆・])(?:off\s*vocal|オフボーカル|カラオケ音源?|伴奏音源?|インスト音源?|instrumental\s*(?:ver\.?|only)?)(?:$|[\s\-–—_)/】\]］）」』&＆・]|bgm|のみ|版|ver)/i;

export function isOffVocalOnlyTitle(title: string): boolean {
  if (!title) return false;
  if (OFF_VOCAL_BONUS_REGEX.test(title) || HAS_MAIN_VOCAL_HINT_REGEX.test(title)) {
    return false;
  }
  return OFF_VOCAL_ONLY_REGEX.test(title);
}

// 순수 악기/효과음 (보컬 단서가 없을 때 걸러내기 위한 단서, 멀티라인 본문 대응 및 백트래킹 방지)
const BGM_SE_HINT_REGEX = /BGM素材|効果音|SE素材|環境音|ジングル|インストのみ|instrumental\s*only/i;
const BGM_SE_VOCAL_OVERRIDE_REGEX = /ボーカル|歌|(?<![a-zA-Z])Vo(?![a-zA-Z])|ミク|テト|Vocal|歌唱/i;

function isBgmOrSeText(text: string): boolean {
  return BGM_SE_HINT_REGEX.test(text) && !BGM_SE_VOCAL_OVERRIDE_REGEX.test(text);
}

function detectVocalType(text: string): "Vocaloid" | "Human" | "AI/SynthV" | "Instrumental" | "Unknown" {
  if (VOCALOID_REGEX.test(text)) return "Vocaloid";
  if (AI_SYNTH_REGEX.test(text)) return "AI/SynthV";
  if (HUMAN_VOCAL_REGEX.test(text)) return "Human";
  if (isBgmOrSeText(text)) return "Instrumental";
  return "Unknown";
}

export function assertValidBoothUrl(rawUrl: string): URL {
  if (CONTROL_CHAR_REGEX.test(rawUrl)) {
    throw new Error("제어 문자가 포함된 URL은 허용되지 않습니다.");
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`유효하지 않은 URL입니다: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`허용되지 않는 URL 프로토콜입니다: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("자격 증명(user:pass@)이 포함된 URL은 허용되지 않습니다.");
  }
  if (!isAllowedPort(parsed.port)) {
    throw new Error(`허용되지 않는 URL 포트입니다: ${parsed.port}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!isAllowedBoothHost(host)) {
    throw new Error(`BOOTH 도메인(booth.pm 또는 *.booth.pm)만 검사할 수 있습니다: ${host}`);
  }
  return parsed;
}

export async function fetchBoothItemJson(itemId: string): Promise<any | null> {
  if (!/^\d+$/.test(itemId)) return null;
  const cached = itemJsonCache.get(itemId);
  if (cached) {
    if (Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.data;
    itemJsonCache.delete(itemId);
  }
  try {
    const res = await axios.get(`https://booth.pm/ja/items/${itemId}.json`, getBoothAxiosConfig());
    const data = res.data;
    if (data && typeof data === "object" && !Array.isArray(data) && (data.name || data.id || Array.isArray(data.variations))) {
      setBoundedCache(itemJsonCache, itemId, { fetchedAt: Date.now(), data }, MAX_ITEM_CACHE);
      return data;
    }
  } catch {
    return null;
  }
  return null;
}

function analyzeVariations(itemJson: any): {
  isDigitalAvailable: boolean;
  distributionType: DistributionType;
  digitalPrice?: string;
  digitalNumericPrice: number;
  digitalVariations: Array<{ name: string; price: number }>;
  physicalVariationsCount: number;
} {
  const variations: any[] = Array.isArray(itemJson?.variations) ? itemJson.variations : [];
  if (variations.length === 0) {
    return {
      isDigitalAvailable: false,
      distributionType: "unknown",
      digitalNumericPrice: -1,
      digitalVariations: [],
      physicalVariationsCount: 0
    };
  }

  const digitalVars = variations
    .filter(v => v && v.type === "digital")
    .map(v => {
      const rawPrice = v.price;
      const parsedPrice = (typeof rawPrice === "number" || (typeof rawPrice === "string" && rawPrice.trim() !== ""))
        ? Number(rawPrice)
        : NaN;
      return {
        name: v.name ? String(v.name) : "DL版",
        price: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : -1
      };
    });
  const physicalCount = variations.filter(v => v && v.type !== "digital").length;

  const isDigitalAvailable = digitalVars.length > 0;
  let distributionType: DistributionType = "unknown";
  if (isDigitalAvailable && physicalCount === 0) distributionType = "digital_only";
  else if (isDigitalAvailable && physicalCount > 0) distributionType = "digital_and_physical";
  else if (!isDigitalAvailable && physicalCount > 0) distributionType = "physical_only";

  const validPrices = digitalVars.map(v => v.price).filter(p => p >= 0);
  const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : -1;
  const digitalPrice = minPrice === 0
    ? "0 JPY (무료)"
    : minPrice > 0
      ? `¥ ${minPrice.toLocaleString("en-US")}`
      : undefined;

  return {
    isDigitalAvailable,
    distributionType,
    digitalPrice,
    digitalNumericPrice: minPrice,
    digitalVariations: digitalVars,
    physicalVariationsCount: physicalCount
  };
}

function flattenTracks(itemJson: any): BoothTrackInfo[] {
  const rawTracks: any[] = Array.isArray(itemJson?.tracks) ? itemJson.tracks : [];
  const flat: BoothTrackInfo[] = [];
  for (const entry of rawTracks) {
    const group = Array.isArray(entry) ? entry : [entry];
    for (const t of group) {
      if (!t || !t.title) continue;
      const parsedTrackNum = Number(t.track_number);
      flat.push({
        trackNumber: Number.isFinite(parsedTrackNum) && parsedTrackNum > 0 ? Math.trunc(parsedTrackNum) : flat.length + 1,
        title: String(t.title),
        ...(t.artist ? { artist: String(t.artist) } : {})
      });
    }
  }
  return flat;
}

type SearchCard = BoothMusicItem & { _hasDlMarker: boolean };
type CheerioPage = ReturnType<typeof loadHtml>;
type CheerioNode = Parameters<CheerioPage>[0];
type CheerioSelection = ReturnType<CheerioPage>;

/** 카드의 제목과 상품 주소. 제목 칸이 비면 상품 링크 가운데 글이 가장 긴 것을 쓴다. */
function readCardTitle($: CheerioPage, $wrap: CheerioSelection): { title: string; itemUrl: string } | null {
  const titleLink = $wrap.find(".item-card__title a").first();
  let title = titleLink.text().trim();
  let itemUrl = titleLink.attr("href")?.trim() || "";
  if (!itemUrl || !title) {
    $wrap.find("a[href*='/items/']").each((_, a) => {
      const t = $(a).text().trim();
      const h = $(a).attr("href")?.trim() || "";
      if (t.length > title.length) {
        title = t;
        itemUrl = h;
      } else if (!itemUrl && h) {
        itemUrl = h;
      }
    });
  }
  if (!itemUrl || !title) return null;
  if (itemUrl.startsWith("//")) itemUrl = `https:${itemUrl}`;
  else if (itemUrl.startsWith("/")) itemUrl = `https://booth.pm${itemUrl}`;
  try {
    assertValidBoothUrl(itemUrl);
  } catch {
    return null;
  }
  return { title, itemUrl };
}

function readCardShop($wrap: CheerioSelection): { shopName: string; shopUrl: string } {
  const shopLink = $wrap.find("a[href*='.booth.pm']").first();
  const shopName = shopLink.text().trim() || "BOOTH Shop";
  const href = shopLink.attr("href")?.trim() || "";
  if (!href) return { shopName, shopUrl: "" };
  try {
    return { shopName, shopUrl: assertValidBoothUrl(href.startsWith("//") ? `https:${href}` : href).toString() };
  } catch {
    return { shopName, shopUrl: "" };
  }
}

/** 카드 글에서 읽은 가격. 찾지 못하면 numericPrice가 -1이다. */
function readCardPrice(wrapText: string): { price: string; numericPrice: number } {
  const match = wrapText.match(PRICE_YEN_REGEX) || wrapText.match(PRICE_JPY_REGEX);
  if (match) return { price: `¥ ${match[1]}`, numericPrice: parseInt(match[1].replace(/,/g, ""), 10) };
  if (wrapText.includes("無料") || FREE_YEN_REGEX.test(wrapText) || FREE_JPY_REGEX.test(wrapText)) {
    return { price: "0 JPY (무료)", numericPrice: 0 };
  }
  return { price: "가격 확인 필요", numericPrice: -1 };
}

function readCardVocal(title: string, wrapText: string) {
  const offVocalOnly = isOffVocalOnlyTitle(title);
  const sungText = `${title.replace(OFF_VOCAL_GLOBAL_REGEX, " ")} ${wrapText.replace(OFF_VOCAL_GLOBAL_REGEX, " ")}`;
  const vocalType: BoothMusicItem["vocalType"] = offVocalOnly ? "Instrumental" : detectVocalType(sungText);
  return {
    vocalType,
    isVocal: vocalType !== "Instrumental" && (vocalType !== "Unknown" || VOCAL_HINT_REGEX.test(sungText)),
    hasOffVocal: offVocalOnly || OFF_VOCAL_REGEX.test(`${title} ${wrapText}`)
  };
}

function classifyDistribution(digitalOnly: boolean, hasCdMarker: boolean, hasDlMarker: boolean): DistributionType {
  if (digitalOnly) return hasCdMarker && !hasDlMarker ? "digital_and_physical" : "digital_only";
  if (hasCdMarker) return hasDlMarker ? "digital_and_physical" : "physical_only";
  return hasDlMarker ? "digital_only" : "unknown";
}

function toSafeImageUrl(raw: string | undefined): string {
  if (!raw) return "";
  const candidate = raw.trim();
  if (!candidate || CONTROL_CHAR_REGEX.test(candidate)) return "";
  const normalized = candidate.startsWith("//") ? `https:${candidate}` : candidate;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

/** 검색 결과 카드 하나를 읽는다. 상품이 아니거나 효과음·반주만 있는 것(vocalOnly)이면 null. */
function parseSearchCard($: CheerioPage, wrap: CheerioNode, vocalOnly: boolean, digitalOnly: boolean): SearchCard | null {
  const $wrap = $(wrap);
  const link = readCardTitle($, $wrap);
  if (!link) return null;
  const { title, itemUrl } = link;

  const category = $wrap.find(".item-card__category").first().text().trim() || "音楽";
  if (SE_CATEGORY_REGEX.test(category)) return null;

  const wrapText = $wrap.text().replace(WHITESPACE_REGEX, " ");
  const { vocalType, isVocal, hasOffVocal } = readCardVocal(title, wrapText);
  if (vocalOnly && (vocalType === "Instrumental" || (!isVocal && isBgmOrSeText(`${title} ${wrapText}`)))) return null;

  const { price, numericPrice } = readCardPrice(wrapText);
  const { shopName, shopUrl } = readCardShop($wrap);
  const hasDlMarker = DL_MARKER_REGEX.test(title);
  const idMatch = itemUrl.match(ITEM_ID_REGEX);
  return {
    id: idMatch ? idMatch[1] : itemUrl,
    title,
    price,
    numericPrice,
    isFree: numericPrice === 0,
    shopName,
    shopUrl,
    itemUrl,
    thumbnailUrl:
      toSafeImageUrl($wrap.find("[data-original]").attr("data-original")) ||
      toSafeImageUrl($wrap.find("[data-src]").attr("data-src")) ||
      toSafeImageUrl($wrap.find("img").attr("src")),
    category,
    isVocal,
    vocalType,
    hasOffVocal,
    isDigital: digitalOnly || hasDlMarker,
    distributionType: classifyDistribution(digitalOnly, CD_MARKER_REGEX.test(title), hasDlMarker),
    ...(digitalOnly ? { digitalPrice: price } : {}),
    _hasDlMarker: hasDlMarker
  };
}

/** 정렬: 순수 DL > CD+DL > 기타, 같은 배포 유형 내에서는 보컬 > 명시적 DL 마커 순 */
function scoreCard(it: SearchCard): number {
  let score = 0;
  if (it.distributionType === "digital_only") score += 16;
  else if (it.distributionType === "digital_and_physical") score += 8;
  else if (it.isDigital) score += 4;
  if (it.isVocal) score += 4;
  if (it._hasDlMarker) score += 2;
  return score;
}

async function fetchBoothSearchPage(
  query: string,
  maxPrice: number,
  sortParam: string,
  limit: number,
  vocalOnly: boolean,
  digitalOnly: boolean,
  subCategory: BoothMusicSubCategory = "all"
): Promise<BoothMusicItem[]> {
  const digitalParam = digitalOnly ? "&type=digital" : "";
  const categorySlug = Object.hasOwn(SUBCATEGORY_SLUG, subCategory) ? SUBCATEGORY_SLUG[subCategory] : "音楽";
  // 리다이렉트 없는 정규 경로(/ja/browse/{카테고리}) + in_stock=true로 검색당 1회 HTTP 요청만 수행
  const url = `https://booth.pm/ja/browse/${encodeURIComponent(categorySlug)}?q=${encodeURIComponent(query)}&max_price=${maxPrice}&sort=${sortParam}${digitalParam}&in_stock=true`;

  const res = await axios.get(url, getBoothAxiosConfig());
  if (typeof res.data !== "string") {
    throw new Error("BOOTH 검색 페이지 응답 형식이 HTML 문자열이 아닙니다.");
  }

  const $ = loadHtml(res.data);
  const items: SearchCard[] = [];
  const seenIds = new Set<string>();
  const maxCollect = Math.min(60, Math.max(limit * 3, 24));

  const wrapNodes = $(".item-card__wrap");
  const cardNodes = wrapNodes.length > 0 ? wrapNodes : $(".item-card");
  // 점검·연령 확인 화면도 200으로 온다. 0건이라는 문구가 없으면 "없음"이 아니라 실패로 알린다.
  if (cardNodes.length === 0 && !EMPTY_SEARCH_RESULT_REGEX.test($("body").text())) {
    throw new Error("검색 결과 대신 다른 화면이 돌아왔습니다(점검 중이거나 화면이 바뀌었을 수 있음)");
  }
  cardNodes.each((_, wrap) => {
    if (items.length >= maxCollect) return false;
    const item = parseSearchCard($, wrap, vocalOnly, digitalOnly);
    if (!item || seenIds.has(item.id)) return;
    seenIds.add(item.id);
    items.push(item);
  });

  items.sort((a, b) => scoreCard(b) - scoreCard(a));
  return items.map(({ _hasDlMarker: _omit, ...rest }) => rest);
}

/**
 * BOOTH(pixiv) 음악 카테고리 검색 (로컬 보유 음원 선조회·제외 및 메타/오류 포함 버전)
 */
export async function searchBoothMusicWithMeta(
  keyword: string,
  maxPrice: number = 500,
  sort: "new" | "price_asc" | "popular" = "popular",
  limit: number = 12,
  vocalOnly: boolean = true,
  digitalOnly: boolean = true,
  excludeOwned: boolean = true,
  libraryDir?: string,
  subCategory: BoothMusicSubCategory = "all"
): Promise<BoothSearchResult> {
  const cleanLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit) || 12, 20)) : 12;
  const cleanMaxPrice = Number.isFinite(maxPrice) ? Math.max(0, Math.trunc(maxPrice)) : 500;
  const cleanKeyword = keyword.trim();

  if (!cleanKeyword) {
    return {
      items: [],
      error: "검색 키워드가 비어 있습니다."
    };
  }

  // 가장 먼저 로컬 보유 음원 라이브러리 선조회(인덱스 워밍업)
  const preScannedIndex = excludeOwned ? scanOwnedLibrary(libraryDir) : undefined;

  const applyPostFilter = (rawPool: BoothMusicItem[], cached: boolean): BoothSearchResult => {
    const { kept, libraryScan } = filterOwnedItems(rawPool, it => it.itemUrl, {
      excludeOwned,
      libraryDir,
      query: cleanKeyword,
      preScannedIndex
    });
    let finalPool = kept;
    if (digitalOnly) {
      const pureDl = kept.filter(it => it.distributionType === "digital_only");
      if (pureDl.length >= cleanLimit) {
        finalPool = pureDl;
      }
    }
    return {
      items: finalPool.slice(0, cleanLimit),
      cached,
      libraryScan
    };
  };

  const cacheKey = `${cleanKeyword.normalize("NFC").toLowerCase()}::${cleanMaxPrice}::${sort}::${cleanLimit}::${vocalOnly}::${digitalOnly}::${subCategory}`;

  const cached = searchCache.get(cacheKey);
  if (cached) {
    if (Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return applyPostFilter(cached.items, true);
    }
    searchCache.delete(cacheKey);
  }

  let sortParam = "wish_list_count";
  if (sort === "new") sortParam = "new";
  else if (sort === "price_asc") sortParam = "price_asc";

  try {
    // 사용자가 입력한 원본 키워드 그대로 검색(임의 'ボーカル' 덧붙이기 제거)
    const pool = await fetchBoothSearchPage(cleanKeyword, cleanMaxPrice, sortParam, cleanLimit, vocalOnly, digitalOnly, subCategory);
    setBoundedCache(searchCache, cacheKey, { fetchedAt: Date.now(), items: pool }, MAX_SEARCH_CACHE);
    return applyPostFilter(pool, false);
  } catch (error: any) {
    const status = error?.response?.status;
    return {
      items: [],
      error: `BOOTH 검색 실패${status ? ` (HTTP ${status})` : ""}: ${error?.message || String(error)}`
    };
  }
}

function applyLicenseAndVocalAnalysis(detail: BoothItemDetail, descText: string, extraText: string) {
  const fullAnalysisText = `${detail.title} ${descText} ${extraText}`;
  const offVocalOnly = isOffVocalOnlyTitle(detail.title);

  if (offVocalOnly) {
    detail.vocalType = "Instrumental";
    detail.isVocal = false;
    detail.hasOffVocal = true;
    detail.vocalClues.push("오프보컬(Off Vocal/반주 전용) 음원");
    detail.termsClues.push("노래 커버/2차 창작 영상 제작용 반주 음원 제공");
  } else {
    const hasVocaloid = VOCALOID_REGEX.test(fullAnalysisText);
    const hasAiSynth = AI_SYNTH_REGEX.test(fullAnalysisText);
    const hasHumanVocal = HUMAN_VOCAL_REGEX.test(fullAnalysisText);

    if (hasVocaloid) {
      detail.vocalType = "Vocaloid";
      detail.vocalClues.push("보컬로이드(하츠네 미쿠/테토 등) 보컬 곡");
    } else if (hasAiSynth) {
      detail.vocalType = "AI/SynthV";
    } else if (hasHumanVocal) {
      detail.vocalType = "Human";
    } else if (isBgmOrSeText(fullAnalysisText)) {
      detail.vocalType = "Instrumental";
    } else {
      detail.vocalType = "Unknown";
    }

    if (hasAiSynth) {
      detail.vocalClues.push("Synthesizer V / CeVIO / VoiSona 음성 합성 보컬 곡");
    }
    if (hasHumanVocal) {
      detail.vocalClues.push("버튜버 / 인디 아티스트 / 동인 가창 보컬 트랙");
    }

    detail.isVocal = detail.vocalType !== "Instrumental" && (
      detail.vocalClues.length > 0 ||
      VOCAL_FALLBACK_REGEX.test(fullAnalysisText)
    );

    if (OFF_VOCAL_REGEX.test(fullAnalysisText)) {
      detail.hasOffVocal = true;
      detail.vocalClues.push("오프보컬(Off Vocal/Inst/노래방 반주) 수록 확인");
      detail.termsClues.push("노래 커버/2차 창작 영상 제작용 반주 음원 제공");
    }
  }

  if (FORMAT_WAV_REGEX.test(descText)) detail.audioFormats.push("WAV");
  if (FORMAT_MP3_REGEX.test(descText)) detail.audioFormats.push("MP3");
  if (FORMAT_FLAC_REGEX.test(descText)) detail.audioFormats.push("FLAC");

  const commProhibited = COMM_PROHIBITED_REGEX.test(descText);
  const commAllowed = COMM_ALLOWED_REGEX.test(descText);
  if (commProhibited) {
    detail.commercialUse = "Prohibited";
    detail.termsClues.push("상업적 이용 금지(商用利用不可/非営利のみ)");
  } else if (commAllowed) {
    detail.commercialUse = "Allowed";
    detail.termsClues.push("상업적 이용 허용(商用利用OK)");
  }

  const streamProhibited = STREAM_PROHIBITED_REGEX.test(descText);
  const streamAllowed = STREAM_ALLOWED_REGEX.test(descText);
  if (streamProhibited) {
    detail.streamingUse = "Prohibited";
    detail.termsClues.push("영상 및 방송 송출 사용 금지");
  } else if (streamAllowed) {
    detail.streamingUse = "Allowed";
    detail.termsClues.push("유튜브 영상 및 스트리밍 방송 송출 허용");
  }

  const creditRequired = CREDIT_REQUIRED_REGEX.test(descText);
  const creditOptional = CREDIT_OPTIONAL_REGEX.test(descText);
  if (creditRequired) {
    detail.creditRequirement = "Required";
    detail.termsClues.push(
      creditOptional
        ? "크레딧 표기 필수 및 불필요 문구가 함께 있음(안전상 필수 기준으로 판정, 상세 규약 확인)"
        : "크레딧 표기 필수"
    );
  } else if (creditOptional) {
    detail.creditRequirement = "Optional";
    detail.termsClues.push("크레딧 표기 불필요(任意/不要)");
  }

  const distLabel = detail.distributionType === "digital_only"
    ? "DL 전용"
    : detail.distributionType === "digital_and_physical"
      ? `CD+DL 병행(DL 최저가 ${detail.digitalPrice || "확인필요"})`
      : detail.distributionType === "physical_only"
        ? "물리 CD 전용(DL 미지원)"
        : "배포형태 확인필요";
  const vocalDesc = detail.isVocal ? `보컬 곡 (${detail.vocalType})` : "악기/인스트루멘탈 트랙";
  const instDesc = detail.hasOffVocal ? " [오프보컬 반주 포함]" : "";

  detail.summary = `[${detail.title}] ${distLabel} | 가격: ${detail.price || "확인필요"} | 샵: ${detail.shopName}. ` +
    `${vocalDesc}${instDesc}. 상업이용: ${detail.commercialUse}, 방송송출: ${detail.streamingUse}`;

  if (detail.distributionType === "physical_only") {
    detail.recommendation = "이 상품은 물리 CD/굿즈 전용이며 디지털 다운로드(DL) 버레이션이 없습니다.";
  } else if (detail.commercialUse === "Prohibited" || detail.streamingUse === "Prohibited") {
    detail.recommendation = "상업적 이용 또는 방송 송출 제한 사항이 감지되었습니다. 상세 규약을 반드시 확인하세요.";
  } else if (detail.commercialUse === "Allowed" || detail.streamingUse === "Allowed") {
    detail.recommendation = detail.isDigitalAvailable
      ? "디지털 DL 가능 + 유튜브/방송 BGM으로 활용하기에 적합합니다."
      : "유튜브/방송 BGM으로 쓸 수 있다고 적혀 있습니다. 디지털 다운로드 여부는 확인하지 못했으니 상품 페이지에서 보세요.";
  } else {
    detail.recommendation = "상세 설명란의 개별 이용 규약을 확인하거나 비영리/개인 감상 용도로 사용을 권장합니다.";
  }
}

/**
 * BOOTH 상품 상세 페이지 정밀 분석 (공식 JSON API 우선 + HTML 폴백):
 * 디지털/물리 버레이션 구분, 트랙 목록, 보컬 유무 및 유형, 오프보컬 포함 여부, 이용 규약 분석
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
    isDigitalAvailable: false,
    distributionType: "unknown",
    digitalVariations: [],
    physicalVariationsCount: 0,
    tags: [],
    tracks: [],
    summary: "",
    recommendation: ""
  };

  let parsedUrl: URL;
  try {
    parsedUrl = assertValidBoothUrl(itemUrl);
  } catch (err: any) {
    detail.error = err?.message || String(err);
    detail.summary = `BOOTH 상품 정보 조회 차단: ${detail.error}`;
    return detail;
  }

  const canonicalUrl = parsedUrl.toString();
  detail.url = canonicalUrl;

  const cached = inspectCache.get(canonicalUrl);
  if (cached) {
    if (Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return { ...cached.detail, cached: true };
    }
    inspectCache.delete(canonicalUrl);
  }

  try {
    const idMatch = parsedUrl.pathname.match(ITEM_PATH_ID_REGEX);
    const itemJson = idMatch ? await fetchBoothItemJson(idMatch[1]) : null;

    if (itemJson) {
      detail.title = String(itemJson.name || "");
      detail.price = itemJson.price !== undefined && itemJson.price !== null ? String(itemJson.price) : "";
      detail.shopName = String(itemJson.shop?.name || "");

      const varInfo = analyzeVariations(itemJson);
      detail.isDigitalAvailable = varInfo.isDigitalAvailable;
      detail.distributionType = varInfo.distributionType;
      if (varInfo.digitalPrice) detail.digitalPrice = varInfo.digitalPrice;
      detail.digitalVariations = varInfo.digitalVariations;
      detail.physicalVariationsCount = varInfo.physicalVariationsCount;

      detail.tags = Array.isArray(itemJson.tags)
        ? itemJson.tags.map((t: any) => String(t?.name || "")).filter(Boolean)
        : [];
      detail.tracks = flattenTracks(itemJson);

      const descText = String(itemJson.description || "");
      const normalizedDesc = descText.replace(WHITESPACE_REGEX, " ").trim();
      detail.descriptionSnippet = normalizedDesc.slice(0, 350) + (normalizedDesc.length > 350 ? "..." : "");
      const trackText = detail.tracks.map(t => `${t.title} ${t.artist || ""}`).join(" ");
      applyLicenseAndVocalAnalysis(detail, descText, `${detail.tags.join(" ")} ${trackText}`);

      setBoundedCache(inspectCache, canonicalUrl, { fetchedAt: Date.now(), detail }, MAX_ITEM_CACHE);
      return { ...detail, cached: false };
    }

    // HTML 폴백
    const res = await axios.get(canonicalUrl, getBoothAxiosConfig());
    if (typeof res.data !== "string") {
      throw new Error("BOOTH 상품 페이지 응답 형식이 HTML 문자열이 아닙니다.");
    }

    const $ = loadHtml(res.data);
    $("script, style, noscript").remove();

    const ogTitle = $("meta[property='og:title']").attr("content") || "";
    const ogTitlePart = ogTitle.includes(" - ") ? ogTitle.split(" - ")[0].trim() : ogTitle.trim();
    const titleParts = $("title").text().split(" - ");
    detail.title = $("h2.font-bold").first().text().trim() || ogTitlePart || titleParts[0]?.trim() || "";
    detail.price = $(".item-price").first().text().trim() || $(".price").first().text().trim();
    detail.shopName = $(".shop-name").first().text().trim() || titleParts[1]?.trim() || "";

    const descText = $(".description").text().trim() || $("meta[property='og:description']").attr("content") || "";
    if (!detail.title && !detail.price && !descText) {
      throw new Error("상품 상세 정보 대신 다른 화면이 돌아왔습니다(점검 중이거나 화면이 바뀌었을 수 있음)");
    }
    const normalizedDesc = descText.replace(WHITESPACE_REGEX, " ").trim();
    detail.descriptionSnippet = normalizedDesc.slice(0, 350) + (normalizedDesc.length > 350 ? "..." : "");

    applyLicenseAndVocalAnalysis(detail, descText, "");

    setBoundedCache(inspectCache, canonicalUrl, { fetchedAt: Date.now(), detail }, MAX_ITEM_CACHE);
    return { ...detail, cached: false };
  } catch (error: any) {
    const status = error?.response?.status;
    detail.error = `BOOTH 상품 정보 조회 실패${status ? ` (HTTP ${status})` : ""}: ${error?.message || String(error)}`;
    detail.summary = detail.error;
    return detail;
  }
}

// booth-music-finder·japan-vocal-bgm·western-royalty-free 세 레포가 같은 파일을 쓴다. 고치면 세 곳에 모두 복사한다.
import { existsSync, readdirSync, type Dirent } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

export const DEFAULT_ROYALTY_FREE_LIBRARY_DIR =
  process.env.ROYALTY_FREE_LIBRARY_DIR || "H:\\유튜브 곡 모음\\음악원본 저작권 X";

const CACHE_TTL_MS = 60 * 1000;
const MAX_LIBRARY_CACHE_ENTRIES = 16;
const MAX_WALK_DEPTH = 20;
// 실제 보유 폴더(음악원본 저작권 O)가 3만 5천 항목을 넘는다. 상한에 걸리면 보유 곡을 신규로 추천하게 된다.
const MAX_WALK_ENTRIES = 200000;
const AUDIO_EXT_REGEX = /\.(mp3|wav|flac|m4a|ogg|opus|aac)$/i;
const CJK_KANA_HANGUL_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
const WINDOWS_RESERVED_NAME_REGEX = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9]|LPT[1-9]) *(?:\.|$)/i;
const PATH_CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

const IGNORED_FOLDERS = new Set([
  "dova-syndrome",
  "dovasyndrome",
  "dova",
  "마왕혼",
  "maou",
  "ncs",
  "보컬로이드",
  "vocaloid",
  "하츠네미쿠",
  "hatsunemiku",
  "동방",
  "touhou",
  "아트리스트",
  "artlist",
  "오디오스톡재팬",
  "audiostock",
  "lagujapang",
  "曲データ",
  "vol1",
  "vol2",
  "vol3",
  "vol4",
  "synthesizervsvp",
  "inst",
  "offvocal",
  "instrumental",
  "bgm",
  "music",
  "audio",
  "cd",
  "dl",
  "wav",
  "mp3",
  "flac",
  "sound",
  "tracks",
  "vocal",
  "フリーダウンロード",
  "프리다운로드"
]);

const STOPWORDS = new Set([
  "single",
  "album",
  "ep",
  "remix",
  "ver",
  "version",
  "instrumental",
  "offvocal",
  "inst",
  "vocal",
  "digital",
  "dl版",
  "cd版",
  "track",
  "tracks",
  "music",
  "audio",
  "bgm",
  "sound",
  "song",
  "songs",
  "free",
  "freever",
  "original",
  "originalsong",
  "copyrightfreemusic",
  "dl",
  "cd"
]);

export interface OwnedEntry {
  rawName: string;
  relativePath: string;
  kind: "file" | "folder";
  keys: string[];
  haystack?: string;
}

export interface OwnedLibraryIndex {
  directory: string;
  scanned: boolean;
  ownedFoldersCount: number;
  ownedAudioCount: number;
  entries: OwnedEntry[];
  exactKeyMap: Map<string, OwnedEntry>;
  searchableEntries: Array<{ key: string; isCjk: boolean; entry: OwnedEntry }>;
  /** 보유 곡을 다 확인하지 못했을 때의 안내. 없으면 전부 확인했다. */
  warning?: string;
}

export interface ExcludedOwnedItem {
  title: string;
  matchedOwned: string;
  url?: string;
}

export interface LibraryScanSummary {
  directory: string;
  enabled: boolean;
  scanned: boolean;
  ownedFoldersCount: number;
  ownedAudioCount: number;
  excludedCount: number;
  excludedItems: ExcludedOwnedItem[];
  relatedOwnedCount: number;
  relatedOwnedNames: string[];
  displayInstruction: string;
  warning?: string;
}

export const LIBRARY_DISPLAY_INSTRUCTION =
  "사용자에게 안내할 때 반드시 [이미 보유 중인 곡/앨범 (제외됨)] 목록(excludedItems 및 relatedOwnedNames)을 먼저 나열한 뒤, [보유 곡 제외 신규 추천 목록]을 구분해 표시하세요.";

const GENERIC_QUERY_TOKENS = new Set([
  "オリジナル曲",
  "オリジナル",
  "ボーカル",
  "ボーカル曲",
  "アレンジ",
  "女性ボーカル",
  "男性ボーカル",
  "歌入り",
  "フリーbgm",
  "bgm",
  "music",
  "free",
  "vocal",
  "audio",
  "dl",
  "cd",
  "track",
  "tracks",
  "song",
  "songs",
  "original",
  "copyright",
  "royalty",
  "royaltyfree",
  "ver",
  "version"
]);

/** 곡·앨범을 가리키지 못하는 말. 이런 말로만 된 이름(예: "フリーBGM")끼리는 겹쳐도 같은 곡이 아니다. */
const GENERIC_NAME_WORDS = [
  ...STOPWORDS,
  ...GENERIC_QUERY_TOKENS,
  "フリー",
  "フリー素材",
  "無料",
  "著作権フリー",
  "音楽",
  "音源",
  "楽曲",
  "素材",
  "効果音",
  "歌つき",
  "歌付き",
  "歌あり",
  "歌もの",
  "ダウンロード",
  "配布",
  "무료",
  "음악",
  "음원",
  "브금",
  "보컬",
  "download",
  "nocopyright",
  "soundtrack",
  "background"
].map(toCompactKey);

const QUERY_ALIAS_GROUPS: string[][] = [
  ["東方", "동방", "touhou"],
  ["初音ミク", "ミク", "하츠네미쿠", "미쿠", "hatsunemiku", "miku"],
  ["ボカロ", "vocaloid", "보컬로이드"],
  ["魔王魂", "마왕혼", "maou", "maoudamashii"],
  ["audiostock", "오디오스톡", "오디오스톡재팬"],
  ["dova", "opentracks", "dova-syndrome"],
  ["vtuber", "vsinger", "버튜버", "브이싱어"]
];

const libraryCache = new Map<string, { scannedAt: number; index: OwnedLibraryIndex }>();

function setBoundedLibraryCache(key: string, index: OwnedLibraryIndex): void {
  if (libraryCache.has(key)) {
    libraryCache.delete(key);
  } else if (libraryCache.size >= MAX_LIBRARY_CACHE_ENTRIES) {
    const oldest = libraryCache.keys().next().value;
    if (oldest !== undefined) libraryCache.delete(oldest);
  }
  libraryCache.set(key, { scannedAt: Date.now(), index });
}

export function validateLibraryDir(rawDir: string): { valid: boolean; normalized?: string; reason?: string } {
  if (typeof rawDir !== "string" || rawDir.length === 0) {
    return { valid: false, reason: "빈 경로입니다." };
  }
  if (PATH_CONTROL_CHAR_REGEX.test(rawDir)) {
    return { valid: false, reason: "경로에 제어 문자가 포함되어 있습니다." };
  }
  if (!rawDir.trim()) {
    return { valid: false, reason: "공백만 있는 경로입니다." };
  }
  // UNC 및 Windows 디바이스 네임스페이스 차단 (\\server\share, \\?\..., \\.\..., //server/...)
  if (/^(?:\\\\|\/\/)/.test(rawDir.trimStart())) {
    return { valid: false, reason: "UNC 또는 디바이스 경로는 허용되지 않습니다." };
  }

  // 드라이브 문자 콜론(예: C:\) 외의 콜론(ADS 등) 차단
  const withoutDrive = rawDir.replace(/^[a-zA-Z]:(?=[\\/]|$)/, "");
  if (withoutDrive.includes(":")) {
    return { valid: false, reason: "허용되지 않는 콜론(:) 표기가 포함된 경로입니다." };
  }

  // 원본 세그먼트 기준 검증 (resolve/trim 전에 .., 끝 점/공백, 예약 장치명 검사)
  const segments = withoutDrive.split(/[\\/]+/).filter(seg => seg.length > 0);
  for (const seg of segments) {
    if (seg === "..") {
      return { valid: false, reason: "상위 경로 순회(..)는 허용되지 않습니다." };
    }
    if (seg !== "." && /[.\s]$/.test(seg)) {
      return { valid: false, reason: `경로 세그먼트 끝의 점 또는 공백은 허용되지 않습니다: ${seg}` };
    }
    const baseSeg = seg.replace(/[.\s]+$/, "");
    if (WINDOWS_RESERVED_NAME_REGEX.test(baseSeg)) {
      return { valid: false, reason: `Windows 예약 장치명은 허용되지 않습니다: ${seg}` };
    }
  }

  const normalized = resolve(rawDir).replace(/[\\/]+$/, "") || resolve(rawDir);
  return { valid: true, normalized };
}

function stripNoiseAndNormalize(input: string): string {
  let s = input.normalize("NFKC");
  // 파이프로 나뉜 메타정보 제거 (예: "| NCS - Copyright Free Music"). 앞이 "フリーBGM" 같은 분류뿐이면 그다음 조각이 이름이다.
  const segments = s.split(/\s*[|｜]\s*/).filter(Boolean);
  s = segments.find(segment => !isGenericName(toCompactKey(segment))) ?? segments[0] ?? s;
  // 선행 트랙 번호 제거 (예: "00-01-", "01. ", "1-13. ")
  s = s.replace(/^\d{1,3}(?:[-_]\d{1,2})?[\s._-]+/, "");
  // 에디션/포맷/인스트 괄호 및 표기 제거
  s = s
    .replace(/[【\[（(]\s*(?:DL版?|CD版?(?:[_・/]DL版?)?|ダウンロード版?(?:[_・/]CD版?)?|Digital|デジタル|データ版|歌あり|歌入り|歌もの|フリーBGM|無料BGM|FLAC|WAV|MP3|WEB-FLAC|Instrumental|Off\s*Vocal|Inst\.?|Vocal\s*Ver(?:sion)?\.?|free\s*ver\.?|1chorus_ver\.?|feat\.[^)）】\]]*|ft\.[^)）】\]]*)\s*[】\]）)]/gi, " ")
    .replace(/\b(?:DL版|CD版|デジタル版|データ版|1st\s*(?:album|EP|シングル|オリジナル曲)|Single|Vocal\s*Version|free\s*ver\.?)\b/gi, " ")
    .replace(/(?:_|\s)+(?:off_?vocal|inst|instrumental)\b/gi, " ");
  return s.trim();
}

function toCompactKey(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** 흔한 말만 이어 붙인 이름인가. */
function isGenericName(key: string): boolean {
  const reachable = new Set([0]);
  for (let at = 0; at < key.length; at++) {
    if (!reachable.has(at)) continue;
    for (const word of GENERIC_NAME_WORDS) {
      if (key.startsWith(word, at)) reachable.add(at + word.length);
    }
  }
  return reachable.has(key.length);
}

function isValidKey(key: string): boolean {
  if (isGenericName(key)) return false;
  if (CJK_KANA_HANGUL_REGEX.test(key)) {
    return key.length >= 3;
  }
  return key.length >= 4;
}

export function extractComparableKeys(rawName: string): string[] {
  const normalized = rawName.normalize("NFKC");
  const keys = new Set<string>();

  const addCandidate = (text: string) => {
    const cleaned = stripNoiseAndNormalize(text);
    const compact = toCompactKey(cleaned);
    if (isValidKey(compact)) keys.add(compact);

    // trailing "feat. ..." / "ft. ..." 제거 보조 키
    const withoutFeat = cleaned.replace(/\s+(?:feat\.?|ft\.?)\s+.+$/i, "").trim();
    const compactNoFeat = toCompactKey(withoutFeat);
    if (isValidKey(compactNoFeat)) keys.add(compactNoFeat);
  };

  addCandidate(normalized);

  // 「...」 / 『...』 인용 제목도 보조 키로 추출
  const quotedMatches = normalized.matchAll(/[「『《]([^」』》]{2,80})[」』》]/g);
  for (const m of quotedMatches) {
    if (m[1]) addCandidate(m[1]);
  }

  return Array.from(keys);
}

type ReadDir = (dir: string) => Dirent[];

const readDirents: ReadDir = dir => readdirSync(dir, { withFileTypes: true });

interface LibraryWalk {
  folders: number;
  audioFiles: number;
  entries: OwnedEntry[];
  /** 깊이·개수 상한에 걸려 멈췄다. */
  truncated: boolean;
  /** 열지 못한 폴더 수. 그 안의 보유 곡은 확인하지 못했다. */
  unreadable: number;
}

function toEntry(rawName: string, relativePath: string, kind: OwnedEntry["kind"]): OwnedEntry | undefined {
  const keys = extractComparableKeys(rawName);
  if (keys.length === 0) return undefined;
  return { rawName, relativePath, kind, keys, haystack: `${relativePath} ${rawName}`.normalize("NFKC").toLowerCase() };
}

/** "BGM", "NCS"처럼 분류용으로 쓰는 폴더 이름은 앨범 이름으로 보지 않는다. */
function isAlbumFolder(name: string): boolean {
  return !IGNORED_FOLDERS.has(toCompactKey(name)) && !IGNORED_FOLDERS.has(name.toLowerCase());
}

export function walkLibrary(root: string, readDir: ReadDir = readDirents): LibraryWalk {
  const walked: LibraryWalk = { folders: 0, audioFiles: 0, entries: [], truncated: false, unreadable: 0 };
  let visited = 0;
  const add = (entry: OwnedEntry | undefined) => {
    if (entry) walked.entries.push(entry);
  };

  const visit = (currentDir: string, depth: number) => {
    if (depth > MAX_WALK_DEPTH) {
      walked.truncated = true;
      return;
    }
    let dirents: Dirent[];
    try {
      dirents = readDir(currentDir);
    } catch {
      walked.unreadable++;
      return;
    }

    for (const d of dirents) {
      if (d.isSymbolicLink()) continue;
      if (visited >= MAX_WALK_ENTRIES) {
        walked.truncated = true;
        return;
      }
      visited++;
      const fullPath = join(currentDir, d.name);
      if (d.isDirectory()) {
        walked.folders++;
        if (depth >= 2 && isAlbumFolder(d.name)) add(toEntry(d.name, relative(root, fullPath), "folder"));
        visit(fullPath, depth + 1);
      } else if (d.isFile() && AUDIO_EXT_REGEX.test(d.name)) {
        walked.audioFiles++;
        add(toEntry(basename(d.name, extname(d.name)), relative(root, fullPath), "file"));
      }
    }
  };
  visit(root, 1);
  return walked;
}

function emptyIndex(directory: string, warning?: string): OwnedLibraryIndex {
  return {
    directory,
    scanned: false,
    ownedFoldersCount: 0,
    ownedAudioCount: 0,
    entries: [],
    exactKeyMap: new Map(),
    searchableEntries: [],
    ...(warning ? { warning } : {})
  };
}

export function buildLibraryIndex(directory: string, walked: LibraryWalk): OwnedLibraryIndex {
  const exactKeyMap = new Map<string, OwnedEntry>();
  const searchableEntries: OwnedLibraryIndex["searchableEntries"] = [];
  for (const entry of walked.entries) {
    for (const key of entry.keys) {
      if (!exactKeyMap.has(key)) exactKeyMap.set(key, entry);
      searchableEntries.push({ key, isCjk: CJK_KANA_HANGUL_REGEX.test(key), entry });
    }
  }

  const warnings: string[] = [];
  if (walked.truncated) {
    warnings.push(`로컬 음원 폴더 스캔이 안전 상한(깊이 ${MAX_WALK_DEPTH}, 항목 ${MAX_WALK_ENTRIES})에 도달해 일부만 확인했습니다.`);
  }
  if (walked.unreadable > 0) {
    warnings.push(`로컬 음원 폴더 ${walked.unreadable}곳을 읽지 못해 그 안의 보유 곡은 제외하지 못했습니다.`);
  }
  return {
    directory,
    scanned: true,
    ownedFoldersCount: walked.folders,
    ownedAudioCount: walked.audioFiles,
    entries: walked.entries,
    exactKeyMap,
    searchableEntries,
    ...(warnings.length > 0 ? { warning: warnings.join(" ") } : {})
  };
}

export function scanOwnedLibrary(customDir?: string): OwnedLibraryIndex {
  const rawDir = customDir?.trim() ? customDir : DEFAULT_ROYALTY_FREE_LIBRARY_DIR;
  const { normalized: dir, reason } = validateLibraryDir(rawDir);
  if (!dir) {
    return emptyIndex(rawDir, `로컬 음원 폴더 경로가 차단되어 보유 곡을 제외하지 못했습니다: ${reason}`);
  }

  const cacheKey = dir.normalize("NFC").toLowerCase();
  const cached = libraryCache.get(cacheKey);
  if (cached && Date.now() - cached.scannedAt < CACHE_TTL_MS) {
    return cached.index;
  }

  const index = existsSync(dir)
    ? buildLibraryIndex(dir, walkLibrary(dir))
    : emptyIndex(dir, "로컬 음원 폴더를 찾지 못해 보유 곡을 제외하지 못했습니다.");
  setBoundedLibraryCache(cacheKey, index);
  return index;
}

export function findOwnedMatch(
  index: OwnedLibraryIndex,
  candidateTitle: string
): { matched: boolean; matchedOwned?: string } {
  if (!index.scanned || !candidateTitle) return { matched: false };

  const candKeys = extractComparableKeys(candidateTitle);
  if (candKeys.length === 0) return { matched: false };

  // 1차: 정확 일치
  for (const ck of candKeys) {
    const hit = index.exactKeyMap.get(ck);
    if (hit) {
      return { matched: true, matchedOwned: hit.relativePath };
    }
  }

  // 2차: 충분한 길이의 부분 포함 일치 (짧은 쪽: CJK 5자 이상, 순수 영문 7자 이상)
  for (const ck of candKeys) {
    if (ck.length < 5) continue;
    const ckIsCjk = CJK_KANA_HANGUL_REGEX.test(ck);
    for (const item of index.searchableEntries) {
      const minLen = Math.min(ck.length, item.key.length);
      const minRequired = (ckIsCjk || item.isCjk) ? 5 : 7;
      if (minLen < minRequired) continue;
      if (ck.includes(item.key) || item.key.includes(ck)) {
        return { matched: true, matchedOwned: item.entry.relativePath };
      }
    }
  }

  return { matched: false };
}

function extractExpandedQueryTerms(query?: string): string[] {
  if (!query) return [];
  const rawTokens = query
    .normalize("NFKC")
    .trim()
    .split(/[\s/|,+、・()[\]{}「」『』【】]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2);

  const terms = new Set<string>();
  for (const token of rawTokens) {
    const lower = token.toLowerCase();
    if (GENERIC_QUERY_TOKENS.has(lower)) continue;
    terms.add(lower);

    for (const group of QUERY_ALIAS_GROUPS) {
      const matchedGroup = group.some(alias => {
        const a = alias.toLowerCase();
        return lower === a || (a.length >= 2 && lower.includes(a));
      });
      if (matchedGroup) {
        for (const alias of group) {
          terms.add(alias.toLowerCase());
        }
      }
    }
  }
  return Array.from(terms);
}

export function findRelatedOwnedEntries(
  index: OwnedLibraryIndex,
  query?: string,
  limit: number = 30
): { count: number; names: string[] } {
  if (!index.scanned || !query) return { count: 0, names: [] };
  const terms = extractExpandedQueryTerms(query);
  if (terms.length === 0) return { count: 0, names: [] };

  const seenPaths = new Set<string>();
  const matched: OwnedEntry[] = [];
  for (const entry of index.entries) {
    if (seenPaths.has(entry.relativePath)) continue;
    // 맥에서 만든 이름은 "が"가 か+゛로 풀려 있어, 검색어와 같은 모양으로 맞춘 뒤 비교한다.
    const haystack = entry.haystack ?? `${entry.relativePath} ${entry.rawName}`.normalize("NFKC").toLowerCase();
    if (terms.some(term => haystack.includes(term))) {
      seenPaths.add(entry.relativePath);
      matched.push(entry);
    }
  }

  matched.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    return a.relativePath.localeCompare(b.relativePath, "ko");
  });

  const cleanLimit = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 30;
  return {
    count: matched.length,
    names: matched.slice(0, cleanLimit).map(e => e.relativePath)
  };
}

export function filterOwnedItems<T extends { title: string }>(
  items: T[],
  getUrl: (item: T) => string | undefined,
  options: { excludeOwned?: boolean; libraryDir?: string; query?: string; preScannedIndex?: OwnedLibraryIndex } = {}
): {
  kept: T[];
  libraryScan: LibraryScanSummary;
} {
  const enabled = options.excludeOwned !== false;
  const index: OwnedLibraryIndex = options.preScannedIndex ?? (
    enabled
      ? scanOwnedLibrary(options.libraryDir)
      : emptyIndex(options.libraryDir?.trim() ? options.libraryDir : "")
  );
  const related = index.scanned
    ? findRelatedOwnedEntries(index, options.query, 30)
    : { count: 0, names: [] };

  const summary: LibraryScanSummary = {
    directory: index.directory,
    enabled,
    scanned: index.scanned,
    ownedFoldersCount: index.ownedFoldersCount,
    ownedAudioCount: index.ownedAudioCount,
    excludedCount: 0,
    excludedItems: [],
    relatedOwnedCount: related.count,
    relatedOwnedNames: related.names,
    displayInstruction: LIBRARY_DISPLAY_INSTRUCTION,
    ...(index.warning ? { warning: index.warning } : {})
  };

  if (!enabled || !index.scanned) {
    return { kept: items, libraryScan: summary };
  }

  const kept: T[] = [];
  for (const item of items) {
    const match = findOwnedMatch(index, item.title);
    if (match.matched && match.matchedOwned) {
      summary.excludedCount++;
      summary.excludedItems.push({
        title: item.title,
        matchedOwned: match.matchedOwned,
        ...(getUrl(item) ? { url: getUrl(item) } : {})
      });
    } else {
      kept.push(item);
    }
  }

  return { kept, libraryScan: summary };
}

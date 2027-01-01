import { existsSync, readdirSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

export const DEFAULT_ROYALTY_FREE_LIBRARY_DIR =
  process.env.ROYALTY_FREE_LIBRARY_DIR || "H:\\유튜브 곡 모음\\음악원본 저작권 X";

const CACHE_TTL_MS = 60 * 1000;
const MAX_LIBRARY_CACHE = 10;
const AUDIO_EXT_REGEX = /\.(mp3|wav|flac|m4a|ogg|opus|aac)$/i;
const CJK_KANA_HANGUL_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

const IGNORED_FOLDERS = new Set([
  "dova-syndrome",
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
  haystack: string;
}

export interface OwnedLibraryIndex {
  directory: string;
  scanned: boolean;
  ownedFoldersCount: number;
  ownedAudioCount: number;
  entries: OwnedEntry[];
  exactKeyMap: Map<string, OwnedEntry>;
  searchableEntries: Array<{ key: string; isCjk: boolean; entry: OwnedEntry }>;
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

function setBoundedLibraryCache(key: string, value: { scannedAt: number; index: OwnedLibraryIndex }) {
  if (libraryCache.has(key)) {
    libraryCache.delete(key);
  } else if (libraryCache.size >= MAX_LIBRARY_CACHE) {
    const oldest = libraryCache.keys().next().value;
    if (oldest !== undefined) libraryCache.delete(oldest);
  }
  libraryCache.set(key, value);
}

function stripNoiseAndNormalize(input: string): string {
  let s = input.normalize("NFKC");
  // 파이프 뒤 메타정보 제거 (예: "| NCS - Copyright Free Music")
  s = s.split(/\s*[|｜]\s*/)[0] || s;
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

function isValidKey(key: string): boolean {
  if (!key || STOPWORDS.has(key)) return false;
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

const WINDOWS_RESERVED_NAME_REGEX = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9]|lpt[1-9])(\.|$)/i;
const UNC_OR_DEVICE_PATH_REGEX = /^(\\\\|\/\/|\\[?]{2}\\)/;
const PATH_CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;
const MAX_SCAN_DEPTH = 16;
const MAX_WALK_ENTRIES = 200000;

function isUnsafeLibraryDir(dir: string): boolean {
  if (!dir || PATH_CONTROL_CHAR_REGEX.test(dir) || UNC_OR_DEVICE_PATH_REGEX.test(dir)) {
    return true;
  }
  const segments = dir.split(/[\\/]+/).filter(Boolean);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (i === 0 && /^[a-z]:$/i.test(seg)) continue;
    if (seg.includes(":")) return true;
    const stripped = seg.replace(/[. ]+$/, "");
    if (!stripped || stripped === "..") return true;
    if (WINDOWS_RESERVED_NAME_REGEX.test(stripped)) return true;
  }
  return false;
}

export function scanOwnedLibrary(customDir?: string): OwnedLibraryIndex {
  const dir = (customDir && customDir.trim()) || DEFAULT_ROYALTY_FREE_LIBRARY_DIR;
  const emptyIndex: OwnedLibraryIndex = {
    directory: dir,
    scanned: false,
    ownedFoldersCount: 0,
    ownedAudioCount: 0,
    entries: [],
    exactKeyMap: new Map(),
    searchableEntries: []
  };

  if (isUnsafeLibraryDir(dir)) {
    emptyIndex.warning = "로컬 음원 폴더 경로가 안전 검사에서 차단되었습니다.";
    return emptyIndex;
  }

  const cacheKey = resolve(dir).normalize("NFC").replace(/[\\/]+$/, "").toLowerCase();
  const cached = libraryCache.get(cacheKey);
  if (cached && Date.now() - cached.scannedAt < CACHE_TTL_MS) {
    return cached.index;
  }

  const index: OwnedLibraryIndex = emptyIndex;

  if (!existsSync(dir)) {
    index.warning = "로컬 음원 폴더를 찾지 못해 보유 곡을 제외하지 못했습니다.";
    setBoundedLibraryCache(cacheKey, { scannedAt: Date.now(), index });
    return index;
  }

  index.scanned = true;
  let visitedCount = 0;
  let truncated = false;

  const walk = (currentDir: string, depth: number) => {
    if (depth > MAX_SCAN_DEPTH || visitedCount >= MAX_WALK_ENTRIES) {
      truncated = true;
      return;
    }
    let dirents;
    try {
      dirents = readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const d of dirents) {
      if (d.isSymbolicLink()) continue;
      if (visitedCount >= MAX_WALK_ENTRIES) {
        truncated = true;
        return;
      }
      visitedCount++;
      const fullPath = join(currentDir, d.name);
      const relPath = relative(dir, fullPath);
      if (d.isDirectory()) {
        index.ownedFoldersCount++;
        if (depth >= 2) {
          const compactFolder = toCompactKey(d.name);
          if (!IGNORED_FOLDERS.has(compactFolder) && !IGNORED_FOLDERS.has(d.name.toLowerCase())) {
            const keys = extractComparableKeys(d.name);
            if (keys.length > 0) {
              index.entries.push({
                rawName: d.name,
                relativePath: relPath,
                kind: "folder",
                keys,
                haystack: relPath.normalize("NFKC").toLowerCase()
              });
            }
          }
        }
        walk(fullPath, depth + 1);
      } else if (d.isFile() && AUDIO_EXT_REGEX.test(d.name)) {
        index.ownedAudioCount++;
        const base = basename(d.name, extname(d.name));
        const keys = extractComparableKeys(base);
        if (keys.length > 0) {
          index.entries.push({
            rawName: base,
            relativePath: relPath,
            kind: "file",
            keys,
            haystack: `${relPath} ${base}`.normalize("NFKC").toLowerCase()
          });
        }
      }
    }
  };

  walk(dir, 1);

  if (truncated) {
    index.warning = `로컬 음원 폴더 스캔이 안전 상한(깊이 ${MAX_SCAN_DEPTH}, 항목 ${MAX_WALK_ENTRIES})에 도달해 일부만 확인했습니다.`;
  }

  for (const entry of index.entries) {
    for (const k of entry.keys) {
      if (!index.exactKeyMap.has(k)) {
        index.exactKeyMap.set(k, entry);
      }
      index.searchableEntries.push({
        key: k,
        isCjk: CJK_KANA_HANGUL_REGEX.test(k),
        entry
      });
    }
  }

  setBoundedLibraryCache(cacheKey, { scannedAt: Date.now(), index });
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
    if (terms.some(term => entry.haystack.includes(term))) {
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
  const index = options.preScannedIndex ?? scanOwnedLibrary(options.libraryDir);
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

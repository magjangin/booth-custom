// booth-music-finder·japan-vocal-bgm·western-royalty-free 세 레포가 같은 파일을 쓴다. 고치면 세 곳에 모두 복사한다.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildLibraryIndex,
  extractComparableKeys,
  filterOwnedItems,
  findOwnedMatch,
  findRelatedOwnedEntries,
  scanOwnedLibrary,
  validateLibraryDir,
  walkLibrary
} from "../dist/localLibrary.js";

function withLibrary(files, run) {
  const dir = mkdtempSync(join(tmpdir(), "owned-"));
  try {
    for (const file of files) {
      mkdirSync(join(dir, file, ".."), { recursive: true });
      writeFileSync(join(dir, file), "");
    }
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("맥에서 풀어 쓴 이름(NFD)으로 저장된 곡도 검색어로 찾는다", () => {
  for (const [name, query] of [["東方ガラクタ舞曲", "ガラクタ"], ["Café Résumé Theme", "Résumé"]]) {
    withLibrary([`${name.normalize("NFD")}.wav`], dir => {
      const index = scanOwnedLibrary(dir);
      assert.equal(index.ownedAudioCount, 1);
      assert.equal(findRelatedOwnedEntries(index, query).count, 1);
      assert.equal(findRelatedOwnedEntries(index, query.normalize("NFD")).count, 1);
    });
  }
});

test("보유 곡 폴더가 없으면 경고를 남긴다", () => {
  const missing = scanOwnedLibrary(join(tmpdir(), "없는-폴더-owned-library"));
  assert.equal(missing.scanned, false);
  assert.match(missing.warning, /찾지 못해/);
});

test("앨범 폴더와 음원 파일만 세고, 분류용 폴더 이름은 곡으로 보지 않는다", () => {
  withLibrary(["동방/BGM/하늘의 정원사들.mp3", "동방/달빛 연주회 앨범/메모.txt"], dir => {
    const index = scanOwnedLibrary(dir);
    assert.equal(index.warning, undefined);
    assert.equal(index.ownedFoldersCount, 3);
    assert.equal(index.ownedAudioCount, 1);
    assert.deepEqual(index.entries.map(e => e.rawName).sort(), ["달빛 연주회 앨범", "하늘의 정원사들"]);
    assert.equal(findOwnedMatch(index, "「하늘의 정원사들」").matched, true);
  });
});

test("읽지 못한 폴더가 있으면 다 확인했다고 하지 않는다", () => {
  withLibrary(["가/하늘의 정원사들.mp3", "나/달빛 연주회.mp3"], dir => {
    const walked = walkLibrary(dir, current => {
      if (current.endsWith("나")) throw new Error("EPERM");
      return readdirSync(current, { withFileTypes: true });
    });
    const index = buildLibraryIndex(dir, walked);
    assert.equal(index.ownedAudioCount, 1);
    assert.match(index.warning, /1곳을 읽지 못해/);
  });
});

test("위험한 폴더 경로는 읽지 않고 경고를 남긴다", () => {
  const blocked = [
    "\\\\evil\\share\\music", "  \\\\evil\\share\\music", "//server/share/music",
    "\\\\?\\C:\\music", "\\??\\C:\\temp", "\\\\.\\CON",
    "CON", "CON ", "CONIN$", "CONOUT$", "COM1   ", "H:\\CON", "H:\\music\\NUL", "C:\\tmp\\NUL.txt", "C:\\tmp\\NUL .txt", "H:\\music\\COM1.txt", "H:\\music\\LPT9 ",
    "C:\\..\\x", "H:\\music\\..\\secret", "H:\\music\\trailingdot.", "H:\\music\\trailingspace ", "H:\\music\\file:stream", "C:\\tmp\\CON:stream", "H:\\music\0bad"
  ];
  for (const dir of blocked) {
    assert.equal(validateLibraryDir(dir).valid, false, JSON.stringify(dir));
    const index = scanOwnedLibrary(dir);
    assert.equal(index.scanned, false, JSON.stringify(dir));
    assert.match(index.warning, /차단/, JSON.stringify(dir));
  }
  for (const dir of ["", "   "]) assert.equal(validateLibraryDir(dir).valid, false);
  for (const dir of ["H:\\유튜브 곡 모음\\음악원본 저작권 X", "C:\\music\\my.album"]) assert.equal(validateLibraryDir(dir).valid, true, dir);
});

test("개수 제한이 숫자가 아니거나 음수여도 안전하다", () => {
  withLibrary(["lofi beat tape.mp3"], dir => {
    const index = scanOwnedLibrary(dir);
    assert.equal(findRelatedOwnedEntries(index, "lofi", Number.NaN).names.length, 1);
    assert.equal(findRelatedOwnedEntries(index, "lofi", Number.POSITIVE_INFINITY).names.length, 1);
    assert.equal(findRelatedOwnedEntries(index, "lofi", -5).names.length, 0);
  });
});

test("excludeOwned가 false면 위험하거나 없는 경로도 스캔하지 않는다", () => {
  const blocked = filterOwnedItems(
    [{ title: "sample track", url: "https://example.com/1" }],
    item => item.url,
    { excludeOwned: false, libraryDir: "\\\\server\\share\\blocked" }
  );
  assert.equal(blocked.libraryScan.enabled, false);
  assert.equal(blocked.libraryScan.scanned, false);
  assert.equal(blocked.libraryScan.warning, undefined);
  assert.equal(blocked.kept.length, 1);
});

test("흔한 말뿐인 이름이 겹친다고 보유 곡으로 보지 않는다", () => {
  const owned = ["【フリーBGM_歌つき】 Umbrella_Mai 【Synthesizer V】", "本当の曲名"];
  const index = buildLibraryIndex("x", {
    folders: 0, audioFiles: 2, truncated: false, unreadable: 0,
    entries: owned.map(name => ({ rawName: name, relativePath: name, kind: "file", keys: extractComparableKeys(name) }))
  });
  assert.equal(findOwnedMatch(index, "フリーBGM｜無料・商用利用OKの音楽素材｜こんとどぅふぇ").matched, false);
  assert.equal(findOwnedMatch(index, "フリーBGM 歌つき").matched, false);
  assert.equal(findOwnedMatch(index, "Umbrella_Mai").matched, true);
  // 앞 조각이 분류뿐이면 뒤 조각이 곡 이름이다
  assert.equal(findOwnedMatch(index, "フリーBGM｜本当の曲名").matchedOwned, "本当の曲名");
  assert.deepEqual(extractComparableKeys("Free Vocal Music"), []);
});

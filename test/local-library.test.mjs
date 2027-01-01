import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findRelatedOwnedEntries, scanOwnedLibrary } from "../dist/localLibrary.js";

test("owned files whose names are decomposed (macOS) are still found by query", () => {
  const dir = mkdtempSync(join(tmpdir(), "owned-nfd-"));
  try {
    writeFileSync(join(dir, `${"東方ガラクタ舞曲".normalize("NFD")}.wav`), "");
    const index = scanOwnedLibrary(dir);
    assert.equal(index.ownedAudioCount, 1);
    assert.equal(findRelatedOwnedEntries(index, "ガラクタ").count, 1);
    assert.equal(findRelatedOwnedEntries(index, "ガラクタ".normalize("NFD")).count, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("보유 곡 폴더가 없으면 경고를 남긴다", () => {
  const missing = scanOwnedLibrary(join(tmpdir(), "없는-폴더-owned-library"));
  assert.equal(missing.scanned, false);
  assert.match(missing.warning, /찾지 못해/);
});

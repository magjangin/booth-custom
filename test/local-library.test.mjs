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

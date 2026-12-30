import assert from "node:assert/strict";
import test from "node:test";
import { loadHtml } from "../dist/html.js";

const nested = depth => "<div>".repeat(depth) + "곡" + "</div>".repeat(depth) + "<p>끝</p>";

test("보통 화면은 그대로 읽고, 비정상적으로 깊은 화면은 바로 거절한다", () => {
  assert.equal(loadHtml(nested(900))("p").text(), "끝");
  assert.equal(loadHtml("")("p").length, 0);
  assert.equal(loadHtml("<p>1</p>".repeat(5000))("p").length, 5000);
  assert.throws(() => loadHtml(nested(100000)), /깊게 중첩/);
});

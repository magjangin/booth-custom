import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";
import { searchBoothMusicWithMeta } from "../dist/booth.js";

const reply = (html, status = 200) => {
  axios.defaults.adapter = async config => ({ data: html, status, statusText: "", headers: { "content-type": "text/html" }, config });
};
const search = keyword => searchBoothMusicWithMeta(keyword, 500, "popular", 5, true, true, false);
const CARD = `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/1">初音ミク ボーカル曲</a></div>¥ 500</div>`;

test("0건이라고 적힌 화면만 결과 없음으로 받아들인다", async () => {
  reply("<html><body>条件に一致する商品は見つかりませんでした</body></html>");
  const none = await search("없는 곡");
  assert.equal(none.error, undefined);
  assert.equal(none.items.length, 0);
});

test("점검·확인 화면은 결과 없음이 아니라 실패로 알리고, 다음 검색에서 다시 묻는다", async () => {
  reply("<html><body>ただいまメンテナンス中です</body></html>");
  const blocked = await search("점검 중");
  assert.match(blocked.error, /다른 화면/);
  reply(`<html><body>${CARD}</body></html>`);
  const again = await search("점검 중");
  assert.equal(again.items.length, 1);
  assert.equal(again.cached, false);
});

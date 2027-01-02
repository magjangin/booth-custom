import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";
import { inspectBoothItem, isOffVocalOnlyTitle, searchBoothMusicWithMeta } from "../dist/booth.js";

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

test("비허용 shopUrl과 thumbnailUrl은 제거하고 규약 혼재 시 더 엄격한 조건을 우선한다", async () => {
  const spoofedCard = `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/2">初音ミク ボーカル曲 2</a></div><img src="javascript:alert(1)"><a href="https://evil.example/?x=.booth.pm">Evil</a>¥ 500</div>`;
  const protoRelCard = `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/3">初音ミク ボーカル曲 3</a></div><img data-original="//booth.pximg.net/test.jpg">¥ 500</div>`;
  reply(`<html><body>${spoofedCard}${protoRelCard}</body></html>`);
  const res = await search("shopUrl 검증");
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].shopUrl, "");
  assert.equal(res.items[0].thumbnailUrl, "");
  assert.equal(res.items[1].thumbnailUrl, "https://booth.pximg.net/test.jpg");

  axios.defaults.adapter = async config => ({
    data: {
      name: "Test Vocal",
      price: "500 JPY",
      shop: { name: "Test Shop" },
      variations: [{ type: "digital", name: "DL", price: 500 }],
      description: "商用不可 / 収益化不可 / クレジット表記必須（一部任意）"
    },
    status: 200,
    statusText: "",
    headers: { "content-type": "application/json" },
    config
  });
  const detail = await inspectBoothItem("https://booth.pm/ja/items/99999");
  assert.equal(detail.commercialUse, "Prohibited");
  assert.equal(detail.streamingUse, "Prohibited");
  assert.equal(detail.creditRequirement, "Required");
});

test("500円·¥, 가격을 무료(0엔)나 NaN으로 오인하지 않고 0円·無料만 무료로 판정한다", async () => {
  const cards = [
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/10">初音ミク ボーカル曲A</a></div>500円</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/11">初音ミク ボーカル曲B</a></div>¥,</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/12">初音ミク ボーカル曲C</a></div>0円</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/13">初音ミク ボーカル曲D</a></div>無料配布</div>`
  ].join("");
  reply(`<html><body>${cards}</body></html>`);
  const res = await search("가격 경계 검증");
  assert.equal(res.items.length, 4);
  const byId = Object.fromEntries(res.items.map(it => [it.id, it]));
  assert.equal(byId["10"].isFree, false);
  assert.equal(byId["10"].numericPrice, -1);
  assert.equal(byId["11"].isFree, false);
  assert.equal(byId["11"].numericPrice, -1);
  assert.equal(byId["12"].isFree, true);
  assert.equal(byId["12"].numericPrice, 0);
  assert.equal(byId["13"].isFree, true);
  assert.equal(byId["13"].numericPrice, 0);
});

test("잘못된 data-original 썸네일은 img[src]로 폴백하고 멀티라인 BGM素材 본문을 Instrumental로 판정한다", async () => {
  const card = `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/20">初音ミク ボーカル曲E</a></div><div data-original="javascript:alert(1)"></div><img src="https://booth.pximg.net/fallback.jpg">¥ 500</div>`;
  reply(`<html><body>${card}</body></html>`);
  const res = await search("썸네일 폴백 검증");
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].thumbnailUrl, "https://booth.pximg.net/fallback.jpg");

  axios.defaults.adapter = async config => ({
    data: {
      name: "Night Loop Pack",
      price: "300 JPY",
      shop: { name: "Loop Shop" },
      variations: [{ type: "digital", name: "DL", price: 300 }],
      description: "収録内容\nゲーム・配信向けBGM素材です。\nWAV形式で収録。"
    },
    status: 200,
    statusText: "",
    headers: { "content-type": "application/json" },
    config
  });
  const detail = await inspectBoothItem("https://booth.pm/ja/items/88888");
  assert.equal(detail.vocalType, "Instrumental");
  assert.equal(detail.isVocal, false);
  assert.deepEqual(detail.audioFormats, ["WAV"]);
});

test("EP·Vo 단어 경계로 영단어 오탐을 막고 전각 괄호 오프보컬 전용 제목을 거른다", async () => {
  assert.equal(isOffVocalOnlyTitle("星屑（オフボーカル）"), true);
  assert.equal(isOffVocalOnlyTitle("夜空（Off Vocal）"), true);
  assert.equal(isOffVocalOnlyTitle("［Off Vocal］星屑"), true);
  assert.equal(isOffVocalOnlyTitle("星屑（オフボーカル付）"), false);

  const cards = [
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/30">Deep Sleep Ambient</a></div>¥ 300</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/31">BGM素材集 Vol.1</a></div>¥ 300</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/32">Night Mini EP</a></div>¥ 500</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/33">星屑（オフボーカル）</a></div>¥ 300</div>`,
    `<div class="item-card__wrap"><div class="item-card__title"><a href="https://booth.pm/ja/items/34">Cred Track</a></div><img src="https://user:pass@booth.pximg.net/secret.jpg">¥ 300</div>`
  ].join("");
  reply(`<html><body>${cards}</body></html>`);
  const res = await search("경계 및 전각 검증");
  const byId = Object.fromEntries(res.items.map(it => [it.id, it]));
  assert.equal(byId["30"].vocalType, "Unknown");
  assert.equal(byId["30"].isVocal, false);
  assert.equal(byId["31"], undefined);
  assert.equal(byId["32"].vocalType, "Human");
  assert.equal(byId["32"].isVocal, true);
  assert.equal(byId["33"], undefined);
  assert.equal(byId["34"].thumbnailUrl, "");

  axios.defaults.adapter = async config => {
    if (String(config.url).endsWith(".json")) {
      return { data: {}, status: 200, statusText: "", headers: { "content-type": "application/json" }, config };
    }
    return { data: "<html><body><div>maintenance</div></body></html>", status: 200, statusText: "", headers: { "content-type": "text/html" }, config };
  };
  const emptyFallback = await inspectBoothItem("https://booth.pm/ja/items/77777");
  assert.match(emptyFallback.error, /다른 화면/);
});

import * as cheerio from "cheerio";

const MAX_DEPTH = 1000;

/**
 * cheerio.load와 같지만, 태그가 비정상적으로 깊게 중첩된 화면은 거절한다.
 * cheerio 1.2.0이 쓰는 domutils 3은 그런 화면에서 글자를 뽑다 스택이 넘치고 선택자마다 수십 초가 걸린다
 * (GHSA-f3vc-4w2g-4762 등). 고쳐진 domutils 4는 cheerio가 아직 받지 못한다. 브라우저도 512겹까지만 만든다.
 */
export function loadHtml(html: string): cheerio.CheerioAPI {
  const $ = cheerio.load(html);
  let node: any = $.root()[0];
  let depth = 0;
  while (node) {
    if (node.children?.length) {
      if (++depth > MAX_DEPTH) {
        throw new Error("화면의 태그가 비정상적으로 깊게 중첩돼 있어 읽지 않았습니다.");
      }
      node = node.children[0];
      continue;
    }
    while (node && !node.next) {
      node = node.parent;
      depth--;
    }
    node = node?.next;
  }
  return $;
}

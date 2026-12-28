// tsc 가 만든 dist/index.js 를 의존성까지 묶은 파일 하나로 바꾼다.
//
// 이 서버는 켤 때마다 node_modules 의 작은 파일 740여 개를 읽었다. 캐시가 있으면 0.6초지만,
// 느린 하드 디스크에서 처음 켜면 40초가 걸려 클라이언트의 연결 제한 시간(30초)을 넘겼다.
// dist 의 나머지 파일(inspect.js 등)은 시험이 쓰므로 그대로 둔다.
import { build } from "esbuild";

const entry = "dist/index.js";
await build({
  entryPoints: [entry],
  outfile: entry,
  allowOverwrite: true,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  legalComments: "inline",
  // 묶인 CommonJS 의존성이 부르는 require("http") 같은 내장 모듈용
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});

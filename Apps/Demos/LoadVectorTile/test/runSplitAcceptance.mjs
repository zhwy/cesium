import assert from "node:assert/strict";
import console from "node:console";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import process from "node:process";
import { URL } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const symbolMode = process.argv.includes("--symbol");
const testPath = symbolMode
  ? "/Apps/Demos/LoadVectorTile/test/symbolPaintAcceptance.js"
  : "/Apps/Demos/LoadVectorTile/test/splitAcceptance.js";
const options = { bundle: true, format: "esm", write: false };
const [client, worker] = await Promise.all([
  build({
    ...options,
    entryPoints: [testPath.slice(1)],
  }),
  build({
    ...options,
    entryPoints: [
      "Apps/Demos/LoadVectorTile/src/createDecodeVectorTileTask.js",
    ],
    plugins: [
      {
        name: "decoded-tile-fixture",
        setup(build) {
          build.onResolve({ filter: /^\.\/decodeVectorTile\.js$/ }, () => ({
            path: "fixture",
            namespace: "decoded-tile-fixture",
          }));
          build.onLoad(
            { filter: /.*/, namespace: "decoded-tile-fixture" },
            () => ({
              contents: `export default function (payload) {
              return JSON.parse(new TextDecoder().decode(payload), (key, value) => {
                if (!Array.isArray(value)) return value;
                if (key === "positions") return new Float64Array(value);
                if (/Offsets$/.test(key) || key === "offsets" || key === "featureIndices") {
                  return new Uint32Array(value);
                }
                return value;
              });
            }`,
            }),
          );
        },
      },
    ],
  }),
]);

function fixture(kind, positions) {
  return {
    featureCount: 1,
    positionCount: positions.length / 2,
    features: [{ id: 7, sourceFeatureIndex: 0, properties: { name: kind } }],
    points: { positions: [], featureIndices: [] },
    lines:
      kind === "line"
        ? { positions, offsets: [0, 2], featureIndices: [0] }
        : { positions: [], offsets: [0], featureIndices: [] },
    polygons:
      kind === "polygon"
        ? {
            positions,
            ringOffsets: [0, 5],
            polygonOffsets: [0, 1],
            featureIndices: [0],
          }
        : {
            positions: [],
            ringOffsets: [0],
            polygonOffsets: [0],
            featureIndices: [],
          },
  };
}

const tile = JSON.stringify({
  layers: {
    poi: {
      ...fixture(
        "polygon",
        [
          -0.003, -0.003, 0.003, -0.003, 0.003, 0.003, -0.003, 0.003, -0.003,
          -0.003,
        ],
      ),
      featureCount: 2,
      features: [
        { id: 7, sourceFeatureIndex: 0, properties: { name: "Area" } },
        { id: 8, sourceFeatureIndex: 1, properties: { name: "Point" } },
      ],
      points: { positions: [0, 0], featureIndices: [1] },
    },
    area: fixture(
      "polygon",
      [-0.04, -0.006, 0.04, -0.006, 0.04, 0.006, -0.04, 0.006, -0.04, -0.006],
    ),
    ordinaryLine: fixture("line", [-0.04, 0.008, 0.04, 0.008]),
    packedLine: fixture("line", [-0.04, 0.012, 0.04, 0.012]),
    bufferLine: fixture("line", [-0.04, -0.01, 0.04, -0.01]),
  },
});
const tileRequests = [];
let releaseIcon;
const transferTest = await readFile(
  "packages/engine/Source/Workers/transferTypedArrayTest.js",
);
const assets = new Map(
  await Promise.all(
    [
      ["/Assets/IAU2006_XYS/IAU2006_XYS_18.json", "application/json"],
      ["/Assets/Images/ion-credit.png", "image/png"],
    ].map(async ([path, contentType]) => [
      path,
      { contentType, bytes: await readFile(`packages/engine/Source${path}`) },
    ]),
  ),
);
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/") {
    response.setHeader("Content-Type", "text/html");
    response.end(
      '<!doctype html><title>Split acceptance</title><canvas id="scene"></canvas>',
    );
  } else if (path === testPath) {
    response.setHeader("Content-Type", "text/javascript");
    response.end(client.outputFiles[0].contents);
  } else if (path === "/Build/LoadVectorTile/createDecodeVectorTileTask.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(worker.outputFiles[0].contents);
  } else if (path === "/Workers/transferTypedArrayTest.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(transferTest);
  } else if (assets.has(path)) {
    const { contentType, bytes } = assets.get(path);
    response.setHeader("Content-Type", contentType);
    response.end(bytes);
  } else if (path.startsWith("/tile/")) {
    tileRequests.push(path);
    response.setHeader("Content-Type", "application/octet-stream");
    response.end(tile);
  } else if (path === "/symbol-icon.svg") {
    releaseIcon = () => {
      response.setHeader("Content-Type", "image/svg+xml");
      response.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#00ff00"/></svg>',
      );
      releaseIcon = undefined;
    };
  } else if (path === "/release-symbol-image") {
    releaseIcon?.();
    response.end();
  } else {
    response.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (!response.ok() && !response.url().endsWith("/favicon.ico")) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const result = await page.evaluate(async (testPath) => {
    globalThis.CESIUM_BASE_URL = "/";
    const { run } = await import(testPath);
    return run();
  }, testPath);
  assert.deepEqual(errors, []);
  assert.equal(
    tileRequests.length,
    symbolMode ? 1 : 3,
    tileRequests.join(", "),
  );
  console.log(
    JSON.stringify(
      { chromium: browser.version(), ...result, tileRequests },
      null,
      2,
    ),
  );
} catch (error) {
  console.error({ tileRequests });
  throw error;
} finally {
  await browser?.close();
  server.close();
}

/**
 * Unit tests for VectorTileStyleUtils.js
 *
 * Run with:
 *   node Apps/Demos/LoadVectorTile/src_test/VectorTileStyle.test.js
 */
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import VectorTileStyleUtils from "../src/VectorTileStyleUtils.js";

{
  const layer = {
    id: "poi",
    type: "symbol",
    source: "places",
    sourceLayer: "poi",
  };
  const normalize = (options) =>
    VectorTileStyleUtils.normalizeStyleDocument({
      sources: { places: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
      layers: [{ ...layer, ...options }],
    }).layers[0];
  assert.equal(normalize({}).splitDirection, "none");
  assert.throws(
    () => normalize({ splitDirection: ["get", "side"] }),
    /poi.*splitDirection/,
  );
}

{
  const doc = readFileSync(new URL("../STYLE.md", import.meta.url), "utf8");
  const example = doc
    .split("### 按图层左右分屏")[1]
    .split("```json")[1]
    .split("```")[0];
  const style = VectorTileStyleUtils.normalizeStyleDocument({
    sources: { places: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: JSON.parse(example),
  });
  assert.deepEqual(
    style.layers.map((l) => l.splitDirection),
    ["left", "right", "none"],
  );
}

const CESIUM_STYLE_IMPLEMENTATION_TERMS =
  VectorTileStyleUtils.CESIUM_STYLE_IMPLEMENTATION_TERMS;

{
  const style = VectorTileStyleUtils.normalizeStyleDocument({
    sources: {
      org: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
        minimumLevel: 0,
        maximumLevel: 10,
      },
    },
    layers: [
      {
        id: "org-fill",
        type: "fill",
        source: "org",
        sourceLayer: "res_org_gr",
        paint: {
          "fill-color": "#00ff0044",
        },
      },
      {
        id: "org-line",
        type: "line",
        source: "org",
        sourceLayer: "res_org_gr",
        paint: {
          "line-color": "#ffffffaa",
          "line-width": 2,
        },
      },
    ],
  });

  assert.equal(style.version, 1);
  assert.equal(style.sources.org.type, "vector");
  assert.equal(style.layers.length, 2);
  assert.equal(style.layers[0].terrain.clampToGround, false);
  assert.equal(style.layers[0].terrain.heightOffset, 0.0);
  assert.equal(style.layers[0].visibility, true);
  console.log("✓ normalize valid style document");
}

{
  const style = VectorTileStyleUtils.normalizeStyleDocument({
    sources: {
      org: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
        promoteId: { roads: "road_id", parcels: "parcel_id" },
      },
    },
    layers: [
      {
        id: "roads-line",
        type: "line",
        source: "org",
        sourceLayer: "roads",
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            "#00ffffff",
            "#336699ff",
          ],
        },
      },
    ],
  });

  assert.deepEqual(style.sources.org.promoteId, {
    roads: "road_id",
    parcels: "parcel_id",
  });
  console.log("✓ normalize source promoteId mappings and legal state colors");
}

{
  assert.throws(
    () =>
      VectorTileStyleUtils.normalizeStyleDocument({
        sources: {
          org: { type: "vector", url: "https://example.com/{z}/{x}/{y}.pbf" },
        },
        layers: [
          {
            id: "bad-width",
            type: "line",
            source: "org",
            sourceLayer: "roads",
            paint: {
              "line-width": ["case", ["feature-state", "hover"], 4, 2],
            },
          },
        ],
      }),
    /bad-width.*paint.line-width.*feature-state/,
  );
  assert.throws(
    () =>
      VectorTileStyleUtils.normalizeStyleDocument({
        sources: {
          org: { type: "vector", url: "https://example.com/{z}/{x}/{y}.pbf" },
        },
        layers: [
          {
            id: "bad-filter",
            type: "fill",
            source: "org",
            sourceLayer: "land",
            filter: ["boolean", ["feature-state", "selected"], false],
          },
        ],
      }),
    /bad-filter.*filter.*feature-state/,
  );
  console.log("✓ reject feature-state outside supported color fields");
}

{
  const style = VectorTileStyleUtils.normalizeStyleDocument({
    sources: {
      org: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [
      {
        id: "org-circle",
        type: "circle",
        source: "org",
        sourceLayer: "places",
        paint: {
          "circle-radius": 6,
        },
      },
    ],
  });

  assert.equal(style.layers.length, 1);
  assert.equal(style.layers[0].type, "circle");
  assert.equal(style.layers[0].paint["circle-radius"], 6);
  console.log("✓ normalize circle layer style documents");
}

{
  const style = VectorTileStyleUtils.normalizeStyleDocument({
    sources: {
      org: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [
      {
        id: "layout-hidden",
        type: "fill",
        source: "org",
        sourceLayer: "res_org_gr",
        layout: {
          visibility: "none",
        },
      },
      {
        id: "layout-visible",
        type: "fill",
        source: "org",
        sourceLayer: "res_org_gr",
        layout: {
          visibility: "visible",
        },
      },
      {
        id: "top-wins",
        type: "fill",
        source: "org",
        sourceLayer: "res_org_gr",
        visibility: true,
        layout: {
          visibility: "none",
        },
      },
    ],
  });

  assert.equal(style.layers[0].visibility, false);
  assert.equal(style.layers[1].visibility, true);
  assert.equal(style.layers[2].visibility, true);
  console.log("✓ normalize layout visibility values");
}

{
  assert.throws(
    () =>
      VectorTileStyleUtils.normalizeStyleDocument({
        sources: {
          org: { type: "vector", url: "https://example.com/{z}/{x}/{y}.pbf" },
        },
        layers: [
          {
            id: "duplicate",
            type: "fill",
            source: "org",
            sourceLayer: "res_org_gr",
          },
          {
            id: "duplicate",
            type: "line",
            source: "org",
            sourceLayer: "res_org_gr",
          },
        ],
      }),
    /must be unique/,
  );
  console.log("✓ reject duplicate layer id");
}

{
  assert.throws(
    () =>
      VectorTileStyleUtils.normalizeStyleDocument({
        sources: {
          org: { type: "vector", url: "https://example.com/{z}/{x}/{y}.pbf" },
        },
        layers: [
          {
            id: "missing-source",
            type: "fill",
            source: "missing",
            sourceLayer: "res_org_gr",
          },
        ],
      }),
    /references missing source/,
  );
  console.log("✓ reject missing source");
}

{
  assert.throws(
    () =>
      VectorTileStyleUtils.normalizeStyleDocument({
        sources: {
          org: { type: "vector", url: "https://example.com/{z}/{x}/{y}.pbf" },
        },
        layers: [
          {
            id: "missing-circle-source",
            type: "circle",
            source: "missing",
            sourceLayer: "places",
          },
        ],
      }),
    /references missing source/,
  );
  console.log("✓ reject missing source for circle layer");
}

{
  const style = VectorTileStyleUtils.normalizeStyleDocument({
    sources: {
      org: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [
      {
        id: "org-symbol-default",
        type: "symbol",
        source: "org",
        sourceLayer: "res_org_gr",
        layout: {
          "text-field": ["get", "name"],
        },
      },
      {
        id: "org-symbol-polygon",
        type: "symbol",
        source: "org",
        sourceLayer: "res_org_gr",
        layout: {
          "symbol-placement": "polygon-center",
          "text-field": ["get", "name"],
        },
      },
      {
        id: "org-symbol-invalid",
        type: "symbol",
        source: "org",
        sourceLayer: "res_org_gr",
        layout: {
          "symbol-placement": "polygon-visual-center",
          "text-field": ["get", "name"],
        },
      },
    ],
  });

  assert.equal(style.layers[0].layout["symbol-placement"], "point");
  assert.equal(style.layers[1].layout["symbol-placement"], "polygon-center");
  assert.equal(style.layers[2].layout["symbol-placement"], "point");
  console.log("✓ normalize symbol-placement values with default point");
}

{
  assert.deepEqual(CESIUM_STYLE_IMPLEMENTATION_TERMS, [
    "VectorTileProvider",
    "VectorTileStyleRule",
    "VectorTilePrimitiveBucket",
    "VectorTileSymbolBucket",
    "VectorTileCircleBucket",
  ]);
  console.log("✓ Cesium-oriented implementation terms");
}

console.log("\nAll tests passed.");

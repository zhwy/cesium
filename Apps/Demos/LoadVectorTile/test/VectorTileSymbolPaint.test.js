import ImageryState from "../../../../packages/engine/Source/Scene/ImageryState.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import SharedPointCollections from "../src/SharedPointCollections.js";
import VectorTileGeometryPlacementUtils from "../src/VectorTileGeometryPlacementUtils.js";
import VectorTileLayer from "../src/VectorTileLayer.js";
import VectorTileLayerManager from "../src/VectorTileLayerManager.js";
import VectorTilePropertyProjectionUtils from "../src/VectorTilePropertyProjectionUtils.js";
import VectorTileStyleUtils from "../src/VectorTileStyleUtils.js";
import VectorTileSymbolBucket from "../src/VectorTileSymbolBucket.js";

const rule = {
  id: "poi",
  type: "symbol",
  source: "places",
  sourceLayer: "poi",
};
const normalize = (options) =>
  VectorTileStyleUtils.normalizeStyleDocument({
    sources: { places: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [{ ...rule, ...options }],
  });
let document = normalize({
  layout: {
    "symbol-placement": "polygon-center",
    "text-size": 16,
    "icon-size": 3,
  },
  paint: { "icon-size": 0, "text-field": ["get", "name"] },
});
assert.deepEqual(document.layers[0].layout, {
  "symbol-placement": "polygon-center",
  "icon-size": 0,
  "text-size": 16,
  "text-field": ["get", "name"],
});
assert.deepEqual(document.layers[0].paint, {});
assert.equal(
  VectorTileGeometryPlacementUtils.doesStyleRuleUseGeometryType(
    document.layers[0],
    3,
  ),
  true,
);
assert.deepEqual(
  VectorTileStyleUtils.normalizeStyleDocument(document),
  document,
);
assert.throws(
  () => normalize({ paint: { "text-distance-display-condition": [7, 7] } }),
  /poi.*text-distance-display-condition/,
);
assert.throws(
  () => normalize({ paint: { "icon-image-sub-region": [0, 0, 0, 5] } }),
  /poi.*icon-image-sub-region/,
);
assert.throws(
  () => normalize({ paint: { "text-opacity": 2 } }),
  /poi.*text-opacity/,
);
assert.deepEqual(
  VectorTilePropertyProjectionUtils.createVectorTilePropertyProjections(
    normalize({
      paint: { "text-distance-display-condition": ["get", "range"] },
    }),
  ).poi.properties,
  ["range"],
);

const updates = [];
const runtime = {
  getStyle: () => document,
  setStyleLayerAppearance(next) {
    updates.push("appearance");
    document = next;
  },
  setStyleLayerBucketRebuild(next) {
    updates.push("bucket");
    document = next;
  },
  setStyle(next) {
    updates.push("source");
    document = next;
  },
};
const manager = { _findLayerByStyleRuleId: () => runtime };
const patch = (style, merge) =>
  VectorTileLayerManager.prototype.setLayerStyle.call(
    manager,
    "poi",
    style,
    merge,
  );
patch({ layout: { "text-size": 20 } });
assert.equal(document.layers[0].layout["text-size"], 20);
patch({ layout: { "text-size": 20 } });
patch({ paint: { "icon-image": "new.png" } });
patch(
  { ...rule, layout: { "symbol-placement": "point", "text-size": 24 } },
  false,
);
assert.equal(document.layers[0].layout["text-size"], 24);
assert.deepEqual(updates, ["appearance", "bucket", "source"]);

manager._vectorTileLayers = { length: 1, get: () => runtime };
patch({ layout: { visibility: "visible" }, visibility: false });
assert.equal(document.layers[0].visibility, false);
patch({ layout: { visibility: "visible" } });
patch({ paint: { "text-size": 26, "icon-rotation": 1 } });
const publicStyle = VectorTileLayerManager.prototype.getStyle.call(manager);
const exported = VectorTileLayerManager.prototype.getLayerStyle.call(
  manager,
  "poi",
);
assert.deepEqual(publicStyle.layers[0], exported);
assert.equal(exported.visibility, undefined);
assert.equal(exported.layout.visibility, "visible");
assert.equal(exported.layout["text-size"], 26);
assert.equal(exported.layout["icon-rotation"], 1);
assert.deepEqual(normalize(exported), document);
patch({
  layout: { "icon-rotate": 90, "icon-size-in-meters": true, "text-size": 12 },
  paint: {
    "icon-rotation": 2,
    "icon-size-in-meters": false,
    "text-size": null,
  },
});
assert.equal(document.layers[0].layout["icon-rotation"], undefined);
assert.equal(document.layers[0].layout["icon-size-in-meters"], false);
assert.equal(document.layers[0].layout["text-size"], null);
patch({ paint: { "icon-rotation": 0.5 } });
assert.equal(document.layers[0].layout["icon-rotate"], undefined);
assert.ok(updates.slice(3).every((type) => type === "appearance"));
assert.throws(
  () => normalize({ layout: { "icon-rotate": "90" } }),
  /layout.icon-rotate/,
);

const previous = normalize({
  paint: {
    "icon-image": "icon.png",
    "icon-distance-display-condition": [0, 600],
    "icon-size-in-meters": true,
    "icon-aligned-axis": [0, 1, 0],
    "icon-image-sub-region": [1, 2, 30, 40],
    "icon-color": "#ff000080",
    "icon-opacity": 0.5,
    "text-field": "Old",
    "text-font": "20px sans-serif",
    "text-scale": 2,
    "text-show-background": true,
    "text-opacity": 0.5,
    "text-distance-display-condition": ["get", "range"],
    "text-scale-by-distance": [0, 1, 100, 0],
    "text-eye-offset": [0, 1, 2],
  },
}).layers[0];
const bucket = new VectorTileSymbolBucket(previous);
bucket._featureTable = [{ properties: { angle: 90, range: [0, 200] } }];
bucket.build({ positions: [10, 20], featureIndices: [0] }, 5);
const { billboards, labels } = bucket.pointDescriptors;
assert.equal(billboards[0].distanceDisplayCondition.far, 600);
assert.equal(billboards[0].imageSubRegion.height, 40);
assert.equal(billboards[0].alignedAxis.y, 1);
assert.equal(billboards[0].sizeInMeters, true);
assert.equal(billboards[0].color.alpha, 128 / 510);
assert.equal(labels[0].distanceDisplayCondition.far, 200);
assert.equal(labels[0].scaleByDistance.farValue, 0);
assert.equal(labels[0].eyeOffset.z, 2);
assert.equal(labels[0].backgroundColor.alpha, 0.4);
assert.equal(labels[0].scale, 2);
assert.equal(labels[0].font, "20px sans-serif");

const entries = [];
const picks = new Set();
const create = () => ({
  add(options) {
    const handle = { ...options, ready: true };
    entries.push(handle);
    return handle;
  },
  remove(handle) {
    entries.splice(entries.indexOf(handle), 1);
  },
});
const collections = new SharedPointCollections({
  createBillboardCollection: create,
  createLabelCollection: create,
  pickRegistry: {
    registerPoint(handle) {
      picks.add(handle);
    },
    unregister(handle) {
      picks.delete(handle);
    },
  },
});
collections.addTileEntries("tile", bucket.pointDescriptors, {});
const [icon, label] = entries;
const next = {
  ...previous,
  layout: {
    ...previous.layout,
    "icon-rotate": ["get", "angle"],
    "icon-size": 2,
    "text-offset": [1, 4],
    "text-size": 30,
    "icon-size-in-meters": false,
    "text-field": "New",
    "text-background-padding": [3, 5],
  },
  paint: {
    ...previous.paint,
    "icon-distance-display-condition": null,
    "text-halo-width": 2,
  },
};
const plan = VectorTileStyleUtils.createVectorTileStyleUpdatePlan(
  previous,
  next,
);
assert.equal(bucket.getStyleUpdateFallback(next, plan), undefined);
bucket.updatePointDescriptors(next, 1, plan);
collections.updateTileEntries(
  "tile",
  bucket.pointDescriptors,
  bucket.getPointUpdateProperties(plan),
);
assert.deepEqual(entries, [icon, label]);
assert.deepEqual([...picks], entries);
assert.equal(icon.distanceDisplayCondition, undefined);
assert.equal(icon.sizeInMeters, false);
assert.equal(icon.rotation, -Math.PI / 2);
assert.equal(icon.scale, 2);
assert.equal(label.pixelOffset.y, 4);
assert.equal(label.font, "20px sans-serif");
assert.equal(plan.type, "IN_PLACE_APPEARANCE");
assert.equal(label.text, "New");
assert.equal(label.outlineWidth, 2);
assert.equal(label.backgroundPadding.y, 5);
const removesText = { ...next, layout: { ...next.layout, "text-field": null } };
assert.equal(
  bucket.getStyleUpdateFallback(
    removesText,
    VectorTileStyleUtils.createVectorTileStyleUpdatePlan(next, removesText),
  ),
  "MISSING_BUCKET",
);

const swap = normalize({
  layout: { "text-field": ["get", "a"], "icon-image": "a.png" },
}).layers[0];
const swapped = normalize({
  layout: { ...swap.layout, "text-field": ["get", "b"] },
}).layers[0];
const pair = new VectorTileSymbolBucket(swap);
pair._featureTable = [
  { properties: { a: "A", b: "" } },
  { properties: { a: "", b: "B" } },
];
pair.build({ positions: [10, 20, 11, 21], featureIndices: [0, 1] }, 5);
const swapPlan = VectorTileStyleUtils.createVectorTileStyleUpdatePlan(
  swap,
  swapped,
);
assert.equal(pair.getStyleUpdateFallback(swapped, swapPlan), "MISSING_BUCKET");
const tile = { propertyProjections: { poi: { properties: ["a"] } } };
const layer = {
  _vectorTileCache: new Map([[0, tile]]),
  isCurrentContentRevision: () => true,
};
for (const task of ["decodeTask", "buildTask"]) {
  tile[task] = {};
  assert.equal(
    VectorTileLayer.prototype.refineStyleLayerUpdatePlan.call(
      layer,
      swapPlan,
      swapped,
    ).reason,
    "MISSING_PROPERTIES",
  );
  delete tile[task];
}
tile.state = ImageryState.READY;
assert.equal(
  VectorTileLayer.prototype.refineStyleLayerUpdatePlan.call(
    layer,
    { changedPaths: ["visibility"] },
    swapped,
  ).reason,
  "MISSING_BUCKET",
);
for (const [layout, expected] of [
  [{ "icon-rotate": 90 }, -Math.PI / 2],
  [{ "icon-rotation": 1 }, 1],
  [{ "icon-rotate": null }, 0],
]) {
  const rotated = { ...swap, layout: { ...swap.layout, ...layout } };
  pair.updatePointDescriptors(
    rotated,
    2,
    VectorTileStyleUtils.createVectorTileStyleUpdatePlan(swap, rotated),
  );
  assert.ok(
    pair.pointDescriptors.billboards.every(
      (point) => point.rotation === expected,
    ),
  );
}
const pending = collections.prepareTileEntries(bucket.pointDescriptors);
assert.equal(entries[2].show, false);
assert.deepEqual([...picks], [icon, label]);
entries[2].ready = false;
assert.equal(collections.getPreparedTileStatus(pending), "pending");
entries[2].loadError = new Error("image unavailable");
assert.equal(collections.getPreparedTileStatus(pending), "failed");
collections.removeTileEntries(pending);
assert.deepEqual(entries, [icon, label]);
const replacement = collections.prepareTileEntries(bucket.pointDescriptors);
assert.equal(collections.getPreparedTileStatus(replacement), "ready");
collections.removeTileEntries("tile");
collections.commitPreparedTileEntries(
  replacement,
  "tile",
  bucket.pointDescriptors,
  {},
);
assert.deepEqual([...picks], entries);
assert.ok(entries.every((entry) => entry.show));

// 有引用的候选瓦片可能未通过本帧 LOD 或 minzoom 筛选。
const fontRule = normalize({
  minzoom: 14,
  layout: { "text-field": "Plot", "text-font-family": "SimSong" },
}).layers[0];
const candidate = { cacheKey: "candidate", referenceCount: 1 };
const replacementBucket = new VectorTileSymbolBucket(fontRule, {
  vectorTile: candidate,
  featureTable: [{ properties: {} }],
});
replacementBucket.build({ positions: [10, 20], featureIndices: [0] }, 14);
assert.equal(replacementBucket.pointCount, 1);
const rebuild = { replacementBucket, revision: 0 };
candidate.bucketRebuilds = { poi: rebuild };
const runtimeLayer = Object.assign(Object.create(VectorTileLayer.prototype), {
  _scene: {},
  _sharedPointCollections: collections,
  _styleLayerStates: new Map([["poi", { rule: fontRule, revision: 0 }]]),
  isCurrentContentRevision: () => true,
});
const previousCount = entries.length;
assert.equal(
  runtimeLayer._commitStyleLayerBucketReplacement(candidate, "poi", rebuild),
  true,
);
assert.equal(entries.length, previousCount);
assert.equal(collections.hasTileEntries("candidate:poi"), false);
assert.equal(
  candidate.pointBuckets.poi.descriptors.labels[0].font,
  "16px SimSong",
);

tile.terminalReason = "EMPTY";
const fontPlan = {
  type: "IN_PLACE_APPEARANCE",
  changedPaths: ["layout.text-font-family"],
};
assert.equal(
  VectorTileLayer.prototype.refineStyleLayerUpdatePlan.call(
    layer,
    fontPlan,
    fontRule,
  ),
  fontPlan,
);

const examples = readFileSync(new URL("../STYLE.md", import.meta.url), "utf8");
assert.ok(examples.includes('"symbol-placement": "polygon-center"'));
assert.ok(examples.includes('"text-distance-display-condition": [0, 15000]'));
const pointExample = JSON.parse(
  examples
    .split("\n")
    .find((line) => line.includes('{"id":"names"'))
    .trim(),
);
assert.deepEqual(normalize(pointExample).layers[0].layout["text-field"], [
  "get",
  "name",
]);

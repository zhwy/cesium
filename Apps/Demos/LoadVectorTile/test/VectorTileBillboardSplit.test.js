import VectorTileLayerManager from "../src/VectorTileLayerManager.js";
import VectorTilePrimitiveBucket from "../src/VectorTilePrimitiveBucket.js";
import assert from "node:assert/strict";
import HeightReference from "../../../../packages/engine/Source/Scene/HeightReference.js";
import VectorTileCircleBucket from "../src/VectorTileCircleBucket.js";
import VectorTileSymbolBucket from "../src/VectorTileSymbolBucket.js";

{
  const manager = new VectorTileLayerManager({ diagnostics: true });
  const rule = {
    id: "poi",
    source: "places",
    sourceLayer: "poi",
    type: "circle",
    splitDirection: "left",
  };
  manager.setStyle({
    sources: { places: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [rule],
  });
  const layer = manager.vectorTileLayers.get(0);
  const tile = layer.getVectorTileFromCache(0, 0, 0);
  const tree = manager.quadtreePrimitive;
  const state = tree._getOrCreateLayerState(layer);
  const build = () =>
    new VectorTileCircleBucket(rule, {
      vectorTile: tile,
      featureTable: [{}],
    }).build({ positions: [0, 0], featureIndices: [0] }, 0);
  const old = build();
  const replacement = build();
  VectorTilePrimitiveBucket.storeVectorTileBucket(tile, old, rule);
  const revision = layer.contentRevision;
  const work = () => {
    const counts = manager.diagnostics.snapshot().counters;
    return [
      "pbfCacheMisses",
      "decodedFeatures",
      "primitiveBuckets",
      "styleBucketRebuilds",
      "styleSourceRebuilds",
    ].map((key) => counts[key] ?? 0);
  };
  const before = work();
  manager.setLayerStyle("poi", { splitDirection: "right" });
  assert.deepEqual(work(), before);
  manager.setLayerStyle("poi", { paint: { "circle-color": "lime" } });
  assert.equal(layer.contentRevision, revision);
  state.committedRenderSet.add(tile);
  for (const bucket of [old, replacement]) {
    if (bucket === replacement) {
      VectorTilePrimitiveBucket.storeVectorTileBucket(tile, bucket, rule);
    }

    tree._syncLayerPointCollections(layer, state, 0);
    const b = layer.sharedPointCollections.getPrimitives()[0].get(0);
    assert.equal(b.splitDirection, 1);
    assert.equal(
      bucket.pointDescriptors.billboards[0].image._vectorTileCircle.fillColor,
      "lime",
    );
  }
}

for (const type of ["circle", "icon", "mixed"]) {
  const Bucket =
    type === "circle" ? VectorTileCircleBucket : VectorTileSymbolBucket;
  const rule = {
    id: type,
    type: type === "circle" ? type : "symbol",
    sourceLayer: "poi",
    splitDirection: "left",
    paint: {},
    layout: {
      "icon-image": "https://example.com/a.png",
      "text-field": type === "mixed" ? ["get", "name"] : undefined,
    },
    terrain: { clampToGround: true },
  };
  const tile = { level: 4, pointBuckets: { [type]: {} } };
  const bucket = new Bucket(rule, {
    scene: {},
    vectorTile: tile,
    featureTable: [{ properties: { name: "A" } }, { properties: {} }],
    allowPicking: true,
  }).build({ positions: [1, 2, 3, 4], featureIndices: [0, 1] }, 4);
  const { billboards, labels } = bucket.pointDescriptors;
  assert.equal(labels.length, type === "mixed" ? 1 : 0);
  assert.equal(billboards.length, 2);
  for (const b of billboards) {
    assert.equal(b.splitDirection, -1);
    assert.equal(b.heightReference, HeightReference.CLAMP_TO_GROUND);
  }
  const first = billboards[0];
  const image = first.image;
  for (const [index, direction] of ["right", "none"].entries()) {
    bucket.applyStyle({ ...rule, splitDirection: direction }, index + 1, {
      changedPaths: ["splitDirection"],
    });
    assert.deepEqual(tile.pointBuckets[type].updateProperties, [
      "splitDirection",
    ]);
    for (const b of billboards) {
      assert.equal(b.splitDirection, index === 0 ? 1 : 0);
    }
    assert.equal(billboards[0], first);
    assert.equal(first.image, image);
    assert.equal(first.id, 0);
  }
  bucket.applyStyle(
    {
      ...rule,
      visibility: false,
      paint: { "circle-color": "red", "text-color": "red" },
    },
    3,
    {
      changedPaths: [
        "splitDirection",
        "visibility",
        "paint.circle-color",
        "paint.text-color",
      ],
    },
  );
  assert.equal(first.show, false);
  assert.equal(first.splitDirection, -1);
  for (const label of labels) {
    assert.equal("splitDirection" in label, false);
  }
}

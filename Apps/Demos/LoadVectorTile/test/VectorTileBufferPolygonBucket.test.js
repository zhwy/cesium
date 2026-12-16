import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Cartesian3 from "../../../../packages/core/Source/Cartesian3.js";
import VectorTileBufferPolygonGeometry from "../src/VectorTileBufferPolygonGeometry.js";
import VectorTileBufferPolylineGeometry from "../src/VectorTileBufferPolylineGeometry.js";
import Matrix4 from "../../../../packages/core/Source/Matrix4.js";
import BufferPolygon from "../../../../packages/engine/Source/Scene/BufferPolygon.js";
import BufferPolygonMaterial from "../../../../packages/engine/Source/Scene/BufferPolygonMaterial.js";
import VectorTileBufferPolygonBucket from "../src/VectorTileBufferPolygonBucket.js";
import VectorTilePrimitiveBucket from "../src/VectorTilePrimitiveBucket.js";
import VectorTilePickRegistry from "../src/VectorTilePickRegistry.js";
import VectorTileFeatureStateStore from "../src/VectorTileFeatureStateStore.js";
import VectorTileDiagnostics from "../src/VectorTileDiagnostics.js";
import VectorTileStyleUtils from "../src/VectorTileStyleUtils.js";
import VectorTileStyleRule from "../src/VectorTileStyleRule.js";
import VectorTileStyleExpressionUtils from "../src/VectorTileStyleExpressionUtils.js";
import createPrimitiveBucket from "../src/createVectorTilePrimitiveBucket.js";
import VectorTileQuadtreePrimitive from "../src/VectorTileQuadtreePrimitive.js";
import VectorTileLayer from "../src/VectorTileLayer.js";
import VectorTileLayerManager from "../src/VectorTileLayerManager.js";
import VectorTileCoverageState from "../src/VectorTileCoverageState.js";
import ImageryState from "../../../../packages/engine/Source/Scene/ImageryState.js";
import VectorTileDecoder from "../src/VectorTileDecoder.js";
import { setImmediate } from "node:timers/promises";

// 测试从与 Worker 相同的准备契约进入工厂，不提供主线程运行时兜底。
function createBucket(layer, rule, zoom, options) {
  if (rule.type === "fill" && rule.useBufferPrimitive) {
    layer.bufferPolygons = [
      VectorTileBufferPolygonGeometry.prepareLayer(
        layer,
        VectorTileBufferPolygonGeometry.getParameters(rule),
      ),
    ];
  }
  const requests = VectorTileBufferPolylineGeometry.createRequests([rule]);
  if (requests.length > 0) {
    layer.bufferPolylines = requests.map((request) =>
      VectorTileBufferPolylineGeometry.prepareLayer(layer, request),
    );
  }
  return createPrimitiveBucket(layer, rule, zoom, options);
}

function fillBucket(bucket) {
  const primitive = bucket.primitives[0];
  const update = primitive.collection.update;
  primitive.collection.update = () => {};
  for (let frameNumber = 1; !primitive.ready; frameNumber++) {
    primitive.update({
      frameNumber,
      mode: 3,
      passes: { render: false, pick: false },
    });
  }
  primitive.collection.update = update;
}

function createLayer(rings = [[0, 0, 2, 0, 2, 2, 0, 2, 0, 0]]) {
  const positions = [];
  const ringOffsets = [0];
  for (const ring of rings) {
    positions.push(...ring);
    ringOffsets.push(positions.length / 2);
  }
  return {
    features: [
      {
        id: 7,
        sourceFeatureIndex: 4,
        properties: { kind: "park", color: "#ff0000ff" },
      },
    ],
    polygons: {
      positions: Float64Array.from(positions),
      ringOffsets: Uint32Array.from(ringOffsets),
      polygonOffsets: new Uint32Array([0, rings.length]),
      featureIndices: new Uint32Array([0]),
    },
    lines: {
      positions: new Float64Array(),
      offsets: new Uint32Array([0]),
      featureIndices: new Uint32Array(),
    },
    points: {
      positions: new Float64Array(),
      featureIndices: new Uint32Array(),
    },
  };
}

function createRule(extra = {}) {
  return {
    id: "land",
    type: "fill",
    source: "source",
    sourceLayer: "land",
    useBufferPrimitive: true,
    paint: { "fill-color": "#ff0000ff" },
    ...extra,
  };
}

function getMaterial(bucket, index = 0) {
  return bucket.primitives[0].collection
    .get(index, new BufferPolygon())
    .getMaterial(new BufferPolygonMaterial());
}

test("可见瓦片分帧更新，缓存、新建及 replacement 提交前使用最新版本", (t) => {
  const manager = new VectorTileLayerManager({ diagnostics: true });
  const rule = createRule({
    paint: {
      "fill-color": [
        "case",
        ["in", ["get", "plot_id"], ["config", "plotIds"]],
        "red",
        "lime",
      ],
    },
  });
  manager.setStyle({
    sources: { source: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [rule],
  });
  const runtime = manager.vectorTileLayers.get(0);
  const renderer = manager.quadtreePrimitive;
  const count = 64;
  const packed = createLayer(
    Array.from({ length: count }, () => [0, 0, 2, 0, 2, 2, 0, 0]),
  );
  packed.features = Array.from({ length: count }, (_, i) => ({
    id: i,
    properties: { plot_id: i },
  }));
  packed.polygons.polygonOffsets = Uint32Array.from(
    { length: count + 1 },
    (_, i) => i,
  );
  packed.polygons.featureIndices = Uint32Array.from(
    { length: count },
    (_, i) => i,
  );
  packed.bufferPolygons = [
    VectorTileBufferPolygonGeometry.prepareLayer(
      packed,
      VectorTileBufferPolygonGeometry.getParameters(rule),
    ),
  ];
  const decoded = { layers: { land: packed } };
  const tiles = [0, 1, 2].map((x) => {
    const tile = runtime.getVectorTileFromCache(x, 0, 2);
    runtime._buildTilePrimitives(tile, decoded, 2);
    tile.coverageState = VectorTileCoverageState.READY;
    tile.state = ImageryState.READY;
    t.mock.method(
      tile.buckets.land.primitives[0].collection,
      "update",
      () => {},
    );
    return tile;
  });
  const [visible, cached, arriving] = tiles;
  fillBucket(visible.buckets.land);
  fillBucket(cached.buckets.land);
  let frameNumber = 100;
  const render = (...rendered) => {
    renderer._tilesToRender = rendered.map((tile) => ({
      data: { tileVectorTiles: [{ readyVectorTile: tile }] },
    }));
    const frame = {
      frameNumber: frameNumber++,
      mode: 3,
      passes: { render: true },
      commandList: [],
      afterRender: [],
    };
    renderer.renderTiles(frame);
    return frame;
  };
  render(visible, cached);
  const state = renderer._layerRenderStates.get(runtime);
  render(visible);
  assert.equal(state.committedRenderSet.has(cached), false);

  // 一组求色耗尽共享预算。精确控制仍在填充的瓦片已经写过哪些实例。
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const visiblePrimitive = visible.buckets.land.primitives[0];
  const setColor = visiblePrimitive.setColor.bind(visiblePrimitive);
  t.mock.method(visiblePrimitive, "setColor", (...args) => {
    clock += 0.25;
    return setColor(...args);
  });
  const arrivingPrimitive = arriving.buckets.land.primitives[0];
  const add = arrivingPrimitive.collection.add.bind(
    arrivingPrimitive.collection,
  );
  const filling = t.mock.method(
    arrivingPrimitive.collection,
    "add",
    (...args) => {
      clock += 0.25;
      return add(...args);
    },
  );
  render(visible, arriving);
  assert.equal(arrivingPrimitive.ready, false);
  assert.ok(arrivingPrimitive.collection.primitiveCount > 0);

  manager.setConfigProperty(
    "plotIds",
    Array.from({ length: count }, (_, i) => i),
  );
  const first = render(visible, arriving);
  assert.equal(getMaterial(visible.buckets.land, 0).color.red, 1);
  assert.equal(getMaterial(visible.buckets.land, count - 1).color.green, 1);
  assert.ok(first.afterRender.some((request) => request()));
  assert.equal(getMaterial(cached.buckets.land, 0).color.green, 1);
  assert.equal(state.committedRenderSet.has(arriving), false);

  manager.setConfigProperty("plotIds", [count - 1]);
  render(visible, cached, arriving);
  assert.equal(getMaterial(visible.buckets.land, 0).color.green, 1);
  assert.equal(state.committedRenderSet.has(cached), false);
  filling.mock.restore();
  for (let i = 0; i < 5; i++) {
    render(visible, cached, arriving);
  }
  for (const tile of tiles) {
    assert.equal(state.committedRenderSet.has(tile), true);
    assert.equal(getMaterial(tile.buckets.land, 0).color.green, 1);
    assert.equal(getMaterial(tile.buckets.land, count - 1).color.red, 1);
  }

  const old = visible.buckets.land;
  const plan = { changedPaths: ["paint.fill-color"] };
  const revision = runtime.getStyleLayerRevision("land");
  const rebuild = runtime._markStyleLayerBucketDirty(
    visible,
    "land",
    revision,
    plan,
  );
  rebuild.dirty = false;
  const replacement = runtime._buildReplacementBucket(
    visible,
    decoded,
    rule,
    undefined,
    revision,
    rebuild,
  );
  rebuild.replacementBucket = replacement;
  t.mock.method(replacement.primitives[0].collection, "update", () => {});
  fillBucket(replacement);
  manager.setConfigProperty("plotIds", [0]);
  assert.equal(
    runtime._commitStyleLayerBucketReplacement(visible, "land", rebuild),
    false,
  );
  assert.equal(visible.buckets.land, old);
  for (let i = 0; i < 5; i++) {
    render(visible, cached, arriving);
  }
  assert.equal(visible.buckets.land, replacement);
  assert.equal(old.primitives.length, 0);
  assert.equal(getMaterial(replacement, 0).color.red, 1);
  assert.equal(getMaterial(replacement, count - 1).color.green, 1);

  manager.setConfigProperty("plotIds", []);
  runtime.applyPendingConfigUpdates(visible, { remainingMs: 0 });
  assert.ok(replacement._pendingConfigColors);
  manager.removeLayer("land");
  assert.equal(replacement._pendingConfigColors, undefined);
  manager.removeAll();
  assert.equal(renderer._layerRenderStates.size, 0);
});

test("普通填充的配置透明度回退只重建目标 bucket，并保留旧覆盖", async (t) => {
  const manager = new VectorTileLayerManager({ diagnostics: true });
  const rule = createRule({
    useBufferPrimitive: false,
    paint: { "fill-color": ["coalesce", ["config", "fill"], "red"] },
  });
  manager.setStyle({
    sources: { source: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [rule, createRule({ id: "other", useBufferPrimitive: false })],
  });
  const runtime = manager.vectorTileLayers.get(0);
  const tile = runtime.getVectorTileFromCache(0, 0, 0);
  const decoded = { layers: { land: createLayer() } };
  runtime._buildTilePrimitives(tile, decoded, 0);
  tile.state = ImageryState.READY;
  const { land: old, other } = tile.buckets;
  old.primitives[0]._ready = true;
  assert.equal(old.primitives[0].appearance.translucent, false);

  const request = t.mock.method(
    runtime.vectorTileProvider,
    "requestTile",
    () => ({
      promise: Promise.resolve(new ArrayBuffer(1)),
    }),
  );
  const decode = t.mock.method(
    VectorTileDecoder.instance(),
    "decode",
    async () => decoded,
  );
  manager.setConfigProperty("fill", "#00ff0080");
  assert.equal(runtime.applyPendingConfigUpdates(tile), false);
  assert.equal(tile.buckets.land, old);
  assert.equal(tile.bucketRebuilds.land.revision, 0);
  runtime.processBucketRebuilds(tile);
  await setImmediate();
  assert.equal(request.mock.callCount(), 1);
  assert.equal(decode.mock.callCount(), 1);
  assert.equal(tile.buckets.land, old);
  const replacement = tile.bucketRebuilds.land.replacementBucket;
  assert.equal(replacement.primitives[0].appearance.translucent, true);
  assert.deepEqual(
    [...replacement.primitives[0].geometryInstances[0].attributes.color.value],
    [0, 255, 0, 128],
  );
  replacement.primitives[0]._ready = true;
  runtime.processBucketRebuilds(tile);
  assert.equal(tile.buckets.land, replacement);
  assert.equal(tile.buckets.other, other);
  assert.equal(runtime.getStyleLayerRevision("land"), 0);
  manager.removeAll();
});

for (const useBufferPrimitive of [false, true]) {
  test(`运行时配置只更新依赖它的填充色（Buffer=${useBufferPrimitive}）`, () => {
    let renders = 0;
    const manager = new VectorTileLayerManager({
      diagnostics: true,
      scene: { requestRender: () => renders++ },
    });
    const rule = createRule({
      useBufferPrimitive,
      paint: {
        "fill-color": [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          "cyan",
          ["boolean", ["feature-state", "hover"], false],
          "yellow",
          ["in", ["get", "plot_id"], ["config", "plotIds"]],
          "red",
          "lime",
        ],
      },
    });
    const other = createRule({ id: "other", useBufferPrimitive });
    manager.setConfigProperty("plotIds", [7]);
    manager.setStyle({
      sources: { source: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
      layers: [rule, other],
    });
    const runtime = manager.vectorTileLayers.get(0);
    const tile = runtime.getVectorTileFromCache(0, 0, 0);
    const packed = createLayer();
    packed.features[0].properties.plot_id = 7;
    if (useBufferPrimitive) {
      packed.bufferPolygons = [
        VectorTileBufferPolygonGeometry.prepareLayer(
          packed,
          VectorTileBufferPolygonGeometry.getParameters(rule),
        ),
      ];
    }
    runtime._buildTilePrimitives(tile, { layers: { land: packed } }, 0);
    const bucket = tile.buckets.land;
    const primitive = bucket.primitives[0];
    let actualColor;
    if (useBufferPrimitive) {
      fillBucket(bucket);
      actualColor = () => getMaterial(bucket).color.toBytes();
    } else {
      const attributes = {
        color: primitive.geometryInstances[0].attributes.color.value,
      };
      primitive._ready = true;
      primitive.getGeometryInstanceAttributes = () => attributes;
      actualColor = () => [...attributes.color];
    }
    assert.deepEqual(actualColor(), [255, 0, 0, 255]);
    const start = manager.diagnostics.snapshot().counters;
    assert.equal(manager.setConfigProperty("unreferenced", true), true);
    assert.equal(renders, useBufferPrimitive ? 1 : 0);
    assert.equal(manager.setConfigProperty("plotIds", [7, 9]), true);
    assert.equal(manager.setConfigProperty("plotIds", [7, 9]), false);
    runtime.applyPendingConfigUpdates(tile);
    assert.equal(
      manager.diagnostics.snapshot().counters.configFillColorWrites,
      0,
    );
    assert.equal(runtime.getStyleLayerState("other").configRevision, 0);

    const target = { source: "source", sourceLayer: "land", id: 7 };
    manager.setFeatureState(target, { selected: true, hover: true });
    manager.setConfigProperty("plotIds", []);
    runtime.applyPendingConfigUpdates(tile);
    assert.deepEqual(actualColor(), [0, 255, 255, 255]);
    manager.removeFeatureState(target, "selected");
    assert.deepEqual(actualColor(), [255, 255, 0, 255]);
    manager.removeFeatureState(target, "hover");
    assert.deepEqual(actualColor(), [0, 255, 0, 255]);
    manager.setConfigProperty("plotIds", ["7"]);
    runtime.applyPendingConfigUpdates(tile);
    assert.deepEqual(actualColor(), [0, 255, 0, 255]);
    manager.setConfigProperty("plotIds", [7]);
    runtime.applyPendingConfigUpdates(tile);
    assert.deepEqual(actualColor(), [255, 0, 0, 255]);
    const end = manager.diagnostics.snapshot().counters;
    assert.equal(end.configFillColorEvaluations, 4);
    assert.equal(end.configFillColorWrites, 1);
    for (const key of [
      "pbfCacheHits",
      "pbfCacheMisses",
      "decodedTilesAtLevel0",
      "primitiveBuckets",
    ]) {
      assert.equal(end[key], start[key], key);
    }
    assert.equal(tile.buckets.land, bucket);
    assert.equal(runtime.getStyleLayerRevision("land"), 0);
    assert.equal(runtime.contentRevision, tile.contentRevision);
    manager.removeAll();
  });
}

test("图层开关校验、序列化和结构更新", () => {
  const document = {
    sources: { source: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [createRule()],
  };
  const normalized = VectorTileStyleUtils.normalizeStyleDocument(document);
  const rule = new VectorTileStyleRule(normalized.layers[0]);
  assert.equal(rule.toJSON().useBufferPrimitive, true);
  for (const value of [null, 1, "true", [], {}]) {
    assert.throws(
      () =>
        VectorTileStyleUtils.normalizeStyleDocument({
          ...document,
          layers: [createRule({ useBufferPrimitive: value })],
        }),
      /land.*useBufferPrimitive/,
    );
  }
  const legacy = VectorTileStyleUtils.normalizeStyleDocument({
    ...document,
    layers: [createRule({ useBufferPrimitive: undefined })],
  }).layers[0];
  assert.equal(legacy.useBufferPrimitive, false);
  const explicitFalse = { ...legacy, useBufferPrimitive: false };
  assert.equal(
    VectorTileStyleUtils.createVectorTileStyleUpdatePlan(legacy, explicitFalse)
      .type,
    "NO_OP",
  );
  assert.equal(
    VectorTileStyleUtils.createVectorTileStyleUpdatePlan(legacy, rule.toJSON())
      .type,
    "REBUILD_SOURCE",
  );
});

test("工厂只为启用开关的 fill 路由到 Buffer", () => {
  const layer = createLayer();
  for (const enabled of [true, false, undefined]) {
    const bucket = createBucket(
      layer,
      createRule({ useBufferPrimitive: enabled }),
      4,
      { featureTable: layer.features },
    );
    assert.equal(
      bucket instanceof VectorTileBufferPolygonBucket,
      enabled === true,
    );
    bucket.destroy();
  }
  const line = createBucket(layer, createRule({ type: "line" }), 4, {
    featureTable: layer.features,
  });
  assert.equal(line.constructor.name, "VectorTileBufferPolylineBucket");
  line.destroy();
  const legacyLine = createBucket(
    layer,
    createRule({ type: "line", useBufferPrimitive: false }),
    4,
    { featureTable: layer.features },
  );
  assert.equal(legacyLine.constructor.name, "VectorTileLineBucket");
  legacyLine.destroy();
});

test("非贴地面细分、洞索引与实际容量", () => {
  const layer = createLayer([
    [0, 0, 10, 0, 10, 10, 0, 10, 0, 0],
    [2, 2, 2, 3, 3, 3, 3, 2, 2, 2],
  ]);
  const bucket = createBucket(
    layer,
    createRule({ terrain: { heightOffset: 100 } }),
    4,
    { featureTable: layer.features },
  );
  const primitive = bucket.primitives[0];
  const collection = primitive.collection;
  assert.equal(collection.primitiveCount, 0);
  fillBucket(bucket);
  const polygon = collection.get(0, new BufferPolygon());
  assert.equal(polygon.holeCount, 1);
  assert.equal(polygon.getHoles()[0], 4);
  assert.ok(polygon.vertexCount > 8);
  assert.ok(polygon.triangleCount > 8);
  assert.equal(collection.vertexCountMax, collection.vertexCount);
  assert.equal(collection.triangleCountMax, collection.triangleCount);
  assert.ok(
    [...polygon.getTriangles()].every((index) => index < polygon.vertexCount),
  );
  const world = Matrix4.multiplyByPoint(
    collection.modelMatrix,
    Cartesian3.fromArray(polygon.getPositions()),
    new Cartesian3(),
  );
  assert.ok(Cartesian3.magnitude(world) > 6378137);
  bucket.destroy();
  assert.equal(primitive.isDestroyed(), true);
  bucket.destroy();
});

test("贴地面准备与实际提交分离，隐藏及销毁不残留", () => {
  const layer = createLayer();
  const marks = [];
  const removals = [];
  const scene = {
    vectorProvider: {
      markForFrame: (...args) => marks.push(args),
      remove: (collection) => removals.push(collection),
    },
  };
  const diagnostics = new VectorTileDiagnostics(true);
  const bucket = createBucket(
    layer,
    createRule({ terrain: { clampToGround: true } }),
    4,
    { featureTable: layer.features, scene, diagnostics },
  );
  const primitive = bucket.primitives[0];
  assert.equal(primitive.ready, false);
  const frame = {
    frameNumber: 1,
    mode: 3,
    context: {},
    passes: { render: true },
  };
  primitive.update(frame);
  assert.equal(primitive.ready, true);
  assert.equal(marks.length, 0);
  primitive.submitForFrame(frame);
  assert.equal(marks.length, 1);
  assert.equal(marks[0][0].constructor.name, "BufferPolygonCollection");
  assert.equal(marks[0][1], 1);
  primitive.show = false;
  primitive.submitForFrame({ ...frame, frameNumber: 2 });
  assert.equal(marks.length, 1);
  bucket.destroy();
  assert.deepEqual(removals, [primitive.collection]);
  assert.equal(diagnostics.snapshot().gauges.residentBufferPolygons, 0);
  assert.equal(diagnostics.snapshot().gauges.residentBufferPolygonBytes, 0);
  assert.throws(() => {
    const missing = createBucket(
      layer,
      createRule({ terrain: { clampToGround: true } }),
      4,
      { featureTable: layer.features },
    );
    try {
      fillBucket(missing);
      missing.primitives[0].submitForFrame(frame);
    } finally {
      missing.destroy();
    }
  }, /vectorProvider/);
});

test("超过默认容量、成面线和退化空面", () => {
  const ring = [];
  for (let i = 0; i < 1100; i++) {
    const angle = (i * Math.PI * 2) / 1100;
    ring.push(Math.cos(angle), Math.sin(angle));
  }
  const layer = createLayer([ring]);
  const bucket = createBucket(
    layer,
    createRule({ terrain: { clampToGround: true } }),
    4,
    { featureTable: layer.features },
  );
  fillBucket(bucket);
  assert.equal(bucket.primitives[0].collection.vertexCount, 1100);
  assert.equal(bucket.primitives[0].collection.triangleCountMax, 0);
  bucket.destroy();
  const lineLayer = createLayer([]);
  lineLayer.lines = {
    positions: new Float64Array([0, 0, 1, 0, 1, 1]),
    offsets: new Uint32Array([0, 3]),
    featureIndices: new Uint32Array([0]),
  };
  const lines = createBucket(lineLayer, createRule(), 4, {
    featureTable: lineLayer.features,
  });
  assert.equal(lines.length, 1);
  lines.destroy();
  const empty = createBucket(
    createLayer([[0, 0, 1, 1, 2, 2]]),
    createRule(),
    4,
  );
  assert.equal(empty.length, 0);
  empty.destroy();
});

test("颜色原地更新、透明 feature-state 与属性缺失回退", () => {
  const layer = createLayer();
  const store = new VectorTileFeatureStateStore();
  const rule = createRule({
    paint: {
      "fill-color": [
        "case",
        ["boolean", ["feature-state", "hover"], false],
        "#00ff00ff",
        "#00000000",
      ],
    },
  });
  const bucket = createBucket(layer, rule, 4, {
    featureTable: layer.features,
    featureStateStore: store,
  });
  const primitive = bucket.primitives[0];
  fillBucket(bucket);
  primitive.ready = false;
  assert.equal(getMaterial(bucket).color.alpha, 0);
  assert.equal(bucket.getFeatureStateKeys().length, 1);
  store.set({ sourceLayer: "land", id: 7 }, { hover: true });
  assert.equal(
    bucket.applyFeatureState({ sourceLayer: "land", id: 7 }).deferredUpdates,
    1,
  );
  primitive.ready = true;
  bucket.applyPendingFeatureStateUpdates();
  assert.equal(getMaterial(bucket).color.green, 1);
  assert.equal(getMaterial(bucket).color.alpha, 1);
  store.remove({ sourceLayer: "land", id: 7 });
  bucket.applyFeatureState({ sourceLayer: "land", id: 7 });
  assert.equal(getMaterial(bucket).color.alpha, 0);
  const result = bucket.applyStyle(
    createRule({ paint: { "fill-color": "#0000ffff" } }),
    1,
    { changedPaths: ["paint.fill-color"] },
  );
  assert.equal(result.instanceUpdates, 1);
  assert.equal(bucket.primitives[0], primitive);
  assert.equal(getMaterial(bucket).color.blue, 1);
  bucket._propertyProjection = { retainAll: false, properties: [] };
  const fallback = bucket.applyStyle(
    createRule({ paint: { "fill-color": ["get", "missing"] } }),
    2,
  );
  assert.equal(fallback.fallbackReason, "MISSING_PROPERTIES");
  bucket.destroy();
});

test("紧凑拾取复用现有 registry，销毁注销且保留轮廓", () => {
  const layer = createLayer();
  const registry = new VectorTilePickRegistry();
  const rule = createRule({
    paint: {
      "fill-color": "#ff0000ff",
      "fill-outline-color": "#ffffffff",
      "fill-outline-width": 2,
    },
  });
  const vectorTile = { x: 1, y: 2, level: 4, primitives: {}, buckets: {} };
  const bucket = createBucket(layer, rule, 4, {
    allowPicking: true,
    asynchronous: false,
    featureTable: layer.features,
    vectorTile,
    sourceId: "source",
    pickRegistry: registry,
    pickProperties: ["kind"],
  });
  assert.equal(bucket.length, 2);
  assert.equal(
    bucket.primitives[1].constructor.name,
    "VectorTileBufferPolylinePrimitive",
  );
  VectorTilePrimitiveBucket.storeVectorTileBucket(vectorTile, bucket, rule);
  fillBucket(bucket);
  const picked = bucket.primitives[0].collection.get(
    0,
    new BufferPolygon(),
  ).pickObject;
  const resolved = registry.resolve(picked);
  assert.equal(resolved.id, 7);
  assert.deepEqual(resolved.properties, { kind: "park" });
  assert.equal(resolved.sourceFeatureIndex, 4);
  assert.equal(resolved.layerId, "land");
  bucket.destroy();
  assert.equal(registry.resolve(picked), undefined);
});

test("实际四叉树 committed 提交调用贴地 hook，隐藏后停止", () => {
  const layer = createLayer();
  const marks = [];
  const scene = {
    vectorProvider: {
      markForFrame: (...args) => marks.push(args),
      remove() {},
    },
  };
  const bucket = createBucket(
    layer,
    createRule({ terrain: { clampToGround: true } }),
    4,
    { featureTable: layer.features, scene },
  );
  const renderer = Object.create(VectorTileQuadtreePrimitive.prototype);
  renderer._tilesToRender = [];
  renderer._syncLayerPointCollections = () => {};
  renderer._layerRenderStates = new Map([
    [
      { _show: true },
      {
        committedRenderSet: new Set([
          {
            primitives: { land: bucket.primitives },
            buckets: { land: bucket },
          },
        ]),
      },
    ],
  ]);
  const frame = {
    frameNumber: 1,
    mode: 3,
    context: {},
    passes: { render: false, pick: true },
    commandList: [],
  };
  renderer.renderTiles(frame);
  assert.equal(marks.length, 1);
  bucket.styleRule.visibility = false;
  renderer.renderTiles({ ...frame, frameNumber: 2 });
  assert.equal(marks.length, 1);
  bucket.destroy();
});

test("贴地 outline 使用 BufferPolyline 及非零高度回退", () => {
  const layer = createLayer();
  const diagnostics = new VectorTileDiagnostics(true);
  const bucket = createBucket(
    layer,
    createRule({
      paint: {
        "fill-color": "#ff0000ff",
        "fill-outline-color": "#ffffffff",
        "fill-outline-width": 2,
      },
      terrain: { clampToGround: true },
    }),
    4,
    { diagnostics, featureTable: layer.features },
  );
  assert.equal(bucket.primitiveRecords[1].role, "buffer-fill-outline");
  assert.equal(bucket.primitives[1]._ground, true);
  bucket.destroy();
  const fallback = createBucket(
    layer,
    createRule({ terrain: { clampToGround: true, heightOffset: 5 } }),
    4,
    { featureTable: layer.features, diagnostics },
  );
  assert.equal(fallback.primitives[0]._ground, false);
  assert.equal(diagnostics.snapshot().counters.groundHeightOffsetFallbacks, 1);
  fallback.destroy();
});

test("manager 共享软预算，同帧 update/pick 不重置，跨帧完成才提交", (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const layer = createLayer();
  layer.polygons.polygonOffsets = new Uint32Array([0, 1, 1, 1]);
  // 以成面线增加三个独立实例。
  layer.lines = {
    positions: Float64Array.from(Array(3).fill([0, 0, 1, 0, 1, 1]).flat()),
    offsets: new Uint32Array([0, 3, 6, 9]),
    featureIndices: new Uint32Array([0, 0, 0]),
  };
  const budget = { frameNumber: undefined, spent: 0 };
  const diagnostics = new VectorTileDiagnostics(true);
  const store = new VectorTileFeatureStateStore();
  const scene = {
    requestRender: t.mock.fn(),
    vectorProvider: { markForFrame: t.mock.fn(), remove() {} },
  };
  const options = {
    featureTable: layer.features,
    diagnostics,
    scene,
    bufferPolygonBudget: budget,
    featureStateStore: store,
  };
  const rule = createRule({ terrain: { clampToGround: true } });
  const first = createBucket(layer, rule, 4, options);
  const second = createBucket(layer, rule, 4, options);
  const primitive = first.primitives[0];
  const collection = primitive.collection;
  const add = collection.add.bind(collection);
  t.mock.method(collection, "add", (...args) => {
    clock += 3;
    return add(...args);
  });
  t.mock.method(collection, "update", () => {});
  const frame = {
    frameNumber: 1,
    mode: 3,
    passes: { render: true },
    commandList: [],
  };
  primitive.update(frame);
  assert.equal(collection.primitiveCount, 2);
  assert.equal(primitive.ready, false);
  assert.equal(collection.update.mock.callCount(), 0);
  primitive.submitForFrame(frame);
  assert.equal(scene.vectorProvider.markForFrame.mock.callCount(), 0);
  primitive.update({ ...frame, passes: { pick: true } });
  second.primitives[0].update(frame);
  assert.equal(collection.primitiveCount, 2);
  assert.equal(second.primitives[0].collection.primitiveCount, 0);
  assert.ok(scene.requestRender.mock.callCount() >= 3);
  const expression = [
    "case",
    ["boolean", ["feature-state", "hover"], false],
    "#00ff00ff",
    "#0000ffff",
  ];
  const result = first.applyStyle(
    createRule({ ...rule, paint: { "fill-color": expression } }),
    1,
    { changedPaths: ["paint.fill-color"] },
  );
  assert.equal(result.instanceUpdates, 2);
  assert.equal(getMaterial(first).color.blue, 1);
  store.set({ sourceLayer: "land", id: 7 }, { hover: true });
  const state = first.applyFeatureState({ sourceLayer: "land", id: 7 });
  assert.equal(state.instanceUpdates, 2);
  assert.equal(getMaterial(first).color.green, 1);
  primitive.update({ ...frame, frameNumber: 2 });
  assert.equal(primitive.ready, true);
  assert.equal(collection.primitiveCount, 4);
  assert.equal(
    collection
      .get(3, new BufferPolygon())
      .getMaterial(new BufferPolygonMaterial()).color.green,
    1,
  );
  assert.equal(primitive._prepared, undefined);
  primitive.submitForFrame({ ...frame, frameNumber: 2 });
  assert.equal(scene.vectorProvider.markForFrame.mock.callCount(), 1);
  first.destroy();
  second.destroy();
  assert.equal(diagnostics.snapshot().gauges.pendingBufferPolygons, 0);
  assert.equal(diagnostics.snapshot().gauges.bufferPolygonPreparedBytes, 0);
  assert.equal(diagnostics.snapshot().gauges.residentBufferPolygons, 0);
});

test("填充中取消清理部分集合，释放准备缓冲且停止后续帧", (t) => {
  const layer = createLayer();
  layer.lines = {
    positions: new Float64Array([0, 0, 1, 0, 1, 1]),
    offsets: new Uint32Array([0, 3]),
    featureIndices: new Uint32Array([0]),
  };
  const diagnostics = new VectorTileDiagnostics(true);
  let current = true;
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const bucket = createBucket(layer, createRule(), 4, {
    featureTable: layer.features,
    diagnostics,
    isCurrent: () => current,
    bufferPolygonBudget: { frameNumber: undefined, spent: 0 },
  });
  const primitive = bucket.primitives[0];
  const add = primitive.collection.add.bind(primitive.collection);
  t.mock.method(primitive.collection, "add", (...args) => {
    clock += 5;
    return add(...args);
  });
  const destroy = t.mock.method(primitive.collection, "destroy");
  primitive.update({ frameNumber: 1 });
  assert.equal(primitive.collection.primitiveCount, 1);
  current = false;
  primitive.update({ frameNumber: 2 });
  primitive.update({ frameNumber: 3 });
  assert.equal(primitive.isDestroyed(), true);
  assert.equal(destroy.mock.callCount(), 1);
  assert.equal(diagnostics.snapshot().gauges.pendingBufferPolygons, 0);
  assert.equal(diagnostics.snapshot().gauges.bufferPolygonPreparedBytes, 0);
  assert.equal(diagnostics.snapshot().gauges.residentBufferPolygons, 0);
  bucket.destroy();
});

test("replacement 未填完保留旧桶，换代和快速取消拒绝提交旧结果", () => {
  const layer = Object.create(VectorTileLayer.prototype);
  layer._contentRevision = 1;
  layer._styleLayerStates = new Map([
    ["land", { revision: 2, rule: createRule() }],
  ]);
  layer._sharedPointCollections = { removeTileEntries() {} };
  const old = {
    destroyed: false,
    destroy() {
      this.destroyed = true;
    },
  };
  const tile = {
    contentRevision: 1,
    state: ImageryState.READY,
    referenceCount: 1,
    buckets: { land: old },
    primitives: { land: [] },
    bucketRebuilds: {},
  };
  const prepared = createLayer();
  const bucket = createBucket(prepared, createRule(), 4, {
    featureTable: prepared.features,
  });
  const rebuild = { revision: 2, replacementBucket: bucket };
  const primitive = bucket.primitives[0];
  tile.bucketRebuilds.land = rebuild;
  assert.equal(layer._isCurrentBucketRebuild(tile, "land", rebuild), true);
  assert.equal(bucket.primitives[0].ready, false);
  layer._warmReplacementBucket(bucket, {
    frameNumber: 1,
    mode: 3,
    passes: { render: false },
    commandList: [],
  });
  assert.equal(bucket.primitives[0].ready, true);
  assert.equal(old.destroyed, false);
  tile.bucketRebuilds.land = { revision: 3 };
  assert.equal(
    layer._commitStyleLayerBucketReplacement(tile, "land", rebuild),
    false,
  );
  assert.equal(primitive.isDestroyed(), true);
  assert.equal(tile.buckets.land, old);
  tile.bucketRebuilds.land = rebuild;
  tile.released = true;
  assert.equal(layer._isCurrentBucketRebuild(tile, "land", rebuild), false);
});

test("首次解码按整批过滤能力准备面，重建按目标图层准备面", async (t) => {
  const provider = {
    sourceId: "source",
    minimumLevel: 0,
    maximumLevel: 18,
    tilingScheme: {
      tileXYToRectangle: () => ({ west: 0, south: 0, east: 1, north: 1 }),
    },
    isTileAvailable: () => true,
    requestTile: () => ({
      promise: Promise.resolve(new ArrayBuffer(1)),
      cancel() {},
    }),
  };
  const decode = t.mock.method(
    VectorTileDecoder.instance(),
    "decode",
    async () => ({ layers: {} }),
  );
  const supportsFilter =
    VectorTileStyleExpressionUtils.isWorkerSupportedVectorStyleFilter;
  // 当前样式校验和 Worker 支持同一组运算符，模拟部分有效样式需要回退。
  t.mock.method(
    VectorTileStyleExpressionUtils,
    "isWorkerSupportedVectorStyleFilter",
    (filter) => filter?.[0] !== "has" && supportsFilter(filter),
  );

  const fill = createRule({ filter: ["==", ["get", "kind"], "park"] });
  const ground = {
    ...fill,
    id: "land-ground",
    terrain: { clampToGround: true },
    filter: ["has", "name"],
  };
  for (const mixed of [false, true]) {
    const styleDocument = {
      sources: { source: { type: "vector" } },
      layers: mixed ? [fill, ground] : [fill],
    };
    const runtime = new VectorTileLayer(provider, { styleDocument });
    const tile = runtime.getVectorTileFromCache(1, 2, 0);
    tile.processStateMachine({ frameNumber: 1 }, false);
    await setImmediate();
    tile.processStateMachine({ frameNumber: 2 }, false);
    await setImmediate();
    const initial = decode.mock.calls.at(-1).arguments[1];
    assert.equal(initial.hasUnsupportedWorkerFilter, mixed);
    assert.equal(initial.bufferPolygonRequests.length, mixed ? 2 : 1);
    assert.deepEqual(
      initial.styleRules?.map(({ id }) => id),
      mixed ? undefined : [fill.id],
    );
    assert.equal(tile.state, ImageryState.READY);

    for (const target of styleDocument.layers) {
      const calls = decode.mock.callCount();
      runtime.setStyleLayerBucketRebuild(styleDocument, target.id, {
        type: "REBUILD_BUCKET",
      });
      await setImmediate();
      assert.equal(decode.mock.callCount(), calls + 1);
      const rebuild = decode.mock.calls.at(-1).arguments[1];
      const fallback = target.id === ground.id;
      assert.equal(rebuild.hasUnsupportedWorkerFilter, fallback);
      assert.deepEqual(rebuild.bufferPolygonRequests, [
        { sourceLayer: "land", ground: fallback, height: 0 },
      ]);
      assert.deepEqual(
        rebuild.styleRules?.map(({ id }) => id),
        fallback ? undefined : [target.id],
      );
    }
    tile.releaseReference();
    runtime.destroy();
  }
});

test("真实 Layer 重建链拒绝晚到结果，颜色更新沿用 Worker 几何", async (t) => {
  const pending = [];
  t.mock.method(
    VectorTileDecoder.instance(),
    "decode",
    (buffer, options) =>
      new Promise((resolve) => pending.push({ resolve, options })),
  );
  for (const scenario of ["release", "height", "color"]) {
    const document = {
      sources: { source: { type: "vector" } },
      layers: [createRule()],
    };
    const provider = {
      sourceId: "source",
      minimumLevel: 0,
      maximumLevel: 18,
      tilingScheme: {
        tileXYToRectangle: () => ({ west: 0, south: 0, east: 1, north: 1 }),
      },
      requestTile: () => ({
        promise: Promise.resolve(new ArrayBuffer(1)),
        cancel() {},
      }),
    };
    const runtime = new VectorTileLayer(provider, { styleDocument: document });
    const tile = runtime.getVectorTileFromCache(0, 0, 0);
    tile.addReference();
    tile.state = ImageryState.READY;
    const changed = {
      ...document,
      layers: [createRule({ terrain: { heightOffset: 10 } })],
    };
    runtime.setStyleLayerBucketRebuild(changed, "land", {
      changedPaths: ["terrain.heightOffset"],
    });
    await setImmediate();
    const request = pending.shift();
    assert.deepEqual(request.options.bufferPolygonRequests, [
      { sourceLayer: "land", ground: false, height: 10 },
    ]);
    if (scenario === "release") {
      runtime.clearCache();
    } else if (scenario === "height") {
      runtime.setStyleLayerBucketRebuild(
        {
          ...document,
          layers: [createRule({ terrain: { heightOffset: 20 } })],
        },
        "land",
        { changedPaths: ["terrain.heightOffset"] },
      );
    } else {
      runtime.setStyleLayerAppearance(
        {
          ...changed,
          layers: [
            { ...changed.layers[0], paint: { "fill-color": "#0000ffff" } },
          ],
        },
        "land",
        { changedPaths: ["paint.fill-color"] },
      );
    }
    const packed = createLayer();
    packed.bufferPolygons = [
      VectorTileBufferPolygonGeometry.prepareLayer(
        packed,
        request.options.bufferPolygonRequests[0],
      ),
    ];
    request.resolve({ layers: { land: packed } });
    await setImmediate();
    const replacement = tile.bucketRebuilds?.land?.replacementBucket;
    if (scenario === "color") {
      assert.ok(replacement);
      assert.equal(replacement.styleRule.paint["fill-color"], "#0000ffff");
      fillBucket(replacement);
      assert.equal(getMaterial(replacement).color.blue, 1);
      assert.equal(pending.length, 0);
    } else {
      assert.equal(replacement, undefined);
    }
    runtime.destroy();
    for (const task of pending.splice(0)) {
      task.resolve({ layers: {} });
    }
    await setImmediate();
  }
});

test("实际四叉树在子面填充完成后整体替换父覆盖", (t) => {
  const renderer = Object.create(VectorTileQuadtreePrimitive.prototype);
  renderer._tileProvider = {};
  renderer._warmupTilesPerFrame = 4;
  renderer._syncLayerPointCollections = () => {};
  const layer = { _show: true };
  const parent = {
    x: 0,
    y: 0,
    level: 0,
    primitives: {},
    addReference() {},
    releaseReference() {},
  };
  const state = {
    committedRenderSet: new Set([parent]),
    committedPointEntries: new Map(),
  };
  renderer._layerRenderStates = new Map([[layer, state]]);
  const buckets = [];
  const children = [];
  const budget = { frameNumber: 1, spent: 4 };
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      const packed = createLayer();
      const bucket = createBucket(packed, createRule(), 4, {
        featureTable: packed.features,
        bufferPolygonBudget: budget,
      });
      t.mock.method(bucket.primitives[0].collection, "update", () => {});
      buckets.push(bucket);
      children.push({
        x,
        y,
        level: 1,
        vectorTileLayer: layer,
        state: ImageryState.READY,
        coverageComplete: true,
        primitives: { land: bucket.primitives },
        addReference() {},
        releaseReference() {},
      });
    }
  }
  renderer._tilesToRender = children.map((child) => ({
    data: {
      tileVectorTiles: [{ loadingVectorTile: child, readyVectorTile: child }],
    },
  }));
  const frame = {
    frameNumber: 1,
    mode: 3,
    passes: { render: true },
    commandList: [],
  };
  renderer.renderTiles(frame);
  assert.deepEqual([...state.committedRenderSet], [parent]);
  assert.ok(buckets.every((bucket) => bucket.primitives[0].ready === false));
  renderer.renderTiles({ ...frame, frameNumber: 2 });
  assert.deepEqual([...state.committedRenderSet], [parent]);
  assert.ok(buckets.every((bucket) => bucket.primitives[0].ready === true));
  renderer.renderTiles({ ...frame, frameNumber: 3 });
  assert.equal(state.committedRenderSet.has(parent), false);
  assert.equal(state.committedRenderSet.size, 4);
  for (const bucket of buckets) {
    bucket.destroy();
  }
});

test("缓存和待替换 Buffer 面首次显示同步最新方向和颜色", (t) => {
  const manager = new VectorTileLayerManager();
  const rule = createRule({ splitDirection: "left" });
  manager.setStyle({
    sources: { source: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [rule],
  });
  const runtime = manager.vectorTileLayers.get(0);
  const tile = runtime.getVectorTileFromCache(0, 0, 2);
  const packed = createLayer();
  packed.bufferPolygons = [
    VectorTileBufferPolygonGeometry.prepareLayer(
      packed,
      VectorTileBufferPolygonGeometry.getParameters(rule),
    ),
  ];
  const decoded = { layers: { land: packed } };
  runtime._buildTilePrimitives(tile, decoded, 2);
  const old = tile.buckets.land;
  fillBucket(old);
  const primitive = old.primitives[0];
  assert.equal(primitive.collection.splitDirection, -1);
  const write = t.mock.method(primitive, "setColor");
  const rev = runtime.getStyleLayerRevision("land");
  manager.setLayerStyle("land", { splitDirection: "left" });
  assert.equal(runtime.getStyleLayerRevision("land"), rev);
  manager.setLayerStyle("land", { splitDirection: "right" });
  runtime.applyPendingStyleUpdates(tile);
  assert.equal(primitive.collection.splitDirection, 1);
  assert.equal(write.mock.callCount(), 0);

  const state = runtime.getStyleLayerState("land");
  const rebuild = runtime._markStyleLayerBucketDirty(
    tile,
    "land",
    state.revision,
    { changedPaths: ["paint.fill-color"] },
  );
  rebuild.dirty = false;
  const next = runtime._buildReplacementBucket(
    tile,
    decoded,
    state.rule,
    undefined,
    state.revision,
    rebuild,
  );
  rebuild.replacementBucket = next;
  t.mock.method(next.primitives[0].collection, "update", () => {});
  manager.setLayerStyle("land", { splitDirection: "left", visibility: false });
  manager.setLayerStyle("land", {
    paint: { "fill-color": "#00ff00ff" },
    visibility: true,
  });
  runtime.applyPendingStyleUpdates(tile);
  assert.equal(primitive.collection.splitDirection, -1);
  assert.equal(getMaterial(old).color.green, 1);
  assert.equal(tile.buckets.land, old);
  runtime.processBucketRebuilds(tile, { frameNumber: 55, commandList: [] });
  assert.equal(tile.buckets.land, next);
  assert.equal(next.primitives[0].collection.splitDirection, -1);
  assert.equal(getMaterial(next).color.green, 1);
  assert.equal(manager.getStyle().layers[0].splitDirection, "left");
  manager.removeAll();
});

test("分屏文档中的 Buffer 样式可往返，完整替换省略方向恢复 none", () => {
  const doc = readFileSync(new URL("../STYLE.md", import.meta.url), "utf8");
  const layers = JSON.parse(
    doc.split("### 按图层左右分屏")[1].split("```json")[2].split("```")[0],
  );
  const manager = new VectorTileLayerManager();
  manager.setStyle({
    sources: { plots: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers,
  });
  manager.setStyle(manager.getStyle());
  const directions = () =>
    manager.getStyle().layers.map((rule) => rule.splitDirection);
  assert.deepEqual(directions(), ["left", "right"]);
  const replacement = { ...layers[0] };
  delete replacement.splitDirection;
  manager.setLayerStyle(replacement.id, replacement, false);
  assert.deepEqual(directions(), ["none", "right"]);
  manager.removeAll();
});

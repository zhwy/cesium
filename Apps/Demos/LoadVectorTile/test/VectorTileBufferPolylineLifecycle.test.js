import assert from "node:assert/strict";
import test from "node:test";
import BufferPolyline from "../../../../packages/engine/Source/Scene/BufferPolyline.js";
import BufferPolylineMaterial from "../../../../packages/engine/Source/Scene/BufferPolylineMaterial.js";
import VectorTileBufferPolygonGeometry from "../src/VectorTileBufferPolygonGeometry.js";
import VectorTileBufferPolylineGeometry from "../src/VectorTileBufferPolylineGeometry.js";
import VectorTileDiagnostics from "../src/VectorTileDiagnostics.js";
import VectorTileFeatureStateStore from "../src/VectorTileFeatureStateStore.js";
import VectorTileLineBucket from "../src/VectorTileLineBucket.js";
import VectorTilePickRegistry from "../src/VectorTilePickRegistry.js";
import VectorTilePrimitiveBucket from "../src/VectorTilePrimitiveBucket.js";
import createPrimitiveBucket from "../src/createVectorTilePrimitiveBucket.js";

const square = [0, 0, 2, 0, 2, 2, 0, 2, 0, 0];
const hole = [0.5, 0.5, 0.5, 1, 1, 1, 1, 0.5, 0.5, 0.5];

function createLayer() {
  return {
    features: [
      { id: 7, sourceFeatureIndex: 4, properties: { kind: "road" } },
      { id: 8, properties: { kind: "park" } },
    ],
    points: {
      positions: new Float64Array(),
      featureIndices: new Uint32Array(),
    },
    lines: {
      positions: Float64Array.from([0, 0, 1, 0, 1, 0, 2, 1]),
      offsets: new Uint32Array([0, 4]),
      featureIndices: new Uint32Array([0]),
    },
    polygons: {
      positions: Float64Array.from([...square, ...hole]),
      ringOffsets: new Uint32Array([0, 5, 10]),
      polygonOffsets: new Uint32Array([0, 2]),
      featureIndices: new Uint32Array([1]),
    },
  };
}

function lineRule(extra = {}) {
  return {
    id: "road",
    type: "line",
    source: "source",
    sourceLayer: "road",
    useBufferPrimitive: true,
    paint: { "line-color": "#ff0000ff", "line-width": 3 },
    ...extra,
  };
}

function fillRule(extra = {}) {
  return {
    id: "land",
    type: "fill",
    source: "source",
    sourceLayer: "road",
    useBufferPrimitive: true,
    paint: {
      "fill-color": "#00ff0080",
      "fill-outline-color": "#0000ffff",
      "fill-outline-width": 2,
    },
    ...extra,
  };
}

function prepare(layer, rule) {
  if (rule.type === "fill") {
    layer.bufferPolygons = [
      VectorTileBufferPolygonGeometry.prepareLayer(
        layer,
        VectorTileBufferPolygonGeometry.getParameters(rule),
      ),
    ];
  }
  layer.bufferPolylines = VectorTileBufferPolylineGeometry.createRequests([
    rule,
  ]).map((request) =>
    VectorTileBufferPolylineGeometry.prepareLayer(layer, request),
  );
}

function frame(frameNumber) {
  return { frameNumber, mode: 3, passes: { render: false, pick: false } };
}

function fill(primitive) {
  const update = primitive.collection.update;
  primitive.collection.update = () => {};
  for (let n = 1; !primitive.ready; n++) {
    primitive.update(frame(n));
  }
  primitive.collection.update = update;
}

function material(primitive, index) {
  return primitive.collection
    .get(index, new BufferPolyline())
    .getMaterial(new BufferPolylineMaterial());
}

function createScene() {
  const marks = [];
  const removals = [];
  return {
    marks,
    removals,
    requestRender() {},
    vectorProvider: {
      markForFrame: (...args) => marks.push(args),
      remove: (collection) => removals.push(collection),
    },
  };
}

test("基线：新线分组的有效片段与旧 line 桶实例一一对应", () => {
  const layer = createLayer();
  const rule = lineRule({ paint: { "line-color": "#ff0000ff" } });
  prepare(layer, rule);
  const legacy = new VectorTileLineBucket(
    { ...rule, useBufferPrimitive: false },
    { featureTable: layer.features, asynchronous: false },
  ).build(layer.lines, 4, { polygons: layer.polygons });
  const count = legacy.primitives[0].geometryInstances.length;
  assert.equal(count, 3);
  assert.equal(layer.bufferPolylines[0].featureIndices.length, count);
  assert.deepEqual([...layer.bufferPolylines[0].featureIndices], [1, 1, 0]);
  // 默认颜色与宽度：未配置时分别为黄色和 2。
  const bucket = createPrimitiveBucket(layer, lineRule({ paint: {} }), 4, {
    featureTable: layer.features,
  });
  fill(bucket.primitives[0]);
  assert.equal(material(bucket.primitives[0], 0).width, 2);
  assert.equal(material(bucket.primitives[0], 0).color.green, 1);
  bucket.destroy();
  legacy.destroy();
});

test("隐藏预热不提交，贴地只在可见就绪时标记，缺 provider 明确失败", () => {
  const layer = createLayer();
  const rule = lineRule({ terrain: { clampToGround: true } });
  prepare(layer, rule);
  const scene = createScene();
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    featureTable: layer.features,
    scene,
  });
  const primitive = bucket.primitives[0];
  primitive.show = false;
  primitive.update(frame(1));
  assert.equal(primitive.filling, true);
  primitive.show = true;
  primitive.submitForFrame(frame(1));
  assert.equal(scene.marks.length, 0);
  fill(primitive);
  primitive.submitForFrame(frame(2));
  assert.equal(scene.marks.length, 1);
  primitive.show = false;
  primitive.submitForFrame(frame(3));
  assert.equal(scene.marks.length, 1);
  primitive.show = true;
  primitive._scene = {};
  assert.throws(() => primitive.submitForFrame(frame(4)), /vectorProvider/);
  primitive._scene = scene;
  bucket.destroy();
  bucket.destroy();
  assert.equal(scene.removals.length, 1);
});

test("填充中取消释放准备缓冲并归零计数，重复销毁安全", () => {
  const layer = createLayer();
  const rule = lineRule();
  prepare(layer, rule);
  const diagnostics = new VectorTileDiagnostics(true);
  let current = true;
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    featureTable: layer.features,
    diagnostics,
    isCurrent: () => current,
    bufferPolygonBudget: { frameNumber: undefined, spent: 0 },
  });
  const primitive = bucket.primitives[0];
  const update = primitive.collection.update;
  primitive.collection.update = () => {};
  // 预算为 0 时只推进状态而不填充，模拟部分填充。
  primitive._budget.frameNumber = 1;
  primitive._budget.spent = 100;
  primitive.update(frame(1));
  assert.equal(primitive.filling, true);
  assert.ok(diagnostics.snapshot().gauges.bufferPolylinePreparedBytes > 0);
  assert.equal(diagnostics.snapshot().gauges.pendingBufferPolylines, 3);
  current = false;
  primitive.update(frame(2));
  primitive.collection.update = update;
  assert.equal(primitive.isDestroyed(), true);
  const { gauges, counters } = diagnostics.snapshot();
  assert.equal(counters.cancelledBufferPolylineBuilds, 1);
  assert.equal(gauges.pendingBufferPolylines, 0);
  assert.equal(gauges.bufferPolylinePreparedBytes, 0);
  assert.equal(gauges.residentBufferPolylines, 0);
  assert.equal(gauges.residentBufferPolylineBytes, 0);
  bucket.destroy();
});

test("填充中颜色变化：已填入原地更新，未填入取最新颜色", () => {
  const layer = createLayer();
  const rule = lineRule();
  prepare(layer, rule);
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    featureTable: layer.features,
    bufferPolygonBudget: { frameNumber: undefined, spent: 0 },
  });
  const primitive = bucket.primitives[0];
  primitive.collection.update = () => {};
  // 只填入第一个片段。
  const original = primitive._indices;
  primitive._indices = original.subarray(0, 1);
  primitive.update(frame(1));
  primitive._indices = original;
  primitive._next = 1;
  primitive._prepared = primitive._prepared ?? layer.bufferPolylines[0];
  assert.equal(
    primitive.setColor(0, { red: 0, green: 0, blue: 1, alpha: 1 }),
    true,
  );
  assert.equal(
    primitive.setColor(2, { red: 0, green: 0, blue: 1, alpha: 1 }),
    false,
  );
  bucket.styleRule = lineRule({ paint: { "line-color": "#00ff00ff" } });
  assert.equal(bucket._evaluateLineColor(0).green, 1);
  bucket.destroy();
});

test("fill 与 outline 颜色/状态独立，外环与洞拾取同一要素，关闭拾取不登记", () => {
  const layer = createLayer();
  const rule = fillRule({
    paint: {
      "fill-color": "#00ff0080",
      "fill-outline-color": [
        "case",
        ["boolean", ["feature-state", "hover"], false],
        "#ffffffff",
        ["coalesce", ["config", "outline"], "#0000ffff"],
      ],
      "fill-outline-width": 2,
    },
  });
  prepare(layer, rule);
  const registry = new VectorTilePickRegistry();
  const store = new VectorTileFeatureStateStore();
  const styleConfig = new Map([["outline", "blue"]]);
  const vectorTile = { x: 1, y: 2, level: 4, primitives: {}, buckets: {} };
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    allowPicking: true,
    featureTable: layer.features,
    featureStateStore: store,
    styleConfig,
    vectorTile,
    sourceId: "source",
    pickRegistry: registry,
    pickProperties: ["kind"],
  });
  VectorTilePrimitiveBucket.storeVectorTileBucket(vectorTile, bucket, rule);
  const outline = bucket.primitiveRecords.find(
    (record) => record.role === "buffer-fill-outline",
  ).primitive;
  fill(bucket.primitives[0]);
  fill(outline);
  assert.equal(material(bucket.primitives[0], 0).color.alpha < 1, true);
  assert.equal(material(outline, 0).width, 2);
  assert.equal(material(outline, 0).color.blue, 1);
  assert.equal(material(outline, 0).color.red, 0);
  styleConfig.set("outline", "red");
  assert.equal(
    bucket.applyConfigColors({
      configRevision: 1,
      configColorRevisions: new Map([["paint.fill-outline-color", 1]]),
    }),
    true,
  );
  assert.equal(material(outline, 0).color.red, 1);
  assert.equal(material(outline, 0).color.blue, 0);
  assert.equal(material(bucket.primitives[0], 0).color.red, 0);
  const ids = [0, 1].map(
    (i) =>
      registry.resolve(
        outline.collection.get(i, new BufferPolyline()).pickObject,
      ).id,
  );
  assert.deepEqual(ids, [8, 8]);
  store.set({ sourceLayer: "road", id: 8 }, { hover: true });
  bucket.applyFeatureState({ sourceLayer: "road", id: 8 });
  assert.equal(material(outline, 0).color.red, 1);
  assert.equal(material(outline, 0).color.green, 1);
  assert.equal(material(bucket.primitives[0], 0).color.red, 0);
  bucket.destroy();

  const noPick = createPrimitiveBucket(layer, rule, 4, {
    allowPicking: false,
    featureTable: layer.features,
  });
  fill(noPick.primitives[1]);
  assert.equal(
    noPick.primitives[1].collection.get(0, new BufferPolyline()).pickObject,
    undefined,
  );
  noPick.destroy();
});

test("轮廓颜色缺少依赖属性时回退，移除轮廓配置时隐藏轮廓图元", () => {
  const layer = createLayer();
  const rule = fillRule();
  prepare(layer, rule);
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    featureTable: layer.features,
    propertyProjection: { retainAll: false, properties: [] },
  });
  const expression = ["get", "kind"];
  const next = fillRule({
    paint: { ...rule.paint, "fill-outline-color": expression },
  });
  const result = bucket.applyStyle(next, 1, {
    changedPaths: ["paint.fill-outline-color"],
  });
  assert.ok(result.fallbackReason);
  const plain = createPrimitiveBucket(layer, rule, 4, {
    featureTable: layer.features,
  });
  const noOutline = fillRule({ paint: { "fill-color": "#00ff0080" } });
  plain.applyStyle(noOutline, 1, {
    changedPaths: ["paint.fill-outline-color"],
  });
  assert.equal(plain.primitives[1].show, false);
  bucket.destroy();
  plain.destroy();
});

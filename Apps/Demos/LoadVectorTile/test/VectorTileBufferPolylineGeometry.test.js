import assert from "node:assert/strict";
import test from "node:test";
import ArcType from "../../../../packages/core/Source/ArcType.js";
import Cartesian3 from "../../../../packages/core/Source/Cartesian3.js";
import Matrix4 from "../../../../packages/core/Source/Matrix4.js";
import BufferPolyline from "../../../../packages/engine/Source/Scene/BufferPolyline.js";
import BufferPolylineMaterial from "../../../../packages/engine/Source/Scene/BufferPolylineMaterial.js";
import VectorTileBufferPolylineGeometry from "../src/VectorTileBufferPolylineGeometry.js";
import VectorTileBufferPolylineBucket from "../src/VectorTileBufferPolylineBucket.js";
import VectorTileGeometryUtils from "../src/VectorTileGeometryUtils.js";
import VectorTileGeometryPlacementUtils from "../src/VectorTileGeometryPlacementUtils.js";
import VectorTilePrimitiveBucket from "../src/VectorTilePrimitiveBucket.js";
import VectorTilePickRegistry from "../src/VectorTilePickRegistry.js";
import VectorTileFeatureStateStore from "../src/VectorTileFeatureStateStore.js";
import VectorTileDiagnostics from "../src/VectorTileDiagnostics.js";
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

function createLineRule(extra = {}) {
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

function createFillRule(extra = {}) {
  return {
    id: "land",
    type: "fill",
    source: "source",
    sourceLayer: "road",
    useBufferPrimitive: true,
    paint: {
      "fill-color": "#00ff00ff",
      "fill-outline-color": "#0000ffff",
      "fill-outline-width": 2,
    },
    ...extra,
  };
}

function prepare(layer, rule, tileBounds) {
  layer.bufferPolylines = VectorTileBufferPolylineGeometry.createRequests([
    rule,
  ]).map((request) =>
    VectorTileBufferPolylineGeometry.prepareLayer(layer, request, tileBounds),
  );
  return layer.bufferPolylines;
}

function segmentCount(group) {
  return group.featureIndices.length;
}

function fillAll(bucket, index = 0) {
  const primitive = bucket.primitives[index];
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

test("线请求按来源独立去重，未配置轮廓的 fill 和旧后端不准备", () => {
  const rules = [
    createLineRule(),
    createLineRule({ filter: ["==", ["get", "kind"], "road"] }),
    createLineRule({ terrain: { clampToGround: true } }),
    createLineRule({ terrain: { clampToGround: true, heightOffset: 5 } }),
    createFillRule(),
    createFillRule({ paint: { "fill-color": "#00ff00ff" } }),
    createLineRule({ useBufferPrimitive: false }),
    { ...createLineRule(), type: "circle" },
  ];
  assert.deepEqual(VectorTileBufferPolylineGeometry.createRequests(rules), [
    {
      sourceLayer: "road",
      source: "line",
      ground: false,
      height: 0,
      arcType: ArcType.GEODESIC,
    },
    {
      sourceLayer: "road",
      source: "line",
      ground: true,
      height: 0,
      arcType: ArcType.GEODESIC,
    },
    {
      sourceLayer: "road",
      source: "line",
      ground: false,
      height: 5,
      arcType: ArcType.GEODESIC,
    },
    {
      sourceLayer: "road",
      source: "outline",
      ground: false,
      height: 0,
      arcType: ArcType.GEODESIC,
    },
  ]);
});

test("线与 Polygon 环分别成片段，洞不与外环相连，来源映射保留", () => {
  const layer = createLayer();
  const [group] = prepare(layer, createLineRule({ paint: {} }));
  assert.equal(segmentCount(group), 3);
  assert.deepEqual([...group.geometryTypes], [3, 3, 2]);
  assert.deepEqual([...group.geometryIndices], [0, 0, 0]);
  assert.deepEqual([...group.featureIndices], [1, 1, 0]);
  // 线中的重复点被清理：4 个输入点只剩 3 个，经 1° 加密后顶点更多。
  assert.ok(group.vertexOffsets[3] > group.vertexOffsets[2] + 2);
  // 局部坐标相对原点，量级远小于地心坐标。
  assert.ok(Math.max(...group.positions.map(Math.abs)) < 1e6);
});

test("完整环闭合，边界剔除后的片段保持开放且不重新闭合", () => {
  const bounds = { west: 0, east: 2, south: 0, north: 2 };
  const clipped = VectorTileBufferPolylineGeometry.createRingSegments(
    square,
    bounds,
  );
  assert.equal(clipped.length, 0);
  const interior = [0.5, 0.5, 1.5, 0.5, 1.5, 1.5, 0.5, 1.5, 0.5, 0.5];
  const closed = VectorTileBufferPolylineGeometry.createRingSegments(
    interior,
    bounds,
  );
  assert.equal(closed.length, 1);
  assert.deepEqual(closed[0].slice(0, 2), closed[0].slice(-2));
  const partial = VectorTileBufferPolylineGeometry.createRingSegments(
    [0, 0, 2, 0, 2, 1, 0, 1, 0, 0],
    bounds,
  );
  assert.equal(partial.length, 1);
  assert.notDeepEqual(partial[0].slice(0, 2), partial[0].slice(-2));
  assert.equal(
    VectorTileBufferPolylineGeometry.createRingSegments([1, 1, 1, 1], bounds)
      .length,
    0,
  );
  // 无 tileBounds 的开放环被闭合。
  const open = VectorTileBufferPolylineGeometry.createRingSegments(
    [0, 0, 1, 0, 1, 1],
    undefined,
  );
  assert.deepEqual(open[0].slice(0, 2), open[0].slice(-2));
});

test("NONE 不加密，贴地稀疏长线加密并受顶点上限约束", () => {
  const line = [0, 0, 60, 0];
  const none = VectorTileBufferPolylineGeometry.createWorldPositions(line, {
    ground: false,
    height: 10,
    arcType: ArcType.NONE,
  });
  assert.equal(none.length, 6);
  const ground = VectorTileBufferPolylineGeometry.createWorldPositions(line, {
    ground: true,
    height: 0,
    arcType: ArcType.GEODESIC,
  });
  assert.ok(ground.length / 3 > 100);
  assert.ok(ground.length / 3 <= 4096);
  const rhumb = VectorTileBufferPolylineGeometry.createWorldPositions(line, {
    ground: true,
    height: 0,
    arcType: ArcType.RHUMB,
  });
  assert.ok(rhumb.length / 3 > 100);
  assert.ok(rhumb.length / 3 <= 4096);
  const raised = VectorTileBufferPolylineGeometry.createWorldPositions(
    [0, 0, 1, 0],
    { ground: false, height: 1000, arcType: ArcType.GEODESIC },
  );
  assert.ok(Cartesian3.magnitude(Cartesian3.fromArray(raised)) > 6378137 + 900);
});

test("主线程 filter 回退筛选并重映射 geometry 与 feature", () => {
  const layer = createLayer();
  const [group] = prepare(layer, createLineRule({ paint: {} }));
  const filtered = VectorTileBufferPolylineGeometry.filterGroups(
    [group],
    {
      sourceGeometryIndices: new Uint32Array([0]),
    },
    { sourceGeometryIndices: new Uint32Array([]) },
  )[0];
  assert.equal(segmentCount(filtered), 1);
  assert.deepEqual([...filtered.geometryTypes], [2]);
  assert.equal(
    filtered.positions.length,
    group.positions.length - group.vertexOffsets[2] * 3,
  );
  assert.deepEqual([...filtered.origin], [...group.origin]);
});

test("独立线桶按片段填充、宽度/颜色写入、拾取和销毁", () => {
  const layer = createLayer();
  const rule = createLineRule({
    paint: { "line-color": "#ff0000ff", "line-width": 3 },
  });
  prepare(layer, rule);
  const registry = new VectorTilePickRegistry();
  const diagnostics = new VectorTileDiagnostics(true);
  const vectorTile = { x: 1, y: 2, level: 4, primitives: {}, buckets: {} };
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    allowPicking: true,
    diagnostics,
    featureTable: layer.features,
    vectorTile,
    sourceId: "source",
    pickRegistry: registry,
    pickProperties: ["kind"],
  });
  assert.ok(bucket instanceof VectorTileBufferPolylineBucket);
  VectorTilePrimitiveBucket.storeVectorTileBucket(vectorTile, bucket, rule);
  const primitive = bucket.primitives[0];
  const collection = primitive.collection;
  assert.equal(collection.primitiveCount, 0);
  assert.equal(collection.primitiveCountMax, 3);
  fillAll(bucket);
  assert.equal(collection.primitiveCount, 3);
  assert.equal(collection.vertexCountMax, collection.vertexCount);
  const polyline = collection.get(2, new BufferPolyline());
  const material = polyline.getMaterial(new BufferPolylineMaterial());
  assert.equal(material.width, 3);
  assert.equal(material.color.red, 1);
  assert.ok(
    Cartesian3.magnitude(
      Matrix4.multiplyByPoint(
        collection.modelMatrix,
        Cartesian3.fromArray(polyline.getPositions()),
        new Cartesian3(),
      ),
    ) > 6e6,
  );
  const picked = collection.get(0, new BufferPolyline()).pickObject;
  const resolved = registry.resolve(picked);
  assert.equal(resolved.id, 8);
  assert.equal(registry.resolve(polyline.pickObject).id, 7);
  assert.equal(diagnostics.snapshot().gauges.pendingBufferPolylines, 0);
  assert.equal(diagnostics.snapshot().gauges.bufferPolylinePreparedBytes, 0);
  assert.equal(primitive.setColor(99, material.color), false);
  bucket.destroy();
  assert.equal(primitive.isDestroyed(), true);
  assert.equal(registry.resolve(picked), undefined);
  assert.equal(diagnostics.snapshot().gauges.residentBufferPolylines, 0);
});

test("宽度非有限回退默认值，0 或负宽度跳过", () => {
  for (const [width, expected] of [
    ["abc", 2],
    [0, 0],
    [-1, 0],
  ]) {
    const layer = createLayer();
    const rule = createLineRule({ paint: { "line-width": width } });
    prepare(layer, rule);
    const bucket = createPrimitiveBucket(layer, rule, 4, {
      featureTable: layer.features,
    });
    if (expected === 0) {
      assert.equal(bucket.length, 0);
    } else {
      fillAll(bucket);
      const material = bucket.primitives[0].collection
        .get(0, new BufferPolyline())
        .getMaterial(new BufferPolylineMaterial());
      assert.equal(material.width, expected);
    }
    bucket.destroy();
  }
});

test("颜色原地更新和 feature-state 只影响对应片段", () => {
  const layer = createLayer();
  layer.features[1].id = 8;
  const rule = createLineRule({
    paint: {
      "line-color": [
        "case",
        ["boolean", ["feature-state", "hover"], false],
        "#ffffffff",
        ["config", "theme"],
      ],
    },
  });
  prepare(layer, rule);
  const store = new VectorTileFeatureStateStore();
  const styleConfig = new Map([["theme", "red"]]);
  const bucket = createPrimitiveBucket(layer, rule, 4, {
    featureTable: layer.features,
    featureStateStore: store,
    styleConfig,
  });
  fillAll(bucket);
  assert.ok(bucket.getFeatureStateKeys().length > 0);
  store.set({ sourceLayer: "road", id: 8 }, { hover: true });
  bucket.applyFeatureState({ sourceLayer: "road", id: 8 });
  const collection = bucket.primitives[0].collection;
  const colorOf = (i) =>
    collection
      .get(i, new BufferPolyline())
      .getMaterial(new BufferPolylineMaterial()).color;
  assert.equal(colorOf(0).green, 1);
  assert.equal(colorOf(2).red, 1);
  styleConfig.set("theme", "blue");
  const state = {
    configRevision: 1,
    configColorRevisions: new Map([["paint.line-color", 1]]),
  };
  assert.equal(bucket.applyConfigColors(state), true);
  assert.equal(colorOf(0).green, 1);
  assert.equal(colorOf(2).red, 0);
  assert.equal(colorOf(2).blue, 1);
  assert.equal(bucket.primitives[0].setColor(2, colorOf(2), true), false);
  bucket.destroy();
});

test("工厂在缺少线准备结果时明确失败", () => {
  const layer = createLayer();
  assert.throws(
    () =>
      createPrimitiveBucket(layer, createLineRule(), 4, {
        featureTable: layer.features,
      }),
    /缺少 Worker 线准备结果/,
  );
  assert.ok(VectorTileGeometryUtils);
});

test("样式过滤回退同步压缩线分组的 geometry 与 feature 映射", () => {
  const layer = createLayer();
  prepare(layer, createLineRule({ paint: {} }));
  layer.featureCount = 2;
  const result = VectorTileGeometryPlacementUtils.filterPackedLayerByStyleRules(
    layer,
    [{ type: "line", filter: ["==", ["get", "kind"], "park"] }],
    4,
  );
  const group = result.bufferPolylines[0];
  assert.deepEqual([...group.geometryTypes], [3, 3]);
  assert.deepEqual([...group.featureIndices], [0, 0]);
  assert.deepEqual(
    result.features.map((feature) => feature.id),
    [8],
  );
  assert.ok(
    VectorTileBufferPolylineGeometry.getTransferableBuffers({
      road: result,
    }).length > 0,
  );
});

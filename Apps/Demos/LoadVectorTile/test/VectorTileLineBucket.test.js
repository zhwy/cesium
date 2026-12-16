import assert from "node:assert/strict";
import VectorTileSplitter from "../src/VectorTileSplitter.js";
import VectorTileBufferPolylineBucket from "../src/VectorTileBufferPolylineBucket.js";
import VectorTileBufferPolylineGeometry from "../src/VectorTileBufferPolylineGeometry.js";

if (!globalThis.HTMLCanvasElement) {
  globalThis.HTMLCanvasElement = class HTMLCanvasElement {};
}
if (!globalThis.HTMLImageElement) {
  globalThis.HTMLImageElement = class HTMLImageElement {};
}
if (!globalThis.ImageBitmap) {
  globalThis.ImageBitmap = class ImageBitmap {};
}
if (!globalThis.OffscreenCanvas) {
  globalThis.OffscreenCanvas = class OffscreenCanvas {};
}

class FakeGroundPolylinePrimitive {
  constructor(options) {
    this.options = options;
  }
}

const { default: VectorTileLineBucket } =
  await import("../src/VectorTileLineBucket.js");

{
  const diagnostics = createDiagnostics();
  const bucket = new VectorTileLineBucket(
    {
      id: "roads",
      type: "line",
      sourceLayer: "roads",
      filter: ["==", ["get", "kind"], "main"],
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["get", "width"],
      },
      terrain: {
        heightOffset: 5,
      },
    },
    {
      allowPicking: true,
      asynchronous: false,
      diagnostics,
    },
  ).build(
    {
      positions: new Float64Array([100, 20, 101, 21, 120, 30, 121, 31]),
      offsets: new Uint32Array([0, 2, 4]),
      metadata: [
        {
          id: 1,
          properties: {
            kind: "main",
            color: "#3366ffff",
            width: 4,
          },
        },
        {
          id: 2,
          properties: {
            kind: "minor",
            color: "#999999ff",
            width: 1,
          },
        },
      ],
    },
    6,
  );

  assert.equal(bucket.length, 1);
  assert.equal(bucket.primitives[0].constructor.name, "Primitive");
  assert.equal(diagnostics.counts.createdGeometryInstances, 1);
  assert.equal(diagnostics.counts.createdPrimitives, 1);
  console.log(
    "✓ build filtered line primitives with expression-driven style values",
  );
}

{
  const diagnostics = createDiagnostics();
  const bucket = new VectorTileLineBucket(
    {
      id: "roads-ground",
      type: "line",
      sourceLayer: "roads",
      paint: {
        "line-color": "#ff0000ff",
        "line-width": 2,
      },
      terrain: {
        clampToGround: true,
      },
    },
    {
      diagnostics,
      createGroundPolylinePrimitive: (options) =>
        new FakeGroundPolylinePrimitive(options),
    },
  ).build(
    {
      positions: new Float64Array([100, 20, 101, 21]),
      offsets: new Uint32Array([0, 2]),
      metadata: [{ properties: {} }],
    },
    4,
  );

  assert.equal(bucket.length, 1);
  assert.ok(bucket.primitives[0] instanceof FakeGroundPolylinePrimitive);
  assert.equal(diagnostics.counts.createdGroundPolylinePrimitives, 1);
  assert.equal(diagnostics.counts.createdPrimitives, 1);
  console.log(
    "✓ build ground polyline primitives when terrain clamp is enabled",
  );
}

{
  const diagnostics = createDiagnostics();
  const bucket = new VectorTileLineBucket(
    {
      id: "roads-packed",
      splitDirection: "right",
      type: "line",
      sourceLayer: "roads",
      filter: ["==", ["get", "kind"], "main"],
      paint: {
        "line-color": "#00ff00aa",
        "line-width": 3,
      },
    },
    {
      diagnostics,
      renderBackend: "packed",
      packedMinimumInstances: 2,
    },
  ).build(
    {
      positions: new Float64Array([
        100, 20, 101, 21, 110, 22, 111, 23, 120, 24, 121, 25,
      ]),
      offsets: new Uint32Array([0, 2, 4, 6]),
      metadata: [
        { properties: { kind: "main" } },
        { properties: { kind: "main" } },
        { properties: { kind: "minor" } },
      ],
    },
    5,
  );

  assert.equal(bucket.length, 1);
  assert.deepEqual(
    bucket.primitiveRecords.map((record) => record.role),
    ["packed-line"],
  );
  assert.equal(bucket.primitiveRecords[0].instanceFeatureIndices, undefined);
  const { appearance } = bucket.primitives[0];
  const source = appearance.getFragmentShaderSource();
  assert.match(source, /czm_getMaterial/);
  assert.equal(appearance.uniforms.czm_splitDirection, 1);
  const material = appearance.material;
  bucket.applyStyle(
    {
      ...bucket.styleRule,
      splitDirection: "left",
      paint: { ...bucket.styleRule.paint, "line-color": "#ff0000aa" },
    },
    1,
  );
  assert.equal(appearance.material, material);
  assert.equal(material.uniforms.color.red, 1);
  assert.equal(appearance.uniforms.czm_splitDirection, -1);
  assert.equal(appearance.getFragmentShaderSource(), source);
  verifySplitOnly(bucket);
  assert.equal(diagnostics.counts.packedLineBuckets, 1);
  assert.equal(diagnostics.counts.packedSourceGeometries, 2);
  assert.equal(diagnostics.counts.packedCombinedGeometries, 1);
  assert.equal(diagnostics.counts.createdPrimitives, 1);
  console.log(
    "✓ build packed line primitives only for filtered matching features",
  );
}

{
  const diagnostics = createDiagnostics();
  const bucket = new VectorTileLineBucket(
    {
      id: "roads-fallback",
      splitDirection: "left",
      type: "line",
      sourceLayer: "roads",
      paint: {
        "line-color": ["config", "theme"],
        "line-width": 3,
      },
      terrain: {
        clampToGround: true,
        heightOffset: 2,
      },
    },
    {
      diagnostics,
      renderBackend: "packed",
      packedMinimumInstances: 1,
      styleConfig: new Map([["theme", "#ff00ffff"]]),
    },
  ).build(
    {
      positions: new Float64Array([100, 20, 101, 21]),
      offsets: new Uint32Array([0, 2]),
      metadata: [{ properties: { color: "#ff00ffff" } }],
    },
    5,
  );

  assert.equal(bucket.length, 1);
  assert.equal(bucket.primitives[0].constructor.name, "Primitive");
  assert.equal(bucket.primitiveRecords[0].role, "line");
  assert.equal(bucket.primitives[0].appearance.uniforms.czm_splitDirection, -1);
  assert.deepEqual(
    [...bucket.primitives[0].geometryInstances[0].attributes.color.value],
    [255, 0, 255, 255],
  );
  assert.equal(diagnostics.counts.groundHeightOffsetFallbacks, 1);
  assert.equal(diagnostics.counts.packedLineBuckets ?? 0, 0);
  console.log(
    "✓ skip packed path and record fallback when ground offset is unsupported",
  );
}

{
  const diagnostics = createDiagnostics();
  const bucket = new VectorTileLineBucket(
    {
      id: "regions-outline",
      type: "line",
      sourceLayer: "regions",
      paint: {
        "line-color": "#ffcc00ff",
        "line-width": 5,
      },
      terrain: {
        heightOffset: 10,
      },
    },
    {
      allowPicking: true,
      asynchronous: false,
      diagnostics,
    },
  ).build(
    {
      positions: new Float64Array([100, 20, 101, 21]),
      offsets: new Uint32Array([0, 2]),
      metadata: [{ id: 1, properties: {} }],
    },
    5,
    {
      polygons: {
        positions: new Float64Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0]),
        ringOffsets: new Uint32Array([0, 5]),
        polygonOffsets: new Uint32Array([0, 1]),
        metadata: [{ id: 2, properties: {} }],
      },
    },
  );

  assert.equal(bucket.length, 1);
  assert.equal(bucket.primitives[0].constructor.name, "Primitive");
  assert.equal(bucket.primitiveRecords[0].role, "line");
  assert.deepEqual(
    [...bucket.primitiveRecords[0].instanceFeatureIndices],
    [0, 0],
  );
  console.log(
    "✓ render polygon outline instances alongside ordinary line geometry",
  );
}

{
  // 同一条跨线几何交给三种后端，模拟 Demo 拖动和边界拾取。
  const lines = {
    positions: new Float64Array([100, 20, 101, 21]),
    offsets: new Uint32Array([0, 2]),
    featureIndices: new Uint32Array([0]),
  };
  const rule = {
    id: "roads",
    type: "line",
    paint: { "line-color": "#00ff00ff" },
  };
  const options = { featureTable: [{ properties: {} }] };
  const ordinary = new VectorTileLineBucket(
    { ...rule, splitDirection: "left" },
    options,
  ).build(lines, 5);
  const packed = new VectorTileLineBucket(
    { ...rule, splitDirection: "right" },
    {
      ...options,
      renderBackend: "packed",
      packedMinimumInstances: 1,
    },
  ).build(lines, 5);
  const bufferRule = {
    ...rule,
    useBufferPrimitive: true,
    splitDirection: "none",
  };
  const bufferPolylines = VectorTileBufferPolylineGeometry.createRequests([
    bufferRule,
  ]).map((request) =>
    VectorTileBufferPolylineGeometry.prepareLayer(
      { lines, polygons: { polygonOffsets: new Uint32Array([0]) } },
      request,
    ),
  );
  const buffer = new VectorTileBufferPolylineBucket(bufferRule, options).build(
    lines,
    5,
    { bufferPolylines },
  );
  let renders = 0;
  const scene = {
    requestRender() {
      renders++;
    },
  };
  let hover = "roads";
  VectorTileSplitter.move(scene, 0.4, (target) => {
    hover = target;
  });
  assert.equal(hover, undefined);
  assert.equal(renders, 1);
  assert.equal(scene.splitPosition, 0.4);
  assert.equal(
    VectorTileSplitter.pickWidth(320, 800, 1600, scene.splitPosition),
    1,
  );
  assert.equal(
    ordinary.primitives[0].appearance.uniforms.czm_splitDirection,
    -1,
  );
  assert.equal(packed.primitives[0].appearance.uniforms.czm_splitDirection, 1);
  assert.equal(buffer.primitives[0].collection.splitDirection, 0);
  for (const bucket of [ordinary, packed, buffer]) {
    bucket.destroy();
  }
}
console.log("VectorTileLineBucket tests passed.");

{
  const bucket = new VectorTileLineBucket(
    { id: "pickable", type: "line", splitDirection: "right", paint: {} },
    { renderBackend: "packed", packedMinimumInstances: 1, allowPicking: true },
  ).build(
    {
      positions: new Float64Array([100, 20, 101, 21]),
      offsets: new Uint32Array([0, 2]),
      metadata: [{ properties: {} }],
    },
    5,
  );
  assert.equal(bucket.primitiveRecords[0].role, "line");
  assert.equal(bucket.primitives[0].appearance.uniforms.czm_splitDirection, 1);
  verifySplitOnly(bucket);
  const next = { ...bucket.styleRule, paint: { "line-color": "#ff0000ff" } };
  const colorPlan = { changedPaths: ["paint.line-color"] };
  assert.equal(bucket.applyStyle(next, 6, colorPlan).pendingReady, true);
  const attrs = { color: new Uint8Array(4) };
  const primitive = bucket.primitives[0];
  Object.defineProperty(primitive, "ready", { value: true });
  primitive.getGeometryInstanceAttributes = () => attrs;
  const result = bucket.applyStyle({ ...next, splitDirection: "left" }, 7, {
    changedPaths: ["splitDirection"],
  });
  assert.equal(result.instanceUpdates, 1);
  assert.deepEqual([...attrs.color], [255, 0, 0, 255]);
  assert.equal(primitive.appearance.uniforms.czm_splitDirection, -1);
}

function verifySplitOnly(bucket) {
  const progress = {};
  bucket._pendingConfigColors = progress;
  const rebuild = bucket._rebuildFeatureStateBindings;
  bucket._rebuildFeatureStateBindings = () => assert.fail("unexpected reindex");
  let revision = 1;
  for (const [splitDirection, expected] of [
    ["right", 1],
    ["right", 1],
    ["left", -1],
    ["none", 0],
  ]) {
    const result = bucket.applyStyle(
      { ...bucket.styleRule, splitDirection },
      ++revision,
      { changedPaths: ["splitDirection"] },
    );
    assert.equal(result.instanceUpdates, 0);
    assert.equal(bucket._pendingConfigColors, progress);
    assert.equal(
      bucket.primitives[0].appearance.uniforms.czm_splitDirection,
      expected,
    );
  }
  bucket._rebuildFeatureStateBindings = rebuild;
}

function createDiagnostics() {
  return {
    counts: {},
    increment(name, value = 1) {
      this.counts[name] = (this.counts[name] ?? 0) + value;
    },
    startTimer() {
      return 0;
    },
    recordDuration() {},
  };
}

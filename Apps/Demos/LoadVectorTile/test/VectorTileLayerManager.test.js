import assert from "node:assert/strict";
import ImageryState from "../../../../packages/engine/Source/Scene/ImageryState.js";
import QuadtreeTile from "../../../../packages/engine/Source/Scene/QuadtreeTile.js";
import VectorSurfaceTile from "../src/VectorSurfaceTile.js";
import VectorTileStyleExpressionUtils from "../src/VectorTileStyleExpressionUtils.js";

const Cesium = await import("../../../../Build/CesiumUnminified/index.js");
const { default: VectorTileLayerManager } =
  await import("../src/VectorTileLayerManager.js");

{
  let renders = 0;
  const manager = new VectorTileLayerManager({
    scene: { requestRender: () => renders++ },
  });
  const context = { config: manager._styleConfig };
  const ids = [7, 3, 7];
  const config = ["config", "plotIds"];
  const evaluate = (expression) =>
    VectorTileStyleExpressionUtils.evaluateVectorStyleExpression(
      expression,
      context,
    );

  assert.equal(manager.setConfigProperty("plotIds", ids), true);
  const snapshot = evaluate(config);
  ids[0] = 9;
  assert.equal(manager.setConfigProperty("plotIds", [7, 3, 7]), false);
  assert.equal(evaluate(config), snapshot);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.deepEqual(snapshot, [7, 3, 7]);
  assert.equal(evaluate(["in", 7, config]), true);
  assert.equal(evaluate(["in", "7", config]), false);
  assert.equal(evaluate(["in", 9, config]), false);
  assert.equal(evaluate(["in", "3", ["literal", ["3"]]]), true);
  assert.equal(evaluate(["in", "bc", "abc"]), true);
  assert.equal(evaluate(["length", config]), 3);
  assert.equal(evaluate(["at", 1, config]), 3);
  assert.equal(evaluate(["index-of", 7, config, 1]), 2);
  assert.deepEqual(evaluate(["slice", config, 1]), [3, 7]);
  assert.equal(context.config.hasArrayValue(snapshot, 7), true);
  assert.equal(Object.isFrozen(context.config), true);
  for (const value of [true, 0, "", null, { nested: ["red"] }]) {
    assert.equal(manager.setConfigProperty("scalar", value), true);
    assert.deepEqual(evaluate(["config", "scalar"]), value);
    assert.equal(manager.setConfigProperty("scalar", value), false);
  }

  const circular = [];
  circular.push(circular);
  for (const value of [
    undefined,
    NaN,
    Infinity,
    7n,
    () => 7,
    [undefined],
    new Date(),
    circular,
    new Array(1),
  ]) {
    assert.throws(
      () => manager.setConfigProperty("plotIds", value),
      /config value/,
    );
  }
  assert.throws(() => manager.setConfigProperty("", []), /config key/);
  assert.equal(evaluate(config), snapshot);
  assert.equal(manager.setConfigProperty("plotIds", []), true);
  assert.equal(evaluate(["in", 7, config]), false);
  assert.equal(renders, 0);
  console.log("✓ runtime config stores immutable, type-preserving snapshots");
}

for (const replaceStyle of [false, true]) {
  const manager = new VectorTileLayerManager();
  const style = {
    version: 1,
    sources: {
      land: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [createFillRule("land-fill", "land")],
  };
  manager.setStyle(style);
  const quadtree = manager.quadtreePrimitive;
  const roots = QuadtreeTile.createLevelZeroTiles(
    quadtree.tileProvider.tilingScheme,
  );
  quadtree._levelZeroTiles = roots;
  const root = roots[0];
  const child = root.southwestChild;
  for (const tile of [root, child]) {
    quadtree._tileReplacementQueue.markTileRendered(tile);
    VectorSurfaceTile.initialize(tile, manager.vectorTileLayers);
  }
  const rootBinding = root.data.tileVectorTiles[0];
  const readyTile = rootBinding.loadingVectorTile;
  readyTile.state = ImageryState.READY;
  rootBinding.processStateMachine(root, {}, true);
  const loadingTile = child.data.tileVectorTiles[0].loadingVectorTile;

  if (replaceStyle) {
    manager.setStyle(style);
  } else {
    manager.removeAll();
  }

  assert.doesNotThrow(() => quadtree.beginFrame({ passes: { render: true } }));
  assert.equal(readyTile.referenceCount, 0);
  assert.equal(loadingTile.referenceCount, 0);
  assert.equal(readyTile.isDestroyed(), true);
  assert.equal(loadingTile.isDestroyed(), true);
  console.log(
    `✓ ${replaceStyle ? "setStyle" : "removeAll"} releases quadtree references before destroying tiles`,
  );
}

{
  let renders = 0;
  const manager = new VectorTileLayerManager({
    scene: { requestRender: () => renders++ },
  });
  manager.setStyle({
    sources: { demo: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [
      {
        id: "fill",
        type: "fill",
        source: "demo",
        sourceLayer: "features",
        paint: {
          "fill-color": ["config", "theme"],
          "fill-outline-color": ["config", "outline"],
        },
      },
      {
        id: "line",
        type: "line",
        source: "demo",
        sourceLayer: "features",
        paint: { "line-color": ["config", "theme"] },
      },
    ],
  });
  const layer = manager.vectorTileLayers.get(0);
  const fill = layer.getStyleLayerState("fill");
  const line = layer.getStyleLayerState("line");
  const initialRenders = renders;
  manager.setConfigProperty("unreferenced", "red");
  assert.equal(renders, initialRenders);
  manager.setConfigProperty("theme", "red");
  assert.equal(manager.setConfigProperty("theme", "red"), false);
  manager.setConfigProperty("outline", "blue");
  assert.equal(renders, initialRenders + 2);
  assert.equal(fill.configRevision, 2);
  assert.equal(line.configRevision, 1);
  assert.deepEqual(
    [...fill.configColorRevisions],
    [
      ["paint.fill-color", 1],
      ["paint.fill-outline-color", 2],
    ],
  );
}

{
  const provider = createProviderStub("land", [
    createFillRule("land-fill", "land"),
  ]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);

  manager.addLayer("land", {
    id: "land-line",
    type: "line",
    sourceLayer: "countries",
    paint: {
      "line-width": 2,
    },
  });

  assert.equal(runtimeLayer.setStyleCalls.length, 1);
  const updated = runtimeLayer.setStyleCalls[0];
  assert.deepEqual(
    updated.layers.map((layer) => layer.id),
    ["land-fill", "land-line"],
  );
  assert.equal(updated.sources.land.url, "https://example.com/{z}/{x}/{y}.pbf");
  console.log(
    "✓ addLayer appends a style layer to the runtime layer that owns the source",
  );
}

{
  const provider = createProviderStub("land", [
    createFillRule("land-fill", "land"),
  ]);
  const collection = createLayerCollection([]);
  const runtimeLayer = createRuntimeLayer(provider);
  collection.addLayerProvider = (createdProvider, index) => {
    collection.addLayerProviderCalls.push({ createdProvider, index });
    collection._layers.push(runtimeLayer);
    return runtimeLayer;
  };
  collection.addLayerProviderCalls = [];
  const manager = Object.create(VectorTileLayerManager.prototype);
  manager._providersBySourceId = new Map();
  manager._vectorTileLayers = collection;
  manager._diagnostics = {};
  manager._pbfCache = {};
  manager._networkScheduler = {};
  manager._decodeScheduler = {};
  manager._buildScheduler = {};
  manager._scene = {};
  manager._iconImages = {};

  const addedLayer = manager.addLayerProvider(provider, 2);

  assert.equal(addedLayer, runtimeLayer);
  assert.equal(manager.getProvider("land"), provider);
  assert.equal(collection.addLayerProviderCalls.length, 1);
  assert.equal(collection.addLayerProviderCalls[0].createdProvider, provider);
  assert.equal(collection.addLayerProviderCalls[0].index, 2);
  assert.equal(provider._options.sourceId, "land");
  assert.ok(provider._options.styleDocument);
  assert.equal(provider._options.pbfCache, manager._pbfCache);
  assert.equal(provider._pbfCache, manager._pbfCache);
  console.log(
    "✓ addLayerProvider registers provider state and forwards to the collection",
  );
}

{
  const manager = new VectorTileLayerManager({ pbfCacheBytes: 7 });
  assert.equal(manager.pbfCache.maximumBytes, 7);
  assert.throws(
    () => new VectorTileLayerManager({ pbfCacheBytes: -1 }),
    /finite/,
  );
  manager.removeFromScene();
  console.log("✓ manager owns and validates the shared PBF cache budget");
}

{
  let requestRenderCalls = 0;
  let appearanceApplyCalls = 0;
  const manager = new VectorTileLayerManager({
    diagnostics: true,
    scene: {
      requestRender() {
        requestRenderCalls++;
      },
      primitives: {
        remove() {},
      },
    },
  });
  manager._quadtreePrimitive.applyStyleLayerUpdate = () => {
    appearanceApplyCalls++;
  };
  manager.setStyle({
    version: 1,
    sources: {
      land: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [
      {
        ...createFillRule("land-fill", "land"),
        paint: { "fill-color": "#008800" },
      },
    ],
  });
  const runtimeLayer = manager.vectorTileLayers.get(0);
  const contentRevision = runtimeLayer.contentRevision;

  assert.equal(
    manager.setLayerStyle("land-fill", {
      paint: { "fill-color": "#008800" },
    }),
    true,
  );
  assert.equal(requestRenderCalls, 0);
  assert.equal(appearanceApplyCalls, 0);

  manager.setLayerStyle("land-fill", {
    paint: { "fill-color": "#ff0000" },
  });
  assert.equal(runtimeLayer.contentRevision, contentRevision);
  assert.equal(requestRenderCalls, 1);
  assert.equal(appearanceApplyCalls, 1);

  manager.setLayerStyle("land-fill", {
    paint: { "fill-outline-width": 2 },
  });
  assert.equal(runtimeLayer.contentRevision, contentRevision + 1);
  assert.equal(manager.diagnostics.snapshot().counters.styleNoopUpdates, 1);
  manager.removeAll();
  manager.removeFromScene();
  console.log(
    "✓ style no-op and appearance updates avoid content invalidation",
  );
}

{
  const manager = new VectorTileLayerManager({ diagnostics: true });
  manager.setStyle({
    version: 1,
    sources: {
      land: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [
      {
        ...createFillRule("land-fill", "land"),
        paint: { "fill-color": "#ffffffff" },
      },
    ],
  });
  const runtimeLayer = manager.vectorTileLayers.get(0);
  const tile = runtimeLayer.getVectorTileFromCache(0, 0, 0);
  tile.state = Cesium.ImageryState.READY;
  tile.builtStyleLayerIds = new Set(["land-fill"]);
  tile.buckets = {
    "land-fill": {
      getStyleUpdateFallback() {
        return "RENDER_STATE";
      },
      destroy() {},
    },
  };
  tile.primitives = {};
  const contentRevision = runtimeLayer.contentRevision;

  manager.setLayerStyle("land-fill", {
    paint: { "fill-color": "#ffffff77" },
  });
  const snapshot = manager.diagnostics.snapshot();
  assert.equal(runtimeLayer.contentRevision, contentRevision);
  assert.ok(tile.bucketRebuilds["land-fill"]);
  assert.equal(snapshot.counters.styleBucketRebuilds, 1);
  assert.equal(snapshot.counters.styleBucketRenderStateFallbacks, 1);

  tile.releaseReference();
  manager.removeAll();
  manager.removeFromScene();
  console.log("✓ incompatible alpha records a bucket render-state fallback");
}

{
  const manager = new VectorTileLayerManager();
  const handle = {};
  manager._pickRegistry.registerPoint(
    handle,
    {
      featureTable: [
        { id: 5, sourceFeatureIndex: 2, properties: { name: "Picked" } },
      ],
      sourceId: "demo",
      sourceLayer: "places",
      styleLayerId: "place-label",
      tile: { x: 0, y: 1, level: 2 },
      pickProperties: ["name"],
    },
    0,
  );
  assert.equal(
    manager.resolvePickedFeature({ primitive: handle }).properties.name,
    "Picked",
  );
  assert.equal(manager.resolvePickedFeature({ primitive: {} }), undefined);
  manager.removeFromScene();
  console.log("✓ manager synchronously resolves compact pick contexts");
}

{
  const provider = createProviderStub("land", [
    createFillRule("land-fill", "land"),
  ]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);
  runtimeLayer._states = new Map();
  runtimeLayer.setFeatureState = (target, state) => {
    const key = `${target.sourceLayer}:${typeof target.id}:${target.id}`;
    const current = runtimeLayer._states.get(key) ?? {};
    const next = { ...current, ...state };
    if (JSON.stringify(current) === JSON.stringify(next)) {
      return false;
    }
    runtimeLayer._states.set(key, next);
    return true;
  };
  runtimeLayer.getFeatureState = (target) => {
    const key = `${target.sourceLayer}:${typeof target.id}:${target.id}`;
    return { ...(runtimeLayer._states.get(key) ?? {}) };
  };
  runtimeLayer.removeFeatureState = (target, key) => {
    const stateKey = `${target.sourceLayer}:${typeof target.id}:${target.id}`;
    if (!runtimeLayer._states.has(stateKey)) {
      return false;
    }
    if (key === undefined) {
      runtimeLayer._states.delete(stateKey);
      return true;
    }
    const current = runtimeLayer._states.get(stateKey);
    if (!(key in current)) {
      return false;
    }
    const next = { ...current };
    delete next[key];
    runtimeLayer._states.set(stateKey, next);
    return true;
  };

  const target = { source: "land", sourceLayer: "countries", id: 1 };
  assert.equal(manager.setFeatureState(target, { hover: true, rank: 1 }), true);
  assert.equal(manager.setFeatureState(target, { rank: 2 }), true);
  assert.deepEqual(manager.getFeatureState(target), { hover: true, rank: 2 });
  const snapshot = manager.getFeatureState(target);
  snapshot.hover = false;
  assert.equal(manager.getFeatureState(target).hover, true);
  assert.equal(manager.setFeatureState(target, { rank: 2 }), false);
  assert.equal(manager.removeFeatureState(target, "hover"), true);
  assert.deepEqual(manager.getFeatureState(target), { rank: 2 });
  assert.equal(manager.removeFeatureState(target), true);
  assert.deepEqual(manager.getFeatureState(target), {});
  assert.equal(
    manager.setFeatureState(
      { source: "missing", sourceLayer: "countries", id: 1 },
      { hover: true },
    ),
    false,
  );
  assert.throws(
    () => manager.setFeatureState({ source: "land", sourceLayer: "x" }, {}),
    /target.id/,
  );
  assert.throws(() => manager.setFeatureState(target, null), /state/);
  assert.throws(() => manager.removeFeatureState(target, ""), /key/);
  console.log("✓ manager routes feature-state API with validation");
}

{
  const manager = new VectorTileLayerManager({ pbfCacheBytes: 7 });
  const deferred = createDeferredTask();
  const consumer = manager.pbfCache.getOrLoad(
    "pending-before-clear",
    () => deferred.handle,
  );
  manager.clearPbfCache();
  deferred.resolve(Uint8Array.from([1, 2]).buffer);
  assert.deepEqual([...new Uint8Array(await consumer.promise)], [1, 2]);
  assert.equal(manager.pbfCache.length, 0);
  manager.removeFromScene();
  console.log("✓ manager clear prevents old pending PBF refill");
}

{
  const manager = new VectorTileLayerManager({
    pbfCacheBytes: 16,
    diagnostics: true,
  });
  const style = {
    version: 1,
    sources: {
      land: {
        type: "vector",
        url: "https://example.com/{z}/{x}/{y}.pbf",
      },
    },
    layers: [createFillRule("land-fill", "land")],
  };
  const tile = { x: 1, y: 2, level: 3, priority: 0 };
  manager.setStyle(style);
  const originalProvider = manager.getProvider("land");
  const originalResource = originalProvider.getTileResource(tile);
  const originalKey = originalProvider.getPbfCacheKey(tile, originalResource);
  await manager.pbfCache.getOrLoad(originalKey, () =>
    resolvedTask(Uint8Array.from([4, 5, 6]).buffer),
  ).promise;

  const runtimeLayer = manager.vectorTileLayers.get(0);
  const originalRevision = runtimeLayer.contentRevision;
  manager.clearPbfCache();
  assert.equal(manager.pbfCache.length, 0);
  assert.equal(runtimeLayer.contentRevision, originalRevision);

  await manager.pbfCache.getOrLoad(originalKey, () =>
    resolvedTask(Uint8Array.from([4, 5, 6]).buffer),
  ).promise;
  manager.setStyle(style);
  const replacementProvider = manager.getProvider("land");
  const replacementKey = replacementProvider.getPbfCacheKey(
    tile,
    replacementProvider.getTileResource(tile),
  );
  const reused = await replacementProvider.requestTile(tile).promise;
  assert.equal(replacementKey, originalKey);
  assert.deepEqual([...new Uint8Array(reused)], [4, 5, 6]);

  manager.clearCache();
  assert.equal(manager.pbfCache.length, 0);
  assert.equal(
    manager.vectorTileLayers.get(0).contentRevision,
    originalRevision + 1,
  );
  manager.removeAll();
  manager.removeFromScene();
  console.log(
    "✓ raw-only clear preserves render state and setStyle reuses unchanged source PBF",
  );
}

{
  const manager = createManager([], []);

  assert.throws(
    () =>
      manager.addLayer("missing", {
        id: "missing-fill",
        type: "fill",
        sourceLayer: "countries",
      }),
    /does not exist/,
  );
  console.log("✓ addLayer rejects unknown source providers");
}

{
  const provider = createProviderStub("org", [
    createFillRule("org-fill", "org"),
    createLineRule("org-line", "org"),
  ]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);

  assert.equal(manager.getProvider("org"), provider);
  assert.equal(manager.getProvider("missing"), undefined);
  assert.equal(manager.removeLayer("org-fill"), true);
  assert.equal(runtimeLayer.setStyleCalls.length, 1);
  assert.deepEqual(
    runtimeLayer.setStyleCalls[0].layers.map((layer) => layer.id),
    ["org-line"],
  );
  assert.equal(manager._providersBySourceId.get("org"), provider);
  assert.equal(manager._vectorTileLayers.removeCalls.length, 0);
  console.log(
    "✓ remove one style layer keeps the shared source provider active",
  );
}

{
  const provider = createProviderStub("org", [
    createFillRule("org-fill", "org"),
  ]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);

  assert.equal(manager.removeLayer("org-fill"), true);
  assert.equal(manager.getProvider("org"), provider);
  assert.equal(manager._vectorTileLayers.removeCalls.length, 0);
  console.log(
    "✓ remove final style layer keeps the shared source provider active",
  );
}

{
  const provider = createProviderStub("org", [
    createFillRule("org-fill", "org"),
  ]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);

  assert.equal(manager.removeLayer("missing"), false);
  assert.equal(runtimeLayer.setStyleCalls.length, 0);
  assert.equal(manager.getProvider("org"), provider);
  console.log("✓ removeLayer leaves providers unchanged for unknown ids");
}

{
  const fillRule = createFillRule("org-fill", "org");
  fillRule.paint = {
    "fill-color": "#000000",
    "fill-opacity": 0.5,
  };
  fillRule.metadata = {
    state: {
      selected: false,
      category: "country",
    },
  };
  const provider = createProviderStub("org", [fillRule]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);

  assert.equal(
    manager.setLayerStyle("org-fill", {
      paint: {
        "fill-color": "#ff0000",
      },
      metadata: {
        state: {
          selected: true,
        },
      },
    }),
    true,
  );
  assert.equal(runtimeLayer.setStyleCalls.length, 1);
  assert.deepEqual(runtimeLayer.setStyleCalls[0].layers[0].paint, {
    "fill-color": "#ff0000",
    "fill-opacity": 0.5,
  });
  assert.deepEqual(runtimeLayer.setStyleCalls[0].layers[0].metadata, {
    state: {
      selected: true,
      category: "country",
    },
  });
  console.log("✓ setLayerStyle recursively merges a partial layer style");
}

{
  const provider = createProviderStub("org", [
    createFillRule("org-fill", "org"),
  ]);
  const runtimeLayer = createRuntimeLayer(provider);
  const manager = createManager([provider], [runtimeLayer]);
  const replacement = {
    id: "org-fill",
    type: "line",
    source: "org",
    sourceLayer: "borders",
    paint: {
      "line-width": 3,
    },
  };

  assert.equal(manager.setLayerStyle("org-fill", replacement, false), true);
  assert.deepEqual(runtimeLayer.setStyleCalls[0].layers[0].paint, {
    "line-width": 3,
  });
  assert.equal(runtimeLayer.setStyleCalls[0].layers[0].type, "line");
  assert.equal(runtimeLayer.setStyleCalls[0].layers[0].sourceLayer, "borders");
  assert.equal(manager.setLayerStyle("missing", replacement), false);
  assert.equal(runtimeLayer.setStyleCalls.length, 1);
  console.log("✓ setLayerStyle supports replacement and unknown layer ids");
}

{
  const manager = new VectorTileLayerManager();
  const calls = {
    invalidate: 0,
    clear: 0,
    remove: 0,
  };
  manager._quadtreePrimitive.invalidateAllTiles = () => {
    calls.invalidate++;
  };
  manager._quadtreePrimitive.clearLayerRenderState = () => {
    calls.clear++;
  };
  manager._quadtreePrimitive.removeLayerRenderState = () => {
    calls.remove++;
  };
  const layer = {};

  manager._vectorTileLayers.layerChanged.raiseEvent(layer, 0);
  assert.equal(calls.invalidate, 1);
  assert.equal(calls.clear, 0);

  manager._vectorTileLayers.layerShownOrHidden.raiseEvent(layer, 0, false);
  assert.equal(calls.invalidate, 1);
  assert.equal(calls.clear, 0);

  manager._vectorTileLayers.layerShownOrHidden.raiseEvent(layer, 0, true);
  assert.equal(calls.invalidate, 2);
  assert.equal(calls.clear, 0);

  manager._vectorTileLayers.layerRemoved.raiseEvent(layer, 0);
  assert.equal(calls.invalidate, 3);
  assert.equal(calls.remove, 1);
  manager.removeFromScene();
  console.log(
    "✓ manager preserves committed render state for refresh and hide",
  );
}

console.log("VectorTileLayerManager tests passed.");

{
  const scene = { splitPosition: 0.37, requestRender() {} };
  const manager = new VectorTileLayerManager({ scene });
  const layer = { id: "a", type: "circle", source: "demo", sourceLayer: "poi" };
  manager.setStyle({
    sources: { demo: { type: "vector", url: "/{z}/{x}/{y}.pbf" } },
    layers: [
      { ...layer, splitDirection: "left" },
      { ...layer, id: "b", splitDirection: "right" },
    ],
  });
  const directions = () =>
    manager.getStyle().layers.map((rule) => rule.splitDirection);
  manager.setLayerStyle("a", { paint: { "circle-color": "red" } });
  assert.deepEqual(directions(), ["left", "right"]);
  assert.throws(
    () => manager.setLayerStyle("a", { splitDirection: null }),
    /a.*splitDirection/,
  );
  assert.deepEqual(directions(), ["left", "right"]);
  manager.setLayerStyle("a", layer, false);
  assert.deepEqual(directions(), ["none", "right"]);
  assert.equal(scene.splitPosition, 0.37);
}

function createManager(providers, runtimeLayers) {
  const manager = Object.create(VectorTileLayerManager.prototype);
  manager._providersBySourceId = new Map(
    providers.map((provider) => [provider.sourceId, provider]),
  );
  manager._vectorTileLayers = createLayerCollection(runtimeLayers);
  return manager;
}

function createLayerCollection(layers) {
  return {
    _layers: layers.slice(),
    removeCalls: [],
    get length() {
      return this._layers.length;
    },
    get(index) {
      return this._layers[index];
    },
    remove(layer, destroy = true) {
      this.removeCalls.push({ layer, destroy });
      const index = this._layers.indexOf(layer);
      if (index === -1) {
        return false;
      }
      this._layers.splice(index, 1);
      return true;
    },
  };
}

// The runtime layer owns the style document; the provider is a pure data
// source. The stub mirrors that split: getStyle/setStyle back a single
// mutable document, and the provider carries only source + bootstrap state.
function createRuntimeLayer(provider) {
  return {
    vectorTileProvider: provider,
    setStyleCalls: [],
    _styleDocument: cloneDocument(provider._options.styleDocument),
    getStyle() {
      return this._styleDocument;
    },
    setStyle(styleDocument) {
      this.setStyleCalls.push(styleDocument);
      this._styleDocument = styleDocument;
    },
  };
}

function createProviderStub(sourceId, layers = []) {
  const source = {
    type: "vector",
    url: "https://example.com/{z}/{x}/{y}.pbf",
  };
  return {
    sourceId,
    source,
    _options: {
      styleDocument: {
        version: 1,
        sources: {
          [sourceId]: { ...source },
        },
        layers: layers.map((rule) => ({ ...rule })),
        metadata: {},
      },
    },
  };
}

function cloneDocument(styleDocument) {
  return JSON.parse(JSON.stringify(styleDocument));
}

function createFillRule(id, source) {
  return {
    id,
    type: "fill",
    source,
    sourceLayer: "countries",
  };
}

function createLineRule(id, source) {
  return {
    id,
    type: "line",
    source,
    sourceLayer: "countries",
  };
}

function resolvedTask(value) {
  return {
    promise: Promise.resolve(value),
    cancel() {},
    setPriority() {},
    cancelled: false,
  };
}

function createDeferredTask() {
  let resolve;
  const handle = {
    promise: new Promise((resolvePromise) => {
      resolve = resolvePromise;
    }),
    cancel() {},
    setPriority() {},
    cancelled: false,
  };
  return { handle, resolve };
}

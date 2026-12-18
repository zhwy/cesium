import {
  Cartesian3,
  Color,
  JulianDate,
  OrthographicFrustum,
} from "@cesium/core";
import { Scene } from "../../../../packages/engine/index.js";
import SharedPointCollections from "../src/SharedPointCollections.js";
import VectorTileLayerManager from "../src/VectorTileLayerManager.js";
import { symbolFields } from "../src/VectorTileSymbolPaint.js";

export async function run() {
  const canvas = document.querySelector("#scene");
  canvas.width = 201;
  canvas.height = 161;
  const scene = new Scene({
    canvas,
    contextOptions: {
      webgl: { antialias: false, preserveDrawingBuffer: true },
    },
  });
  scene.rethrowRenderErrors = true;
  scene.backgroundColor = Color.BLACK;
  scene.highDynamicRange = false;
  scene.msaaSamples = 1;
  scene.camera.lookAt(Cartesian3.fromDegrees(0, 0), new Cartesian3(0, 0, 5000));
  scene.camera.frustum = new OrthographicFrustum({
    width: 3600,
    aspectRatio: 201 / 161,
    near: 1,
    far: 10000,
  });
  const manager = new VectorTileLayerManager({ scene, diagnostics: true });
  const image = document.createElement("canvas");
  image.width = image.height = 16;
  const context = image.getContext("2d");
  context.fillStyle = "#ff0000";
  context.fillRect(0, 0, 16, 16);
  manager.registerIconImage("initial-symbol", image);
  manager.setStyle({
    sources: {
      symbols: {
        type: "vector",
        url: "/tile/symbols/{z}/{x}/{y}",
        minimumLevel: 0,
        maximumLevel: 0,
        allowPicking: true,
      },
    },
    layers: [
      {
        id: "poi",
        minzoom: 14,
        source: "symbols",
        sourceLayer: "poi",
        type: "symbol",
        layout: {
          "icon-image": "initial-symbol",
          "text-field": ["get", "name"],
          "text-offset": [0, -30],
        },
        paint: {
          "text-color": "#ffffff",
        },
      },
      {
        id: "other",
        source: "symbols",
        sourceLayer: "poi",
        type: "symbol",
        layout: { "text-field": "Other", "text-offset": [55, 0] },
      },
    ],
  });
  const layer = manager.vectorTileLayers.get(0);
  layer.errorEvent.addEventListener((error) => {
    throw error;
  });
  const quadtree = manager._quadtreePrimitive;
  const state = quadtree._getOrCreateLayerState(layer);
  state.frameStyleZoom = 14;
  let tile = layer.getVectorTileFromCache(0, 0, 0);
  const shared = layer.sharedPointCollections;
  const primitives = new Set();
  const time = JulianDate.fromIso8601("2026-12-16T08:00:00Z");

  function entries(id) {
    return shared._tileEntries.get(
      SharedPointCollections.createSharedPointEntryKey(tile, id),
    );
  }
  function render() {
    scene.initializeFrame();
    tile.processStateMachine(scene.frameState, false, 0);
    layer.applyPendingStyleUpdates(tile);
    if (tile.coverageComplete) {
      layer.applyPendingConfigUpdates(tile, { remainingMs: 1000 });
    }
    layer.processBucketRebuilds(tile, scene.frameState, { remainingMs: 1000 });
    if (tile.coverageComplete) {
      state.committedRenderSet = new Set([tile]);
      quadtree._syncLayerPointCollections(layer, state, state.frameStyleZoom);
    }
    for (const primitive of shared.getPrimitives()) {
      if (!primitives.has(primitive)) {
        primitives.add(primitive);
        scene.primitives.add(primitive);
      }
    }
    scene.render(time);
  }
  try {
    const wait = async (condition, message) => {
      for (let i = 0; i < 180; ++i) {
        render();
        if (condition()) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(message);
    };
    const check = (condition, message) => {
      if (!condition) {
        throw new Error(message);
      }
    };
    const pixel = () => [
      ...scene.context.readPixels({ x: 100, y: 80, width: 1, height: 1 }),
    ];
    const counters = () => {
      const { durations, counters } = manager.diagnostics.snapshot();
      return JSON.stringify([
        layer.contentRevision,
        durations.request.count,
        durations.workerDecodeRoundTrip.count,
        durations.primitiveBuild.count,
        counters.styleBucketRebuilds ?? 0,
      ]);
    };
    await wait(
      () =>
        entries("poi")?.billboards[0].ready &&
        entries("other")?.labels[0].ready,
      "Initial points were not ready",
    );
    let first = entries("poi");
    const other = entries("other");
    const before = counters();
    const icon = first.billboards[0];
    const label = first.labels[0];
    const pick = (primitive) => manager._pickRegistry.resolve({ primitive });
    manager.setLayerStyle("poi", {
      layout: {
        "icon-size": 1.5,
        "text-size": 20,
        "text-background-padding": [3, 5],
      },
      paint: {
        "text-color": "#ff0000",
        "icon-distance-display-condition": [0, 8000],
        "text-distance-display-condition": [0, 1200],
        "text-halo-width": 2,
      },
    });
    render();
    check(
      entries("poi") === first && entries("other") === other,
      "Appearance patch changed point entries",
    );
    check(counters() === before, "Appearance patch rebuilt tiles");
    check(
      first.billboards[0] === icon &&
        first.labels[0] === label &&
        pick(icon)?.id === 8 &&
        pick(label)?.id === 8 &&
        icon.scale === 1.5 &&
        label.font.startsWith("20px") &&
        label.fillColor.green === 0 &&
        first.billboards[0].distanceDisplayCondition.far === 8000 &&
        first.labels[0].distanceDisplayCondition.far === 1200 &&
        first.labels[0].backgroundPadding.y === 5 &&
        first.labels[0].outlineWidth === 2 &&
        pixel()[0] > 220,
      "Distance or Label paint did not render",
    );

    manager.setLayerStyle("poi", { layout: { visibility: "none" } });
    render();
    check(!icon.show && !label.show, "Hidden layer still visible");
    manager.setLayerStyle("poi", { layout: { visibility: "visible" } });
    render();
    check(
      icon.show && label.show && entries("poi") === first,
      "Visibility rebuilt points",
    );
    const cachedBucket = tile.buckets.poi;
    manager.setLayerStyle("poi", { layout: { "text-font-family": "SimSong" } });
    render();
    check(
      label.font.includes("SimSong") && entries("poi") === first,
      "Font update rebuilt points",
    );
    state.frameStyleZoom = 13.99;
    render();
    check(
      !entries("poi") && !pick(label) && entries("other") === other,
      "Label survived below minzoom",
    );
    state.frameStyleZoom = 14;
    render();
    check(
      entries("poi").labels[0].font.includes("SimSong"),
      "Font lost at minzoom",
    );
    state.committedRenderSet.clear();
    manager.setLayerStyle("poi", {
      layout: { visibility: "none" },
      splitDirection: "right",
    });
    manager.setLayerStyle("poi", {
      layout: { visibility: "visible" },
      splitDirection: "none",
      paint: {
        "text-color": ["coalesce", ["config", "labelColor"], "#ffffff"],
        "text-opacity": 0.5,
        "text-halo-width": 0,
      },
    });
    manager.setConfigProperty("labelColor", "#0000ff");
    render();
    first = entries("poi");
    check(
      tile.buckets.poi === cachedBucket &&
        first.billboards[0].show &&
        first.labels[0].show &&
        first.labels[0].fillColor.blue === 1 &&
        first.labels[0].fillColor.red === 0 &&
        first.labels[0].fillColor.alpha === 0.5 &&
        first.labels[0].outlineWidth === 0,
      "Cached points did not apply visibility, opacity and latest config together",
    );
    check(counters() === before, "Cached appearance update rebuilt tiles");
    await wait(
      () => first.billboards[0].ready && pixel()[0] > 220,
      "Previous icon did not resume drawing after re-entering the render set",
    );

    const retainedOther = entries("other");
    const revision = layer.contentRevision;
    manager.setLayerStyle("poi", {
      paint: { "icon-color": "#00ffff" },
      layout: {
        "icon-image": "/symbol-icon.svg",
        "icon-image-sub-region": [0, 0, 8, 8],
      },
    });
    await wait(
      () => tile.bucketRebuilds?.poi?.preparedKey,
      "Replacement icon was not staged",
    );
    manager.setLayerStyle("poi", { layout: { "text-size": 23 } });
    for (let i = 0; i < 4; ++i) {
      render();
      check(
        entries("poi") === first &&
          pick(first.billboards[0])?.id === 8 &&
          pixel()[0] > 220,
        `Old icon disappeared before replacement was ready: ${JSON.stringify({
          same: entries("poi") === first,
          pixel: pixel(),
          ready: first.billboards[0].ready,
          show: first.billboards[0].show,
          split: first.billboards[0].splitDirection,
          far: first.billboards[0].distanceDisplayCondition?.far,
        })}`,
      );
    }
    await fetch("/release-symbol-image");
    await wait(
      () => entries("poi") !== first && pixel()[1] > 220,
      "New texture did not replace the old icon",
    );
    check(
      !pick(first.billboards[0]) &&
        pick(entries("poi").billboards[0])?.id === 8 &&
        layer.contentRevision === revision &&
        entries("other") === retainedOther &&
        entries("poi").billboards[0].color.red === 0 &&
        entries("poi").labels[0].font.startsWith("23px"),
      "Icon update rebuilt the source",
    );

    // 每个 setter 单独跨越 minzoom，避免组合补丁掩盖某个字段触发的重建。
    const values = {
      "icon-size": 2,
      "icon-width": 20,
      "icon-height": 24,
      "icon-anchor": "left",
      "icon-offset": [2, 3],
      "icon-size-in-meters": true,
      "icon-rotate": 30,
      "icon-rotation": 1,
      "icon-aligned-axis": [0, 0, 1],
      "icon-color": "#ff00ff",
      "icon-opacity": 0.6,
      "text-field": "Plot",
      "text-size": 18,
      "text-font-family": "serif",
      "text-font": "22px sans-serif",
      "text-anchor": "right",
      "text-offset": [1, 2],
      "text-scale": 1.2,
      "text-background-padding": [5, 6],
      "text-style": "fill-and-outline",
      "text-color": "#ffff00",
      "text-halo-color": "#ff00ff",
      "text-halo-width": 3,
      "text-background-color": "#aaaaaa",
      "text-show-background": false,
      "text-opacity": 0.7,
    };
    for (const prefix of ["icon", "text"]) {
      values[`${prefix}-distance-display-condition`] = [0, 10000];
      values[`${prefix}-scale-by-distance`] = [0, 1, 10000, 0.5];
      values[`${prefix}-translucency-by-distance`] = [0, 1, 10000, 0.5];
      values[`${prefix}-pixel-offset-scale-by-distance`] = [0, 1, 10000, 2];
      values[`${prefix}-eye-offset`] = [1, 2, 3];
    }
    const stable = counters();
    let minzoomSetterCount = 0;
    for (const [path, { scope, field, updateType }] of symbolFields) {
      if (updateType !== "IN_PLACE_APPEARANCE") {
        continue;
      }
      check(Object.hasOwn(values, field), path);
      const current = entries("poi");
      manager.setLayerStyle("poi", { [scope]: { [field]: values[field] } });
      render();
      check(entries("poi") === current && counters() === stable, path);
      state.frameStyleZoom = 13.99;
      render();
      check(
        !entries("poi") &&
          !pick(current.labels[0]) &&
          !pick(current.billboards[0]) &&
          shared._labels.length === retainedOther.labels.length &&
          shared._billboards.length === 0 &&
          entries("other") === retainedOther,
        `${path} 在 minzoom 以下残留`,
      );
      state.frameStyleZoom = 14;
      render();
      check(
        pick(entries("poi").labels[0])?.id === 8 &&
          pick(entries("poi").billboards[0])?.id === 8,
        `${path} 回到 minzoom 后未恢复`,
      );
      ++minzoomSetterCount;
    }

    // 第一次替换期间缩出范围，后续替换直接在范围外发起。
    for (const layout of [
      { "icon-image-sub-region": [1, 1, 6, 6] },
      { "icon-image": "initial-symbol" },
      { "text-field": "" },
      { "text-field": ["get", "name"] },
    ]) {
      const currentTile = tile;
      const previous = currentTile.buckets.poi;
      manager.setLayerStyle("poi", { layout });
      state.frameStyleZoom = 13.99;
      await wait(
        () =>
          currentTile.buckets.poi !== previous &&
          !currentTile.bucketRebuilds?.poi,
        `替换未完成 ${JSON.stringify(layout)}`,
      );
      check(
        !entries("poi") &&
          shared._tileEntries.size === 1 &&
          shared._labels.length === retainedOther.labels.length &&
          shared._billboards.length === 0,
        `替换后在 minzoom 以下残留 ${JSON.stringify(layout)}`,
      );
    }
    state.frameStyleZoom = 14;
    render();
    check(
      pick(entries("poi").labels[0])?.id === 8 &&
        pick(entries("poi").billboards[0])?.id === 8,
      "替换后未恢复拾取",
    );
    manager.setLayerStyle("poi", {
      layout: {
        "symbol-placement": "polygon-center",
        "icon-image": "initial-symbol",
      },
      paint: {
        "text-distance-display-condition": [0, 9000],
        "text-color": "#00ff00",
        "icon-color": "#ffffff",
      },
    });
    tile.releaseReference();
    tile = layer.getVectorTileFromCache(0, 0, 0);
    await wait(
      () => entries("poi")?.labels[0]?.ready,
      "Polygon center did not render",
    );
    check(
      layer.contentRevision === revision + 1 &&
        entries("poi").labels[0].text === "Area" &&
        entries("poi").labels[0].fillColor.green === 1 &&
        entries("poi").labels[0].distanceDisplayCondition.far === 9000,
      "Placement or latest paint was lost",
    );
    return {
      appearanceWorkUnchanged: true,
      minzoomSetterCount,
      minzoomReplacementChecked: true,
      delayedTextureReplaced: true,
      placementChanged: true,
    };
  } finally {
    scene.primitives.destroyPrimitives = false;
    scene.primitives.removeAll();
    state.committedRenderSet.clear();
    tile.releaseReference();
    manager.removeAll();
    scene.destroy();
  }
}

import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Color,
  JulianDate,
  OrthographicFrustum,
} from "@cesium/core";
import {
  Camera,
  Pass,
  Scene,
  SceneTransforms,
  ShadowMap,
  ShadowMode,
} from "../../../../packages/engine/index.js";
import VectorTileLayerManager from "../src/VectorTileLayerManager.js";
import VectorTileSplitter from "../src/VectorTileSplitter.js";

const width = 201;
const height = 161;
const time = JulianDate.fromIso8601("2026-12-16T08:00:00Z");
const center = Cartesian3.fromDegrees(0, 0);

function check(value, message) {
  if (!value) {
    throw new Error(message);
  }
}

function style() {
  const source = (id, options) => ({
    type: "vector",
    url: `${location.origin}/tile/${id}/{z}/{x}/{y}`,
    minimumLevel: 0,
    maximumLevel: 0,
    asynchronous: false,
    allowPicking: true,
    pickProperties: ["name"],
    ...options,
  });
  const line = (
    id,
    source,
    color,
    splitDirection,
    useBufferPrimitive = false,
  ) => ({
    id,
    source,
    sourceLayer: id,
    type: "line",
    splitDirection,
    useBufferPrimitive,
    terrain: { heightOffset: 100 },
    paint: { "line-color": color, "line-width": 12 },
  });
  return {
    version: 1,
    sources: {
      ordinary: source("ordinary", { shadows: ShadowMode.ENABLED }),
      packed: source("packed", {
        allowPicking: false,
        renderBackend: "packed",
        packedMinimumInstances: 1,
      }),
      buffer: source("buffer"),
    },
    layers: [
      {
        id: "upper",
        source: "ordinary",
        sourceLayer: "area",
        type: "fill",
        splitDirection: "left",
        terrain: { heightOffset: 250 },
        paint: { "fill-color": "#f00", "fill-outline-color": "#0ff" },
      },
      {
        id: "lower",
        source: "buffer",
        sourceLayer: "area",
        type: "fill",
        splitDirection: "right",
        useBufferPrimitive: true,
        terrain: { heightOffset: 50 },
        paint: { "fill-color": "#00f" },
      },
      line("ordinaryLine", "ordinary", "#0f0", "right"),
      line("packedLine", "packed", "#ff0", "left"),
      line("bufferLine", "buffer", "#f0f", "none", true),
    ],
  };
}

function countGlCalls(gl) {
  const counts = {};
  for (const name of [
    "drawArrays",
    "drawElements",
    "drawArraysInstanced",
    "drawElementsInstanced",
    "bufferData",
    "bufferSubData",
    "compileShader",
    "linkProgram",
  ]) {
    counts[name] = 0;
    const original = gl[name];
    gl[name] = function (...args) {
      counts[name]++;
      return original.apply(this, args);
    };
  }
  return counts;
}

export async function run() {
  const canvas = document.querySelector("#scene");
  canvas.style.cssText = `width:${width}px;height:${height}px`;
  canvas.width = width;
  canvas.height = height;
  const scene = new Scene({
    canvas,
    requestRenderMode: true,
    contextOptions: {
      webgl: { antialias: false, preserveDrawingBuffer: true },
    },
  });
  scene.rethrowRenderErrors = true;
  scene.backgroundColor = Color.BLACK;
  scene.highDynamicRange = false;
  scene.msaaSamples = 1;
  scene.camera.lookAt(center, new Cartesian3(0, 0, 5000));
  scene.camera.frustum = new OrthographicFrustum({
    width: 3600,
    aspectRatio: width / height,
    near: 1,
    far: 10000,
  });
  const gl = scene.context._gl;
  const counts = countGlCalls(gl);
  const manager = new VectorTileLayerManager({ scene, diagnostics: true });
  manager.setStyle(style());
  const tiles = [];
  for (let i = 0; i < manager.vectorTileLayers.length; i++) {
    const layer = manager.vectorTileLayers.get(i);
    layer.errorEvent.addEventListener((error) => {
      throw error;
    });
    tiles.push(layer.getVectorTileFromCache(0, 0, 0));
  }

  const primitives = new Set();
  function render() {
    scene.initializeFrame();
    for (const tile of tiles) {
      tile.processStateMachine(scene.frameState, false, 0);
      tile.vectorTileLayer.applyPendingStyleUpdates(tile);
      for (const primitive of Object.values(tile.primitives ?? {}).flat()) {
        if (!primitives.has(primitive)) {
          scene.primitives.add(primitive);
          primitives.add(primitive);
        }
      }
    }
    scene.render(time);
  }

  try {
    for (let attempt = 0; attempt < 160; attempt++) {
      scene.requestRender();
      render();
      if (
        tiles.every((tile) => tile.coverageComplete) &&
        primitives.size >= 6 &&
        [...primitives].every((primitive) => primitive.ready)
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    check(
      tiles.every((tile) => tile.coverageComplete),
      "Fixture tiles did not finish loading",
    );
    check(
      primitives.size === 6,
      `Expected six draws' owners, got ${primitives.size}`,
    );
    check(
      [...primitives].every((primitive) => primitive.ready),
      "Unready fixture primitive",
    );

    const byStyle = Object.assign({}, ...tiles.map((tile) => tile.buckets));
    check(
      byStyle.packedLine.primitives[0].allowPicking === false,
      "Packed line must not pick",
    );
    check(
      manager.diagnostics.snapshot().counters.packedLineBuckets === 1,
      "Fixture did not use packed geometry",
    );

    const px = (x, y) =>
      [...scene.context.readPixels({ x, y, width: 1, height: 1 })].slice(0, 3);
    const sampleY = (latitude, altitude = 100) => {
      const position = SceneTransforms.worldToWindowCoordinates(
        scene,
        Cartesian3.fromDegrees(0, latitude, altitude),
      );
      return Math.floor(scene.drawingBufferHeight * (1 - position.y / height));
    };
    const expected = {
      red: [255, 0, 0],
      blue: [0, 0, 255],
      green: [0, 255, 0],
      yellow: [255, 255, 0],
      magenta: [255, 0, 255],
      purple: [128, 0, 128],
      black: [0, 0, 0],
    };
    function pixel(x, latitude, name) {
      const y = sampleY(latitude);
      const color = px(x, y);
      check(
        color.every((v, i) => Math.abs(v - expected[name][i]) < 8),
        `Pixel ${x},${y}: expected ${name}, found ${color}`,
      );
    }
    const move = (position) => {
      let hover = "feature";
      VectorTileSplitter.move(scene, position, (target) => {
        hover = target;
      });
      check(hover === undefined, "Split drag retained the old hover target");
    };
    const direction = (layer, splitDirection) => {
      check(
        manager.setLayerStyle(layer, { splitDirection }),
        `Style update failed for ${layer}`,
      );
    };
    function pickAt(x, latitude = 0) {
      const point = SceneTransforms.worldToWindowCoordinates(
        scene,
        Cartesian3.fromDegrees(0, latitude, 100),
      );
      return new Cartesian2(x, point.y);
    }
    const resolve = (hit) => manager.resolvePickedFeature(hit);
    const pick = (x, latitude) => scene.pick(pickAt(x, latitude), 1, 1);
    const drill = (x) =>
      scene
        .drillPick(pickAt(x), undefined, 1, 1)
        .map((hit) => resolve(hit)?.layerId)
        .join(",");

    move(0);
    render();
    pixel(100, 0, "blue");
    pixel(100, 0.008, "green");
    pixel(100, 0.012, "black");
    pixel(100, -0.01, "magenta");
    move(1);
    render();
    pixel(100, 0, "red");
    pixel(100, 0.008, "black");
    pixel(100, 0.012, "yellow");
    pixel(100, -0.01, "magenta");
    move(0.5); // 201 physical pixels places the divider at the center of pixel 100.
    render();
    pixel(99, 0, "red");
    pixel(100, 0, "red");
    pixel(101, 0, "blue");
    pixel(99, 0.008, "black");
    pixel(100, 0.008, "green");
    pixel(100, 0.012, "yellow");
    pixel(101, 0.012, "black");
    check(pick(75, 0.012) === undefined, "Visible packed line was pickable");
    check(
      resolve(pick(75))?.layerId === "upper",
      "Left pick missed ordinary fill",
    );
    check(
      resolve(pick(125))?.layerId === "lower",
      "Right pick missed Buffer fill",
    );
    check(
      drill(75) === "upper" && drill(125) === "lower",
      "Drill pick included hidden fragments",
    );
    check(
      VectorTileSplitter.pickWidth(101, width, width, 0.5) === 1,
      "Boundary did not request a single-pixel sample",
    );
    scene.pickTranslucentDepth = true;
    const nearPosition = scene.pickPosition(pickAt(75));
    const farPosition = scene.pickPosition(pickAt(125));
    scene.pickTranslucentDepth = false;
    check(
      nearPosition && farPosition,
      "Depth samples did not resolve on both sides",
    );
    const nearHeight = Cartographic.fromCartesian(nearPosition).height;
    const farHeight = Cartographic.fromCartesian(farPosition).height;
    check(
      nearHeight > farHeight + 100,
      `Hidden fragment wrote depth: ${nearHeight}, ${farHeight}`,
    );

    move(0.4);
    canvas.width = width * 2;
    canvas.height = height * 2;
    render();
    const boundary = Math.floor(canvas.width * 0.4);
    for (const [latitude, left, right] of [
      [0, "red", "blue"],
      [0.008, "black", "green"],
      [0.012, "yellow", "black"],
      [-0.01, "magenta", "magenta"],
    ]) {
      pixel(boundary - 2, latitude, left);
      pixel(boundary + 2, latitude, right);
    }
    canvas.width = width;
    canvas.height = height;

    // Keep the lower fill visible on both sides to check which depth/pick IDs win.
    direction("lower", "none");
    move(0.5);
    render();
    check(
      drill(75) === "upper,lower" && drill(125) === "lower",
      "Overlapping drill-pick results were incorrect",
    );
    const upperPick = pick(75);
    const lowerPick = pick(125);
    const resourceIds = () =>
      [...primitives].flatMap((primitive) => {
        const context = primitive.collection?._renderContext;
        return context
          ? [context.shaderProgram, context.vertexArray, context.command]
          : [primitive._sp, ...primitive._va, ...primitive._pickIds];
      });
    const resources = resourceIds();
    const contentRevisions = tiles.map(
      (tile) => tile.vectorTileLayer.contentRevision,
    );
    function snapshot() {
      const { durations, counters } = manager.diagnostics.snapshot();
      return {
        requests: durations.request.count,
        decodes: durations.workerDecodeRoundTrip.count,
        builds: durations.primitiveBuild.count,
        rebuilds: counters.styleBucketRebuilds ?? 0,
        instanceWrites: counters.styleInPlaceInstanceUpdates ?? 0,
      };
    }
    const work = snapshot();
    check(
      work.requests === 3 && work.decodes === 3 && work.builds === 3,
      JSON.stringify(work),
    );
    const stableRender = () => {
      const before = { ...counts };
      render();
      return Object.fromEntries(
        Object.entries(counts).map(([name, count]) => [
          name,
          count - before[name],
        ]),
      );
    };
    scene.requestRender();
    const idle = stableRender();
    check(idle.drawElements > 0, "Measured frame did not execute draws");
    const assertFrame = (label) => {
      const delta = stableRender();
      check(
        JSON.stringify(delta) === JSON.stringify(idle),
        `${label}: changed WebGL calls ${JSON.stringify(delta)}`,
      );
      check(
        idle.bufferData === 0 &&
          idle.bufferSubData === 0 &&
          idle.linkProgram === 0 &&
          idle.compileShader === 0,
        `${label}: uploads or shader compilation in stable frame`,
      );
      const current = resourceIds();
      check(
        current.length === resources.length &&
          current.every((id, i) => id === resources[i]),
        `${label}: resource identity changed`,
      );
      check(
        JSON.stringify(snapshot()) === JSON.stringify(work),
        `${label}: changed tile work ${JSON.stringify(snapshot())}`,
      );
      check(
        tiles.every(
          (tile, i) =>
            tile.vectorTileLayer.contentRevision === contentRevisions[i],
        ),
        `${label}: content revision changed`,
      );
    };
    for (const position of [0, 0.25, 0.75, 1, 0.5]) {
      move(position);
      assertFrame(`drag ${position}`);
    }
    check(
      pick(75) === upperPick && pick(125) === lowerPick,
      "Dragging changed the pick objects",
    );
    for (const splitDirection of ["right", "none", "left"]) {
      for (const layer of [
        "upper",
        "ordinaryLine",
        "packedLine",
        "bufferLine",
      ]) {
        direction(layer, splitDirection);
      }
      assertFrame(`direction ${splitDirection}`);
      pixel(75, 0, splitDirection === "right" ? "blue" : "red");
      pixel(125, 0, splitDirection === "left" ? "blue" : "red");
      pixel(75, 0.012, splitDirection === "right" ? "black" : "yellow");
      pixel(125, -0.01, splitDirection === "left" ? "black" : "magenta");
      const pickedUpper = pick(splitDirection === "right" ? 125 : 75);
      check(
        pickedUpper.primitive === upperPick.primitive &&
          pickedUpper.id === upperPick.id &&
          resolve(pickedUpper)?.id === 7 &&
          resolve(pickedUpper)?.properties.name === "polygon",
        `Changed upper pick identity for ${splitDirection}`,
      );
      const pickedLower = scene
        .drillPick(pickAt(125), undefined, 1, 1)
        .find((hit) => resolve(hit)?.layerId === "lower");
      check(
        pickedLower?.primitive === lowerPick.primitive &&
          pickedLower.id === lowerPick.id,
        "Changed Buffer pick identity",
      );
    }
    for (const splitDirection of ["left", "right", "none"]) {
      direction("lower", splitDirection);
      assertFrame(`Buffer fill direction ${splitDirection}`);
      pixel(125, 0, splitDirection === "left" ? "black" : "blue");
      check(
        drill(125) === (splitDirection === "left" ? "" : "lower"),
        `Incorrect Buffer fill pick for ${splitDirection}`,
      );
    }

    // Compare the light-camera texture while the participating caster clips in the main camera.
    const caster = byStyle.upper.primitives[0];
    caster.appearance.translucent = true; // The cast pass then runs the original fragment shader.
    const lightCamera = new Camera(scene);
    lightCamera.lookAt(center, new Cartesian3(1000, 1500, 5000));
    lightCamera.frustum = new OrthographicFrustum({
      width: 5000,
      aspectRatio: 1,
      near: 1,
      far: 11000,
    });
    scene.shadowMap = new ShadowMap({
      context: scene.context,
      lightCamera,
      cascadesEnabled: false,
      size: 128,
    });
    scene.shadowMap.debugShow = true;
    const captureShadow = () => {
      const side = Math.floor(height * 0.3) - 2;
      return scene.context.readPixels({
        x: width - side - 1,
        y: 1,
        width: side,
        height: side,
      });
    };
    move(1);
    render();
    render();
    check(
      caster._colorCommands.some(
        (command) => command.pass === Pass.TRANSLUCENT,
      ),
      "Shadow fixture did not submit a translucent caster",
    );
    pixel(125, 0, "purple");
    const fullShadow = captureShadow();
    move(0);
    render();
    pixel(125, 0, "blue");
    const splitShadow = captureShadow();
    check(
      fullShadow.every((byte, i) => byte === splitShadow[i]),
      "Dragging cut the light-camera shadow",
    );
    caster.shadows = ShadowMode.DISABLED;
    scene.requestRender();
    render();
    check(
      captureShadow().some((byte, i) => byte !== fullShadow[i]),
      "Shadow comparison did not sample the caster",
    );

    return {
      renderer: gl.getParameter(
        gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL,
      ),
      webgl: gl.getParameter(gl.VERSION),
      drawingBuffers: [`${width}×${height}`, `${width * 2}×${height * 2}`],
      depthHeights: [nearHeight, farHeight],
      stableFrame: idle,
      tileWorkBeforeAndAfter: work,
    };
  } finally {
    scene.primitives.destroyPrimitives = false;
    scene.primitives.removeAll();
    tiles.forEach((tile) => tile.releaseReference());
    manager.removeAll();
    scene.destroy();
  }
}

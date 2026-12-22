import assert from "node:assert/strict";

import VectorTileStyleUtils from "../src/VectorTileStyleUtils.js";

const highCameraZoom = VectorTileStyleUtils.computeCameraVectorTileStyleZoom({
  camera: {
    positionCartographic: {
      latitude: 0,
      height: 1000000,
    },
    frustum: {
      fovy: Math.PI / 3,
    },
  },
  context: {
    drawingBufferHeight: 1000,
  },
});
const lowCameraZoom = VectorTileStyleUtils.computeCameraVectorTileStyleZoom({
  camera: {
    positionCartographic: {
      latitude: 0,
      height: 10000,
    },
    frustum: {
      fovy: Math.PI / 3,
    },
  },
  context: {
    drawingBufferHeight: 1000,
  },
});
assert.ok(lowCameraZoom > highCameraZoom);

const terrainAdjustedZoom =
  VectorTileStyleUtils.computeCameraVectorTileStyleZoom(
    {
      camera: {
        positionCartographic: {
          latitude: 0,
          height: 10000,
        },
        frustum: {
          fovy: Math.PI / 3,
        },
      },
      context: {
        drawingBufferHeight: 1000,
      },
    },
    {
      scene: {
        globe: {
          getHeight: () => 9000,
        },
      },
    },
  );
assert.ok(terrainAdjustedZoom > lowCameraZoom);

const computeZoom = VectorTileStyleUtils.computeCameraVectorTileStyleZoom;
const position = { longitude: 1, latitude: 0, height: 10000 };
const frame = {
  camera: {
    positionCartographic: position,
    frustum: { top: 500, bottom: -500 },
  },
  context: { drawingBufferHeight: 1000 },
};
let calls = 0;
let elevation = 9000;
const globe = {
  getHeight() {
    calls++;
    return elevation;
  },
};
const circumference = 2 * Math.PI * 6378137;
assert.equal(computeZoom({}, { globe }), 0);
assert.equal(computeZoom(frame, { globe }), Math.log2(circumference / 512));
assert.equal(calls, 0);
frame.camera.frustum = { fovy: Math.PI / 3 };
assert.equal(computeZoom(frame, { globe }), terrainAdjustedZoom);
elevation = 0;
assert.equal(computeZoom(frame, { globe }), lowCameraZoom);
assert.equal(calls, 2);

for (const value of [undefined, NaN, Infinity, -Infinity, 0, -300, 10001]) {
  elevation = value;
  calls = 0;
  const terrainSamples = [];
  const height = Math.max(
    1,
    position.height - (Number.isFinite(value) ? value : 0),
  );
  for (const [latitude, pixels] of [
    [0, 800],
    [1, 1200],
    [Math.PI / 2, 600],
  ]) {
    position.latitude = latitude;
    frame.context.drawingBufferHeight = pixels;
    const metersPerPixel = (2 * height * Math.tan(Math.PI / 6)) / pixels;
    const expected = Math.log2(
      (circumference * Math.max(0.01, Math.cos(latitude))) /
        (512 * metersPerPixel),
    );
    const options = { globe, terrainSamples };
    assert.equal(computeZoom(frame, options), expected);
    const zoom = computeZoom(frame, { ...options, tileSize: 256 });
    assert.ok(Math.abs(zoom - expected - 1) < 1e-12);
  }
  assert.equal(calls, 3);
  position.latitude = 0;
  frame.context.drawingBufferHeight = 1000;
  elevation = 9000;
  assert.equal(
    computeZoom(frame, { globe, terrainSamples: [] }),
    terrainAdjustedZoom,
  );
  assert.equal(calls, 4);
}

console.log("VectorTileStyleZoom tests passed.");

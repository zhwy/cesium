import assert from "node:assert/strict";
import VectorTileSplitter from "../src/VectorTileSplitter.js";

for (const scale of [0.5, 1, 2]) {
  const width = 800 * scale;
  for (const offset of [-1, 0, 1]) {
    assert.equal(
      VectorTileSplitter.pickWidth(320 + offset / scale, 800, width, 0.4),
      1,
    );
  }
  assert.equal(VectorTileSplitter.pickWidth(300, 800, width, 0.4), undefined);
}

const descriptor = {};
for (const [value, expected] of [
  ["left", -1],
  ["right", 1],
  ["none", 0],
  [undefined, 0],
]) {
  assert.equal(VectorTileSplitter.normalize(value), value ?? "none");
  VectorTileSplitter.applyBillboard(descriptor, value);
  assert.equal(descriptor.splitDirection, expected);
}
for (const value of [
  "LEFT",
  "both",
  "",
  null,
  0,
  true,
  {},
  [],
  ["get", "side"],
]) {
  assert.throws(
    () => VectorTileSplitter.normalize(value, "poi"),
    /poi.*splitDirection/,
  );
}

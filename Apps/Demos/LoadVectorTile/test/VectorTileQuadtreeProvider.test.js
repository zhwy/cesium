import assert from "node:assert/strict";
import DeveloperError from "../../../../packages/core/Source/DeveloperError.js";
import VectorTileQuadtreeProvider from "../src/VectorTileQuadtreeProvider.js";

const provider = new VectorTileQuadtreeProvider();
const quadtree = {};
provider.quadtree = quadtree;

assert.equal(provider.isDestroyed(), false);
assert.equal(provider.destroy(), undefined);
assert.equal(provider.isDestroyed(), true);
assert.equal(provider.quadtree, quadtree);
assert.throws(() => provider.destroy(), DeveloperError);
assert.throws(() => provider.update({}), DeveloperError);
assert.throws(
  () => provider.isUndergroundVisible(provider, { cameraUnderground: true }),
  DeveloperError,
);

const otherProvider = new VectorTileQuadtreeProvider();
assert.equal(otherProvider.isDestroyed(), false);
assert.equal(
  otherProvider.isUndergroundVisible(otherProvider, { cameraUnderground: true }),
  true,
);

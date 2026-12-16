import assert from "node:assert/strict";
import DeveloperError from "../../../../packages/core/Source/DeveloperError.js";
import Event from "../../../../packages/core/Source/Event.js";
import VectorTileLayerCollection from "../src/VectorTileLayerCollection.js";

const collection = new VectorTileLayerCollection();
let destroyCount = 0;
const layer = {
  showChangedEvent: new Event(),
  changedEvent: new Event(),
  destroy() {
    destroyCount++;
  },
};
collection.add(layer);

assert.equal(collection.destroy(), undefined);
assert.equal(collection.isDestroyed(), true);
assert.equal(destroyCount, 1);
assert.equal(layer.showChangedEvent.numberOfListeners, 0);
assert.equal(layer.changedEvent.numberOfListeners, 0);
assert.throws(() => collection.get(0), DeveloperError);
assert.throws(() => collection.add(layer), DeveloperError);
assert.throws(() => collection.destroy(), DeveloperError);

const otherCollection = new VectorTileLayerCollection();
otherCollection.add(layer);
assert.equal(otherCollection.get(0), layer);

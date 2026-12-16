import destroyObject from "../../../../packages/core/Source/destroyObject.js";

export default function destroyVectorTileObject(object, prototype) {
  // Cesium's destroyObject only replaces enumerable functions.
  for (const [name, { value }] of Object.entries(
    Object.getOwnPropertyDescriptors(prototype),
  )) {
    if (
      name !== "constructor" &&
      typeof value === "function" &&
      !Object.hasOwn(object, name) &&
      object[name] === value
    ) {
      Object.defineProperty(object, name, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return destroyObject(object);
}

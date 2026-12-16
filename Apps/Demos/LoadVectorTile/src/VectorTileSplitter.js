import HeightReference from "../../../../packages/engine/Source/Scene/HeightReference.js";
import SplitDirection from "../../../../packages/engine/Source/Scene/SplitDirection.js";

const directions = new Map([
  ["none", SplitDirection.NONE],
  ["left", SplitDirection.LEFT],
  ["right", SplitDirection.RIGHT],
]);

/** 图层方向使用字符串，只有提交给 Cesium 的描述使用数值枚举。 */
export default class VectorTileSplitter {
  static normalize(direction = "none", layerId) {
    if (!directions.has(direction)) {
      throw new Error(
        `layer "${layerId}" splitDirection must be one of: none, left, right.`,
      );
    }
    return direction;
  }

  // 默认 3×3 窗口可能跨线，按绘图缓冲区像素保留取整余量。
  static pickWidth(windowX, clientWidth, bufferWidth, splitPosition) {
    const x = (windowX * bufferWidth) / clientWidth;
    return Math.abs(x - splitPosition * bufferWidth) <= 2 ? 1 : undefined;
  }

  static getDirection(direction = "none") {
    return directions.get(direction);
  }

  static move(scene, position, setHoverTarget) {
    setHoverTarget(undefined);
    scene.splitPosition = position;
    scene.requestRender();
  }

  static applyBuffer(primitive, role, direction = "none") {
    if (
      (role === "buffer-fill" ||
        role === "buffer-fill-outline" ||
        role === "buffer-line") &&
      primitive.collection?.heightReference === HeightReference.NONE
    ) {
      primitive.collection.splitDirection = directions.get(direction);
    }
  }

  static applyBillboard(descriptor, direction = "none") {
    descriptor.splitDirection = directions.get(direction);
  }
}

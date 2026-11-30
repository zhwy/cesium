import Cartesian3 from "../../../../packages/core/Source/Cartesian3.js";
import Color from "../../../../packages/core/Source/Color.js";
import DeveloperError from "../../../../packages/core/Source/DeveloperError.js";
import Matrix4 from "../../../../packages/core/Source/Matrix4.js";
import BufferPolyline from "../../../../packages/engine/Source/Scene/BufferPolyline.js";
import BufferPolylineCollection from "../../../../packages/engine/Source/Scene/BufferPolylineCollection.js";
import BufferPolylineMaterial from "../../../../packages/engine/Source/Scene/BufferPolylineMaterial.js";
import HeightReference from "../../../../packages/engine/Source/Scene/HeightReference.js";
import VectorTileBucketUtils from "./VectorTileBucketUtils.js";

// 与 BufferPolygon 共用同一预算对象，线和面合计每帧 4 ms。
const FILL_BUDGET_MS = 4;

/**
 * 适配现有瓦片提交接口，供独立线和 Buffer fill 轮廓共用。
 * - 片段在 `update()` 里按帧预算分批写入集合，写完才 `ready`；
 * - 贴地集合只在 `submitForFrame()` 里登记到 VectorProvider，隐藏预热不会误提交。
 */
class VectorTileBufferPolylinePrimitive {
  /**
   * 按样式筛出片段并求值线宽，同时统计集合容量。
   * 线宽非有限回退到默认值；宽度不为正的片段跳过，避免被贴地打包误判为“米”单位。
   */
  static select(group, options) {
    const { featureTable, styleRule, zoom, widthProperty, defaultWidth } =
      options;
    const indices = [];
    const widths = [];
    let vertexCount = 0;
    const featureWidths = new Map();
    for (let i = 0; i < group.featureIndices.length; i++) {
      const featureIndex = group.featureIndices[i];
      const feature = featureTable[featureIndex];
      if (
        !VectorTileBucketUtils.doesStyleRuleMatchMetadata(
          feature,
          group.geometryTypes[i],
          styleRule,
          zoom,
          { ignoreZoomRange: true },
        )
      ) {
        continue;
      }
      let width = featureWidths.get(featureIndex);
      if (width === undefined) {
        width = VectorTileBucketUtils.evaluateFiniteStyleNumber(
          styleRule.paint?.[widthProperty],
          feature,
          zoom,
          defaultWidth,
        );
        featureWidths.set(featureIndex, width);
      }
      if (!(width > 0)) {
        continue;
      }
      indices.push(i);
      widths.push(width);
      vertexCount += group.vertexOffsets[i + 1] - group.vertexOffsets[i];
    }
    return { indices, widths, vertexCount };
  }

  /** 为已选片段创建集合及适配对象；集合 modelMatrix 取局部原点平移。 */
  static create(group, selection, options) {
    const { indices, widths, vertexCount } = selection;
    const ground = group.ground;
    const collection = new BufferPolylineCollection({
      primitiveCountMax: indices.length,
      vertexCountMax: vertexCount,
      modelMatrix: Matrix4.fromTranslation(Cartesian3.fromArray(group.origin)),
      allowPicking: options.allowPicking,
      heightReference: ground
        ? HeightReference.CLAMP_TO_GROUND
        : HeightReference.NONE,
    });
    const featureIndices = Uint32Array.from(
      indices,
      (index) => group.featureIndices[index],
    );
    const primitive = new VectorTileBufferPolylinePrimitive(collection, {
      scene: options.scene,
      ground,
      role: options.role,
      diagnostics: options.diagnostics,
      prepared: group,
      indices: Uint32Array.from(indices),
      budget: options.budget,
      allowPicking: options.allowPicking,
      isCurrent: options.isCurrent,
      getColor: (id) => options.getColor(featureIndices[id]),
      getWidth: (id) => widths[id],
    });
    return { primitive, featureIndices };
  }

  get filling() {
    return this._prepared !== undefined;
  }

  constructor(collection, options = {}) {
    this.collection = collection;
    this.show = true;
    this.ready = false;
    this._scene = options.scene;
    this._ground = options.ground ?? false;
    this._role = options.role;
    this._diagnostics = options.diagnostics;
    this._polyline = new BufferPolyline();
    this._material = new BufferPolylineMaterial();
    this._destroyed = false;
    this._firstUpdateDone = false;
    this._vectorProvider = undefined;
    this._prepared = options.prepared;
    this._indices = options.indices;
    this._next = 0;
    this._getColor = options.getColor;
    this._getWidth = options.getWidth;
    this._allowPicking = options.allowPicking;
    this._isCurrent = options.isCurrent;
    this._budget = options.budget ?? { frameNumber: undefined, spent: 0 };
    this._buildStarted = this._diagnostics?.startTimer?.();
    if (this._prepared) {
      this._diagnostics?.retainBufferPolylineGeometry?.(this._prepared);
      this._diagnostics?.addGauge(
        "pendingBufferPolylines",
        this._indices.length,
      );
    }
    this._diagnostics?.addGauge(
      "residentBufferPolylineBytes",
      collection.byteLength,
    );
    this._diagnostics?.addGauge(
      "residentBufferPolylines",
      collection.primitiveCount,
    );
  }

  update(frameState) {
    if (!this.show || this._destroyed) {
      return;
    }
    if (!this.ready && this._isCurrent?.() === false) {
      this._diagnostics?.increment("cancelledBufferPolylineBuilds");
      this.destroy();
      return;
    }
    if (this.filling && !this._fill(frameState)) {
      return;
    }
    this.collection.show = this.show;
    this._updateCollection(frameState);
  }

  submitForFrame(frameState) {
    if (!this.show || this._destroyed || !this.ready) {
      return;
    }
    this._diagnostics?.increment("bufferPolylineSubmissions");
    if (this._role) {
      this._diagnostics?.increment(`bufferPolylineSubmissions:${this._role}`);
    }
    if (!this._ground) {
      return;
    }
    const provider = this._scene?.vectorProvider;
    if (!provider) {
      throw new DeveloperError(
        "BufferPolyline 贴地需要 scene.vectorProvider。",
      );
    }
    if (this._vectorProvider && this._vectorProvider !== provider) {
      this._vectorProvider.remove(this.collection);
    }
    this._vectorProvider = provider;
    provider.markForFrame(
      this.collection,
      frameState.frameNumber,
      HeightReference.CLAMP_TO_GROUND,
    );
  }

  setColor(index, color, skipUnchanged = false) {
    if (index >= this.collection.primitiveCount) {
      return false;
    }
    const polyline = this.collection.get(index, this._polyline);
    polyline.getMaterial(this._material);
    if (skipUnchanged && Color.equals(color, this._material.color)) {
      return false;
    }
    Color.clone(color, this._material.color);
    polyline.setMaterial(this._material);
    return true;
  }

  isDestroyed() {
    return this._destroyed;
  }

  destroy() {
    if (this._destroyed) {
      return;
    }
    this._vectorProvider?.remove(this.collection);
    if (this.filling) {
      this._diagnostics?.addGauge(
        "pendingBufferPolylines",
        -(this._indices.length - this._next),
      );
      this._releasePrepared();
    }
    this._diagnostics?.addGauge(
      "residentBufferPolylineBytes",
      -this.collection.byteLength,
    );
    this._diagnostics?.addGauge(
      "residentBufferPolylines",
      -this.collection.primitiveCount,
    );
    this.collection.destroy();
    this._destroyed = true;
    this.ready = false;
  }

  /** 在共享预算内继续写入片段；全部写完返回 true。 */
  _fill(frameState) {
    const budget = this._budget;
    if (budget.frameNumber !== frameState.frameNumber) {
      budget.frameNumber = frameState.frameNumber;
      budget.spent = 0;
    }
    const first = this._next;
    const started = performance.now();
    while (budget.spent < FILL_BUDGET_MS && this._next < this._indices.length) {
      const addStarted = performance.now();
      this._addNext();
      budget.spent += performance.now() - addStarted;
    }
    this._recordFill(this._next - first, performance.now() - started);
    if (this._next < this._indices.length) {
      this._scene?.requestRender?.();
      return false;
    }
    this._releasePrepared();
    return true;
  }

  _addNext() {
    const id = this._next;
    const index = this._indices[id];
    const group = this._prepared;
    Color.clone(this._getColor(id), this._material.color);
    this._material.width = this._getWidth(id);
    this.collection.add(
      {
        positions: group.positions.subarray(
          group.vertexOffsets[index] * 3,
          group.vertexOffsets[index + 1] * 3,
        ),
        material: this._material,
        pickObject: this._allowPicking ? { primitive: this, id } : undefined,
      },
      this._polyline,
    );
    this._next = id + 1;
  }

  _recordFill(count, elapsed) {
    if (count === 0) {
      return;
    }
    const diagnostics = this._diagnostics;
    diagnostics?.recordSample?.("bufferPolylineAdd", elapsed);
    diagnostics?.addFrameWork?.("bufferPolylineAdd", elapsed, count);
    diagnostics?.addGauge("pendingBufferPolylines", -count);
    diagnostics?.addGauge("residentBufferPolylines", count);
    diagnostics?.increment("createdBufferPolylines", count);
    if (this._role) {
      diagnostics?.increment(`createdBufferPolylines:${this._role}`, count);
    }
  }

  _releasePrepared() {
    this._diagnostics?.releaseBufferPolylineGeometry?.(this._prepared);
    this._prepared = undefined;
    this._indices = undefined;
    this._getColor = undefined;
    this._getWidth = undefined;
  }

  /** 首次 update 才创建并上传 GPU 缓冲，单独计时以区分上传与逐片段构建成本。 */
  _updateCollection(frameState) {
    const diagnostics = this._diagnostics;
    const firstUpdate = !this._firstUpdateDone;
    const started = firstUpdate ? diagnostics?.startTimer?.() : undefined;
    this.collection.update(frameState);
    this.ready = true;
    if (!firstUpdate) {
      return;
    }
    this._firstUpdateDone = true;
    const elapsed = diagnostics?.recordDuration?.(
      "bufferPolylineFirstUpdate",
      started,
    );
    diagnostics?.addFrameWork?.("bufferPolylineFirstUpdate", elapsed ?? 0);
    diagnostics?.recordDuration?.("bufferPolylineReady", this._buildStarted);
    this._scene?.requestRender?.();
  }
}

export default VectorTileBufferPolylinePrimitive;

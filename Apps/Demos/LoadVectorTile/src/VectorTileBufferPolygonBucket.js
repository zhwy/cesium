import Cartesian3 from "../../../../packages/core/Source/Cartesian3.js";
import Matrix4 from "../../../../packages/core/Source/Matrix4.js";
import BufferPolygonCollection from "../../../../packages/engine/Source/Scene/BufferPolygonCollection.js";
import HeightReference from "../../../../packages/engine/Source/Scene/HeightReference.js";
import VectorTileBufferPolygonGeometry from "./VectorTileBufferPolygonGeometry.js";
import VectorTileFillBucket from "./VectorTileFillBucket.js";
import VectorTileBucketUtils from "./VectorTileBucketUtils.js";
import VectorTileBucketFallbackReason from "./VectorTileBucketFallbackReason.js";
import VectorTileBufferPolygonPrimitive from "./VectorTileBufferPolygonPrimitive.js";
import VectorTileBufferPolylineGeometry from "./VectorTileBufferPolylineGeometry.js";
import VectorTileBufferPolylinePrimitive from "./VectorTileBufferPolylinePrimitive.js";

const FALLBACK_FILL_COLOR = "#ff000077";
const FALLBACK_OUTLINE_COLOR = "#ffffffff";
const DEFAULT_OUTLINE_WIDTH = 1;
const BUFFER_ROLE_ALIASES = {
  "buffer-fill": "fill",
  "buffer-fill-outline": "fill-outline",
};

/** 独立的 Buffer 面桶；fill 用 BufferPolygon，已配置的 outline 用 BufferPolyline。 */
class VectorTileBufferPolygonBucket extends VectorTileFillBucket {
  constructor(styleRule, options = {}) {
    super(styleRule, options);
    this._scene = options.scene;
    this._budget = options.bufferPolygonBudget;
    this._isCurrent = options.isCurrent;
  }

  build(polygons, zoom, tileContext = {}) {
    if (!this.buildZoom && this.buildZoom !== 0) {
      this.buildZoom = zoom;
    }
    const started = this._diagnostics?.startTimer?.();
    const { ground, height } = VectorTileBufferPolygonGeometry.getParameters(
      this.styleRule,
    );
    if (
      VectorTileBucketUtils.requiresGroundHeightOffsetFallback(this.styleRule)
    ) {
      this._diagnostics?.increment("groundHeightOffsetFallbacks");
    }
    const group = tileContext.bufferPolygons?.find(
      (prepared) => prepared.ground === ground && prepared.height === height,
    );
    if (!group) {
      throw new Error(`BufferPolygon 图层 ${this.id} 缺少 Worker 面准备结果。`);
    }

    const selection = this._selectFeatures(group, zoom, ground);
    if (selection.indices.length > 0) {
      this._addFillPrimitive(group, selection, ground);
    }
    if (this._hasOutline()) {
      this._addOutlinePrimitive(tileContext.bufferPolylines, zoom);
    }

    const buildMs = this._diagnostics?.recordDuration?.(
      "bufferPolygonBuild",
      started,
    );
    this._diagnostics?.addFrameWork?.("bufferPolygonBuild", buildMs ?? 0);
    return this;
  }

  _hasOutline() {
    return Object.prototype.hasOwnProperty.call(
      this.styleRule.paint ?? {},
      "fill-outline-color",
    );
  }

  /** 按样式筛出要素，同时统计集合容量。 */
  _selectFeatures(group, zoom, ground) {
    const selection = {
      indices: [],
      vertexCount: 0,
      holeCount: 0,
      triangleCount: 0,
    };
    for (let i = 0; i < group.featureIndices.length; i++) {
      const featureIndex = group.featureIndices[i];
      const feature = this._featureTable[featureIndex];
      if (
        !VectorTileBucketUtils.doesStyleRuleMatchMetadata(
          feature,
          group.geometryTypes[i],
          this.styleRule,
          zoom,
          { ignoreZoomRange: true },
        )
      ) {
        continue;
      }
      selection.indices.push(i);
      selection.vertexCount +=
        group.vertexOffsets[i + 1] - group.vertexOffsets[i];
      selection.holeCount += group.holeOffsets[i + 1] - group.holeOffsets[i];
      if (!ground) {
        selection.triangleCount +=
          (group.triangleOffsets[i + 1] - group.triangleOffsets[i]) / 3;
      }
    }
    return selection;
  }

  _addFillPrimitive(group, selection, ground) {
    const { indices } = selection;
    const collection = new BufferPolygonCollection({
      primitiveCountMax: indices.length,
      vertexCountMax: selection.vertexCount,
      holeCountMax: selection.holeCount,
      triangleCountMax: selection.triangleCount,
      modelMatrix: Matrix4.fromTranslation(Cartesian3.fromArray(group.origin)),
      allowPicking: this._allowPicking,
      heightReference: ground
        ? HeightReference.CLAMP_TO_GROUND
        : HeightReference.NONE,
    });
    const featureIndices = Uint32Array.from(
      indices,
      (index) => group.featureIndices[index],
    );
    const primitive = new VectorTileBufferPolygonPrimitive(collection, {
      scene: this._scene,
      ground,
      diagnostics: this._diagnostics,
      prepared: group,
      indices: Uint32Array.from(indices),
      budget: this._budget,
      allowPicking: this._allowPicking,
      isCurrent: this._isCurrent,
      getColor: (index) => this._evaluateFillColor(featureIndices[index]),
    });
    this.addPrimitive(primitive, "buffer-fill", featureIndices);
    this._diagnostics?.increment("bufferPolygonBuckets");
    this._diagnostics?.increment("createdPrimitives");
  }

  _addOutlinePrimitive(groups, zoom) {
    const started = this._diagnostics?.startTimer?.();
    const request = {
      source: "outline",
      ...VectorTileBufferPolylineGeometry.getParameters(this.styleRule),
    };
    const group = groups?.find((prepared) =>
      VectorTileBufferPolylineGeometry.isMatchingGroup(prepared, request),
    );
    if (!group) {
      throw new Error(
        `BufferPolygon 图层 ${this.id} 缺少 Worker 轮廓准备结果。`,
      );
    }
    const selection = VectorTileBufferPolylinePrimitive.select(group, {
      featureTable: this._featureTable,
      styleRule: this.styleRule,
      zoom,
      widthProperty: "fill-outline-width",
      defaultWidth: DEFAULT_OUTLINE_WIDTH,
    });
    if (selection.indices.length > 0) {
      const { primitive, featureIndices } =
        VectorTileBufferPolylinePrimitive.create(group, selection, {
          scene: this._scene,
          diagnostics: this._diagnostics,
          budget: this._budget,
          allowPicking: this._allowPicking,
          isCurrent: this._isCurrent,
          role: "outline",
          getColor: (featureIndex) => this._evaluateOutlineColor(featureIndex),
        });
      this.addPrimitive(primitive, "buffer-fill-outline", featureIndices);
      this._diagnostics?.increment("bufferPolylineBuckets");
      this._diagnostics?.increment("createdPrimitives");
    }
    this._diagnostics?.recordDuration?.("bufferPolygonOutline", started);
  }

  _evaluateOutlineColor(featureIndex) {
    const feature = this._featureTable[featureIndex];
    return VectorTileBucketUtils.evaluateColorStyleValue(
      this.styleRule.paint?.["fill-outline-color"],
      feature,
      this.buildZoom,
      FALLBACK_OUTLINE_COLOR,
      { state: this._getFeatureStateForFeature(feature) },
    );
  }

  _evaluateFillColor(featureIndex) {
    const feature = this._featureTable[featureIndex];
    return VectorTileBucketUtils.evaluateColorStyleValue(
      this.styleRule.paint?.["fill-color"],
      feature,
      this.buildZoom,
      FALLBACK_FILL_COLOR,
      { state: this._getFeatureStateForFeature(feature) },
    );
  }

  getStyleUpdateFallback(styleRule, plan) {
    for (const property of ["fill-color", "fill-outline-color"]) {
      if (
        (!plan?.changedPaths ||
          plan.changedPaths.includes(`paint.${property}`)) &&
        !this.hasResidentStyleDependencies(styleRule.paint?.[property])
      ) {
        return VectorTileBucketFallbackReason.MISSING_PROPERTIES;
      }
    }
    return super.getStyleUpdateFallback(styleRule, plan);
  }

  applyStyle(styleRule, styleRevision, plan) {
    const result = super.applyStyle(styleRule, styleRevision, plan);
    if (result.fallbackReason) {
      return result;
    }
    const updates = [
      ["buffer-fill", "paint.fill-color", (i) => this._evaluateFillColor(i)],
      [
        "buffer-fill-outline",
        "paint.fill-outline-color",
        (i) => this._evaluateOutlineColor(i),
      ],
    ];
    for (const [role, path, evaluate] of updates) {
      if (plan?.changedPaths && !plan.changedPaths.includes(path)) {
        continue;
      }
      for (const record of this.primitiveRecords) {
        if (record.role !== role) {
          continue;
        }
        record.instanceFeatureIndices.forEach((featureIndex, index) => {
          const updated = record.primitive.setColor(
            index,
            evaluate(featureIndex),
          );
          result.instanceUpdates += updated ? 1 : 0;
        });
      }
    }
    return result;
  }

  _indexFeatureStateBindings(record) {
    const role = BUFFER_ROLE_ALIASES[record.role];
    super._indexFeatureStateBindings(role ? { ...record, role } : record);
  }

  _applyFeatureStateBinding(binding) {
    if (!(
      binding.primitive instanceof VectorTileBufferPolygonPrimitive ||
      binding.primitive instanceof VectorTileBufferPolylinePrimitive
    )) {
      return super._applyFeatureStateBinding(binding);
    }
    const feature = this._featureTable[binding.featureIndex];
    return binding.primitive.setColor(
      binding.instanceId,
      VectorTileBucketUtils.evaluateColorStyleValue(
        this.styleRule.paint?.[binding.property],
        feature,
        this.buildZoom,
        binding.fallback,
        { state: this._getFeatureStateForFeature(feature) },
      ),
    );
  }
}

export default VectorTileBufferPolygonBucket;

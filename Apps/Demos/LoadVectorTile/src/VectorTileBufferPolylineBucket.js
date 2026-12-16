import VectorTileBucketFallbackReason from "./VectorTileBucketFallbackReason.js";
import VectorTileBucketUtils from "./VectorTileBucketUtils.js";
import VectorTileBufferPolylineGeometry from "./VectorTileBufferPolylineGeometry.js";
import VectorTileBufferPolylinePrimitive from "./VectorTileBufferPolylinePrimitive.js";
import VectorTilePrimitiveBucket from "./VectorTilePrimitiveBucket.js";

const FALLBACK_LINE_COLOR = "#ffff00ff";
const DEFAULT_LINE_WIDTH = 2;

/** 独立的 Buffer 线桶，消费 LineString 与 Polygon 环；旧 line 桶保持不变。 */
class VectorTileBufferPolylineBucket extends VectorTilePrimitiveBucket {
  constructor(styleRule, options = {}) {
    super(styleRule, options);
    this._scene = options.scene;
    this._budget = options.bufferPolygonBudget;
    this._isCurrent = options.isCurrent;
  }

  build(lines, zoom, tileContext = {}) {
    if (!this.buildZoom && this.buildZoom !== 0) {
      this.buildZoom = zoom;
    }
    const started = this._diagnostics?.startTimer?.();
    if (
      VectorTileBucketUtils.requiresGroundHeightOffsetFallback(this.styleRule)
    ) {
      this._diagnostics?.increment("groundHeightOffsetFallbacks");
    }
    const request = {
      source: "line",
      ...VectorTileBufferPolylineGeometry.getParameters(this.styleRule),
    };
    const group = tileContext.bufferPolylines?.find((prepared) =>
      VectorTileBufferPolylineGeometry.isMatchingGroup(prepared, request),
    );
    if (!group) {
      throw new Error(
        `BufferPolyline 图层 ${this.id} 缺少 Worker 线准备结果。`,
      );
    }

    const selection = VectorTileBufferPolylinePrimitive.select(group, {
      featureTable: this._featureTable,
      styleRule: this.styleRule,
      zoom,
      widthProperty: "line-width",
      defaultWidth: DEFAULT_LINE_WIDTH,
    });
    if (selection.indices.length > 0) {
      const { primitive, featureIndices } =
        VectorTileBufferPolylinePrimitive.create(group, selection, {
          scene: this._scene,
          diagnostics: this._diagnostics,
          budget: this._budget,
          allowPicking: this._allowPicking,
          isCurrent: this._isCurrent,
          role: "line",
          getColor: (featureIndex) => this._evaluateLineColor(featureIndex),
        });
      this.addPrimitive(primitive, "buffer-line", featureIndices);
      this._diagnostics?.increment("bufferPolylineBuckets");
      this._diagnostics?.increment("createdPrimitives");
    }

    const buildMs = this._diagnostics?.recordDuration?.(
      "bufferPolylineBuild",
      started,
    );
    this._diagnostics?.addFrameWork?.("bufferPolylineBuild", buildMs ?? 0);
    return this;
  }

  _evaluateLineColor(featureIndex) {
    const feature = this._featureTable[featureIndex];
    return VectorTileBucketUtils.evaluateColorStyleValue(
      this.styleRule.paint?.["line-color"],
      feature,
      this.buildZoom,
      FALLBACK_LINE_COLOR,
      {
        state: this._getFeatureStateForFeature(feature),
        config: this._styleConfig,
      },
    );
  }

  getStyleUpdateFallback(styleRule, plan) {
    if (
      (!plan?.changedPaths || plan.changedPaths.includes("paint.line-color")) &&
      !this.hasResidentStyleDependencies(styleRule.paint?.["line-color"])
    ) {
      return VectorTileBucketFallbackReason.MISSING_PROPERTIES;
    }
    return super.getStyleUpdateFallback(styleRule, plan);
  }

  applyStyle(styleRule, styleRevision, plan) {
    plan = this.getGeometryStylePlan(styleRule, plan);
    const result = super.applyStyle(styleRule, styleRevision, plan);
    if (
      !result.fallbackReason &&
      (!plan?.changedPaths || plan.changedPaths.includes("paint.line-color"))
    ) {
      for (const record of this.primitiveRecords) {
        if (record.role !== "buffer-line") {
          continue;
        }
        record.instanceFeatureIndices.forEach((featureIndex, index) => {
          const updated = record.primitive.setColor(
            index,
            this._evaluateLineColor(featureIndex),
          );
          result.instanceUpdates += updated ? 1 : 0;
        });
      }
    }
    return result;
  }

  _indexFeatureStateBindings(record) {
    super._indexFeatureStateBindings(
      record.role === "buffer-line" ? { ...record, role: "line" } : record,
    );
  }

  _applyFeatureStateBinding(binding) {
    if (!(binding.primitive instanceof VectorTileBufferPolylinePrimitive)) {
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
        {
          state: this._getFeatureStateForFeature(feature),
          config: this._styleConfig,
        },
      ),
    );
  }
}

export default VectorTileBufferPolylineBucket;

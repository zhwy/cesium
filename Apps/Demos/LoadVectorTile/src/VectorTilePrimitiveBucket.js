import Primitive from "../../../../packages/engine/Source/Scene/Primitive.js";
import applyAppearanceSplit from "./VectorTileAppearance.js";
import VectorTileSplitter from "./VectorTileSplitter.js";
import VectorTileStyleUtils from "./VectorTileStyleUtils.js";
import VectorTileBucketUtils from "./VectorTileBucketUtils.js";
import VectorTileStyleExpressionUtils from "./VectorTileStyleExpressionUtils.js";
import VectorTileFeatureStateUtils from "./VectorTileFeatureStateUtils.js";
import VectorTileBucketFallbackReason from "./VectorTileBucketFallbackReason.js";

const CONFIG_COLOR_BATCH_SIZE = 32;

function applyPrimitiveSplit(primitive, role, direction) {
  if (
    primitive instanceof Primitive &&
    Object.hasOwn(COLOR_ROLE_PROPERTIES, role)
  ) {
    applyAppearanceSplit(
      primitive.appearance,
      VectorTileSplitter.getDirection(direction),
    );
    return;
  }
  VectorTileSplitter.applyBuffer(primitive, role, direction);
}

const COLOR_ROLE_PROPERTIES = Object.freeze({
  line: { property: "line-color", fallback: "#ffff00ff" },
  "packed-line": { property: "line-color", fallback: "#ffff00ff" },
  fill: { property: "fill-color", fallback: "#ff000077" },
  "fill-outline": {
    property: "fill-outline-color",
    fallback: "#ffffffff",
  },
});

/**
 * 单条样式规则在单个矢量瓦片上的基础渲染桶，负责收集图元与共享点描述。
 *
 * @param {VectorTileStyleRule} styleRule 当前渲染桶对应的样式规则。
 */
class VectorTilePrimitiveBucket {
  constructor(styleRule, options = {}) {
    this.id = styleRule.id;
    this.type = styleRule.type;
    this.sourceLayer = styleRule.sourceLayer;
    this.styleRule = styleRule;
    this.buildZoom = options.vectorTile?.level;
    this.bucketRevision = options.bucketRevision ?? 0;
    this.appliedStyleRevision = options.styleRevision ?? 0;
    this.appliedPointStyleRevision = this.appliedStyleRevision;
    this.appliedConfigRevision = options.configRevision ?? 0;
    this.pendingStyleRevision = undefined;
    this.pendingStylePlan = undefined;
    this.pendingReplacement = undefined;
    this.primitives = [];
    this.primitiveRecords = [];
    this.pointDescriptors = {
      billboards: [],
      labels: [],
    };
    this._allowPicking = options.allowPicking ?? false;
    this._diagnostics = options.diagnostics;
    this._featureTable = options.featureTable ?? [];
    this._propertyProjection = options.propertyProjection;
    this._pickProperties = options.pickProperties;
    this._pickRegistry = options.pickRegistry;
    this._sourceId = options.sourceId;
    this._vectorTile = options.vectorTile;
    this._featureStateStore = options.featureStateStore;
    this._styleConfig = options.styleConfig;
    this._featureStateOwner = options.featureStateOwner;
    this._featureStateBindings = new Map();
    this._pendingFeatureStateKeys = new Map();
    this._registeredFeatureStateKeys = undefined;
    this._residentFeatureTableEntries =
      options.residentFeatureTableEntries ?? 0;
    this._residentPickPropertyValues = options.residentPickPropertyValues ?? 0;
    this._stored = false;
    this._destroyed = false;
  }

  addPrimitive(primitive, role = "generic", instanceFeatureIndices) {
    if (primitive) {
      applyPrimitiveSplit(primitive, role, this.styleRule.splitDirection);
      this.primitives.push(primitive);
      this.primitiveRecords.push({
        primitive,
        role,
        instanceFeatureIndices:
          instanceFeatureIndices === undefined
            ? undefined
            : Uint32Array.from(instanceFeatureIndices),
      });
      this._indexFeatureStateBindings(
        this.primitiveRecords[this.primitiveRecords.length - 1],
      );
    }
  }

  addPrimitives(primitives, role = "generic") {
    primitives.forEach((primitive) => this.addPrimitive(primitive, role));
  }

  addBillboardDescriptor(descriptor, featureIndex) {
    if (descriptor) {
      descriptor._vectorTileFeatureIndex = featureIndex;
      VectorTileSplitter.applyBillboard(
        descriptor,
        this.styleRule.splitDirection,
      );
      this.pointDescriptors.billboards.push(descriptor);
    }
  }

  addLabelDescriptor(descriptor, featureIndex) {
    if (descriptor) {
      descriptor._vectorTileFeatureIndex = featureIndex;
      this.pointDescriptors.labels.push(descriptor);
    }
  }

  createPickContext() {
    if (!this._allowPicking || !this._vectorTile) {
      return undefined;
    }
    return {
      featureTable: this._featureTable,
      pickProperties: this._pickProperties,
      sourceId: this._sourceId,
      sourceLayer: this.sourceLayer,
      styleLayerId: this.id,
      tile: {
        x: this._vectorTile.x,
        y: this._vectorTile.y,
        level: this._vectorTile.level,
      },
    };
  }

  get pointCount() {
    return (
      this.pointDescriptors.billboards.length +
      this.pointDescriptors.labels.length
    );
  }

  get length() {
    return this.primitives.length + this.pointCount;
  }

  hasResidentStyleDependencies(...values) {
    const dependencies =
      VectorTileStyleExpressionUtils.collectVectorStylePropertyDependencies(
        ...values,
      );
    const projection = this._propertyProjection;
    if (!projection || projection.retainAll) {
      return true;
    }
    if (dependencies.all) {
      return false;
    }
    const residentProperties = new Set(projection.properties ?? []);
    return dependencies.properties.every((name) =>
      residentProperties.has(name),
    );
  }

  getPointStyleValues() {
    return [];
  }

  getPointUpdateProperties() {
    return [];
  }

  isPrimitiveVisible(primitive) {
    if (this.styleRule.visibility === false) {
      return false;
    }
    const record = this.primitiveRecords.find(
      (candidate) => candidate.primitive === primitive,
    );
    return !(
      isOutlineRole(record?.role) &&
      !Object.prototype.hasOwnProperty.call(
        this.styleRule.paint ?? {},
        "fill-outline-color",
      )
    );
  }

  getStyleUpdateFallback(styleRule, plan) {
    if (
      this.type === "fill" &&
      doesPlanChangeProperty(plan, "paint.fill-outline-color") &&
      Object.prototype.hasOwnProperty.call(
        styleRule.paint ?? {},
        "fill-outline-color",
      ) &&
      !this.primitiveRecords.some((record) => isOutlineRole(record.role))
    ) {
      return VectorTileBucketFallbackReason.MISSING_BUCKET;
    }
    const colorValues = [];
    for (const record of this.primitiveRecords) {
      const colorStyle = COLOR_ROLE_PROPERTIES[record.role];
      if (
        !colorStyle ||
        !doesPlanChangeProperty(plan, `paint.${colorStyle.property}`)
      ) {
        continue;
      }
      const value = styleRule.paint?.[colorStyle.property];
      if (
        record.role === "fill-outline" &&
        !Object.prototype.hasOwnProperty.call(
          styleRule.paint ?? {},
          colorStyle.property,
        )
      ) {
        continue;
      }
      if (
        record.role === "packed-line" &&
        VectorTileStyleExpressionUtils.isVectorStyleExpression(value)
      ) {
        return VectorTileBucketFallbackReason.MISSING_PROPERTIES;
      }
      colorValues.push(value);
    }
    colorValues.push(...this.getPointStyleValues(styleRule, plan));
    if (!this.hasResidentStyleDependencies(...colorValues)) {
      return VectorTileBucketFallbackReason.MISSING_PROPERTIES;
    }

    for (const record of this.primitiveRecords) {
      const colorStyle = COLOR_ROLE_PROPERTIES[record.role];
      if (
        !colorStyle ||
        !doesPlanChangeProperty(plan, `paint.${colorStyle.property}`) ||
        record.primitive.appearance?.translucent !== false
      ) {
        continue;
      }
      const value = styleRule.paint?.[colorStyle.property];
      if (hasTranslucentRecordColor(record, value, colorStyle.fallback, this)) {
        return VectorTileBucketFallbackReason.RENDER_STATE;
      }
    }
    return undefined;
  }

  // 缓存恢复和替换时可能没有 plan，或已跨过多次样式更新。
  getGeometryStylePlan(styleRule, plan) {
    if (
      this.styleRule.splitDirection === styleRule.splitDirection &&
      !plan?.changedPaths?.includes("splitDirection")
    ) {
      return plan;
    }
    return VectorTileStyleUtils.createVectorTileStyleUpdatePlan(
      { ...this.styleRule },
      { ...styleRule },
    );
  }

  applyStyle(styleRule, styleRevision, plan) {
    const geometry = this.type === "fill" || this.type === "line";
    if (geometry && !this.styleRule.useBufferPrimitive) {
      plan = this.getGeometryStylePlan(styleRule, plan);
      // 未就绪时 styleRule 已更新，但颜色尚未写入实例。保留此前待写入的字段。
      if (this.pendingStyleRevision !== undefined && plan?.changedPaths) {
        const pending = this.pendingStylePlan?.changedPaths;
        plan = pending
          ? {
              ...plan,
              changedPaths: [...new Set([...pending, ...plan.changedPaths])],
            }
          : undefined;
      }
    }
    const fallbackReason = this.getStyleUpdateFallback(styleRule, plan);
    if (fallbackReason) {
      this.pendingReplacement = {
        styleRule,
        styleRevision,
        reason: fallbackReason,
      };
      return { fallbackReason, instanceUpdates: 0, pointUpdates: 0 };
    }

    const splitOnly =
      geometry &&
      plan?.changedPaths?.every((path) => path === "splitDirection");
    if (!splitOnly && this.styleRule !== styleRule) {
      this._pendingConfigColors = undefined;
    }
    this.styleRule = styleRule;
    if (!splitOnly) {
      this._rebuildFeatureStateBindings();
    }
    this.pendingStyleRevision = styleRevision;
    this.pendingStylePlan = plan;
    const visible = styleRule.visibility !== false;
    for (const record of this.primitiveRecords) {
      applyPrimitiveSplit(
        record.primitive,
        record.role,
        styleRule.splitDirection,
      );
      record.primitive.show =
        visible && this.isPrimitiveVisible(record.primitive);
    }
    if (this._vectorTile?.primitiveStyleRules?.[this.id]) {
      this._vectorTile.primitiveStyleRules[this.id] = styleRule;
    }
    const updateSplit =
      this.pointDescriptors.billboards.length > 0 &&
      doesPlanChangeProperty(plan, "splitDirection");
    const pointBucket = this._vectorTile?.pointBuckets?.[this.id];
    if (pointBucket) {
      pointBucket.styleRule = styleRule;
      pointBucket.updateProperties = this.getPointUpdateProperties(plan);
      if (updateSplit) {
        pointBucket.updateProperties.push("splitDirection");
      }
    }

    let pointUpdates = 0;
    if (this.appliedPointStyleRevision < styleRevision) {
      pointUpdates =
        this.updatePointDescriptors?.(styleRule, styleRevision, plan) ?? 0;
      // symbol 的文字与图标数量可能不同，方向更新独立于文字颜色的分批范围。
      if (updateSplit) {
        for (const descriptor of this.pointDescriptors.billboards) {
          VectorTileSplitter.applyBillboard(
            descriptor,
            styleRule.splitDirection,
          );
        }
        if (!pointUpdates) {
          pointUpdates = this.pointDescriptors.billboards.length;
        }
      }
      this.appliedPointStyleRevision = styleRevision;
    }

    let instanceUpdates = 0;
    let pendingReady = false;
    for (const record of this.primitiveRecords) {
      const colorStyle = COLOR_ROLE_PROPERTIES[record.role];
      if (
        !colorStyle ||
        !doesPlanChangeProperty(plan, `paint.${colorStyle.property}`)
      ) {
        continue;
      }
      const value = styleRule.paint?.[colorStyle.property];
      if (
        record.role === "fill-outline" &&
        !Object.prototype.hasOwnProperty.call(
          styleRule.paint ?? {},
          colorStyle.property,
        )
      ) {
        continue;
      }
      if (record.role === "packed-line") {
        const color = VectorTileBucketUtils.evaluateColorStyleValue(
          value,
          undefined,
          this.buildZoom,
          colorStyle.fallback,
        );
        const uniforms = record.primitive.appearance?.material?.uniforms;
        if (uniforms) {
          uniforms.color = color;
          instanceUpdates++;
        }
        continue;
      }
      if (!record.primitive.ready) {
        pendingReady = true;
        continue;
      }

      const featureIndices = record.instanceFeatureIndices ?? [];
      for (
        let instanceId = 0;
        instanceId < featureIndices.length;
        ++instanceId
      ) {
        const attributes =
          record.primitive.getGeometryInstanceAttributes?.(instanceId);
        if (!attributes) {
          continue;
        }
        const feature = this._featureTable[featureIndices[instanceId]];
        const color = VectorTileBucketUtils.evaluateColorStyleValue(
          value,
          feature,
          this.buildZoom,
          colorStyle.fallback,
          {
            state: this._getFeatureStateForFeature(feature),
            config: this._styleConfig,
          },
        );
        VectorTileBucketUtils.writeInstanceColor(attributes, color);
        instanceUpdates++;
      }
    }

    if (!pendingReady) {
      this.appliedStyleRevision = styleRevision;
      this.pendingStyleRevision = undefined;
      this.pendingStylePlan = undefined;
      this.pendingReplacement = undefined;
      if (pointBucket) {
        pointBucket.styleRevision = styleRevision;
      }
    }
    return { pendingReady, instanceUpdates, pointUpdates };
  }

  applyConfigColors(state, budget) {
    const revision = state.configRevision;
    if (this.appliedConfigRevision === revision) {
      return true;
    }

    if (this._pendingConfigColors?.revision !== revision) {
      const changedPaths = [];
      for (const [path, fieldRevision] of state.configColorRevisions) {
        if (fieldRevision > this.appliedConfigRevision) {
          changedPaths.push(path);
        }
      }
      this._pendingConfigColors = {
        revision,
        changedPaths,
        recordIndex: 0,
        instanceIndex: 0,
        pointIndex: 0,
      };
    }

    const progress = this._pendingConfigColors;
    const result = this.updateConfigPrimitiveColors(progress, budget);
    if (result !== true) {
      if (result === VectorTileBucketFallbackReason.RENDER_STATE) {
        this._pendingConfigColors = undefined;
      }
      return result;
    }

    if (this.pointCount && progress.changedPaths.length) {
      const count =
        this.type === "circle"
          ? this.pointDescriptors.billboards.length
          : this.pointDescriptors.labels.length;
      while (progress.pointIndex < count) {
        if (budget && budget.remainingMs <= 0) {
          return false;
        }
        const start = budget && performance.now();
        const end = Math.min(
          progress.pointIndex + CONFIG_COLOR_BATCH_SIZE,
          count,
        );
        this.updatePointDescriptors(
          this.styleRule,
          this.appliedStyleRevision,
          progress,
          progress.pointIndex,
          end,
        );
        progress.pointIndex = end;
        if (budget) {
          budget.remainingMs -= performance.now() - start;
        }
      }
      const pointBucket = this._vectorTile?.pointBuckets?.[this.id];
      if (pointBucket?.descriptors === this.pointDescriptors) {
        pointBucket.configRevision = revision;
        pointBucket.configPropertyRevisions ??= new Map();
        for (const property of this.getPointUpdateProperties(progress)) {
          pointBucket.configPropertyRevisions.set(property, revision);
        }
      }
    }

    this.appliedConfigRevision = revision;
    this._pendingConfigColors = undefined;
    return true;
  }

  updateConfigPrimitiveColors(progress, budget) {
    while (progress.recordIndex < this.primitiveRecords.length) {
      const record = this.primitiveRecords[progress.recordIndex];
      const buffer = record.role.startsWith("buffer-");
      const role = buffer ? record.role.slice("buffer-".length) : record.role;
      const colorStyle = COLOR_ROLE_PROPERTIES[role];
      if (
        !colorStyle ||
        !progress.changedPaths.includes(`paint.${colorStyle.property}`)
      ) {
        progress.recordIndex++;
        continue;
      }

      const primitive = record.primitive;
      if (!primitive.ready || (budget && budget.remainingMs <= 0)) {
        return false;
      }
      const indices = record.instanceFeatureIndices;
      const started = budget && performance.now();
      const end = Math.min(
        progress.instanceIndex + CONFIG_COLOR_BATCH_SIZE,
        indices.length,
      );
      let writes = 0;
      let result = true;
      const first = progress.instanceIndex;
      for (; progress.instanceIndex < end; ++progress.instanceIndex) {
        const index = progress.instanceIndex;
        const feature = this._featureTable[indices[index]];
        const color = VectorTileBucketUtils.evaluateColorStyleValue(
          this.styleRule.paint?.[colorStyle.property],
          feature,
          this.buildZoom,
          colorStyle.fallback,
          {
            state: this._getFeatureStateForFeature(feature),
            config: this._styleConfig,
          },
        );
        if (primitive.appearance?.translucent === false && color.alpha < 1) {
          result = VectorTileBucketFallbackReason.RENDER_STATE;
          break;
        }
        writes += Number(
          buffer
            ? primitive.setColor(index, color, true)
            : VectorTileBucketUtils.writeInstanceColor(
                primitive.getGeometryInstanceAttributes(index),
                color,
                true,
              ),
        );
      }
      if (budget) {
        budget.remainingMs -= performance.now() - started;
      }
      const prefix = role === "fill" ? "configFillColor" : "configLineColor";
      this._diagnostics?.increment(
        `${prefix}Evaluations`,
        progress.instanceIndex - first + Number(result !== true),
      );
      this._diagnostics?.increment(`${prefix}Writes`, writes);
      if (result !== true) {
        return result;
      }
      if (progress.instanceIndex === indices.length) {
        progress.recordIndex++;
        progress.instanceIndex = 0;
      }
    }
    return true;
  }

  _rebuildFeatureStateBindings() {
    const registered =
      this._stored || this._registeredFeatureStateKeys !== undefined;
    if (registered) {
      this._featureStateOwner?.unregisterFeatureStateBucket?.(this);
    }
    this._featureStateBindings.clear();
    this._pendingFeatureStateKeys.clear();
    for (const record of this.primitiveRecords) {
      this._indexFeatureStateBindings(record);
    }
    if (registered) {
      this._featureStateOwner?.registerFeatureStateBucket?.(this);
    }
  }

  getFeatureStateKeys() {
    return [...this._featureStateBindings.keys()];
  }

  applyFeatureState(target) {
    const key = VectorTileFeatureStateUtils.encodeFeatureStateKey(
      target.sourceLayer,
      target.id,
    );
    const bindings = this._featureStateBindings.get(key);
    if (!bindings || bindings.length === 0) {
      return { instanceUpdates: 0, deferredUpdates: 0 };
    }

    let instanceUpdates = 0;
    let deferredUpdates = 0;
    for (const binding of bindings) {
      if (!binding.primitive.ready && binding.primitive.filling !== true) {
        this._pendingFeatureStateKeys.set(
          key,
          this._featureStateStore.revision,
        );
        deferredUpdates++;
        continue;
      }
      if (this._applyFeatureStateBinding(binding)) {
        instanceUpdates++;
      }
    }
    return { instanceUpdates, deferredUpdates };
  }

  applyPendingFeatureStateUpdates() {
    if (this._pendingFeatureStateKeys.size === 0) {
      return { instanceUpdates: 0, deferredUpdates: 0 };
    }

    let instanceUpdates = 0;
    let remaining = 0;
    for (const key of [...this._pendingFeatureStateKeys.keys()]) {
      const bindings = this._featureStateBindings.get(key) ?? [];
      let hasPending = false;
      for (const binding of bindings) {
        if (!binding.primitive.ready && binding.primitive.filling !== true) {
          hasPending = true;
          continue;
        }
        if (this._applyFeatureStateBinding(binding)) {
          instanceUpdates++;
        }
      }
      if (hasPending) {
        remaining++;
        this._pendingFeatureStateKeys.set(
          key,
          this._featureStateStore.revision,
        );
      } else {
        this._pendingFeatureStateKeys.delete(key);
      }
    }
    return { instanceUpdates, deferredUpdates: remaining };
  }

  destroy() {
    if (this._destroyed) {
      return;
    }
    this._destroyed = true;
    this._pendingConfigColors = undefined;
    this.primitiveRecords.forEach(({ primitive }) => {
      this._pickRegistry?.unregister(primitive);
      if (!primitive.isDestroyed()) {
        primitive.destroy();
      }
    });
    this._featureStateOwner?.unregisterFeatureStateBucket?.(this);
    if (this._stored) {
      this._diagnostics?.addGauge("residentStyleBuckets", -1);
      this._diagnostics?.addGauge(
        "residentRenderPrimitives",
        -this.primitiveRecords.length,
      );
      this._diagnostics?.addGauge(
        "residentFeatureTableEntries",
        -this._residentFeatureTableEntries,
      );
      this._diagnostics?.addGauge(
        "residentPickPropertyValues",
        -this._residentPickPropertyValues,
      );
    }
    this.primitives.length = 0;
    this.primitiveRecords.length = 0;
    this.pointDescriptors.billboards.length = 0;
    this.pointDescriptors.labels.length = 0;
    this._featureStateBindings.clear();
    this._pendingFeatureStateKeys.clear();
  }

  static storeVectorTileBucket(vectorTile, bucket, styleRule) {
    if (bucket.length === 0) {
      bucket.destroy();
      return false;
    }

    bucket._stored = true;
    bucket._featureStateOwner?.registerFeatureStateBucket?.(bucket);
    if (!vectorTile.buckets) {
      vectorTile.buckets = {};
    }
    if (!vectorTile.primitives) {
      vectorTile.primitives = {};
    }
    if (!vectorTile.primitiveStyleRules) {
      vectorTile.primitiveStyleRules = {};
    }
    vectorTile.buckets[bucket.id] = bucket;
    bucket._diagnostics?.addGauge("residentStyleBuckets", 1);
    bucket._diagnostics?.addGauge(
      "residentRenderPrimitives",
      bucket.primitiveRecords.length,
    );
    bucket._diagnostics?.addGauge(
      "residentFeatureTableEntries",
      bucket._residentFeatureTableEntries,
    );
    bucket._diagnostics?.addGauge(
      "residentPickPropertyValues",
      bucket._residentPickPropertyValues,
    );

    const pickContext = bucket.createPickContext();
    if (pickContext) {
      bucket.primitiveRecords.forEach((record) => {
        if (record.instanceFeatureIndices) {
          bucket._pickRegistry?.registerPrimitive(record.primitive, {
            ...pickContext,
            instanceFeatureIndices: record.instanceFeatureIndices,
          });
        }
      });
    }

    if (bucket.primitives.length > 0) {
      vectorTile.primitives[bucket.id] = bucket.primitives;
      vectorTile.primitiveStyleRules[bucket.id] = styleRule;
    }

    if (bucket.pointCount > 0) {
      if (!vectorTile.pointBuckets) {
        vectorTile.pointBuckets = {};
      }
      vectorTile.pointBuckets[bucket.id] = {
        styleRule,
        descriptors: bucket.pointDescriptors,
        pickContext,
        styleRevision: bucket.appliedStyleRevision,
        configRevision: bucket.appliedConfigRevision,
      };
    }
    return true;
  }

  _indexFeatureStateBindings(record) {
    const colorStyle = COLOR_ROLE_PROPERTIES[record.role];
    if (
      !colorStyle ||
      record.role === "packed-line" ||
      !record.instanceFeatureIndices ||
      !VectorTileStyleExpressionUtils.hasVectorStyleFeatureStateDependency(
        this.styleRule.paint?.[colorStyle.property],
      )
    ) {
      return;
    }
    if (
      record.role === "fill-outline" &&
      !Object.prototype.hasOwnProperty.call(
        this.styleRule.paint ?? {},
        colorStyle.property,
      )
    ) {
      return;
    }

    for (
      let instanceId = 0;
      instanceId < record.instanceFeatureIndices.length;
      ++instanceId
    ) {
      const featureIndex = record.instanceFeatureIndices[instanceId];
      const feature = this._featureTable[featureIndex];
      if (!feature || feature.id === undefined || feature.id === null) {
        continue;
      }
      const key = VectorTileFeatureStateUtils.encodeFeatureStateKey(
        this.sourceLayer,
        feature.id,
      );
      let bindings = this._featureStateBindings.get(key);
      if (!bindings) {
        bindings = [];
        this._featureStateBindings.set(key, bindings);
      }
      bindings.push({
        primitive: record.primitive,
        role: record.role,
        instanceId,
        featureIndex,
        property: colorStyle.property,
        fallback: colorStyle.fallback,
      });
    }
  }

  _applyFeatureStateBinding(binding) {
    const attributes = binding.primitive.getGeometryInstanceAttributes?.(
      binding.instanceId,
    );
    if (!attributes) {
      return false;
    }
    const feature = this._featureTable[binding.featureIndex];
    const color = VectorTileBucketUtils.evaluateColorStyleValue(
      this.styleRule.paint?.[binding.property],
      feature,
      this.buildZoom,
      binding.fallback,
      {
        state: this._getFeatureStateForFeature(feature),
        config: this._styleConfig,
      },
    );
    return VectorTileBucketUtils.writeInstanceColor(attributes, color);
  }

  _getFeatureStateForFeature(feature) {
    if (!feature || !this._featureStateStore) {
      return {};
    }
    return this._featureStateStore.peek(this.sourceLayer, feature.id);
  }
}

function hasTranslucentRecordColor(record, value, fallback, bucket) {
  const featureIndices = record.instanceFeatureIndices;
  const options = { config: bucket._styleConfig };
  if (!featureIndices || featureIndices.length === 0) {
    return (
      VectorTileBucketUtils.evaluateColorStyleValue(
        value,
        undefined,
        bucket.buildZoom,
        fallback,
        options,
      ).alpha < 1
    );
  }
  const usesConfig =
    VectorTileStyleExpressionUtils.collectVectorStyleConfigDependencies(value)
      .length > 0;
  for (const featureIndex of featureIndices) {
    const feature = bucket._featureTable[featureIndex];
    if (usesConfig) {
      options.state = bucket._getFeatureStateForFeature(feature);
    }
    if (
      VectorTileBucketUtils.evaluateColorStyleValue(
        value,
        feature,
        bucket.buildZoom,
        fallback,
        options,
      ).alpha < 1
    ) {
      return true;
    }
  }
  return false;
}

function doesPlanChangeProperty(plan, path) {
  return !plan?.changedPaths || plan.changedPaths.includes(path);
}

function isOutlineRole(role) {
  return role === "fill-outline" || role === "buffer-fill-outline";
}

export default VectorTilePrimitiveBucket;

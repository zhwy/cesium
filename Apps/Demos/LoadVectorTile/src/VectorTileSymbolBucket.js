import VectorTileStyleUpdateType from "./VectorTileStyleUpdateType.js";
import BoundingRectangle from "../../../../packages/core/Source/BoundingRectangle.js";
import Color from "../../../../packages/core/Source/Color.js";
import DistanceDisplayCondition from "../../../../packages/core/Source/DistanceDisplayCondition.js";
import NearFarScalar from "../../../../packages/core/Source/NearFarScalar.js";
import VectorTileStyleUtils from "./VectorTileStyleUtils.js";
import VectorTileBucketFallbackReason from "./VectorTileBucketFallbackReason.js";
import { isValidSymbolValue, symbolFields } from "./VectorTileSymbolPaint.js";
import Cartesian2 from "../../../../packages/core/Source/Cartesian2.js";
import Cartesian3 from "../../../../packages/core/Source/Cartesian3.js";
import defined from "../../../../packages/core/Source/defined.js";
import HeightReference from "../../../../packages/engine/Source/Scene/HeightReference.js";
import HorizontalOrigin from "../../../../packages/engine/Source/Scene/HorizontalOrigin.js";
import LabelStyle from "../../../../packages/engine/Source/Scene/LabelStyle.js";
import VerticalOrigin from "../../../../packages/engine/Source/Scene/VerticalOrigin.js";
import VectorTileStyleExpressionUtils from "./VectorTileStyleExpressionUtils.js";
import VectorTilePrimitiveBucket from "./VectorTilePrimitiveBucket.js";
import VectorTileBucketUtils from "./VectorTileBucketUtils.js";

const SYMBOL_ANCHOR_MAP = Object.freeze({
  center: {
    horizontalOrigin: "CENTER",
    verticalOrigin: "CENTER",
  },
  left: {
    horizontalOrigin: "LEFT",
    verticalOrigin: "CENTER",
  },
  right: {
    horizontalOrigin: "RIGHT",
    verticalOrigin: "CENTER",
  },
  top: {
    horizontalOrigin: "CENTER",
    verticalOrigin: "TOP",
  },
  bottom: {
    horizontalOrigin: "CENTER",
    verticalOrigin: "BOTTOM",
  },
  "top-left": {
    horizontalOrigin: "LEFT",
    verticalOrigin: "TOP",
  },
  "top-right": {
    horizontalOrigin: "RIGHT",
    verticalOrigin: "TOP",
  },
  "bottom-left": {
    horizontalOrigin: "LEFT",
    verticalOrigin: "BOTTOM",
  },
  "bottom-right": {
    horizontalOrigin: "RIGHT",
    verticalOrigin: "BOTTOM",
  },
});

/**
 * 面向 Cesium 的 `symbol` 渲染桶，对单条样式规则在单个矢量瓦片上的结果进行收集。
 *
 * 该桶不会生成几何实例，而是输出 Cesium 集合描述：
 * 图标走 `BillboardCollection`，文本走 `LabelCollection`。当前实现刻意不处理
 * 碰撞检测与避让逻辑。
 *
 * @param {object} styleRule 当前桶对应的样式规则。
 * @param {object} [options={}] 构造参数。
 * @param {Scene} [options.scene] Cesium 场景，用于解析图标尺寸等上下文。
 * @param {Function} [options.iconResolver] 图标解析函数，负责把样式中的图标引用映射到资源。
 * @param {boolean} [options.allowPicking=false] 是否为生成的图元启用拾取。
 * @param {VectorTileDiagnostics} [options.diagnostics] 诊断采样器，用于记录符号桶指标。
 * @param {boolean} [options.ignoreZoomRange=false] 是否忽略样式规则中的缩放级别限制。
 */
class VectorTileSymbolBucket extends VectorTilePrimitiveBucket {
  static createVectorTileIconResolver(...registries) {
    return createVectorTileIconResolver(...registries);
  }

  constructor(styleRule, options = {}) {
    super(VectorTileStyleUtils.normalizeSymbolFields(styleRule), options);
    this._labelCandidates = new Map();
    this._scene = options.scene;
    this._iconResolver = options.iconResolver ?? createVectorTileIconResolver();
    this._allowPicking = options.allowPicking ?? false;
    this._diagnostics = options.diagnostics;
    this._ignoreZoomRange = options.ignoreZoomRange ?? false;
  }

  build(points, zoom) {
    const positions = points?.positions ?? [];
    let billboardCount = 0;
    let labelCount = 0;

    for (let i = 0; i < positions.length / 2; ++i) {
      const pointMetadata = VectorTileBucketUtils.getGeometryFeature(
        this._featureTable,
        points,
        i,
      );
      const featureIndex = VectorTileBucketUtils.getGeometryFeatureIndex(
        points,
        i,
      );
      if (
        !doesSymbolStyleRuleMatchMetadata(pointMetadata, this.styleRule, zoom, {
          ignoreZoomRange: this._ignoreZoomRange,
        })
      ) {
        continue;
      }

      const position = Cartesian3.fromDegrees(
        positions[i * 2],
        positions[i * 2 + 1],
        VectorTileBucketUtils.getStyleRuleHeightOffset(this.styleRule),
      );

      const billboardOptions = createBillboardOptions(
        this._scene,
        position,
        pointMetadata,
        this.styleRule,
        zoom,
        this._iconResolver,
        this._allowPicking,
        featureIndex,
      );
      if (billboardOptions) {
        this.addBillboardDescriptor(billboardOptions, featureIndex);
        billboardCount++;
      }

      const labelOptions = createLabelOptions(
        this._scene,
        position,
        pointMetadata,
        this.styleRule,
        zoom,
        this._allowPicking,
        featureIndex,
        this._styleConfig,
      );
      this._labelCandidates.set(featureIndex, {
        metadata: pointMetadata,
        hasText: !!labelOptions,
      });
      if (labelOptions) {
        this.addLabelDescriptor(labelOptions, featureIndex);
        labelCount++;
      }
    }

    this._diagnostics?.increment("symbolBillboards", billboardCount);
    this._diagnostics?.increment("symbolLabels", labelCount);
    return this;
  }

  getPointStyleValues(styleRule, plan) {
    const values = [];
    for (const [path, { scope, field }] of symbolFields) {
      if (doesPlanChangeProperty(plan, path)) {
        values.push(styleRule[scope]?.[field]);
      }
    }
    return values;
  }

  getStyleUpdateFallback(styleRule, plan) {
    const fallback = super.getStyleUpdateFallback(styleRule, plan);
    if (fallback) {
      return fallback;
    }
    for (const field of ["icon-image", "icon-image-sub-region", "text-field"]) {
      if (!doesPlanChangeProperty(plan, `layout.${field}`)) {
        continue;
      }
      if (
        VectorTileStyleUtils.areStyleValuesEqual(
          this.styleRule.layout?.[field],
          styleRule.layout?.[field],
        )
      ) {
        continue;
      }
      if (field !== "text-field") {
        return VectorTileBucketFallbackReason.MISSING_BUCKET;
      }
      for (const { metadata, hasText } of this._labelCandidates.values()) {
        const value = evaluateSymbolStyleValue(
          styleRule.layout?.[field],
          metadata,
          this.buildZoom,
        );
        if ((defined(value) && value !== "") !== hasText) {
          return VectorTileBucketFallbackReason.MISSING_BUCKET;
        }
      }
    }
  }

  getPointUpdateProperties(plan, prefix) {
    const properties = new Set();
    for (const [
      path,
      { field, properties: keys, updateType },
    ] of symbolFields) {
      if (
        (!prefix || field.startsWith(prefix)) &&
        updateType === VectorTileStyleUpdateType.IN_PLACE_APPEARANCE &&
        doesPlanChangeProperty(plan, path)
      ) {
        keys.forEach((key) => properties.add(key));
      }
    }
    if (doesPlanChangeProperty(plan, "visibility")) {
      properties.add("show");
    }
    return [...properties];
  }

  updatePointDescriptors(
    styleRule,
    _styleRevision,
    plan,
    start = 0,
    end = this.pointDescriptors.labels.length,
  ) {
    let count = 0;
    for (const [prefix, descriptors] of [
      ["icon-", this.pointDescriptors.billboards],
      ["text-", this.pointDescriptors.labels],
    ]) {
      const properties = this.getPointUpdateProperties(plan, prefix);
      if (!properties.length) {
        continue;
      }
      const first = prefix === "icon-" ? 0 : start;
      const last = prefix === "icon-" ? descriptors.length : end;
      for (let i = first; i < last; ++i) {
        const descriptor = descriptors[i];
        const featureIndex = descriptor._vectorTileFeatureIndex;
        const feature = this._featureTable[featureIndex];
        const options =
          prefix === "icon-"
            ? createBillboardOptions(
                this._scene,
                descriptor.position,
                feature,
                styleRule,
                this.buildZoom,
                this._iconResolver,
                this._allowPicking,
                featureIndex,
              )
            : createLabelOptions(
                this._scene,
                descriptor.position,
                feature,
                styleRule,
                this.buildZoom,
                this._allowPicking,
                featureIndex,
                this._styleConfig,
              );
        for (const key of properties) {
          if (key === "show") {
            descriptor.show = styleRule.visibility !== false;
          } else if (options) {
            descriptor[key] = options[key];
          }
        }
        count++;
      }
    }
    return count;
  }
}

function createVectorTileIconResolver(...registries) {
  const mergedRegistry = Object.assign({}, ...registries.filter(Boolean));
  return (iconImage) =>
    resolveVectorTileIconResource(iconImage, mergedRegistry);
}

function resolveVectorTileIconResource(iconImage, registry = {}) {
  if (!defined(iconImage)) {
    return undefined;
  }
  if (
    typeof iconImage === "string" &&
    Object.prototype.hasOwnProperty.call(registry, iconImage)
  ) {
    return registry[iconImage];
  }
  return iconImage;
}

function evaluateSymbolStyleValue(value, metadata, zoom, fallback, config) {
  return VectorTileStyleExpressionUtils.evaluateVectorStyleValue(
    value,
    metadata,
    {
      zoom,
      level: zoom,
      config,
    },
    fallback,
  );
}

function translateSymbolAnchor(anchorValue, fallback = "center") {
  const anchor =
    typeof anchorValue === "string" &&
    Object.prototype.hasOwnProperty.call(SYMBOL_ANCHOR_MAP, anchorValue)
      ? anchorValue
      : fallback;
  const origins = SYMBOL_ANCHOR_MAP[anchor] ?? SYMBOL_ANCHOR_MAP.center;
  return {
    horizontalOrigin: HorizontalOrigin[origins.horizontalOrigin],
    verticalOrigin: VerticalOrigin[origins.verticalOrigin],
  };
}

function createSymbolPixelOffset(value, metadata, zoom) {
  const offset = evaluateSymbolStyleValue(value, metadata, zoom);
  if (!Array.isArray(offset) || offset.length < 2) {
    return new Cartesian2(0, 0);
  }

  const x = Number(offset[0]);
  const y = Number(offset[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return new Cartesian2(0, 0);
  }
  return new Cartesian2(x, y);
}

function createSymbolBackgroundPadding(value, metadata, zoom) {
  const padding = evaluateSymbolStyleValue(value, metadata, zoom);
  if (!defined(padding)) {
    return new Cartesian2(0, 0);
  }

  if (Array.isArray(padding)) {
    const x = Number(padding[0]);
    const y = Number(padding[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return new Cartesian2(0, 0);
    }
    return new Cartesian2(x, y);
  }

  const uniform = Number(padding);
  if (!Number.isFinite(uniform)) {
    return new Cartesian2(0, 0);
  }
  return new Cartesian2(uniform, uniform);
}

function evaluateSymbolValue(fields, field, metadata, zoom) {
  const value = evaluateSymbolStyleValue(fields?.[field], metadata, zoom);
  return isValidSymbolValue(field, value) ? value : undefined;
}

function createDistanceOptions(paint, prefix, metadata, zoom) {
  const options = {};
  for (const [suffix, key, Type] of [
    [
      "distance-display-condition",
      "distanceDisplayCondition",
      DistanceDisplayCondition,
    ],
    ["scale-by-distance", "scaleByDistance", NearFarScalar],
    ["translucency-by-distance", "translucencyByDistance", NearFarScalar],
    [
      "pixel-offset-scale-by-distance",
      "pixelOffsetScaleByDistance",
      NearFarScalar,
    ],
    ["eye-offset", "eyeOffset", Cartesian3],
  ]) {
    const tuple = evaluateSymbolValue(paint, prefix + suffix, metadata, zoom);
    options[key] = tuple
      ? new Type(...tuple)
      : key === "eyeOffset"
        ? Cartesian3.ZERO
        : undefined;
  }
  return options;
}

function createBillboardOptions(
  scene,
  position,
  metadata,
  styleRule,
  zoom,
  resolveIcon,
  allowPicking,
  featureIndex,
) {
  const iconImageValue = evaluateSymbolStyleValue(
    styleRule.layout?.["icon-image"],
    metadata,
    zoom,
  );
  const image = resolveIcon(iconImageValue);
  if (!defined(image) || image === "") {
    return undefined;
  }

  const paint = styleRule.paint;
  const color = VectorTileBucketUtils.parseCesiumColor(
    evaluateSymbolValue(paint, "icon-color", metadata, zoom),
    "#ffffff",
  );
  color.alpha *=
    evaluateSymbolValue(paint, "icon-opacity", metadata, zoom) ?? 1;
  const layout = styleRule.layout;
  const degrees = evaluateSymbolValue(layout, "icon-rotate", metadata, zoom);
  const rotation = defined(degrees)
    ? degrees * (-Math.PI / 180)
    : (evaluateSymbolValue(layout, "icon-rotation", metadata, zoom) ?? 0);
  const axis = evaluateSymbolValue(layout, "icon-aligned-axis", metadata, zoom);
  const region = evaluateSymbolValue(
    layout,
    "icon-image-sub-region",
    metadata,
    zoom,
  );
  return {
    position,
    image,
    color,
    ...createDistanceOptions(paint, "icon-", metadata, zoom),
    rotation,
    alignedAxis: axis ? new Cartesian3(...axis) : Cartesian3.ZERO,
    sizeInMeters:
      evaluateSymbolValue(layout, "icon-size-in-meters", metadata, zoom) ??
      false,
    imageSubRegion: region ? new BoundingRectangle(...region) : undefined,
    heightReference: getSymbolHeightReference(scene, styleRule),
    disableDepthTestDistance: getSymbolDisableDepthTestDistance(styleRule),
    scale: VectorTileBucketUtils.evaluateFiniteStyleNumber(
      styleRule.layout?.["icon-size"],
      metadata,
      zoom,
      1,
    ),
    width: VectorTileBucketUtils.evaluateFiniteStyleNumber(
      styleRule.layout?.["icon-width"],
      metadata,
      zoom,
      undefined,
    ),
    height: VectorTileBucketUtils.evaluateFiniteStyleNumber(
      styleRule.layout?.["icon-height"],
      metadata,
      zoom,
      undefined,
    ),
    pixelOffset: createSymbolPixelOffset(
      styleRule.layout?.["icon-offset"],
      metadata,
      zoom,
    ),
    ...translateSymbolAnchor(
      evaluateSymbolStyleValue(
        styleRule.layout?.["icon-anchor"],
        metadata,
        zoom,
        "center",
      ),
    ),
    id: allowPicking ? featureIndex : undefined,
  };
}

function createLabelOptions(
  scene,
  position,
  metadata,
  styleRule,
  zoom,
  allowPicking,
  featureIndex,
  config,
) {
  const textValue = evaluateSymbolStyleValue(
    styleRule.layout?.["text-field"],
    metadata,
    zoom,
  );
  if (!defined(textValue) || textValue === "") {
    return undefined;
  }

  const textSize = VectorTileBucketUtils.evaluateFiniteStyleNumber(
    styleRule.layout?.["text-size"],
    metadata,
    zoom,
    16,
  );
  const outlineWidth = VectorTileBucketUtils.evaluateFiniteStyleNumber(
    styleRule.paint?.["text-halo-width"],
    metadata,
    zoom,
    0,
  );
  const backgroundColorValue = evaluateSymbolStyleValue(
    styleRule.paint?.["text-background-color"],
    metadata,
    zoom,
    undefined,
    config,
  );
  const anchorValue = evaluateSymbolStyleValue(
    styleRule.layout?.["text-anchor"],
    metadata,
    zoom,
    "center",
  );

  const paint = styleRule.paint;
  const opacity =
    evaluateSymbolValue(paint, "text-opacity", metadata, zoom) ?? 1;
  const textStyle = evaluateSymbolValue(paint, "text-style", metadata, zoom);
  const hasBackgroundColor =
    defined(backgroundColorValue) && backgroundColorValue !== "";
  const showBackground =
    evaluateSymbolValue(paint, "text-show-background", metadata, zoom) ??
    hasBackgroundColor;
  const backgroundColor =
    showBackground && !hasBackgroundColor
      ? new Color(0.165, 0.165, 0.165, 0.8)
      : VectorTileBucketUtils.parseCesiumColor(
          backgroundColorValue,
          "#00000000",
        );
  const fillColor = VectorTileBucketUtils.evaluateColorStyleValue(
    paint?.["text-color"],
    metadata,
    zoom,
    "#ffffffff",
    { config },
  );
  const outlineColor = VectorTileBucketUtils.evaluateColorStyleValue(
    paint?.["text-halo-color"],
    metadata,
    zoom,
    "#000000ff",
    { config },
  );
  backgroundColor.alpha *= opacity;
  fillColor.alpha *= opacity;
  outlineColor.alpha *= opacity;
  return {
    position,
    text: String(textValue),
    font: createLabelFont(styleRule, metadata, zoom, textSize),
    ...createDistanceOptions(paint, "text-", metadata, zoom),
    scale:
      evaluateSymbolValue(styleRule.layout, "text-scale", metadata, zoom) ?? 1,
    fillColor,
    outlineColor,
    backgroundColor,
    showBackground,
    outlineWidth,
    style: textStyle
      ? LabelStyle[textStyle.toUpperCase().replaceAll("-", "_")]
      : outlineWidth > 0
        ? LabelStyle.FILL_AND_OUTLINE
        : LabelStyle.FILL,
    heightReference: getSymbolHeightReference(scene, styleRule),
    disableDepthTestDistance: getSymbolDisableDepthTestDistance(styleRule),
    pixelOffset: createSymbolPixelOffset(
      styleRule.layout?.["text-offset"],
      metadata,
      zoom,
    ),
    backgroundPadding: createSymbolBackgroundPadding(
      styleRule.layout?.["text-background-padding"],
      metadata,
      zoom,
    ),
    ...translateSymbolAnchor(anchorValue),
    id: allowPicking ? featureIndex : undefined,
  };
}

function doesSymbolStyleRuleMatchMetadata(
  metadata,
  styleRule,
  zoom,
  options = {},
) {
  return (
    (options.ignoreZoomRange ||
      VectorTileBucketUtils.isZoomInRange(zoom, styleRule)) &&
    VectorTileStyleExpressionUtils.evaluateVectorStyleFilter(
      styleRule.filter,
      metadata,
      { zoom, level: zoom },
    )
  );
}

function getSymbolHeightReference(scene, styleRule) {
  if (styleRule.terrain?.clampToGround !== true || !defined(scene)) {
    return HeightReference.NONE;
  }
  return VectorTileBucketUtils.getStyleRuleHeightOffset(styleRule) === 0.0
    ? HeightReference.CLAMP_TO_GROUND
    : HeightReference.RELATIVE_TO_GROUND;
}

function getSymbolDisableDepthTestDistance(styleRule) {
  return Number.isNaN(Number(styleRule.terrain?.disableDepthTestDistance))
    ? undefined
    : Number(styleRule.terrain.disableDepthTestDistance);
}

function createLabelFont(styleRule, metadata, zoom, textSize) {
  const explicitFont = evaluateSymbolStyleValue(
    styleRule.layout?.["text-font"],
    metadata,
    zoom,
  );
  if (typeof explicitFont === "string" && explicitFont.trim().length > 0) {
    return explicitFont;
  }

  const fontFamily = evaluateSymbolStyleValue(
    styleRule.layout?.["text-font-family"],
    metadata,
    zoom,
    "sans-serif",
  );
  return `${textSize}px ${
    typeof fontFamily === "string" && fontFamily.trim().length > 0
      ? fontFamily
      : "sans-serif"
  }`;
}

function doesPlanChangeProperty(plan, path) {
  return !plan?.changedPaths || plan.changedPaths.includes(path);
}

export default VectorTileSymbolBucket;

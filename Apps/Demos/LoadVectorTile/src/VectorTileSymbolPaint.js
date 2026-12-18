import Color from "../../../../packages/core/Source/Color.js";
import VectorTileStyleUpdateType from "./VectorTileStyleUpdateType.js";

const layoutProperties = {
  "icon-image": ["image"],
  "icon-image-sub-region": ["imageSubRegion"],
  "icon-size": ["scale"],
  "icon-width": ["width"],
  "icon-height": ["height"],
  "icon-anchor": ["horizontalOrigin", "verticalOrigin"],
  "icon-offset": ["pixelOffset"],
  "icon-size-in-meters": ["sizeInMeters"],
  "icon-rotate": ["rotation"],
  "icon-rotation": ["rotation"],
  "icon-aligned-axis": ["alignedAxis"],
  "text-field": ["text"],
  "text-size": ["font"],
  "text-font": ["font"],
  "text-font-family": ["font"],
  "text-anchor": ["horizontalOrigin", "verticalOrigin"],
  "text-offset": ["pixelOffset"],
  "text-scale": ["scale"],
  "text-background-padding": ["backgroundPadding"],
};
export const symbolLayoutFields = Object.keys(layoutProperties);

const paintProperties = {
  "icon-color": ["color"],
  "icon-opacity": ["color"],
  "text-style": ["style"],
  "text-color": ["fillColor"],
  "text-halo-color": ["outlineColor"],
  "text-halo-width": ["outlineWidth", "style"],
  "text-background-color": ["backgroundColor", "showBackground"],
  "text-show-background": ["backgroundColor", "showBackground"],
  "text-opacity": ["fillColor", "outlineColor", "backgroundColor"],
};

const distanceProperties = {
  "distance-display-condition": "distanceDisplayCondition",
  "scale-by-distance": "scaleByDistance",
  "translucency-by-distance": "translucencyByDistance",
  "pixel-offset-scale-by-distance": "pixelOffsetScaleByDistance",
  "eye-offset": "eyeOffset",
};
for (const prefix of ["icon", "text"]) {
  for (const [suffix, property] of Object.entries(distanceProperties)) {
    paintProperties[`${prefix}-${suffix}`] = [property];
  }
}

export const symbolFields = new Map();
for (const [field, properties] of Object.entries({
  ...layoutProperties,
  ...paintProperties,
})) {
  const scope = Object.hasOwn(layoutProperties, field) ? "layout" : "paint";
  const path = `${scope}.${field}`;
  const updateType =
    field === "icon-image" || field === "icon-image-sub-region"
      ? VectorTileStyleUpdateType.REBUILD_BUCKET
      : VectorTileStyleUpdateType.IN_PLACE_APPEARANCE;
  symbolFields.set(path, { field, scope, properties, updateType });
}

const tupleLengths = {
  "distance-display-condition": 2,
  "scale-by-distance": 4,
  "translucency-by-distance": 4,
  "pixel-offset-scale-by-distance": 4,
  "eye-offset": 3,
  "aligned-axis": 3,
  "image-sub-region": 4,
};

export function isValidSymbolValue(field, value) {
  if (value === undefined || value === null) {
    return true;
  }
  const suffix = field.slice(5);
  const tupleLength = tupleLengths[suffix];
  if (tupleLength) {
    if (
      !Array.isArray(value) ||
      value.length !== tupleLength ||
      !Array.from(value).every(Number.isFinite)
    ) {
      return false;
    }
    if (suffix === "eye-offset" || suffix === "aligned-axis") {
      return true;
    }
    if (suffix === "image-sub-region") {
      return value[0] >= 0 && value[1] >= 0 && value[2] > 0 && value[3] > 0;
    }
    if (tupleLength === 2) {
      return value[0] >= 0 && value[0] < value[1];
    }
    return (
      value[0] >= 0 &&
      value[0] < value[2] &&
      value[1] >= 0 &&
      value[3] >= 0 &&
      (suffix !== "translucency-by-distance" ||
        (value[1] <= 1 && value[3] <= 1))
    );
  }
  switch (field) {
    case "icon-opacity":
    case "text-opacity":
      return Number.isFinite(value) && value >= 0 && value <= 1;
    case "icon-rotate":
    case "icon-rotation":
      return Number.isFinite(value);
    case "icon-color":
      return typeof value === "string" && !!Color.fromCssColorString(value);
    case "icon-size-in-meters":
    case "text-show-background":
      return typeof value === "boolean";
    case "text-scale":
      return Number.isFinite(value) && value >= 0;
    case "text-style":
      return ["fill", "outline", "fill-and-outline"].includes(value);
    default:
      return true;
  }
}

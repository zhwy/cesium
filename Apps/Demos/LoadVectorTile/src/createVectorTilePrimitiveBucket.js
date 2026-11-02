import VectorTileGeometryUtils from "./VectorTileGeometryUtils.js";
import VectorTileGeometryPlacementUtils from "./VectorTileGeometryPlacementUtils.js";
import VectorTileCircleBucket from "./VectorTileCircleBucket.js";
import VectorTileFillBucket from "./VectorTileFillBucket.js";
import VectorTileBufferPolygonBucket from "./VectorTileBufferPolygonBucket.js";
import VectorTileBufferPolylineBucket from "./VectorTileBufferPolylineBucket.js";
import VectorTileLineBucket from "./VectorTileLineBucket.js";
import VectorTileSymbolBucket from "./VectorTileSymbolBucket.js";
import VectorTilePrimitiveBucket from "./VectorTilePrimitiveBucket.js";

function createVectorTilePrimitiveBucket(
  packedLayer,
  styleRule,
  zoom,
  options = {},
) {
  const tileBounds =
    options.clipToTile && options.vectorTile
      ? VectorTileGeometryUtils.getWebMercatorTileBounds(options.vectorTile)
      : undefined;
  let bucket = new VectorTilePrimitiveBucket(styleRule, options);

  if (styleRule.type === "fill") {
    const FillBucket =
      styleRule.useBufferPrimitive === true
        ? VectorTileBufferPolygonBucket
        : VectorTileFillBucket;
    bucket = new FillBucket(styleRule, options).build(
      packedLayer.polygons,
      zoom,
      {
        lines: packedLayer.lines,
        tileBounds,
        bufferPolygons: packedLayer.bufferPolygons,
        bufferPolylines: packedLayer.bufferPolylines,
      },
    );
  } else if (styleRule.type === "circle") {
    bucket = new VectorTileCircleBucket(styleRule, options).build(
      packedLayer.points,
      zoom,
    );
  } else if (styleRule.type === "line") {
    const LineBucket =
      styleRule.useBufferPrimitive === true
        ? VectorTileBufferPolylineBucket
        : VectorTileLineBucket;
    bucket = new LineBucket(styleRule, options).build(packedLayer.lines, zoom, {
      polygons: packedLayer.polygons,
      tileBounds,
      bufferPolylines: packedLayer.bufferPolylines,
    });
  } else if (styleRule.type === "symbol") {
    const symbolPlacement =
      VectorTileGeometryPlacementUtils.getStyleRuleSymbolPlacement(styleRule);
    bucket = new VectorTileSymbolBucket(styleRule, options).build(
      symbolPlacement === "polygon-center"
        ? VectorTileGeometryPlacementUtils.createPolygonCenterPoints(
            packedLayer.polygons,
          )
        : packedLayer.points,
      zoom,
    );
  }

  if (bucket.length > 0) {
    options.diagnostics?.increment("primitiveBuckets");
  }

  return bucket;
}

export default createVectorTilePrimitiveBucket;

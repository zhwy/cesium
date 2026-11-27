import createTaskProcessorWorker from "../../../../packages/engine/Source/Workers/createTaskProcessorWorker.js";
import decodeVectorTile from "./decodeVectorTile.js";
import VectorTileBufferPolygonGeometry from "./VectorTileBufferPolygonGeometry.js";
import VectorTileBufferPolylineGeometry from "./VectorTileBufferPolylineGeometry.js";
import VectorTileGeometryUtils from "./VectorTileGeometryUtils.js";

function decodeVectorTileTask(parameters, transferableObjects) {
  const {
    arrayBuffer,
    tile,
    styledLayerNames,
    propertyProjections,
    clipToTile,
    styleRules,
    hasUnsupportedWorkerFilter = false,
    promoteId,
    bufferPolygonRequests = [],
    bufferPolylineRequests = [],
  } = parameters;

  const result = decodeVectorTile(
    arrayBuffer,
    tile,
    styledLayerNames,
    propertyProjections,
    clipToTile,
    styleRules,
    promoteId,
  );

  if (bufferPolygonRequests.length > 0) {
    const started = performance.now();
    for (const request of bufferPolygonRequests) {
      const layer = result.layers[request.sourceLayer];
      if (!layer) {
        continue;
      }
      if (!layer.bufferPolygons) {
        layer.bufferPolygons = [];
      }
      if (
        !layer.bufferPolygons.some(
          (group) =>
            group.ground === request.ground && group.height === request.height,
        )
      ) {
        layer.bufferPolygons.push(
          VectorTileBufferPolygonGeometry.prepareLayer(
            layer,
            request,
            hasUnsupportedWorkerFilter,
          ),
        );
      }
    }
    result.bufferPolygonPrepareMs = performance.now() - started;
  }

  if (bufferPolylineRequests.length > 0) {
    const started = performance.now();
    const tileBounds = clipToTile
      ? VectorTileGeometryUtils.getWebMercatorTileBounds(tile)
      : undefined;
    for (const request of bufferPolylineRequests) {
      const layer = result.layers[request.sourceLayer];
      if (!layer) {
        continue;
      }
      if (!layer.bufferPolylines) {
        layer.bufferPolylines = [];
      }
      if (
        !layer.bufferPolylines.some((group) =>
          VectorTileBufferPolylineGeometry.isMatchingGroup(group, request),
        )
      ) {
        layer.bufferPolylines.push(
          VectorTileBufferPolylineGeometry.prepareLayer(
            layer,
            request,
            tileBounds,
          ),
        );
      }
    }
    result.bufferPolylinePrepareMs = performance.now() - started;
  }

  transferableObjects.push(
    ...VectorTileBufferPolygonGeometry.getTransferableBuffers(result.layers),
    ...VectorTileBufferPolylineGeometry.getTransferableBuffers(result.layers),
  );

  return result;
}

export default createTaskProcessorWorker(decodeVectorTileTask);

import ArcType from "../../../../packages/core/Source/ArcType.js";
import Cartesian3 from "../../../../packages/core/Source/Cartesian3.js";
import CesiumMath from "../../../../packages/core/Source/Math.js";
import Ellipsoid from "../../../../packages/core/Source/Ellipsoid.js";
import PolylinePipeline from "../../../../packages/core/Source/PolylinePipeline.js";
import VectorTileGeometryUtils from "./VectorTileGeometryUtils.js";

// 贴地线沿用 GroundPolylineGeometry 的 9999 米加密粒度，并限制单要素顶点数。
const GROUND_GRANULARITY_METERS = 9999.0;
const MAX_GROUND_VERTICES_PER_SEGMENT = 4096;
const LINE_SOURCE = "line";
const OUTLINE_SOURCE = "outline";

/** Worker 与测试共享的纯数值线准备。 */
class VectorTileBufferPolylineGeometry {
  static getParameters(styleRule) {
    const value = Number(styleRule.terrain?.heightOffset ?? 0);
    const height = Number.isFinite(value) ? value : 0;
    const ground = styleRule.terrain?.clampToGround === true && height === 0;
    return {
      ground,
      height: ground ? 0 : height,
      arcType: styleRule.paint?.arcType ?? ArcType.GEODESIC,
    };
  }

  /** line 图层准备线和成面线轮廓；fill 仅在配置了 outline 颜色时准备轮廓。 */
  static createRequests(styleRules) {
    const requests = new Map();
    for (const rule of styleRules) {
      if (rule.useBufferPrimitive !== true) {
        continue;
      }
      let source;
      if (rule.type === "line") {
        source = LINE_SOURCE;
      } else if (
        rule.type === "fill" &&
        Object.prototype.hasOwnProperty.call(
          rule.paint ?? {},
          "fill-outline-color",
        )
      ) {
        source = OUTLINE_SOURCE;
      } else {
        continue;
      }
      const request = {
        sourceLayer: rule.sourceLayer,
        source,
        ...VectorTileBufferPolylineGeometry.getParameters(rule),
      };
      requests.set(JSON.stringify(request), request);
    }
    return [...requests.values()];
  }

  static isMatchingGroup(group, request) {
    return (
      group.source === request.source &&
      group.ground === request.ground &&
      group.height === request.height &&
      group.arcType === request.arcType
    );
  }

  /** 去除非有限值和连续重复点，返回 [lon, lat, ...]。 */
  static cleanPoints(raw) {
    const points = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      if (
        Number.isFinite(raw[i]) &&
        Number.isFinite(raw[i + 1]) &&
        (points.length === 0 ||
          raw[i] !== points[points.length - 2] ||
          raw[i + 1] !== points[points.length - 1])
      ) {
        points.push(raw[i], raw[i + 1]);
      }
    }
    return points;
  }

  /**
   * 把一个环拆成线片段：无 tileBounds 时闭合成一条线，否则按瓦片边界剔除线段，
   * 剔除后的片段保持开放；完整环仍然首尾闭合。
   */
  static createRingSegments(raw, tileBounds) {
    const points = VectorTileBufferPolylineGeometry.cleanPoints(raw);
    let count = points.length / 2;
    if (
      count > 1 &&
      points[0] === points[points.length - 2] &&
      points[1] === points[points.length - 1]
    ) {
      count--;
    }
    if (count < 2) {
      return [];
    }
    if (!tileBounds) {
      return [[...points.slice(0, count * 2), points[0], points[1]]];
    }

    const segments = [];
    let current = [];
    for (let i = 0; i < count; ++i) {
      const next = (i + 1) % count;
      if (
        VectorTileGeometryUtils.isTileBoundarySegment(
          { longitude: points[i * 2], latitude: points[i * 2 + 1] },
          { longitude: points[next * 2], latitude: points[next * 2 + 1] },
          tileBounds,
        )
      ) {
        if (current.length >= 4) {
          segments.push(current);
        }
        current = [];
        continue;
      }
      if (current.length === 0) {
        current.push(points[i * 2], points[i * 2 + 1]);
      }
      current.push(points[next * 2], points[next * 2 + 1]);
    }
    if (current.length >= 4) {
      segments.push(current);
    }
    return segments;
  }

  static createLineSegments(raw) {
    const points = VectorTileBufferPolylineGeometry.cleanPoints(raw);
    return points.length >= 4 ? [points] : [];
  }

  /** 度数片段转世界坐标，按 arcType 加密；返回扁平 xyz 数组。 */
  static createWorldPositions(segment, request) {
    const { ground, height, arcType } = request;
    const positions = new Array(segment.length / 2);
    for (let i = 0; i < positions.length; ++i) {
      positions[i] = Cartesian3.fromDegrees(
        segment[i * 2],
        segment[i * 2 + 1],
        arcType === ArcType.NONE ? height : 0,
        Ellipsoid.WGS84,
      );
    }
    if (arcType === ArcType.NONE) {
      return Cartesian3.packArray(positions);
    }

    const generate = (scale) =>
      arcType === ArcType.RHUMB
        ? PolylinePipeline.generateRhumbArc({
            positions,
            height,
            ellipsoid: Ellipsoid.WGS84,
            granularity: ground
              ? (GROUND_GRANULARITY_METERS * scale) /
                Ellipsoid.WGS84.maximumRadius
              : CesiumMath.RADIANS_PER_DEGREE,
          })
        : PolylinePipeline.generateArc({
            positions,
            height,
            ellipsoid: Ellipsoid.WGS84,
            ...(ground
              ? { minDistance: GROUND_GRANULARITY_METERS * scale }
              : { granularity: CesiumMath.RADIANS_PER_DEGREE }),
          });
    let result = generate(1);
    if (ground && result.length / 3 > MAX_GROUND_VERTICES_PER_SEGMENT) {
      result = generate(
        Math.ceil(result.length / 3 / MAX_GROUND_VERTICES_PER_SEGMENT),
      );
    }
    return result;
  }

  static prepareLayer(layer, request, tileBounds) {
    const origin = new Cartesian3();
    let hasOrigin = false;
    const segments = [];
    const geometries = [];
    const polygons = layer.polygons;
    for (let i = 0; i + 1 < polygons.polygonOffsets.length; i++) {
      const rings = [];
      for (
        let r = polygons.polygonOffsets[i];
        r < polygons.polygonOffsets[i + 1];
        r++
      ) {
        rings.push(
          VectorTileBufferPolylineGeometry.createRingSegments(
            polygons.positions.subarray(
              polygons.ringOffsets[r] * 2,
              polygons.ringOffsets[r + 1] * 2,
            ),
            tileBounds,
          ),
        );
      }
      geometries.push({
        segments: rings.flat(),
        type: 3,
        index: i,
        featureIndex: polygons.featureIndices[i],
      });
    }
    const lines = layer.lines;
    for (let i = 0; i + 1 < lines.offsets.length; i++) {
      const raw = lines.positions.subarray(
        lines.offsets[i] * 2,
        lines.offsets[i + 1] * 2,
      );
      geometries.push({
        // 成面线按旧 fill 的语义视为环，独立线保持开放。
        segments:
          request.source === OUTLINE_SOURCE
            ? raw.length >= 6
              ? VectorTileBufferPolylineGeometry.createRingSegments(
                  raw,
                  tileBounds,
                )
              : []
            : VectorTileBufferPolylineGeometry.createLineSegments(raw),
        type: 2,
        index: i,
        featureIndex: lines.featureIndices[i],
      });
    }

    for (const geometry of geometries) {
      for (const segment of geometry.segments) {
        if (!hasOrigin) {
          Cartesian3.fromDegrees(
            segment[0],
            segment[1],
            0,
            Ellipsoid.WGS84,
            origin,
          );
          hasOrigin = true;
        }
        const positions = VectorTileBufferPolylineGeometry.createWorldPositions(
          segment,
          request,
        );
        if (positions.length >= 6) {
          segments.push({
            positions,
            type: geometry.type,
            index: geometry.index,
            featureIndex: geometry.featureIndex,
          });
        }
      }
    }
    return VectorTileBufferPolylineGeometry.pack(segments, request, origin);
  }

  /** segments 的 positions 可为绝对世界坐标（prepare）或已是局部坐标（filter）。 */
  static pack(segments, request, origin, isLocal = false) {
    let vertexTotal = 0;
    for (const segment of segments) {
      vertexTotal += segment.positions.length;
    }
    const positions = new Float64Array(vertexTotal);
    const vertexOffsets = new Uint32Array(segments.length + 1);
    const geometryTypes = new Uint8Array(segments.length);
    const geometryIndices = new Uint32Array(segments.length);
    const featureIndices = new Uint32Array(segments.length);
    let cursor = 0;
    segments.forEach((segment, s) => {
      const source = segment.positions;
      for (let i = 0; i < source.length; i += 3) {
        positions[cursor + i] = source[i] - (isLocal ? 0 : origin.x);
        positions[cursor + i + 1] = source[i + 1] - (isLocal ? 0 : origin.y);
        positions[cursor + i + 2] = source[i + 2] - (isLocal ? 0 : origin.z);
      }
      cursor += source.length;
      vertexOffsets[s + 1] = cursor / 3;
      geometryTypes[s] = segment.type;
      geometryIndices[s] = segment.index;
      featureIndices[s] = segment.featureIndex;
    });
    return {
      source: request.source,
      ground: request.ground,
      height: request.height,
      arcType: request.arcType,
      origin: new Float64Array([origin.x, origin.y, origin.z]),
      positions,
      vertexOffsets,
      geometryTypes,
      geometryIndices,
      featureIndices,
    };
  }

  static getTransferableBuffers(layers) {
    const buffers = new Set();
    for (const layer of Object.values(layers)) {
      for (const group of layer.bufferPolylines ?? []) {
        for (const value of Object.values(group)) {
          if (ArrayBuffer.isView(value)) {
            buffers.add(value.buffer);
          }
        }
      }
    }
    return [...buffers];
  }

  /** 主线程 filter 回退：按保留下来的源几何筛选片段并重映射 geometry index。 */
  static filterGroups(groups, lines, polygons) {
    const lineMap = new Map(
      Array.from(lines.sourceGeometryIndices, (oldIndex, index) => [
        oldIndex,
        index,
      ]),
    );
    const polygonMap = new Map(
      Array.from(polygons.sourceGeometryIndices, (oldIndex, index) => [
        oldIndex,
        index,
      ]),
    );
    return groups.map((group) => {
      const segments = [];
      for (let i = 0; i < group.featureIndices.length; i++) {
        const type = group.geometryTypes[i];
        const index = (type === 2 ? lineMap : polygonMap).get(
          group.geometryIndices[i],
        );
        if (index === undefined) {
          continue;
        }
        segments.push({
          positions: group.positions.subarray(
            group.vertexOffsets[i] * 3,
            group.vertexOffsets[i + 1] * 3,
          ),
          type,
          index,
          featureIndex: group.featureIndices[i],
        });
      }
      return VectorTileBufferPolylineGeometry.pack(
        segments,
        group,
        {
          x: group.origin[0],
          y: group.origin[1],
          z: group.origin[2],
        },
        true,
      );
    });
  }
}

export default VectorTileBufferPolylineGeometry;

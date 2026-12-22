import { DeveloperError, Event, RuntimeError, defined } from "@cesium/core";
import { inflate } from "pako/browser/inflate";
import Credit from "./Credit.js";
import GeographicTilingScheme from "./GeographicTilingScheme.js";
import HeightmapTerrainData from "./HeightmapTerrainData.js";
import Resource from "./Resource.js";
import TerrainProvider from "./TerrainProvider.js";

const defaultUrl = "https://t{s}.tianditu.gov.cn/mapservice/swdx";
const firstServiceLevel = 5;
const defaultMaximumLevel = 24;
const gridSize = 150;
const sampleCount = gridSize * gridSize;
const sampleBytes = Int16Array.BYTES_PER_ELEMENT;

/**
 * Provides heightmap terrain from the Tianditu SWDX service.
 *
 * @alias TiandituTerrainProvider
 * @constructor
 *
 * @param {object} [options] Configuration options.
 * @param {string} [options.token] Tianditu access key. Required for the default endpoint.
 * @param {string|Resource} [options.url] The SWDX endpoint. Use <code>{s}</code> for a subdomain.
 * @param {string|string[]} [options.subdomains] Values for the <code>{s}</code> placeholder.
 *        A string supplies one value per character. The default endpoint uses only <code>1</code> when omitted.
 * @param {number} [options.maximumLevel=24] The highest Cesium tile level to load.
 * @param {Ellipsoid} [options.ellipsoid=Ellipsoid.default] The ellipsoid used for the tiling scheme.
 * @param {Credit|string} [options.credit] The credit to display for the terrain source.
 *
 * @example
 * viewer.terrainProvider = new Cesium.TiandituTerrainProvider({
 *   token: tiandituToken,
 * });
 *
 * @see TerrainProvider
 */
class TiandituTerrainProvider {
  constructor(options = {}) {
    const resource = Resource.createIfNeeded(options.url ?? defaultUrl);
    const token = options.token ?? resource.queryParameters.tk;
    if (
      (!defined(options.url) || defined(options.token)) &&
      (typeof token !== "string" || token.trim() === "")
    ) {
      throw new DeveloperError("A non-empty Tianditu token is required.");
    }
    if (defined(options.token)) {
      resource.setQueryParameters({ tk: options.token });
    }

    const maximumLevel = options.maximumLevel ?? defaultMaximumLevel;
    if (!Number.isInteger(maximumLevel) || maximumLevel < 0) {
      throw new DeveloperError("maximumLevel must be a non-negative integer.");
    }

    this._resource = resource;
    const subdomains = options.subdomains;
    if (subdomains?.length > 0) {
      this._subdomains = Array.isArray(subdomains)
        ? subdomains.slice()
        : subdomains.split("");
    } else if (!defined(options.url)) {
      this._subdomains = ["0", "1", "2", "3", "4", "5", "6", "7"];
    }
    this._maximumLevel = maximumLevel;
    this._tilingScheme = new GeographicTilingScheme({
      ellipsoid: options.ellipsoid,
    });
    this._levelZeroMaximumGeometricError =
      TerrainProvider.getEstimatedLevelZeroGeometricErrorForAHeightmap(
        this._tilingScheme.ellipsoid,
        gridSize,
        this._tilingScheme.getNumberOfXTilesAtLevel(0),
      );
    this._errorEvent = new Event();
    this._credit =
      typeof options.credit === "string"
        ? new Credit(options.credit)
        : options.credit;
  }

  /** @type {Event} */
  get errorEvent() {
    return this._errorEvent;
  }

  /** @type {Credit|undefined} */
  get credit() {
    return this._credit;
  }

  /** @type {GeographicTilingScheme} */
  get tilingScheme() {
    return this._tilingScheme;
  }

  /** @type {boolean} */
  get hasWaterMask() {
    return false;
  }

  /** @type {boolean} */
  get hasVertexNormals() {
    return false;
  }

  /** @type {TileAvailability|undefined} */
  get availability() {
    return undefined;
  }

  /**
   * Requests height data for a tile. Coarse levels below the service range use
   * the ellipsoid surface so the globe can refine to the first service level.
   *
   * @param {number} x The tile column.
   * @param {number} y The tile row.
   * @param {number} level The Cesium tile level.
   * @param {Request} [request] The request object used by the scheduler.
   * @returns {Promise<HeightmapTerrainData>|undefined} Terrain data, or undefined if the request must be retried later.
   */
  requestTileGeometry(x, y, level, request) {
    if (level > this._maximumLevel) {
      return Promise.reject(new RuntimeError("Terrain level is unavailable."));
    }

    const childTileMask = level === this._maximumLevel ? 0 : 15;
    if (level < firstServiceLevel) {
      const size = 16;
      return Promise.resolve(
        new HeightmapTerrainData({
          buffer: new Uint8Array(size * size),
          width: size,
          height: size,
          childTileMask,
        }),
      );
    }

    const subdomains = this._subdomains;
    const s = subdomains?.[(x + y + level) % subdomains.length];
    const promise = this._resource
      .getDerivedResource({
        queryParameters: { T: "elv_c", x, y, l: level + 1 },
        templateValues: defined(s) ? { s } : undefined,
        request,
      })
      .fetchArrayBuffer();
    if (!promise) {
      return undefined;
    }

    return promise.then((buffer) => {
      if (buffer === undefined || buffer.byteLength === 0) {
        throw new RuntimeError("Tianditu terrain tile is missing.");
      }

      let bytes;
      try {
        bytes = inflate(new Uint8Array(buffer));
      } catch {
        const prefix = new TextDecoder()
          .decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 64)))
          .trimStart();
        if (prefix.startsWith("{") || prefix.startsWith("[")) {
          throw new RuntimeError("Tianditu terrain endpoint returned JSON.");
        }
        if (prefix.startsWith("<")) {
          throw new RuntimeError(
            "Tianditu terrain endpoint returned HTML or XML.",
          );
        }
        throw new RuntimeError(
          `Invalid Tianditu terrain compression (${buffer.byteLength} bytes).`,
        );
      }
      if (bytes?.byteLength !== sampleCount * sampleBytes) {
        throw new RuntimeError("Invalid Tianditu terrain heightmap length.");
      }

      const source = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      const heights = new Int16Array(sampleCount);
      for (let i = 0; i < heights.length; ++i) {
        heights[i] = source.getInt16(i * sampleBytes, true);
      }

      return new HeightmapTerrainData({
        buffer: heights,
        width: gridSize,
        height: gridSize,
        childTileMask,
      });
    });
  }

  /**
   * @param {number} level The Cesium tile level.
   * @returns {number} The maximum geometric error at the given level.
   */
  getLevelMaximumGeometricError(level) {
    return this._levelZeroMaximumGeometricError / 2 ** level;
  }

  /**
   * @param {number} x The tile column.
   * @param {number} y The tile row.
   * @param {number} level The Cesium tile level.
   * @returns {boolean|undefined} Whether the tile is available when known.
   */
  getTileDataAvailable(x, y, level) {
    if (level > this._maximumLevel) {
      return false;
    }
    return level < firstServiceLevel ? true : undefined;
  }

  /**
   * @param {number} x The tile column.
   * @param {number} y The tile row.
   * @param {number} level The Cesium tile level.
   * @returns {undefined} This provider has no availability index to load.
   */
  loadTileDataAvailability(x, y, level) {
    return undefined;
  }
}

export default TiandituTerrainProvider;

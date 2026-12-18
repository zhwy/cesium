import defined from "../../../../packages/core/Source/defined.js";
import DeveloperError from "../../../../packages/core/Source/DeveloperError.js";
import GeographicTilingScheme from "../../../../packages/engine/Source/Core/GeographicTilingScheme.js";
import WebMercatorTilingScheme from "../../../../packages/engine/Source/Core/WebMercatorTilingScheme.js";
import ShadowMode from "../../../../packages/engine/Source/Scene/ShadowMode.js";
import CommonUtils from "./CommonUtils.js";
import VectorTileQuadtreePrimitive from "./VectorTileQuadtreePrimitive.js";
import VectorTileQuadtreeProvider from "./VectorTileQuadtreeProvider.js";
import VectorTileLayerCollection from "./VectorTileLayerCollection.js";
import VectorTileDiagnostics from "./VectorTileDiagnostics.js";
import VectorTilePbfCache from "./VectorTilePbfCache.js";
import VectorTileTaskScheduler from "./VectorTileTaskScheduler.js";
import VectorTileStyleRule from "./VectorTileStyleRule.js";
import VectorTileStyleUtils from "./VectorTileStyleUtils.js";
import VectorTileStyleExpressionUtils from "./VectorTileStyleExpressionUtils.js";
import VectorTilePickRegistry from "./VectorTilePickRegistry.js";
import VectorTileFeatureStateUtils from "./VectorTileFeatureStateUtils.js";
import TileType from "./TileType.js";
import VectorTileStyleUpdateType from "./VectorTileStyleUpdateType.js";
import installTerrainVectorDataPrefetch from "./installTerrainVectorDataPrefetch.js";
import XYZVectorTileProvider from "./XYZVectorTileProvider.js";
import WMTSVectorTileProvider from "./WMTSVectorTileProvider.js";
import WMTSGeoVectorTileProvider from "./WMTSGeoVectorTileProvider.js";

const TILING_SCHEME_CONSTRUCTORS = {
  GeographicTilingScheme,
  WebMercatorTilingScheme,
};

/**
 * 定位运行时要素状态的标识。
 *
 * @typedef {object} VectorTileFeatureStateTarget
 * @property {string} source 数据源 ID。
 * @property {string} sourceLayer 数据源内部的图层名。
 * @property {string|number} id 要素 ID。
 */

/**
 * 协调整个矢量瓦片图层系统：管理 provider、运行时图层、四叉树 primitive 与调度器。
 *
 * @param {object} [options={}] 构造参数。
 * @param {boolean|object} [options.diagnostics] 诊断配置，传入 `true` 可直接启用诊断。
 * @param {boolean} [options.diagnostics.enabled=false] 使用对象配置时，是否启用诊断。
 * @param {number} [options.maximumNetworkTasks=8] 网络请求最大并发数。
 * @param {number} [options.maximumDecodeTasks=2] 解码任务最大并发数。
 * @param {number} [options.maximumBuildTasks=1] 构建任务最大并发数。
 * @param {string} [options.tilingScheme="WebMercatorTilingScheme"] Cesium 切片方案类型名，支持 `WebMercatorTilingScheme` 和 `GeographicTilingScheme`。
 * @param {object} [options.scene] 初始 Cesium 场景。
 * @param {object} [options.iconResources] 图标资源注册表。
 * @param {object} [options.iconImages] 图标资源注册表的别名配置，与 `iconResources` 合并，同名图标以此配置为准。
 * @param {number} [options.maximumScreenSpaceError=2] 四叉树 LOD 切换阈值。
 * @param {number} [options.tileSize=512] 样式缩放与误差计算使用的瓦片宽度。
 * @param {number} [options.pixelRatio=1] 设备像素比。
 * @param {number} [options.tileCacheSize=100] 四叉树 primitive 的瓦片缓存大小。
 * @param {number} [options.pbfCacheBytes=64*1024*1024] 所有数据源共享的已就绪 PBF 数据缓存预算，单位为字节。设为 `0` 时不保留已就绪的 PBF 数据。
 */
class VectorTileLayerManager {
  /**
   * 负责瓦片选择和渲染的四叉树 primitive。
   * @type {VectorTileQuadtreePrimitive}
   * @readonly
   */
  get quadtreePrimitive() {
    return this._quadtreePrimitive;
  }

  /**
   * 管理器使用的切片方案实例。
   * @type {GeographicTilingScheme|WebMercatorTilingScheme}
   * @readonly
   */
  get tilingScheme() {
    return this._tilingScheme;
  }

  /**
   * 按图层顺序维护的运行时矢量瓦片图层集合。
   * @type {VectorTileLayerCollection}
   * @readonly
   */
  get vectorTileLayers() {
    return this._vectorTileLayers;
  }

  /**
   * 收集矢量瓦片计数器、耗时和帧指标的诊断实例。
   * @type {VectorTileDiagnostics}
   * @readonly
   */
  get diagnostics() {
    return this._diagnostics;
  }

  /**
   * 由所有数据源共享的 PBF 数据缓存。
   * @type {VectorTilePbfCache}
   * @readonly
   */
  get pbfCache() {
    return this._pbfCache;
  }

  constructor(options = {}) {
    this._diagnostics = new VectorTileDiagnostics(options.diagnostics);
    this._bufferPolygonBudget = { frameNumber: undefined, spent: 0 };
    this._pbfCache = new VectorTilePbfCache({
      maximumBytes: options.pbfCacheBytes,
      diagnostics: this._diagnostics,
    });
    this._networkScheduler = new VectorTileTaskScheduler(
      options.maximumNetworkTasks ?? 8,
    );
    this._decodeScheduler = new VectorTileTaskScheduler(
      options.maximumDecodeTasks ?? 2,
    );
    this._buildScheduler = new VectorTileTaskScheduler(
      options.maximumBuildTasks ?? 1,
    );
    const TilingSchemeConstructor =
      TILING_SCHEME_CONSTRUCTORS[
        options.tilingScheme || "WebMercatorTilingScheme"
      ];
    if (!defined(TilingSchemeConstructor)) {
      throw new DeveloperError("tilingScheme must be a supported type name.");
    }
    this._tilingScheme = new TilingSchemeConstructor();
    this._iconImages = {
      ...(options.iconResources ?? {}),
      ...(options.iconImages ?? {}),
    };
    this._scene = options.scene;
    this._pickRegistry = new VectorTilePickRegistry();
    this._providersBySourceId = new Map();
    const values = new Map();
    const arrayIndexes = new WeakMap();
    this._configValues = values;
    this._configArrayIndexes = arrayIndexes;
    this._styleConfig = Object.freeze({
      get: (key) => values.get(key),
      hasArrayValue: (array, value) => arrayIndexes.get(array)?.has(value),
    });

    this._vectorTileLayers = new VectorTileLayerCollection();
    // 四叉树与 provider 必须共用同一个 maximumScreenSpaceError：
    // 前者用于细化阈值，后者用于几何误差校准，这样 `tile.level`
    // 才能与地图样式缩放级别严格对齐。
    const maximumScreenSpaceError = options.maximumScreenSpaceError ?? 2;
    const tileProvider = new VectorTileQuadtreeProvider({
      vectorTileLayers: this._vectorTileLayers,
      tilingScheme: this._tilingScheme,
      diagnostics: this._diagnostics,
      tileSize: options.tileSize ?? 512,
      maximumScreenSpaceError,
      pixelRatio: options.pixelRatio ?? 1,
    });
    this._quadtreePrimitive = new VectorTileQuadtreePrimitive({
      tileProvider,
      diagnostics: this._diagnostics,
      tileCacheSize: options.tileCacheSize ?? 100,
      maximumScreenSpaceError,
    });

    const invalidateTiles = () => this._quadtreePrimitive.invalidateAllTiles();
    this._removeLayerAddedListener =
      this._vectorTileLayers.layerAdded.addEventListener(invalidateTiles);
    this._removeLayerRemovedListener =
      this._vectorTileLayers.layerRemoved.addEventListener((layer) => {
        this._quadtreePrimitive.removeLayerRenderState(layer);
        // 集合会在移除事件结束后销毁图层，四叉树引用必须在这里释放。
        this._quadtreePrimitive.forEachLoadedTile((tile) => {
          const tileVectorTiles = tile.data.tileVectorTiles;
          for (let i = tileVectorTiles.length - 1; i >= 0; --i) {
            const binding = tileVectorTiles[i];
            const vectorTile =
              binding.loadingVectorTile ?? binding.readyVectorTile;
            if (vectorTile.vectorTileLayer === layer) {
              binding.freeResources();
              tileVectorTiles.splice(i, 1);
            }
          }
        });
        invalidateTiles();
      });
    this._removeLayerVisibilityListener =
      this._vectorTileLayers.layerShownOrHidden.addEventListener(
        (layer, _index, show) => {
          if (show) {
            invalidateTiles();
          }
        },
      );
    this._removeLayerChangedListener =
      this._vectorTileLayers.layerChanged.addEventListener(() => {
        invalidateTiles();
      });

    this._removePreUpdateListener = undefined;
    this._removePostRenderListener = undefined;
    this._removeVectorDataPrefetch = undefined;
  }

  /**
   * 将四叉树 primitive 加入场景，为现有图层设置场景并注册预取和诊断监听。
   *
   * @param {Scene} scene 目标 Cesium 场景。
   */
  addToScene(scene) {
    this._scene = scene;
    this._setSceneOnLayers(scene);
    scene.primitives.add(this.quadtreePrimitive);
    this._removeVectorDataPrefetch = installTerrainVectorDataPrefetch(scene);
    if (this._diagnostics.enabled) {
      this._removePreUpdateListener = scene.preUpdate.addEventListener(() => {
        this._diagnostics.beginFrame();
        this._diagnostics.setGauge(
          "activeNetworkTasks",
          this._networkScheduler.activeTasks,
        );
        this._diagnostics.setGauge(
          "queuedNetworkTasks",
          this._networkScheduler.queuedTasks,
        );
        this._diagnostics.setGauge(
          "activeDecodeTasks",
          this._decodeScheduler.activeTasks,
        );
        this._diagnostics.setGauge(
          "queuedDecodeTasks",
          this._decodeScheduler.queuedTasks,
        );
        this._diagnostics.setGauge(
          "activeBuildTasks",
          this._buildScheduler.activeTasks,
        );
        this._diagnostics.setGauge(
          "queuedBuildTasks",
          this._buildScheduler.queuedTasks,
        );
      });
      this._removePostRenderListener = scene.postRender.addEventListener(() => {
        this._diagnostics.endFrame();
      });
    }
  }

  /** 从当前场景移除四叉树 primitive，并注销管理器注册的监听和预取。 */
  removeFromScene() {
    this._removeLayerAddedListener?.();
    this._removeLayerRemovedListener?.();
    this._removeLayerVisibilityListener?.();
    this._removeLayerChangedListener?.();
    this._removeLayerAddedListener = undefined;
    this._removeLayerRemovedListener = undefined;
    this._removeLayerVisibilityListener = undefined;
    this._removeLayerChangedListener = undefined;

    this._removePreUpdateListener?.();
    this._removePostRenderListener?.();
    this._removePreUpdateListener = undefined;
    this._removePostRenderListener = undefined;
    this._removeVectorDataPrefetch?.();
    this._removeVectorDataPrefetch = undefined;

    this._scene?.primitives.remove(this.quadtreePrimitive);
    this._scene = undefined;
  }

  /**
   * 向已注册数据源对应的运行时图层追加一条样式规则。
   *
   * @param {string} sourceId 已注册的数据源 ID。
   * @param {object} [layerOptions={}] 样式图层配置，`source` 由 `sourceId` 指定。
   * @returns {VectorTileLayer|undefined} 对应的运行时图层，缺少运行时图层时返回 `undefined`。
   * @throws {DeveloperError} 数据源 ID 为空、类型无效或对应的 provider 未注册。
   */
  addLayer(sourceId, layerOptions = {}) {
    if (typeof sourceId !== "string" || sourceId.length === 0) {
      throw new DeveloperError("sourceId must be a non-empty string.");
    }

    const provider = this.getProvider(sourceId);
    if (!provider) {
      throw new DeveloperError(
        `provider for source "${sourceId}" does not exist.`,
      );
    }

    const runtimeLayer = this._getRuntimeLayerForProvider(provider);
    const currentStyle = runtimeLayer?.getStyle();
    const mergedStyleDocument = VectorTileStyleUtils.normalizeStyleDocument({
      version: 1,
      sources: {
        [sourceId]: provider.source,
      },
      layers: [
        ...(currentStyle?.layers ?? []),
        { ...layerOptions, source: sourceId },
      ],
      metadata: currentStyle?.metadata ?? {},
    });
    runtimeLayer?.setStyle(mergedStyleDocument);
    return runtimeLayer;
  }

  /**
   * 将 provider 接入管理器的共享资源，并把对应的运行时图层加入图层集合。
   *
   * @param {VectorTileProvider} provider 矢量瓦片数据提供器。
   * @param {number} [index] 插入位置，从 0 开始。省略时追加到末尾。
   * @returns {VectorTileLayer} 新增的运行时图层。
   */
  addLayerProvider(provider, index) {
    //>>includeStart('debug', pragmas.debug);
    if (!defined(provider)) {
      throw new DeveloperError("provider is required.");
    }
    if (
      provider.sourceId &&
      this._providersBySourceId.has(provider.sourceId) &&
      this._providersBySourceId.get(provider.sourceId) !== provider
    ) {
      throw new DeveloperError(
        `provider for source "${provider.sourceId}" already exists.`,
      );
    }
    //>>includeEnd('debug');

    provider._options = {
      ...provider._options,
      sourceId: provider.sourceId,
      styleSourceId: provider.sourceId,
      styleDocument: provider._options.styleDocument,
      scene: this._scene,
      iconImages: this._iconImages,
      diagnostics: this._diagnostics,
      pbfCache: this._pbfCache,
      networkScheduler: this._networkScheduler,
      decodeScheduler: this._decodeScheduler,
      buildScheduler: this._buildScheduler,
      bufferPolygonBudget: this._bufferPolygonBudget,
      styleConfig: this._styleConfig,
      pickRegistry: this._pickRegistry,
    };
    provider.setPbfCache?.(this._pbfCache);
    if (!provider.setPbfCache) {
      provider._pbfCache = this._pbfCache;
    }
    provider._diagnostics = this._diagnostics;
    if (provider.sourceId) {
      this._providersBySourceId.set(provider.sourceId, provider);
    }
    const runtimeLayer = this._vectorTileLayers.addLayerProvider(
      provider,
      index,
    );
    this._installStyleChangedListener(runtimeLayer);
    return runtimeLayer;
  }

  /**
   * 使用管理器的切片方案和共享资源创建 provider。可通过 `addLayerProvider` 注册创建的实例。
   *
   * @param {string} sourceId 数据源 ID。
   * @param {object} source 数据源配置，包含瓦片地址及可选的请求和渲染配置。
   * @param {VectorTileStyleRule[]} styleRules 该数据源的样式规则。
   * @returns {VectorTileProvider|undefined} 创建的 provider，瓦片类型或格式组合不受支持时返回 `undefined`。
   */
  createManagedProvider(sourceId, source, styleRules) {
    return this._createProvider({
      dataTypeField: "type",
      dataIdField: "id",
      minimumLevel: source.minimumLevel ?? 0,
      maximumLevel: source.maximumLevel ?? 20,
      tileType: source.tileType ?? TileType.XYZ,
      format: source.format ?? "application/vnd.mapbox-vector-tile",
      layer: source.layer ?? "",
      allowPicking: source.allowPicking ?? false,
      asynchronous: source.asynchronous ?? true,
      shadows: source.shadows ?? ShadowMode.DISABLED,
      polygonHeight: source.polygonHeight ?? 1.0,
      clipToTile: source.clipToTile ?? true,
      renderBackend: source.renderBackend ?? "instances",
      packedMinimumInstances: source.packedMinimumInstances ?? 200,
      cacheBytes: source.cacheBytes ?? 64 * 1024 * 1024,
      ...source,
      sourceId,
      styleSourceId: sourceId,
      styleDocument: {
        version: 1,
        sources: {
          [sourceId]: source,
        },
        layers: styleRules.map((styleRule) => styleRule.toJSON()),
      },
      tilingScheme: this.tilingScheme,
      diagnostics: this._diagnostics,
      pbfCache: this._pbfCache,
      networkScheduler: this._networkScheduler,
      decodeScheduler: this._decodeScheduler,
      buildScheduler: this._buildScheduler,
      bufferPolygonBudget: this._bufferPolygonBudget,
      pickRegistry: this._pickRegistry,
      scene: this._scene,
      iconImages: this._iconImages,
    });
  }

  /**
   * 从运行时图层的样式文档中移除指定规则。
   *
   * @param {string} layerId 样式图层 ID。
   * @param {boolean} [destroy=true] 预留参数，当前实现未使用。
   * @returns {boolean} 移除规则时返回 `true`，找不到规则时返回 `false`。
   */
  removeLayer(layerId, destroy = true) {
    const runtimeLayer = this._findLayerByStyleRuleId(layerId);
    if (!runtimeLayer) {
      return false;
    }

    const currentStyle = runtimeLayer.getStyle();
    const remainingLayers = currentStyle.layers.filter(
      (layer) => layer.id !== layerId,
    );
    if (remainingLayers.length === currentStyle.layers.length) {
      return false;
    }

    runtimeLayer.setStyle({ ...currentStyle, layers: remainingLayers });
    return true;
  }

  /**
   * 清空 provider 注册表，并从集合移除所有运行时图层。
   *
   * @param {boolean} [destroy=true] 是否销毁移除的运行时图层。
   */
  removeAll(destroy = true) {
    this._providersBySourceId.clear();
    this._vectorTileLayers.removeAll(destroy);
  }

  /**
   * 按数据源 ID 查找已注册的 provider。
   *
   * @param {string} sourceId 数据源 ID。
   * @returns {VectorTileProvider|undefined} 已注册的 provider，未找到时返回 `undefined`。
   */
  getProvider(sourceId) {
    return this._providersBySourceId.get(sourceId);
  }

  /**
   * 注销指定的 provider 实例，并移除对应的运行时图层。
   *
   * @param {VectorTileProvider} provider 要注销的 provider 实例。
   * @param {boolean} [destroy=true] 是否销毁对应的运行时图层。
   * @returns {boolean} 注销该实例时返回 `true`，否则返回 `false`。
   */
  removeProvider(provider, destroy = true) {
    if (!provider?.sourceId) {
      return false;
    }
    if (this._providersBySourceId.get(provider.sourceId) === provider) {
      const runtimeLayer = this._getRuntimeLayerForProvider(provider);
      if (runtimeLayer) {
        this._vectorTileLayers.remove(runtimeLayer, destroy);
      }
      this._providersBySourceId.delete(provider.sourceId);
      return true;
    }
    return false;
  }

  /**
   * 按数据源 ID 注销 provider，并移除对应的运行时图层。
   *
   * @param {string} sourceId 数据源 ID。
   * @param {boolean} [destroy=true] 是否销毁对应的运行时图层。
   * @returns {boolean} 注销 provider 时返回 `true`，未找到时返回 `false`。
   */
  removeProviderBySourceId(sourceId, destroy = true) {
    const provider = this._providersBySourceId.get(sourceId);
    if (!provider) {
      return false;
    }

    return this.removeProvider(provider, destroy);
  }

  /**
   * 规范化样式文档并替换现有图层，为有样式规则的数据源创建运行时图层。
   *
   * @param {object} styleDocument 包含 `sources` 和 `layers` 的样式文档。
   */
  setStyle(styleDocument) {
    const normalizedStyle =
      VectorTileStyleUtils.normalizeStyleDocument(styleDocument);
    this.removeAll();

    Object.keys(normalizedStyle.sources).forEach((sourceId) => {
      const source = normalizedStyle.sources[sourceId];
      const styleRules = normalizedStyle.layers
        .filter((layer) => layer.source === sourceId)
        .map((layer) => new VectorTileStyleRule(layer));
      if (styleRules.length === 0) {
        return;
      }

      const provider = this.createManagedProvider(sourceId, source, styleRules);
      this.addLayerProvider(provider);
    });

    this._quadtreePrimitive.invalidateAllTiles();
  }

  /**
   * 汇总当前运行时图层的数据源和样式规则。
   *
   * @returns {object|undefined} 规范化后的样式文档，没有数据源时返回 `undefined`。
   */
  getStyle() {
    const sources = {};
    const layers = [];
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      const styleDocument = this._vectorTileLayers.get(i).getStyle();
      if (!styleDocument) {
        continue;
      }
      Object.assign(sources, styleDocument.sources);
      layers.push(...styleDocument.layers);
    }
    if (Object.keys(sources).length === 0) {
      return undefined;
    }
    const document = VectorTileStyleUtils.normalizeStyleDocument({
      version: 1,
      sources,
      layers,
      metadata: {},
    });
    document.layers = document.layers.map(exportStyleLayer);
    return document;
  }

  /**
   * 按 ID 读取单条样式图层规则。
   *
   * @param {string} layerId 样式图层 ID。
   * @returns {object|undefined} 对应的样式规则，未找到时返回 `undefined`。
   */
  getLayerStyle(layerId) {
    const runtimeLayer = this._findLayerByStyleRuleId(layerId);
    if (runtimeLayer) {
      const currentStyle = runtimeLayer.getStyle();
      return exportStyleLayer(
        currentStyle.layers.find((layer) => layer.id === layerId),
      );
    }

    return undefined;
  }

  /**
   * 设置 manager 共享的运行时样式配置。数组和对象按不可变快照保存。
   *
   * @param {string} key 非空配置键。
   * @param {*} value JSON 可序列化的字面量。
   * @returns {boolean} 首次设置或值变化时返回 `true`。
   */
  setConfigProperty(key, value) {
    if (!CommonUtils.isNonEmptyString(key)) {
      throw new DeveloperError("config key must be a non-empty string.");
    }
    VectorTileStyleExpressionUtils.validateSerializableConstant(
      value,
      "config value",
      true,
    );
    if (
      VectorTileStyleUtils.areStyleValuesEqual(
        this._configValues.get(key),
        value,
      )
    ) {
      return false;
    }

    const snapshot = freezeConfigSnapshot(value);
    if (Array.isArray(snapshot)) {
      this._configArrayIndexes.set(snapshot, new Set(snapshot));
    }
    this._configValues.set(key, snapshot);
    let needsRender = false;
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      const layer = this._vectorTileLayers.get(i);
      for (const state of layer._styleLayerStates.values()) {
        const changedPaths = state.configDependencies.get(key);
        if (changedPaths) {
          state.configRevision++;
          for (const path of changedPaths) {
            state.configColorRevisions.set(path, state.configRevision);
          }
          needsRender = true;
        }
      }
    }
    if (needsRender) {
      this._scene?.requestRender?.();
    }
    return true;
  }

  /**
   * 同步解析该 manager 管理的紧凑矢量瓦片拾取结果。
   *
   * @param {object} picked `Scene#pick` 返回值。
   * @returns {object|undefined} 仍驻留的 feature 信息。
   */
  resolvePickedFeature(picked) {
    return this._pickRegistry?.resolve(picked);
  }

  /**
   * 将传入字段浅合并到指定要素的运行时状态。
   *
   * @param {VectorTileFeatureStateTarget} target 目标要素。
   * @param {object} state 要设置的状态字段，必须是普通对象。
   * @returns {boolean} 状态发生变化时返回 `true`，否则返回 `false`。
   */
  setFeatureState(target, state) {
    const normalizedTarget = validateFeatureStateTarget(target);
    if (!CommonUtils.isPlainObject(state)) {
      throw new DeveloperError("state must be a plain object.");
    }
    const runtimeLayer = this._findRuntimeLayerBySource(
      normalizedTarget.source,
    );
    return runtimeLayer?.setFeatureState(normalizedTarget, state) ?? false;
  }

  /**
   * 读取指定要素的运行时状态。
   *
   * @param {VectorTileFeatureStateTarget} target 目标要素。
   * @returns {object} 状态的浅拷贝，无对应图层或状态时返回空对象。
   */
  getFeatureState(target) {
    const normalizedTarget = validateFeatureStateTarget(target);
    const runtimeLayer = this._findRuntimeLayerBySource(
      normalizedTarget.source,
    );
    return runtimeLayer?.getFeatureState(normalizedTarget) ?? {};
  }

  /**
   * 删除指定要素的单个状态字段或全部状态。
   *
   * @param {VectorTileFeatureStateTarget} target 目标要素。
   * @param {string} [key] 要删除的非空字段名，省略时删除该要素的全部状态。
   * @returns {boolean} 实际删除状态时返回 `true`，否则返回 `false`。
   */
  removeFeatureState(target, key) {
    const normalizedTarget = validateFeatureStateTarget(target);
    if (key !== undefined && (typeof key !== "string" || key.length === 0)) {
      throw new DeveloperError("key must be a non-empty string.");
    }
    const runtimeLayer = this._findRuntimeLayerBySource(
      normalizedTarget.source,
    );
    return runtimeLayer?.removeFeatureState(normalizedTarget, key) ?? false;
  }

  /**
   * 更新单条样式规则，并按变更内容选择原地更新或重建路径。
   *
   * @param {string} layerId 要更新的样式图层 ID。
   * @param {object} newStyle 样式补丁或完整的替换规则。
   * @param {boolean} [merged=true] 为 `true` 时递归合并对象字段，为 `false` 时整体替换规则。
   * @returns {boolean} 找到规则并完成更新处理时返回 `true`，未找到时返回 `false`。样式无变化时也返回 `true`。
   */
  setLayerStyle(layerId, newStyle, merged = true) {
    const runtimeLayer = this._findLayerByStyleRuleId(layerId);
    if (!runtimeLayer) {
      return false;
    }

    const currentStyle = runtimeLayer.getStyle();
    const layerIndex = currentStyle.layers.findIndex(
      (layer) => layer.id === layerId,
    );
    const currentLayer = currentStyle.layers[layerIndex];
    let updatedLayer = newStyle;
    if (merged) {
      const symbolPatch =
        (newStyle?.type ?? currentLayer.type) === "symbol" &&
        CommonUtils.isPlainObject(newStyle);
      const patch = symbolPatch
        ? VectorTileStyleUtils.normalizeSymbolFields(newStyle)
        : newStyle;
      updatedLayer = mergeStyleValue(currentLayer, patch);
      if (symbolPatch && Object.hasOwn(patch.layout, "icon-rotation")) {
        delete updatedLayer.layout["icon-rotate"];
      }
    }
    const updatedLayers = currentStyle.layers.slice();
    updatedLayers[layerIndex] = updatedLayer;
    const updatedStyle = VectorTileStyleUtils.normalizeStyleDocument({
      ...currentStyle,
      layers: updatedLayers,
    });
    const normalizedLayer = updatedStyle.layers[layerIndex];
    let plan = VectorTileStyleUtils.createVectorTileStyleUpdatePlan(
      currentStyle.layers[layerIndex],
      normalizedLayer,
    );

    if (plan.type === VectorTileStyleUpdateType.IN_PLACE_APPEARANCE) {
      plan =
        runtimeLayer.refineStyleLayerUpdatePlan?.(plan, normalizedLayer) ??
        plan;
    }

    if (plan.type === VectorTileStyleUpdateType.NO_OP) {
      this._diagnostics?.increment?.("styleNoopUpdates");
      return true;
    }
    if (plan.type === VectorTileStyleUpdateType.IN_PLACE_APPEARANCE) {
      if (runtimeLayer.setStyleLayerAppearance) {
        runtimeLayer.setStyleLayerAppearance(updatedStyle, layerId, plan);
      } else {
        runtimeLayer.setStyle(updatedStyle);
      }
      return true;
    }

    if (plan.type === VectorTileStyleUpdateType.REBUILD_BUCKET) {
      this._diagnostics?.increment?.("styleBucketRebuilds");
      if (plan.reason === "MISSING_PROPERTIES") {
        this._diagnostics?.increment?.("styleBucketPropertyFallbacks");
      } else if (plan.reason === "RENDER_STATE") {
        this._diagnostics?.increment?.("styleBucketRenderStateFallbacks");
      }
      if (runtimeLayer.setStyleLayerBucketRebuild) {
        runtimeLayer.setStyleLayerBucketRebuild(updatedStyle, layerId, plan);
        this._scene?.requestRender?.();
        return true;
      }
    } else {
      this._diagnostics?.increment?.("styleSourceRebuilds");
    }
    runtimeLayer.setStyle(updatedStyle);
    return true;
  }

  _installStyleChangedListener(runtimeLayer) {
    if (!runtimeLayer?.styleChangedEvent) {
      return;
    }
    runtimeLayer._removeManagerStyleChangedListener?.();
    runtimeLayer._removeManagerStyleChangedListener =
      runtimeLayer.styleChangedEvent.addEventListener(
        (layer, layerId, plan) => {
          this._quadtreePrimitive?.applyStyleLayerUpdate?.(
            layer,
            layerId,
            plan,
          );
          this._scene?.requestRender?.();
        },
      );
  }

  /**
   * 注册或替换命名图标，并同步到已有的运行时图层。
   *
   * @param {string} name 样式 `icon-image` 引用的图标名。
   * @param {string|HTMLImageElement|HTMLCanvasElement} image 图标 URL、图像或画布。
   */
  registerIconImage(name, image) {
    this._iconImages[name] = image;
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      this._vectorTileLayers.get(i).registerIconImage(name, image);
    }
  }

  /**
   * 读取指定名称的图标资源。
   *
   * @param {string} name 图标注册名。
   * @returns {string|HTMLImageElement|HTMLCanvasElement|undefined} 对应的图标资源，未找到时返回 `undefined`。
   */
  getIconImage(name) {
    return this._iconImages[name];
  }

  /** 清除运行时图层和共享 PBF 缓存，并使四叉树瓦片失效。 */
  clearCache() {
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      this._vectorTileLayers.get(i).clearCache(false);
    }
    this.clearPbfCache();
    this._quadtreePrimitive.invalidateAllTiles();
  }

  /** 清除所有数据源共享的 PBF 缓存。 */
  clearPbfCache() {
    this._pbfCache.clear();
  }

  _createProvider(options) {
    if (options.tileType === TileType.WMTS) {
      if (options.format === "application/vnd.mapbox-vector-tile") {
        return new WMTSVectorTileProvider({
          ...options,
        });
      } else if (options.format === "application/json;type=geojson") {
        return new WMTSGeoVectorTileProvider({
          ...options,
        });
      }
    } else if (options.tileType === TileType.XYZ) {
      return new XYZVectorTileProvider({
        ...options,
      });
    }
  }

  _setSceneOnLayers(scene) {
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      this._vectorTileLayers.get(i).setScene(scene);
    }
  }

  _findLayerByStyleRuleId(layerId) {
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      const layer = this._vectorTileLayers.get(i);
      const styleDocument = layer.getStyle();
      if (styleDocument?.layers.some((rule) => rule.id === layerId)) {
        return layer;
      }
    }
    return undefined;
  }

  _getRuntimeLayerForProvider(provider) {
    for (let i = 0; i < this._vectorTileLayers.length; ++i) {
      const layer = this._vectorTileLayers.get(i);
      if (layer.vectorTileProvider === provider) {
        return layer;
      }
    }
    return undefined;
  }

  _findRuntimeLayerBySource(sourceId) {
    const provider = this.getProvider(sourceId);
    if (!provider) {
      return undefined;
    }
    return this._getRuntimeLayerForProvider(provider);
  }
}

function exportStyleLayer(layer) {
  if (layer?.type !== "symbol") {
    return layer;
  }
  const { visibility, ...result } = layer;
  result.layout = {
    ...layer.layout,
    visibility: visibility === false ? "none" : "visible",
  };
  return result;
}

function mergeStyleValue(currentValue, newValue) {
  if (
    !CommonUtils.isPlainObject(currentValue) ||
    !CommonUtils.isPlainObject(newValue)
  ) {
    return CommonUtils.cloneValue(newValue);
  }

  const result = CommonUtils.cloneValue(currentValue);
  Object.keys(newValue).forEach((key) => {
    result[key] = mergeStyleValue(currentValue[key], newValue[key]);
  });
  return result;
}

function freezeConfigSnapshot(value) {
  if (Array.isArray(value)) {
    return Object.freeze(value.map(freezeConfigSnapshot));
  }
  if (CommonUtils.isPlainObject(value)) {
    return Object.freeze(
      Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          freezeConfigSnapshot(item),
        ]),
      ),
    );
  }
  return value;
}

function validateFeatureStateTarget(target) {
  if (!CommonUtils.isPlainObject(target)) {
    throw new DeveloperError("target must be a plain object.");
  }
  if (typeof target.source !== "string" || target.source.length === 0) {
    throw new DeveloperError("target.source must be a non-empty string.");
  }
  if (
    typeof target.sourceLayer !== "string" ||
    target.sourceLayer.length === 0
  ) {
    throw new DeveloperError("target.sourceLayer must be a non-empty string.");
  }
  if (!VectorTileFeatureStateUtils.isValidFeatureStateId(target.id)) {
    throw new DeveloperError("target.id must be a string or number.");
  }
  return {
    source: target.source,
    sourceLayer: target.sourceLayer,
    id: target.id,
  };
}

export default VectorTileLayerManager;

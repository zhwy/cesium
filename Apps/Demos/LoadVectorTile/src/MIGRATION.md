# LoadVectorTile 迁移到 bdh-cesium

源目录是 `D:\github\cesium\Apps\Demos\LoadVectorTile\src`。目标仓库是
`F:\work\repo\bdh-cesium`。以下路径和验证命令以目标仓库根目录为基准。

## 1. 核对并替换运行时文件

1. 在两个仓库执行 `git status --short`，确认迁移范围内是否有需要保留的未提交改动。
2. 将源 `src` 的运行时 JavaScript 文件复制到 `packages/engine/Source/Scene/VectorTile`，覆盖同名旧版文件。
   将 `createDecodeVectorTileTask.js` 单独复制到 `packages/engine/Source/Workers`，覆盖旧 Worker。
3. `createVectorTileBenchmark.js` 用于 Demo 性能对比。它和 `test/`、`legacy/`、`index.html`、
   `build-worker.mjs` 及本迁移文档都留在源仓库。
4. 用下面的命令检查目标目录。`=>` 表示目标侧多出的文件，`<=` 表示目标侧缺少的文件。
   发现旧版独有文件时，先检查目标仓库的引用和未提交改动，再决定是否删除。
   验收以当次源目录的文件清单为准。

```powershell
$demoSource = 'D:\github\cesium\Apps\Demos\LoadVectorTile\src'
$engineVectorTile = 'packages/engine/Source/Scene/VectorTile'
$excluded = @('createDecodeVectorTileTask.js', 'createVectorTileBenchmark.js')
$expected = Get-ChildItem -LiteralPath $demoSource -File -Filter '*.js' -Name |
  Where-Object { $_ -notin $excluded }
$actual = Get-ChildItem -LiteralPath $engineVectorTile -Force -Recurse -Name
Compare-Object -ReferenceObject $expected -DifferenceObject $actual
```

## 2. 调整 import

按目标仓库的包归属改写 import。先检查各包的 `index.js` 和引擎现有用法，再选用包入口或引擎内部路径。

- 已迁入 `@cesium/core` 的模块使用具名导出，例如 `import { Cartesian3, defined, Math as CesiumMath } from "@cesium/core";`。
- 引擎内部的 `TaskProcessor`、`Resource` 和切片方案从 `../../Core/` 导入。`ImageryState`、
  `BufferPolygonCollection` 和 `BufferPolylineCollection` 等 Scene 模块从 `../` 导入。
- 矢量瓦片模块间继续使用 `./模块名.js`。保留源码的默认导出，供目标仓库构建时生成引擎入口。
- `decodeVectorTile.js` 从目标项目已有的 `@mapbox/vector-tile` 和 `pbf` 分别导入 `VectorTile` 和 `PbfReader`。
  迁移前核对目标 `packages/engine/package.json` 和已安装依赖。

## 3. 接入目标仓库的 Worker 构建

1. Worker 从 `./createTaskProcessorWorker.js` 导入包装器。从 `../Scene/VectorTile/` 导入解码器、
   BufferPolygon 和 BufferPolyline 几何准备模块及所需工具。连同新版任务参数、结果和可转移缓冲区一并迁移。
2. `VectorTileDecoder.js` 使用 `new TaskProcessor("createDecodeVectorTileTask.js")`。
   由引擎负责解析 Worker URL。Demo 中指向 `Build/LoadVectorTile/` 的路径仅在源仓库使用。
3. 目标构建会扫描 `packages/engine/Source/Workers/*.js`。通过目标仓库的构建命令生成 Worker 和入口，
   开发服务则按对应源码入口动态打包 Worker。遇到 `Failed to generate bundle` 时，核对实际请求的文件名、
   `Source/Workers` 中的入口和它的依赖路径。

## 4. 构建与浏览器验收

迁移验收只在目标仓库进行，跳过源 Demo 的测试。

在目标仓库根目录执行以下命令。如果迁移还改了其他运行时文件，将它们加入 ESLint 的检查范围。

```powershell
npm run build
.\node_modules\.bin\eslint.cmd packages/engine/Source/Scene/VectorTile packages/engine/Source/Workers/createDecodeVectorTileTask.js
git diff --check
```

- 确认 `packages/engine/Build/Workers/` 和 `Build/CesiumUnminified/Workers/` 下都生成了
  `createDecodeVectorTileTask.js`，并确认生成的引擎入口可导入 `VectorTileLayerManager`。
- 用 `npm start` 启动目标仓库的开发服务。通过浏览器 Network 面板确认解码 Worker 请求返回 `200`，
  并使用本地 MVT 样本验证点、线、面解码结果。
- 用同一份线面数据先验证普通图元，再通过 `setLayerStyle` 给 `fill` 和 `line` 图层开启
  `useBufferPrimitive: true`。确认 Buffer 面、独立线及已配置的面轮廓能渲染，贴地线面提交后地形瓦片产生矢量数据，
  样式切换过程中浏览器控制台无渲染异常。
- 如果 Worker 已成功返回但贴地切换失败，根据渲染错误栈检查目标引擎。上次迁移遇到的
  `Cannot access 'tilesToRenderByTextureCount2' before initialization` 来自目标仓库的
  `GlobeSurfaceTileProvider.js` 中循环内的重复声明，修复后通过了同一组浏览器验证。

## 5. 非贴地 Buffer 分屏增量

以下按源仓库相对目录列出本次改动，目标路径相对 bdh-cesium 根目录。先合并引擎，再迁移图层代码。仅复制上文的 VectorTile 目录会遗漏集合的分屏支持。

### 引擎文件

以下均为修改，同路径合并。先核对目标 `packages/engine/Source/Scene/` 已有 `Splitter.js` 的 `modifyFragmentShader`、`addUniforms` 和 `SplitDirection.js`，以及渲染器的自动 uniform `czm_splitPosition`。这些依赖本次未改动。无需复制生成的 Shader JS、Build 目录或改动 Worker。

| 源目录 | 文件 | 用途 |
| --- | --- | --- |
| `packages/engine/Source/Scene/` | `BufferPolygonCollection.js` | 面集合方向属性、构造和复制 |
| `packages/engine/Source/Scene/` | `BufferPolylineCollection.js` | 独立线及轮廓集合方向属性、构造和复制 |
| `packages/engine/Source/Scene/` | `renderBufferPolygonCollection.js` | 包装面片元源，绑定集合方向 |
| `packages/engine/Source/Scene/` | `renderBufferPolylineCollection.js` | 包装线片元源，绑定集合方向 |
| `packages/engine/Specs/Scene/` | `BufferPolygonCollectionSpec.js` | 面集合方向隔离测试 |
| `packages/engine/Specs/Scene/` | `BufferPolylineCollectionSpec.js` | 线集合方向隔离测试 |
| `packages/engine/Specs/Scene/` | `renderBufferPolygonCollectionSpec.js` | 面分屏、透过上层拾取和资源复用测试 |
| `packages/engine/Specs/Scene/` | `renderBufferPolylineCollectionSpec.js` | 线分屏、拾取和资源复用测试 |

### 图层运行时文件

源目录为 `Apps/Demos/LoadVectorTile/src/`，以下均为修改，迁到目标 `packages/engine/Source/Scene/VectorTile/` 下的同名文件。按第 2 节调整 import，特别是 `HeightReference` 和 `SplitDirection` 从 `../` 引入。

| 文件 | 用途 |
| --- | --- |
| `VectorTileSplitter.js` | 给实际非贴地集合设置方向枚举 |
| `VectorTilePrimitiveBucket.js` | 登记与热更新同步方向，保留状态绑定和配置进度 |
| `VectorTileBufferPolygonBucket.js` | 面及轮廓按桶已应用的样式核对变化 |
| `VectorTileBufferPolylineBucket.js` | 独立线按桶已应用的样式核对变化 |
| `VectorTileStyleRule.js` | 更新方向字段适用范围说明 |

按第 4 节重建目标引擎，确认跨线的填充、洞轮廓和独立线与圆点对齐，隐藏侧不阻挡下层拾取，实际贴地仍为全屏。旧样式中已保存的左右方向将生效。需要关闭时设为 `none`，检查恢复两侧显示。源码回退时成组撤回本节引擎和图层改动后重新构建。

### 留在源仓库的文件

以下均为修改，供示例和源侧验证使用，无需复制到目标运行时目录。

| 源目录 | 文件 | 用途 |
| --- | --- | --- |
| `Apps/Demos/LoadVectorTile/` | `index.html` | 地块左右分屏及交互验证 |
| `Apps/Demos/LoadVectorTile/` | `README.md` | 分屏入口、数据及拾取复现步骤 |
| `Apps/Demos/LoadVectorTile/` | `STYLE.md` | 配置示例、适用范围与升级提示 |
| `Apps/Demos/LoadVectorTile/src/` | `MIGRATION.md` | 本迁移清单 |
| `Apps/Demos/LoadVectorTile/test/` | `VectorTileBufferPolygonBucket.test.js` | 缓存、替换及样式往返验证 |
| `Apps/Demos/LoadVectorTile/test/` | `VectorTileBufferPolylineLifecycle.test.js` | 分帧填充、轮廓、状态及拾取验证 |

本次相对实施起点共修改 19 个文件，无新增、删除或重命名的源码文件。OpenSpec 规划和任务记录保留在源仓库。

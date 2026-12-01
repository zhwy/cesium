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

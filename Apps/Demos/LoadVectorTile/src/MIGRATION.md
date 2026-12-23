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

## 6. 非贴地线面共享片元扩展

实施基线为 `3b71620723`，工作树只有本变更目录的 8 个未跟踪 OpenSpec 文件。以下增量依赖第 5 节，源路径和目标路径均相对各自仓库根目录。

### 引擎与测试

在 bdh-cesium 同路径加入组合模块、分屏定义和 `PrimitiveSplitter.js`，再更新两个渲染器。保留目标仓库原有的 `Splitter.js` 和 `PointCloud.js`，本次无需覆盖这两个文件。依赖已有 ShaderSource、DeveloperError、SplitDirection 和自动 uniform `czm_splitPosition`。旧仓库按当地模块布局调整 Core 导入。

| 源及目标目录 | 文件 | 变更 | 用途 |
| --- | --- | --- | --- |
| `packages/engine/Source/Scene/` | `FragmentShaderPipeline.js` | 新增 | 有序组合片元处理、检测冲突及绑定参数 |
| `packages/engine/Source/Scene/` | `FragmentShaderSplitStage.js` | 新增 | 分屏声明、严格边界判断与阴影例外 |
| `packages/engine/Source/Scene/` | `PrimitiveSplitter.js` | 新增 | 普通线面、packed 线与非贴地 Buffer 共用的分屏入口 |
| `packages/engine/Source/Scene/` | `renderBufferPolylineCollection.js` | 修改 | 线与轮廓改用公共组合及命令绑定 |
| `packages/engine/Source/Scene/` | `renderBufferPolygonCollection.js` | 修改 | 面改用公共组合及命令绑定 |
| `packages/engine/Specs/Scene/` | `renderBufferPolylineCollectionSpec.js` | 修改 | 验证线命令重建后绑定 |
| `packages/engine/Specs/Scene/` | `renderBufferPolygonCollectionSpec.js` | 修改 | 验证面命令重建后绑定 |

两个渲染器将第 5 节的 `Splitter` 调用替换为 `PrimitiveSplitter.compose` 和 `PrimitiveSplitter.bind`，避免重复包装。集合属性及复制沿用第 5 节。源仓库新增 `Apps/Demos/LoadVectorTile/test/VectorTileShader.test.js` 验证扩展顺序、冲突、新旧分屏边界一致性与参数隔离，依赖 Demo 测试环境，留在源仓库。

### 图层运行时

源目录 `Apps/Demos/LoadVectorTile/src/`，各文件迁至 `packages/engine/Source/Scene/VectorTile/` 下同名路径。按第 2 节调整 import，Primitive 和 PrimitiveSplitter 改从 `../` 引入。

| 文件 | 变更 | 用途 |
| --- | --- | --- |
| `VectorTileAppearance.js` | 新增 | 按外观实例组合片元源码，共用材质时只安装一次 |
| `VectorTileSplitter.js` | 修改 | 复用方向枚举映射，拖动时清理悬浮并请求渲染 |
| `VectorTilePrimitiveBucket.js` | 修改 | 按真实类型同步普通线面、轮廓和 packed 图元方向，保留待处理颜色和状态 |
| `VectorTileStyleRule.js` | 修改 | 更新方向适用范围 |
| `VectorTileBufferPolygonBucket.js` | 修改 | 使用公共几何样式差异计算，覆盖填充与轮廓 |
| `VectorTileBufferPolylineBucket.js` | 修改 | 线集合按已应用样式核对方向 |
| `VectorTileLayer.js` | 修改 | 提交替换桶前同步最新版本，延迟未完成的提交 |

### 示例和测试

以下文件依赖源仓库的示例页面或测试环境，留在 `Apps/Demos/LoadVectorTile/`。

| 文件 | 变更 | 用途 |
| --- | --- | --- |
| `index.html` | 修改 | 使用统一拖动入口 |
| `README.md` | 修改 | 说明普通、packed 与 Buffer 适用范围 |
| `STYLE.md` | 修改 | 旧样式显式方向生效，设为 none 恢复全屏 |
| `test/VectorTileFillBucket.test.js` | 修改 | 带洞面及轮廓方向和实际贴地例外 |
| `test/VectorTileLineBucket.test.js` | 修改 | 同一数据的三种后端、拾取回退、拖动及待处理颜色 |
| `test/VectorTileLayer.test.js` | 修改 | 替换提交前更新与结构变化淘汰 |
| `test/runSplitAcceptance.mjs` | 新增 | 启动 Chromium，提供固定的本地瓦片输入与 Worker |
| `test/splitAcceptance.js` | 新增 | WebGL 像素、深度、阴影、拾取和资源计数验收 |
| `src/MIGRATION.md` | 修改 | 文件映射、实测结果与回退步骤 |

### 第 5 组源仓库验收

2026-12-16 在 Windows、Node.js 24.14.0、Chromium 160.0.8195.19 和 ANGLE SwiftShader 上完成 WebGL 2 实测。固定输入通过本地 HTTP 请求和 Cesium Worker 传输，使用预解码样本替代 PBF 解析，后续 Buffer 几何准备、建桶和绘制走源仓库代码。实际 PBF 数据、硬件 GPU 和其他浏览器待测。

```powershell
npm run build
node Apps/Demos/LoadVectorTile/build-worker.mjs
node Apps/Demos/LoadVectorTile/test/runSplitAcceptance.mjs
git diff --name-status --find-renames 3b71620723 -- packages/engine/Source/
git ls-files --others --exclude-standard -- packages/engine/Source/
```

- 分隔线位置为 0、1 和片元中心时的颜色检查通过。CSS 尺寸固定为 201×161，绘图缓冲区扩大到 402×322 后，40% 分隔线仍与线面裁剪对齐。普通面和 Buffer 面叠放时，单像素和逐层拾取均排除被裁掉的上层。深度命中高程约为 248.4 米和 48.4 米。packed 线不参与拾取。主相机裁掉半透明投影图元后，独立光源相机的阴影贴图采样保持一致，关闭投影后采样发生变化。
- 稳定帧记录 10 次绘制调用。5 次拖动和普通、packed、Buffer 的方向切换均复用程序、顶点数组和拾取身份，新增编译、链接、几何上传均为 0。瓦片请求、Worker 解码往返、图元构建各保持 3 次，重建、逐实例写入及内容版本增量均为 0。
- 通过浏览器 Jasmine 运行相关引擎测试，141 项通过，其中 72 项为 Buffer 线面集合与渲染用例。扩展运行的阴影和点云测试中有 6 项失败，均在实施基线复现相同失败。Karma 的 ChromeHeadless 启动超时，实测使用 Playwright Chromium 加载生成的同一套测试。
- LoadVectorTile Node 测试 81 项通过、7 项失败。7 项在基线有相同的缺失接口、模块或断言失败。运行时临时在 `Build/CesiumUnminified/` 加入 `{"type":"module"}`，用于从 Node 导入生成的 ES 模块，测试后移除。
- 与 `3b71620723` 比对所有已跟踪差异和未跟踪文件后，`packages/engine/Source/` 有 3 个新增、2 个修改，全部对应上方引擎表中的同名目标文件。删除与重命名均为 0，GLSL、入口、Worker 和 Scene 之外的目录均无受版本控制的源码变更。

### 目标合并与回退

1. 在 bdh-cesium 记录迁移前提交和工作区状态。确认第 5 节的 Buffer 集合方向属性、渲染器和自动 uniform 已就位。先加入三个共享模块，再合并两个渲染器，最后映射本节的七个 VectorTile 运行时文件。按第 2 节核对直接依赖和包入口。把本次引擎和运行时改动纳入同一组提交，便于回退。
2. 按第 4 节在目标仓库运行构建和 ESLint，将五个引擎源码文件加入 ESLint 范围。由目标构建重新生成包入口、Shader JS、Worker 和 Build 产物。用本地 MVT 检查 Worker 成功加载及解码，再检查普通、packed、Buffer 线面和轮廓、实际贴地、图标及点击拾取。
3. 用已保存的 `left` 和 `right` 样式确认普通和 packed 线面首次显示时执行裁剪。把需要停用的图层设为 `splitDirection: "none"`，确认两侧恢复显示且分隔线比例保持原值。真实 WebGL 场景已通过方向恢复和拾取验证。
4. 源码回退时成组撤回本节引擎和图层改动。恢复两个渲染器到第 5 节的 `Splitter` 接入，恢复六个修改的图层文件，撤回三个新引擎模块及 `VectorTileAppearance.js`，再以目标构建重新生成产物。复查原有 Buffer 分屏、图标、实际贴地及 Worker 请求。

在源仓库按目标目录映射 52 个运行时模块并演练其中 7 个变更文件的导入替换，Worker 入口按第 3 节映射。迁移前进与成组回退后的模块图均通过 esbuild 打包，回退源码恢复了两个 Buffer 渲染器的旧 `Splitter` 调用。外部 PBF 依赖以目标提供的包处理。源构建和源 Worker 构建均通过。当前环境无法访问目标仓库，bdh-cesium 的实际合并、构建和 MVT 浏览器验收待在目标环境执行。

## 7. 引擎变更核对与 symbol 增量

先比对两边的 Git 状态和提交，再对同路径文件逐一比较。引擎文件使用分屏功能合入前的版本作为基线。
VectorTile 使用上次同步时的 Demo 源码作为基线，先按第 2、3 节统一 import 和 Worker 入口，再检查目标的额外差异。
如果目标有更新的实现或未提交改动，列出涉及文件、提交或改动内容，等确认后再修改这些文件。
更新较晚的合并提交也应检查实际文件内容。

本次将源端 `7cf65c986f` 同步至目标 `e7f0d3f1c0`。以 `81bf632531` 核对引擎增量，
第 5、6 节共涉及 4 个已存在的引擎文件和 3 个新增模块。目标的 4 个旧文件均与基线一致。
以 `3d8f7b7278` 核对上次 VectorTile 同步，新增 4 个运行时文件、更新 16 个，最后共 53 个。
继续使用目标原有的 Worker 入口。测试、Demo 页面与性能基准留在源仓库。

- 先迁移第 5、6 节列出的引擎运行时代码，再迁移 VectorTile 的最新增量。包含 `destroyVectorTileObject.js`、
  `VectorTileAppearance.js`、`VectorTileSplitter.js` 和 `VectorTileSymbolPaint.js`。
- `VectorTileSymbolPaint.js` 使用 `@cesium/core` 的 `Color`。保留原来的具名导出并补充默认导出，
  供目标仓库的引擎入口生成器使用。
- 用目标构建产物加载含点、线、面的本地 MVT。检查普通与 Buffer 线面裁剪、packed 线裁剪、
  `splitDirection: "none"` 恢复显示、标签文字热更新和贴地线面生成地形矢量数据。

## 8. 样式缩放高程采样增量

在目标 `e7f0d3f1c0` 的现有暂存改动基础上，将源端从 `7cf65c986f` 到 `a2aecb1721` 的增量应用到
`VectorTileLayer.js`、`VectorTileQuadtreePrimitive.js` 和 `VectorTileStyleUtils.js`。同一次瓦片提交共享
地形高程采样，正交投影不再查询地形；独立拾取重新采样。迁移期间目标 HEAD 由其他操作更新至
`cd4cc6a9d2`，原暂存改动已纳入提交；本次增量未暂存。

2026-12-22 核对源和目标运行时清单均为 53 个文件；目标 `npm run build`、VectorTile 和 Worker 的 ESLint、
`git diff --check` 通过。两个构建目录均生成解码 Worker，CommonJS 引擎入口可导出
`VectorTileLayerManager`。本次未执行浏览器及本地 MVT 验收。

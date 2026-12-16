# 非贴地 Buffer 分屏实施清单

## 1. 引擎集合与绘制命令

- [x] 1.1 修改源码前记录 `git rev-parse HEAD`、`git status --short --untracked-files=all` 和相关目录的已有差异，确认能区分本次改动与既有工作。记录 Demo 测试和相关引擎测试基线供回归比较。
- [x] 1.2 在 `BufferPolygonCollection.js`、`BufferPolylineCollection.js` 增加构造选项、可写属性和 API 说明。扩展对应 CollectionSpec，验证默认 NONE、构造传值、运行时切换和集合同场互不干扰。
- [x] 1.3 在 `renderBufferPolygonCollection.js`、`renderBufferPolylineCollection.js` 复用 Splitter 包装原始片元源并绑定集合 uniform。扩展两个 renderBuffer 集合的 WebGL 测试，验证 0、0.4、1、跨线几何、边界等值及 NONE，覆盖透明与不透明通道切换后方向仍生效。
- [x] 1.4 在相同渲染条件下切换方向并验证着色程序与顶点缓冲身份不变、无方向导致的几何上传。用真实像素验证可见侧 pick、隐藏侧下层命中、drillPick、透明丢弃、禁用拾取和贴地集合不自绘。
- [x] 1.5 引擎改动完成后在 `Apps/Demos/LoadVectorTile/src/MIGRATION.md` 新增本变更章节，按 `packages/engine/Source/Scene/` 和 `packages/engine/Specs/Scene/` 等实际目录逐文件列出引擎及测试改动，核对属性和命令绑定同时列入。未改动的 Splitter 等依赖仅列为目标兼容性检查项。

## 2. 图层方向与生命周期

- [x] 2.1 扩展 `VectorTileSplitter` 及公共图元登记路径，覆盖 buffer-line、buffer-fill 和 buffer-fill-outline。用分屏及 Buffer bucket 测试核对同源方向独立、带洞面和轮廓同向、未配置轮廓无额外资源、实际贴地跳过与非零偏移回退生效。
- [x] 2.2 在样式同步时向已建集合写入最新方向。仅方向变化时保留状态绑定和待处理更新。用热更新测试验证 none、left、right、none 切换及重复设置，断言无逐实例改色、无新增拾取登记、无缺失桶补建，高亮保持有效。
- [x] 2.3 用图层和生命周期回归测试覆盖部分填充、离屏多次变更、显隐恢复和异步替换。验证方向与颜色首帧一致、混合补丁保持依赖检查、过滤变化仍重建，普通 Primitive、packed、Billboard 和 Label 行为保持。
- [x] 2.4 修订 `STYLE.md` 中方向字段、示例、拾取限制和旧样式兼容说明，更新相关 API 注释。通过样式往返及文档示例测试验证旧显式方向生效、恢复 none、场景比例不随样式改变。
- [x] 2.5 运行时改动完成后补全迁移文档的 `Apps/Demos/LoadVectorTile/src/` 文件清单。逐项核对 bdh-cesium 下 `packages/engine/Source/Scene/VectorTile/` 对应文件及 import 调整，列明引擎与图层的迁移顺序、构建、验收及撤回方法。

## 3. 示例与集成验收

- [x] 3.1 扩展分屏示例与 `README.md`，保留已有圆点对比，加入同源不同方向的非贴地 Buffer 面、轮廓和独立线。按文档进入、拖动并退出，确认示例载入所需源、点击和悬浮沿用边界采样、原场景比例和相机恢复。
- [x] 3.2 执行 `node --test "Apps/Demos/LoadVectorTile/test/*.test.js"` 和引擎相关 WebGL 规格测试。在真实场景核对带洞面、透明填充与可见轮廓、分隔线两侧相邻像素、上下叠放和图层身份。记录环境、相对基线的新增失败和未验证项。
- [x] 3.3 在按需渲染下固定相机待加载稳定，连续拖动、改变画布尺寸和绘图分辨率，验证与图标对齐。记录拖动前后下载、解码、建桶计数及集合身份，确认仅拖动无增量或替换。
- [x] 3.4 全部源码修改完成后复核 `Apps/Demos/LoadVectorTile/src/MIGRATION.md`。对照实施起点、`git diff --name-status HEAD` 和 `git status --short --untracked-files=all`，按源目录逐个写明本次新增、修改、删除、重命名文件及用途、目标相对路径或留源原因。补齐示例、测试和其他实际涉及目录，排除无关修改，确认无通配符代替文件名、无遗漏，执行 `git diff --check`。

## 验证记录

- 实施起点 `2b53d9eaa7e21f0530eb5cd890e353df24eac4a4`，工作区仅有本变更规划文件未跟踪。引擎四个集合及渲染规格文件通过临时 esbuild 打包，在 Chromium SwiftShader 的 Jasmine 中运行，基线 67 项、完成后 72 项全部通过。
- `node --test "Apps/Demos/LoadVectorTile/test/*.test.js"` 在相同受限环境下由 65 通过、11 失败变为 70 通过、11 失败，失败项名称一致。允许 esbuild 读取上级目录后 Worker 测试通过，结果 71 通过、10 失败。遗留失败涉及 CircleBucket、DecodedResidency、GeometryPlacement、Layer、LayerManager、LodSelection、PbfCache、QuadtreePrimitive、Style、SymbolBucket，包含 Build 模块加载、旧工具方法及断言问题。
- 用临时打包的页面模块和解码 Worker、从 npm 加载到临时目录的 MVT 依赖及本地生成的带洞地块和点瓦片验证。Chromium 中打开分屏入口，1024 宽画布中 x=511、512 的相邻像素分别拾取左右填充，边界处分别命中左侧轮廓所属的 fill 和右侧独立 line，洞内两侧均为空。左填充改为透明后内部无命中，轮廓可拾取。单像素逐层拾取和引擎叠放测试通过。1200 宽时点击命中 plot-fill-left / T1，退出后相机高度与分屏比例恢复。外部业务服务和 CDN 未实测，离线测试拦截外部请求时有资源请求错误。
- 固定相机，在按需渲染下从 0 到 100% 每 5% 拖动一次。前后均为 10560 下载字节、40 解码要素和 100 个桶，80 个 Buffer 集合身份保持。绘图缓冲区宽 768、1280 时中心两侧拾取正确。画布调至 1200 宽，在有填充的 45%、50%、55%、60% 两侧相邻像素命中对应方向。

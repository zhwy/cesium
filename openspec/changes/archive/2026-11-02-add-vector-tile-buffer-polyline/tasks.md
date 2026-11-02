## 1. 现有行为基线与几何契约

- [x] 1.1 确认并保留 index.html 等用户已有改动，记录相关旧 line/fill、BufferPolygon、filter、拾取和热更新测试基线及既有失败。
- [x] 1.2 建立覆盖多片段线、Polygon 外环/洞、成面线轮廓、裁剪边界和空几何的小样本，记录旧路径有效片段、身份映射及默认颜色/宽度。
- [x] 1.3 确定 bufferPolylines TypedArray 分组结构、几何键、来源映射和实际容量核算，并核对当前文件及 utils/core 中可复用的数值实现，列出 Worker 内可用的曲线插值实现（不依赖 Scene 类）。

## 2. Worker 线与轮廓准备

- [x] 2.1 新增 VectorTileBufferPolylineGeometry，准备 line 的 LineString/Polygon 环和与实际 Buffer fill 匹配的 outline，按需去重；无 outline 时不准备轮廓数组。
- [x] 2.2 保留现有瓦片边界判定和断开片段规则，清理退化线，完整环闭合而裁剪片段保持开放，保留每片几何来源和 feature 映射。
- [x] 2.3 实现 GEODESIC/RHUMB/NONE 及实际贴地/高度参数准备，复用现有曲线插值能力，贴地曲线在 Worker 加密并设单要素顶点上限，测试稀疏长线、非零高度回退及线宽非有限/为 0 的处理。
- [x] 2.4 在现有 Worker 和初次加载/replacement 两种请求入口接入准备与结果传递，保持现有 Worker 构建脚本及输出路径。
- [x] 2.5 扩展主线程 filter 回退、geometry/feature 压缩重映射、transfer list 和字节核算，验证多环/多片段过滤正确及 ArrayBuffer 去重。

## 3. 独立 BufferPolyline 渲染路径

- [x] 3.1 新增 VectorTileBufferPolylinePrimitive，按实际片段/顶点容量使用 BufferPolylineCollection，复用 flyweight 和材质，不预分配无用空集合；集合 modelMatrix 取局部原点平移，并核对贴地包围体覆盖线宽外扩。
- [x] 3.2 接入与 BufferPolygon 相同的 manager 预算对象，保证线/面/outline 合计每帧 4 ms 软预算、按帧重置、按需请求后续帧及完整就绪后接替覆盖。
- [x] 3.3 实现普通 update 和实际可见贴地 submitForFrame，覆盖隐藏预热、provider 缺失、隐藏恢复、LOD 及销毁前注销；测试重复清理和部分填充取消。
- [x] 3.4 新增独立 VectorTileBufferPolylineBucket，在工厂按 line + useBufferPrimitive 路由，保留旧 line/fill bucket 文件及未启用时 instances/packed 行为。
- [x] 3.5 接入 line 颜色/visibility 原地更新、feature-state、依赖缺失回退和紧凑拾取；宽度等结构变更沿用当前重建分类，填充期间使用最新颜色，并测试填充中状态变化、销毁/替换竞态。

## 4. Buffer fill outline 接入

- [x] 4.1 将 VectorTileBufferPolygonBucket 的已配置 outline 改用共享线准备及新适配器，以 fill-outline-color/width 求值，宽度映射到材质 width，保留未启用 Buffer 的旧路径。
- [x] 4.2 让 outline 与面一同满足既有 bucket 就绪检查，共用预算、版本/取消身份及清理流程，不创建伪造 line 样式或嵌套子 bucket。
- [x] 4.3 覆盖透明面可见轮廓、fill/outline 独立颜色表达式、hover/selected、填充中状态变化、外环/洞拾取一致性及 allowPicking=false。
- [x] 4.4 验证普通/贴地锐角闭环接头及开放片段，若复现视觉缺口，先做最小输入适配；仅在必要时局部修复引擎并增加针对性回归测试。

## 5. 样式说明与可复现验证

- [x] 5.1 更新 useBufferPrimitive 注释及 README，明确支持 line/fill、fill outline 随开关切换、circle/symbol 不变和宽度重建语义，补充配置往返与运行时开关测试。
- [x] 5.2 扩展线/outline 激活片段、顶点、字节、pending、Worker 准备、主线程填充、到 ready 和实际提交诊断，验证共享临时缓冲最终释放和计数归零；内存字节区分 Worker 临时数组与集合缓冲。
- [x] 5.3 在现有紧凑 HTML 面板加入 line 选择和轮廓验证，扩充 benchmark 且保留现有面比较调用/字段，固定相机/样式/缓存/贴地方式并核对工作量。
- [x] 5.4 提供并执行普通/贴地浏览器验证：长线、闭环、洞、无新增瓦片网格线、坡地线宽、透明面可见轮廓、拾取（含贴地）/状态、LOD、显隐、清缓存和回退，并测量贴地 hover/selected 的重烘焙耗时及 outline 与 fill 的叠放；无法执行项保留未勾选并记录边界。

## 6. 回归与交付

- [x] 6.1 运行新几何/Worker/bucket/生命周期测试，以及受影响的旧 line/fill、BufferPolygon、过滤、拾取、feature-state、style 和 residency 针对性回归，区分既有失败和新回归。
- [x] 6.2 执行 node Apps/Demos/LoadVectorTile/build-worker.mjs、受影响文件 ESLint/Prettier、git diff --check 与 openspec validate add-vector-tile-buffer-polyline --strict，记录结果。
- [x] 6.3 自检新函数的必要性，避免只调用一次且无独立意义的 helper（仅作风格建议，不作为完成门槛），不顺手重构或覆盖用户改动。
- [x] 6.4 汇总已验证行为、真实性能数据和待验证项；仅在实现与验收完成后按用户指令同步主规格及归档，不将提案完成视为功能完成。

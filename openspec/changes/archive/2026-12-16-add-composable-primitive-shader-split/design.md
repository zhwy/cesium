# 非贴地线面共享片元扩展设计

## Context

普通 Primitive 通过外观的 `getFragmentShaderSource()` 组装宏、材质和原始片元源码，再将 `appearance.uniforms` 中的值转为读取函数。packed 线可能由多个 Primitive 共用一个 PolylineMaterialAppearance。两个 Buffer 渲染器自行组装 ShaderSource 与 DrawCommand，现有分屏直接调用 Splitter。自绘 Buffer 和地表合成使用不同入口。

`VectorTilePrimitiveBucket.addPrimitive` 和 `applyStyle` 已统一登记及同步图元。相同的 line、fill、fill-outline 角色既可能对应普通图元，也可能对应贴地图元。现行 Buffer 规范保留原有 line/fill bucket 实现文件。具体行为见本变更四份规范。

## Goals / Non-Goals

- 将组合逻辑放在两类渲染器均能调用的引擎内部模块，程序集成与运行参数绑定分开。只有已接入的对象承担分屏判断。
- 保持原生分屏边界、阴影例外和各后端既有的颜色、透明度、深度及拾取策略。
- 不改通用 Primitive 或 Appearance 原型，不提供用户脚本、动态 GLSL 配置或顶点扩展。首期只提供分屏生产扩展，其他效果用测试替身验证可组合性。
- 不介入分类、实际贴地 Buffer 合成、文字、点云或 Billboard 的渲染流程。无需新增 Worker 数据、逐要素属性或全局绘制队列处理。

## Decisions

### 1. 对一份完整片元源码只组合一次

在 `packages/engine/Source/Scene/` 内设计私有的 FragmentShaderPipeline。每个内部扩展提供稳定标识、声明、可选前置与后置片段及参数描述。先检查重复标识、参数名和已绑定的外观及材质 uniform 冲突，报告具体冲突且不覆盖旧值。空列表原样返回。避免逐层改写 main 导致多重包装和顺序逆转。

```text
Appearance.getFragmentShaderSource() --+
                                      +--> declarations
Buffer material FS -------------------+          |
                                                 v
                                      beforeMain (split first)
                                                 |
                                                 v
                                          original main
                                                 |
                                                 v
                                            afterMain
```

使用已有 ShaderSource 的入口重命名机制保留原始函数，按注册顺序各执行一次前置和后置逻辑。保留宏、材质声明、discard、Gamma 和对数深度。只按源码及有序扩展生成稳定程序，方向与位置均不加入程序键。避免把包含对象引用的参数闭包放进共享缓存。

### 2. 线面共用独立的分屏入口

新增 PrimitiveSplitter，由 FragmentShaderPipeline 和 FragmentShaderSplitStage 组成。普通线面、packed 线和两个 Buffer 渲染器共用该实例，每个外观或命令单独绑定方向。保留原有 Splitter 的实现和 PointCloud 调用链，让片元扩展的组装和冲突检查仅影响接入的线面。新旧入口各自维护裁剪条件，通过回归测试核对边界和阴影规则一致。

使用自动 uniform `czm_splitPosition` 和对象级 `czm_splitDirection`。LEFT 仅丢弃横坐标大于分隔线的片元，RIGHT 仅丢弃小于分隔线的片元。相等时均保留，NONE 不裁剪，SHADOW_MAP 跳过屏幕判断。原生派生拾取和深度程序沿用该裁剪，禁止靠过滤拾取返回值模拟穿透。

### 3. 两个适配入口，共用扩展定义

| 入口 | 组装时机 | 参数归属 |
| --- | --- | --- |
| LoadVectorTile 普通与 packed 图元 | 首次登记、首次编译前，按外观实例适配原有源码生成方法 | 在外观自有 uniforms 中绑定数值，保留原材质和其他参数 |
| 非贴地 Buffer 线和面 | 各自模块按原始片元源预组装，去掉旧的独立分屏包装 | 每次创建命令时向本命令 uniformMap 绑定读取当前集合的函数 |

在 Demo 的 VectorTileAppearance 适配器中保留原始方法及其调用上下文，每次基于原始结果组装。以外观实例标记安装状态，使同一 packed 批次的多个图元只安装一次，互相独立的图层不共享可变外观。避免给数值型 appearance.uniforms 直接传渲染器回调。Buffer 保持集合属性、复制行为及无外观的自绘方式；混合设置引发命令重建时重绑当前集合。

### 4. 在登记和热更新时按实际后端同步

扩展 VectorTileSplitter 的图元处理入口，由公共桶在登记和成功同步样式时调用。普通分支同时核对角色和实际 Primitive 类型，覆盖 line、fill、fill-outline、packed-line。Buffer 分支保留现有三个角色与 HeightReference.NONE 判断。沿用非零高度偏移的非贴地回退。直接按角色或只按样式贴地标记分流会误伤真实贴地或遗漏回退对象。

方向独立于颜色、材质、几何和缓存身份。对确认仅方向变化的桶，跳过逐实例写色和重建状态绑定。核对桶已应用版本、待处理颜色及配置进度。跨版本或有待完成补丁时合并未应用的变化，必要时按完整规则重新计算差异，避免最后一个方向补丁覆盖此前的颜色工作。结构变化继续触发已有替换策略。仅移动分隔线沿用场景比例更新、失效悬浮清理和请求渲染。

## Risks / Trade-offs

- [新增分屏分支可能影响 NONE 路径] → 仅接入目标图元，验证固定输入下的程序和顶点数组身份、命令数量及上传计数。分屏不承诺减少绘制调用。
- [多对象共用程序或外观导致方向串扰] → 用同源多方向、packed 多批次、连续更新和 Buffer 命令重建验证参数所有权。
- [透明度及边界拾取差异] → 保留 Buffer 原有阈值，普通图元沿用原始材质行为。示例在分隔线附近沿用单像素采样，分开验证直接拾取和逐层拾取。packed 仍然禁用拾取。
- [程序可编译但派生路径异常] → 用真实 WebGL 检查颜色、深度、阴影和拾取，并回归旧 Splitter 调用者。记录环境与未验证项。

## Migration Plan

实施收尾时在 `Apps/Demos/LoadVectorTile/src/MIGRATION.md` 第 5 节后新增本次增量章节。以下为预计清单，以实施起点和最终工作树的逐文件差异为准，包含新文件、改名和删除，排除无关改动。每项写明源目录、文件名、变更类型、用途、bdh-cesium 目标路径或留源原因。

| 源目录 | 预计核对文件 | 迁移方式 |
| --- | --- | --- |
| `packages/engine/Source/Scene/` | FragmentShaderPipeline.js、FragmentShaderSplitStage.js、PrimitiveSplitter.js | 同路径新增，共享组合与线面分屏入口 |
| `packages/engine/Source/Scene/` | renderBufferPolylineCollection.js、renderBufferPolygonCollection.js | 同路径合并两个渲染器，保留原有 Splitter.js |
| `Apps/Demos/LoadVectorTile/src/` | VectorTileAppearance.js、VectorTileSplitter.js、VectorTilePrimitiveBucket.js 及实际调整的运行时文件 | 迁入 `packages/engine/Source/Scene/VectorTile/`，按原指南调整相对 import |
| `packages/engine/Specs/`、Demo 测试与说明 | 逐项核对实际变更 | 分列可同步测试与留源文件 |

逐项核对 `packages/engine/Source/` 全目录，补齐其他实际变动的引擎源码、着色器和入口文件。未改动依赖另列，不作为覆盖清单。说明生成物的重建方式。按共享模块、渲染器、图层运行时的顺序迁移，再按目标仓库流程构建和验证。

旧样式显式左右方向在普通与 packed 图层上开始生效。设为 none 可恢复全屏。若需源码回退，成组撤回本次引擎和图层修改，恢复上版 Buffer 分屏并重建，复核原有 Buffer、点图标及实际贴地行为。

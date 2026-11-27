## ADDED Requirements

### Requirement: 按过滤回退需要打包面准备组的二维环

BufferPolygon 解码任务 MUST 按本次任务是否需要主线程过滤决定面准备组携带的二维环数据。首次加载和目标 bucket 重建 SHALL 遵循相同的载荷契约。

#### Scenario: Worker 可独立完成过滤

- **WHEN** 首次加载或重建任务包含有效 Buffer 面，且该任务无需主线程过滤
- **THEN** Worker MUST 跳过准备组的 `ringPositions`、`ringOffsets`、`polygonOffsets` 三个数组的分配、填充及传输。对同一非空几何输入，省去的可转移字节 SHALL 等于这三个数组的唯一底层缓冲字节之和。

#### Scenario: 同一任务需要主线程回退

- **WHEN** 任务中的一条或多条样式规则需要主线程过滤，且任务包含 Buffer 面准备组
- **THEN** Worker SHALL 提供筛选所需的二维环及两级偏移，主线程 SHALL 在筛选及 feature table 压缩后保留正确的外环、洞、成面线、多片段和要素映射。全部被过滤时 SHALL 沿用空几何结果。

#### Scenario: 面和轮廓共同绘制

- **WHEN** 普通面或贴地面启用轮廓，且其面准备组省去了二维环副本
- **THEN** 基础解码几何 SHALL 继续提供完整的线和面环，填充顶点、洞起点、非贴地三角索引、轮廓片段及拾取映射 SHALL 与相同输入和样式下的现有结果一致。

## MODIFIED Requirements

### Requirement: 保留 fill 轮廓效果

启用 Buffer 面后，新 bucket MUST 保留现有 fill-outline-color、fill-outline-width、洞边界与瓦片裁剪轮廓语义。其已配置轮廓 SHALL 使用 BufferPolylineCollection，并与独立 Buffer line 共享数值几何准备和渲染适配能力。fill 的 useBufferPrimitive SHALL 同时控制填充与轮廓后端；未启用时 SHALL 保留原有 fill 和轮廓路径，未配置 outline 的图层 SHALL 不创建轮廓资源或准备数组。新轮廓 SHALL 保留现有瓦片边界剔除与断开片段规则，不因迁移额外绘制瓦片边框。

#### Scenario: 用户示例的贴地透明面

- **WHEN** res_org_gr-level2-fill 启用 useBufferPrimitive 且保持现有透明默认填充、outline 和 clampToGround 配置
- **THEN** 填充由 BufferPolygon 承担，轮廓由 BufferPolyline 承担，hover/选中时两种颜色按各自表达式更新

#### Scenario: 外环洞和裁剪片段

- **WHEN** 启用 Buffer 的 fill 包含外环、洞及被瓦片裁剪的轮廓
- **THEN** 外环和洞保留独立轮廓，裁剪边界按当前规则剔除，断开的片段不被重新闭合

#### Scenario: 面与轮廓一起就绪

- **WHEN** 新 Buffer fill 的面已准备完成但轮廓尚未完成填充或初始化
- **THEN** bucket 继续保留旧覆盖，直到全部所需对象就绪才允许替换，不提交部分新面或轮廓

### Requirement: 面构建验证区分计算量和主线程阻塞

诊断 SHALL 区分 Worker 面准备时长、主线程填充实际 CPU 时长、到 ready 的墙钟时长及临时缓冲字节。性能对比 MUST 固定相同数据、视野、样式、贴地方式及工作量，使用 load/steady 的 frameInterval 和 longTasks 评估掉帧，不得仅凭同步 build 时间下降宣称总加载或帧率改善。配置 Buffer outline 时 SHALL 同时记录其准备、填充、就绪和提交工作量，不得遗漏轮廓成本。

#### Scenario: Worker 耗时增加但帧间隔改善

- **WHEN** 优化后主线程尖峰减少但解码往返或总加载时间增加
- **THEN** 报告 SHALL 分别列出这些指标，不得隐藏总加载时间或声称计算总量按相同比例下降

#### Scenario: 未配置轮廓

- **WHEN** 启用 Buffer 的 fill 没有配置 fill-outline-color
- **THEN** bucket SHALL 不分配额外的轮廓中间位置数组，配置了轮廓时 SHALL 使用 BufferPolyline 并保持视觉契约

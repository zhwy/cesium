## ADDED Requirements

### Requirement: 样式图层可独立声明分屏方向

系统 SHALL 在 `layers[]` 的每个图层顶层接受可选的 `splitDirection` 字段，与 `visibility`、`useBufferPrimitive` 同级。仅允许小写字符串 `none`、`left`、`right`，省略时规范化为 `none`。该字段不支持表达式。非法值 MUST 在应用样式前被拒绝，错误应包含图层 id 和字段名。

#### Scenario: 旧样式兼容

- **WHEN** 加载省略 `splitDirection` 的已有样式
- **THEN** 每个图层的分屏方向均为 `none`，画面及拾取保持原状，不改变场景比例

#### Scenario: 非法方向被拒绝

- **WHEN** 设置 `"LEFT"`、`"both"`、空字符串、数字、布尔值、null、对象、数组或样式表达式作为方向
- **THEN** 样式校验失败并指出对应图层 id 和 `splitDirection`，已有样式及场景比例保持不变

### Requirement: 样式往返保留方向并独立于分隔线位置

规范化、运行时规则、`toJSON()`、`getStyle()` 及样式更新 SHALL 保留每个图层的方向字符串，包括当前没有可分屏内容的图层。分隔线位置属于场景状态，MUST NOT 随图层方向导出或由样式修改。该字段属于 LoadVectorTile 扩展。

#### Scenario: 同源图层独立往返

- **WHEN** 同源的圆点、图标、纯文字、线和面配置不同合法方向，导出样式后重新加载
- **THEN** 各图层分别保留自己的字符串方向，只有圆点和图标受裁剪，导出的图层中没有场景比例或引擎数值枚举

#### Scenario: 合并与替换更新

- **WHEN** 为方向为 `left` 的图层合并不包含方向的颜色补丁，再用省略方向的完整图层定义替换
- **THEN** 合并后方向仍为 `left`，替换后恢复为 `none`，其他图层方向及场景比例不变

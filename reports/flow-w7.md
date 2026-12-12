# W7 工位报告：并发判断开关行呈现层升级为官方 TeamModeToggle 同款拨杆行

> 工位：w7-flow-switch-ui
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 批次：v1.3.0-dev 并发判断开关视觉复刻（只动呈现层，状态层与写入通道零改动）
> 日期：2026-12-11

## 一、结论

三个验收块全部落地，两个目标套件全绿、断言只增不减，部署副本与工作树逐字节一致：

1. **Switch 拨杆组件（client.js [J] 区新增）**：新增纯函数组件 `FlowSwitch`
   （props `{checked, onChange, label, title}`，无任何 hook）。DOM 与宿主 Switch 原语同构：
   `button[type=button][role=switch][aria-checked][aria-label][title]` + 内部 `span` 圆点；
   轨道 36×20、padding 2、圆角 999、未选 `--dsw-alias-border-l3`、选中
   `--dsw-alias-brand-primary`、disabled 时 opacity .5 / cursor default；圆点 16×16、圆形、
   两态底色 `--dsw-alias-label-primary-foreground` / `--dsw-alias-switch-thumb`、过渡
   `transform .12s ease`、选中位移 `translate(16px)`。官方焦点环、属性选择器效果、内部圆点
   均以注释写明复刻手段（inline style 无法写属性/伪状态选择器，用三元与聚焦事件补足；
   官方 `corner-shape: round` 以 999px/50% 达成同视觉后省略）。
2. **开关行改造（buildMainRows 的 grp-flow 组）**：原 `OptionRow` 文字值行整行替换为新增
   `FlowToggleRow`（整行 div：min-height 34、space-between、gap 16、padding 0 8、圆角
   `--dsw-radius-md`、字号 13/行高 20、hover 背景 `--dsw-alias-interactive-bg-hover`）；
   左侧 label span（`t('menu.flow.label')`）+ 信息钮（20px、caption 色、flex none、z-index 1、
   `IconInfoOutlineRegular` size 11 或 `ⓘ` 降级、title/aria-label 承载 `menu.flow.hint`）；
   右侧 FlowSwitch。旧行 `menuitemcheckbox` 与「开启 / 关闭」文字值不再渲染；
   `menu.flow.on` / `menu.flow.off` 两个键按任务要求保留在字典（命令回执与测试断言仍需核对），
   行内不再引用。点击 Switch 仍走 `onToggleFlow(!flowOn)`，菜单不关、视图不换、不 await；
   `onToggleFlow` 缺失（外部直挂 RouteBadge）时 Switch 仍渲染，按 disabled 语义降级。
   i18n 仍只用既有 5 键，未新增键、未改键名。
3. **测试**：test-badge-client.mjs §[20] 断言语义更新并扩充（旧「文字值 / menuitemcheckbox」
   断言替换为新拨杆结构期望，断言数不降反增）；test-client.mjs §[36] 追加官方 Switch 结构、
   官方 token、官方行布局、信息钮降级、on/off 键保留、旧文字值行已移除等源码护栏。
   两个套件从 1571/0、567/0 → **1577/0、589/0**；`node --check client.js` 通过；
   `node test/test-mutation.mjs --check-anchors` 150/150 通过（M150 等既有锚点未漂移）。
4. **部署**：`client.js` 已复制到 `~/.dsh/plugins/dsh-subagent-dispatch-control/client.js`，
   `cmp` 逐字节一致；只同步 client.js，部署目录其它文件未动，未做 git 提交。
   宿主重启后即可在子代理模型菜单看到新的并发判断开关行。

## 二、证据

### 2.1 复跑测试数字（运行期断言计数；每套件独立进程）

| 套件 | 基线（改动前实测） | 改动后 | 增量 |
| --- | --- | --- | --- |
| node test/test-client.mjs | 1571 通过 / 0 失败 | **1577 通过 / 0 失败** | +6 |
| node test/test-badge-client.mjs | 567 通过 / 0 失败 | **589 通过 / 0 失败** | +22 |

### 2.2 静态与守护检查

| 项 | 结果 |
| --- | --- |
| node --check client.js | 通过 |
| node test/test-mutation.mjs --check-anchors | 锚点校验 150/150 通过（M150 命中 1 次） |
| 部署核对 | `cmp client.js ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js` 无输出（一致） |
| 仓库 client.js / 部署 client.js 字节数 | 628177 / 628177 |
| 新增文案 emoji / 中文感叹号 | 0 / 0 |
| 既有 5 个 i18n 键键名改动 | 0 |
| writeFlowToggle / readHostSession 逻辑改动 | 0（源码护栏断言全部保持通过） |

### 2.3 关键落点行号（client.js，当前工作树）

- 信息图标降级：`IconInfoOutlineRegular` L186-L187。
- 官方行 / Switch 样式常量：`flowSwitchTrackStyle` / `flowSwitchThumbStyle` /
  `flowRowBaseStyle` L2548-L2593。
- 纯函数 Switch：`FlowSwitch` L2607-L2648（role switch L2638、aria-checked L2639、
  disabled 视觉 L2613、圆点 L2647）。
- 开关行组件：`FlowToggleRow` L2665-L2731（hover 状态 L2668、信息钮 L2696-L2717、
  Switch 接线 L2719-L2729）。
- 主菜单开关行接入：`buildMainRows` 的 grp-flow 组 L3480-L3502（`FlowToggleRow` 传入
  `flowOn` / `onToggleFlow` / `t`，L3494-L3501）。
- 测试落点：test-badge-client.mjs §[20] 展开辅助 L3634-L3661、§[20]① 新结构断言
  L3666-L3731、§[20]⑧ 无写入通道 L3877-L3895；test-client.mjs §[36] 新源码护栏
  L10137-L10150。

## 三、文件

### 3.1 只读清单

- client.js（原始文件结构、[J] 区 OptionRow、buildMainRows、[K] 区 RouteBadge、字典区）
- test/test-badge-client.mjs（§[20] 既有断言与测试替身、renderComponent 展开机制）
- test/test-client.mjs（§[36] 字典捕获与源码护栏）
- test/test-mutation.mjs（核对 M150 / 锚点表是否受本工位影响，只跑 --check-anchors）
- AGENTS.md（协作与报告五段契约）
- 宿主 app.asar 提取的官方 CSS 事实（任务书已给出，按条核对，未改宿主文件）

### 3.2 写入清单

- client.js（新增 IconInfoOutlineRegular 降级、FlowSwitch / FlowToggleRow、grp-flow 行替换）
- test/test-badge-client.mjs（§[20] 断言语义更新 + 新结构 / 三态 / 点击 / 信息钮 / disabled 断言）
- test/test-client.mjs（§[36] 追加源码护栏）
- reports/flow-w7.md（本报告）
- ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js（部署副本，cmp 一致；其它文件未动）

## 四、决策

1. **行内文字值断言语义更新而非删除**：旧 §[20] 断言钉「value 显示开启 / 关闭」与
   `menuitemcheckbox`，与本次「文字值行升级为拨杆行」的目标直接冲突。处理方式是逐条替换为
   等价的新结构断言（三态改钉 Switch `aria-checked` 与行组件 `flowOn` 入参、旧 role 改钉
   `role=switch` 与旧 OptionRow 不再存在），并在 §[20] 增加 DOM / 布局 / token / disabled
   断言，断言总数从 567 升到 589，未做净删除。
2. **新组件承载 hover 状态，既有组件零新增 hook**：整行 hover 与官方一致需要局部状态；
   按任务书允许的先例，仅在新组件 `FlowToggleRow` 内使用一个 `React.useState`，未给
   RouteBadge / OptionRow 等既有组件增加 hook，B-04 的 hook 顺序契约不受影响。
   `FlowSwitch` 保持纯函数组件、零 hook。
3. **不新增 i18n 键，disabled 态不做「不可用」专属文案**：任务书要求复用既有 5 键、不改键名。
   因此信息钮 aria-label/title 复用 `menu.flow.hint`；无写入通道时以官方 disabled 视觉
   （opacity .5 / cursor default、`disabled` 属性）表达不可用，title 仍承载同一句提示，
   避免新增第六个键造成键集合漂移。这一取舍已在代码注释写明。
4. **Tooltip 降级为原生 title**：宿主官方用 Tooltip（side top / delayMs 300 / maxWidth 300）
   包信息按钮，本插件没有 Tooltip 原语；按任务书「诚实降级」口径使用 `button` 原生
   title/aria-label，不伪造弹层，代码注释写明。
5. **焦点环与 hover 的 inline style 限制**：官方 `:focus-visible`、`:has(.toggle...)`、
   `[aria-checked=true]` 依赖宿主 CSS；inline style 无法表达伪状态/属性选择器。处理为：
   选中态用 `checked` 三元（注释写明复刻手段）；焦点环在 onFocus/onBlur 事件里按官方 token
   补 outline；行 hover 用 onMouseEnter/Leave 状态，并用 React 合成 focus 冒泡近似
   「toggle 聚焦时行高亮」，注释写明知无法区分 focus-visible、信息钮聚焦也会点亮行。
6. **点击路径保持单一**：仅 Switch 与信息钮可点击，未给整行加 onClick；信息钮为说明入口
   不切换。这与任务书「点击 Switch 触发 onToggleFlow(!current)」一致，也避免误触。
7. **CLIENT_REV 不 bump**：任务书要求只同步 client.js 供用户重启验收，未要求发版；
   本次未改版本徽标 / update.md（遵守写域与「不 git 提交」纪律）。

## 五、未解决问题

1. **真实宿主视觉待用户验收**：本工位只在测试替身与源码层面验证结构 / 样式值，未在
   Electron 宿主里截图对比官方行。用户重启宿主后需人工确认像素级观感（尤其行高、圆点
   位移、hover 底色、焦点环）。若仍有差异，最可能的剩余点是无 Tooltip 原语导致的信息钮
   交互差异与行内字重继承差异。
2. **disabled 态 title 的提示力度**：按既有 5 键约束未新增「不可用」文案，disabled 语义靠
   属性与视觉表达；若用户希望悬浮时看到明确「不可用」说明，需要新增一个 i18n 键（本工位
   未做，等待裁决）。
3. **官方行是否支持整行点击切换未核实**：当前只实现 Switch 点击；若官方 TeamModeToggle 行
   本身可点整行，后续可补行级 onClick。本工位未擅自扩展交互。
4. **部署为未提交 WIP 直推**：按任务书明确要求只同步 client.js 到部署目录；仓库 AGENTS.md
   的「未提交 WIP 不部署」纪律本次由任务书覆盖，未做 git 提交与 pre-commit 变更日志，
   后续批次合并时需在 update.md 补部署字段与测试数字。

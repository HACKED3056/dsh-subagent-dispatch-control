# dsh-subagent-dispatch-control

子代理 / Team 开工前的模型自检。**不改任何校验逻辑**：读取状态并告知；委派前按界面选择注入 `provider` / `model` 到委派参数（写操作）；`apply` 时注册一次共享投影单元（一次性 setup，服务不可用则降级）。

> **版本区间头注（最后核对 2026-11-25）**：本文件对应当前工作区代码快照（版本号以交付时 `package.json` 为准）。文中命令、文件数与断言数为该快照的转录；**测试套件的实际输出是权威来源**，本文件不写死会随版本漂移的条数。

## 单包：徽标 + 派发管控（【变更 2026-11-29 63-合并】）

自 2026-11-29 起本仓库是**单包** `dsh-subagent-dispatch-control`（v1.1.0），把原先两个配套插件并进同一个 loader 条目：

| 原插件 | 现在在哪 | 用户可见面 |
|---|---|---|
| 01-route-badge v1.3.1（子代理路由徽标） | `client.js` 徽标区 + `lib/badge-policy.mjs`（Host 半边） | 会话头部**徽标**，槽位 `conversation.session.header.actions`，**order 11** |
| 02-team-preflight v1.4.3（派发管控） | `client.js` 面板区 + `lib/*.mjs`（工具 / 闸 / 台账 / 投影） | 会话头部**进度面板**，同槽位，**order 12** |

**两个槽位 order 11 / 12**：与官方子代理按钮（order 10）并排常驻；仍是同一个 `kind: 'list'` 槽位里的**两个 list 项**，不独占槽位。

**命令**：

- `/tier` —— 会话级档位命令：编辑各档位绑定的模型（详见下文「档位路由」的 `/tier` 会话级命令）。
- `/dispatch <任务描述>`（别名 `/parallel`、`/team`、`/cc`）—— **用户主动启动并发流程**的规范入口（不走模型判断）：按任务评分进入 plan-first 计划模式（建议 N 路）；计划批准后按计划路数放行（显式路数优先；无显式路数时按计划结构中标注并发的阶段的 DAG 源节点数推断，推断不出则 1 路且不授权），无 commands / planMode 的旧宿主回退到并发确认卡。

**部署要点（重要）**：合并包只保留**一个** loader 条目，条目 id 仍是 `subagent-route-badge`（不是新包名）——`dsh-settings` 用条目 id 当 namespace，改了会让 01 既有会话路由数据读不到；`name` 指向新包名。`dsh.client.inject` 必须含 `@deepseek-ai/dsh-client-locale`，否则 `ctx.locale` 缺失会让徽标静默消失（面板仍正常）。

**文档位置**：01 徽标的文档已移入 `docs/badge/`（DETAIL / CONFORMANCE / PROJECTIONS / TEST-PLAN）；派发管控文档仍在 `docs/` 根。

## 为什么需要它

DSH 的子代理模型选择有两条互不冲突的规则：

| 情况 | 行为 | 源码 |
|---|---|---|
| 不传 `provider` / `model` | 完全继承主代理当前路由 | `dsh-subagent/src/child-agent.ts:100-121` |
| 显式传 `provider` / `model` | 必须命中本会话 `allowedModels` 白名单 | `dsh-tool-subagent/src/model-selection.ts:141-150` |

问题在于：**委派发生时，用户看不到「这次要用哪个模型」**。子代理一旦因白名单未命中而失败，表现为静默失败（无 closing message），很难排查。

本插件补上这个可见性缺口。

## 关于白名单条数

`allowedModels` 是**可跨安装复用的便携子集**，不是「本机所有可用模型」。

设计上刻意保持精简：别人的 DSH 未必有同样多的模型组合，白名单要能在不同机器间通用。因此：

- 白名单条数少于 `providers` 声明总数 **是正常的**，本插件**不会**对此报警
- 需要更多可选路由时，按本机 `providers` 手工调整白名单；历史脚本 `scripts/extract-host-runtime.mjs` 已删除（测试 0 消费方，W6 工程类清理）

## 提供什么

### 0.5 会话头部常驻的动画进度面板（客户端半，round-8，round-9 修正可见性）

> 用户实测反馈：「主 agent 只 `wait_agent`，根本不知道任务完成进度」。

**做法**：读官方 `todos` 投影（`dsh-tool-todo` 注册，`key: 'todos'`），注册到**会话头部动作区**的
常驻列表槽位 `conversation.session.header.actions`。

**槽位契约**：该槽位在官方槽位目录里声明为 `{ kind: 'list', scope: 'session' }` —— 按 `order` 升序渲染，
**常驻**在会话头部，**不需要展开任何菜单**。渲染顺序：

| order | 贡献者 |
|---|---|
| 10 | 官方子代理按钮（`conversation.session.header.actions`） |
| 11 | 本包**徽标** `subagent-route-badge`（原 01-route-badge） |
| **12** | 本包**进度面板** `team-preflight.progress`（原 02-team-preflight） |

即：面板与子代理按钮、路由徽标并排，打开会话就能看到。

**数据源（W5–W9 五轮面板改造后的当前实现）**：

| 优先级 | 投影 | key | 用途 | 条件 |
|---|---|---|---|---|
| 主 | 官方子代理目录 | `subagentCatalog` | 「当前/最近派遣」节的批次（按 `createdAt` 聚类，相邻间隔 >120s 视为新批次） | 总是 |
| 辅 | 官方共享任务板 | `agentTeam` | 「共享任务」节（本批次 `ownerId` 对应的任务；无则回退 `in_progress`） | 需 Team 启用 |
| 辅 | 官方 todo 计划 | `todos` | 「本轮计划」节 | 无关 |
| 运行状态 | 官方 `subagentTiming` 投影（via `props.useSessions`） | `subagentTiming` | 判断 agent 是否正在运行（`active !== undefined`） | 旧宿主无 `useSessions` 时降级 |

**为什么「当前/最近派遣」以 `subagentCatalog` 为主**：子代理不一定领共享任务，旧判据
「`in_progress` 任务 `ownerId` 交集」会漏掉正在跑、却没领任务的子代理。现在按
`subagentCatalog` 的 `createdAt` 聚类取**最新一批派遣**；`agentTeam` 只用来把本批次
`ownerId` 对应的任务填进「共享任务」节（本批次无匹配时回退 `in_progress`）。`todos` 仍是
「本轮计划」节与进度条/百分比的唯一来源。共享任务行检测：任务 `in_progress` 但 owner
子代理已结束（收工事实 `open===false`，或台账状态行 `completed/error/ended` 且 `endedAt`
非空）→ 行尾灰/警示标注「⚠ 子代理…任务未收工」，只提示、不修改官方任务板。子代理行
在台账有 `endedAt`/`status` 时冻结时长（固定值，不再随 `active` 残留无限走字）并显示
「（报错）/（已结束）」，疑似中断（stale）行时长冻结到最后活动时间（`active.through`）。

**关于「折叠」**：面板**不会**把已完成任务折叠成「N 项已完成」之类累计计数——代码中没有该
实现，测试也断言源码不出现「项已完成」文案。除累计计数外，折叠只有面板整体的展开/收起状态；
单节条目不再裁剪（`MAX_VISIBLE` 现为 `Infinity`，超出可视高度由菜单滚动，不再出现「+N 项」）。

**降级矩阵**：

| 场景 | 行为 |
|---|---|
| Team 未启用 / `agentTeam` 为 null | 「共享任务」节显示「当前没有共享任务」，其余两节正常 |
| 旧宿主无 `useProjection` | 面板不渲染（唯一真正不渲染的情况） |
| 旧宿主无 `useSessions` | 不显示运行状态，标题退化为「最近派遣」，图标退化为 ✓ / ○ |
| 三节全空 | 三节常驻，各显示对应空状态文案 |

**round-9 修正（审计 B-01 / E-01，两个 lane 独立确认）**：本面板早先注册在
`conversation.session.header.actions.subagent.footer`，那是**子代理下拉菜单内部**的槽位。官方
`dsh-client-ui-subagent/src/client/SubagentHeaderLineage.tsx` 中：

```jsx
renderFooter 只在 open && createPortal(...) 的 children 末尾被调用
visible = variant === 'switcher' || hasBoardContent
          || catalog.state === 'error' || entries.length > 0
hasBoardContent = footerAvailable && (hasSharedTasks || hasTaskFailure)
hasSharedTasks  = agentTeam?.enabled === true && 有未删除任务
```

即「只有用户点开子代理下拉菜单时才渲染」，且「Team 未开启时 `hasBoardContent` 恒为 false」。
这与设计意图「余光可感知」直接冲突，因此已迁出。**旧说法「只在菜单展开时可见」已作废。**

**不新增任何 Host 侧投影**，也不要求模型"报告进度"。

| 元素 | 动画 | 作用 |
|---|---|---|
| 进度条 | `width` 320ms 平滑过渡 | 进度变化不跳变 |
| 进行中的点 | `tp-pulse` 1.4s 无限（scale 1→1.45，opacity 1→.5） | 常驻期间余光可感知「还在跑」 |
| 进行中的行 | `tp-sweep` 2.2s 无限（高光横扫） | 引导视线到当前项 |
| 刚完成的行 | `tp-flash` 600ms 一次（成功色闪） | 完成瞬间有反馈 |
| 百分比数字 | `tabular-nums`，无动画 | 避免数字抖动 |

**百分比精度（审计 B-02）**：用整数运算向下取整 `Math.floor(completed * 100 / total)`，不用 `Math.round`。
早先 `Math.round` 会让 **199/200 显示成 100%** —— 没做完却报完成、进度条还转绿。现在
**只有 `completed === total` 才可能得到 100%，也只有那时才转绿**。
（先除后乘同样不安全：`29/100*100` 在 IEEE754 下是 `28.999…`，floor 会得到 28；先乘后除无此问题。）

**降级与卸载**：

- 槽位运行时没注入 `useProjection`（旧宿主 / 裁剪构建）→ 渲染 `null`
- 无 todo / todo 插件被禁用 → 面板仍常驻，「本轮计划」节显示空状态文案，**不占位报错**
- `useProjection` 的存在性判断在**组件外**（`resolveProjectionHook`），组件内 hook 调用点恒定，
  符合 Rules of Hooks（审计 B-04）——不再「在 hooks 之前 `return null`」
- 注入的 `<style>` 带 `data-plugin="dsh-team-preflight"`，**卸载时按标记清理**，
  禁用插件后不残留样式（审计 B-03）
- 尊重 `prefers-reduced-motion`
- `role="progressbar"` + `aria-valuenow/min/max/valuetext`

**与硬闸的关系**：硬闸（`lib/todo-gate.mjs`）负责要求「**有没有**任务列表」；面板负责「**看得见**」。
两者分工，但硬闸仍是唯一的强制点：面板可以在数据缺失时显示空状态，
而「本轮必须写 todo」由硬闸保证。面板**不能**用来看清「没写 todo」的情况（那时「本轮计划」节只显示空状态文案）。

### 0. 委派前自动注入路由

在 `tools/execute` waterfall 里，对开放了 `modelSelection` schema（`parameters.properties` 同时含
`provider` 与 `model`）的委派工具，若调用方没有显式指定路由，就把界面选择的路由
`provider` / `model` 成对注入到本次执行参数（effort 有则一并带上，否则由所选模型解析自身默认值），让菜单里的选择真正生效。
实例 schema 不含这两个字段时不注入（保守，避免把委派打挂）；界面选择为「继承父代理」或
不在本会话白名单内时也不注入，按继承处理。

### 1. 委派后自动注入提示

拦截所有委派工具（`subagent` / `subagent_*`，含 `subagent_glm` 这类变体）的 `tools/post-execute`，以 **snapshot** 形式注入一条 notice（`source.form = 'snapshot'`）。其 `additionalContexts[0].content[0].text` 逐字如下（示例为父代理路由不带 effort 的真实输出）：

```
<system-reminder>
子代理路由：magpie/auto/deepseek-flash（继承主代理）；Team 已开启
</system-reminder>
```

模型会在回复中转述给你。

### 2. 只读工具 `check_subagent_selection`

模型可在委派前主动调用，接受 3 个可选参数 `provider` / `model` / `reasoning_effort`：
它们只表达「我打算在委派时显式传什么」，工具据此预测「本次将使用」的路由并预检白名单。

> **信任链**：本工具的全部价值是让用户看到真相。若审计对象（模型）能自报
> 「界面选择是什么」，就能单方面让它说假话——那属信任链错位。
> 界面选择只能从真实 settings namespace 读；上述可选参数只描述调用方自己的显式计划，
> 不参与界面选择的判定。

输出示例：

```
子代理开工自检
────────────────────────
Team 模式：        已开启
当前主代理路由：   magpie/auto/deepseek-flash / effort=max
界面选择：         magpie/auto/glm-5.3-flash
本次将使用：       magpie/auto/glm-5.3-flash / effort=max（按界面选择自动应用）
白名单路由：       2 条
  magpie/auto/deepseek-flash
  magpie/auto/glm-5.3-flash
list_subagent_models： 已注册 ✓
────────────────────────
结论： ✅ 可以委派
```

### 3a. 工具 `send_interrupt` —— 主代理硬叫停子代理（B2/V-INT）

三通道叫停：优先调用宿主 `subagents.interrupt` 真硬停（【变更 2026-11-28 send_interrupt 硬停】宿主终止该子代理当前活动；同步 void 不 await；先硬停再发消息——消息可能失败、硬停已生效）+ 写**中断标志**（lib/gate.mjs interruptFlags，双键：会话键+名字键）+ 投递 send_message（走 inbox 照旧）。子代理侧在**每次工具分派前**被 dispatch-gate 外层查点命中——工具结果前置注入「lead 已请求停止：立即收尾」提示，**秒级可见，不等 step 边界**（修前实测 135 秒）。

- **执行代对账（本插件自有设计）**：标志带 epochSeq（取 currentGen 轮次代数——子代理会话的确认纪元恒不可见，turn/start 才是换轮真相源）；换轮后旧标志判 stale 自动失效，**不误杀新一轮任务**；TTL 10 分钟双保险
- **中断记账**：中断事件落 ledger.jsonl（kind=interrupt）——可审计可续跑（恢复=既有唤醒续跑机制）
- **降级诚实**：无消息服务/投递抛错时标志照常写入，回执如实说明未投递；硬停同款——回执按「硬中断 / 标志 / 消息」逐通道报告，未调用 interrupt 时写明原因（宿主没有该 API / 解析不出目标会话 id / 调用失败），**绝不谎报已硬停**
- 子代理 subagent/end 自动清标志；reset/dispose 清三张表

### 3. 工具 `suggest_concurrency` —— 建议 + 用户确认

模型在决定「要不要把任务拆成多个子代理并发」之前调用，传入任务描述原文。

**⚠️ 关键设计：默认直接向用户提问确认，不是只给模型看。**

早先这个工具只返回文本给模型，用户可能只看到折叠的工具块，而且没有确认环节
—— 等于「建议只存在于模型脑子里」。现在默认走官方 `ctx.userQuestions` seam
（与 `ask_user_question` 同一套机制），向用户展示一张选项卡：

```
┌─ 并发方案确认 ─────────────────────────────┐
│ 这项任务建议 4 路同时做。按这个来吗？          │
│ （只对这次有效，下一轮要重新确认）            │
│                                            │
│ 评定：建议 4 路同时做（8 件事，最多 4 路）    │
│ 结论：8 件事有点牵连，每件都要认真分析        │
│ 理由：8 件事能分开做                        │
│ 模型：强模型（更仔细、更慢、更贵）            │
│ 效率：4 路同跑，约快 4 倍                    │
│ 路数：2 到 4 路都能选，建议 4 路             │
│ 批次：要分 2 批做完                         │
│ 瓶颈：改哪些文件没说，先按互不重叠算          │
│ 判据：没说清每路改哪些文件，派发前我补上      │
│                                            │
│ [按建议执行：并发 4 路（推荐）]              │
│ [一件件做，不并发]                          │
│ [不用助手，我直接做]                        │
└────────────────────────────────────────────┘
        ↓ 同一张卡的第二问（卡片是 1 / 2 向导）
┌─ 模型档 ───────────────────────────────────┐
│ 模型档选什么？                              │
│ 手填模型名会先查本会话白名单；不在白名单就     │
│ 回退强模型档，不会悄悄换成别的模型。          │
│                                            │
│ [强模型（推荐）] 架构·设计类重推理，更仔细…   │
│ [快速模型]       便宜快，适合机械操作型       │
│ [指定模型]       手填模型名                  │
└────────────────────────────────────────────┘
```

用户点选后，答案回到模型上下文，模型按用户选择执行：

- 选推荐项 → `用户确认：按建议执行 —— 并发 4 路`
- 选其它项 → `用户确认：一件件做，不并发（注意：与建议不同，请按用户选择执行）`

**第二问「模型档」**（42-模型档第二问）：官方 `userQuestions` seam 一次可以问多问
（答复形状是 `answers: [{ id, selected, custom }]`，一条问题一条答案），所以模型档是
**同一张卡**里的第二问（卡片 UI 是「1 / N」向导）。答复**按 question id 分流**：

- `concurrency-plan` → 决定并发授权（上面那张「文案 ↔ 旗标」语义表，一字不动）；
- `model-tier` → 只决定**派给子代理用什么模型**，**不参与**并发授权判定
  （点「快速模型」绝不等于同意并发，两者语义不混用）。

三种结局都写进回执（**禁止静默替换**）：

| 用户选了什么 | 回执追加 | 派发参数 |
|---|---|---|
| 强模型（推荐） | `；派发模型档：强模型（更仔细、更慢、更贵）` | 不变（继承） |
| 快速模型 | `；派发模型档：快速模型（挑白名单里更快更便宜的）` | 不变（继承） |
| 指定模型 + 命中白名单 | `；已按你指定的模型 <provider>/<model> 派发（派发时传 provider: …, model: …）` | 把该条路由传给 `subagent` |
| 指定模型 + 不合法/读不到/没填 | `；⚠ 填的模型「X」不在白名单，已回退强模型档（可选：…）` | 回退继承 |

手填模型名的校验链**复用 `check_subagent_selection`**（不新开一套）：
`list_subagent_models` 是否可见（未注册 → 无法查询可选路由，回退并写明原因）→
共享投影 `subagentModelSelectionPolicy`（本会话白名单）→ 无记录策略时按官方语义
只允许父代理当前路由。命中比较 `model` 或 `provider/model`（大小写不敏感）；命中后
回执把 provider/model 原样写出来，模型据此把它作为 `subagent` 的派发参数。

**降级行为**（绝不静默继续）：无 `userQuestions` 服务、被子代理调用
（官方 `DELEGATED_CALLER`）、提问被取消时，报告尾部会写：

```
⚠ 未能获取用户确认（<原因>）：请先把上面的建议转述给用户并等待确认，再执行派发。
```

**`ask: false`**：只返回建议、不打扰用户。仅当用户已明确说「不用问我，你决定」时使用。
此时工具是纯只读的，可以并发调用。

**并发安全**：默认会阻塞等待用户回答，因此 `isConcurrencySafe` 返回 `false`；
只有 `ask: false` 的纯咨询调用返回 `true`。

---

### 3b. plan-first 并发闸（【变更 2026-11-27 plan-first】；`lib/plan-gate.mjs`）

并发派发现在多了一道前置闸：**先计划、后并发**。宿主装了官方 plan mode
（`@deepseek-ai/dsh-plan-mode` 提供 `ctx.get('planMode')` 服务）时，模型在
`suggest_concurrency` 想并发派发，不会再直接弹确认卡，而是：

0. **有计划批准（`readPlanApproval` 先行）**：消费批准（读后即焚），返回
   「计划已批准：按计划并发 N 路执行」回执，不再弹卡。批准分支**永不依赖
   planMode 服务**——批准是 plan-gate 自有内存事实；
1. **首次调用（无计划批准、未在计划模式）**：记录计划意图（含推荐路数，
   `notePlanIntent`），置 `planMode.set(agent, true)` 进入官方计划模式，返回引导文案
   「已进入计划模式：请先与用户确定计划（目标 / 拆分 / 每路执行者 / 每路写入范围 / 验收），
   其中「每路执行者」须同时写明**每路模型档**（provider/model/effort；未写明按 tier 绑定档执行），
   用 `exit_plan_mode` 提交审核」；
2. **提交计划**：模型调官方 `exit_plan_mode` 工具提交，官方弹 Plan review 卡；
   `installPlanGate`（`lib/index.js` 接线，`tools/execute` 瀑布监听）在提交成功后
   解析计划文本里的显式路数（`inferLanesFromPlan` 覆盖「并发 N 路」「N 路并发」「第一波 N 个」
   等表达）；**无显式路数时按计划结构推断**（须有「计划结构：」段且阶段标注并发，按该阶段 DAG 源节点数、
   多阶段取最大不累加；`lanesSource`：explicit / serial / structure / unparsed，结构来源如实标注），推断不出或
   推断为 1 时不授权（推荐值只提示，见 NEW-1）；计划正文显式或结构推断 ≥ 2 路时才顺带 `markConcurrencyConfirmed`
   （既有并发闸按该上限放行）；显式串行/单路计划会把该会话既有并发确认只降不升地收紧到 1 路；
3. **用户批准后**：官方把 `planMode` 置 `active=false`；模型再次调用
   `suggest_concurrency` 时读到计划批准（`readPlanApproval`），**读后即焚**
   （`consumePlanApproval`），返回「计划已批准：按计划并发 N 路执行」回执，
   不再弹旧卡——并发按计划路数执行；
4. **已在计划模式但还没提交**（active/pending）：返回「当前处于计划模式：请先在
   对话中完成计划」，不弹卡。

**PTC 兜底（【变更 2026-11-28】）**：当前 PTC profile（`dsh-ops/presets/ops-ptc.patch.yml`）
把 plan-mode 放在 `isolate: planMode: true` 的组里，插件根 `ctx.get('planMode')`
恒为 undefined——plan-first 会整体失效、永远走旧确认卡。现在无 planMode 服务
且无批准时，尝试**官方命令入口**：`await commands.execute(agent, '/plan', [],
signal)`（`commands` 来自 `ctx.get('commands')`，plan 命令在隔离组内执行）。
成功（不抛错且返回非 undefined）→ 返回与 planMode 分支同样的「已进入计划模式」
引导文案（并记录计划意图）；无 `commands` / `execute` 抛错 / 返回 undefined →
回退旧确认卡路径（行为逐字同改造前），绝不阻塞派发。

**命令优先 + /plan 携带种子文本（【变更 2026-11-28 plan-first 携带并发判断】）**：
官方 /plan 命令（dsh-plan-mode `lib/index.js`）在 message 非空时除 `set(agent, true)`
外还会 `agent.steer(任务消息)`——空参 `/plan` 只开模式不注入任务，模型进了计划
模式却不知道「要计划什么 / 建议拆几路」。因此判定顺序再修正为：**commands 服务可用
时优先**走命令入口（见下），planMode 服务降为**没有 commands 时的 legacy 兜底**
（行为原样保留，回执仍带「预计 N 路」）。命令行由 `planSeedLineOf`（`lib/tools.mjs`
导出纯函数，test-plan-gate §5g 直测同源）构造，五段：

- **原任务**：`oneLine(task)`（多行压单行）；为空时占位「（用户未提供任务描述）」；
- **并发建议**：`并发建议：N 路`（推荐 ≥2 时）或 `并发建议：串行（1 路）`——
  N 取 `display.recConcurrency`（偏好叠加后的推荐路数，卡片 / 报告 / 闸单一真相源）；
- **依据**（有则拼上，没有省略）：`推导：{brief0.derivation}；判定依据：{brief0.basisBrief}`；
- **结尾固定句**：`请在计划中明确拆分（每路任务/写入范围）与验收标准。`
- **执行者契约句**（【变更 2026-12-05 Issue#6 A0 / 第二批 A0+】无条件固定追加）：
  `计划正文须写明每路执行者（worker 或 lead 亲做）及模型档（provider/model/effort）；未写明的路按 tier 绑定档执行；lead 亲做仅限并发卡审批、跨工位冲突仲裁、合并部署、单行仲裁修复四类，超出须写明理由。`
  ——即计划必须写 who（不只是 what）**与 with what（每路模型档）**，lead 亲做收敛到四类白名单；
  未写明模型档的路按 tier 绑定档执行（tier 绑定档 = `/tier` 或徽标「深度思考代理模型」写下的档位路由）；
  文案单一源 = `lib/tools.mjs` 的 `PLAN_EXECUTOR_CONTRACT`；领取纪律句（可选）仍在最末固定尾位。

整段 oneLine 化并最多 **2000 码点**（`PLAN_SEED_MAX_CHARS`，超长按码点截断、
不劈代理对、不加省略号），随 `'/plan ' + 种子` 一起传给 `commands.execute`。
commands 在但执行失败 → 继续尝试 planMode 服务，再不行回退旧确认卡。

**纪律**：

- `ask: false` 纯咨询调用**永不触发**计划模式（在更早的分支已返回，只读不变）；
- 一次计划批准只放行**一轮**并发；要再并发，重新 `/plan` → 提交 → 批准；
- 计划文本 / intent 都没有显式路数时：计划结构可解析且阶段标注并发 → 按该阶段 DAG 源节点数推断（多阶段取最大、不累加，来源标注为结构推断）；推断不出或推断为 1 → 按 1 路（串行）放行、不授权，不臆造路数；
- 旧宿主既无 `planMode` 服务也无 `commands` 服务（或命令执行失败）
  → 全部计划分支跳过，**降级为改造前的旧确认卡路径**，行为逐字不变；
- `lib/plan-gate.mjs` 纯内存、零 I/O；全部入口 try/catch 静默降级；
  `installPlanGate` 的 disposer 并入 `index.js` 既有合并 effect（effect 计数契约 = 5 不变）。

---

**评分维度**（四维评分体系，提炼自 dispatch SKILL.md；在新版报告里降为【评分（附录）】，不再打头）：

| 维度 | 锚点 | 决定什么 |
|---|---|---|
| 可并行性（散乱度） | 能否互不依赖地同时开工 | 机制 |
| 依赖关系 | 后一步是否要前一步的输出 | 机制（优先于散乱度） |
| 思考难度 | 要不要重推理 | 模型档 |
| 规模 | 子任务数 | 并发数 |

**决策顺序**：依赖度 → 机制；规模 → 并发数；散乱度 × 难度 → 模型档。

报告先给推理链（【拆解】→【并发度】→【为什么不选别的】→【风险】），最后把完整评分卡放在【评分（附录）】。下面示例是真实工具输出（逐字一致）：

输出示例：

```
并发建议
═══════════
任务：审查这 8 个模块的架构设计，每个都要深度分析

【拆解】按可独立执行的单元列出：
  ① 审查这 8 个模块的架构设计，每个都要深度分析 —— 写入 未指定（描述只给数量 8 项，未逐项列出）
  判据：描述只给了数量「审查这 8 个模块的架构设计，每个都要深度分析」（约 8 项），没有逐项列出可独立拆分的单元；规模按数量词估算，具体拆分需要先列清单

【并发度】建议 4 路（可下调至 2 路）
  瓶颈：无单一串行瓶颈：各单元写入的文件互不相交，可以并行
  依据：描述未给出文件路径：只能按 8 个单元估算并行度，派发前必须补 writeScopes

【为什么不选别的】
  串行：串行要把 8 个单元逐个执行，理论加速比约 4.0× 拿不到，等于主动放弃并发收益
  更多路：单批纪律上限是 4 路（深度任务协调成本高），再增加只会拉长主会话等待
  不派发：主会话顺序做 8 个单元，没有并行收益（约 4.0× 加速拿不到），还会占满主会话上下文

【风险】
  - 写入范围未知：描述没有给出文件路径，无法验证各单元是否改同一文件
  - 协调成本：4 路结果的收集、合并与复核会占用主会话时间
  - 返工概率：深度任务依赖上下文判断，子代理理解可能不一致，整合者必须复核 diff

【评分（附录）】
  四维评分（附录）
  可并行性 低 / 依赖 — / 难度 高 / 规模 8 单元 / 0 文件
  置信度：mid（信号 2/4）
  判定信号：可并行性「每个」 / 难度「架构、设计」
四维评分：
  可并行性   低  (每个)
  依赖关系   —
  思考难度   高  (架构、设计、深度)
  操作型     —
  规模       8 项  (8 个)

建议：并发 4 路
      可下调至 2 路（推荐 4 路；上下文吃紧取下限）
      共需 2 批（每批 4 路）
效率：中（可并发，收益一般）
      约 4.0× 加速，但协调成本占比不低 → 可并发，收益中等
模型档：深度档
置信度：中

理由：
  • 规模 8 项且无强依赖 → 按规模摊派并发
  • 检测到高思考难度信号（架构、设计、深度）→ 建议用深度模型
  • （补齐原四维表缺口：散乱高+难度高 → 并行但收敛并发、升级模型档）

注意：
  ⚠ 散乱度高且难度高：并发收敛到 4（深度任务单路耗时长，并发过多会让主会话长时间等待；宁可少并行也不要假并行）
  ⚠ 若按区间下限 2 路执行，效率会降为低（约 2.0× 加速）；建议至少 4 路

拆分建议：建议按「每个子项一路」拆成 4 路，共 2 批，每路给足上下文后独立开工
写冲突风险：低（以只读为主）
      分析型任务以只读为主，写冲突风险低

执行要点（官方要求）：
  • 这 4 路必须在**同一条消息**里一起发起；分多条消息会变成串行
  • 派发后继续做其他有用的事，不要 sleep 轮询等结果
  • 只剩等待时结束当前轮次；下一个结果会自动开始新一轮

进度可见性（必须做）：
  • 派发前先用 todo_write 建任务列表，每个子任务一条，状态标 in_progress
  • 每完成一个子任务就立刻再调一次 todo_write，把该条改为 completed（注：todo_write 是整体替换，每次要传完整列表，不是追加）
  • 进度只通过 todo_write 维护：子代理的内部调度不会显示给用户，必须由你同步

Team 模式：未开启 → 并发仍可行，但各自独立、无任务板依赖管理
            提示：并发 4 路时若无任务板，建议降到 2-3 路以便人工跟进

本会话可选路由 2 条：
  magpie/zhipu/glm-5.3-flash
  deepseek-official/deepseek-flash
```

> 上例为 **Team 未开启**（默认）：进度块只提 `todo_write`。Team 开启时第三条会换成
> 「与共享任务板分工：`team_task_*` 给子代理之间调度用，`todo_write` 给用户看进度用」。

**区间与效率**：不单给一个数字。返回「推荐值 + 可下调下限」：推荐 c 路是单批纪律上限，
上下文吃紧可降到 min 路（`max === concurrency` 是设计使然，不是区间退化）。
同时给出「效率评估」（并发到底值不值：high / moderate / low / neutral / negative）；
效率低时自动收敛并发数并提示改串行。

**职责边界**：只给建议，**不执行任何派发**。派发由模型自己调 `subagent`
（官方 `subagent` 已声明 `isConcurrencySafe: () => true`，同一 step 多次调用天然并发）。

**已知缺口与补齐**：原四维评分表里「散乱度高 + 难度高」（如 10 个独立深度审查）
落不进任何一行。本实现显式补上这一行：仍走并行，但**收敛并发数 + 升级模型档**。

**置信度低时**：工具会明确标注「这是粗略建议」，模型应把不确定性告知用户，
而不是当作确定结论（对应原体系的「保守取档 + 让用户拍板」原则）。

### 3c. 并发判断会话级开关（1.3.0-dev，默认关）

**默认值**：关闭。插件对「并发判断」的干预——任务评分、并发确认卡、计划闸解锁、`/dispatch`
的计划模式入口、系统提示里的并发引导——整体不介入；只读观察能力照常工作。

**两个入口**（写同一会话字段，任一入口切换后另一入口即时可见，跨会话互不影响，跨宿主重启保留）：

- 会话命令 `/dispatch off` / `/dispatch on`（大小写不敏感；空输入时 usage 末行显示当前状态）；
- 子代理模型菜单的「并发判断」分组开关行（显示本会话当前状态，点击切换、菜单不关闭）。

**关态边界**：

- 四道派发前判断闸放行：并发确认闸、计划闸、进度面板闸、派发硬闸；
- `suggest_concurrency` 短路：不评分、不弹卡、不进计划模式，直接返回关态引导文本（给出
  「按官方 team 流程直接派发」的下一步与两个开启入口）；
- 系统提示里 `tool:suggest_concurrency` 一段切换为关态短引导（不再教模型调用已关闭的链路）；
  开态下该段文案与开关引入前逐字一致。

**观察面保留清单**（关态只关「判断与拦截」，不关记账，即「关闸不关账」）：生命周期台账、
`agent/error` 报错记录、中断标志与工具分派前查点、投影与进度面板、完成提醒等由各自监听器
照常运转；关态不影响共享任务板、提醒收件箱与卡死看门狗。

**UI 与命令的撤销差异**：`/dispatch off` 除写字段外，会即时撤销本会话既有并发确认、摘除既有
计划批准（关闭后旧授权不再被判断层消费）；子代理模型菜单的开关只写字段、不即时撤销——本轮
已确认或已批准的路数上限在同一轮内继续有效（关闭后同轮重新开启会沿用本轮已确认的上限），
换轮后本就失效。需要立即清掉既有授权时用 `/dispatch off`。

### 4. 决策与文案分离（阶段 2）

**决策层**（`lib/concurrency.mjs`）只输出结构化 facts —— 形如
`{ code: 'mode.parallel.signal', words: ['批量'] }` 的输入证据，**不含任何中文散文**；
**渲染层**（`lib/messages.mjs` + `lib/report.mjs`）按**最终** `verdict.mode` 过滤 facts 后
才生成文案，所有「N 路 / N 批 / N×」都从最终 verdict 插值。

因此「结论说串行、理由说并行」在结构上不可能发生：结论一变就重新渲染，
被推翻的 fact 因 `onlyFor` 不匹配而根本不进入渲染 —— 不再需要事后正则回删。
完整契约（37 条事实码表、三条不变式、冻结语料）见
[`docs/FACTS-CONTRACT.md`](FACTS-CONTRACT.md)；
结构护栏由集成测试第 14 组守护（文件集合、facts 无散文、INV-2 / INV-3 等）。

## 档位路由（Tier Routing）

> 本节事实以 `lib/tier-policy.mjs` / `lib/tier-state.mjs` / `lib/tools.mjs` / `lib/route.mjs` / `lib/inject.mjs` / `lib/gate.mjs` / `lib/notice.mjs` 源码为准；完整设计说明见 [`docs/TIER-ROUTING.md`](TIER-ROUTING.md)。测试数字以测试实际输出为准。

### 三档定义

档位 id / 标签 / 描述的唯一文案源在 `lib/tier-policy.mjs`（`TIER_IDS` / `TIER_LABELS` / `TIER_DESCRIPTIONS`，顺序 深 → 标准 → 快）：

| 档位 id | 标签 | 描述 |
|---|---|---|
| `deep` | 深度档 | 更仔细、更慢、更贵 |
| `standard` | 标准档 | 均衡，够用就好 |
| `cheap` | 便宜快速档 | 便宜快，适合机械操作型 |

注意：确认卡第二问只有「强模型 / 快速模型 / 指定模型」三个选项（强 ↔ `deep`、快 ↔ `cheap`）；`standard` 属评分器域，第二问没有对应选项。

### 确认卡第二问的行为变化

第二问选「强模型」或「快速模型」时，不再只是回执一句话：现在会读本会话白名单（`readAllowedModels`），经 `tier-policy.resolveTierRoute` 按具名档位解析出具体路由，并在回执里给出派发参数：

- 解析成功 → 回执形如 `派发模型档：强模型（更仔细、更慢、更贵） → provider/model（派发时传 provider: "…"，model: "…"）`，结构化产物 `modelRoute` 随确认结果返回；
- 解析失败（`no-whitelist` / `no-match`）→ 诚实回退：回执写「本会话白名单无匹配路由，沿用徽标/父路由」，`route` 保持 undefined，**绝不编造一条路由**；
- 「指定模型」（custom）通道不变：仍先查白名单，命中即按指定路由派发，不命中回退强模型档并写明原因。

用户真实作答过第二问且非回退路径时，按会话调用 `tier-state.recordConfirmedTier` 记录已确认档位（强 → `deep`、快 → `cheap`、custom 命中白名单 → `custom`，连同解析出的路由）。回退路径与未作答**不记录**——绝不把回退冒充成用户的选择。档位记录失败静默降级，不影响确认卡回执与闸行为。

档位策略表可经插件配置 `config.tierPolicy` 注入（`lib/index.js` 透传给 `registerTools`）；缺省 `defaultTierPolicy()`（三档空配置）→ 纯白名单关键词启发式。显式配置（provider + model 均非空）必须在本会话白名单内**精确命中**，否则 `not-in-whitelist`，不会偷偷退回启发式。

### 注入优先级

委派前自动注入（`lib/inject.mjs`）的路由决策统一走 `route.mjs` 的 `resolveEffectiveRoute`，优先级从高到低：

1. **显式参数**：调用方参数里带了 `provider`/`model` → 注入方必须让路，绝不覆盖；
2. **确认档位 `tierSelection`**：本会话已确认档位（`tier-state`）且其路由在本会话白名单内精确命中 → 注入，`source: 'confirmed-tier'`，reason「按确认档位自动应用」；
3. **徽标 `uiSelection`**：界面选择且在白名单内 → 注入（`source: 'auto-injected'`）；
4. **继承父路由**：以上皆无 → 继承（`source: 'inherited'`；界面选择不在白名单时，提示会列出白名单可选路由，不静默降级）。

确认档位压过徽标：确认卡是用户对本会话档位的显式确认，比徽标的会话设置更具体。档位路由不在白名单（白名单是会话级的，会收缩）→ 整体忽略档位，落到界面选择 / 继承，绝不注入一条官方必拒的路由。

### `/tier` 会话级命令（2026-11-27；【变更 2026-11-27 档位配置】改为「编辑各档位绑定的模型」）

`/tier` **不切换当前会话模型**——它编辑深度思考 / 标准 / 快速 三档各自绑定的模型：把某个档位绑定到官方白名单里的一条具体路由，之后确认卡第二问解析该档位时优先采用这层绑定（`lib/tier-config.mjs` 会话级内存 Map，TTL 2 小时）。命令注册走官方 `commands` 服务的 `ctx.inject(['commands'], …)` 晚绑定；服务缺失 / 注册抛错 → 静默降级（warn 一次），绝不影响插件加载。绝不写 `tier-state`（当前档位）、绝不写徽标条目的 provider/model/effort（当前选择）——「编辑档位绑定」与「切换当前模型」在模块与字段两个层面隔离。

| 输入 | 行为 | 成功回执（示例） |
|---|---|---|
| `/tier`（或 `/tier 查看` / `status`） | 显示三档当前绑定 | `深度思考档：magpie/zhipu/glm-5.3` / `标准档：未设置（继承主代理）` / …；尾注「只改档位配置，不改变当前模型」 |
| `/tier 深度`（别名 `deep`） | 弹官方白名单选择器；选中后写深度档绑定 | `「深度思考档」已绑定：magpie/zhipu/glm-5.3（本会话，不改变当前模型）` |
| `/tier 标准`（`standard`）/ `/tier 快速`（`cheap`/`fast`） | 同上（标准档 / 快速档） | `「标准档」已绑定：…（本会话，不改变当前模型）` |
| 选择器选「继承主代理（不指定）」 | 清除该档绑定 | `已清除深度思考档绑定（继承主代理）` |
| `/tier 深度 provider/model` | 直接绑定（按第一个 `/` 分割；必须在官方白名单内） | 同选择器绑定回执 |
| `/tier 深度 继承`（`deep inherit`） | 只清除该档绑定 | `已清除深度思考档绑定（继承主代理）` |
| `/tier 继承`（`inherit`/`off`） | 清除全部三档绑定 | `已清除全部档位绑定（继承主代理）` |
| `/tier 帮助`（`help`） | 用法说明（hint 为中文：`深度 | 标准 | 快速 | 继承 | 查看`） | usage 文本 |

失败语义（选择超时 / 无 userQuestions / 不在白名单 / 非 provider/model 形式 / 白名单为空）→ kind:error，列出可用模型并提示 `/tier 深度 provider/model` 直接指定，**未绑定、档位配置未更改**（失败绝不冒充用户的绑定）。绑定成功时双写：`tier-config`（唯一状态源，确认卡经 `readTierConfig` 消费）+ 徽标会话表条目的 tier* 字段（`deepProvider` 等，纯 UI 镜像）。实现：`lib/command.mjs`（`parseTierAction` / `createTierCommandHandler` / `installTierCommand`）+ `lib/tier-config.mjs`，接线在 `lib/index.js` 第 4b 步。

### 徽标同步（【变更 2026-11-27 档位 UI 同步】；【变更 2026-11-27 档位配置】改为只写档位绑定字段）

【变更 2026-11-27 档位配置】/tier 不再写徽标的「当前选择」（provider/model/effort 三键），改为把档位绑定写进本会话条目的 **tier\* 字段**（`deepProvider`/`deepModel`/`deepEffort`、`standardProvider`/…、`cheapProvider`/…）——徽标当前选择永远只属于用户在界面上的操作，命令只镜像档位配置：

| 动作 | 徽标侧效果 | 成功回执追加 |
|---|---|---|
| `/tier 深度 …`（绑定，选择器或直接指定同） | 本会话条目写入 `deepProvider`/`deepModel`/`deepEffort`（effort 缺省写空串哨兵）；当前选择三键与其余字段原样保留 | `；徽标绑定字段已同步` |
| `/tier 深度 继承` | 只删该档三键（其余档字段保留） | `；徽标绑定字段已清除` |
| `/tier 继承` | 九个 tier\* 字段全删（当前选择保留） | `；徽标绑定字段已清除` |
| `/tier`（查看） | 只读：从条目 tier\* 字段读回三档绑定显示 | （只读不写） |

实现：`lib/badge-sync.mjs` 的档位绑定字段四件套——`patchBadgeEntry`（字段级合并写：null = 删除该字段，既有字段与他会话原样保留）/ `syncTierBinding`（写 tier\* 三键）/ `clearTierBindingFields`（删 tier\* 三键，省略 = 全三档）/ `readTierBindings`（读回三档绑定；降级 → undefined）。旧三键空串哨兵 + `sessions` JSON 表的 ops 形状与 01 桥接逐字一致（`describe()` 取 `revision` 乐观并发；表满 64 条删最旧）。徽标同步失败**不改变命令成败**（绑定已写入 tier-config），回执追加 `；⚠ 徽标绑定同步失败（reason），界面可能仍显示旧绑定` 如实告知。徽标命名空间常量 `BADGE_NS` 引用 `services.mjs` 的 `UI_SELECTION_NS`（test-contract §C2.4 单一来源纪律）。旧 API `syncBadgeTier` / `clearBadgeTier` / `readBadgeSession` 保留（其它消费点仍在用），命令不再调用。测试：`test-badge-sync.mjs`（65 断言，§7 为字段四件套）+ `test-tier-command.mjs`（82 断言，含 `enabled:false` 用例）。

### 台账字段

`ledger.jsonl` 的 start 行新增可选 `tier` / `model` 字段（值域 `deep`/`standard`/`cheap`/`custom`/`null`；`model` = 确认路由的 model）。写入挂在既有 `subagent/start` 监听器内，不新增 `ctx.on`。向后兼容：旧格式行（无这两键）重放行为逐字不变（重放为 null）；脏值归 null，绝不透传；确认档位过 TTL 后 start 行 `tier`/`model` 为 null。委派后提示（`lib/notice.mjs`）在有确认档位时追加一句「本次档位：深度档（provider/model）」；无档位时文案与改造前逐字相同。

### 限制

- **徽标当前选择不受 /tier 影响**：【变更 2026-11-27 档位配置】/tier 只写条目的 tier\* 档位绑定字段，provider/model/effort（当前选择）只有用户在徽标界面上操作才会变——「命令替用户切当前模型」这件事在字段层面已不可能发生。
- **徽标同步是尽力而为**：settings 服务缺失 / 徽标命名空间未注册（01 未装）/ mutate 冲突或抛错 → 回执如实写「徽标同步失败（reason）」，tier-state 照常生效——注入按 tier-state 走，只有界面显示可能滞后。
- **档位绑定是会话级内存（TTL 2 小时）**：`tier-config` 是纯内存模块级 Map，宿主重启即清空，不跨重启、不落盘；读时过期即回收。（徽标宿主表里的 tier\* 字段会留存，但 `/tier 深度 继承` / `/tier 继承` 都会删除它们；绑定过期后确认卡回落纯缺省策略。）
- **启发式匹配规则**：无显式配置时按关键词正则匹配白名单路由——`deep` 优先 `/glm|pro|max|opus|sonnet|thinking|reason/i`，`cheap` 优先 `/flash|mini|fast|lite|haiku|small/i`，`standard` 优先「两条正则都不命中」的平衡项；多条命中取第一条；启发式无匹配且白名单恰好 1 条 → 用该条；否则 `no-match` 诚实失败。

## 会报告哪些问题

只报**真正会导致失败或容易误解**的情况：

| 报告项 | 触发条件 |
|---|---|
| 显式指定的路由不在白名单 | 传了 `provider`/`model` 且未命中 → 委派必然被拒 |
| 主代理路由不在白名单（继承时） | 继承本身可用，但模型若「多此一举」显式重述同一路由就会被拒 —— 最容易踩的坑 |
| `list_subagent_models` 未注册 | preset 未启用 `modelDiscovery`，模型无法查询可选路由 |
| `reasoning_effort` 未与 `provider`+`model` 同时给出 | `reasoning_effort` 必须与 `provider`+`model` 同时给出，否则官方会拒绝 |

**不报告**白名单条数少于 providers 总数（见上文）。

## 设计约束

1. **零运行时依赖**。插件目录经 `link:` 符号链接解析，看不到 profile 的 `node_modules`（`zod`、`@deepseek-ai/*` 均不可解析），因此不 import 任何包，只用 `node:crypto`。
2. **绝不阻断委派**。任何服务缺失都降级为提示文字，自检失败不影响正常委派。
   `tools/execute` 监听器的 `next()` **只在 try 之外调用一次** —— 早先写在 try 内时，
   下游抛错会被 catch 吞掉并导致二次 `next()`（子代理被执行两次）。
3. **解析规则严格复刻 DSH**。`parentRouteOf` 对应 `parentAgentOptionsForDelegation`；
   `resolveChildRoute` 对应 `requestedAgentOptions` + `resolveChildAgentOptions`，包含三个细节：
   - 层级顺序：父 → 调用方显式参数
     （实例的 `agentOptions` 层读不到 —— `tools.definitions()` 只暴露 ToolDefinition，
      不含工具实例 config，属已知局限，见「其他限制」）
   - effort 清除条件是「显式给了 provider/model 且未给 effort」，**不是**「路由变化」
   - `reasoning_effort` 单独出现也算显式请求（官方会拒绝该组合，插件不再注入掩盖它）
4. **白名单读取走投影共享**。用 `key: subagentModelSelectionPolicy` / `stateVersion: 1`
   注册投影，与 `dsh-tool-subagent` 引用计数共享同一单元。
   **只在 `apply` 注册一次**并由 `ctx.effect` 持有 —— 早先每次读取都 register/dispose，
   会让 refs 归零、每次调用都全量重折日志。读路径绝不注册：`readAllowedModels` 只等待
   `apply` 已发起的注册。若 `sessionProjections` 在插件 `apply` 时尚未就绪，白名单读取会
   降级为「本会话未记录策略」——读路径绝不补注册（那会在工具执行期改父级状态，违反只读
   声明）。正常情况下该服务在插件加载前已就绪。`apply` 的校验与官方
   `assertAllowedModelRoutes` 同级（拒绝空数组与字段缺失），避免先注册时用上宽松 schema。
5. **工具名动态识别**。任何以 `subagent` 开头的工具都算委派工具（覆盖 `subagent_glm`
   这类 `- insert:` 新增实例）；`subagent_fork` 除外（不支持模型选择）。
6. **自检工具不可被伪造**。`check_subagent_selection` 只从真实 settings namespace 读界面选择，
   不接受任何「调用方自报界面选择」的参数 —— 否则审计对象可以让它说假话。
7. **提示内容转义**。`</system-reminder>` 会被转义（大小写与尾随空白都覆盖），
   防止 provider/model 名称注入闭合标签。

## 记录体系与磁盘台账（P2 落地，进行中）

> 记录体系设计参考（`16-子代理记录体系/` 下的记录体系研究）：三层 ID 锚定（`turnId` → `callID` → `agentId`）+ 磁盘档案 + 事件流。本节是该体系在 02 插件内的落地口径 —— 让面板/续聊/复盘的数据来自「磁盘上的事实」，而不是依赖运行时单点。
>
> **状态：P2 工位进行中。** 本节写的是**设计口径**；落盘字段、目录名、读源阈值等**终值以 P2 完成后的实现为准**（届时以集成终跑复核）。P1（决策文案小修）与 P2 同时进行，面板显示条数会再变。

### 目录结构（磁盘档案）

派发 / 纪元事件落盘到 `~/.dsh/team-preflight/sessions/<id>/`（追加式 `epochs.jsonl` 纪元流 + `ledger.jsonl` 派发台账，`DSH_TP_HOME` 可重定向；只记事实、不含散文）：

```
~/.dsh/team-preflight/sessions/
└── <id>/                     # 派发唯一标识（agentId；与 childSessionId 一一对应）
    ├── epochs.jsonl           # 纪元流：confirm/decision/revoke 逐行追加
    └── ledger.jsonl           # 派发台账：subagent start/end 逐行追加
```

`epochs.jsonl` / `ledger.jsonl` 字段（P2 实测口径）：

| 字段 | 含义 |
|---|---|
| `agentId` | 子代理身份（UI 第三层锚点） |
| `childSessionId` | 该子代理的独立子会话 id（续聊 / 复盘用） |
| `createdAt` | 派发时刻（ISO，批次聚类依据） |
| `description` | 任务短描述（面板行主标签） |
| `model` | 实际使用的 provider / model |
| `status` | `running` / `completed` / `error` |

> 落盘是**事实源**：UI 卡片正文、续聊、断电恢复都从磁盘重建，不依赖运行时单点。

### DSH_TP_HOME（台账根可重定向）

台账根目录默认 `~/.dsh/team-preflight`，可用环境变量 **`DSH_TP_HOME`** 整体重定向（测试 / 部署指向临时目录，避免污染真实主目录）。这是既有 `DSH_SUBROUTE_HOME`（偏好全局层重定向）的同一先例延续：**凡是会写 `~/.dsh` 的落盘，都必须可重定向**，否则测试自身就会把数据写进真实用户目录。

### 启动恢复检查（【变更 2026-11-28】）：中止状态区分 + 未完成子代理段

用户发现两个问题：**a)** 被手动中止的子代理（`send_interrupt` → 宿主硬停 → `subagent/end` 带 `stopReason: 'aborted'`）在面板上显示「已结束」，与正常完成混淆；**b)** 新会话 / 宿主重启后，主模型没有统一的「上次未完成子代理」视角。

本次修复（`lib/gate.mjs` + `client.js` + `lib/tools.mjs` + `lib/services.mjs`）：

| 环节 | 行为 |
|---|---|
| 写侧（不变） | `send_interrupt` 照旧落 `kind:'interrupt'` 记账行（`targetKey='s:<childSessionId>'` 或 `'n:<name>'` + `agent` + `reason` + `at`） |
| 读侧 | `applyLedgerEvent` 认 `kind:'interrupt'`：按 `targetKey` 双形态 + `agent` 名兜底归属 run，置 `interruptAt`（`at` 缺失整行忽略）/ `interruptReason`；快照行增可选 `stopReason` / `interruptAt`（null 不挂键，旧格式行形状逐字不变） |
| 面板行 | `ledgerStatusOf` 透传两字段（脏值当没有）；`agentRowStateOf`：`ended+aborted+interruptAt` → **⏹（手动中止）** `tp-icon-aborted`（灰/橙警示色）、`ended+aborted` 无记账 → **⚠（意外中止）** `tp-icon-error`、其它 → 旧行为「（已结束）」逐字不变；行属性新增 `data-agent-stop-reason`（有值才设）供审计；`status` 值域不变（completed/error/ended/running） |
| 共享任务 | `taskHealthOf`：`ended+aborted` 按记账分型 `agent-aborted-manual`（⚠ 子代理已中止，任务未收工）/ `agent-aborted`（⚠ 子代理意外中止，任务未收工） |
| 自检 | `check_subagent_selection` 报告末尾新增**「未完成子代理」段**（判定唯一真相：新增导出 `gate.unfinishedAgentsOfSnapshot`——running / error / `ended`+`stopReason∈{aborted,error}`），逐行「名称：状态标签（stopReason=…）」+ 提示「⚠ 请先向用户确认是否继续/重新派发这些任务，再开始新的派发。」；**无未完成时本段整体缺席**（旧报告逐字不变） |
| 系统提示 | 基础段追加一句：每次新会话/宿主重启后开始第一项工作前，先调用 `check_subagent_selection`；若「未完成子代理」段非空，先向用户确认是否继续/重新派发这些任务，再开始新任务（提醒不是闸，不新增拦截） |

### 死亡语义（【变更 2026-11-28】，58 号报告 G1/T1/T2/S1）

未完成判定的 stopReason 集合由 `{aborted,error}` 扩为 `{aborted,error,max-tokens,refusal}`（未知 stopReason 不报，按普通收场）。「打到 token 上限」「已拒接」同样是**没把任务做完**的收场，恢复检查必须同样提醒。渲染面（`lib/tools.mjs` + `lib/services.mjs`）：

| 环节 | 行为 |
|---|---|
| 判定（G1） | `gate.unfinishedAgentsOfSnapshot`：`ended`+`max-tokens` / `ended`+`refusal` 进未完成清单；`completed` / 普通 `ended` / 未知 stopReason 不算（宁多报已知，不猜未知） |
| 状态标签（T1） | 报告行标签新增：`ended`+`max-tokens` → **达上限未完成**、`ended`+`refusal` → **已拒接**（既有 运行中/报错/手动中止/意外中止 标签零改动） |
| 陈旧注（T2） | `running` 行静默超 45 分钟（`tools.STALE_RUNNING_MS`，与 client.js 同一条 45min 口径）→ 行尾追加「（超 X 分钟无收场，疑似已死/lost）」；44min 不含、45min（含）起有注；`staleRunningNoteOf(row, now)` 纯函数 + 报告时钟注入接缝（`__setReportNow`/`__restoreReportNow`，生产恒为真实时钟） |
| 引导句（S1） | 系统提示扩一句：max-tokens（达上限未完成）→ 先问用户「续接（宿主/watchdog 职责）或重派」；refusal（已拒接）→ 先问用户「重派或改派」。仍纯提示、不拦截 |

### agent/error 捕获（v13：面板「报错」确切化）

宿主 dsh-agent 在某 step/turn 报错时 emit **`agent/error`** 事件（payload `{ agent, turn, step, error }`）。此前插件只记 `subagent/start` / `subagent/end` 的 `stopReason`——若 `agent/error` 之后没有 `subagent/end`（宿主重启 / 事件丢失），面板只能显示「疑似中断」，无法显示确切的「报错」。

现在（`lib/gate.mjs` v13）补上这条事实链：

| 环节 | 行为 |
|---|---|
| 写侧 | `subagent/start` 时登记反查表 `childRunBySession`（childSessionId → {parentKey, runId}，onEnd 清理、512 FIFO）；监听 `agent/error`，经反查定位所属派发，向发起方会话的 `ledger.jsonl` 追加一行 `{kind:'error', agentId, runId, at, message, sessionKey}`（`message` 取 error.message，截断 **200 字符**；取不到 → null）。反查不上（无 start / 已 end / 拿不到 childSessionId）→ 忽略不记。失败静默（try/catch），绝不影响宿主错误通道 |
| 读侧 | `applyLedgerEvent` 认 `kind:'error'`：按 runId（校验 agentId 防撞号）找 run，置 `errorAt=at`（缺失整行忽略，不臆造时刻）、`errorMessage`；**未收场**（`endedAt` 为 null）时置 `stopReason='error'`；**不设置 endedAt**——报错 ≠ 收场，run 是否结束仍只由 end 行决定；已收场 run 的迟到报错只补史（errorAt/errorMessage），不改收场判词。孤儿 error（start 缺失）忽略 |
| 快照 | 行增可选 `errorAt`（null 不挂键，旧 ledger 行快照形状逐字不变）；`status`：未收场但有报错事实 → `'error'`（原 `'running'`），收场分支不变 |
| 面板 | `client.js`：`ledgerStatusOf` 保留 `errorAt`（有限正数，脏值当没有）；`durationOf` 的 `errorAt`+`createdAt` 双有限 → 固定时长 `errorAt - createdAt`（**优先于 endedAt**——报错行没有 endedAt）；`agentRowStateOf` / `taskHealthOf` 对 `status==='error'` 接受 `endedAt` 与 `errorAt` 任一在场 → 行显示 **✕（报错）** `tp-icon-error`，共享任务行标注 ⚠ `agent-error`，不再落回「疑似中断」 |

纪律：`agent/error` 监听走既有 `listen()` 通道（dispose 统一摘除，不留幽灵监听器）；记账与闸 enablement 解耦（`enabled:false` 只关闸不关账）；`DSH_TP_HOME` 重定向同款；测试覆盖 `test-agent-error.mjs`（gate 侧端到端 + `applyLedgerEvent` 重建语义）与 `test-client.mjs` [18] 新增段（面板侧）。

### 三层读源：投影 > 磁盘 > localStorage

面板取数按优先级三层兜底，**投影断链时逐层下探**（根治「投影缺失 → 面板空白 / `MISSING`」）：

| 优先级 | 读源 | 何时命中 | 断链时行为 |
|---|---|---|---|
| 1 | **投影**（`sessionProjections` 实时） | 原宿主、投影服务就绪 | 服务缺失 / 未就绪 → 下探磁盘 |
| 2 | **磁盘台账**（`sessions/<id>/` 的 `epochs.jsonl` + `ledger.jsonl`） | 投影断链、宿主重启 / 刷新后 | 目录缺失 / 不可读 → 下探 localStorage |
| 3 | **localStorage**（客户端持久） | 旧宿主、前两层皆缺 | 无 → 显示空状态（不报错） |

三层都用 `turnId → callID → agentId` 串起来对账；面板「当前/最近派遣」从**台账 + `subagentCatalog` 双轨渲染**——磁盘台账提供重启后仍存在的历史事实，catalog 提供实时在跑状态。

> **与已知限制衔接**：`client.js` 与 `lib/*.mjs` 改动需完整重启 DSH（见下一节）；本节落盘钩子在 `lib/gate.mjs`，投影（如需）在 `lib/projection.mjs`。P2 终值以集成终跑为准。

## 已知限制

### 自动注入的路由不出现在 `tool/call` 日志里

这是本插件最重要的限制，使用前必须知道。

**机制**：DSH 在 `tools/execute` waterfall **之前**就写完了 `tool/call` 事件
（`dsh-tools/src/batch.ts` 的 `settlement.start()`）。而本插件注入
`provider` / `model` 发生在 waterfall 里，此时日志已经落盘。

**结果**：

| 位置 | 内容 |
|---|---|
| `tool/call` 事件 | 模型原始参数（**不含**注入的路由） |
| 实际执行 | 注入后的参数（含路由） |
| `tool/result` content | **含** `[team-preflight] delegated with <route>` |

**影响**：

- `fork` / `resume` / `replay` 重放出的历史里，`tool/call` 参数不含实际路由
- 会话日志不再是「唯一真相源」—— 真实路由只在 `tool/result` 的 content 里可追溯

**为什么不改 `tool/call`**：契约明确禁止。`dsh-tools/src/events.ts:22`：

> `next()` returns a normalized result; **wrappers may change only `exec.signal`**,
> while call identity remains immutable.

`contracts.ts:374` 给了理由：arguments are already logged and presented。

**补救（方案 C）**：本插件在 `post-execute` 把实际路由追加到 model-facing content，
该 content 随 `tool/result` 持久化，因此「实际用了哪个路由」在日志里可查。

**若你要求日志完全忠实**：不要用自动注入，改为在委派时显式传
`provider` / `model`（此时参数会正常进入 `tool/call`）。徽标菜单里的选择仍可用于
「记住上次选择」，只是不会自动生效。

### 面板批次聚类的 120s 阈值（设计边界）

进度面板按 `subagentCatalog.createdAt` 聚类：「当前/最近派遣」以**相邻派发间隔 > 120s（`BATCH_GAP_MS`）即切分为新批次**。由此有两条显式设计边界（**不是 bug**，由 `client.js` 头注释与边界测试 17-13/17-14/17-15 锁定）：

- **展示范围 = 「在跑段 ∪ 最新段」**：某批次只要有成员仍在运行，该段整体保留展示，因此「运行中的代理」不会被更晚的批次切出可视区；早拨的一批若已全部完成、且不是最新段，则不显示（这是「跨段保持」的另一种语义，本轮按用户「全部显示 + 滚动」的明确要求取舍，未做累计/合并）。

### 轮次累积语义（M8→M13 演进链）

面板「轮次」的边界最终落在**用户确认时刻（确认纪元）**这一确定性事实上，不再靠 `now - settledMs` 反推「宿主是否重启过」：M8 持久化轮边界 + 单调钳制、M9 `timingResetSuspected` 重置签名检测、M10 组合判据，是「猜 settledMs」路线的逐级加固；M11 转向确认纪元（`gate` 确认纪元 → `subagentRoundEpoch` 投影 → 客户端 `roundStartByEpoch`），M12 收口纪元投影引用稳定与回写方向，M13 把纪元写入从「同意并发」扩大到**任何卡上真实决策**。

**一句话总结**：**轮次 = 用户确认纪元；串行 / 不派发等非并发决策同样开新轮（清空旧轮），提问超时 / 用户未选择则不清空；无纪元会话按「lastEvent 时间链 → settledMs + M10 重置签名判据 → M8 持久边界单调钳制」逐层兜底 —— 连同确认纪元共四层。**「同意并发」只控制闸的放行，与「写纪元 / 开新轮」职责分离。

### 按派发批次显示与分段加固（【变更 2026-11-28】）

2026-11-28 实测：当前派遣把历史各批（deep-row-switch 到 stop-reason-resume）全部同框累积。本次一并落地四项显示治理（`client.js`）：

| 项 | 行为 |
|---|---|
| 按派发批次显示 | `displayBatchesOf` 新增 `options.mode='latestDispatch'`（ProgressPanel 调用传入）：展示范围收敛为「`batchesOf`（相邻 createdAt 间隔 >120s 切段）最后一个启动批 + 更早批次中仍真在跑的 agent（`settleFactOf` 判 running；stale 且摘要仍宣称活跃且非 staleRunningOf 才保留）」，按 entries 原序返回。**默认不传 mode 时旧行为逐字不变**；纪元（用户确认卡）在场时纪元优先 |
| orphan open 分段修复 | `segmentsOf` 对 open 事实统一经 `settleFactFromLedger(fact, now)` 判态：最新 run 起点已静默超 `STALE_RUNNING_MS` 的老 open（宿主重启丢 end 的孤儿）按 stale 收工（`settledAt`=历史最晚 end 或 run 起点），不再把后续 agent 全并进同一段；近期 open 仍 running、照旧 blocked。`options.now` 可注入（渲染端传渲染时刻） |
| errorAt 贯通 | `settleFactsOf` 从台账行解析 `errorAt`（有限正数，仅非空时挂键）；`mergeSettleFacts` 任一份有则保留（open/endedAt 合并语义不变）；`settleFactFromLedger` 首判 `fact.errorAt` → `{kind:'settled', settledAt:errorAt}`——报错即收场，不再阻断分段 |
| 任务窗口累计治理 | stale（上轮粘性）计划列表在渲染层过滤掉 completed（pending/paused/in_progress 保留），全部完成回落空状态行；fresh（本轮权威值）逐条照旧。**不改 `todosOf` 粘性缓存语义**（过滤只在显示层） |

### 其他限制

- **`modelSelection` 靠 schema 探测，不是直接读 config**。`tools.definitions()` 只暴露
  `ToolDefinition`（name/description/parameters），**不含工具实例的 config**，
  因此读不到 `modelSelection` 字段本身。
  当前实现改为读该实例的 `parameters.properties`：只有同时含 `provider` 与 `model`
  才注入。这条判断的依据是官方源码——`dsh-tool-subagent/src/index.ts:246`：

  ```js
  ...modelSelectionEnabled ? {
    provider: { ... }, model: { ... }, reasoning_effort: { ... },
  } : {}
  ```

  即 `modelSelection` 关闭时 schema **不含**这三个字段。
  探测不到时**保守不注入**（宁可少一次自动生效，也不把委派打挂）。
  探测失败的具体原因只写 `diagnose`，不阻断委派。
- **`snapshot` 形式不取代旧消息**。`form: 'snapshot'` 的「新代旧」语义只对
  `source.kind === 'runtime-context'` 生效（`dsh-agent-loop/src/runtime-context.ts` 的 `isOwned`）。
  本插件的 `source.kind` 是 `team-preflight`，因此发出的消息**永远不会被 supersede**。
  真实行为是「文案相同则跳过」（由进程内去重表保证），文案变化时追加一条新消息。
- **去重表是进程内状态**。重启后清空，会多发一条提示（无害）。
  A/B/A 振荡时每轮都会追加。

## 自测（开发态）

> **测试脚本不在发布包**：1.1.0 起仓库不再跟踪 `test/` 与 `scripts/`，发布 manifest 也没有任何 `test:*` scripts（`npm test` / `npm run test:*` 不是有效入口）。开发时从 `历史归档-测试脚本-*.zip` 恢复 `test/`、`scripts/` 后直接 `node test/<套件>.mjs` 运行；测试一律把 `DSH_TP_HOME` 指向 `mktemp -d`，绝不写真实 `~/.dsh`。

常规套件 21 个（02 的 19 + 徽标 2），另有 `scripts/effect-probe.mjs`（effect 计数三档 6/5/10）与 `test-mutation.mjs`（36 个变异锚点；`--check-anchors` 只校验锚点）。历史抽取脚本 `scripts/extract-host-runtime.mjs` 已删除（测试 0 消费方；W6 工程类清理）。

路由可服务性预检由官方 `preflightChildLlmRoute` 负责，插件不再自带预检模块。

> **数字口径（W7-007）**：本 README 的数字全部来自 `node scripts/test-counts.mjs` 的实跑输出（每个套件独立 `mktemp` HOME，不写真实 `~/.dsh`），不再手写基线。最近一次实跑（2026-12-01 1.1.0，node v24.21.0）：

| 套件 | 通过 | 失败 |
|---|---:|---:|
| `test.mjs` | 1832 | 0 |
| `test-client.mjs` | 1563 | 0 |
| `test-badge-client.mjs`（徽标，原 01） | 474 | 0 |
| `test-badge-integration.mjs`（徽标 Host，原 01） | 86 | 0 |
| `test-integration.mjs` | 388 | 0 |
| `test-functional.mjs` | 21（旅程） | 0 |
| `test-contract.mjs` | 34 | 0 |
| `test-late-service.mjs` | 12 | 0 |
| `test-notice-cap.mjs` | 19 | 0 |
| `test-agent-error.mjs` | 46 | 0 |
| `test-badge-sync.mjs` | 65 | 0 |
| `test-concurrency-count.mjs` | 87 | 0 |
| `test-plan-gate.mjs` | 131 | 0 |
| `test-resume.mjs` | 56 | 0 |
| `test-tier-card.mjs` | 61 | 0 |
| `test-tier-command.mjs` | 82 | 0 |
| `test-tier-config.mjs` | 45 | 0 |
| `test-tier-inject.mjs` | 39 | 0 |
| `test-tier-ledger.mjs` | 57 | 0 |
| `test-tier-policy.mjs` | 57 | 0 |
| `test-command-dispatch.mjs`（/dispatch） | 41 | 0 |
| **包内 21 套件合计** | **5196** | **0** |
| 01 参照源 `test-client` / `test-integration`（兄弟目录存在时跑） | 474 / 86 | 0 |> 计数会随版本增删用例漂移；引用前请重跑开发态 `scripts/test-counts.mjs`。

### 单元测试覆盖

> **组号只是代表性索引，不是全量清单。** 权威的分组与断言数一律以开发态 `test/test.mjs` 的实际输出为准（当前含 [1]–[69] 区块；W7-016 已把重复节号改为唯一后缀：[25b]/[26b]/[41b]，[65]/[66] 按物理顺序重排）；本表不为覆盖完整性背书，条数以开发态 `scripts/test-counts.mjs` 为准。

| 组 | 内容 |
|---|---|
| 1–6 | 路由解析（继承/显式/effort 清除）、便携白名单不误报、白名单外预警、无策略降级、服务全缺失降级 |
| 7 | snapshot 形式注入、内容去重、非委派工具不注入 |
| 8 | `resolveEffectiveRoute` 五种输入组合 |
| 9 | 三处输出一致性（注入 / 提示 / 自检交叉比对） |
| 10 | 安全边界（`subagent_fork` 不注入） |
| 11 | `next()` 只调用一次（含下游抛错场景） |
| 12 | 动态识别委派工具名（`subagent_glm` 等变体） |
| 13 | 失败委派不发提示 |
| 14 | effort 清除按「显式请求」判定 |
| 15 | `reasoning_effort` 单独出现也算显式 |
| 16 | 方案 C：实际路由写入 `tool/result` content |
| 17 | 回归：第二次委派仍必须有路由标记 |
| 18 | 回归：未开 `modelSelection` 的实例不注入 |
| 19 | **并发建议工具**：四维评分、决策顺序、区间/分批/效率、边界条件、中英文覆盖 |
| 34 | **确认卡「依据」段**：四维摘要 + ≤3 条理由进卡片，且与完整报告的「理由：」段逐字一致 |
| 34b | **进度可见性**：parallel 且 concurrency>1 时报告含 5 行「进度可见性（必须做）」块；块恰好出现 1 次、只在正确条件下出现、出现时必须 5 行齐全 |
| — | 路由可服务性预检**由官方 `preflightChildLlmRoute` 负责**（插件不再自带预检模块；原 §35 真宿主用例与集成测试 §17 已随该模块删除） |
| 36 | **并发确认闸**（round-7 生命周期语义 + round-11 真实时序）：串行永不拦、同批并发未确认必拦（**含工具体 emit 前 await 深度的真实竞态**，见 [36] 新增 15 条）、逐条重发不能绕过、已确认放行、非委派工具不拦、无 session 标识放行、`enabled:false` 关闭、多 session 隔离、`ask:false` **不**解锁、卸载清理已接线、**回滚只回收本次调用的 run（owner 归属，兄弟 run 不被误删，见 [37] 新增 8 条）** |
| 37 | **进度面板硬闸**（round-8）：单路派发放行（防误伤）、真并发且本轮无 `todo_write` 必拦、已写 todo 放行、`turn/start` 重置状态、非委派工具不拦、`enabled:false` 关闭、多 session 隔离、缺 todo 时注入提醒、卸载清理已接线 |
| 3b | **plan-first 并发闸**（`test-plan-gate.mjs` 419 断言）：意图记录/覆盖/过期/重置、计划路数解析（中文多式/英文/无/非正数 / 串行语义优先）、`approved === true` 才写批准（取消/报错/未知形状一律不写、作废旧批准）、**无显式路数时按计划结构推断（多阶段取最大、不累加），推断不出或推断为 1 时按 1 路保守执行、不授权（推荐值只提示，NEW-1）**、批准读后即焚、exit_plan_mode 提交后 next 恰一次、显式或结构推断 ≥2 路经 `markConcurrencyConfirmed` 解锁、串行计划只降不升收紧、disposer 摘除监听器、commands 优先 + `planSeedLineOf` 种子文本（原任务/并发建议/依据/结尾句、占位、oneLine、2000 码点截断、代理对安全）、planMode 降为 legacy 兜底 |

### 集成测试覆盖（单元测试抓不到的场景）

| 组 | 内容 |
|---|---|
| 1–2 | 投影 `wire` 契约（复现「全部会话历史加载失败」事故） |
| 3–4 | 源码断言：preflight 无 wire、badge wire 三字段齐备 |
| 5–7 | badge 的 wire 能通过 restore/checkpoint；fold 循环语义 |
| 8 | 真实缓存兼容性（扫描本机投影缓存目录；目录缺失则跳过并记 `not-run`，不硬编码文件数） |
| 9 | 三者同时注册投影（两插件 + 官方，**两种注册顺序**） |
| 10 | `client.js` 的 `ctx.X` 直接访问扫描 |
| 11 | `lib/` 下**全部源文件**的 `ctx.X` 直接访问扫描（源文件数由测试断言精确核对，不在此写死） |
| 12 | 设置桥接定时器竞态回归（私有 timer / 过期检测 / 卸载清理） |
| 13 | **并发委派：同 session 多路并发不串** |
| 14 | **阶段 2 结构护栏**：`lib/` 文件集合精确、正则回删已消失、verdict / facts 无散文、事实码全覆盖、渲染层纯净、`index.js` 不再自带渲染、INV-2 / INV-3、未知 code 兜底 |
| 15 | 功能测试（真实 Cordis 形状的端到端旅程） |

## 安装位置

- 插件本体：`~/.dsh/plugins/dsh-subagent-dispatch-control/`（单包；原 02 的 `dsh-team-preflight/` 目录不再需要）
- profile 依赖：`~/.dsh/profiles/desktop/package.json` 的 `dependencies`
- profile 挂载：profile 目录（`~/.dsh/profiles/desktop/`）的 patch 层 `insert:` 段；合并包只插**一个**条目，`id` 必须写 `subagent-route-badge`（settings namespace = 条目 id）、`name` 写 `dsh-subagent-dispatch-control`
- lockfile：`pnpm install --lockfile-only` 自动更新

改动前备份：`*.bak-preflight-<timestamp>`
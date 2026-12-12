# 工位A 审计报告：本地 dsh-subagent-dispatch-control

> 审计对象：`D:/桌面/github上传/dsh-subagent-dispatch-control`（本地 HEAD，单包 v1.1.1）
> 审计方式：只读（ops_glob / ops_grep / ops_read_files），未运行测试、未变异、未改任何源码。
> 写入面：仅本报告 `reports/audit-vs-ayowait-local.md`。
> 日期口径：源码注释与 TODO 显示活跃开发到 2026-12-09；本报告为结构审计，不做运行时取证。
> 诚实声明：任务书说 lib/ 有 31 个 .mjs/.js 模块；实测 `lib/**/*` glob 为 **30 个文件**（29 个 .mjs + index.js），不含 vendor。下文按 30 个模块分组。

---

## 1. 项目速览

| 项 | 值 | 证据 |
|---|---|---|
| 包名 / 版本 | `dsh-subagent-dispatch-control` @ **1.1.1**（内部 changelog 已有 1.1.4-dev，待发 1.2.0） | package.json:3；TODO.md:11 |
| 定位 | DSH 子代理派发的**决策 + 控制**平面：派不派、派几路、用谁、怎么拆；不越界、可观测、可终止、可追溯。**不新增子代理运行时** | README.md:16 |
| 来源 | 合并自 01-route-badge v1.3.1 + 02-team-preflight v1.4.3，单包交付 | package.json:4 |
| 宿主 / Node | DSH `>=0.2.2-0 <0.3.0`；Node `>=24.9.0`；platform web | package.json:36-38, 62 |
| capabilities | `tools:register`、`system-prompt:write`；labels `prompt-modification` | package.json:54-59 |
| loader 条目 id | **必须保持 `subagent-route-badge`**（settings namespace 兼容 01 既有数据） | cordis.patch.yml:11；package.json 注释 |
| 安装 | npm：`dsh plugin --profile desktop add dsh-subagent-dispatch-control`；或手动 link 进 profile + cordis.patch.yml insert | README.md:69-95 |
| 导出 | `./lib/index.js`（主）、`./client.js`（浏览器半）、locale、icon | package.json:8-14 |
| UI 槽位 | 会话头部 `conversation.session.header.actions`：官方按钮 order 10 / 徽标 **11** / 面板 **12** | client.js:19-22, 10333-10334 |
| 运行时依赖 | 无 dependencies；仅 optional peer `@deepseek-ai/dsh`；vendor 内置 schemastery 3.19.0 | package.json:40-47；lib/index.js:19 |

一句话：这是一个**重管控**插件——把官方「能把任务派出去」补成「先评分、再计划、批准后才派、派了能看、能停、能查账」。

---

## 2. 结构图：lib 模块按职责分组

### 2.1 模块清单与体量（lib/ 共 30 个文件）

超大文件（必须点名）：

| 文件 | 大小 | 行数 | 职责 |
|---|---:|---:|---|
| **lib/tools.mjs** | **224,598 B** | **3,587** | 三个 ToolDefinition + 确认卡 + 并发偏好持久化 + send_interrupt 执行体 |
| **lib/concurrency.mjs** | **123,215 B** | **2,595** | 四维评分器 + 推理计划 + 决策 facts |
| **lib/notice.mjs** | **112,775 B** | **2,241** | 委派后提示 / snapshot 构造 / tool-result 归因 / 台账写侧混杂 |
| client.js（仓库根） | **607,883 B** | **10,598** | 浏览器半单 bundle：徽标区 + 面板区两个 section 原样包住 |
| lib/todo-gate.mjs | 83,328 B | 1,672 | 进度面板硬闸 |
| lib/dispatch-gate.mjs | 62,302 B | 1,165 | 派发硬闸 |
| lib/gate.mjs | 56,790 B | 891 | 并发确认闸（工厂 + 装配 + 逃生阀） |
| lib/ledger.mjs | 51,550 B | 948 | epochs.jsonl / ledger.jsonl 磁盘读写 |
| lib/projection.mjs | 49,255 B | 978 | 白名单投影 + 进度投影注册 |

### 2.2 分组与依赖方向

```
                        ┌──────────────────────────────┐
                        │  入口装配  lib/index.js       │  name=subagent-route-badge
                        │  apply = 读面 + 闸面 + 徽标   │  inject: ['tools']
                        └──────┬───────────────┬───────┘
              installReadSurfaces│             │installGates
        ┌────────────────────────┼─────────────┼──────────────────────┐
        ▼                        ▼             ▼                      ▼
┌───────────────┐   ┌────────────────────────────────────┐   ┌──────────────┐
│ 决策层         │   │ 工具面 / 命令面                      │   │ 闸门 / 控制层 │
│ concurrency   │◄──│ tools.mjs（三工具，224KB 巨石）      │──►│ gate.mjs     │
│ workflow-plan │   │ dispatch-command.mjs  /dispatch    │   │ plan-gate    │
│ report        │   │ command.mjs           /tier        │   │ todo-gate    │
│ messages      │   │ inject.mjs            参数注入      │   │ dispatch-gate│
│ route         │   │ services.mjs          ctx 读取     │   │ run-registry │
│ tier-policy   │   └───────────────┬────────────────────┘   │ interrupt    │
│ tier-state    │                   │                        │ stuck        │
│ tier-config   │                   ▼                        │ completion   │
│ plan-gate     │   ┌────────────────────────────────────┐   └──────┬───────┘
└───────┬───────┘   │ 台账 / 持久化 / 提示                 │          │
        │           │ ledger.mjs    epochs/ledger.jsonl   │◄─────────┘
        │           │ facts-store.mjs 底层事实读取（W4-27）│
        │           │ lifecycle.mjs  数据清理 D1-D6        │
        │           │ notice.mjs    提示/快照/写盘（112KB）│
        │           └────────────────────────────────────┘
        ▼
┌───────────────┐   ┌────────────────────────────────────┐
│ UI Host 半     │   │ 投影 / 徽标同步                      │
│ badge-policy  │   │ projection.mjs  白名单+进度投影      │
│ badge-sync    │   │ （client.js 是浏览器半，607KB）      │
└───────────────┘   └────────────────────────────────────┘
```

依赖方向总原则（头注释自述 + import 实测）：

- **单向为主**：决策层（concurrency/route/tier-policy）不反向依赖工具与闸；`messages.mjs` 零 import；`report.mjs → messages + concurrency` 单向。
- **W4-27 分层修正**：新建 `facts-store.mjs` 作为最底层（只依赖 ledger），把旧的 `projection → gate`、`command → tools` 两条倒置边翻转（facts-store.mjs:1-14）。
- **三闸共用 `run-registry.mjs`**：gate / todo-gate / dispatch-gate 不再各抄一份「本轮在跑 run + 在途占位 + 轮次」（run-registry.mjs:1-17）。
- **已知反向边残留**：`tools.mjs → inject.mjs`（routeInstanceProbe，注释声明 inject 不回 import tools，静态图无环）；`dispatch-command.mjs → tools.mjs`（复用种子行/树渲染，入口层仍依赖工具巨石）；`notice.mjs → stuck.mjs`（单向）。
- **动态 import**：`notice.mjs:28` 对 `tier-state.mjs` 顶层 `await import` + try/catch（防御性加载，DSC-10 曾被检查器 WARN，CONFORMANCE 坑 3 已改静态 import 的是 schemastery，不是这里）。

### 2.3 各组职责一句话

| 组 | 模块 | 职责 |
|---|---|---|
| 入口装配 | index.js | name/Config/inject/apply；读面 + 闸面两段装配；effect 计数契约 6/9/5 |
| 决策层 | concurrency / workflow-plan / report / messages / route / tier-policy / tier-state / tier-config / plan-gate | 四维评分、计划结构解析、facts 渲染、路由解析、档位绑定、计划批准记录 |
| 工具面 | tools / dispatch-command / command / inject / services | 三个工具、两条会话命令、委派参数注入、可选服务读取 |
| 闸门/控制 | gate / gate-state / todo-gate / dispatch-gate / run-registry / interrupt / stuck / completion | 并发确认、进度面板、共享任务、中断阀门、卡死看门狗、完成提醒 |
| 台账 | ledger / facts-store / lifecycle / notice（写侧） | jsonl 追加、纪元、目录清理、委派后提示与快照 |
| UI Host 半 | badge-policy / badge-sync / projection | settings 会话表、档位绑定镜像、投影注册 |
| 浏览器半 | client.js | 徽标 order 11 + 面板 order 12，两个 section 函数作用域隔离 |

---

## 3. 工具面与闸门

### 3.1 三个工具（lib/tools.mjs registerTools:3580-3586）

| 工具 | 定义行 | 作用 | 并发安全 |
|---|---|---|---|
| `check_subagent_selection` | tools.mjs:1101 | 只读自检：Team 是否开、主代理路由、界面选择、本次将用什么、白名单、未完成子代理段 | 是 |
| `suggest_concurrency` | tools.mjs:1503 | 四维评分 → 确认卡（用户答复解锁并发）→ plan-first 引导 | 提问时否（ask:true） |
| `send_interrupt` | tools.mjs:3403 | 手动叫停一个子代理（名字或会话 id） | 是 |

`registerTools` 顺序固定：check → suggest → interrupt（tools.mjs:3580-3586），注释明说「既有两工具的顺序与索引不变」——测试对 registeredTools[0]/[1] 有断言。

### 3.2 两条会话命令

| 命令 | 模块 | 语义 |
|---|---|---|
| `/dispatch <任务>`（别名 /parallel、/team、/cc） | dispatch-command.mjs:1-24 | 评分 → 种子行 → `commands.execute('/plan …')` 进官方计划模式。**绝不写并发确认、绝不切模型**；授权只发生在 exit_plan_mode 批准后（plan-gate 落账） |
| `/tier` | command.mjs:1-29 | 编辑深度/标准/快速三档各自绑定的模型；**不切当前会话模型**；写 tier-config（内存）+ badge-sync 镜像字段 |

### 3.3 三道硬闸（index.js installGates:237-361）

| 闸 | 模块 | 拦什么 | 放行条件 | 逃生阀（fail-open） |
|---|---|---|---|---|
| 并发确认闸 | gate.mjs + gate-state.mjs | 同轮第 2 路起，未确认并发 → 拦 | 用户确认卡答复 / 计划批准 ≥2 路 markConcurrencyConfirmed | enabled:false；拿不到 agent.session.id 放行并 warn 一次；sanityCap 32；staleRunMs 30min；turn/start 出清上一轮 |
| 进度闸 | todo-gate.mjs | 真并发但本轮没建像样 todo → 拦 | ≥2 条且 ≥1 条 in_progress 的 todo_write | 与 gate 共读 confirmed 状态；服务缺失放行 |
| 派发闸 | dispatch-gate.mjs | 第 2 路起无可领取共享任务 → 拦 | 单路放行；有 unclaimed 则 reserve 最小 id 放行并在回执附「已占用 task-XXX」 | agentTeams 不可用/listTasks 抛错放行；sanityCap；staleRunMs；派发抛错释放 reserve |

三闸判定顺序（dispatch-gate.mjs:19-35）：enabled → 单路? → 服务可用? → 可领取? → reserve → 放行回执。

**计划闸**（plan-gate.mjs，严格说是「授权来源」而非第四道独立拦截）：监听 `exit_plan_mode`，只有宿主返回 `approved === true` 才写批准；路数解析**显式优先**（含中文数字），无显式时按计划结构「并发阶段 DAG 源节点数」推断（取最大不累加，链式 A→B→C 推断 1 不授权）；推荐路数**绝不参与授权**（plan-gate.mjs:20-34）。

### 3.4 send_interrupt 三通道（tools.mjs:3401-3563 + interrupt.mjs）

时序：**先硬停再消息**（消息可能失败，硬停已生效；反序则「消息说停了、实际还在跑」，tools.mjs:3472）。

| 通道 | 实现 | 失败时 |
|---|---|---|
| ① 宿主硬中断 | `subagents.interrupt(targetSessionId, { kind:'user', parentSessionId })` | 无 API / 解析不出会话 id → 不调用，回执写明原因（「宿主没有 subagents.interrupt」/「解析不出目标会话 id」） |
| ② 中断标志 | `setInterruptFlag`（唯一状态源在 gate.mjs/interrupt.mjs，tools 只写不持第二份） | Issue#5 收紧：解析不出目标**不写全局名字标志**（防误停其它父会话同名子代理），直接结束并逐通道报「已不写入标志」 |
| ③ 消息 | `subagents.sendMessage` 投递「lead 已请求停止：请立即收尾」 | 服务缺 sendMessage / 无会话 id 不盲发 / 投递抛错 → 如实写未投递原因 |

回执只陈述可验证事实（tools.mjs:3549-3563）：硬中断是否调用、标志是否写入、消息是否投递、执行代对账（换轮失效 + TTL 10 分钟 + 收尾自动清）、记账进 ledger.jsonl kind:interrupt、reason 超长截断提示、长工具调用期间软通道可能延迟 1-2 分钟。

**已知口径冲突**：插件文案要求「终止=complete」，AGENTS.md §四 已改两态（暂停=保持 in_progress 便于续接；终止=complete），K6 待裁决未同批改文案（AGENTS.md:114-118；TODO.md:37）。

### 3.5 其它控制面

- **参数注入**（inject.mjs）：只对「schema 同时含 provider+model」的委派实例注入；`subagent_fork` 按名排除；探测不到**保守不注入**（宁可少生效不把委派打挂，inject.mjs:29-36）。
- **注入优先级**（TIER-ROUTING.md:70-80）：显式参数 > 确认档位 > 徽标界面选择 > 继承父路由。
- **并发限流**：同时运行数受计划路数约束（README.md:29）。
- **卡死看门狗**（stuck.mjs）：按「无进展时长」而非墙钟；B2 后注入父会话下一次工具执行；存活信号两态判死（TODO.md:21）。
- **完成提醒**（completion.mjs）：官方 todo 不会因 subagent/end 自动回写，只能提醒主 agent 自己调 todo_write。
- **台账**（ledger.mjs）：`DSH_TP_HOME` 重定向；空白/相对路径**整体禁用落盘**（不静默写真实 ~）；测试进程 argv 命中 test*.mjs 时禁用（ledger.mjs:20-36）。
- **偏好两层**（tools.mjs:71-239）：`~/.dsh/subroute.json` 全局只读 + `<workspace>/.dsh/subroute.json` 写入；写侧拒主目录/盘符根/主目录祖先（A-07 护栏）；偏好只省「重复点选」不省「被问到」。

---

## 4. 优点（≥5 条，附文件/行级证据）

1. **闸的演化史写在头注释里，逃生阀方向统一 fail-open。**
   gate.mjs:1-50 逐版记录 v1 在途计数被逐条重发绕过、v2 时间窗误伤串行、v3 孤儿 start 永久锁死、v4 起 runId 幂等 + 轮次出清 + 三层兜底「只会少拦，绝不永久锁死」。dispatch-gate.mjs:43-50 与 todo-gate.mjs:23-60 同构对齐。这是把「审计打回」变成防回退资产的少见写法。

2. **send_interrupt 的 Issue#5 收紧是真实安全修，不是文案修。**
   tools.mjs:3391-3396、3453-3524：解析不出目标会话时不写标志、不盲发消息、回执逐通道报「已不写入标志」；旧实现退回 `n:<name>` 全局键会让其它父会话同名子代理被误停。硬停先行、消息后行的时序理由也写清（tools.mjs:3468-3474）。

3. **授权语义克制：推荐值不冒充授权，结构推断宁保守。**
   plan-gate.mjs:20-34：只有 `approved === true` 才写批准；显式路数优先；无显式按 DAG 源节点数推断且「授权不得超出实际并发度」；推断不出按 1 路且**不授权**；planIntents 推荐路数只进提示文案。`/dispatch` 命令本身绝不写确认（dispatch-command.mjs:16-18）。

4. **可选服务降级纪律贯彻到每一条读取路径。**
   index.js:100 只必需 inject `['tools']`；其余 sessionProjections/agentTeams/llm/commands/configForms 一律 `ctx.get?.()` + try/catch。CONFORMANCE.md 坑 1 记录了直接访问 `ctx.configForms` 让整个 client 不加载的根因（Cordis Proxy get 陷阱同步抛错），并以 test-integration §10 源码扫描做防护。

5. **三闸共用 run-registry，消灭「gate 放行第 1 路、另一闸拦第 2 路」的同轮矛盾。**
   run-registry.mjs:1-17：runKey 三级前缀、beginCall/endCall 占位、TTL、turn/start 出清只实现一次；参数化差异（turnMode gen/turn、容量上限）逐项保留历史语义。

6. **台账卫生设计超出同类插件。**
   ledger.mjs:20-36：`DSH_TP_HOME` 必须 trim 后非空**且绝对路径**才采纳，否则整体禁用（宁可磁盘层不生效也不误写真实 home）；测试进程 argv 命中 test*.mjs 直接禁用——纵深防御，套件漏配重定向也绝不写真实 `~/.dsh`。

7. **文档诚实标注证据边界，不冒充认证。**
   CONFORMANCE.md:8-10「本报告不是认证、安全审计或市场准入」「not-run 不是 pass」；:33-37 FLOW not-run / BOOST not-measured；SECURITY-NOTES.md:5-8 反复声明不是安全审计；FLOW-COVERAGE.md:23-26 把 fixture/static/not-run 全部判为「不能算 FLOW pass」。这种「不把 static 当 pass」的写法在同类项目里罕见。

8. **测试面真实庞大且双口径自纠错。**
   28 个套件；TEST-PLAN.md 第十一章：check 6136 / 静态断言 1756（两列不同源不可相加）；变异锚 137（TODO.md:35，TEST-PLAN §11.3 记 127 是 A 批口径，B 批 B5 又入组到 137）；上一批「gap 616」被本章 11.2 明确勘误为口径混用。测试断言只增不减 + 每修法配变异锚是 AGENTS.md §五 的硬纪律。

9. **UI 不独占官方槽位，合并方式克制。**
   client.js:9-22：两个 section 函数把 01/02 factory 体原样包住，「一个符号都不改名」，避免 ~200 个顶层名冲突；徽标 order 11 / 面板 order 12 与官方按钮 order 10 并排；一侧 apply 失败不影响另一侧（client.js:10586-10587）。

10. **偏好写侧护栏（A-07）修的是「默认行为变成污染」而不是把功能摘掉。**
    tools.mjs:142-196：以主目录为工作区的用户每次确认都会写 `~/.dsh/subroute.json`，旧实现把「边缘误操作」变成「默认行为」。修法是拒写主目录/盘符根/主目录祖先，允许 `~/repo/foo`，用 path.relative 防前缀误匹配——判断力在线。

---

## 5. 缺点 / 风险（≥5 条）

1. **巨石文件：tools.mjs 224KB / concurrency.mjs 123KB / notice.mjs 112KB / client.js 607KB。**
   tools.mjs 3,587 行同时装三个工具、确认卡拼装、两层偏好 JSON 读写、send_interrupt 执行体、计划契约句常量；concurrency.mjs 2,595 行把关键词表、评分、推理计划、中文散文（bottleneckBrief 等 L2 渲染）混在一起——messages.mjs:4-8 自己承认「决策层不是零文案」；notice.mjs 2,241 行把「委派后提示」和 `node:fs` 写盘（notice.mjs:8-9 mkdir/rename/write）混装。client.js 10,598 行是两个原插件 factory 体原样迁入，面板逻辑在 3,697 行之后直到 10,598。SPLIT-PLAN.md 是 2026-11-19 的 4 文件时代方案，现行 30 文件早已超出其 13 文件目标，且 tools/concurrency/notice 三个巨石没有被再拆的排期落点（TODO 遗留技术项未列拆分）。**后果**：变更面大、评审难、变异锚集中在少数文件（M121-M124 都打 notice.mjs）。

2. **FLOW / BOOST 仍 not-run / not-measured；CONFORMANCE 只覆盖旧双包。**
   CONFORMANCE.md:23-37 的检查对象还是 `@local/dsh-subagent-route-badge` 与 `dsh-team-preflight` 两个插件，不是合并后的单包；FLOW-COVERAGE.md 头注自认是 2026-11-19 `dsh-team-preflight@1.1.0` 快照；BOOST-EVIDENCE.md 同为 1.1.0 快照且 §12 才勘误到 1.4.0。合并包（1.1.1，2026-11-29 起）没有重跑 ENTRY/FLOW/BOOST 的证据落盘。按项目自己的证据纪律（CONFORMANCE.md:205-214），这四项只能记「未采集，不能写成通过」。

3. **写域只是 advisory 声明，不是锁。**
   AGENTS.md:61-64 明说「每路写域互斥是声明纪律，不是锁：任务板 write_scopes 是宿主 advisory 提醒（声明而非运行时事实，前缀相交不等于冲突），宿主不硬拦」。dispatch-gate.mjs:609 的拦截文案只要求「调用 team_task_create 建立任务（subject + description + write_scopes，写范围互不重叠）」——闸保证的是「有任务可领」，不校验 write_scopes 是否真互斥。notice.mjs:1224-1225 更把 writeScopes 用于「lead 亲做白名单」的近似判定，自己标注「是 worker 的声明而不是运行时事实」。K4「写域越界提醒」仍在待裁决（TODO.md:36）。**后果**：并发写同一文件仍可能互相覆盖，跨路越界只能靠终审复核文件清单。

4. **SECURITY-NOTES.md 已经过期且与当前 lib 相反。**
   SECURITY-NOTES.md:1-8 自称 2026-11-19 快照、被测对象 `dsh-team-preflight@1.4.0`；:66 断言「lib/ 无 node:fs import」「写文件 未发现」。实测当前 lib 至少 5 个文件 import node:fs 并写盘：gate.mjs:227、ledger.mjs:9（appendFileSync 等 11 个符号）、lifecycle.mjs:8（含 rmSync）、notice.mjs:8-9（writeFileSync/renameSync）、tools.mjs:95（偏好 JSON 写入）。台账写 `~/.dsh` 下 jsonl、偏好写 `.dsh/subroute.json`、notice 有 rename（疑似原子替换）。**该文档不能再被当作当前发布物的安全自查引用**；client.js（607KB 浏览器半）依旧未被逐条扫描（SECURITY-NOTES.md:60 自己承认）。

5. **闸的逃生阀同时是漏拦面；「尽力而为」被 AGENTS.md 明文接受。**
   AGENTS.md:59-60：「闸是尽力而为——拿不到 agent.session.id 时放行并 warn 一次（逃生阀），授权纪律仍靠自觉，不得把『闸没拦』当授权。」dispatch-gate 服务不可用放行、staleRunMs 30 分钟孤儿回收、sanityCap 32 降级放行——方向都是 fail-open。对「可终止、可控」的产品叙事而言，这是必要安全阀；对「硬闸」的宣传口径（README.md:24、50）则是打折的：**硬闸只在宿主事件齐全时才硬**。

6. **send_interrupt 软通道对长工具调用无效；两态文案未对齐。**
   tools.mjs:3560-3562 自己提示：硬停未生效时子代理正在跑长工具调用，要等该调用返回后的下一次分派才看到提示，可能延迟 1-2 分钟。AGENTS.md:114-118 已改「暂停=任务保持 in_progress / 终止=complete」，插件 description 与消息文案仍写「终止=complete」单态（tools.mjs:3411、3531-3532）。K6 排队未裁决（TODO.md:37）。**后果**：模型按插件文案把「暂停」误 complete，续接现场被拆掉。

7. **计划结构解析器带 10 项 P3 缺陷 + 2 项 A2b 新引入。**
   TODO.md:30-31：「effort 为空的三段式不告警、括号未闭合子项归属错、中文数字阶段行静默丢子项、混合写法丢节点、同阶段互指无环检测、重复边不去重……」；A2b：F6b 阶段护栏误伤「第X阶段 + 空白 + 路数」（fail-closed 丢路数）、F6a「并发」子串启发把「并发问题排查」当并发意图（fail-open 授权 2 路）。这些都在授权链上（plan-gate → markConcurrencyConfirmed），P3 也可能变成「少授权」或「多授权」。

8. **文档漂移是系统性风险，项目自己已把它列为 A1 审计 4 个 P2 的根因。**
   AGENTS.md:49-50：「文档累计是漂移来源，A1 审计的 4 个 P2 全部是文档漂移」。现状仍在发生：CONFORMANCE 讲双包；SECURITY-NOTES 讲 1.4.0 无 fs；FLOW/BOOST 讲 1.1.0；PACKAGE-README:3 还在说「不改任何校验逻辑」的旧定位；package.json 停在 1.1.1 而内部流水线已到 1.1.4-dev / 待发 1.2.0；TEST-PLAN §11 锚 127 与 TODO/AGENTS 锚 137 并存（分属 A 批 / B 批，未在单一事实源收敛）。test/ 与 scripts/ 在 .gitignore（AGENTS.md:166），历史归档 zip 停在 1.1.0 已失效——**发布物不可由仓库复现测试**。

9. **effect 计数契约把装配顺序钉死，合并 disposer 牺牲可读性。**
   index.js:168-172、293-297、317-328：为保住 test.mjs [44] 的 effect 数 6/9/5，完成提醒 + 派发闸 + 生命周期 + plan 闸四个 disposer 合并进同一个 `ctx.effect`；委派后提示 + 结果诊断也合并。注释反复警告「再单独登记会把基线从 6 变 7 而变红」。这是用测试数字反推装配形状，新增监听面时极易踩红且难读。

10. **lib 实际 30 个模块 vs 任务书 31；badge-sync 存在已知死代码。**
    command.mjs:37-39 自曝：`readBadgeSession / syncBadgeTier / clearBadgeTier` 三个导出全仓生产 0 引用，`syncBadgeTier` 还会写旧三键，属「活着的危险死代码」，删除点不在该工位写范围，已上报 lead 但未见删除排期。

---

## 6. 与「轻量 dispatch 工具」思路的差异性定位

（本节只立本项目坐标，不展开对手细节，为后续对比做铺垫。）

| 维度 | 本项目（重管控平面） | 轻量 dispatch 工具的典型取舍 |
|---|---|---|
| 回答的问题 | 派不派、派几路、用谁、怎么拆、派了怎么管 | 主要回答「怎么拆、派几路」 |
| 决策 | 四维评分 + plan-first 计划模式 + 用户批准才授权 | 通常评分/确认卡即终点 |
| 控制 | 三道硬闸 + 并发限流 + send_interrupt 三通道 + 卡死看门狗 | 一般无闸或只有软提示 |
| 可观测 | 常驻头部面板（order 12）+ 共享任务/本轮计划/最近派遣 + ledger.jsonl / epochs.jsonl | 通常无 UI、无台账 |
| 可追溯 | 派发事实、确认纪元、中断记账落盘，重启可重建 | 会话内即焚 |
| 侵入面 | tools/execute 瀑布拦截 + system-prompt:write + 双槽位 UI + node:fs 台账 | 通常只注册一两个工具 |
| 成本 | 巨石文件、文档漂移、FLOW/BOOST 证据缺位、闸 fail-open | 功能薄，管不住「派出去之后」 |
| 不做的事 | 不新增子代理运行时、不改官方校验、不接管共享任务板写侧 | —— |

**差异内核**：本项目把「派发」当成一个**有生命周期的管理对象**（计划 → 授权 → 占位 → 运行 → 中断/完成 → 记账 → 重启重建），因此必然长出 UI、台账、闸和巨石；轻量思路把「派发」当成**一次工具调用前的决策辅助**，因此可以小。两者不是同一条曲线上的两个版本，而是两种产品判断：**要不要为「派出去之后」负责**。本项目选了要，于是背上了 607KB client.js、224KB tools.mjs 和 not-run 的 FLOW 账单；轻量方案若只做决策层，应明确放弃控制层叙事，不要复用「硬闸 / 可终止 / 可追溯」这些本项目才兑现（且只部分兑现）的承诺。

---

## 7. 审计结论

本地 dsh-subagent-dispatch-control 是一个**功能完成度高、纪律自省强、但体量与证据债同样突出**的单包插件。

- 值得肯定：闸的 fail-open 演化、send_interrupt 的 Issue#5 修法、授权语义的克制、可选服务降级、台账卫生、文档不冒充认证、测试双口径自纠错。
- 必须警惕：四个巨石文件、FLOW/BOOST 未采集、写域无锁、SECURITY-NOTES 与现实相反、闸在无 session.id 时放行、解析器 P3 群、文档系统性漂移、test/ 不入库。
- 对比坐标：它是「重管控平面」的当前本地实现；后续若与轻量 dispatch 工具对比，应按第 6 节的维度逐项对表，而不是比谁的工具数少。

## 8. 未解决问题（本工位不裁决）

1. lib 30 vs 任务书 31：是否有被 .gitignore 或 glob 排除的第 31 个模块，需 lead 确认口径。
2. K4 写域越界提醒、K6 send_interrupt 两态文案，仍待用户/lead 裁决。
3. A2b F6a/F6b 修法会改 §14 既有断言面，未定口径。
4. 拆分 tools.mjs / concurrency.mjs / notice.mjs 无排期；SPLIT-PLAN 已过时。
5. 合并包未重跑 dsh-standards ENTRY/FLOW/BOOST，证据链停在旧双包。

---

*工位A audit-local · 只读审计 · 未修改 lib / client.js / README / 其它 reports*

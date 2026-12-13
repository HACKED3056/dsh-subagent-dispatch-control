# conduct-w2 — 1.3.1 W2：闸降级可见化 + 疑似串行降级检测

## 结论

- 完成两个缺口修复，均按任务书验收块落地：
  1. **降级放行可见化**：并发确认闸的降级分支（判定异常 / sanity 逃生阀两处 / 环境拿不到
     用户确认）在既有 `warnOnce` 宿主日志之外，各追加 `noteGateDegraded(key, 原因)`，
     把「本次按放行处理 + 降级原因 + 放行不等于已授权」注入模型上下文。`warnOnce` 全部
     原样保留（note 是叠加不是替换）。无会话键分支**刻意不记**（取舍见「决策」第 2 条）。
  2. **疑似串行降级检测**：`subagent/end` 收尾后，若本轮有效授权 `limit >= 2` 且
     在跑 + 在途归零 → 记「最后一路 end」时刻；下一次派发进入 `tools/execute` guard
     （判定前）时检查「距最后 end > 10 分钟且仍无在跑/在途」→ 入队一条 `serial-suspect`
     提醒（只提醒，不拦截，无定时器）。
- 新模块 `lib/gate-notice.mjs`：零依赖叶子模块，`Map<key, {reason, at}>` 容量 512 FIFO、
  TTL 20 分钟（读时过期删除）、`drainGateNotices` 读后清；串行记录另带 `gen` 实现
  「每轮最多一次」。注入端在 `lib/notice.mjs` 的 post-execute 注入段（与 stuck-watchdog
  同一条 snapshot 通道、同款 `makeSnapshotMessage` 信封），队列空时零 section 零噪声。
- 依赖方向无环：`gate-notice.mjs` 不 import 任何 lib 模块；`gate.mjs → gate-notice.mjs`、
  `notice.mjs → gate-notice.mjs` 各 1 处（静态护栏 §4 钉住）。
- 新套件 `test/test-gate-notice.mjs` **50 断言全绿**（模块契约 / 四个降级分支与正常、
  拦截对照 / 串行正例 + 四条反例 + 每轮一次 + 跨轮清标记 / 静态护栏）。
- 复跑零回归：`test.mjs` 1756/0、`test-integration` 477/0、`test-gap-notice` 52/0、
  `test-gap-gates` 65/0、`test-flow-gates` 33/0、锚 `--check-anchors` 150/150（详见「证据」）。
- 一处**任务书写域外的最小必要改动**：`test/test-integration.mjs` 的 lib 源文件普查
  31 → 32（新模块 `gate-notice.mjs`），共 2 处断言 + 1 处集合清单；不改它则 integration
  必然红 2 条（详见「决策」第 7 条与「文件」）。未 git 提交。

## 证据

### 新套件（独立可跑）

```
node test/test-gate-notice.mjs
=== 结果: 50 通过, 0 失败 ===   (rc=0)
```

- §1 模块契约（21 断言）：缺省 drain 空对象；入队/drain 形状；读后清；后写赢；TTL 边界
  （at + 20 分钟有效、+1 过期）；512 FIFO 淘汰最旧；serial 形状；同 gen 二次入队被跳过且
  只留一条；gen 变化允许新记录；limit=1 / NaN / 缺失拒绝；serial TTL 21 分钟为空；两类
  提醒并存；脏键 no-op；forget / reset。
- §2 降级分支（14 断言）：正常放行与拦截路径**零注入**；环境不可用 / sanity 逃生阀 /
  判定异常三分支注入 `gate-degraded` 文案（含「按放行处理」与各自原因，并含
  「放行不等于已授权」）；读后清（再次 post 不再注入）；无会话键分支照旧放行且不产生
  可注入提醒（取舍钉住）。
- §3 串行检测（10 断言）：正例「确认 3 路 → start/end → 时钟 +11 分钟 → 下一次 guard
  入口」注入文案含「疑似未声明的串行降级」与「3 路」与「10 分钟内无新派发」；同一次断流
  只提醒一次；反例四条（未授权 / limit=1 / end 后又派新 run / 第二次 end 重置时刻）全部
  不记；`turn/start` 清标记后新一轮不误报。
- §4 静态护栏（6 断言）：gate-notice 零 lib import、两处依赖各 1、`noteGateDegraded`
  调用点 4 处、串行检测两段在位、notice 注入段 1 处 + 两个 section 名、文案单一来源在
  notice.mjs（gate-notice 不拼文案）。

### 注入文案实测（golden 摘录）

```
[team-preflight] 并发确认闸本次按放行处理（降级原因：本环境无法获得用户确认（无 userQuestions 服务或提问失败））。
放行不等于已授权：并发纪律与用户确认流程仍适用；若非预期，请检查插件日志。

[team-preflight] 检测到疑似未声明的串行降级：本会话已确认并发 3 路，但最后一路子代理结束后
10 分钟内无新派发。若这是有意串行（用户要求或错误处理），请在回复用户时说明；否则按原计划继续并发派发。
```

### 复跑矩阵（本工位独立实跑）

| 套件 | 结果 | 退出码 |
| --- | --- | --- |
| `test/test-gate-notice.mjs`（新） | 50 通过 / 0 失败 | 0 |
| `test/test.mjs`（含 test-main-1..4，[36]/[44]/[61] 段） | 1756 通过 / 0 失败 | 0 |
| `test/test-integration.mjs`（§22-§26 与 notice 注入段） | 477 通过 / 0 失败 | 0 |
| `test/test-gap-notice.mjs` | 52 通过 / 0 失败 | 0 |
| `test/test-gap-gates.mjs` | 65 通过 / 0 失败 | 0 |
| `test/test-flow-gates.mjs`（闸旁路零漂移） | 33 通过 / 0 失败 | 0 |
| `test/test-concurrency-count.mjs` | 88 通过 / 0 失败 | 0 |
| `test/test-agent-error.mjs` | 46 通过 / 0 失败 | 0 |
| `test/test-notice-cap.mjs` | 19 条断言 / 0 失败 | 0 |
| `test/test-resume.mjs` | 60 通过 / 0 失败 | 0 |
| `test/test-contract.mjs` | 34 通过 / 0 失败 | 0 |
| `test/test-functional.mjs` | 21 通过 / 0 失败 | 0 |
| `test/test-plan-gate.mjs`（交叉） | 475 通过 / 0 失败 | 0 |
| `test/test-command-dispatch.mjs`（交叉） | 103 通过 / 0 失败 | 0 |
| `test/test-mutation.mjs --check-anchors` | 150/150 通过 | 0 |

`node --check` 通过：`lib/gate-notice.mjs`、`lib/gate.mjs`、`lib/notice.mjs`、
`test/test-gate-notice.mjs`。

### 关键代码落点（行号以当前工作树为准）

- `lib/gate-notice.mjs`（新）：常量 `GATE_NOTICE_TTL_MS`（:51）/`GATE_NOTICE_MAX_KEYS`（:54）；
  `noteGateDegraded`（:131）、`noteSerialSuspect`（:156）、`drainGateNotices`（:183）、
  `forgetGateNotices`（:210）、`resetGateNotices`（:226）。
- `lib/gate.mjs`：`serialEnds`（:317）、`markSerialEnd`（:420，recordEnd 尾部调用 :408 区域）、
  `maybeNoteSerialSuspect`（:446）、guard 入口检测（:690）、三处 noteGateDegraded
  （:715 / :728 / :762 / :775，共 4 个调用点）、turn/start 清标记（:470）、
  dispose / 整体 reset / 单会话 reset 清理（:844 / :1022 / :1040）。
- `lib/notice.mjs`：`buildGateDegradedReminder`（:886）、`buildSerialSuspectReminder`（:901）、
  post-execute 注入段（:1812-1818，紧跟 stuck-watchdog 之后）。

## 文件

**只读（未改）**

- `lib/gate-state.mjs`、`lib/run-registry.mjs`、`lib/flow-state.mjs`、`lib/services.mjs`、
  `lib/ledger.mjs`、`lib/facts-store.mjs`、`lib/stuck.mjs`、`lib/index.js`
- `test/test-harness.mjs`、`test/test.mjs`、`test/test-main-2.mjs`、`test/test-main-3.mjs`、
  `test/test-gap-gates.mjs`、`test/test-flow-gates.mjs`、`test/test-gap-notice.mjs`、
  `test/test-mutation.mjs`（只跑校验）、`package.json`、`tools.mjs`（本仓库无此文件，
  任务书所指即 `lib/tools.mjs`，未改）

**写入**

- `lib/gate-notice.mjs`（新，231 行）：提醒队列与 TTL/容量/读后清/gen 去重。
- `lib/gate.mjs`：import + 串行检测两段 + 四个降级分支 note + 生命周期清理。
- `lib/notice.mjs`：两段文案 builder + post-execute 注入段。
- `test/test-gate-notice.mjs`（新，约 520 行）：50 断言。
- `reports/conduct-w2.md`（本报告）。
- **写域外（任务书未列，必要且最小）**：`test/test-integration.mjs`:
  - :966 `assert.equal(libFiles.length, 31)` → `32`（+ 变更注释）；
  - :1185 源文件集合断言标题 31 → 32，集合清单加入 `'gate-notice.mjs'`（排序在
    `flow-state.mjs` 后、`gate-state.mjs` 前）。
  原因：该套件按精确文件集合普查 `lib/`，新增模块必然红 2 条；不改则「integration 全绿」
  验收不可达。改动只有数字与清单，无其它断言语义变化。

## 决策

1. **串行检测的判定时机（两段式，无定时器）**：第①段在 `subagent/end` 收尾后就地判定
   「有本轮有效授权（limit>=2）+ 在跑与在途归零」→ 记 `{at, gen}`；第②段在**下一次派发
   进入 guard、判定前**检查「now - at > 10 分钟且仍无在跑/在途」→ 入队提醒。选择理由：
   与 B2 卡死看门狗同款「事件处检测、post-execute 注入」，不引入定时器生命周期与卸载
   负担；没有下一次派发就没有提醒，接受（模型不干活时提醒无意义）。
   检测后立即删标记：一次断流只提醒一次；后续 end 会重新记标记。
2. **no-session-key 分支的取舍（跳过 note）**：注入端 `notice.mjs` 的 post-execute 同样
   按 `sessionKeyOf(agent)` 取队列，会话键缺失时它在整段逻辑之前就 `return downstream`。
   即使用常量哨兵键记录，也永远无人消费，只会占队列容量并制造「看起来能注入」的假通道。
   因此该分支只保留既有宿主日志 `warnOnce`（降级事实仍可查），并在 `gate.mjs` 就地注释
   写明取舍。若未来要闭环，需要先给 notice 增加「无会话键的全局兜底注入」设计（会与
   多会话隔离冲突，单独评估）。
3. **「每轮最多一次」与 drain 的边界**：`noteSerialSuspect` 用记录里的 `gen` 与
   `currentGen(key)` 比对，同轮已记则跳过；`drainGateNotices` 仍严格执行读后清。两者叠加的
   实际语义是：**同一次断流只提醒一次**；若同一轮里被提醒后**再出现新的 10 分钟断流**，
   会再提醒一次——这是新的证据而非同一条事实重复投放，属刻意边界（写在 gate-notice
   头注释与 gate.mjs 判定注释里）。
4. **TTL 的计时起点**：降级记录的 `at` = 入队时刻（gate 注入的 clock）；串行记录的 `at`
   也是入队时刻（不是最后 end 时刻，end 时刻只用于 10 分钟判定）。这样 TTL 语义统一为
   「提醒排进队列后 20 分钟内没送达就作废」，测试用假时钟直接推 21 分钟验证。
5. **串行检测状态放 `gate.mjs` 而非 `gate-notice.mjs`**：`lastEndAt` 是**检测输入**
   （需要 `clock`/`currentGen`/run 计数/授权查询，全在 gate 装配层），`gate-notice` 只承担
   **待送达提醒队列**（纯数据、零依赖）。另加容量 512 FIFO、`turn/start` 清标记、
   `record.gen !== currentGen(key)` 防御（宿主漏发 turn/start 时旧轮时刻不作数）。
6. **降级提醒后写赢 / 读后清**：同一会话连续多次降级只保留最后一条（最新一次降级才是
   模型需要的上下文）；drain 读后清，避免父会话每执行一次工具就重放同一条提醒。
   卸载（dispose）、整体 reset、单会话 reset 都会清理对应提醒，防止陈旧事实跨安装存活。
7. **`test/test-integration.mjs` 的 31 → 32**：这是新增 lib 模块的必然连带改动，属任务书
   写域外的最小修复；已在「文件」明示。若 lead 认为该文件应由其它工位统一维护，可回退并
   由后续锚/文档工位一并处理（但 integration 将保持红）。
8. **变异锚候选（本工位未入表——`test-mutation.mjs` 不在写域，供锚工位取用）**：
   以下 find 串均在工作树中恰 1 次命中（多行串已按唯一性设计）：

| # | 文件 | find（节选） | replace | 预期红点 |
| --- | --- | --- | --- | --- |
| A | lib/gate.mjs | `noteGateDegraded(key, '本环境无法获得用户确认（无 userQuestions 服务或提问失败）', clock())` | 删行 | §2.3b |
| B | lib/gate.mjs | `    maybeNoteSerialSuspect(key)` | 删行 | §3.1b |
| C | lib/gate.mjs | `if (!(now - record.at > SERIAL_SUSPECT_IDLE_MS)) return` | `if (!(now - record.at >= 0)) return` | §3.5 |
| D | lib/gate.mjs | 三行串：`if (countActive(key) + countDispatching(key) !== 0) return` + 其下两行（maybeNoteSerialSuspect 内） | 删首行 | §3.4 |
| E | lib/gate.mjs | `if (record.gen !== currentGen(key)) {` | `if (false) {` | §3.6 |
| F | lib/gate-notice.mjs | 两行串：`degradedByKey.delete(sessionKey)` + 其下一行 | 删首行 | §1.3 |
| G | lib/gate-notice.mjs | `export const GATE_NOTICE_TTL_MS = 20 * 60 * 1000` | `= 0` | §1.2 / §1.6 |
| H | lib/gate-notice.mjs | `if (existing !== undefined && !expiredOf(existing, at) && existing.gen === gen) return false` | `&& false` 替换 gen 比对 | §1.12 |
| I | lib/notice.mjs | `sections.push({ name: 'gate-degraded', text: buildGateDegradedReminder(gateNotices.degraded.reason) })` | 删行 | §2.3b |
| J | lib/notice.mjs | `sections.push({ name: 'serial-suspect', text: buildSerialSuspectReminder(gateNotices.serialSuspect.limit) })` | 删行 | §3.1b |

## 未解决问题

1. **no-session-key 降级仍无模型可见通道**：见「决策」第 2 条。这是任务书允许的取舍，
   但意味着「闸的降级事实」在这一条路径上仍只有宿主日志；若用户要求全覆盖，需要新设计
   notice 的无会话键兜底注入（多会话隔离问题需一并评估）。
2. **串行检测只在下一次「委派」工具执行时触发**：`guard` 对非委派工具（Bash / 读文件等）
   直接 `next()`，检测点按任务书放在 guard 判定前，所以模型若只用非委派工具恢复工作，
   提醒会推迟到它下一次派发子代理时才入队（届时该次派发的 post-execute 才注入）。
   若要把检测前移到「任意工具执行」，需要把会话键解析/flow 判定前移，而 gate.mjs 新增
   第二处 `flowEnabledOf` 调用会破坏 `test-flow-gates.mjs` §6.2 的「恰 1 处」调用点计数
   契约；因此本批不动，记录为后续可评估项。
3. **提醒的送达依赖父会话下一次 post-execute**：与卡死看门狗同一通道。若宿主一直不产生
   下一次工具结果，提醒会在 TTL（20 分钟）后作废。这是「即时性信息」的预期寿命，非缺陷。
   另：环境不可用分支在该环境下**每次降级派发都会各注入一条**（每次都是独立事实，文案写
   「本次按放行处理」），若实际使用中偏吵，可考虑按会话节流（需与「后写赢」语义一起设计，
   本批未做）。
4. **宿主 `parentSessionId` 与 `agent.session.id` 不一致时（gate.mjs D-01 已记录的已知
   偏差），串行检测用 end 的会话键与派发 agent 的会话键可能对不上，提醒会静默不触发**
   （方向是少提醒，不影响闸的放行判定）。与闸本身的既有限制同源，未新增风险。
5. **未入变异锚表**：按写域不碰 `test/test-mutation.mjs`；上表 10 条候选已备好，
   建议由锚工位走「find 恰好 1 次 + 语法 + --only 定点红」流程入组。
6. `test/test-integration.mjs` 的越界改动如与其它工位冲突，需 lead 仲裁归属。

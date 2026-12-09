# B2 看门狗注入与存活信号（task-77）工位报告

## 一、结论

看门狗从「只写宿主日志」升级为「检测在定时器 tick、注入在父会话下一次
`tools/post-execute`」的两段式通道；判死前先读存活证据，有活动只报「无回执」，
无活动才报「疑似已死」；同一 run 每 30 分钟最多注入一次。三条验收块全部落地：

1. **注入通道**（验收①）：`lib/stuck.mjs` 在 tick 时把「子代理 X 已 N 分钟无回执」
   排进父会话队列，`lib/notice.mjs` 的既有 post-execute 监听器消费队列、并入
   snapshot section（`makeRawSnapshotMessage` 信封，FIX6-MSGID：id / role /
   source.kind 仍在 notice 单点生成、恰一层 `<system-reminder>`）。阈值沿用
   `stuckIdleMs`（默认 10 分钟、可配），节流 `stuckInjectRepeatMs`（默认 30 分钟、
   可配）。文案含「如需处置：send_interrupt 叫停，或 send_message 询问进度」。
2. **存活信号防误报**（验收②）：判死前取 `max(lastProgressAt, lastToolActivityAt,
   stuckActivityProbe)`；最近活动在 `stuckIdleMs` 内 → 「检测到活动迹象，可能处于
   长回合中，未判死」，否则 → 「无活动迹象，疑似已死」。工具活动时间戳由 notice
   的 post-execute 在子代理执行工具时回填（`noteStuckToolActivity`），正是 v-gate
   日志轮询会持续刷新的信号。活动源不可读时按无活动处理并在文案里标注
   「（后台活动源不可读，按无活动处理）」——绝不为了不误报而默认不判死。
3. **测试与报告**（验收③）：`test/test-integration.mjs` 追加 §26.28（8 条断言，
   471–477 行区间），五段报告落盘本节，锚候选 4 个（见第五节）。

测试结果（全部实跑）：`node test/test-integration.mjs` → **477 通过 / 0 失败**
（B1 交付后基线 469 + 本工位 8）；`node test/test.mjs` → **1752 / 0**；
`test-gap-notice` 52/0；`test-notice-cap` 19/0；`test-functional` 21/0；
`test-contract` 34/0；`test-resume` 56/0；
`node test/test-mutation.mjs --check-anchors` → **127/127**（既有锚零漂移）。

## 二、证据

### 2.1 背景实证（写进代码注释，来源 TODO.md 第 12 项 / task-77）

- 实证①：`stuck.mjs` 看门狗原先只 `warnOnce` 写宿主日志、不进模型上下文——lead
  没有被动信号，只有主动跑 `check_subagent_selection` 才看到「疑似已死/lost」。
  V 工位卡在单次 600 秒 `job_output` 等待，迟至自检才发现。
- 实证②：按「距上次收场时长」判死会误报——v-gate 跑分离全量闸（run9）时被标
  「超 57 分钟无收场，疑似已死/lost」，但它实际活着：run9 日志持续增长（12:00:56
  仍写入、1469 行）、per-锚 mkdtemp HOME 目录仍在新建、`list_agents` 显示 running。
  根因是长回合里轮询日志、没有收场事件。

### 2.2 实现证据（代码落点）

- `lib/stuck.mjs`：
  - 头注释重写「提示通道（B2）」与「判死口径（B2，防误报；实证②）」两段，明确
    两段式注入与三档存活证据；
  - 新增 `DEFAULT_STUCK_INJECT_REPEAT_MS = 30 * 60 * 1000`；
  - 新增纯函数 `buildStuckInjectionReminder(facts)`（两态状态句 + 处置句 + 降级标注）；
  - watcher state 增加 `pendingByParent` / `injectedTotal` / `clock` / 注入配置；
    单父会话队列上限 8、父会话表上限 64（防无界增长）；
  - tick 检测段：`injectEnabled && idleMs >= stuckIdleMs` 且不在节流期 → 判定存活 →
    `enqueueStuckNotice`；`lastInjectedAt` 先记后排；
  - `onEnd` 摘掉该 run 的未注入提醒（子代理正常结束不收到过期死亡判定）；
  - `dispose` 清队列并摘 `latestWatcherState`；
  - 新增导出：`noteStuckToolActivity(sessionId)`（工具活动回填）、
    `drainStuckNotices(ctx, parentSessionId)`（注入消费）、
    `stuckInjectionStats(ctx)`（诊断计数，独立入口，不改 `stuckWatcherStats` 形状）。
- `lib/notice.mjs`：
  - import `drainStuckNotices` / `noteStuckToolActivity`（依赖方向 notice → stuck，无环）；
  - post-execute 主监听器开头 `noteStuckToolActivity(key)`（子代理工具活动刷新存活证据）；
  - 既有各 section 之后追加 `stuck-watchdog` section（同一 snapshot、同一信封）——
    既有 section 顺序 / 文案零漂移，仅命中时在末尾追加。
- `lib/gate.mjs`：**未改**。理由：run-registry / gate 的在途记账只有 `startedAt`，
  没有「最近活动时间戳」可读，改 gate 只能新增一份同构记账（收益低、回归面大）。
  本工位改为在工具活动发生的源头（notice 的 post-execute）记账，等价且最小风险。

### 2.3 测试证据（§26.28 新增 8 条断言）

| 断言 | 内容 | 覆盖验收 |
| --- | --- | --- |
| §26.28.0 | stuck.mjs / notice.mjs 可加载（前置） | — |
| §26.28a | 无活动 → 「已 11 分钟无回执。无活动迹象，疑似已死。」+ 两态处置指引 | ①判死 / ③文案 |
| §26.28b | 注入走 FIX6-MSGID 信封（id / role / source.kind + 恰一层 system-reminder） | ①信道 |
| §26.28c | 子代理 5 分钟时执行过工具 → 11 分钟时只报「无回执」+「检测到活动迹象…未判死」 | ②有活动不判死 |
| §26.28d | 30 分钟内第二次不再注入；超过 30 分钟再次注入且 N 分钟如实更新 | ①节流 |
| §26.28e | `stuckActivityProbe` 返回 null → 按无活动判死 + 标注「后台活动源不可读」 | ②优雅降级 |
| §26.28f | `stuckIdleMs=2 分钟`：未到阈值不注入、到阈值注入 | ①阈值可配 |
| §26.28g | 纯函数两态状态句互斥、恶意 name 转义、两个默认常量导出 | ①文案/③ |

测试手法：可控时钟 + 可控 timer 的假 ctx 上同时装 `installPostExecuteNotice`（注入
通道）与 `installStuckWatcher`（检测），当前会话调 post-execute 主监听器取
`additionalContexts` 断言——不再真等 10 分钟。

### 2.4 提交前核对

- `node --check lib/stuck.mjs` / `lib/notice.mjs` / `test/test-integration.mjs` 全过；
- `node test/test-mutation.mjs --check-anchors` → 127/127（新增/修改代码未破坏任何既有锚）。

## 三、文件

### 只读清单（只读未改）

- `lib/index.js`（确认 `installPostExecuteNotice` 与 `installStuckWatcher` 共用同一 ctx、
  effect 计数契约 6/9/5 不受影响）
- `lib/run-registry.mjs`、`lib/gate.mjs`、`lib/dispatch-gate.mjs`（核对在途记账字段，
  判定无 last-activity 可读 → 不改 gate）
- `test/test-main-2.mjs`（§43 看门狗既有 132 条断言、监听器卸载精确清单）
- `test/test-gap-notice.mjs`、`test/test-notice-cap.mjs`、`test/test-functional.mjs`、
  `test/test-contract.mjs`、`test/test-resume.mjs`（回归复跑）
- `test/test-mutation.mjs`（锚校验）、`AGENTS.md`、`TODO.md`、`reports/` 既有报告
- `lib/tools.mjs`（B1 写域；仅观察其两态文案，未改）

### 写入清单

- `lib/stuck.mjs`（注入检测段 / 存活口径 / 队列 / 公开 API / 注释）
- `lib/notice.mjs`（import + 工具活动回填 + 注入消费段）
- `test/test-integration.mjs`（追加 §26.28，位于 B1 §26.27 之后、最终结果行之前）
- `reports/fix-b2-watchdog.md`（本文件）

## 四、决策

1. **为什么复用 notice 的 post-execute 而不是在 stuck.mjs 里新加监听器**：
   现有 `test-main-2.mjs` §43.6 对 watcher dispose 的 `offCalls` 做**精确数组断言**
   （`['session/event','subagent/end','subagent/start']`），stuck 加第 4 个监听器会
   让既有断言变红；而该测试文件不在本工位写域（不得改）。notice.mjs 本就是
   「事件记账、post-execute 注入」的既有实现者（completion.mjs 同款两段式），
   由它消费队列既零新监听器、又天然共用 FIX6-MSGID 信封。
2. **为什么判死阈值复用 `stuckIdleMs`**：任务书要求「阈值默认 10 分钟、可配（与既有
   阈值常量风格一致）」。复用既有阈值避免第二个阈值常量与既有 warnOnce 口径分裂；
   注入节流独立成 `stuckInjectRepeatMs`（默认 30 分钟/run）。
3. **为什么「活动源不可读」仍判死**：任务书明确「不得为了不误报而默认不判死，那会把
   真死也吞掉」。因此降级只是**如实标注**（文案 paren），不改变判死结论；只有观测到
   活动证据才改判「未判死」。
4. **为什么工具活动时间戳放在 notice 的 post-execute 回填**：工具执行是「活着」最
   直接的证据（v-gate 日志轮询就发生在这里）；在注入侧顺手记账，不改任何闸的判据，
   也不会让 stuck 多出监听器。父会话 / 未知会话 id 回填是 no-op。
5. **未动 gate.mjs**：见 2.2 末段；报告中登记为有意取舍，而非遗漏。

## 五、变异锚候选（2–3 个，命中代码行非注释）

以下 find 串已用 `grep -c` 实测**恰好 1 次命中**，replace 后语义破坏、预期红点如下
（由锚表工位并入 `test/test-mutation.mjs` 后跑 `--only=Mxx` 定点验证）：

- **B2-A：删除注入检测段（整个验收①失效）**
  - `file`: `lib/stuck.mjs`
  - `find`: `  if (injectEnabled && idleMs >= stuckIdleMs) {`
  - `replace`: `  if (false) { // [B2-A 变异] 删注入检测段`
  - `expect`: `test-integration.mjs「§26.28a」「§26.28c」「§26.28d」「§26.28f」应红`
- **B2-B：取消存活信号（判死口径失效，实证②回归）**
  - `file`: `lib/stuck.mjs`
  - `find`: `            const activeEvidence = current - lastActivityAt < stuckIdleMs`
  - `replace`: `            const activeEvidence = false // [B2-B 变异] 取消存活信号，一律判死`
  - `expect`: `test-integration.mjs「§26.28c」应红`
- **B2-C：断开注入通道（post-execute 不消费队列）**
  - `file`: `lib/notice.mjs`
  - `find`（多行）：
    ```
          for (const stuckText of drainStuckNotices(ctx, key)) {
            sections.push({ name: 'stuck-watchdog', text: stuckText })
          }
    ```
  - `replace`: `      // [B2-C 变异] 删卡死看门狗注入消费段`
  - `expect`: `test-integration.mjs「§26.28a」应红`
- **B2-D（可选第 4 锚）：取消 30 分钟节流（刷屏回归）**
  - `file`: `lib/stuck.mjs`
  - `find`: `          if (lastInjectedAt === undefined || current - lastInjectedAt >= injectRepeatMs) {`
  - `replace`: `          if (true) { // [B2-D 变异] 取消注入节流`
  - `expect`: `test-integration.mjs「§26.28d」应红`

## 六、未解决问题

1. **三处既有文档/注释已过时，不在本工位写域，需 lead 派同步**：
   - `AGENTS.md:149`「卡死看门狗（仅宿主日志，不进模型上下文）」——B2 起已进模型
     上下文（B1 写域；已通过 send_message 告知 lead，建议 B1 收尾前同步一行）；
   - `lib/index.js` §8 装配段注释（约 335–344 行）仍写「退化为 warnOnce 日志」——
     非本工位写域（index.js 未列入写域），建议随下一次 index 改动同步；
   - `test/test-main-2.mjs` §43 段头注释仍写「warnOnce 通道」——测试文件非写域；
     §43 断言本身全绿（未受影响）。
2. **注入时机依赖父代理再执行一次工具**：这是 `tools/post-execute` 通道的固有边界
   （任务书允许「走 notice.mjs 的 makeRawSnapshotMessage 信封或工具结果方向」）。
   若 lead 长时间不再执行任何工具，提醒会滞留队列直到下一次工具调用；未采用宿主
   内部 `agent.inject()`（越界依赖内部结构）。队列有 8 条/父会话、64 个父会话上限。
3. **注入只在 `installPostExecuteNotice` 已安装时生效**：该模块由 apply 恒定安装
   （lib/index.js 第 175 行），无「未安装」生产路径；测试替身环境自然降级为仅日志。
4. **本批未跑全量变异闸**（127 锚全量约 40+ 分钟，按长任务纪律不属本工位）；已跑
   `--check-anchors` 127/127，锚候选的定点红验证留给锚表工位。

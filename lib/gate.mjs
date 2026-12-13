/**
 * 并发派发确认闸（round-7 新增；round-7c 改为真实生命周期计数；round-9 v4 runId 集合 + 轮次作用域）。
 * **当前主功能摘要见文件头 v13 块（v1–v12 均为历史，仅供防回退参考）。**
 *
 * 背景（用户实测反馈 + 第五轮审计）：
 *   插件原本只有 systemPrompt 里的一句软提示（"并发前先调用 suggest_concurrency"）。
 *   实测该约束形同虚设——模型完全可以直接派发多个子代理，用户从未被问过并发数。
 *
 * ── 版本迭代的教训（v1–v13；每一版都被审计打回，记录在此防止回退）──
 *
 * v1（在途计数，按 tools/execute 调用期）：
 *   ✗ R1-01：官方 `subagent` 的 execute 是**启动后立即返回**（startLocal 文档写明
 *     "resolve at initial inbox acceptance"），子代理在后台继续跑。于是
 *     ① 同批快速返回时第 2 路看不到"在途"
 *     ② 被拦的 2..N 路可在 1 路返回后逐条重发 → 全部放行
 *     实测 5 个子代理全部启动、用户 0 次确认。
 *
 * v2（时间窗口，放行后 10 分钟内都算在途）：
 *   ✓ 堵住了 v1 的逐条重发绕过
 *   ✗ R2-01：**误伤串行派发**。用户"派一个、等完、再派一个"是最常见的正常用法，
 *     但窗口内第 2 路也被拦。闸已无法区分"同批并发"与"先后串行"。
 *
 * v3（真实生命周期事件，round-7c）：
 *   ✓ 订阅宿主 `subagent/start` 与 `subagent/end`（dsh-subagent 的 emitLifecycle），
 *     按 `parentSessionId` 维护"当前真正在跑的子代理数"。
 *   ✓ 串行派发：前一个 end 之后才 start 下一个 → 在跑数归零 → 不拦。
 *   ✓ 同批并发：第 2 路进入时第 1 路仍在跑（尚未 end）→ 在跑数 ≥1 → 拦。
 *   ✗ A-01（round-8）：计数**跨轮存活**。上一轮的子代理还没 end 时，新一轮的
 *     **单路**派发也被拦——而文案还写着"单路不受影响"。
 *   ✗ A-02 / C3-01：孤儿 start（崩溃 / 取消 / 宿主 rollbackUnpublished 路径不发 end）
 *     让计数永久 +1 → 该 session **所有**派发永久被拦，无 TTL、无自愈。
 *   ✗ C3-02：只按 parentSessionId 做 ±1，**零引用 runId**。同一 run 发两次 end
 *     会把另一个仍在跑的 run 抵消掉（下溢）→ 漏拦。
 *
 * v4（round-9 修复；历史，非当前）：
 *   ① 计数容器换成 `Map<parentSessionId, Map<runKey, { startedAt, gen }>>`。
 *      start 以 runId 为键写入，end 按 runId 删除 → **重复 end 天然幂等**（C3-02 修复），
 *      且每个 run 可枚举、可超时回收（A-02/C3-01 的兜底前提）。
 *   ② 「本轮并发」= 同一个 turn 内 start 的 run。订阅 `session/event` 的 `turn/start`，
 *      把该 session 的轮次代数 +1，并把**上一代及更早**的 run 全部出清
 *      （上一轮遗留的子代理不再参与本轮判定）→ A-01 修复。
 *      这也是 A-02 的根治点：孤儿 start 最多锁死它自己那一轮，下一轮开始即自愈。
 *   ③ 兜底三层：轮次边界（正常宿主）→ run 存活上限 staleRunMs（宿主不发 turn/start 时）
 *      → 计数异常逃生阀 sanityCap（end 大面积丢失时降级放行并告警）。
 *      三层都只会让闸**少拦**（fail-open），绝不会把用户永久锁死。
 *   ④ D-01 自检：`agent.id !== agent.session?.id` 时 warn 一次。宿主 runInfo 的
 *      `parentSessionId` 取的是 `activation.ancestors.at(-1)`（creator 的 **agent id**），
 *      而本闸按 `agent.session.id` 归组；两者不同时计数可能与派发会话对不上
 *      （方向是 fail-open）。这里不擅自改键（R1-06 的防串号约束仍在），但让它在日志可见。
 *
 * v5（B1-P0-1 / B1-P1-2 修复；历史，非当前）：
 *   ① B1-P0-1（P0 竞态）：v4 只按 subagent/start 计数，但官方 batch 调度器对
 *      `isConcurrencySafe: () => true` 的 subagent **并发启动**同批调用，而
 *      subagent/start 要等子代理工具体内 resolveDirectory → materialize →
 *      agents.create 多层 await 之后才 emit（宿主 manager.startActivation 的
 *      最后一个 rollback-protected 步）。于是第 2 路判定时第 1 路尚未计数 →
 *      两路一起放行。C2 实测：工具体 emit 前 await=0 时拦得住，await≥1 时全部放行
 *      （结构性必然，不是时序巧合）。
 *      现在：判定通过后**先占位再进工具体**（beginCall / finally 释放），
 *      判定用「生命周期在跑数 + 在途派发数」，把 pre-emit 窗口整个覆盖掉。
 *   ② B1-P1-2：旧回滚按「不在本调用进入时的快照里」删除，会把同批兄弟在本调用
 *      执行期间刚起的合法 run 一起删掉（C2 实测：A 仍在跑，B 失败回滚后
 *      inFlightCount = 0 → 后续 fail-open）。现在每次派发带唯一 token，并用
 *      AsyncLocalStorage 记录「该次调用自己的异步上下文」：start 在谁的上下文里
 *      emit 就归谁（owner），回滚只删 owner 是自己的 run。
 *      无上下文的 start（孤儿 / 宿主改为延迟 emit）一律不归因 → 绝不误删兄弟的 run，
 *      留给 turn/start 或 staleRunMs 兜底（与 A-02 同一套，方向 fail-open）。
 *
 * v6（R1 修复：第二轮三层审计 P1 + M1 + P2；历史，非当前）：
 *   ① P1（took tools.mjs）：确认卡的**任意**选项都写 confirmed: true，于是
 *      「按建议执行：不派发」「改为串行」「不派发」、自定义输入都被当成用户授权；
 *      tools.mjs 拿到 confirmed 就 markConcurrencyConfirmed → 本会话**永久**放行并发。
 *      现在解锁要同时满足 confirmed 与 concurrencyApproved，后者由选项语义表
 *      （用户选择 vs 建议 mode 的结构化比较）得出 —— 本模块只消费结果，判据不变。
 *   ② M1（unavailable 永久粘滞）：标记写入后从不清除，一次环境性失败就把该
 *      session 的闸永久关掉（turn/start 不自愈，单会话 reset 也漏清）。
 *      现在 turn/start 与单会话 reset 都会清掉它；降级语义保留（下次派发所在轮
 *      若仍问不了，调用 suggest_concurrency 会重新探测并重新标记；单路派发不拦）。
 *   ③ P2（卸载不摘监听器）：dispose 只清状态、丢弃 ctx.on 的返回值，卸载后闸
 *      仍拦（L1-B P2-2 探针 off=0）。现在收集所有 ctx.on 返回的 off 并在 dispose
 *      里逐个调用，与 todo-gate.mjs / stuck.mjs 同款。
 *
 * v7（本轮 M2b 修复：02 三闸审计 F5 + t3「会话级单向阀门」）：
 *   ① 确认按轮生效（t3 问题4）：confirmedSessions 由「Set<sessionKey> 永久集合」改为
 *      「Map<sessionKey, { turn, at }>」，记录授权时所在轮次代数；isConcurrencyConfirmed
 *      仅在 record.turn === currentGen(key) 时返回 true，recordTurnStart 在换轮时删除旧记录。
 *      语义：用户点过一次「并发 N 路」只对本轮有效，下一轮 turn/start 自动失效、需重新确认
 *      —— 既保留「确认后同轮放行」的既有行为，又消除「一次授权、本会话永久免确认、无法撤销」
 *      的单向阀门。确认发生在 suggest_concurrency 工具执行内、与随后派发同一轮，正常流程不受影响。
 *   ② 跨轮逐条派发的语义边界明示（F5/P2）：见下方语义边界第 10 条。
 *
 * v8（本轮 M2r 返修：授权粒度按 N + 与「只派 1 路」选项合并，V2 残留 #2 / t3 问题4）：
 *   ① 授权粒度：confirmedSessions 的值由 { turn, at } 扩展为 { turn, at, concurrency }，
 *      markConcurrencyConfirmed(agent, concurrency) 记录用户确认的**路数上限 N**；
 *      放行判据由「本轮确认过就放行」收紧为「本轮确认过、且本轮在跑+在途路数 < N 才放行」。
 *      未传 N（legacy 调用 / 测试直调）时 N 记为 Infinity，等价旧「本轮确认即放行」，语义不回退。
 *   ② 与「只派 1 路」选项合并（V2 残留 #1/#2 合并设计）：确认卡的「只派 1 路子代理（不并发）」
 *      选项旗标 false（不解锁）—— 落闸后本轮只放行第 1 路、第 2 路仍被拦，行为上与「确认 N=1」
 *      一致；而「按建议执行：并发 N 路」确认后放行上限为 N。二者共用同一套「按轮 + 按 N」判据。
 *
 * v9（M13 修复：用户实测 2026-11-25 12:1x「串行点选不清空」）：
 *   v6 起轮次展示纪元（confirmationEpochs）由 markConcurrencyConfirmed 顺带推进，
 *   而该函数只在 confirmed && concurrencyApproved 时被调用 —— 于是「按建议执行：串行」
 *   「改为串行」「不派发」等**真实决策**不写纪元 → 面板不清空（旧轮 agent 全部留着）。
 *   现在把「闸放行」与「轮纪元」彻底拆成两个职责：闸放行维持现条件；轮纪元由新增的
 *   recordDecisionEpoch（任何 answered === true 调用）推进，二者共用 recordConfirmationEpoch
 *   单调逻辑 / 同一张 confirmationEpochs 表。串行点选：纪元写、面板清、闸**不**解锁。
 *
 * v10（本轮 N3 / SEC-B-01·ARB-P3-05 修复：同轮「最近答复」撤销既有授权）：
 *   ① 仲裁 ARB-P3-05（P3 增强）：同轮先确认并发 N 路后，用户在**同一轮**的确认卡上改选到
 *      任何不构成并发同意的答复（改为串行 / 不派发 / 只派 1 路 / 自定义输入）时，本轮既有
 *      授权仍在 —— 闸按旧 N 继续放行第 2 路（探针 13/13 行为级坐实；跨轮撤销已由 v7 闭合，
 *      这是同轮缺口）。现在 tools.mjs 在 answered && !concurrencyApproved 分支调用本模块
 *      新增的 revokeConcurrencyConfirmation 撤销 confirmedSessions 条目。
 *   ② 为什么不直接调 resetConcurrencyConfirmation：reset(agent) 还会清 confirmationEpochs
 *      （M13 决策纪元）与 runsByParent / callsByParent（本轮在跑 / 在途计数）。清纪元会让
 *      同 tick 的 recordDecisionEpoch 写入被抹掉或 seq 从 1 重计（破坏「跨刻 seq 单调 +1」
 *      与客户端 resolveConfirmEpoch 同刻取大 seq 的合并规则）；清在跑计数会让本轮已启动、
 *      尚未结束的子代理从闸的账上消失（fail-open 方向的闸完整性破口）。撤销授权只需要
 *      「本轮不再放行并发」这一件事，故 revoke 只删 confirmedSessions。
 *   ③ 与 M13 的职责并存（都写，同 tick 顺序固定）：tools.mjs 对 answered === true 先
 *      recordDecisionEpoch（决策纪元，面板清旧轮），再按 approved 分叉——approved →
 *      markConcurrencyConfirmed（解锁 + 同刻纪元沿用）；!approved →
 *      revokeConcurrencyConfirmation（只撤授权，纪元保留）。两职责互不覆盖。
 *
 * v11（本轮 P2 修复：磁盘事实源 + 台账重档，2026-11-25 任务-52）：
 *   ① 根因：纪元/派发事实只活在进程内存（confirmationEpochs / runsByParent），
 *      宿主重启即失；主会话投影断链（ctx.inject 晚绑定未生效）时浏览器拿不到
 *      任何事实 → 面板显示旧轮（用户实测「面板不刷新」）。记录体系遵循同一取向：
 *      数据层全在磁盘，UI 只读磁盘，不依赖运行时投影单点。
 *   ② 落盘形态（按主会话分目录，追加式 JSONL）：
 *        <home>/.dsh/team-preflight/sessions/<encodeURIComponent(sessionKey)>/
 *          ├── epochs.jsonl  纪元历史：{kind:'confirm'|'decision'|'revoke'|'reset', epochTime, seq, at, sessionKey}
 *          └── ledger.jsonl  派发台账：{kind:'start'|'end'|'error', agentId, runId, name,
 *                            createdAt/endedAt, stopReason, sessionKey}；start 行增补可选
 *                            tier/model（档位记账 2026-11-27；无档位 → 键级缺席，旧格式行为逐字不变）
 *      epoch 落盘挂在 recordConfirmationEpoch 单一漏斗（markConcurrencyConfirmed /
 *      recordDecisionEpoch / revokeConcurrencyConfirmation 三个公开入口共用）；
 *      ledger 落盘挂在既有 subagent/start、subagent/end 监听器内——不新增 ctx.on，
 *      dispose 纪律不变（见 v6 P2）。
 *   ③ 写侧纪律：全部 try/catch 静默降级（磁盘失败绝不影响闸判定/确认主流程）；
 *      mkdirSync 目录懒建去重；appendFileSync 追加不覆盖。
 *   ④ 读侧纪律（脏读防御）：逐行独立 JSON.parse，坏行跳过；文件不存在/读失败视为空；
 *      磁盘值按 (mtimeMs, size) 缓存，文件未变时返回同一冻结引用（V11 R1 引用稳定契约）；
 *      readConfirmationEpochFromDisk 内存命中优先、未命中才读磁盘（投影 view 的磁盘兜底层）；
 *      确认纪元推进只认 confirm|decision 行（revoke 只记事实，v10：撤销不清纪元）。
 *   ⑤ 重定向接缝（与 tools.mjs DSH_SUBROUTE_HOME 同款先例，N3）：DSH_TP_HOME 环境变量
 *      优先——测试把它指向临时目录，绝不写真实 ~/.dsh；测试进程（argv[1] 命中
 *      test*.mjs / test*.js）且未设置 DSH_TP_HOME → 落盘/读盘整体禁用（纵深防御：
 *      即使套件漏配重定向也不会污染真实目录；生产宿主 argv 是 DSH 主程序，不受影响）。
 *   ⑥ 与 M8 localStorage 的分工：磁盘 = 宿主侧权威历史（跨重启、跨浏览器）；
 *      localStorage = 浏览器侧最后兜底（投影完全断链时仍有 M8 旧值）。
 *
 * v12（批次1/W3 磁盘台账第一批，2026-11-25；仲裁定谳报告 A-03/A-04/A-05/A-09/A-11/A-19）：
 *   只动「写盘 / 读盘」三函数与落盘根解析，业务判据（闸放行、纪元单调、语义边界 1-11）一字不改。
 *   ① A-03 断链自愈：append 失败即撤销 tpDirsCreated 缓存 → 重建目录 → **重试一次**；
 *      重试成功 / 最终失败各 warnOnce 一次（旧实现完全静默，用户与审计都无法察觉）。
 *   ② A-04 半行防粘连：本进程首次写某 JSONL（或上次写失败后）先校验末字节，非换行则先补
 *      换行 —— 崩溃残留的半行不再把紧随其后的 1 条正常记录粘成坏行。常态路径零额外 syscall。
 *   ③ A-05 缓存一致性：ledgerDiskHydrated 由「每进程每 key 一次」改为按 mtime+size 增量水合
 *      （外部追加可见）；ledgerSnapshotCache 加磁盘签名复验（有事实的快照按
 *      DISK_REVALIDATE_MS 复验，空快照零 syscall）；epochDiskState 的 miss 结果也缓存
 *      （旧实现每次投影折叠付一次 statSync，R3 实测 136x 成本税）。
 *   ④ A-09 落盘根校验：DSH_TP_HOME 设了就必须 trim 后非空且为绝对路径，否则**禁用落盘**
 *      （旧实现把空白值当根 → cwd 下建怪名目录；相对路径静默按 cwd 解析）。
 *   ⑤ A-11 路径段校验：encodeURIComponent 不转义点号 → '.' / '..' 这两个 key 会逃出 sessions/
 *      一层，现直接拒绝（返回 null，落盘/读盘整体 no-op）。
 *   ⑥ A-19 磁盘纪元语义：读侧由「取最大 epochTime」改为**最后一条有效行胜出**（append-only
 *      的自然语义，与内存侧「最后一次写入」一致）—— 时钟回拨后写的新决策不再被回拨前的
 *      旧纪元压过（R3 C2b 实证）。
 *
 * v13（本轮：agent/error 捕获 —— 台账 error 行 + 面板「报错」确切化）：
 *   ① 背景：宿主 dsh-agent 有 agent/error 事件（payload { agent, turn, step, error }，
 *      runtime-types.d.ts:411），表示某 step/turn 报错。此前插件只记 subagent/start、
 *      subagent/end 的 stopReason —— agent/error 之后若没有 subagent/end（宿主重启 /
 *      事件丢失），面板只能显示「疑似中断」，无法显示确切的「报错」。
 *   ② 写侧：新增模块级 childRunBySession（childSessionId -> { key, runId }）反查表，
 *      在 onStart 的 try 内登记（与台账落盘同一段）、onEnd 清理；agent/error 经反查
 *      定位所属派发，ledgerRecordError 追加 kind:'error' 行
 *      { kind, agentId, runId, at, message(截断 200 字符), sessionKey }；失败静默。
 *   ③ 读侧：applyLedgerEvent 认 kind:'error' —— 按 runId（agentId 校验）找 run：
 *      errorAt=parsed.at（缺失忽略该行）、stopReason='error'、errorMessage（缺失 null）；
 *      **不设置 endedAt**（报错 ≠ 收场，run 是否结束仍只由 end 行决定）。
 *   ④ 快照：内存行增 errorAt/errorMessage（null 起步）；buildLedgerSnapshot 行增可选
 *      errorAt（null 不挂键）；status = endedAt===null ? (errorAt!==null?'error':'running')
 *      : (completed | 'error' | 'ended')。旧 ledger 行无 errorAt → 行为逐字不变。
 *   ⑤ 纪律：agent/error 走既有 listen()（disposers 统一摘除，v6 P2 同款）；记账失败
 *      静默（try/catch）；DSH_TP_HOME 重定向同款；enabled:false 只关闸不关账。
 *
 * v14（1.3.0-dev 批次 W2：并发判断会话级开关，默认关）：
 *   ① 开关状态层在 lib/flow-state.mjs：按会话（sessionKey）读 settings 会话表的
 *      dispatchFlow 字段（'on' → 开 / 'off' / 缺失 / 脏值 → 模块默认 = 关）。
 *   ② 关态语义：**只旁路判断链**——本闸不评分、不弹卡、不拦截，`next()` 直接放行；
 *      判定支撑的占位（beginCall / endCall / 回滚）属于判断链内部，关态不进入（判定
 *      不运行即无占位；代码保留，开态行为与旧版逐字一致）。
 *   ③ **关闸不关账**（与 v13 的 enabled:false 纪律同族）：生命周期台账、agent/error
 *      记账、中断反查表、轮次边界、投影 / 面板等**观察面**由各自监听器照常运转，
 *      与开关解耦；关态绝不删减或降级任何记账设施。
 *   ④ 旁路点：guard 内「全局 enabled 检查 + isDelegationName 检查 + 会话键取得」之后、
 *      「isConcurrencyConfirmed / unavailable / 未确认」判定链之前；读取异常按默认关
 *      处理（flow-state 内部已 try/catch，此处再包一层，绝不冒泡）。
 *
 * 语义边界（与实现逐条对齐，文案不得超出这里）：
 *   1. **只拦"本轮的并发"**：本轮（同一 turn）已有 run 在跑或已在途派发，且本会话未确认 → 拦。
 *   2. **单路放行**：本轮没有任何在跑 run / 在途派发时派 1 路 → 放行；
 *      上一轮的遗留 run 不算本轮。
 *   3. **串行放行**：等前一个 end 之后再派下一个（同一轮内）→ 放行。
 *   4. **逐条重发不放行**：第 1 路仍在跑（或仍在启动）时，本轮内重复派发 → 拦（R1-01 回归）。
 *   5. **已确认放行（按轮 + 按 N 双约束）**：本轮确认过、且本轮在跑+在途路数 < 确认的 N 时才放行；
 *      确认随 turn/start 失效（见 v7① / v8①）。N=1 即「只派 1 路」，本轮恰好放行 1 路、第 2 路仍拦；
 *      未传 N 的 legacy 调用按不限路数（Infinity）放行，即旧「本轮确认即放行」行为（不回退）。
 *   6. **环境缺失一律放行**：拿不到 agent / session / 服务 → 放行（并 warn 一次）。
 *   7. **可关闭**：`enabled: false`（连计数都不做）。
 *   8. **ask:false 不解锁**（R3-01）：必须真正拿到用户答复。
 *   9. **在途派发也算**（B1-P0-1）：已进入 tools/execute、尚未返回的委派同样算本轮并发；
 *      否则真实时序下第 2 路看不到第 1 路（它的 start 还没 emit）。
 *  10. **跨轮逐条派发不算并发（刻意语义边界，F5/P2）**：每收到一次 turn/start 就清零本轮的
 *      run 与在途派发（这是 A-01/A-02 的根治点）。因此「派 1 路 → 按官方指引结束当前轮次 →
 *      子代理结果回投触发新 turn/start → 再派 1 路」的序列不会被本闸累计成并发：每路之间隔一个
 *      完整子代理生命周期，实际并发度低、接近串行，不属本闸拦截的「同轮并发」范围。这是明确的
 *      边界声明，**当前不收紧**（收紧需宿主事件区分「由子代理结算开启的新轮」，可行性未核实；
 *      贸然拦截会误伤合法的单路串行用法）。
 *  11. **同轮改选即撤销（v10 / SEC-B-01·ARB-P3-05）**：本轮已确认 N 路后，用户在同一轮的
 *      确认卡上改选到任何「不构成并发同意」的答复（answered === true 且
 *      concurrencyApproved !== true，含改为串行 / 不派发 / 只派 1 路 / 自定义输入）→
 *      revokeConcurrencyConfirmation 立即删除 confirmedSessions 条目，本轮回到「未确认」
 *      状态：第 2 路起重新被拦，新派发需重新弹卡确认。只清授权、不清纪元（决策仍写面板、
 *      seq 保持单调）、不清在跑计数（已启动的子代理照常统计）。
 */

/* ══════════════════════════════════════════════════════════════════════════
 * 结构重构（62-结构重构 / P1 W2-F-06/07/08）：本文件是**装配与转发层**。
 *   状态表/确认逻辑 → gate-state.mjs；台账/epoch → ledger.mjs；中断 → interrupt.mjs；
 *   run 计数/记录 → run-registry.mjs（三闸共用）；数据生命周期 → lifecycle.mjs。
 * 依赖方向：gate.mjs → 上述五模块（新模块之间仅 ledger/interrupt → run-registry 的纯 helper；无环）。
 * 导出面：本文件保留全部旧导出名（re-export / 薄转发），test 与其它 lib 的 import 路径与签名不变。
 * 每个 ?query 实例创建自己的一套状态实例，与原「模块级状态」的测试隔离语义一致。
 * ══════════════════════════════════════════════════════════════════════════ */

import { realpathSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { DEFAULT_DISK_REVALIDATE_MS } from './ledger.mjs'
// W4-27：台账实例与事实读取搬到 lib/facts-store.mjs（最底层基础设施，不依赖任何业务模块）。
import { factsStore, createFactsStore } from './facts-store.mjs'
// 【1.3.0-dev 并发判断会话级开关】会话开关状态层：settings 会话表 dispatchFlow 字段
// （默认关）。只读、零监听器、一切读取异常折默认；读取链与 services.readUiSelection
// 同源，不复制第二份宿主数据解释。依赖方向：flow-state.mjs 只 import services.mjs，无环。
import { flowEnabledOf } from './flow-state.mjs'

// 档位路由显式化（第二波）：确认档位的磁盘事实由 tier-state.mjs 持有（另一 lane 的模块）。
// 防御性加载：模块缺失 / 加载失败 → readTierFactOf 恒 null（台账照记，只是不带档位字段）。
// 必须在 gate.mjs 顶层 import（?tier-bare 测试钩子按 parentURL 识别本实例并换成空模块）。
let tierStateMod = null
try { tierStateMod = await import('./tier-state.mjs') } catch { tierStateMod = null }

import { createGateState } from './gate-state.mjs'
import { createInterrupts } from './interrupt.mjs'
import { createRunRegistry, finiteNumberOf, isDelegationName, nonEmptyStringOf, parentKeyOf, runIdOf, sessionEventKeyOf, sessionKeyOf } from './run-registry.mjs'
import {
  isLifecycleSegmentSafe as lifecycleSegmentSafe,
  installLifecycleSweep as lifecycleInstallSweep,
  purgeStaleSessions as lifecyclePurgeStaleSessions,
  sweepLifecycle as lifecycleSweep,
} from './lifecycle.mjs'
// 【1.3.1 W2 闸降级可见化】降级放行 / 疑似串行降级提醒队列：零依赖叶子模块，
// gate.mjs → gate-notice.mjs 单向（notice.mjs 也 import 本模块取队列，无环）。
import { forgetGateNotices, noteGateDegraded, noteSerialSuspect, resetGateNotices } from './gate-notice.mjs'

/** 单个 run 的存活上限（毫秒）。超过即视为 end 丢失的孤儿并回收（A-02 兜底）。 */
const DEFAULT_STALE_RUN_MS = 30 * 60 * 1000
/** 本轮在跑数超过此值即判为"end 大面积丢失"的异常残留，降级放行并告警（逃生阀）。 */
const DEFAULT_SANITY_CAP = 32
/** 告警去重集合的上限（超过就整体清空，避免无界增长）。 */
const MAX_WARN_KEYS = 64
/** 中断标志 TTL（10 分钟，设计文档 V-INT-4）。 */
const DEFAULT_INTERRUPT_FLAG_TTL_MS = 10 * 60 * 1000
/**
 * 【1.3.1 W2】疑似串行降级判定阈值：本会话最后一路子代理结束满 10 分钟仍无新派发
 * → 下一次派发进入 guard 时排一条「疑似未声明的串行降级」提醒（只提醒，不拦截）。
 */
const SERIAL_SUSPECT_IDLE_MS = 10 * 60 * 1000
/** 串行检测「最后一路 end」表的容量上限（FIFO 淘汰最旧会话，防跨会话无界增长）。 */
const MAX_SERIAL_END_KEYS = 512
/** 数据生命周期清理日志缺省文件名（D3；具体路径由 lifecycle.mjs 拼）。 */
const CLEANUP_LOG_FILE = 'cleanup-log.jsonl'

/** 由 installConcurrencyGate 覆盖：单 run 存活上限。 */
let staleRunMs = DEFAULT_STALE_RUN_MS
/** 由 installConcurrencyGate 覆盖：在跑数逃生阀阈值。 */
let sanityCap = DEFAULT_SANITY_CAP
/** 由 installConcurrencyGate 覆盖：时钟（测试可注入）。 */
let clock = () => Date.now()
/** 由 installConcurrencyGate 覆盖：快照复验节流（0 = 每次复验）。 */
let diskRevalidateMs = DEFAULT_DISK_REVALIDATE_MS
/** 由 installConcurrencyGate 覆盖：中断标志 TTL（测试可注入小值）。 */
let interruptFlagTtlMs = DEFAULT_INTERRUPT_FLAG_TTL_MS
/** 当前安装实例的 ctx（A-03 磁盘告警用）。未安装时为 null。 */
let installedCtx = null

/** 告警去重：同一类问题只 warn 一次。 */
let warnedKeys = new Set()

/**
 * 【1.3.1 W2】串行降级检测的「本轮最后一路 end」时刻：Map<sessionKey, { at, gen }>。
 *
 * 判定时机设计（与卡死看门狗同款两段式，不用定时器）：
 *   ① subagent/end 收尾后，若「本轮已确认并发 N（N>=2）」且「在跑 + 在途归零」，
 *      说明这可能是本轮最后一路 → 记下 at（本轮最后 end 时刻）与 gen（轮次代数）。
 *   ② 下一次派发进入 guard（判定前）时检查 now - at > 10 分钟且仍无在跑/在途
 *      → 入队一条 serial-suspect 提醒（gate-notice.mjs），由该次派发的 post-execute
 *      注入模型上下文。
 * 没有下一次派发就没有检测——模型不干活时提醒没有意义，接受这个边界（不引入定时器：
 * 本闸的全部判定都在事件驱动路径上，定时器会带来额外生命周期与卸载负担）。
 * 跨轮在 turn/start 清空（旧轮的时刻不能拿来判定新轮）；容量 512 FIFO 防跨会话增长。
 * @type {Map<string, { at: number, gen: number }>}
 */
let serialEnds = new Map()

/** 去重告警。logger 不可用（或被禁用）时静默跳过，绝不影响主流程。 */
function warnOnce(ctx, tag, message) {
  try {
    if (warnedKeys.has(tag)) return
    if (warnedKeys.size >= MAX_WARN_KEYS) warnedKeys = new Set()
    warnedKeys.add(tag)
    ctx?.logger?.warn?.('[team-preflight] ' + message)
  } catch { /* logger 不可用也不影响放行 */ }
}

// 先取台账（W4-27：台账实例由 lib/facts-store.mjs 持有），再建状态 / 中断 / run 注册表。
// 每个模块实例（含 ?query 测试实例）各自持有一套状态，互不共享 —— 隔离语义保持原样：
//   · 无 query 的默认实例复用 facts-store 的默认台账（= projection.mjs 读的同一份，
//     与旧实现「projection 直接 import 默认 gate 模块」逐字等价）；
//   · 带 ?query 的测试实例现建一套（与旧实现「每个 gate.mjs?query 各一个 ledger」等价）。
let gateState = null
const facts = import.meta.url.includes('?') ? createFactsStore() : factsStore
const ledger = facts.ledger
// 迟绑定配置：告警通道 / 磁盘告警用的 ctx / 档位事实模块（?tier-bare 钩子仍生效）。
facts.configure({
  warnOnce,
  getCtx: () => installedCtx,
  tierStateMod,
})
const registry = createRunRegistry({
  clock: () => clock(),
  staleRunMs: () => staleRunMs,
  turnMode: 'gen',
  turnCap: 512,
  turnTouch: true,
  entryTurnField: 'gen',
  entryOf: ({ startedAt, turn, owner }) => ({ startedAt, gen: turn, owner }),
  ttlRequiresPositive: false,
  invalidStartedAtExpired: false,
})
gateState = createGateState({
  clock: () => clock(),
  currentGen: (key) => registry.currentTurn(key),
  ledger,
})
const interrupts = createInterrupts({
  clock: () => clock(),
  currentGen: (key) => registry.currentTurn(key),
  ledger,
})
ledger.setMemoryEpochReader(gateState.readConfirmationEpochByKey)

/** 派发调用的异步归属上下文（B1-P1-2；底层 AsyncLocalStorage 由 run-registry 实例持有）。 */
const callContext = { run: (call, fn) => registry.runInContext(call, fn) }

/** 读某 session 当前轮次代数（从未收到 turn/start 时为 0）。 */
function currentGen(key) { return registry.currentTurn(key) }

// ── run 注册表薄转发（保留既有内部名；变异锚 M16 依赖 sweepExpired 函数壳）──
function sweepExpired(key) { return registry.sweepExpired(key) }
function sweepExpiredCalls(key) { return registry.sweepExpiredCalls(key) }
function countActive(key) { return registry.countActive(key) }
function countDispatching(key) { return registry.countDispatching(key) }
function beginCall(key) { return registry.beginCall(key) }
function endCall(key, token) { return registry.endCall(key, token) }
function rollbackCallSpawns(key, token) { return registry.rollbackCallSpawns(key, token) }
function recordStart(key, info) { return registry.recordStart(key, info) }

/**
 * 记录一次 end（gate 侧保留精确删除快路径：变异锚 M15 依赖 runs.delete('r:' + runId)；
 * 共享 run 表/轮次/占位由 run-registry 维护，删除规则与 run-registry.deleteRunFromBucket 同构）。
 */
function recordEnd(key, info) {
  sweepExpired(key)
  const runs = registry.bucketOf(key)
  if (runs === undefined) return
  const runId = runIdOf(info)
  if (runId !== undefined) {
    runs.delete('r:' + runId)
  } else {
    const id = info?.id
    const matched = typeof id === 'string' && id !== '' && runs.delete('i:' + id)
    if (!matched) {
      let oldestKey
      let oldestAt = Number.POSITIVE_INFINITY
      for (const [candidateKey, run] of runs) {
        if (run.startedAt < oldestAt) { oldestAt = run.startedAt; oldestKey = candidateKey }
      }
      if (oldestKey !== undefined) runs.delete(oldestKey)
    }
  }
  registry.dropBucketIfEmpty(key)
  // 【1.3.1 W2】串行降级检测：本轮最后一路 end 后记时刻（可能只是「本批结束」，
  // 是否真的断流由下一次派发进入 guard 时判定；这里只标记）。
  markSerialEnd(key)
}

/**
 * 【1.3.1 W2】记录「本轮最后一路 end」时刻（串行降级检测的第①段）。
 *
 * 触发条件（全部满足才记）：
 *   · 本轮有效授权存在且 limit >= 2（1 路授权不构成「并发降级」）；
 *   · 在跑数 + 在途派发数归零（否则这不是「最后一路」，后面还有活干）；
 * 失败静默：提醒是旁路，绝不影响子代理收尾主流程。
 * @param {string} key 会话键
 */
function markSerialEnd(key) {
  try {
    const limit = gateState.confirmedConcurrencyLimit({ session: { id: key } })
    if (limit === undefined || !(limit >= 2)) return
    if (countActive(key) + countDispatching(key) !== 0) return
    if (serialEnds.size >= MAX_SERIAL_END_KEYS) {
      const oldest = serialEnds.keys().next()
      if (!oldest.done) serialEnds.delete(oldest.value)
    }
    // 先删再设：同一会话重新 end 时刷新到「最近」末尾，FIFO 淘汰真正最久未用的会话。
    serialEnds.delete(key)
    serialEnds.set(key, { at: clock(), gen: currentGen(key) })
  } catch { /* 标记失败不影响子代理收尾 */ }
}

/**
 * 【1.3.1 W2】疑似串行降级检测（串行降级检测的第②段；guard 入口、判定前调用）。
 *
 * 判据（全部满足才入队）：
 *   · 存在「本轮最后一路 end」标记，且 now - at > 10 分钟（仍无新派发）；
 *   · 此刻在跑 + 在途仍为 0（期间没有新的派发在跑）；
 *   · 本轮有效授权仍存在且 limit >= 2（跨轮已失效的授权不拿来判定）。
 * 判定成功后立即删除标记：一次断流只提醒一次；之后的 end 会重新记标记。
 * 提醒只入队不拦截；gate-notice 队列由 notice.mjs 在本次派发的 post-execute 注入。
 * @param {string} key 会话键
 */
function maybeNoteSerialSuspect(key) {
  try {
    const record = serialEnds.get(key)
    if (record === undefined) return
    // 防御：轮次代数对不上（宿主漏发 turn/start、标记没被清）→ 旧轮时刻不作数，直接清掉。
    if (record.gen !== currentGen(key)) {
      serialEnds.delete(key)
      return
    }
    const now = clock()
    if (!(now - record.at > SERIAL_SUSPECT_IDLE_MS)) return
    if (countActive(key) + countDispatching(key) !== 0) return
    const limit = gateState.confirmedConcurrencyLimit({ session: { id: key } })
    if (limit === undefined || !(limit >= 2)) return
    serialEnds.delete(key)
    noteSerialSuspect(key, { limit, at: now, gen: currentGen(key) })
  } catch { /* 提醒失败不影响闸判定 */ }
}

/** 处理 turn/start：轮次 +1、出清上一代 run / 在途占位，并清 unavailable / confirmed。 */
function recordTurnStart(key) {
  const discarded = registry.beginNewTurn(key)
  gateState.clearTurnState(key)
  // 【1.3.1 W2】跨轮清空「最后一路 end」标记：旧轮的时刻不能拿来判定新轮的断流。
  serialEnds.delete(key)
  return discarded
}

// ── 导出面：确认状态（转发 gate-state.mjs）──
export function markConcurrencyConfirmed(agent, concurrency) { return gateState.markConcurrencyConfirmed(agent, concurrency) }
export function revokeConcurrencyConfirmation(agent) { return gateState.revokeConcurrencyConfirmation(agent) }
export function downscaleConcurrencyConfirmation(agent, limit = 1) { return gateState.downscaleConcurrencyConfirmation(agent, limit) }
export function recordDecisionEpoch(agent) { return gateState.recordDecisionEpoch(agent) }
export function readConfirmationEpochByKey(key) { return gateState.readConfirmationEpochByKey(key) }
export function readConfirmationEpoch(agent) { return gateState.readConfirmationEpoch(agent) }
export function isConcurrencyConfirmed(agent) { return gateState.isConcurrencyConfirmed(agent) }
export function confirmedConcurrencyLimit(agent) { return gateState.confirmedConcurrencyLimit(agent) }
export function markConcurrencyUnavailable(agent) { return gateState.markConcurrencyUnavailable(agent) }
export function isConcurrencyUnavailable(agent) { return gateState.isConcurrencyUnavailable(agent) }

// ── 导出面：台账（转发 ledger.mjs）──
export function ledgerRootOf() { return ledger.ledgerRootOf() }
export function readConfirmationEpochFromDisk(key) { return ledger.readConfirmationEpochFromDisk(key) }
export function readLedgerSnapshotByKey(key) { return ledger.readLedgerSnapshotByKey(key) }

// ── 导出面：中断阀门（转发 interrupt.mjs）──
// Issue#5：读取 / 清理都可带 callerSession（发起方父会话）——名字解析只在该父会话的
// 子代理子表内进行；省略时名字路径不解析（不查全局），s: 会话键路径不受影响。
export function setInterruptFlag(agentName, options = {}) { return interrupts.setInterruptFlag(agentName, options) }
export function getInterruptFlag(target, callerSession) { return interrupts.getInterruptFlag(target, callerSession) }
export function clearInterruptFlag(target, callerSession) { return interrupts.clearInterruptFlag(target, callerSession) }
export function checkInterrupt(target, callerSession) { return interrupts.checkInterrupt(target, callerSession) }
export function interruptFlagState() { return interrupts.interruptFlagState() }

// ── 导出面：run 计数（测试与诊断）──
export function inFlightCount(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return 0
  sweepExpired(key)
  return countActive(key)
}
export function pendingDispatchCount(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return 0
  sweepExpiredCalls(key)
  return countDispatching(key)
}

/** 解析 install 选项（原 installConcurrencyGate 头部逐字搬迁）。 */
function applyConcurrencyGateOptions(ctx, options) {
  const enabled = options?.enabled !== false
  staleRunMs = Number.isFinite(options?.staleRunMs) && options.staleRunMs > 0 ? options.staleRunMs : DEFAULT_STALE_RUN_MS
  sanityCap = Number.isFinite(options?.sanityCap) && options.sanityCap >= 1 ? options.sanityCap : DEFAULT_SANITY_CAP
  clock = typeof options?.now === 'function' ? options.now : () => Date.now()
  // A-03：磁盘告警需要一个 ctx（三个写入点里有两个不在 ctx 作用域内）。
  installedCtx = ctx ?? null
  // A-05：快照复验节流（0 = 每次复验；非法值回落默认）。
  diskRevalidateMs = Number.isFinite(options?.diskRevalidateMs) && options.diskRevalidateMs >= 0
    ? options.diskRevalidateMs
    : DEFAULT_DISK_REVALIDATE_MS
  ledger.setDiskRevalidateMs(diskRevalidateMs)
  // V-INT：中断标志 TTL（非法值回落默认，绝不把 TTL 配成「永不过期」）。
  interruptFlagTtlMs = Number.isFinite(options?.interruptFlagTtlMs) && options.interruptFlagTtlMs > 0
    ? options.interruptFlagTtlMs
    : DEFAULT_INTERRUPT_FLAG_TTL_MS
  interrupts.setTtl(interruptFlagTtlMs)
  return enabled
}

/** 监听器卸载句柄收集器（R1/P2：卸载必须真的摘掉监听器）。 */
function createDisposerBag(ctx) {
  const disposers = []
  const listen = (event, listener) => {
    const off = ctx.on(event, listener)
    if (typeof off === 'function') disposers.push(off)
  }
  return { disposers, listen }
}

function makeSubagentStartHandler(ctx, enabled) {
  return (info) => {
    // v11 台账落盘：挂在既有监听器内（不新增 ctx.on）；与闸 enablement 解耦——
    // 台账是记录设施不是闸，enabled:false 只关闸不关账。失败静默（try/catch）。
    try {
      const ledgerKey = parentKeyOf(info)
      if (ledgerKey !== undefined) ledger.ledgerRecordStart(ledgerKey, info, clock(), { ctx })
    } catch { /* 台账落盘失败不影响主流程 */ }
    // v13：登记「子代理会话 → 所属派发」反查（agent/error 只带 childSessionId，
    // 台账目录与 run 行要靠它定位）。与台账同一段、同一纪律：失败静默、与 enablement 解耦。
    try {
      const childSessionId = nonEmptyStringOf(info?.id)
      const ledgerKey = parentKeyOf(info)
      const runId = runIdOf(info) ?? nonEmptyStringOf(info?.id)
      if (childSessionId !== null && ledgerKey !== undefined && runId !== null) {
        ledger.rememberChildRun(childSessionId, { key: ledgerKey, runId })
      }
    } catch { /* 反查表登记失败不影响主流程（agent/error 记账退化） */ }
    // V-INT：登记「子代理名 ↔ 子代理会话」反查（同一挂点、同一纪律——记录设施，
    // 与 enabled 解耦：关闸不等于关闭中断通道，否则叫停会在配置降级时静默失效）。
    try { interrupts.rememberInterruptTarget(info) } catch { /* 反查表维护失败不影响主流程 */ }
    if (!enabled) return
    try {
      const key = parentKeyOf(info)
      if (key === undefined) return
      const { expired } = recordStart(key, info)
      if (expired > 0) {
        warnOnce(ctx, 'expired:' + key,
          'concurrency gate: 回收了 ' + expired + ' 个超时未 end 的子代理记录（end 丢失兜底，A-02）')
      }
    } catch { /* 生命周期统计失败不影响主流程 */ }
  }
}

function makeSubagentEndHandler(ctx, enabled) {
  return (info) => {
    // v11 台账落盘（同上；stopReason 一并记录，供面板重建「completed/error」状态）
    try {
      const ledgerKey = parentKeyOf(info)
      if (ledgerKey !== undefined) ledger.ledgerRecordEnd(ledgerKey, info, clock(), { ctx })
    } catch { /* 台账落盘失败不影响主流程 */ }
    // V-INT：子代理收尾即自动清标志（设计文档 V-INT-4「子代理收尾完成即自动清」）。
    // 不清的话：同一名字被重新派发（新 run 同 session）时会立刻继承旧标志 → 误杀新任务。
    try {
      const targetSession = nonEmptyStringOf(info?.id)
      const targetName = nonEmptyStringOf(info?.name)
      // Issue#5：名字清理也必须限定在本父会话的子表内——否则会连带清掉其它父会话的
      // 同名子代理标志（与误停同源的跨会话干扰）。parentSessionKey 与登记侧同源。
      const parentSession = parentKeyOf(info)
      if (targetSession !== null) interrupts.clearInterruptFlag('s:' + targetSession, parentSession)
      if (targetName !== null) interrupts.clearInterruptFlag('n:' + targetName, parentSession)
    } catch { /* 清标志失败不影响主流程（TTL / 执行代对账仍是后手） */ }
    // v13：收尾即清反查表项（end 之后的迟到 agent/error 不再记账——收场行已有
    // stopReason，报错行落点消失是预期行为，不猜归属）。
    try {
      const targetSession = nonEmptyStringOf(info?.id)
      if (targetSession !== null) ledger.forgetChildRun(targetSession)
    } catch { /* 清理失败不影响主流程 */ }
    if (!enabled) return
    try {
      const key = parentKeyOf(info)
      if (key === undefined) return
      recordEnd(key, info)
    } catch { /* 同上 */ }
  }
}

function makeTurnStartHandler(ctx, enabled) {
  return (session, event) => {
    if (!enabled) return
    try {
      if (event?.type !== 'turn/start') return
      const key = sessionEventKeyOf(session)
      if (key === undefined) return
      const discarded = recordTurnStart(key)
      if (discarded > 0) {
        try {
          ctx.logger?.debug?.(
            '[team-preflight] concurrency gate: 新一轮开始，出清 ' + discarded
            + ' 个上一轮遗留的 run 记录（跨轮不累计，A-01）',
          )
        } catch { /* debug 不可用忽略 */ }
      }
    } catch { /* 轮次跟踪失败不影响主流程 */ }
  }
}

function makeAgentErrorHandler(ctx) {
  return (payload) => {
    try {
      const childId = nonEmptyStringOf(payload?.agent?.session?.id)
      if (!childId) return
      const rec = ledger.childRunOf(childId)
      if (!rec) return
      ledger.ledgerRecordError(rec.key, { runId: rec.runId, agentId: childId }, Date.now(), payload?.error, { ctx })
    } catch { /* 记账失败不影响宿主错误通道 */ }
  }
}

function makeConcurrencyDelegationGuard(ctx, enabled) {
  return async (exec, next) => {
    if (!enabled) return next()
    if (!isDelegationName(exec?.name)) return next()

    const agent = exec?.agent
    if (agent === null || typeof agent !== 'object') return next()

    let verdict
    let key
    // A-08 纪律（dispatch-gate.mjs 已记录过 "next() called multiple times" 的实测教训）：
    // 「会话标识读取」与「关态旁路的 next()」都必须放在判定 try 之外 —— 否则下游**同步**
    // 抛错会被判定 catch 吞掉，随后继续走判定 / 占位并对 next() 二次调用。
    try {
      key = sessionKeyOf(agent)
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] concurrency gate check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      return next()
    }
    if (key === undefined) {
      // C3-04：拿不到 session 标识时一律放行，但必须留下痕迹（原先静默）。
      warnOnce(ctx, 'no-session-key',
        'concurrency gate: 拿不到 agent.session.id，本次委派放行（本闸对该次派发失效）')
      // 【1.3.1 W2】本分支刻意**不**调 noteGateDegraded：提醒注入端（notice.mjs 的
      // post-execute）同样按 sessionKeyOf(agent) 取队列，拿不到会话键就无从按会话送达；
      // 用哨兵键只会造一条永远无人消费的记录并占容量。取舍：保留既有宿主日志 warn
      // 作为唯一痕迹（降级事实仍可查），不引入无法闭环的假注入通道。
      return next()
    }

    // 【1.3.0-dev 并发判断会话级开关】关态旁路：会话键取得之后、确认判定链之前。
    // 关态 = 本会话不启用判断层 → 本闸不评分、不弹卡、不拦截，直接放行。
    // 关闸不关账：生命周期台账 / agent/error / 中断反查 / 投影 / 面板等观察面由
    // 各自监听器照常记账（与 v13 的 enabled:false 同族纪律）；判定占位属于判定链
    // 内部，关态不进入（判定不运行即无占位，代码保留、开态逐字不变）。
    // flowEnabledOf 自身吞掉一切读取异常并返回模块默认（关）；这里再包一层兜底，
    // 任何读取异常一律按默认关处理 = 旁路。next() 放在 try 之外（见上方 A-08 纪律）。
    let flowOff = false
    try { flowOff = flowEnabledOf(ctx, key) === false } catch { flowOff = true }
    if (flowOff) return next()

    // 【1.3.1 W2】疑似串行降级的事后检测：检测时机 = 下一次派发进入 guard 的判定前。
    // 检测发生在任何降级判定之前，因此无论本次派发放行还是被拦都会检查；
    // 只入队提醒（gate-notice），由本次派发的 post-execute 注入模型上下文，不拦不评。
    maybeNoteSerialSuspect(key)

    try {
      if (isConcurrencyConfirmed(agent)) {
        // v8（t3 问题4 授权粒度）：确认按 N 路放行 —— 本轮在跑+在途路数 < N 才放行，第 N+1 路拦。
        // 未传 N 的 legacy 确认 = Infinity（恒 < Infinity）→ 等价旧「本轮确认即放行」，不回退。
        const limit = confirmedConcurrencyLimit(agent) ?? Infinity
        const expired = sweepExpired(key)
        if (expired > 0) {
          warnOnce(ctx, 'expired:' + key,
            'concurrency gate: 回收了 ' + expired + ' 个超时未 end 的子代理记录（end 丢失兜底，A-02）')
        }
        const expiredCalls = sweepExpiredCalls(key)
        if (expiredCalls > 0) {
          warnOnce(ctx, 'expired-call:' + key,
            'concurrency gate: 回收了 ' + expiredCalls
            + ' 个超时未返回的派发占位（工具挂死兜底）')
        }
        const running = countActive(key) + countDispatching(key)
        if (running > sanityCap) {
          // 逃生阀：与未确认分支同款 fail-open。
          warnOnce(ctx, 'sanity:' + key,
            'concurrency gate: 本轮在跑数 ' + running + ' 超过上限 ' + sanityCap
            + '，判为 end 丢失残留，本次降级放行（C3-01 逃生阀）')
          // 【1.3.1 W2】降级放行对模型可见化：排队一条 gate-degraded 提醒（warnOnce 保留不动）。
          noteGateDegraded(key, '本轮在跑数超过上限，判为 end 丢失残留（逃生阀）', clock())
          verdict = { block: false }
        } else {
          // 未达上限放行；达到 / 超过已确认的路数上限 → 拦（携带 limit 以输出专用文案）
          verdict = running < limit ? { block: false } : { block: true, running, limit }
        }
      } else if (isConcurrencyUnavailable(agent)) {
        // H1-04：本环境无法获得用户确认（无 userQuestions / 子代理 / 提问抛错）。
        // 坚持拦会把并发功能锁死 —— 降级放行并 warn 一次。
        warnOnce(ctx, 'unavailable:' + key,
          'concurrency gate: 本会话环境无法获得用户确认（无 userQuestions 服务或提问失败），'
          + '并发确认机制在本环境不可用，本次派发降级放行')
        // 【1.3.1 W2】降级放行对模型可见化：排队一条 gate-degraded 提醒（warnOnce 保留不动）。
        noteGateDegraded(key, '本环境无法获得用户确认（无 userQuestions 服务或提问失败）', clock())
        verdict = { block: false }
      } else {
        // D-01 自检：宿主 runInfo 的 parentSessionId 是 creator 的 **agent id**
        // （manager.js: ancestors.at(-1)），本闸按 agent.session.id 归组。
        // 两者不同时计数可能与派发会话对不上（方向是 fail-open），至少让日志可见。
        const agentId = agent?.id
        if (typeof agentId === 'string' && agentId !== '' && agentId !== key) {
          warnOnce(ctx, 'id-mismatch:' + agentId + ':' + key,
            'concurrency gate: agent.id (' + agentId + ') !== agent.session.id (' + key
            + ')，宿主 parentSessionId 取的是 agent id，计数可能与派发会话对不上（放行优先）')
        }

        const expired = sweepExpired(key)
        if (expired > 0) {
          warnOnce(ctx, 'expired:' + key,
            'concurrency gate: 回收了 ' + expired + ' 个超时未 end 的子代理记录（end 丢失兜底，A-02）')
        }
        // B1-P0-1：在途派发（已进入 tools/execute、start 还没 emit）必须算进来，
        // 否则真实时序下第 2 路看不到第 1 路（它的 subagent/start 还在多层 await 之后）。
        // 变量名沿用 running：判据 = 本轮生命周期在跑数 + 本轮在途派发数。
        const expiredCalls = sweepExpiredCalls(key)
        if (expiredCalls > 0) {
          warnOnce(ctx, 'expired-call:' + key,
            'concurrency gate: 回收了 ' + expiredCalls
            + ' 个超时未返回的派发占位（工具挂死兜底）')
        }
        const running = countActive(key) + countDispatching(key)
        if (running > sanityCap) {
          // 逃生阀：一轮内不可能真有这么多并发，判为 end 大面积丢失的残留。
          warnOnce(ctx, 'sanity:' + key,
            'concurrency gate: 本轮在跑数 ' + running + ' 超过上限 ' + sanityCap
            + '，判为 end 丢失残留，本次降级放行（C3-01 逃生阀）')
          // 【1.3.1 W2】降级放行对模型可见化：排队一条 gate-degraded 提醒（warnOnce 保留不动）。
          noteGateDegraded(key, '本轮在跑数超过上限，判为 end 丢失残留（逃生阀）', clock())
          verdict = { block: false }
        } else {
          verdict = running >= 1
            ? { block: true, running }
            : { block: false }
        }
      }
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] concurrency gate check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      // 【1.3.1 W2】异常降级放行对模型可见化（warnOnce 风格保留：日志照旧，note 是叠加不是替换）。
      noteGateDegraded(key, '判定异常（fail-open）', clock())
      verdict = { block: false }
    }

    if (verdict.block && verdict.limit !== undefined) {
      // v8：已确认 N 路、但本轮已派发到上限 —— 文案必须说清「已达上限」而非「尚未确认」。
      throw new Error(
        '并发派发被拦下：本轮已确认的并发上限是 ' + verdict.limit + ' 路。'
        + `检测到本会话本轮已有 ${verdict.running} 路派发在进行中（已启动的子代理 + 正在启动的派发），`
        + '本次派发会让本轮并发数超过已确认的上限。\n'
        + '若需更多并发，请重新调用 suggest_concurrency 与用户确认更高的并发路数；'
        + '串行派发（等前一个结束再派下一个）或上一轮的遗留子代理不受影响。\n'
        + '（本工具确认只对**本轮**有效：下一轮 turn/start 后需重新确认。）',
      )
    }
    if (verdict.block) {
      throw new Error(
        '并发派发被拦下：本会话本轮尚未确认并发方案。'
        + `检测到本会话本轮已有 ${verdict.running} 路派发在进行中（已启动的子代理 + 正在启动的派发），本次派发会让本轮并发数增加。\n`
        + '请先调用 suggest_concurrency 把并发方案（几路 / 分几批 / 模型档）交给用户确认。\n'
        + '注意：subagent 启动后立即返回，但子代理仍在后台运行——'
        + '本轮内逐条重发同样会被本闸拦下；串行派发（等前一个结束再派下一个）不受影响。\n'
        + '本闸只统计本轮（同一轮 turn 内 start 或正在启动）的并发：上一轮的遗留子代理不计入本轮，'
        + '所以新一轮的单路派发不会被拦；单个 run 超时（end 丢失）后会被自动回收，无需重启。',
      )
    }

    // ── 3b. 放行后：先占位（B1-P0-1），再进工具体；失败时只回滚自己起的 run（B1-P1-2）──
    //
    // 占位必须在 await next() 之前**同步**完成，且在这里之后不能再有 await：
    // 判定 → 占位之间一旦插入 await，同批两路就可能都先判定、后占位，P0 竞态原地复活。
    if (key === undefined) return next()
    const call = beginCall(key)
    try {
      // B1-P1-2：把工具体（含它 emit 的 subagent/start）跑在本次调用自己的
      // 异步上下文里 → start 监听器据此精确归因 owner，兄弟的 run 不可能被误删。
      return await callContext.run(call, () => next())
    } catch (error) {
      // 宿主 rollbackUnpublished 路径会 emit start 但不补发 end（最常见孤儿来源）：
      // 本次调用 emit 过的 run 随失败一起留下 → 立刻撤销，精确到 owner。
      try {
        const rolledBack = rollbackCallSpawns(key, call.token)
        if (rolledBack > 0) {
          warnOnce(ctx, 'rollback:' + key,
            'concurrency gate: 本次派发失败，撤销了本次调用自己起的 ' + rolledBack
            + ' 个 run 记录（宿主 rollbackUnpublished 不补发 end，C3-01）')
        }
      } catch { /* 兜底失败不改变原始错误 */ }
      throw error
    } finally {
      // 成功 / 抛错 / 被拒都要释放占位，否则一次失败会把本会话永久锁死。
      endCall(key, call.token)
    }
  }
}

/** 卸载清理：先摘监听器，再清状态与注入选项（R1/P2；R2 callSeq 不归零）。 */
function makeConcurrencyDispose(disposers) {
  return () => {
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* 监听器已随 ctx 销毁时忽略 */ }
    }
    gateState.clearAll()
    interrupts.resetAll()
    ledger.resetChildRuns()
    registry.resetAll(true)
    warnedKeys = new Set()
    // 【1.3.1 W2】串行检测标记与待注入的闸提醒随卸载清理：卸载后提醒已无送达通道，
    // 保留只会把陈旧事实带进下一次安装（与 warnedKeys 同款生命周期纪律）。
    serialEnds = new Map()
    resetGateNotices()
    // v11：磁盘事实缓存随卸载清理（下次安装重新从磁盘水合；文件保留为历史事实）
    // A-03：目录缓存与末字节校验缓存也随卸载清理（下次安装重新懒建 / 重新校验）
    ledger.resetAllCaches(true)
    installedCtx = null
    // 注入的选项随本次 install 一起失效（测试互相污染防护）
    staleRunMs = DEFAULT_STALE_RUN_MS
    sanityCap = DEFAULT_SANITY_CAP
    clock = () => Date.now()
    diskRevalidateMs = DEFAULT_DISK_REVALIDATE_MS
    interruptFlagTtlMs = DEFAULT_INTERRUPT_FLAG_TTL_MS
    ledger.setDiskRevalidateMs(DEFAULT_DISK_REVALIDATE_MS)
    interrupts.resetTtl()
    // R2：callSeq 不归零（见 run-registry.mjs 定义处注释）——dispose 后旧调用可能仍在飞。
  }
}
/**
 * 安装并发确认闸（装配层：选项 → 5 个监听器 → dispose；各监听器职责见下方 make* 工厂）。
 */
export function installConcurrencyGate(ctx, options = {}) {
  const enabled = applyConcurrencyGateOptions(ctx, options)
  const { disposers, listen } = createDisposerBag(ctx)

  // ── 1. 子代理生命周期（"本轮在跑数"的唯一真相来源 + v11 台账 / v13 反查 / V-INT 反查）──
  listen('subagent/start', makeSubagentStartHandler(ctx, enabled))
  listen('subagent/end', makeSubagentEndHandler(ctx, enabled))
  // ── 2. 轮次边界：turn/start 时把「本轮并发」重置（A-01/A-02 根治点）──
  listen('session/event', makeTurnStartHandler(ctx, enabled))
  // ── 2b. v13：agent/error 捕获（子代理 step/turn 报错 → 台账 error 行）──
  listen('agent/error', makeAgentErrorHandler(ctx))
  // ── 3. 派发前的确认检查（判定 / 文案 / 占位 / 回滚，见 makeConcurrencyDelegationGuard）──
  listen('tools/execute', makeConcurrencyDelegationGuard(ctx, enabled))

  // ── 4. 卸载清理 ──
  return makeConcurrencyDispose(disposers)
}
export const __test = {
  /**
   * 直接折叠一批台账事件（模块私有 applyLedgerEvent 的透传包装）。
   * 传 runs（Map）：折叠进给定表（复用同一防御实现）；省略：新建独立表。
   * @param {Map<string, object>} [runs]
   * @param {object} parsed
   * @returns {Map<string, object>} 折叠所用的表（start/end/error 后的行）
   */
  applyLedgerEvent(runs, parsed) {
    if (runs instanceof Map) { ledger.foldLedgerEvent(runs, parsed); return runs }
    const fresh = new Map()
    ledger.foldLedgerEvent(fresh, parsed)
    return fresh
  },
}
/* ══════════════════════════════════════════════════════════════════════════
 * 【变更 2026-11-28 启动恢复检查】未完成子代理判定（纯函数，零 I/O）。
 *
 * 背景（用户发现 a/b）：① 被手动中止的 agent（send_interrupt → 宿主硬停 →
 *   subagent/end stopReason='aborted' + 中断记账 kind:'interrupt'）在面板上与
 *   「正常完成」混淆；② 新会话 / 宿主重启后，主模型没有统一的「上次未完成子代理」
 *   视角，无法在开工前向用户确认是否继续。
 *
 * 本函数是 check_subagent_selection 报告「未完成子代理」段的**唯一判据**：
 * 输入 readLedgerSnapshotByKey 的返回值（{epoch, agents} 或 null），输出未完成清单。
 * 「未完成」= 三类（宁可多报，绝不漏报——恢复检查是提醒不是闸）：
 *   · status==='running'（start 后无 end：宿主崩溃 / 事件丢失）；
 *   · status==='error'（agent/error 后无 end：报了错且没收场）；
 *   · status==='ended' 且 stopReason 为 'aborted' / 'error'（被手动中止 / 异常收场）。
 * completed 与普通 ended（stopReason 为其它值 / 缺失）不算未完成 —— 正常收工。
 *
 * 【变更 2026-11-28 死亡语义】（58 号报告 G1）：ended 判词的 stopReason 集合
 *   {aborted,error} 扩为 {aborted,error,max-tokens,refusal}——「打到 token 上限」
 *   与「已拒接」同样是**没把任务做完**的收场，恢复检查必须同样提醒。未知
 *   stopReason 不报（「宁可多报」只覆盖**已知**的未完成判词，不覆盖不认识的：
 *   未知判词按普通收场处理，与既有「completed / 普通 ended 不算」一致）。
 * ══════════════════════════════════════════════════════════════════════════ */
/**
 * 从台账快照提取「未完成」的子代理行（纯函数，脏值不抛、不透传）。
 *
 * @param {unknown} snapshot readLedgerSnapshotByKey 的返回值：{epoch, agents:[...]} 或 null
 * @returns {Array<{id: string, name: string, status: string,
 *   stopReason: string|null, interruptAt: number|null, createdAt: number|null, endedAt: number|null}>}
 *   按 createdAt 升序（脏行丢弃：id 非非空字符串 / createdAt 非有限数字的行不参与）。
 */
export function unfinishedAgentsOfSnapshot(snapshot) {
  if (snapshot === null || snapshot === undefined || typeof snapshot !== 'object' || Array.isArray(snapshot)) return []
  const rows = Array.isArray(snapshot.agents) ? snapshot.agents : []
  const out = []
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
    const id = nonEmptyStringOf(row.id)
    if (id === null) continue
    const status = nonEmptyStringOf(row.status)
    if (status === null) continue
    const stopReason = nonEmptyStringOf(row.stopReason)
    // 【变更 2026-11-28 死亡语义】ended 判词集合 {aborted,error} →
    //   {aborted,error,max-tokens,refusal}；未知 stopReason 不报（按普通收场）。
    const unfinished = status === 'running'
      || status === 'error'
      || (status === 'ended'
        && (stopReason === 'aborted' || stopReason === 'error'
          || stopReason === 'max-tokens' || stopReason === 'refusal'))
    if (unfinished !== true) continue
    const interruptAt = finiteNumberOf(row.interruptAt)
    out.push({
      id,
      name: nonEmptyStringOf(row.name) ?? id,
      status,
      stopReason,
      // interruptAt 只认有限数字（脏值当没有）；「手动中止」= aborted + 有中断记账。
      interruptAt,
      createdAt: finiteNumberOf(row.createdAt),
      endedAt: finiteNumberOf(row.endedAt),
    })
  }
  out.sort((a, b) => {
    const ca = a.createdAt === null ? Number.POSITIVE_INFINITY : a.createdAt
    const cb = b.createdAt === null ? Number.POSITIVE_INFINITY : b.createdAt
    return ca - cb
  })
  return out
}

/* ══════════════════════════════════════════════════════════════════════════
 * 数据生命周期（D1–D6）转发层：实现见 lib/lifecycle.mjs。
 * 保留三个旧导出名与签名（test.mjs [69] D1 源码护栏依赖）；TOCTOU 前缀校验
 * isWithinSessionsRoot 留在本文件（作为注入给 lifecycle 的安全钩子，D4 护栏）。
 * ══════════════════════════════════════════════════════════════════════════ */

/** 删前再次确认：dir 必须是 sessionsRoot 的**直接**子目录，且 realpath 仍在 sessionsRoot 内。 */
function isWithinSessionsRoot(dir, sessionsRoot, sessionsReal) {
  try {
    const resolvedDir = resolve(dir)
    const resolvedRoot = resolve(sessionsRoot)
    if (dirname(resolvedDir) !== resolvedRoot) return false
    if (sessionsReal !== null) {
      const realDir = realpathSync(resolvedDir)
      if (realDir !== resolvedDir) {
        // realpath 与字面不同（含符号链接）：必须仍在真实根内
        if (!realDir.startsWith(sessionsReal + sep)) return false
      }
      // 字面路径已由上面的 dirname 校验保证是直接子级；无符号链接时无需再比对。
    }
    return true
  } catch { return false }
}

/** 生命周期清理钩子依赖包：落盘根 / TOCTOU 校验 / 缺省日志名（lifecycle.mjs 不 import gate）。 */
const lifecycleDeps = {
  rootOf: () => ledger.ledgerRootOf(),
  withinRoot: isWithinSessionsRoot,
  defaultLogFileName: CLEANUP_LOG_FILE,
}

/** 纯规划：返回应删清单（不删任何东西）。实现见 lib/lifecycle.mjs。 */
export function purgeStaleSessions(root, now = Date.now(), opts = {}) { return lifecyclePurgeStaleSessions(root, now, opts) }

/** 执行层：扫 + 判活跃 + 删 + 写清理日志。实现见 lib/lifecycle.mjs。 */
export function sweepLifecycle(rootArg, now = Date.now(), opts = {}) { return lifecycleSweep(rootArg, now, opts, lifecycleDeps) }

/** 会话目录段名安全校验（D5）。实现见 lib/lifecycle.mjs。 */
export function isLifecycleSegmentSafe(name) { return lifecycleSegmentSafe(name) }

/** D4 触发钩子：启动后台扫 + 24h 周期 + dispose。实现见 lib/lifecycle.mjs。 */
export function installLifecycleSweep(ctx, config = {}) { return lifecycleInstallSweep(ctx, config, lifecycleDeps) }


/**
 * 清空确认状态（测试与卸载用）。
 * 不传参数 → 清空全部状态；传 agent → 只清该 session 的确认与在跑集合（轮次代数保留）。
 */
export function resetConcurrencyConfirmation(agent) {
  if (agent === undefined) {
    // W7-001：整体 reset 同时作废「磁盘续写基线」——本进程后续确认从 seq=1 起算。
    gateState.resetAll()
    interrupts.resetAll()
    ledger.resetChildRuns()
    registry.resetAll(false)
    warnedKeys = new Set()
    // 【1.3.1 W2】串行检测标记与待注入闸提醒一并清空（整体 reset = 回到无提醒的起点）。
    serialEnds = new Map()
    resetGateNotices()
    // v11：磁盘事实缓存一并清理（下次读盘重新水合；磁盘文件本身是历史事实，不删）。
    ledger.resetAllCaches(false)
    // R2：callSeq 不归零（见 run-registry.mjs 定义处注释）。
    return
  }
  const key = sessionKeyOf(agent)
  if (key !== undefined) {
    gateState.resetForSession(key)
    // V-INT：该会话作为**目标**的中断标志一并清。
    interrupts.clearInterruptFlag('s:' + key)
    // v13：该会话名下的 agent/error 反查项一并清。
    ledger.clearChildRunsForSession(key)
    // v11：单会话的磁盘事实缓存一并失效。
    ledger.clearKeyCaches(key)
    registry.resetKey(key)
    // 【1.3.1 W2】该会话的串行检测标记与待注入闸提醒一并清（单会话 reset 语义）。
    serialEnds.delete(key)
    forgetGateNotices(key)
  }
}

# W6 独立终审报告：并发判断会话级开关批次（1.3.0-dev）

> 工位：w6-flow-review（task-96，独立终审，全新上下文，不复用任何实现工位会话）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（对 HEAD 36bbe5d 的工作树未提交改动）
> 日期：2026-12-11（Asia/Shanghai）；复审方式：只看 git diff 与亲自实测，不采信任何口头汇报；五份工位报告每条结论均亲自复验
> 本工位写入面：仅本报告 reports/final-review-flow.md

## 一、结论

**PASS-with-issues**（2 个低危问题，均非行为缺陷；不阻塞收口，处置建议见第四节）。

- 实现核对六项（①四闸旁路 ②/dispatch off|on ③suggest 短路 ④提示段两态 ⑤UI ⑥状态读取层）全部通过；关键行为（开态文案逐字零回归、off 写失败不撤授权、关态零副作用、脏值默认关）均亲自实测或经锚红验证。
- 测试与锚独立复验全部通过：test-counts 31/31 全绿（6404/0，静态 assert. 1807 另计）、--check-anchors 150/150、新锚抽验 M143/M147/M150 各抓取率 1/1 退出码 0、M20 重指向后同验通过、pre-commit 机检通过（stage→跑→reset，未提交）。
- 写域越界：本批五工位在 git 跟踪面与新文件上**无越界**；两处遗留未跟踪报告属上一审计批次，记观感项（问题2）。
- 问题 1（低危）：lib/index.js 三处本批新增注释行仍用「v1.1.2」批次标记，与同批其它文件新增行的「1.3.0-dev」口径不一致；W5「批次标记统一」未覆盖 lib/index.js（其自报 grep 口径 `lib/*.mjs` 恰好不含 index.js）。注释行，零行为影响。

## 二、证据

### 2.1 实现核对（逐文件 git diff + 实测）

1. **四闸旁路位置**（全部在「enabled 检查之后、会话键取得之后、判定链之前」）：
   - lib/gate.mjs makeConcurrencyDelegationGuard：key 读取 try 与 `key === undefined` 降级分支（warn 一次放行，C3-04 语义保留）前移到判定 try 之外 → 关态旁路 `let flowOff = false; try { flowOff = flowEnabledOf(ctx, key) === false } catch { flowOff = true }; if (flowOff) return next()` → 判定 try（isConcurrencyConfirmed 链）。next() 在 try 外（A-08 纪律，防二次 next）。
   - lib/todo-gate.mjs makeTodoDelegationGuard：同构（key===undefined 由旧 verdict={block:false} 改直接 next()，行为等价）；旁路只包真并发拦截判定，状态跟踪监听器照常。
   - lib/dispatch-gate.mjs dispatchGuard：旁路在 lastAgentBySession.set / reserve / 放行回执**之前**——关态零占位零回执。
   - lib/plan-gate.mjs installPlanGate：旁路在 key 取得后、isApprovedPlanResult 前（`if (flowEnabledOf(ctx, key) === false) return result`，fail-closed：关态绝不写批准/解锁/动 planIntents）；无 try 包装，flowEnabledOf 自身全吞异常，可接受。
   - 读取异常按关：flowEnabledOf 内部 catch → globalFlowDefault（默认 false）；gate/todo/dispatch 三闸再包一层兜底。
   - 关闸不关账：三闸 diff 确认只旁路判断链；beginCall/endCall 占位在判定 try 内部（判定不运行即无占位）；头注释如实写明观察面（台账/中断/投影/面板）由各自监听器照常。
2. **/dispatch off|on**（lib/dispatch-command.mjs）：trim 后 `task.toLowerCase()` 整体比较（大小写不敏感）；无「已切换过」分支，重复执行同款回执（幂等，§2.9/§2.10 断言守护）；off 先 `patchBadgeEntry`，`written.ok !== true` 或抛错 → error 回执如实转报原因 + 「本次状态未变更」，**不撤销** revokeConcurrencyConfirmation / clearPlanApprovalFor（§4.4 断言守护顺序纪律）；写成功后才撤销+摘批准；关态带任务描述 → DISPATCH_FLOW_DISABLED_TEXT error，不评分不调 commands；开态路径 git diff 确认评分/计划分支零改动（仅前置插入分支）；空输入 usage 末尾追加「当前状态：开启/关闭（/dispatch off|on 切换）」（状态读 flowEnabledOf 单一状态源）。
3. **suggest_concurrency 短路**（lib/tools.mjs L1426-1427）：位于空 task 校验之后、scoreTask 之前；关态直接 return SUGGEST_CONCURRENCY_FLOW_OFF_TEXT——下游全部服务读取（readAllowedModels / userQuestions / commands / readPlanIntent / 确认 / 纪元）都在其后，结构性保证零副作用；空 task 报错语义不随开关漂移（校验在短路前）。M145 锚守护该短路存在性。
4. **系统提示段**（lib/services.mjs）：text 函数化（与 ：team 段同款签名）。**亲自比对**：git show HEAD 取旧静态表达式求值 vs 现函数开态返回——`===` 严格相等，614 码点逐字节一致（首次实测不等系本工位提取脚本截断 bug，修正提取器后排除，非实现差异）；关态返回 110 码点 SUGGEST_CONCURRENCY_FLOW_OFF_PROMPT；无 agent / 脏值 'ON' 均回关态短引导；:team 段未动。
5. **UI**（client.js）：grp-flow 分组 + flow-toggle 行（role menuitemcheckbox + aria-checked）；writeFlowToggle 与 writeDeepBinding 同构（configForms 读快照 → buildOps → 先删后插键移表尾 → trimSessions → writeSessionsTable await → 失败 console.warn 一次）；entry spread 保留既有字段、只改 dispatchFlow（'on'/'off' 显式写）；快照不可读 → buildOps undefined → 放弃写入（不按空表覆盖）；useHostBridgeSync 复合快照（不新增 hook/订阅）；显示只认字面量 `=== 'on'`（M150 锚红验证「非 off 即开」变异必红）。
6. **状态读取层**（lib/flow-state.mjs，119 行新文件）：读链与 services.readUiSelection 逐字同构（ctx.get?.('settings') → 同步 describe() → Array.isArray → find(UI_SELECTION_NS) → sessions 非空串 JSON.parse → 表对象 → entry.dispatchFlow）；'on'→true、'off'→false、缺失/脏值/服务缺失/异常 → globalFlowDefault（默认 false）；零依赖叶子（仅 import UI_SELECTION_NS）、零 ctx.on/零 ctx.effect；M149 锚守护脏值回退方向（改 true 必红）。

### 2.2 测试与锚独立复验（本工位亲自跑）

| 项 | 实测结果 |
| --- | --- |
| node scripts/test-counts.mjs | 31 套件，31 全绿，全部退出码 0；汇总行合计 **6404 通过 / 0 失败**（test-harness 0 断言按 0 计），与 W5 报告逐套件数字一致 |
| 静态 `grep -c 'assert\.'` 31 套件求和 | **1807**（与 W5 一致；两口径分列不相加） |
| 关键套件（含于上轮全量，独立进程） | test-flow-command 61/0、test-flow-gates 33/0、test-flow-tool 36/0、test.mjs 1756/0、test-client 1571/0、test-badge-client 567/0 |
| node test/test-mutation.mjs --check-anchors | **150/150 通过**（实测输出「锚点校验：150/150 通过」） |
| --only=M143（自选抽验） | 抓取率 1/1，退出码 0 |
| --only=M147（自选抽验） | 抓取率 1/1，退出码 0 |
| --only=M150（自选抽验） | 抓取率 1/1，退出码 0 |
| --only=M20（重指向后同验） | 抓取率 1/1，退出码 0 |
| 每锚还原后 | md5sum -c 全部 31 个 lib/*.mjs + client.js 指纹与基线一致（FINGERPRINT_OK），git status 还原干净（15 modified + 8 untracked，与跑前一致） |
| node scripts/pre-commit.mjs | git add -A 后运行：「变更日志机检通过：update.md + TODO.md 同批、顶部新增条目、测试数字与锚号变化字段合格。」退出码 0；跑完 git reset 复原（未提交，工作树不变） |
| M144/M145/M146/M148/M149 | 未逐锚亲跑（任务书抽验 ≥3 已满足，共跑 3 新锚 + M20）；其 find/replace 语义经锚表人工核对（M144 删派发闸旁路、M145 删短路、M146 关提示分支、M148 删撤销摘批准、M149 脏值回退翻转），红点断言均在 test-flow-gates / test-flow-tool / test-flow-command 对应节实测存在 |

### 2.3 W5 两处写域外机械同步核验（亲自核）

- test/test-main-4.mjs:731：仅一条断言，期望值 1.2.0 → '1.3.0-dev'，check 标签同步（注明两次修正链），**断言条数不变**；期望值与 package.json 1.3.0-dev 事实一致。
- test/test-gap-client.mjs：TC-13/TC-14/TC-16/TC-20/TC-21/TC-23 期望 28 → 31、TC-37 期望 30 → 33，均只改期望值与标签（【2026-12-11 W5】标注），**断言条数不变**；与 SUITES 31 条 / test:all 31 条 / BADGE_DIR 33 行事实一致。
- test-mutation SUITES：30 条（27 → 30，纳入三个 flow 套件，不含 test-harness，与 W5 口径一致）；**test/test-mutation.mjs 相对 HEAD 无 diff**（git diff 为空，锚表 M1-M142 未动、M20 重指向与 M143-M150 新增均在 gitignore 的 test/ 内，以工作区文件为准）。

### 2.4 标记与残留

- grep 'v1.1.2'：lib/*.mjs 与 client.js 代码文件本体为 0；**但 lib/index.js 残留 3 处**（L42/L93/L115，均为本批新增的注释行；HEAD 的 lib/index.js 无 v1.1.2，故非漏替换而是新注释用了旧批次号）。W5 报告口径「grep lib/*.mjs → 0」字面成立（*.mjs 不含 index.js），但与其自报写入项「各 lib/client 注释行标记统一（共 37 处）」不一致。
- 【1.3.0-dev】标记抽查：lib/gate.mjs 3 处、lib/tools.mjs 4 处、client.js 11 处，逐处核对 diff——**全部在注释行（// 或 /* */ 或 JSDoc），未动任何代码行**；三文件 node --check 通过（由 31 套件全量跑隐式覆盖语法）。
- lib/gate.mjs / lib/todo-gate.mjs / lib/dispatch-gate.mjs / lib/plan-gate.mjs / lib/services.mjs / lib/tools.mjs / lib/dispatch-command.mjs / client.js 的 diff 中，除批次标记注释行外全部为 W1-W4 实现内容，无第二个工位在他人文件上留痕。

### 2.5 写域对账（git status vs 各工位自报）

跟踪面 15 个修改文件 + lib/flow-state.mjs 新文件，逐一对账：AGENTS.md、TODO.md、docs/PACKAGE-README.md、package.json、scripts/test-counts.mjs、update.md → W5；client.js → W4；lib/tools.mjs、lib/services.mjs → W3；lib/gate.mjs、lib/todo-gate.mjs、lib/dispatch-gate.mjs → W2；lib/flow-state.mjs（新）、lib/dispatch-command.mjs、lib/index.js、lib/plan-gate.mjs → W1。**无一文件归属冲突、无一越界**。未跟踪文件：reports/flow-w1..w4、flow-switch（各工位报告）+ reports/audit-vs-ayowait-local/remote（文件时间 2026-12-09，上一审计批遗留，非本批产物，见问题2）。test/ 与 scripts/ 在 .gitignore，按各 lane 自报清单核对关键新增（test-flow-command/test-flow-gates/test-flow-tool 三新套件实跑存在且全绿；test-mutation SUITES 30 实读存在）。

## 三、文件

- 只读：全部上述核对与实测对象（git diff 对 HEAD 全量 15 文件 + lib/flow-state.mjs + test/ 关键文件 + reports/flow-w1..w4、flow-switch）。
- 写入：仅本报告 reports/final-review-flow.md。
- 临时产物（已清理）：/tmp 下比对脚本与文本、lib 指纹基线，跑完即删。

## 四、决策

1. 结论定 PASS-with-issues 而非 PASS：两问题均真实存在且可复现，但都不触行为、不触测试网、不阻塞收口；判定权在 lead。
2. 问题1（低危，建议本批顺手修或随发版批修）：lib/index.js:42、:93、:115 三处注释行「v1.1.2」→「1.3.0-dev」。复现：`git grep -n "v1\.1\.2" -- lib/index.js`。根因：W5 统一标记时其检查口径 `lib/*.mjs` 天然不含 lib/index.js（.js 后缀），而这三行是 W1 本批新增（非 HEAD 既有），落在「新增行」与「统一替换」的口径缝隙里。处置只需改 3 个注释行，无测试影响（无锚指向这些注释）。
3. 问题2（观感项，建议 lead 裁决）：reports/audit-vs-ayowait-local.md 与 reports/audit-vs-ayowait-remote.md 是 2026-12-09 审计批的未跟踪遗留（本批开工前已存在），git status 无法区分新旧 untracked。不判为本批越界；建议提交时决定入库或移入归档目录，避免后续批次每次对账都要人工甄别。
4. M20 重指向核对：新 find 串（4 空格 if + 6 空格注释，对齐 W2 前移后的现状缩进）、replace 仍是「去掉降级分支」同义变异；--only=M20 实测 1/1 rc0，重指向成立且未改变锚语义。
5. 抽验范围声明：8 条新锚亲跑 3 条（M143/M147/M150）+ M20，满足任务书「抽验 ≥3」；其余 5 条（M144/M145/M146/M148/M149）以锚表人工核对 + 对应套件断言存在性核对兜底，全量 150 锚整跑按任务书留待发版批。此为本终审的覆盖边界，如实写明。
6. 开态逐字零回归的验证方法：不从 diff 目测，直接 `git show HEAD` 提取旧静态表达式 eval 后与现函数开态返回做 `===` 比较（614 码点相等）；关态/无 agent/脏值三形态实测均回 110 码点短引导。

## 五、未解决问题

1. **全量 150 锚变异闸整跑未执行**（任务书与 W5 一致，留待发版批；本批覆盖：--check-anchors 150/150 + M20/M143/M147/M150 定点红验证 1/1 rc0；M144/M145/M146/M148/M149 未亲跑，见 2.2/四.5）。按 30 套件口径外推整跑约 3.5-4.2 小时（单跑）或四路分区约 60-75 分钟。
2. **无 GUI 真机点验**：子代理模型菜单「并发判断」开关行的真实外观、点击切换、回显刷新与 i18n 展示只有逻辑测试覆盖（test-badge-client 567/0、test-client 1571/0），本工位同样无浏览器，无法补点验。
3. **部署与发版待用户/lead 拍板**：批次未 git 提交、未部署（update.md 提交 hash 与部署状态为占位）；部署须按 AGENTS 纪律在提交后同步 ~/.dsh/plugins/dsh-subagent-dispatch-control 并重启宿主。
4. 问题1（lib/index.js 三处 v1.1.2 注释残留）与问题2（两份 12-09 遗留报告的去留）待 lead 仲裁，本工位不修任何文件。

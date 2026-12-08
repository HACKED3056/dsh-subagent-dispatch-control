# I3 工位报告：工作流命令族盘点与缺口清单

- 批次：TEST-DOC 阶段 1；工位：I3（工作流命令族盘点）；任务：task-46。
- 产出：`test/coverage/I3.md`（覆盖映射 + 缺口清单）、`reports/inventory-i3.md`（本文件）。
- 范围：lib/workflow-plan.mjs、lib/command.mjs、lib/dispatch-command.mjs、lib/tools.mjs、lib/completion.mjs。

## 一、结论

1. 五个模块的现有覆盖已完成映射，证据到套件节号与源码行号；覆盖状态：workflow-plan.mjs 高，command.mjs 高，dispatch-command.mjs 高，tools.mjs 中高（分块不均），completion.mjs 中高。
2. 主套件实跑基线（本工位亲自跑）：test-command-dispatch.mjs 95 通过 / 0 失败；test-functional.mjs 21 条旅程 191 条断言 / 0 失败；test-tier-command.mjs 93 通过 / 0 失败；test.mjs 1752 通过 / 0 失败。与台账基线一致。
3. test.mjs 四分片的本族段归属已逐个核对：纯本族节静态断言点约 560 条（main-1 193、main-2 118、main-3 122、main-4 127），混合节约 142 条按节登记不拆分；分片无 workflow-plan.mjs 直接断言，属正常归属（主覆盖在 test-plan-gate §8-§18，端到端在 test-command-dispatch §6-§10）。
4. 缺口清单：确认缺口 24 条（其中 21 条给出可实施用例提案与验证方法，3 条为记录不修的可测性受限/死分支项：I3-G14、I3-G16、I3-G19），另有 4 条候选待核（I3-C01~C04）。缺口集中在：workflow-plan 的微边界（自依赖、阶段序号非法、空子句、制表符缩进、空列表项）、command.mjs 的补充分支（旧平铺答复、settings 抛错回退、无 inject 兜底、告警计数）、dispatch-command 的异常/渠道分支（评分异常、UI/tier 模型档行、安装告警、getter/非法 signal）、tools.mjs 的两个树装配纯函数与组合边界、completion 的载荷/异常/合并顺序。
5. 未发现功能缺陷；仅记录 3 处防御/死分支（dispatch-command explicit 映射不可达、planStructureCardSegmentOf 截断分支不可达、command.mjs 两处防御拒绝分支常规不可达），按只读纪律不修。
6. 跨族边界已按任务书处理：tier 注入面（I2 主模块）与 test-plan-gate/test-tier-command/test-tier-card/test-resume/test-concurrency-count/test-integration 的套件级盘点归对应工位，本报告只读引用其与本族模块相关的节与断言，不重复盘点。

## 二、证据

### 2.1 实跑证据（本工位亲自执行）

| 命令 | 结果 |
| --- | --- |
| `node test/test-command-dispatch.mjs` | === 结果: 95 通过, 0 失败 === |
| `node test/test-functional.mjs` | === 结果: 21 通过, 0 失败 ===（旅程断言合计 191） |
| `node test/test-tier-command.mjs` | === 结果: 93 通过, 0 失败 === |
| `node test/test.mjs` | === 结果: 1752 通过, 0 失败 === |

### 2.2 逐节断言统计（静态计数，用于 I3.md 的映射表）

- test-command-dispatch.mjs：§1 9、§2 4、§3 10、§4 9、§5 6、§6 22、§7 6、§8 7、§9 静态 10（运行时 12，§9 helper 调用 3 次）、§10 静态 9（运行时 10）；静态合计 92，运行时合计 95（实跑一致）。
- test-plan-gate.mjs：§8 39、§10 25、§11 29、§12 30、§13 30、§17 25、§18 31（本族解析相关合计 209）；§5 节合计 58（混合，含 §5g 契约句/种子行 golden 与 2000 码点截断）。
- test-tier-command.mjs：§1 11、§2 6、§3 5、§4 14、§5 7、§6 7、§7 17、§8 14、§9 11（静态合计 92，运行时 93）。
- test-tier-card.mjs：§1 7、§2 8、§3 6、§4 3、§5 8、§6 6、§7 10、§8 13；其中 §8 的 /tier 接线段（导入 L450、handler L481）为 command.mjs 集成证据。
- test-functional.mjs：F1 19、F2 9、F3 4、F4 4、F5 2、F6 3、F7 6、F8 8、F9 7、F10 4、F11 6、F12 3、F13 6、F14 7、F15 7、F16 14、F17 28、F18 27、F19 14、F20 5、F21 8；本族引用 F1-F7/F13-F18/F21 合计 136。
- test.mjs 分片（本族段）：main-1 193、main-2 纯节 118（混合 [45] 39）、main-3 纯节 122（混合 [50]/[52]/[56]/[58]/[60]）、main-4 127（[64]+[65] 合计 57、[66] 17、[67] 53）；四分片静态断言点合计 1549，运行时 1752。
- completion 本族直接节：[39] 29、[41] 32、[41b] 6、F21 8（合计 75 静态）；test-integration §18/§19/§21 断言并入 integration 总账，不重复计数。

### 2.3 缺口证据（检索为 0 命中或覆盖面不足）

- workflow-plan：`自依赖`、`阶段序号非法`、`阶段行依赖子句为空` 在 test/test-plan-gate.mjs 检索 0 命中；制表符缩进、空列表项、无括号工位摘要边界无对应用例（I3-G01~G07 证据列已写具体检索范围）。
- command.mjs：`answer.selected` 平铺答复形状、`describe` 抛错回退、无 ctx.inject 同步兜底、state.warns 告警计数在 test-tier-command.mjs 检索 0 命中（I3-G09~G12）。
- dispatch-command.mjs：全 test/ 目录 grep `任务评分异常` 0 命中；test-command-dispatch.mjs 无 warn 断言（fixture 收集未用）；UI/tier 模型档行只在 test-integration §26.18e 覆盖 inherited 分支（I3-G14~G19）。
- tools.mjs：`planStructureTreeSectionOf`/`planStructureCardSegmentOf` 在 test/ 内仅命中 test-mutation.mjs 锚串，无断言调用；`没有 sendMessage`/`没有 subagents 服务` 在 test/test-main-3.mjs 0 命中（I3-G20~G22）。
- completion.mjs：test-main-2 [39] 的 parentSessionId 均为合法字符串；未检索到 post-execute 异常路径、下游 additionalContexts 合并顺序、非数组 lastAssistantMessage 的断言（I3-G23~G26）。
- 明确无缺口项的证据已在 I3.md 2.3 列出（check 报告、send_interrupt、契约句、树主路径、completion 主链路、command/dispatch 主分支等）。

## 三、文件

### 3.1 只读清单（本工位读取，未修改）

- lib/workflow-plan.mjs（569 行，全文）
- lib/command.mjs（504 行，全文）
- lib/dispatch-command.mjs（293 行，全文）
- lib/tools.mjs（3585 行，按功能块读取：L105-303、L304-552、L554-760、L3401-3585 等；函数索引用 ops_grep 全量取得）
- lib/completion.mjs（288 行，全文）
- test/test-command-dispatch.mjs（733 行，全文）
- test/test-functional.mjs（表头/断言器/节标题/相关节）
- test/test-plan-gate.mjs（节标题、§8/§10/§11/§12/§13/§17/§18 断言清单）
- test/test-main-1.mjs、test-main-2.mjs、test-main-3.mjs、test-main-4.mjs（节标题、本族节断言统计与抽样正文）
- test/test-tier-command.mjs、test/test-tier-card.mjs（节标题与断言统计）
- test/test-integration.mjs（节标题与本族相关行段）
- test/support.mjs（表头/导入/断言器）
- test/test-resume.mjs、test/test-concurrency-count.mjs、test/test-mutation.mjs、test/test-notice-cap.mjs（仅检索本族引用，作为只读交叉证据）
- AGENTS.md、task-46 任务描述（纪律与验收口径）

### 3.2 写入清单（仅本工位写域）

- test/coverage/I3.md（新建；覆盖映射 + 缺口清单 + 提案）
- reports/inventory-i3.md（新建；本五段报告）
- 目录 test/coverage/（mkdir，承载报告文件）

未修改 lib/ 与任何既有 test/ 文件；未运行变异闸、未改锚表。

## 四、决策

1. **套件归属与交叉引用**：test-plan-gate.mjs、test-tier-command.mjs、test-tier-card.mjs 分别是 I1/I2 的主盘点套件，test-resume/test-integration 归 I4、test-concurrency-count 归 I1、test-functional 与 test.mjs 分片按任务书归本工位。本报告对其中的本族节只做只读引用与断言登记，不重复写套件级映射；若总账需要「本族贡献断言数」的去重口径，需 lead 统一定义。
2. **断言计数口径**：以源码断言起点静态计数为准，循环/矩阵扩展导致的运行时差异单独注明（test-command-dispatch §9/§10 已注明）；混合节标「节合计，混合」，不拆分给单一模块，避免虚假归属。
3. **缺口定级**：仅把「检索 0 命中且分支在源码中真实存在」列为确认缺口；源码自述不可达或测试无法构造的标「记录不修/可测性受限」；把握不足的进候选待核（I3-C01~C04），不强行断言为缺口。
4. **只读纪律**：未修改 lib/ 与既有 test/；3 处疑似防御/死分支仅记录于 I3.md 2.5，不修。
5. **完成判据**：三块验收（I3.md 覆盖映射、I3.md 缺口与提案、本报告五段）全部落盘；任务完成后 team_task_update complete 并回报 lead。

## 五、未解决问题

1. **可测性受限项**：dispatch-command 的评分异常（I3-G14）与 planStructure catch（I3-G19）因模块静态 import 无注入接缝，无法在不改生产代码的前提下做行为断言；提案暂用源码级护栏或后续引入接缝，等待 lead 在 G 批次裁决。
2. **跨工位断言分摊口径**：test-integration（464）、test-plan-gate（475）、test-tier-command（93）等套件的断言总数归各自盘点工位；本报告统计本族节时可能与 I1/I2/I4/I5 的节计数重叠，需 lead 定义「总账按套件不重复、按模块可重复引用」的口径。
3. **分片嵌套节计数**：test-main-4 的 [65] 以嵌套缩进 `sectionMark` 出现，静态统计被并入 [64]（合计 57）；若 G 批次需要按 [65] 单独登记，需重新按行边界拆分。
4. **不可达防御分支处置**：dispatch-command 的 explicit 映射、planStructureCardSegmentOf 截断分支、command.mjs 两处拒绝分支是否清理或加注释，留给 lead 决策（本工位只记录）。
5. **缺口实现归属**：24 条缺口提案只是盘点产物，本阶段不实现；G1/G2 批次派发时需按模块重新分配写域（建议 workflow-plan/command/dispatch-command 一组，tools/completion 一组，避免同文件并发）。
6. **未重新跑全量套件与变异闸**：本工位只跑四个主套件取基线；test-plan-gate/test-integration 等未复跑（避免与其它工位重复长跑），缺口提案落地时需按对应套件自验。

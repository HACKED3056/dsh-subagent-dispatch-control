# B4：变异闸并行跑法文档化

- 工位：b4-parallel（task-79，B 类批次 B4，纯文档）
- 日期：2026-12-08
- 写域：`test/test-mutation.mjs`（仅头注释）、`docs/`、`reports/fix-b4-parallel.md`
- 锚 0（文档批次，未增删锚）；硬约束核对：未改 `lib/`、`AGENTS.md`、`update.md`、`client.js`、
  `package.json`；未改 `test/test-mutation.mjs` 任何代码行。

## 一、结论

三个验收块全部完成，锚表、套件表与判定逻辑零改动：

1. **头注释补「并行跑法」段**：在既有「抗中断跑法」段之后、`退出码` 段之前插入 13 行注释，
   写明分区原则（各路锚集合不重叠、并集 = 全部锚号）、每路独立 `--results-file`、`--resume`
   续跑、隐藏计划任务与电源参数、并发唯一前提（运行窗口内无人改 `lib/` 与 `test/`）、实测数据
   （127 锚四路并发墙钟 51 分 56 秒，单跑外推约 2.7 小时，加速约 3 倍），并指向新文档。
   验证：`node --check` 通过；改动前后文件正文（首个 `*/` 之后）sha256 完全一致
   （`329efb6a…`），证明只改注释；`--check-anchors` 改动前后均 127/127。
2. **docs/MUTATION-PARALLEL.md 新建**（303 行）：完整四路命令示例（验锚 → 生成启动脚本并注册
   隐藏计划任务 → 手动启动 → 只读监控 → 先验收后 Unregister）、7 条验收口径（各路 rc0 + 并集
   全抓 + 每锚还原复跑全绿 + 指纹与污染检查通过 + suitesHash 一致 + 重试留痕逐条）、6 条不适用
   场景（含「独占清洁窗口期间不得与其它测试并行」「单进程内多锚不可拆」两条硬边界）。
3. **本报告**五段落盘。

关键数字：锚表 127 / SUITES 27；`--check-anchors` 127/127；回归 `test-badge-integration`
通过 86 项、失败 0 项（含「docs 里出现的 `node test*.mjs` 命令都指向存在的文件」机检，覆盖新页）。

## 二、证据

### 2.1 注释改动与代码零改动证明

| 项 | 改动前 | 改动后 |
| --- | --- | --- |
| 文件 sha256 | `aed15005dd8f1c72e39f2f73e522e5f3d7aa731d5443f91964912ecebe786033` | `6a8f76a6615df5e7c5be14820b092e08942da47d29761ba2fa60011dfe0c4f16` |
| 行数 | 2709 | 2722（+13，全部为头注释行） |
| 正文（首个 `*/` 之后）sha256 | `329efb6a5b74ecd4d746714700c096e90d9ea3af90b9dbafb13b1365b7532e2b` | 同左，逐字节一致 |

- `node --check test/test-mutation.mjs`：通过。
- `node test/test-mutation.mjs --check-anchors`：改动前尾行「锚点校验：127/127 通过」，改动后
  仍为「锚点校验：127/127 通过」（各跑一次）。
- 新增注释只复用既有参数语义（`--from`/`--to` 含端点、`--results-file` 独立、`--resume` 校验
  锚表与套件表），未描述或引入任何新代码路径。

### 2.2 文档结构与任务要求对照（docs/MUTATION-PARALLEL.md）

| 任务书要求元素 | 文档落点 |
| --- | --- |
| 并行可行性（隔离模型 + 唯一前提） | 第一节：只读 PLUGIN_DIR、各自 mkdtemp tempDir、套件子进程独立 HOME、结束指纹污染检查；前提为窗口内无人改 `lib/` 与 `test/`（并列出其它复制项）；明确不依赖 worktree（Issue#1 M2 未落地） |
| 分区原则（不重叠、并集 = 全部锚号） | 第二节：`--from`/`--to` 含端点；四区间 1-32 / 33-64 / 65-96 / 97-127；32+32+32+31=127；启动前逐区间 `--check-anchors` |
| `--results-file` 每路独立、`--resume` 断点续跑 | 第二节：共享文件会交错不可归属；`--resume` 跳过已完成锚、锚表或套件表漂移拒绝续跑 |
| 隐藏计划任务与电源参数 | 3.2：`-Hidden`、`-AllowStartIfOnBatteries`、`-DontStopIfGoingOnBatteries`、trigger 2099 占位、`-ExecutionTimeLimit 0`；3.3 手动 `Start-ScheduledTask`；3.2 附设置核对命令 |
| 只读监控 | 3.4：只读读取 JSONL 行数与日志尾、任务状态；写明不做写操作、撕裂尾行处理 |
| 跑完先读结果再 Unregister | 3.5：逐路 rc 与日志尾、JSONL 聚合、污染检查、`--check-anchors` 复验、最后 `Unregister-ScheduledTask` 并核对无残留 |
| 验收口径（各路 rc0 + 并集全抓 + 每锚还原复跑全绿 + 指纹污染通过 + 重试留痕） | 第四节 7 行验收表 + 耗时口径 |
| 何时不该并行 | 第五节 6 条：清洁窗口被占用（不得与其它测试并行）、单进程内多锚不可拆、单进程验收口径、资源不足、锚表或 SUITES 刚改、定点验证 |
| 实测数据（51 分 56 秒 vs 2.7 小时） | 第六节：逐路结果表、汇总、耗时与加速比、重试 3 次明细、证据来源 |

### 2.3 命令示例的本机演练（PowerShell 5.1）

未实际注册计划任务（原因见五.6），但把文档里的注册、启动、收尾片段拆开做了参数与端到端演练：

- 计划任务对象：`New-ScheduledTaskSettingsSet -Hidden -AllowStartIfOnBatteries
  -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)` 实测返回
  `Hidden=True`、`DisallowStartIfOnBatteries=False`、`StopIfGoingOnBatteries=False`、
  `ExecutionTimeLimit=PT0S`；`New-ScheduledTaskTrigger -Once -At ([datetime]'2099-12-31 23:59:00')`
  的 `StartBoundary` 为 `2099-12-31T15:59:00Z`（本地 23:59，UTC+8）。
- 启动脚本生成：`Set-Content -Encoding utf8` 生成的四路启动脚本带 UTF-8 BOM（首字节
  239,187,191），内含的仓库中文路径在 `powershell.exe -File` 下可正确 `Set-Location`；以
  `--check-anchors --from=1 --to=2` 端到端跑通，日志尾行为「锚点校验：2/2 通过」与
  `EXIT_CODE=0`，中文无乱码。
- 聚合片段：用 4 个合成 JSONL（12 行、126 条模拟记录之外的字段同真实 schema）验证 3.5 的
  PowerShell 聚合代码语法与字段读取，记录数、唯一锚号、caught、applied、environmental、
  restore 三项、retries 计数、重叠与缺失、suitesHash 分组均按预期输出。
- 结论：文档命令在本机 PowerShell 5.1 可执行；注册动作是标准 cmdlet 组合，未实际建任务。

### 2.4 回归与验证集合

| 命令 | 结果 |
| --- | --- |
| `node --check test/test-mutation.mjs` | 通过 |
| `node test/test-mutation.mjs --check-anchors` | 127/127 通过（改动前后各一次） |
| `node test/test-badge-integration.mjs` | 通过 86 项，失败 0 项（含 docs 里 `node test*.mjs` 命令指向存在文件的机检，覆盖新页） |

未跑全量变异闸：本工位只改头注释与新增文档，锚表、套件表、抓取判定、指纹与污染检查代码零改动；
`--check-anchors` 与 docs 命令机检已覆盖改动面。全量闸约 52 分钟且需独占清洁窗口，当前批次
其它工位在写 `lib/tools.mjs`，不具备窗口。

### 2.5 实测数据来源

51 分 56 秒、单跑外推 2.7 小时、四路分区、127 锚、重试 3 次（M65/M106/M127）等数字均引用
`reports/mutation-gate.md` 第六节（A 批 V 工位四路并发实测：逐路结果表、JSONL 字段、重试逐条
记录、清洁窗口核对），未在本工位重复测量，也未改写来源数字。

## 三、文件

写入清单：

- `test/test-mutation.mjs`：头注释新增「并行跑法」段（+13 行注释；文件 sha256 由
  `aed15005dd8f1c72e39f2f73e522e5f3d7aa731d5443f91964912ecebe786033` 变为
  `6a8f76a6615df5e7c5be14820b092e08942da47d29761ba2fa60011dfe0c4f16`；正文 sha256 不变）。
- `docs/MUTATION-PARALLEL.md`：新建，303 行。
- `reports/fix-b4-parallel.md`：本报告。

只读清单：

- `test/test-mutation.mjs` 正文（参数解析、`--check-anchors`、`--resume`、JSONL 记录字段、
  污染检查、暗雷重试逻辑）——只读引用，未改。
- `reports/mutation-gate.md` 第六节（实测数据来源）。
- `test/TEST-PLAN.md` §6.9/§11.3（操作口径补充）。
- `test/test-badge-integration.mjs`（docs 里 node 命令机检实现，用于验证新页不破坏既有断言）。
- `docs/PACKAGE-README.md`、`docs/FLOW-COVERAGE.md`（判断新页取舍与漂移登记，未改）。
- `AGENTS.md`（自动注入，只读）。

未改：`lib/`、`client.js`、`package.json`、`AGENTS.md`、`update.md`、`test/` 其它文件、`docs/`
既有页。

## 四、决策

1. **新建 docs/MUTATION-PARALLEL.md，不并入既有页**：docs/ 现有页均为规范/快照类
   （CONFORMANCE、FLOW-COVERAGE、PACKAGE-README、TIER-ROUTING、RANGE-PLAN、SPLIT-PLAN 等），
   没有测试操作页；最接近操作口径的 test/TEST-PLAN.md 位于 test/（.gitignore 开发态目录，
   且本工位写域只含 `test/test-mutation.mjs`）。故入库操作手册独立成页，并在脚本头注释指向，
   形成「脚本入口 → 操作手册」单向引用；机制细节不复述，避免与脚本注释二次漂移。
2. **头注释只增不改**：保留既有「抗中断跑法」段原文，新增并行段沿用同一体例（计划任务参数、
   结果文件、退出码）；用正文 sha256 证明零代码改动。
3. **验收口径写成「每路 rc0 + 聚合」**，不写成单进程连续 rc0：与 A 批 lead 裁决及
   `reports/mutation-gate.md` §6.8-5 一致；同时把任务书要求的五要素（并集全抓、每锚还原复跑
   全绿、指纹污染检查通过、重试留痕逐条、各路 rc0）逐条落成表格。
4. **不适用场景扩展为 6 条**：任务书两条硬边界（独占清洁窗口、单进程内多锚不可拆）之外，补充
   单进程验收口径、资源不足、锚表或 SUITES 刚改动、定点验证四类；后四类均从脚本机制与本机
   实测代价推导，不改变前两条的硬约束地位。
5. **命令示例按 PowerShell 5.1 实测口径写**：`-Hidden` + 两个电源参数、trigger 2099 占位、
   手动 `Start-ScheduledTask`、先读结果再 `Unregister`；并补「UTF-8 BOM」编码提示（本仓库路径
   含中文，无 BOM 的 UTF-8 脚本在 PS 5.1 下会被按 ANSI 解码）。生成脚本经端到端演练；未实际
   注册任务，避免在当前批次并发写码期间创建真实长跑任务。
6. **数据只引用不重测**：实测数字以 `reports/mutation-gate.md` 第六节为准，文档注明来源与适用
   条件（32 核 / 127 锚 / SUITES 27），避免文档与来源各写一份数字后漂移。

## 五、未解决问题

1. **既有文档的锚数漂移**：`docs/PACKAGE-README.md` 仍写「36 个变异锚点」、
   `docs/FLOW-COVERAGE.md` 仍写「36/36 全抓」，与当前 127 锚不符（历史快照）。不在本工位三个
   验收块内，按最小改动纪律未改；建议后续 doc-sync 批次统一更新或标注快照日期。
2. **新页没有入站链接**：docs/ 无索引页，根 README 不在本工位写域；当前发现路径为「脚本头注释
   指向 + docs/ 目录浏览」。建议后续在 docs/PACKAGE-README.md 测试章节加一行链接。
3. **worktree 隔离（Issue#1 M2）未落地**：本页明确并行闸只依赖清洁窗口、不需要 worktree；
   「运行窗口内必须修改 lib/ 或 test/」的场景仍无隔离方案。
4. **路数与加速比曲线未实测**：4 路数据来自 32 核机器；3 路或更多路在其它机器上的墙钟、
   性能断言抖动率与重试率未测，文档只给 4 路实测与估算口径。
5. **未跑全量变异闸**：理由见 2.4；若审阅要求「文档批次也跑全量」，需另开约 52 分钟独占窗口，
   并等当前写码工位结束。
6. **过程事故（已闭环）**：排查脚本参数时误执行 `node -e "import('./test/test-mutation.mjs')"`，
   触发了无参全量跑，约 2 分钟内用 `job_kill` 终止；核验无仓库文件写入（`find -newermt` 为空）、
   插件目录 sha 仍为改动前的 `aed15005…`、无残留 node 进程与临时目录。该次未产生任何结果或
   证据，未被采用；此后未再启动任何闸。
7. **运行窗口环境注记**：本工位执行期间 B3 工位在改 `lib/tools.mjs`（`git status` 显示 M），
   本工位只做只读验锚与文档写入，未启动并行闸，不涉及清洁窗口前提；若后续要按新文档实跑并行闸，
   须等全部写码工位结束。

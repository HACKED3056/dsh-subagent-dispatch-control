# W6：变异闸断点续跑与 SUITES 扩充

- 工位：w6-gate-tool（task-70，A 类修复批次 W6）
- 日期：2026-12-08
- 写域：`test/test-mutation.mjs`（本地工具，test/ 在 .gitignore）、`reports/fix-a-gate-resume.md`
- 硬约束核对：未改 `lib/`、`client.js`、`package.json`；抓取判定、还原复跑重试语义、指纹 / 污染检查逐字未改；锚表 117 条未增删。

## 一、结论

三项验收全部完成：

1. **每锚落盘 + 断点续跑**：新增 `--results-file=<jsonl>`、`--resume` 与 `--from=N` / `--to=N`（可选块落地，不是放弃）；每锚完成（生效/未生效）即 `appendFileSync` 追加一行 JSON；`--resume` 启动时读已有结果、校验锚表与套件表未漂移后跳过已完成锚，环境性失败 / 还原失败 / 撕裂尾行不跳过（重跑）。
2. **SUITES 21 → 27**：`test/test-gap-{gates,tier,workflow,runtime,notice,client}.mjs` 全部加入，W1 的 M118 与 W2 的 M119/M120 入组后不会再被全量闸判「未抓到」。
3. **自测与验收**：`--check-anchors` **117/117**；真实单锚跑（`--only=M117`）抓取 1/1、rc=0；真实杀进程中断后 `--resume` 跳过已完成锚、只补跑剩余锚、rc=0（已完成锚未重跑）；分批逗号列表、区间语法、各类校验拒绝均有实测输出（见第二节）。

关键数字（实测）：

- 单锚耗时：旧 21 套件口径 **28 秒/锚** → 新 27 套件口径 **73–78 秒/锚**（约 2.7 倍；每锚要跑两轮全部 SUITES，这是直接代价）。
- 基线（未变异副本）耗时：旧 14 秒 → 新约 33–36 秒。
- 全量 117 锚按此口径外推约 **2.5 小时**（历史 113 锚全量实测 44 分 09 秒，≈23.4 秒/锚，与本口径旧值一致）；因此下一批全量闸务必用「分批 + 计划任务 + `--results-file`/`--resume`」，被终止时只丢当前锚，续跑不重跑已完成锚。

## 二、证据

### 2.1 新增参数与落点（`test/test-mutation.mjs`）

| 参数 | 行为 | 落点 |
| --- | --- | --- |
| `--results-file=<path>` | 每锚完成即 `appendFileSync` 追加一行 JSON（生效锚与未生效锚都写）；目录不存在时自动创建；相对路径按调用时 cwd 解析 | `appendResultLine`（L2017）；写入点 L2370（未生效）、L2458（生效） |
| `--resume` | 读已有结果、校验后跳过已完成锚；必须配合 `--results-file`（否则 rc=2） | L2130 起 |
| `--from=N` / `--to=N` | 按锚号区间过滤（含端点），与 `--only` 同时给出时取交集；非法值 / from>to → rc=2 | L2064 起参数解析 |
| `--help` | 用法自述（含抗中断跑法提示） | L2072 |

默认行为不变：不带新参数时与旧版逐字一致（不写任何文件、不改判定）。

### 2.2 JSONL 字段定义（每行一个锚）

必选（任务书字段）：`id` / `file` / `applied` / `caught` / `caughtSuites[]` / `caughtAssertions`（字符串，抓到的断言名以 ` / ` 连接，与终端表格同款）/ `environmental` / `restore.restored` / `restore.libIntact` / `restore.recheckGreen` / `restore.retries[{firstFailure, secondGreen}]` / `ts`（ISO 时间）。

附加字段（只为续跑校验与耗时统计，不改变任何判定）：`anchorHash`（file+find+replace 的 sha256 前 16 位）、`suitesHash`（SUITES 全表 sha256 前 16 位）、`runId`（时间+进程号，同一次运行的行共享）、`durationMs`（该锚耗时，含两轮套件+还原复跑）。

语义补充：未生效锚没有施加变异，`restore.restored/libIntact` 记 `true`（无需还原即保持真实）、`recheckGreen` 记 `null`（未执行还原复跑）；应用层以 `applied` 优先判读。

真实样例（中断前已完成锚 + 续跑补跑锚，两行来自同一结果文件）：

```json
{"id":"M116","file":"lib/workflow-plan.mjs","applied":true,"caught":true,"caughtSuites":["test/test-plan-gate.mjs","test/test-command-dispatch.mjs"],"caughtAssertions":"§18a.1 … …等 8 条 / §10.1 … §10.5 …","environmental":false,"restore":{"restored":true,"libIntact":true,"recheckGreen":true,"retries":[]},"ts":"2026-12-08T10:36:34.084Z","anchorHash":"bc38110702b6a5cd","suitesHash":"6da3aecb09eea86d","runId":"2026-12-08T10-34-38-984Z-41252","durationMs":76177}
{"id":"M117","file":"lib/tools.mjs","applied":true,"caught":true,"caughtSuites":["test/test-plan-gate.mjs","test/test-command-dispatch.mjs"],"caughtAssertions":"§18a.5 … / §10.3 … §10.5 …","environmental":false,"restore":{"restored":true,"libIntact":true,"recheckGreen":true,"retries":[]},"ts":"2026-12-08T10:38:36.593Z","anchorHash":"0ee0458ab5fbacf4","suitesHash":"6da3aecb09eea86d","runId":"2026-12-08T10-36-47-446Z-40860","durationMs":73111}
```

（样例中的长断言串在报告中用「…」截断，原文件为完整字符串；结果文件属临时证据，自测后已清理。）

### 2.3 续跑语义

启动顺序：参数解析 → 读 `--results-file` 并校验 → （全部选中锚已完成则直接出汇总，不复制、不跑基线）→ 前置检查 + 指纹 → 复制临时副本 → 基线 → 逐锚。

- **跳过条件**：该锚在结果文件中有记录且「可信完成」——`environmental !== true`，生效锚的 `restore` 三项均不为 `false`（`recheckGreen` 为 `null` 的未生效锚按确定性完成处理）。
- **不跳过（重跑）**：环境性失败（spawn 被拒，结果不可信）；还原 / lib 指纹 / 还原复跑任一为 false；结果文件缺失该锚（例如新入组锚）。
- **不改判定**：跳过只减少「要跑的锚」，抓取判定、还原复跑重试、指纹 / 污染检查的代码路径一字未动；汇总计数 = 续跑前已完成 + 本次新增，退出码口径沿用旧版（还原/环境问题 → 2；未生效或未抓到 → 1；全抓到 → 0）。
- **校验拒绝**（任一命中即 rc=2，绝不静默跳过）：
  - 结果文件含当前锚表不存在的锚号（未知锚号）；
  - 同一锚的 `anchorHash` 与当前锚不一致（find/replace/file 漂移）；
  - `suitesHash` 与当前 SUITES 不一致（套件表变化，旧结果抓取口径不可比）；
  - 记录缺少 `anchorHash`/`suitesHash`（旧格式或手工编辑，无法校验）；
  - JSONL 中间行损坏（只容忍被杀死时撕裂的**最后一行**，忽略该行并重跑该锚）。
  - 当前锚表新增而结果文件没有记录的锚**不算漂移**：正常补跑新锚（对应 M118-M120 后续入组场景）。

实测拒绝矩阵（均为秒级，校验在复制与基线之前完成）：

```
未知锚号：✗ 续跑校验失败：结果文件含当前锚表不存在的锚号：M999（锚表已增删，拒绝续跑）  rc=2
锚语义漂移：✗ 续跑校验失败：锚 M1 的锚语义已漂移（file/find/replace 与落盘时不一致），拒绝续跑  rc=2
套件表变化：✗ 续跑校验失败：套件表已变化（当前 SUITES 指纹 …，记录为 …），旧结果的抓取口径不可比，拒绝续跑…  rc=2
中间行损坏：✗ 结果文件损坏（第 2 行不是合法 JSON）；拒绝续跑，不静默丢弃。  rc=2
撕裂尾行：已有记录 1 条；选中锚 2 个，跳过可信完成 1 个；注意：结果文件最后一行被截断…该锚将重跑  （继续执行）
```

### 2.4 真实中断续跑实测（27 套件口径）

```
第一跑：node test/test-mutation.mjs --only=M116,M117 --results-file=test/.w6-res-kill4.jsonl
  → M116 完成（1 行落盘，durationMs=76177）后被 Stop-Process 强杀；结果文件 1 行，只有 M116；M117 未落盘
续跑：  node test/test-mutation.mjs --only=M116,M117 --results-file=test/.w6-res-kill4.jsonl --resume
  输出：已有记录 1 条；选中锚 2 个，跳过可信完成 1 个；跳过锚号：M116
        本次变异数：1 / 全量 117（--only 过滤；--resume 跳过 1 个已完成锚）
        本锚耗时：73.1 秒；退出码 0：全部变异被抓，测试网有效。
  最终结果文件：M116（runId 以 41252 结尾，第一跑）+ M117（runId 以 40860 结尾，续跑），M116 只有一行 = 未重跑
```

续跑全部完成后再跑一次（不中断）会走提前退出路径：

```
续跑模式：选中锚均已有可信结果，本次无需重跑（2 个锚）。
抓取率：2/2（汇总：本次新增 + 续跑前已完成，数据源 …）
退出码 0（续跑汇总：全部变异被抓，测试网有效）
```

（Windows 细节：MSYS bash 的 `kill -9 $!` 对本场景不生效，实测用 `powershell Stop-Process -Id <runId 里的进程号> -Force` 才真正终止。）

### 2.5 其余自测

```
node test/test-mutation.mjs --check-anchors                                   → 锚点校验：117/117 通过
node test/test-mutation.mjs --check-anchors --from=115 --to=117              → 锚点校验：3/3 通过
node test/test-mutation.mjs --check-anchors --only=M1,M2                     → 锚点校验：2/2 通过
node test/test-mutation.mjs --only=M117 --results-file=<tmp>                 → 抓取率 1/1，rc=0，本锚耗时 78.4 秒，基线全绿
node test/test-mutation.mjs --only=M116,M117（被杀）→ --resume（见 2.4）      → rc=0，跳过 M116 只跑 M117
node test/test-mutation.mjs --resume                                         → rc=2「必须配合 --results-file」
node test/test-mutation.mjs --from=abc                                       → rc=2（非法锚号）
node test/test-mutation.mjs --from=117 --to=1                                → rc=2（区间反序）
```

另用「单套件夹具副本」（仅把 SUITES 临时缩成 test/test.mjs，不入库、测后删除）先验证了新逻辑本身：单锚落盘、`--resume` 跳过与全部完成提前退出、未知锚号/漂移/套件表变化/中间行损坏拒绝、撕裂尾行容忍、杀进程后 1 行落盘再续跑，全部符合预期；随后在 27 套件口径下重做真实验收（本节数字均来自真实工具）。

### 2.6 SUITES 扩充与耗时对比（实测）

| 口径 | 基线耗时 | 单锚耗时 | 说明 |
| --- | --- | --- | --- |
| 旧 21 套件 | 14 秒（`--only=NOPE` 空选择实测） | 28 秒（42 秒 − 14 秒） | 与历史 113 锚 44 分 09 秒 ≈23.4 秒/锚一致 |
| 新 27 套件 | 约 33–36 秒（单锚 118 秒 − 锚内 78.4 秒 − 启动/复制） | 73–78 秒（M117 78.4、M116 76.2、续跑 M117 73.1） | 每锚两轮全部套件，直接代价 +约 48–50 秒/锚 |
| 全量 117 锚外推 | — | — | 约 2.5 小时（新口径）；旧口径约 55 分钟 |

耗时上升来源：6 个 gap 套件里含 spawn 子进程与临时 git 仓库夹具的用例（如 test-gap-client），单轮新增约 20–23 秒，两轮即约 45 秒/锚。是在所必需的代价：W2 已实测，SUITES 不含 gap 套件时 M118/M119/M120 会被判「未抓到」。

### 2.7 计划任务抗中断跑法（已写入脚本文件头注释）

```powershell
# 一次性注册（trigger 用 2099 占位，不自动触发；-Hidden 防误关窗口，电池/合盖待机不停）
$action = New-ScheduledTaskAction -Execute 'C:\Program Files\nodejs\node.exe' `
  -Argument 'test\test-mutation.mjs --results-file=test\.mutation-results.jsonl --resume' `
  -WorkingDirectory 'D:\桌面\github上传\dsh-subagent-dispatch-control'
$trigger = New-ScheduledTaskTrigger -Once -At '2099-01-01T00:00:00'
$settings = New-ScheduledTaskSettingsSet -Hidden -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 8)
Register-ScheduledTask -TaskName 'dsh-mutation-gate' -Action $action -Trigger $trigger -Settings $settings
# 手动启动
Start-ScheduledTask -TaskName 'dsh-mutation-gate'
# 跑完：先读 test\.mutation-results.jsonl（行数与锚号集合完整）确认结果，再注销任务
Unregister-ScheduledTask -TaskName 'dsh-mutation-gate' -Confirm:$false
```

分批跑法：每批用现有 `--only=Mxx,Myy,…` 逗号列表（如 b1=M1–M20），同一 `--results-file` 续跑；某批被终止后原命令加 `--resume` 重跑即可，已完成锚不重跑。

## 三、文件

只读清单（未改动）：`lib/` 全部、`client.js`、`package.json`、`test/` 下除 test-mutation.mjs 外的全部套件、`AGENTS.md`、`docs/`。

写入清单：

- `test/test-mutation.mjs`（唯一代码改动：SUITES + 落盘/续跑/区间/帮助，行数 2216 → 2586）
- `reports/fix-a-gate-resume.md`（本报告）

临时文件（已清理）：`test/.w6-*` 夹具与结果文件、`/tmp/w6-*.log` 日志。

## 四、决策

1. **校验严格但保留新增锚**：锚语义漂移与套件表变化一律拒绝（旧结果与新表混算会让「抓取率」失真）；当前锚表新增而结果文件没有的锚不算漂移，正常补跑。这正是 M118-M120 后续入组 + 旧结果文件的场景。
2. **跳过条件 = 可信完成**：环境性失败与还原失败必须重跑（结果不可信）；未生效锚是确定性完成结果，跳过（锚表漂移由 anchorHash 校验兜住）。
3. **额外字段**：`anchorHash`/`suitesHash`/`runId`/`durationMs` 只服务于校验与耗时统计，不改任何抓取/还原判定；任务书要求的字段全部保留。
4. **与既有 `--only` 的关系**：`--only` 仍是主选择器；`--from/--to` 是附加过滤，两者同时给出取交集；`--resume` 在交集结果上再排除已完成锚。`--check-anchors` 优先级最高（只校验 find 串、不写结果文件、不读续跑文件），`--resume` 在 check 模式下自动忽略。
5. **追加而非截断**：不带 `--resume` 时若结果文件已存在且非空，按追加写入并打印提示（可用 `runId` 区分轮次）；避免误删历史证据，是否干净重跑由调用方决定。
6. **退出码口径不变**：续跑汇总沿用旧版（还原/环境 → 2，未生效/未抓到 → 1，全抓到 → 0）；提前退出路径同样按已落盘结果计算，不因「没跑」而默认 0。
7. **不改判定**：新逻辑只在外围包一层「是否跳过/是否落盘/汇总口径」，抓取判定、还原复跑重试语义、指纹与污染检查零改动；锚表 117 条零增删。

## 五、未解决问题

1. **全量闸耗时显著上升**：新口径 117 锚约 2.5 小时。建议下一批全量闸一律「分批 + 计划任务 + `--results-file`/`--resume`」；若需要压缩耗时，只能通过减少每锚套件轮次或调整 gap 套件成本，属 lead 裁决范围（不得靠放宽判定换时间）。
2. **并发窗口的污染检查误报**：自测期间 W3/W4/W5 并行写 `lib/`、`client.js` 等，污染检查按设计报红（rc=2）并列出变化文件（实测为 `client.js`、`test/test-client.mjs`、`test/test-badge-client.mjs`）。这不是工具回归；正式全量闸须在清洁窗口跑（R / V 工位已按此排期）。
3. **旧结果文件不可续用**：SUITES 变化后旧 21 套件口径的结果文件会被 `suitesHash` 校验拒绝（提示换新文件重跑），属预期；历史 `reports/mutation-gate.md` 里的旧轮次结果仍只作历史记录。
4. **Windows 终止进程的方法**：MSYS bash 的 `kill` 对 node 子进程不生效，已改用 `Stop-Process -Id <pid>`；后续无人值守脚本若要主动中止，需按此口径实现（本次只是自测手段，不影响工具本身）。
5. **test/ 仍 gitignored**：本工具与结果文件不入库，发版包不含；若需长期保留续跑能力，需按 AGENTS.md 既定策略处理（test/scripts 脱敏入库或发版刷新归档，策略待定）。

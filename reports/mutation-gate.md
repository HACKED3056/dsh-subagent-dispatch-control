# 工位报告：V 四锚入组与 117 锚全量变异闸（TEST-DOC 阶段 4）

- 工位：V（原 i2-tier 续接，任务板 task-57）
- 任务：M114-M117 入组 `test/test-mutation.mjs`；117 锚全量变异闸；写本报告
- 状态：**未完成收尾（按 lead 裁决转交新 owner）**。入组部分已完成并验证；全量闸三次达到 117/117 抓取但 rc=2（单锚还原复跑偶发红，环境性）；按 lead 裁决 A 已实现「仅还原复跑一次重试」，未等待一次完整 rc0 验证即被要求收尾（run6 在 6/117 时被叫停）。**本行为前任交接时的历史状态；最终完成状态见下方 run9 / run10 / 最终完成三行、§2.8 与 §五第 11 条**
- 输出口径：中文、无 emoji、不加感叹号；`lib/` 与 `client.js` 零改动；写域仅 `test/test-mutation.mjs` 与本报告
- 新 owner 续接（v-gate，2026-12-08）：前任移交的入组、重试、诊断与报告内容已复核并沿用；run7/run8 两次环境侧终止记录见 §2.3，M1 重试留痕与根因补充见 §2.5，机器稳定性风险与最终跑法见 §五。
- run9（分离进程跑法，2026-12-08 11:38:16 起）：57/117 锚后于 12:03 因机器进入新型待机（合盖）被终止，未取得完整结果；记录见 §2.3、§2.6 与 §五第 8 条。
- run10（电源安全版分离进程跑法，2026-12-08 13:04:02 起）：28/117 锚后于 13:24:47 因可见 cmd 控制台窗口收到 Ctrl+C/被关闭被终止（0xC000013A），未取得完整结果；记录见 §2.3、§2.7 与 §五第 10 条。
- 最终完成（v-gate，2026-12-08 15:00）：按 lead 仲裁 + 用户同意的「分批聚合」验收口径完成 6 批（b1-b6）各自 rc0，汇总 117/117 被抓、0 未生效/环境失败/未抓到、117/117 锚还原复跑全绿、每批指纹与污染检查通过、重试留痕 3 次（M37/M38/M54）；逐批明细见 §2.8 与 §五第 11 条。

## 一、结论

1. M114-M117 四个锚已入组 `test/test-mutation.mjs`（锚表 113 → 117）：
   - M114：F8 围栏跳过分支（`lib/workflow-plan.mjs:` 围栏开栏识别）。
   - M115：F8 契约句双表示引导（`lib/tools.mjs` 的 PLAN_STRUCTURE_CONTRACT 子串）。
   - M116：F9 解析器摘要捕获（`lib/workflow-plan.mjs` 的 `node.summary` 赋值）。
   - M117：F9 树渲染摘要段（`lib/tools.mjs` formatPlanWorkflowTree 的 summary 读取）。
   - 入组前四锚均实测：find 恰好命中 1 次、落在代码行（非注释假锚）、替换后 `node --check` 语法合法；入组后 `--check-anchors` = **117/117 通过**（多次复验）。
2. 四锚定点抽验（`--only=M114,M115,M116,M117`）：**4/4 被抓**，rc0；每锚实际抓到的套件与断言见第二节。
3. 全量闸（无重试版）共完整跑过 1 次、两次中途叫停；完整那次的结论是「抓取率 117/117，但 rc=2」。rc2 的唯一原因不是抓取失败、不是污染、不是 lib 残留，而是「还原复跑」每轮恰好一次单锚偶发红：run2 落在 M88、run3 落在 M21、run4 落在 M56（run4 诊断显示 red 在 `test/test.mjs`，1752 条中 1 条失败，与锚无关）；每次还原行均为「lib/ 指纹与初始一致」，插件目录污染检查全部通过。
4. 复现实验：在 CPU 负载下独立跑 `test/test.mjs` 8 次，全部 1752/1752 绿；表明该偶发红频率约 0.4%/次（约 1 次/整闸），属环境性瞬时抖动，不是锚表或实现问题。
5. 按 lead 裁决 A 已实现「还原复跑允许一次重试」：重试只作用于还原复跑层，抓取判定、lib/ 指纹、插件目录污染检查均不重试、不放松；每次触发重试的锚号与两次结果打印留痕（`还原复跑重试留痕`）。该改造已通过语法检查与 `--check-anchors` 117/117，但**尚未有一次完整全量闸验证**（run6 在 6/117 处被要求收尾叫停）。
6. 现场交接状态：`test/test-mutation.mjs` 当前包含 117 锚 + 还原复跑重试 + 诊断输出；git 无 lib/client 残留；task-57 保持 in_progress 未 complete，待 lead reassign 新 owner 完成 rc0 收尾。
7. 最终验收（2026-12-08，lead 仲裁 + 用户同意改口径）：验收由「单进程全量 rc0」改为「6 批各自 rc0 + 汇总」；6 批 b1-b6 全部 rc0，汇总 117/117 被抓、0 未生效/环境失败/未抓到、117/117 锚还原复跑全绿、每批 lib 指纹与污染检查通过；重试留痕共 3 次（M37/M38/M54，均第一次红→重试全绿）；逐批明细见 §2.8。
8. 分批期间全程宿主外分离进程（Windows 计划任务，Hidden=True、电源设置 DisallowStartIfOnBatteries=False / StopIfGoingOnBatteries=False），每批完成后先读日志与 LastTaskResult 再 Unregister；批次之间无任何其它测试运行；`lib/` 与 `client.js` 全程零改动；最终 `--check-anchors` 仍 117/117。

## 二、证据

### 2.1 入组验证（本工位实测）

| 检查 | 结果 |
| --- | --- |
| 四锚 find 命中次数（逐条 grep / 脚本核对） | 均恰好 1 次，命中行：M114 `lib/workflow-plan.mjs:330`、M115 `lib/tools.mjs:459`、M116 `lib/workflow-plan.mjs:473`、M117 `lib/tools.mjs:671` |
| 命中行是否代码行（非注释） | 四条均非 `//` / `*` / `/*` 开头，非假锚 |
| 替换后 `node --check` | 四条均 rc0（合法） |
| `node test/test-mutation.mjs --check-anchors` | 117/117 通过 |
| `--only=M114,M115,M116,M117` | 抓取率 4/4，退出码 0 |

### 2.2 四锚实际抓取（来自 run2 全量日志）

| 锚 | 抓到套件 | 抓到断言（摘要） | 还原复跑 |
| --- | --- | --- | --- |
| M114 | test/test-plan-gate.mjs | §17a.7、§17c.3、§17d.1、§17d.3（4 失败） | 全绿 |
| M115 | test/test-plan-gate.mjs | §5g.1e2、§17b.1、§17b.3、§17b.4 等 6 条 | 全绿 |
| M116 | test/test-plan-gate.mjs、test/test-command-dispatch.mjs | §18a.1/§18a.2/§18a.5/§18b.1/§18b.4/§18d.1/§18d.2/§18e.1（8 条）+ §10.1/§10.3/§10.4/§10.5（4 条） | 全绿 |
| M117 | test/test-plan-gate.mjs、test/test-command-dispatch.mjs | §18a.5、§18d.2（2 条）+ §10.3/§10.4/§10.5（3 条） | 全绿 |

### 2.3 历次全量闸记录（如实登记，含叫停）

| 轮次 | 命令版本 | 结果 | 说明 |
| --- | --- | --- | --- |
| run1 | 无重试 | 被 kill（无日志） | 后台命令 `tee` 输出未落盘（工具侧异常），约 45 锚进度时主动 kill；改用 `> 日志文件 2>&1` 后重跑；kill 后 `git diff -- lib/ client.js` 为空 |
| run2 | 无重试 | 抓取率 117/117，rc=2，耗时 3163 秒（约 52 分 43 秒） | 偶发红在 M88（还原复跑未全绿）；其余锚全绿；污染检查全部通过；`lib/` 指纹与初始一致 |
| run3 | 无重试 | 被 kill（必 rc2） | M21 出现还原复跑未全绿；继续跑必 rc2，按省时原则 kill；kill 后残检干净 |
| run4 | 无重试（含诊断输出） | 被 kill（必 rc2） | 偶发红在 M56，诊断定位为 `test/test.mjs`（失败 1 条）；kill 后残检干净 |
| run5 | 无重试 | 被 kill（按 lead 裁决 A） | lead 裁决切换重试版，run5 在 15 锚处 kill；kill 后残检干净 |
| run6 | 还原复跑一次重试版 | 被 kill（按时收尾） | 在 6/117 锚处被 lead 要求收尾叫停；期间无重试触发、无异常；kill 后残检干净 |
| run7 | 还原复跑一次重试版（新 owner v-gate） | 被外部静默终止（非闸结论） | START 11:06:32，11:18:01 终止（运行 689 秒），21/117 锚（M1-M21 全部被抓且还原复跑全绿）；wrapper 写入 `EXIT:1`/`END`，无 stderr 异常、无未生效/环境失败/污染；旧宿主进程 19664 当时仍存活（11:16:57 在、11:26 仍服务工具调用），故非整宿主重启，机制未定；重试触发 0 次；日志 `%TEMP%/mutation-gate-v-run7.log`（596 行） |
| run8 | 还原复跑一次重试版（新 owner v-gate） | 被宿主重启终止（非闸结论） | START 11:30:24，最后一次写日志 11:33:00（运行 156 秒），6/117 锚（M1-M6 全部被抓且还原复跑全绿）；日志无 `EXIT`/`END` 行；死亡时刻与 DSH 宿主重启吻合（当前宿主进程 StartTime 11:33:15-11:35:01，旧宿主消失，OS LastBootUpTime 仍为 12-07 23:06，未整机重启）；M1 触发 1 次重试（见 2.5）；日志 `%TEMP%/mutation-gate-v-run8.log`（195 行） |
| run9 | 还原复跑一次重试版（新 owner v-gate，宿主外分离进程） | 被机器进入新型待机终止（非闸结论） | START 11:38:16（Windows 计划任务 `dsh-mutation-gate-v9` 启动，node runner PID 33408，父进程 svchost.exe，脱离 DSH 进程树）；日志最后写入 12:03:13（运行 1497 秒），57/117 锚完成（M1-M57 全部被抓且还原复跑全绿，M1 一次重试留痕）；进程在 12:03:38 系统进入新型待机（合盖）前后被终止，日志无 `EXIT`/`END`；DSH 宿主未重启（进程 StartTime 仍为 11:33:15-11:35:01、GUI 端口不变）；计划任务设置 `DisallowStartIfOnBatteries=True`、`StopIfGoingOnBatteries=True`，任务状态 Ready、LastTaskResult=2147943467；日志 `%TEMP%/mutation-gate-v-run9.log`（1547 行） |
| run10 | 还原复跑一次重试版（新 owner v-gate，宿主外分离进程，电源安全设置） | 被控制台 Ctrl+C/窗口关闭终止（非闸结论） | 计划任务 `dsh-mutation-gate-v10`，Settings 实测 `DisallowStartIfOnBatteries=False`、`StopIfGoingOnBatteries=False`；LastRunTime=13:04:02，日志最后写入 13:24:47（运行 20 分 45 秒），28/117 锚完成（M1-M28 全部被抓且还原复跑全绿，重试留痕 0 次）；日志末行出现字面 `^C`，任务 LastTaskResult=3221225786（0xC000013A STATUS_CONTROL_C_EXIT）；任务 Settings.Hidden=False（控制台窗口可见）、AllowHardTerminate=True；13:00-13:28 无 Kernel-Power 电源/合盖事件，DSH 宿主未重启，无 node 崩溃转储；日志 `%TEMP%/mutation-gate-v-run10.log`（780 行 + 字面 `^C`） |

补充复现实验：CPU 负载下独立跑 `node test/test.mjs` 8 次（每次独立 `DSH_TP_HOME` 临时目录），8/8 结果 `1752 通过, 0 失败`、rc0。

### 2.4 残留与清洁窗口证据

- 每次 kill 后均核对：`git diff --stat -- lib/ client.js` 为空（无变异残留）；`git status --porcelain` 中 `M TODO.md` 与各 `reports/*.md` 未跟踪项均为其它工位的文档改动，不属本工位写域，也未被闸读取或污染（插件目录污染检查覆盖的 WATCHED 清单全部通过）。
- 闸的安全机制本身保证 `lib/` 不被写：所有变异只发生在系统临时目录副本；运行前后插件目录 sha256 指纹比对全部通过。
- 清洁窗口声明：除本工位自身的全量闸/定点抽验外，未在窗口内启动其它测试；8 次复现实为诊断用最小复现，均在闸停止后执行。

### 2.5 新 owner（v-gate）续接与根因补充（2026-12-08）

- 续接基线复核（新 owner 实测）：`node test/test-mutation.mjs --check-anchors` = 117/117 通过；`node --check test/test-mutation.mjs` 通过；`git status --porcelain -- lib/ client.js` 与 `git diff --stat -- lib/ client.js` 均为空；无遗留测试进程、无遗留后台 job；前任落地的重试实现经六条硬边界逐条核验符合后未改动。
- 六条硬边界核验（`test/test-mutation.mjs` 现行行号）：重试只包住「还原后复跑」层（2085-2098）；只重试一次（单个 `if`，无循环）；两次复跑都红才判 restore 失败（2092、2100）；抓取判定只用首跑 `results`（2072-2074、2123-2131），未改一字；`lib/` 指纹只在还原后算一次（2077-2080），插件目录污染检查原样执行（2163-2174），均不重试不放松；留痕数组 `recheckRetryEvents`（2056）记录锚号与两次结果，并在 2177-2185 输出「还原复跑重试留痕」段。
- 关键新证据（run8 第 59 行，M1）：第一次还原复跑时 `test/test.mjs` 子进程崩溃（退出码 3221225477 = 0xC0000005 访问违规），重试一次即全绿；留痕原文为「还原：已写回原始内容，lib/ 指纹与初始一致；还原后复跑：全绿；【重试留痕】第一次未全绿（test/test.mjs（崩溃（退出码 3221225477）： ✓ [63] A-22-2 单条超长文件名：整份报告 ≤ 输入 × 1.5（修前 1.0264）））→ 重试一次：全绿」。该证据把前三轮 rc2 的偶发单锚红定位为「`test/test.mjs` 子进程环境性崩溃」，不是断言抖动；重试机制按设计生效（6 锚内即命中一次）。
- run7 与 run8 均为环境侧终止，不是 rc2，也不是锚表/实现/污染问题；两轮终止后 `git status --porcelain -- lib/ client.js` 与 `git diff --stat -- lib/ client.js` 均为空（无变异残留）。

### 2.6 分离进程跑法（run9）记录与终止原因（2026-12-08）

- 分离方式与进程树核对：用 Windows 计划任务（`Register-ScheduledTask`，动作＝node.exe 运行 `%TEMP%/dsh-gate-v9-runner.mjs`；runner 以仓库根为 cwd spawn `node test/test-mutation.mjs`，stdout+stderr 全量写 `%TEMP%/mutation-gate-v-run9.log`）。启动后实测：node runner `PID=33408`、`ParentProcessId=2976`、父进程名 `svchost.exe`（任务计划程序服务），不在 DSH 进程树内；任务 State=Running；日志 START 11:38:16。即分离进程确实脱离了 DSH 进程树，但没有脱离操作系统的电源/待机影响。
- 进度检查点：11:52:48 完成 M33（约 28%）；12:00:40 完成 M49（约 42%）；12:03:13 日志最后写入，完成 M57（约 49%），M58 进行中；57 锚全部「被抓 + 还原复跑全绿」。
- 终止现象：日志无 `EXIT`/`END`；12:14:59 复核无 node runner/test-mutation 进程（全机 node.exe 仅 3 个，均为 DSH 内部进程）、任务 State=Ready、LastTaskResult=2147943467（0x80071067）；DSH 宿主未重启（进程 StartTime 11:33:15-11:35:01、GUI 端口 59949 未变）；Application 日志 12:00-12:06 无新 WER/崩溃记录。
- 终止原因线索（系统日志）：12:03:38 `Microsoft-Windows-Kernel-Power 506` 系统进入新型待机（原因 Lid，合盖）；12:03:41 `105` 电源更改 + 新型待机进入/退出（AC/DC Display Burst Suppressed）；12:03:46 会话转换；12:03:51 待机连接断开；12:07:07 退出新型待机（原因 Lid）。该任务注册时带默认电源设置 `DisallowStartIfOnBatteries=True`、`StopIfGoingOnBatteries=True`，电源切换/待机会停止任务，与终止时刻吻合。
- run7/run8 窗口内（11:00-12:00）无 Kernel-Power 睡眠/合盖事件，只有 GPU RTD3 事件（11:16:15-21、11:31:08-14）；三次终止均发生在 GPU RTD3 事件后约 80-110 秒（11:16:21→11:18:01 为 100 秒；11:31:14→11:33:00 为 106 秒；12:01:52→12:03:13 为 81 秒）。该相关性未证实为因果，如实记录供后续判断。

### 2.7 电源安全版整跑（run10）记录与终止原因（2026-12-08）

- 注册与核对：注册脚本 `%TEMP%/dsh-gate-v10-register.ps1`（UTF-8 BOM，Parser 校验通过）；任务名 `dsh-mutation-gate-v10`，动作 `cmd.exe /c "node test/test-mutation.mjs > <log> 2>&1"`，工作目录＝仓库根；实测 Settings：`DisallowStartIfOnBatteries=False`、`StopIfGoingOnBatteries=False`；`LastRunTime=13:04:02`，启动后状态 Running。
- 分离核对：任务进程 `cmd.exe` PID 7388（父进程 svchost.exe，任务计划程序服务），其子 `node.exe` PID 22380（PPID=7388）执行 `test/test-mutation.mjs`；不在 DSH 进程树内。
- 进度：13:16:59 完成 18 锚（当时 CPU 负载 73%，速率约 42-44 秒/锚，明显慢于 run9 的 26 秒/锚）；13:24:47 日志停止，共完成 28/117 锚（M1-M28 全部被抓且还原复跑全绿，重试留痕 0 次，无未生效/环境失败）。
- 终止现象：任务状态 Ready；LastTaskResult=3221225786（0xC000013A，STATUS_CONTROL_C_EXIT）；日志末行出现字面 `^C`；任务 Settings.Hidden=False（控制台窗口可见）、AllowHardTerminate=True；13:00-13:28 无 Kernel-Power 电源/合盖事件；无新增 WER/崩溃转储（Application 13:24:38 的 WER 记录均为历史排队报告：BlueScreen/StarRail 等旧条目）；DSH 宿主未重启（进程 StartTime 11:33:15-11:35:01）。结论：本次终止最可能是该可见 cmd 控制台窗口收到 Ctrl+C 或被关闭（0xC000013A 与控制台事件一致），非电源/待机、非宿主重启、非 rc2。
- 下一版修正：计划任务 Settings 需加 `-Hidden`（隐藏控制台窗口）；并请用户确认 13:24-13:25 是否关闭过黑色命令窗口或按过 Ctrl+C。另本次全程 CPU 负载最高 73%，按约 44 秒/锚估算整跑需 75-90 分钟，需按更长窗口安排或择机在空闲时跑。

### 2.8 分批聚合最终结果（b1-b6，2026-12-08，lead 仲裁 + 用户同意新口径）

新验收口径（不再要求单进程全量 rc0）：6 批各自 rc0 + 汇总满足 117/117 被抓、0 未生效 / 0 环境失败 / 0 未抓到、每锚还原复跑全绿、每批 lib 指纹与污染检查通过、重试留痕逐次记录（锚号 + 两次结果）。

| 批次 | 锚范围 | 锚数 | rc | 抓取 | 未生效/环境失败/未抓到 | 还原复跑全绿 | 重试留痕 | 污染检查 | 起止（LastRunTime→日志末写） | 耗时 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| b1 | M1-M20 | 20 | 0 | 20/20 | 0/0/0 | 20/20 | 0 | 92 ✓ / 0 ✗ | 13:49:24→14:06:40 | 1036 秒（17 分 16 秒） |
| b2 | M21-M40 | 20 | 0 | 20/20 | 0/0/0 | 20/20 | 2（M37、M38） | 92 ✓ / 0 ✗ | 14:07:25→14:16:07 | 522 秒（8 分 42 秒） |
| b3 | M41-M60 | 20 | 0 | 20/20 | 0/0/0 | 20/20 | 1（M54） | 93 ✓ / 0 ✗ | 14:19:15→14:27:34 | 499 秒（8 分 19 秒） |
| b4 | M61-M80 | 20 | 0 | 20/20 | 0/0/0 | 20/20 | 0 | 92 ✓ / 0 ✗ | 14:30:04→14:38:11 | 487 秒（8 分 7 秒） |
| b5 | M81-M100 | 20 | 0 | 20/20 | 0/0/0 | 20/20 | 0 | 92 ✓ / 0 ✗ | 14:40:54→14:48:59 | 485 秒（8 分 5 秒） |
| b6 | M101-M117 | 17 | 0 | 17/17 | 0/0/0 | 17/17 | 0 | 92 ✓ / 0 ✗ | 14:51:54→14:58:50 | 416 秒（6 分 56 秒） |

- 汇总：6/6 批 rc0；117/117 被抓；0 未生效 / 0 环境失败 / 0 未抓到；117/117 锚「lib 指纹与初始一致 + 还原复跑全绿」；每批插件目录污染检查全部 ✓（0 ✗）；批次阶段总耗时 13:49:24→14:58:50 约 69 分 26 秒（含批次间注册/核对开销）。
- 重试留痕逐次记录（重试只作用于还原复跑；两次都红才判 restore 失败）：
  - M37：第一次 test/test.mjs 失败（1 失败，断言 [59] A-05 未确认会话 miss 结果被缓存（热路径不再每次 statSync））→ 重试一次全绿。
  - M38：第一次 test/test.mjs 崩溃（退出码 3221225477 = 0xC0000005，断言 [2] 路由解析：继承 vs 显式）→ 重试一次全绿。
  - M54：第一次 test/test.mjs 崩溃（退出码 3221225477 = 0xC0000005，断言 ✓ [63] A-22-2 单条超长文件名：整份报告 ≤ 输入 × 1.5（修前 1.0264））→ 重试一次全绿。
- 每批执行方式：Windows 计划任务 dsh-mutation-gate-b1…b6（Hidden=True、DisallowStartIfOnBatteries=False、StopIfGoingOnBatteries=False，trigger 2099 占位），动作 `cmd /c "node test/test-mutation.mjs --only=<本批列表> > %TEMP%\mutation-gate-b<N>.log 2>&1"`，WD＝仓库根；进程树核对为 cmd.exe（父进程 svchost.exe，任务计划程序服务）→ node 子进程，脱离 DSH 进程树；每批先读日志与 LastTaskResult 再 Unregister。
- 清洁窗口与残留：每批启动前核对无其它 test-mutation 进程；批次运行期间无其它测试；每批结束后 `git status --porcelain -- lib/ client.js` 与 `git diff --stat -- lib/ client.js` 均为空；`test/test-mutation.mjs` 全程 sha256=e4b4bd364ea5a14397f4a624784779762ea97ea9763b89f4271605759c9b1034 未变；最终计划任务无残留（NO_BATCH_TASKS_LEFT）、无测试进程、`--check-anchors` 仍 117/117。
- 本阶段未 kill 任何 job；6 批全部自然结束（rc0）；无残留变异需复原。

## 三、文件

### 只读清单（本工位未修改）

- `lib/workflow-plan.mjs`、`lib/tools.mjs`（四锚的目标实现文件，只读；闸内变异只发生在临时副本）
- `lib/` 其余模块、`client.js`、`README.md`、`docs/`、`test/` 既有套件（均未改动）
- 只读参考：`reports/fix-f8-tree-in-markdown.md` §2.6、`reports/fix-f9-node-summary.md` §2.7（锚候选来源）、`TODO.md`（还原复跑重试排队项依据）、`AGENTS.md`

### 写入清单

- `test/test-mutation.mjs`：M114-M117 四锚入组（113 → 117）；还原复跑诊断输出（失败套件 + 失败断言名）；还原复跑一次重试（含留痕输出）
- `reports/mutation-gate.md`：本报告

## 四、决策

1. 入组编号与来源：M114/M115 取自 `reports/fix-f8-tree-in-markdown.md` §2.6 两个候选，M116/M117 取自 `reports/fix-f9-node-summary.md` §2.7 两个候选；按 lead 任务书「F8 围栏跳过分支 / 契约双表示引导；F9 摘要捕获 / 树渲染」顺序编排。
2. 入组验证口径：沿用仓库既有流程（find 恰好 1 次、命中代码行、替换后语法合法、`--check-anchors` 全通过、`--only` 定点红抽验），不新增或跳过步骤。
3. 还原复跑重试（lead 裁决 A）：依据 TODO 既有排队项「变异闸 runner 还原复跑加一次重试（历史观察：长跑 3/87 次瞬时抖动）」；一次重试，两次都红才判 restore 失败；重试只包住复跑这一层，抓取判定（caught / env / crashed）、lib 指纹、污染检查一字不改；每次触发打印锚号与两次结果（`还原复跑重试留痕`），供报告与再审使用。
4. 诊断输出（只增输出）：在「还原后复跑未全绿」时打印失败套件、失败计数与失败断言名，便于把「rc2」定位到具体套件与断言，不改变任何判定。
5. 不作弊取舍：未通过“修改 test.mjs 断言 / 放松指纹与污染检查 / 跳过锚”等方式换取 rc0；rc2 期间未把任何锚标记为未生效或跳过。
6. 收尾方式：按 lead 要求停止 run6、保持 `lib/`/`client.js` 无残留、报告如实记录三轮 rc2 与重试设计，不 complete task-57（待新 owner reassign 后完成 rc0 收尾）。
7. 最终验收口径变更（2026-12-08）：因环境连续在单进程整跑中断（run7 被外部静默终止、run8 宿主重启、run9 合盖待机、run10 可见控制台 Ctrl+C），经 lead 仲裁与用户同意，验收口径由「单进程全量 rc0」改为「6 批各自 rc0 + 汇总 117/117、0 未生效/环境失败/未抓到、117/117 还原复跑全绿、每批指纹与污染检查通过、重试留痕完整」；分批用现有 `--only` 逗号列表实现，未改任何代码。

## 五、未解决问题

1. **rc0 未取得**：三次完整/近完整全量跑（run2 完整、run3/run4 中途）均因「还原复跑单锚偶发红」判 rc2；重试版改造已完成但仅跑到 6/117 即被叫停，尚未验证重试版能否稳定 rc0。新 owner 需要：直接跑 `node test/test-mutation.mjs`，验收 rc0 + 117/117；若仍 rc2，日志里的「还原复跑重试留痕」会打印两次结果与锚号。
2. **偶发红的具体断言名尚未拿到**：run2/run3 无诊断，run4 只打印到套件级（`test/test.mjs` 1 失败）。后续版本已把失败断言名加入诊断输出，但没有一次完整跑覆盖到偶发红。若要根因，可在下一次全量跑中观察日志「还原后复跑」行的「未全绿」分支（含失败套件与断言名）。
3. **偶发源头初判**：独立 8 次 `test/test.mjs` 全绿、无 lib 残留、无污染，判断为环境性瞬时抖动（约 0.4%/次）；候选敏感点包括 `test-main-3` 的 performance.now 时间阈值断言与分片中的 20ms 定时等待，均属既有测试，不在本工位写域，未改。
4. **任务板状态**：task-57 保持 in_progress 未 complete；按 lead 要求由新 owner 接手 reassign。当前 `test/test-mutation.mjs` 已含重试与诊断改动，新 owner 直接在现有版本上跑闸即可，无需重新入组。
5. **证据留存位置**：run2 完整日志在临时目录 `%TEMP%/mutation-gate-v-run2.log`（含 117 行抓取率明细与四锚明细）；run3/run4/run6 中止日志分别为 `mutation-gate-v3.log`、`mutation-gate-v4-abort.log`、`mutation-gate-v6-abort.log`。这些是系统临时文件，非仓库产物；如需长期留证，需 lead 决定是否复制进仓库（写域外）。
6. **机器稳定性风险（新 owner 补充）**：该机近期 WER 记录含 BlueScreen、LiveKernelEvent(WATCHDOG)、StarRail.exe APPCRASH 等事件（Application 日志 11:23-11:24 可见；CrashDumps 有 ctfmon 09:46 转储）；本轮又记录到 `test/test.mjs` 子进程 0xC0000005 崩溃与 DSH 宿主两次异常（run7 终止后宿主仍存活、run8 终止与宿主重启 11:33 吻合）。0xC0000005 子进程崩溃与宿主重启可能同源，属环境风险，非本仓缺陷。重试只能兜底单次子进程崩溃，不能兜底宿主重启，故最终跑法采用宿主外分离进程（Windows 计划任务）以抗宿主重启。
7. **最终全量结果待补**：经 lead 裁决 A，最终一次完整全量闸改用宿主外分离进程执行（Windows 计划任务启动、日志落 `%TEMP%`），跑完后在本报告补充 rc、抓取率、耗时、重试触发次数与锚号、分离方式与残留核对结论。
8. **run9 电源侧终止（新 owner 补充）**：run9 已成功用宿主外分离进程执行（计划任务启动、父进程 svchost.exe、脱离 DSH 进程树），57/117 锚后因机器于 12:03:38 进入新型待机（合盖）而终止；计划任务默认设置 `DisallowStartIfOnBatteries=True`/`StopIfGoingOnBatteries=True`。若后续仍采用分离进程整跑，需改用 `-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries`（并保持接通电源、不闭合机盖）；待机本身会暂停进程，但任务被停止则整跑作废。
9. **可续跑分片方案评估（只评估，未实现）**：`--only=Mx,My,...` 已支持逗号列表，按批执行无需先改脚本；每批成本约等于基线套件 30-40 秒 + 每锚约 26 秒（本机实测 57 锚/1497 秒约 26.3 秒/锚），117 锚分 6 批（每批约 20 锚）约 55 分钟，比整跑多约 4 分钟；崩溃只丢当前锚/当前批。真正缺口是断点续跑落盘：建议给 `test/test-mutation.mjs` 加 `--results-file=<jsonl>`（每锚完成即追加锚号/是否生效/抓到套件/断言/还原复跑/重试留痕）与 `--resume`（按已落盘结果跳过已完成锚），可选加区间语法；预估 1-2 小时实现与自测。聚合口径：117 行逐锚汇总，可声称「117/117 被抓 + 0 未生效/环境失败/未抓到 + 重试次数与锚号 + 每批指纹与污染检查通过」，但没有单进程全量 rc0，须把验收口径改为「分批全绿 + 汇总 117/117」，需 lead/用户裁决。
10. **run10 控制台侧终止与下一版设置**：run10 因任务 Settings.Hidden=False（可见 cmd 控制台窗口）收到 Ctrl+C/窗口关闭（LastTaskResult=3221225786=0xC000013A，日志末行字面 `^C`）而终止，28/117 锚全绿；非电源/待机、非宿主重启、非 rc2。下一版计划任务需加 `-Hidden` 隐藏窗口，并请用户确认 13:24-13:25 是否手动关闭/中断过控制台；同时本次 CPU 负载最高 73%（约 44 秒/锚），整跑需预留 75-90 分钟或择空闲时段执行。任务 `dsh-mutation-gate-v10` 当前仍注册（State=Ready，trigger 2099 占位，无自动触发风险），待 lead 决定后清理或替换为 v11。
11. **分批聚合完成（2026-12-08 15:00）**：6 批 b1-b6 全部 rc0，汇总 117/117 被抓、0 未生效/环境失败/未抓到、117/117 锚还原复跑全绿、每批指纹与污染检查通过，重试留痕 3 次（M37/M38/M54，均重试全绿）；新口径（lead 仲裁 + 用户同意）取代原「单进程全量 rc0」要求，本条结清第 7 条「最终全量结果待补」。计划任务 v9/v10/v11 与 b1-b6 均已清理，无残留。残余风险：本报告仍无单进程连续 117 锚的 rc0 证据；该机存在环境性 0xC0000005 子进程崩溃（由还原复跑一次重试兜底，本批 3 次均重试全绿）与宿主/电源侧中断风险；若两次复跑都红会如实判 restore 失败（本批未发生）。

## 六、A 批记录：M118-M127 入组与 127 锚四路并发分区全量闸（V 工位，2026-12-08）

> 本节为只增不改的追加记录，不改变前五节历史内容与口径。A 批（W1-W4/W7 修复）新增 10 锚入组，
> 锚表 117 → 127；用户裁决「全部跑（127 锚）+ 尽量并发」。lead 实读源码核实闸的隔离模型后判定
> 同仓库内并行多进程安全（唯一前提：运行窗口内无人修改 `lib/` 与 `test/`）。任务板 task-72。

### 6.1 结论

1. **入组成立**：M118-M127 共 10 锚已入组 `test/test-mutation.mjs`，锚表 **117 → 127**；SUITES 复核为 **27**（既有 21 + 6 个 gap 套件，不含 test-harness）。入组后 `--check-anchors` **127/127 通过**（入组后、启动并发前一次，全量跑结束后复验一次，均 127/127）。
2. **并发全量成立**：四路并发分区（p1=M1-M32、p2=M33-M64、p3=M65-M96、p4=M97-M127）各自 **rc0**（日志末行 `EXIT_CODE=0`，计划任务 `LastTaskResult=0`）；四路均无中途终止、无续跑（每路结果文件 runId 唯一，均从零跑完 32/32 或 31/31）。
3. **汇总达标**：**127/127 被抓**；0 未生效 / 0 环境失败 / 0 未抓到；127/127 锚 `restored=true` + `libIntact=true` + `recheckGreen=true`（还原复跑全绿）；每路插件目录污染检查 **92 ✓ / 0 ✗**；每路基线全绿。
4. **重试留痕 3 次**（仅还原复跑层一次重试，抓取判定 / lib 指纹 / 污染检查不重试）：M65、M106、M127，三次第一次均红在 `test/test.mjs` 断言 `[60] A-02 规模翻倍耗时比 < 3`，重试均全绿。
5. **分区核对**：四区间互不重叠，并集恰为 **1..127**（对 `MUTATIONS` 实测 127 个唯一锚号，缺失 0、重叠 0；四路行数 32+32+32+31=127）。
6. **耗时**：四路并发墙钟 **3116 秒（51 分 56 秒，19:13:28 → 20:05:23）**；相对单跑外推（127 × 73-78 秒 = 2.58-2.75 小时，任务书口径约 2.7 小时）加速 **2.98-3.18×**；四路 compute 合计 12070 秒（3.35 小时），并发利用率 **3.87×**。
7. **清洁窗口成立**：运行窗口（19:13:28-20:05:23）内 `lib/`、`test/`、`client.js`、`package.json` 零写入（`find -newermt` 核对为空）；`test/test-mutation.mjs` 运行窗口前定稿（sha256 `aed15005dd8f1c72e39f2f73e522e5f3d7aa731d5443f91964912ecebe786033`，mtime 19:11:20）窗口内未再改动；窗口内无其它测试运行；无跨路干扰迹象（四路基线全绿、每锚 lib 指纹一致、四路污染检查全通过）。

### 6.2 证据：入组验证（10 锚逐条）

| 锚 | 目标文件 | 命中行 | 命中次数 | 命中代码行（非注释） | 变异后 node --check |
| --- | --- | --- | --- | --- | --- |
| M118 | lib/gate-state.mjs | 40 | 1 | 是 | 通过 |
| M119 | lib/tier-config.mjs | 124-125 | 1 | 是 | 通过 |
| M120 | lib/tier-state.mjs | 87-88 | 1 | 是 | 通过 |
| M121 | lib/notice.mjs | 2225 | 1 | 是 | 通过 |
| M122 | lib/notice.mjs | 424 | 1 | 是 | 通过 |
| M123 | lib/badge-sync.mjs | 339 | 1 | 是 | 通过 |
| M124 | lib/badge-sync.mjs | 392-394 | 1 | 是 | 通过 |
| M125 | client.js | 3989 | 1 | 是 | 通过 |
| M126 | client.js | 4028 | 1 | 是 | 通过 |
| M127 | lib/index.js | 196 | 1 | 是 | 通过 |

- M127 的 find 串按仓库实际代码行缩进修正：来源报告 `reports/fix-a-b1-wiring.md` §2.4 写的是 12 空格 find（实测 0 命中），`lib/index.js:196` 实际为 8 空格 `resultDiagnosticsDisposer()`，按 8 空格入组后命中恰好 1 次；声明行（`const resultDiagnosticsDisposer = …`）与 catch 兜底行（`try { resultDiagnosticsDisposer() } …`）均不命中。属排版级偏差修正，未改变锚语义。
- 入组前复核 W6 的 SUITES 最终形态为 27（见 6.3），确保 10 个新锚的红点套件（gap-gates / gap-tier / gap-notice / client 族）在 SUITES 内，避免被全量闸判「未抓到」。
- 入组后验证：`node --check test/test-mutation.mjs` 通过；`node test/test-mutation.mjs --check-anchors` = 127/127 通过。

### 6.3 证据：SUITES 最终形态（27）

test/test.mjs、test-client、test-badge-client、test-badge-integration、test-integration、test-functional、test-contract、test-late-service、test-notice-cap、test-agent-error、test-badge-sync、test-concurrency-count、test-plan-gate、test-resume、test-tier-card、test-tier-command、test-tier-config、test-tier-inject、test-tier-ledger、test-tier-policy、test-command-dispatch + 6 个 gap 套件：test-gap-gates、test-gap-tier、test-gap-workflow、test-gap-runtime、test-gap-notice、test-gap-client。

- 四路结果文件每行 `suitesHash` 全部为 `6da3aecb09eea86d`，证明四路运行的是同一份 27 套件表（若运行窗内 SUITES 变化，锚指纹会不一致、`--resume` 也会拒绝）。
- 本工位未改 SUITES（W6 工位已扩到 27）；仅复核其最终形态。

### 6.4 证据：并发分区、执行方式与隔离

| 路 | 锚号区间 | 锚数 | 结果文件（%TEMP%） | 日志（%TEMP%） | 日志行数 / 大小 | JSONL 行数 / 大小 |
| --- | --- | --- | --- | --- | --- | --- |
| p1 | M1-M32 | 32 | mutation-a-p1.jsonl | mutation-a-p1.log | 1286 / 108671 B | 32 / 24582 B |
| p2 | M33-M64 | 32 | mutation-a-p2.jsonl | mutation-a-p2.log | 1285 / 111595 B | 32 / 25142 B |
| p3 | M65-M96 | 32 | mutation-a-p3.jsonl | mutation-a-p3.log | 1277 / 106915 B | 32 / 22679 B |
| p4 | M97-M127 | 31 | mutation-a-p4.jsonl | mutation-a-p4.log | 1241 / 104464 B | 31 / 22617 B |

- 每路独立隐藏计划任务 `mutation-a-p{1,2,3,4}`：Settings 实测 `Hidden=True`、`DisallowStartIfOnBatteries=False`、`StopIfGoingOnBatteries=False`、trigger 2099-12-31 23:59 占位（不自动触发）、手动 `Start-ScheduledTask`；动作 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File %TEMP%\mutation-a-p<N>.ps1`，WD＝仓库根；ps1 内以 node 直跑 `test/test-mutation.mjs --from=<lo> --to=<hi> --results-file=%TEMP%\mutation-a-p<N>.jsonl --resume`，stdout+stderr 全量写独立日志。
- 进程树核对：`powershell.exe`（PPID=2976 svchost.exe，任务计划程序服务）→ `node.exe`（PPID=对应 powershell），四路均脱离 DSH 进程树。
- 隔离模型（lead 实读核实，本工位按日志复核）：PLUGIN_DIR 只读 → 每进程各自 `fs.mkdtempSync` tempDir → 变异与还原都在 tempDir 内（`fingerprintLib(tempDir)` / `restoreMutation(tempDir, …)`）→ 每个套件子进程各自 `mkdtempSync` HOME（日志「隔离自检 ✓」）→ 每锚还原后 lib 指纹比对 + 运行结束 `fingerprintPluginDir()` 污染检查。
- 监控仅只读读取结果 JSONL 与日志尾部，未对运行中进程做任何写操作；四路全程自然结束，未中断、未重跑、未续跑。

### 6.5 证据：逐路结果

| 路 | 锚范围 | 锚数 | rc（EXIT_CODE / LastTaskResult） | 抓取 | 未生效/环境失败/未抓到 | 还原复跑全绿 | 重试留痕 | 污染检查 | 起→止 | 墙钟 | 平均锚耗时 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| p1 | M1-M32 | 32 | 0 / 0 | 32/32 | 0/0/0 | 32/32 | 0 | 92 ✓ / 0 ✗ | 19:13:28→20:03:52 | 3025 秒 | 93 秒 |
| p2 | M33-M64 | 32 | 0 / 0 | 32/32 | 0/0/0 | 32/32 | 0 | 92 ✓ / 0 ✗ | 19:13:28→20:05:00 | 3093 秒 | 95 秒 |
| p3 | M65-M96 | 32 | 0 / 0 | 32/32 | 0/0/0 | 32/32 | 1（M65） | 92 ✓ / 0 ✗ | 19:13:28→20:05:23 | 3116 秒 | 96 秒 |
| p4 | M97-M127 | 31 | 0 / 0 | 31/31 | 0/0/0 | 31/31 | 2（M106、M127） | 92 ✓ / 0 ✗ | 19:13:28→20:04:27 | 3059 秒 | 97 秒 |

- 每路日志均有「→ 基线全绿，可以开始变异。」「抓取率：N/N」「退出码 0：全部变异被抓，测试网有效。」「EXIT_CODE=0」；污染检查段 94 行（92 个 WATCHED 文件逐个 ✓ + 段头/空行），✗ 为 0。
- 路内耗时合计（JSONL `durationMs` 求和）：p1 2969 秒、p2 3037 秒、p3 3060 秒、p4 3003 秒。

### 6.6 证据：汇总、并集核对与重试留痕

- 汇总（四路 JSONL 逐锚聚合）：127 行 = 127 个唯一锚号，覆盖 1..127 无缺失；**全部 `caught=true`、`applied=true`、`environmental=false`、`restore.restored=true`、`restore.libIntact=true`、`restore.recheckGreen=true`**；127/127 被抓、0 未生效 / 0 环境失败 / 0 未抓到。
- 并集核对：p1=1-32、p2=33-64、p3=65-96、p4=97-127；四区间首尾相接、互不重叠；实测锚号并集 127、重叠 0、缺失 0。四路结果文件行数 32+32+32+31=127。
- 10 个新锚在全量闸中的实际抓取（来源：四路 JSONL）：

| 锚 | 抓到的套件 | 抓到断言（摘要） | 锚耗时 |
| --- | --- | --- | --- |
| M118 | test-gap-gates | `[G-06] 缺 ledger 时确认 / 决策 / 撤销 / 单会话 reset 四个落盘点均不抛` | 91 秒 |
| M119 | test-gap-tier | （套件崩溃退出码 1） | 89 秒 |
| M120 | test-gap-tier | （套件崩溃退出码 1） | 96 秒 |
| M121 | test/test.mjs、test-gap-notice | `[60] A-02 …` / `N04-4 B1 修复：installResultDiagnostics 返回 disposer，卸载后不再收到事件` | 96 秒 |
| M122 | test-gap-notice | `N03-8 B6 修复：confirmed-tier 纳入白名单原样保留；非法 source 仍丢弃` | 98 秒 |
| M123 | test-gap-notice | `N09-2 B2 修复：syncTierBinding tier 非法 / 缺失 → bad-tier，不写徽标表` | 90 秒 |
| M124 | test-gap-notice | `N09-4 B3 修复：数组 / null / 原始值 entry 按脏条目返回 undefined；条目缺失仍 {}` | 90 秒 |
| M125 | test-client、test-badge-client | `菜单封顶用 #tp-menu-body 重写（特异性 1,0,0 压过宿主皮肤 dialog 规则）…` | 95 秒 |
| M126 | test-client、test-badge-client | `行文本换行：.tp-text 白空格恢复 normal；长词/无空格串强制断行 …` | 100 秒 |
| M127 | test-gap-notice | `N04-6 B1 生产接线：apply 的合并清理执行 disposer，卸载后 tools/result 监听被摘除` | 145 秒（含 1 次还原复跑重试） |

- 重试留痕逐条（`restore.retries` + 日志「还原复跑重试留痕」双证）：
  - M65：第一次 `test/test.mjs`（失败（1 失败）；断言：`[60] A-02 规模翻倍耗时比 < 3（线性 ≈2 / 旧二次方 ≈3.8）`）→ 重试一次**全绿**（本锚 154 秒）。
  - M106：第一次 `test/test.mjs`（失败（1 失败）；断言：同上 `[60] A-02`）→ 重试一次**全绿**。
  - M127：第一次 `test/test.mjs`（失败（1 失败）；断言：同上 `[60] A-02`）→ 重试一次**全绿**（本锚 145 秒）。

### 6.7 文件

写入清单：
- `test/test-mutation.mjs`：M118-M127 十锚入组（锚表 117 → 127；SUITES 未改，入组前已由 W6 工位扩到 27）；sha256 `aed15005dd8f1c72e39f2f73e522e5f3d7aa731d5443f91964912ecebe786033`。
- `reports/mutation-gate.md`：本节（只增不改）。

只读清单：`lib/gate-state.mjs`、`lib/tier-config.mjs`、`lib/tier-state.mjs`、`lib/notice.mjs`、`lib/badge-sync.mjs`、`lib/index.js`、`client.js`、`test/` 既有套件（只读；闸内变异只发生在 tempDir 副本）；锚候选来源 `reports/fix-a-o-g1-01.md` §2.4、`reports/fix-a-tier-lru.md` §2.4.1、`reports/fix-a-notice-badge.md` §2.5、`reports/fix-a-panel.md` §二.4、`reports/fix-a-b1-wiring.md` §2.4；`AGENTS.md`。

证据留存（系统临时文件，非仓库产物）：`%TEMP%\mutation-a-p{1,2,3,4}.log` / `.jsonl` / `.ps1`（行数与大小见 6.4 表）；计划任务 mutation-a-p1…p4 已全部 Unregister（残留计数 0）；无残留 test-mutation node 进程。运行结束后 `node test/test-mutation.mjs --check-anchors` 复验 **127/127**。

### 6.8 决策

1. **分区路数**：本机 32 核 / 14.4 GB 空闲，选 4 路而非任务书建议的 3 路（任务书允许 4 路）；锚集合按 1-32 / 33-64 / 65-96 / 97-127 划分，保证不重叠且并集恰为 1..127。
2. **入组前置**：按任务书要求「入组必须在启动并行之前完成」——先完成 10 锚入组与 127/127 验锚，再启动四路；避免各进程 anchorHash 不一致、`--resume` 拒绝。
3. **并发可行性**：接受 lead 的隔离模型核实结论（无跨路共享写点、无固定端口/共享资源；本机 32 核无 CPU 瓶颈），采用同仓库多进程而非 worktree；运行窗口内未派发任何其它写码工位。
4. **重试口径不变**：沿用既有「仅还原复跑一次重试」；M65/M106/M127 触发重试并自动转绿，未改抓取判定、lib 指纹与污染检查，未跳锚、未改断言。
5. **验收口径（分批聚合口径的并发版）**：用户/lead 已裁决「全部跑 + 尽量并发」，故不要求单进程连续跑完 127 锚的 rc0；以「四路各自 rc0 + 并集 127/127 + 0 未生效/环境失败/未抓到 + 127/127 还原复跑全绿 + 每路 lib 指纹与污染检查通过 + 重试留痕完整」为全量闸通过口径。
6. **不作弊取舍**：未修改任何断言、未放松指纹/污染检查、未跳过锚、未把「未抓到」记成「环境失败」。

### 6.9 未解决问题

1. 无阻塞项；127 锚全量闸按并发聚合口径完成，锚表与套件表在运行窗口内均未再变动。
2. 环境性抖动残余风险仍在（与本报告 §五第 11 条一致）：3 次重试均落在 `test/test.mjs` 的性能断言 `[60] A-02 规模翻倍耗时比 < 3`（本机负载下偶发），与本批锚语义无关，一次重试均转全绿；若两次复跑都红，脚本会如实判 restore 失败（本批未发生）。
3. 证据为系统临时目录文件；是否复制进仓库长期留存由 lead 决定（写域外）。

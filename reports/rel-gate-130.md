# 工位 V 报告：1.3.0 发版批门禁 · 全量 150 锚变异闸

> 工位：v-gate-150（全量变异闸，1.3.0 发版批门禁）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 受检提交：HEAD 51ddbbf（feat: 并发判断会话级开关（/dispatch off|on + 子代理模型菜单拨杆，默认关））
> 日期：2026-12-12；跑法：docs/MUTATION-PARALLEL.md 四路进程级分区
> 计划档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书显式三件套）

## 结论

通过。判据全部满足：

- 合并抓取率 **150/150**（`caught=true`），四路退出码均 **0**，无未抓、无未生效、无环境性失败。
- 150/150 锚还原复跑全绿（`restore.restored=true`、`restore.libIntact=true`、`restore.recheckGreen=true`）。
- 四路污染检查各 **97/97** 文件 sha256 运行前后一致（0 失败标记，无「插件目录被污染」）。
- 四路 `suitesHash` 单一（`98876a254de036e3`），抓取口径可比。
- 收尾 `node test/test-mutation.mjs --check-anchors` 复跑 **150/150**。
- 收尾哈希：lib/ 31 文件 + client.js + package.json 共 **33/33** sha256 与开工前完全一致。
- 总耗时：墙钟 **60 分 41 秒**（首路进程启动 21:01:17.9 → 末路结束 22:01:59）；工位整体 60 分 52 秒（21:01:07 开工 → 22:01:59 收工）。四路 compute 合计 14168 秒，并发利用率约 3.89 倍。
- 全程无中断、无休眠、无 `--resume` 续跑。

须 lead 知悉的例外（不影响本轮抓取结论）：运行窗口内（21:37-21:40）出现**非本闸的外部写入**——AGENTS.md、TODO.md（删除）、scripts/pre-commit.mjs、update.md 工作树变化。经核查均晚于四路资产复制（21:01-21:03）、不涉及锚目标文件（lib/、test/、client.js 等零写入），四路快照一致，故本轮结论对 HEAD 51ddbbf 快照仍有效；但「运行窗口零写入」的声明被打破。lead 已于 2026-12-12 22:06 裁决：写入来源为 lead 派发的 W11 文档清理工位（21:33-21:43：删 TODO.md + pre-commit 去依赖 + AGENTS.md 重组 + update.md 补记），属计划内文档批次、非污染；lead 复核认可本报告影响评估，发版收口接受「资产复制后写入」例外并引用本报告登记。

## 证据

### 1. 开工前置

| 项 | 实测 |
| --- | --- |
| HEAD | 51ddbbfbc37340481bbef9ac2f76d8d3d600b8a6 |
| 工作树 | 0 行（`git status --porcelain` 空） |
| 锚点自检 | 150/150 通过 |
| 分区计数 | M1-M38=38 / M39-M75=37 / M76-M112=37 / M113-M150=38，合计 150 |
| 套件表 | SUITES=30；`suitesHash=98876a254de036e3` |
| 环境 | node v24.21.0 / 32 核；route-badge 目录解析为 D:/software/dsh/bundles/dsh-subagent-route-badge |
| 开工指纹 | /tmp/tmut-150-before.sha256（33 文件：lib/ 31 + client.js + package.json） |

### 2. 分区结果与耗时

| 路 | 锚区间 | 锚数 | 抓取 | 未生效 | 环境失败 | 还原复跑异常 | 重试 | 污染检查 | 墙钟 | 平均锚耗时 | 退出码 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| p1 | M1-M38 | 38 | 38/38 | 0 | 0 | 0 | 1（M12） | 97/97 | 3633 秒（60 分 33 秒） | 94.1 秒 | 0 |
| p2 | M39-M75 | 37 | 37/37 | 0 | 0 | 0 | 0 | 97/97 | 3553 秒（59 分 13 秒） | 94.5 秒 | 0 |
| p3 | M76-M112 | 37 | 37/37 | 0 | 0 | 0 | 0 | 97/97 | 3578 秒（59 分 38 秒） | 95.1 秒 | 0 |
| p4 | M113-M150 | 38 | 38/38 | 0 | 0 | 0 | 0 | 97/97 | 3641 秒（60 分 41 秒） | 94.2 秒 | 0 |

- 墙钟口径：首路进程启动（runId 时间戳 21:01:17.919）→ 末路结束（22:01:59）= 3641 秒。
- compute 合计 14168 秒；单跑外推约 3.9 小时，四路加速约 3.89 倍。

### 3. JSONL 聚合（四路合并）

| 指标 | 实测 | 期望 |
| --- | --- | --- |
| 记录总数 | 150 | 150 |
| 唯一锚号 | 150 | 150 |
| 缺失锚号 | 0 | 0 |
| 重叠锚号 | 0 | 0 |
| 抓到（caught=true） | 150 | 150 |
| 未生效（applied!=true） | 0 | 0 |
| 环境性失败（environmental=true） | 0 | 0 |
| 还原复跑未全绿 | 0 | 0 |
| 还原/指纹异常 | 0 | 0 |
| suitesHash 取值数 | 1（98876a254de036e3） | 1 |
| runId 数 | 4 | 4 |

四路结果文件行数：p1=38（M1-M38）、p2=37（M39-M75）、p3=37（M76-M112）、p4=38（M113-M150），首尾相接、无重叠。

### 4. 逐锚结果摘要

- M1-M38：38 锚全部 `caught=true`，全部 `applied=true`，无未生效/环境失败；例外 M12 见下。
- M39-M75：37 锚全部 `caught=true`，全部 `applied=true`，无异常。
- M76-M112：37 锚全部 `caught=true`，全部 `applied=true`，无异常。
- M113-M150：38 锚全部 `caught=true`，全部 `applied=true`，无异常。
- 重试留痕 1 次：**M12** 第一次复跑 `test/test.mjs` 失败 1 条（`[60] A-02 规模翻倍耗时比 < 3（线性 ≈2 / 旧二次方 ≈3.8）`，负载相关性能断言），重试一次后全绿；按脚本机制只重试还原复跑层，抓取判定未放宽。
- 耗时最长 5 锚：M12 152.1 秒、M113 134.0 秒、M1 131.8 秒、M39 129.1 秒、M76 128.3 秒；各分区首锚偏慢符合基线后首次套件运行的冷启动特征。
- 抓取覆盖：30 个套件中 26 个至少抓到 1 个锚；全部 150 锚均至少被 1 个套件抓到。

### 5. 中断与续跑记录

- 无中断、无休眠、无宿主重启；未使用 `--resume`，四路均一次跑完。
- 保活：后台进程持 `SetThreadExecutionState(ES_CONTINUOUS|ES_SYSTEM_REQUIRED)`、每 30 秒刷新，防止休眠事故（run9 先例）；收工后已终止（job 状态 killed）。
- 进度检查点 7 次（约每 9-10 分钟一次，落 /tmp/tmut-150-release.log）：21:03:53（基线全绿、0 锚）、21:13:31（各 6 锚）、21:23:15（各 12 锚）、21:32:53（各 19 锚）、21:42:01（各 24 锚）、21:52:14（30-31 锚）、22:01:25（37-38 锚）。无分区掉队或停滞。

### 6. 还原与污染核验

- 开工/收尾指纹比对：lib/ 31 文件 + client.js + package.json 共 33 文件 sha256 `diff` 无输出（完全一致）。
- 脚本内污染检查：每路 WATCHED 97 文件运行前后 sha256 比对，97 ✓ / 0 ✗，四路均无「插件目录被污染」输出。
- 窗口内写入检查：`find lib test -newermt "2026-12-12 21:01:00"` 无输出（lib/、test/ 均无窗口内写入）。
- `git diff HEAD --stat -- lib client.js package.json docs locale vendor README.md cordis.patch.yml` 为空。
- 收尾锚点复跑：`--check-anchors` → 150/150 通过。

### 7. 外部写入事件（窗口异常）时间线

- 21:03:53 至 21:33 检查点：`git status` 均 0 行。
- 21:37:33 `scripts/pre-commit.mjs` 被外部修改；21:40:00 `AGENTS.md` 被外部修改；21:40:08 `update.md` 被外部修改；`TODO.md` 被删除（已暂存）。
- 21:42:01 检查点发现 `git status` 4 行；已即时记入汇总日志并 send_message 上报 lead，请求收工前冻结代码类写入。
- 21:52 至 22:01 工作树新增未跟踪 `reports/flow-w11.md`（第 5 行，文档类）。
- 影响评估：上述改动均晚于四路资产复制（21:01-21:03）；AGENTS.md/TODO.md/update.md 不在 `COPY_FILES/COPY_DIRS`，也不在污染指纹 `WATCHED` 内；`scripts/pre-commit.mjs` 在 `COPY_DIRS` 内但套件只做「package.json 脚本文件存在性」检查、不执行其内容；四路快照一致且等于开工时 HEAD 51ddbbf 干净态。结论：本轮抓取结果对该快照有效，不判废；外部改动单独列账，不计为闸污染。
- 收尾 `git status` 实际 5 行：`M AGENTS.md`、`D TODO.md`、`M scripts/pre-commit.mjs`、`M update.md`、`?? reports/flow-w11.md`；`git diff HEAD --stat` 为 4 文件（AGENTS.md / TODO.md / scripts/pre-commit.mjs / update.md，127 insertions / 260 deletions），全部属外部改动，与 lib/、client.js、test/ 无关。22:06 lead 裁决：上述写入来源为 lead 派发的 W11 文档清理工位（21:33-21:43），属计划内文档批次、非污染；发版收口接受「资产复制后写入」例外。

### 8. 证据位置

- 汇总进度日志：/tmp/tmut-150-release.log
- 分区日志：/tmp/tmut-150-p1.log、/tmp/tmut-150-p2.log、/tmp/tmut-150-p3.log、/tmp/tmut-150-p4.log
- 逐锚结果 JSONL：C:/Users/HACKED/AppData/Local/Temp/tmut-150-p1.jsonl 至 tmut-150-p4.jsonl
- 哈希：/tmp/tmut-150-before.sha256、/tmp/tmut-150-after.sha256
- 聚合快照：/tmp/tmut-150-aggregate.json、/tmp/tmut-150-perfile.json
- 保活与快照脚本：/tmp/tmut-150-keepawake.ps1、/tmp/tmut-150-snapshot.sh

## 文件

只读清单（仓库内，变异闸读取/复制但未修改）：

- lib/ 全部 31 个源文件；test/ 全部套件与锚表（test/test-mutation.mjs）；client.js；package.json；README.md；cordis.patch.yml；icon.svg；LICENSE；docs/ 递归；locale/；vendor/；scripts/。
- 仓库外只读：route-badge 插件目录 D:/software/dsh/bundles/dsh-subagent-route-badge。

写入清单：

- reports/rel-gate-130.md（本报告，仓库内唯一写入）。
- 仓库外证据（不入库）：/tmp/tmut-150-release.log、/tmp/tmut-150-p{1..4}.log、%TEMP%/tmut-150-p{1..4}.jsonl、/tmp/tmut-150-before.sha256、/tmp/tmut-150-after.sha256、/tmp/tmut-150-aggregate.json、/tmp/tmut-150-perfile.json、/tmp/tmut-150-start.ts、/tmp/tmut-150-snapshot.sh、/tmp/tmut-150-keepawake.ps1。

未写入：lib/、client.js、test/ 及各测试套件（变异只作用于各进程自己的临时副本，运行结束后副本已由脚本清理）。

## 决策

1. **四路进程级分区而非单进程全量**：150 锚单进程外推约 3.9-4 小时；按 docs/MUTATION-PARALLEL.md 的实测路径四路并行把墙钟压到 60 分 41 秒。隔离模型按进程成立（独立 tempDir、独立子进程 HOME、独立 results 文件），满足并行前提。
2. **证据不写仓库**：结果 JSONL 与日志放 %TEMP% 与 /tmp，清洁窗口内仓库仅新增本报告，避免自我污染。
3. **加保活进程**：以 `SetThreadExecutionState(ES_CONTINUOUS|ES_SYSTEM_REQUIRED)` 每 30 秒刷新，防止 run9 休眠中断重演；收工即终止。
4. **外部写入不判废但如实列账**：四路资产复制早于外部写入、锚目标文件零写入、四路快照一致，故抓取结论有效；未把外部改动计入闸污染，也未中止四路进程。已 21:42 上报 lead，请求收工前冻结代码类写入。
5. **M12 重试按既有机制处理**：重试只作用于还原复跑层，第二次全绿；不放宽抓取判定，不影响 150/150。
6. **不提交、不部署**：本工位只落盘报告，git 提交与部署归 lead 裁决。

## 未解决问题

1. （已裁决 2026-12-12 22:06）运行窗口内外部写入来源确认为 lead 派发的 W11 文档清理工位（21:33-21:43），属计划内文档批次、非污染；lead 复核认可影响评估，发版收口接受「资产复制后写入」例外。本条转为留痕项，无待办。
2. `scripts/pre-commit.mjs` 在复制清单内且在 21:37:33 被外部修改，本轮四路使用的是旧版快照；其内容不参与套件执行（仅文件存在性检查），但若发版机检依赖新版脚本，需另行复核（不属本闸抓取判定范围）。
3. 严格终验「git status 零行 / git diff HEAD --stat 空」因外部改动不成立；本报告以「lib/client/package 33 文件 sha256 全同 + 四路 WATCHED 97 文件污染检查全过 + lib/ 与 test/ 窗口内 mtime 无改动 + --check-anchors 150/150」作为等价证据。若 lead 要求原口径，需先处理外部改动再重跑收尾核验。
4. 证据文件位于 %TEMP% 与 /tmp，宿主重启或临时目录清理会丢失；是否复制入 reports/ 长期归档由 lead 决定（本工位不自行入库）。
5. M12 命中的 `test/test.mjs [60] A-02 规模翻倍耗时比 < 3` 对机器负载敏感（历史同类重试：M65/M106/M127）；本轮四路并发下重试 1 次全绿，建议后续评估该断言阈值稳定性（非本闸职责）。
6. 150 锚四路已用 60 分 41 秒，接近 1 小时窗口上限；若锚数继续增长，是否调整路数或分区策略由 lead 决定。

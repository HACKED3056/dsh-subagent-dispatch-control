# 变异闸并行跑法（进程级分区）

> 文档性质：**操作手册**（怎么跑、怎么验、什么时候不能跑），不是通过声明。
> 适用脚本：`test/test-mutation.mjs`（锚表、套件表与判定逻辑的单一事实源；本文只写跑法，不复述机制细节）。
> 实测依据：2026-12-08 A 批 V 工位四路并发分区全量，锚表 **M1-M127**、SUITES **27**，
> 逐路结果见 `reports/mutation-gate.md` 第六节。
> 命令环境：Windows + PowerShell 5.1 + Windows 计划任务；本页命令做过参数与生成脚本的端到端演练
> （`--check-anchors` 分段跑、日志编码、汇总片段），完整四路并发实测见第六节。

## 一、为什么可以并行

`test/test-mutation.mjs` 的隔离模型是按进程成立的（2026-12-08 A 批实读源码核实）：

1. 插件目录 `PLUGIN_DIR` 只读：脚本不写仓库，任何变异只施加在临时副本上；
2. 每个进程各自 `fs.mkdtempSync` 一个临时工作目录（tempDir），把 `test/`、`lib/`、`docs/`、
   `client.js`、`package.json` 等测试资产复制进去；
3. 变异、还原、还原复跑都发生在自己的 tempDir 内，每个套件子进程再各自使用独立的 mkdtemp HOME；
4. 每锚还原后比对 lib 指纹，运行结束再跑 `fingerprintPluginDir` 污染检查，插件目录被改动即以
   退出码 2 结束。

所以同一仓库可以同时跑多个**互不重叠的锚分区**进程：它们不写同一份文件，结果文件也各自独立。

**唯一前提：运行窗口内无人修改 `lib/` 与 `test/`。** 严格说还包括会被复制进临时副本的其它条目
（`client.js`、`package.json`、`docs/`、`scripts/`、`locale/`、`vendor/` 等）；A 批实测按
`lib/`、`test/`、`client.js`、`package.json` 零写入核对。窗口内若有其它工位写这些文件，不同进程
可能复制到不同版本，锚语义或套件表不一致，抓取结论不可比。

本跑法**不依赖 git worktree**：worktree 隔离属 Issue#1 M2，尚未落地；并行闸只要求上面的清洁窗口。

## 二、分区与结果文件

- 锚号区间用 `--from=N` / `--to=N` 指定（含端点，与 `--only` 同时给出时取交集）。
- 分区硬约束：各路锚集合**互不重叠**，并集**等于全部锚号**；启动前用 `--check-anchors` 逐区间
  核对计数，四段合计必须等于全量。
- 每路必须使用**独立** `--results-file=<jsonl>`：结果文件是追加写入，多进程共享同一文件会交错，
  无法归属，也无法安全续跑。
- 中断后用同一命令加 `--resume` 续跑：已完成锚跳过，最多丢「当前锚」；锚表或 SUITES 变化时
  `--resume` 会拒绝续跑（退出码 2），必须换新结果文件重跑。
- 结果文件与日志放 `%TEMP%`，不写仓库：清洁窗口内仓库应保持零写入。
- 路数按机器资源选。本机 32 核实测用 4 路；区间尽量均分（127 锚分 4 路即 32/32/32/31）。

本机实测分区（127 锚 / 4 路）：

| 路 | 锚区间 | 锚数 | 结果文件 | 日志 |
| --- | --- | --- | --- | --- |
| p1 | M1-M32 | 32 | `%TEMP%\mutation-a-p1.jsonl` | `%TEMP%\mutation-a-p1.log` |
| p2 | M33-M64 | 32 | `%TEMP%\mutation-a-p2.jsonl` | `%TEMP%\mutation-a-p2.log` |
| p3 | M65-M96 | 32 | `%TEMP%\mutation-a-p3.jsonl` | `%TEMP%\mutation-a-p3.log` |
| p4 | M97-M127 | 31 | `%TEMP%\mutation-a-p4.jsonl` | `%TEMP%\mutation-a-p4.log` |

区间 1-32 / 33-64 / 65-96 / 97-127 首尾相接、互不重叠，32+32+32+31=127。

## 三、完整命令示例

以下命令在**仓库根目录**的 PowerShell 中执行。先 `Set-Location` 到仓库根，再取
`$repo = (Get-Location).Path`，可完全避开脚本文件的中文路径编码问题（见 3.6 编码提示）。

### 3.1 启动前核对（清洁窗口 + 验锚 + 分区计数）

```powershell
# 在仓库根目录打开 PowerShell（资源管理器地址栏输入 powershell 即可）
$repo = (Get-Location).Path

# 1) 全量锚点自检：期望末行「锚点校验：127/127 通过」
node test/test-mutation.mjs --check-anchors

# 2) 分区计数自检：每段 N/N，四段合计必须等于全量
node test/test-mutation.mjs --check-anchors --from=1  --to=32
node test/test-mutation.mjs --check-anchors --from=33 --to=64
node test/test-mutation.mjs --check-anchors --from=65 --to=96
node test/test-mutation.mjs --check-anchors --from=97 --to=127
```

启动前同时确认：没有其它工位/测试在改 `lib/`、`test/` 等复制项，也没有其它测试套件在跑；
route-badge 插件目录可被脚本解析（`BADGE_DIR` 环境变量，或脚本内置候选路径，缺失会以退出码 2 中止）。

### 3.2 生成四路启动脚本并注册隐藏计划任务

```powershell
$repo = (Get-Location).Path
$temp = $env:TEMP

# 全新一轮先清旧结果/日志/同名任务；只想断点续跑则保留 jsonl 与日志，跳过这两行
Remove-Item -Path (Join-Path $temp 'mutation-a-p*.jsonl'), (Join-Path $temp 'mutation-a-p*.log') -ErrorAction SilentlyContinue
1..4 | ForEach-Object { Unregister-ScheduledTask -TaskName "mutation-a-p$_" -Confirm:$false -ErrorAction SilentlyContinue }

# 分区表：p1=M1-M32 / p2=M33-M64 / p3=M65-M96 / p4=M97-M127（互不重叠，并集 = 1..127）
$routes = @(
  @{ n = 1; from = 1;  to = 32  },
  @{ n = 2; from = 33; to = 64  },
  @{ n = 3; from = 65; to = 96  },
  @{ n = 4; from = 97; to = 127 }
)

foreach ($r in $routes) {
  $name    = "mutation-a-p$($r.n)"
  $ps1     = Join-Path $temp "$name.ps1"
  $results = Join-Path $temp "$name.jsonl"
  $log     = Join-Path $temp "$name.log"

  # 每路一个独立启动脚本：独立 --results-file、独立 UTF-8 日志；日志的 EXIT_CODE 行便于收尾核对
  $body = @"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location '$repo'
node test/test-mutation.mjs --from=$($r.from) --to=$($r.to) --results-file='$results' --resume 2>&1 | Out-File -Encoding utf8 '$log'
"EXIT_CODE=`$LASTEXITCODE" | Out-File -Append -Encoding utf8 '$log'
"@
  Set-Content -Path $ps1 -Value $body -Encoding utf8

  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ps1`"" `
    -WorkingDirectory $repo
  # 2099 占位触发时间：不自动触发，只靠手动 Start-ScheduledTask 启动
  $trigger = New-ScheduledTaskTrigger -Once -At ([datetime]'2099-12-31 23:59:00')
  # -Hidden 隐藏任务窗口，实测可避免可见控制台被误关/^C；电源参数防电池与合盖策略停任务
  $settings = New-ScheduledTaskSettingsSet -Hidden `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero)

  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
}
```

注册后核对四个任务的设置（期望 `Hidden=True`、`DisallowStartIfOnBatteries=False`、
`StopIfGoingOnBatteries=False`、`State=Ready`）：

```powershell
Get-ScheduledTask mutation-a-p* | ForEach-Object {
  [pscustomobject]@{
    TaskName = $_.TaskName
    State = $_.State
    Hidden = $_.Settings.Hidden
    DisallowStartIfOnBatteries = $_.Settings.DisallowStartIfOnBatteries
    StopIfGoingOnBatteries = $_.Settings.StopIfGoingOnBatteries
  }
} | Format-Table -AutoSize
```

### 3.3 手动启动

```powershell
1..4 | ForEach-Object { Start-ScheduledTask -TaskName "mutation-a-p$_" }
Get-ScheduledTask mutation-a-p* | Select-Object TaskName, State | Format-Table -AutoSize
```

2099 占位触发不会自动启动；`Start-ScheduledTask` 立即运行。`-Hidden` 下不出现可误关的控制台
窗口，四路进程脱离调用者的进程树，宿主重启不影响已注册任务（但待机/合盖仍可能暂停进程，
保持接通电源、不闭合机盖）。

### 3.4 只读监控

```powershell
foreach ($n in 1..4) {
  $name  = "mutation-a-p$n"
  $jsonl = Join-Path $env:TEMP "$name.jsonl"
  $log   = Join-Path $env:TEMP "$name.log"
  $done  = if (Test-Path $jsonl) { @(Get-Content $jsonl | Where-Object { $_.Trim() -ne '' }).Count } else { 0 }
  $tail  = if (Test-Path $log) { (Get-Content $log -Tail 1) -join ' ' } else { '(尚未产生日志)' }
  $state = (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue).State
  "p$n | State=$state | 已完成锚=$done | 日志尾：$tail"
}
```

监控只读打开结果文件与日志，不对运行中进程做写操作，也不在窗口内改仓库文件。中途被杀时 jsonl
最后一行可能只写了一半，`--resume` 会忽略撕裂尾行并重跑该锚；不要手工补行。

### 3.5 收尾：先验收，再 Unregister

先逐路看 rc 与日志尾（日志末行应为 `EXIT_CODE=0`）：

```powershell
foreach ($n in 1..4) {
  $name = "mutation-a-p$n"
  $log  = Join-Path $env:TEMP "$name.log"
  $code = (Get-ScheduledTaskInfo -TaskName $name).LastTaskResult
  $tail = if (Test-Path $log) { (Get-Content $log -Tail 3) -join ' / ' } else { '' }
  "p$n | LastTaskResult=$code（期望 0）| 日志尾：$tail"
}
```

再做 JSONL 聚合（结果以 JSONL 为准，字段见 `reports/fix-a-gate-resume.md` 2.2）：

```powershell
$temp = $env:TEMP
$rows = foreach ($n in 1..4) {
  $path = Join-Path $temp "mutation-a-p$n.jsonl"
  if (Test-Path $path) {
    Get-Content $path | Where-Object { $_.Trim() -ne '' } | ForEach-Object { $_ | ConvertFrom-Json }
  }
}
"记录总数：$($rows.Count)（期望 127）"
"唯一锚号：$((($rows.id -replace '^M','') | Sort-Object -Unique).Count)（期望 127）"
"抓到：$(($rows | Where-Object { $_.caught -eq $true }).Count)（期望 127）"
"未生效：$(($rows | Where-Object { $_.applied -ne $true }).Count)（期望 0）"
"环境失败：$(($rows | Where-Object { $_.environmental -eq $true }).Count)（期望 0）"
"还原复跑未全绿：$(($rows | Where-Object { $_.restore.recheckGreen -eq $false }).Count)（期望 0）"
"还原或指纹异常：$(($rows | Where-Object { $_.restore.restored -eq $false -or $_.restore.libIntact -eq $false }).Count)（期望 0）"
$retryCount = ($rows | ForEach-Object { @($_.restore.retries).Count } | Measure-Object -Sum).Sum
"重试留痕：$retryCount 条（逐条核对锚号与两次结果）"
$nums = $rows | ForEach-Object { [int]($_.id -replace '^M','') }
$dup = @($nums | Group-Object | Where-Object Count -gt 1)
$missing = @(1..127 | Where-Object { $_ -notin $nums })
"重叠锚号：$($dup.Count)（期望 0）；缺失锚号：$($missing.Count)（期望 0）"
$rows | Group-Object suitesHash | Select-Object Count, Name | Format-Table -AutoSize
```

检查每路污染检查段没有失败标记，并复核锚表未被污染：

```powershell
foreach ($n in 1..4) {
  $log  = Join-Path $env:TEMP "mutation-a-p$n.log"
  $bad  = @(Select-String -Path $log -SimpleMatch ([char]0x2717)).Count
  "p$n 日志中失败/污染标记（0x2717）行数：$bad（期望 0）"
}

node test/test-mutation.mjs --check-anchors   # 在仓库根执行，期望 127/127
```

确认完整后再清理任务（任务只是启动器，删除任务不会删除已落盘的结果与日志）：

```powershell
1..4 | ForEach-Object { Unregister-ScheduledTask -TaskName "mutation-a-p$_" -Confirm:$false }
Get-ScheduledTask -TaskName 'mutation-a-p*' -ErrorAction SilentlyContinue   # 无输出表示已清理
```

完成验收后再按需清理 `%TEMP%` 下的 ps1/log/jsonl；若要把证据留在仓库，须另由 lead 决定，
本跑法默认不把临时证据写进仓库。

### 3.6 常见故障与编码提示

- `LastTaskResult` 非 0 或日志末行不是 `EXIT_CODE=0`：先看日志里的「污染检查」「还原失败」
  「未生效」段；退出码 2 是环境/还原/污染问题，不能当通过。
- 任务 `State=Ready` 但结果行数不增长：确认已执行 `Start-ScheduledTask`，确认任务动作里的
  `node` 可被找到（必要时在启动脚本里写 node 绝对路径）。
- 合盖/电池中断：确认注册时三个参数生效（3.2 的核对命令），保持接通电源、不闭合机盖。
- 撕裂尾行：只容忍最后一行未写完，`--resume` 会重跑该锚；中间行损坏会拒绝续跑（退出码 2）。
- **编码提示**：PowerShell 5.1 对**无 BOM 的 UTF-8 脚本**按 ANSI 解码，本仓库路径含中文，
  资源管理器里手写/保存 `.ps1` 会乱码并导致 `Set-Location` 失败。做法：把注册命令直接在仓库根
  的 PowerShell 交互执行（用 `(Get-Location).Path` 取路径、不写中文字面量），由 `Set-Content
  -Encoding utf8` 生成的每路启动脚本自带 BOM；若手工保存脚本文件，必须存为 UTF-8 带 BOM。
- 日志是 UTF-8（本页 `Out-File -Encoding utf8` 写法），用 `Get-Content`、`Select-String` 或
  bash 的 `grep` 都能读；如果改用 PowerShell 默认的 `*>` 重定向，日志会变成 UTF-16，追加行
  必须用同一编码，不要混用两种编码。

## 四、验收口径

并行跑法不改变脚本的退出码语义（0 全抓到；1 有漏网或未生效；2 环境/还原/污染问题），但把
「一条命令跑完全量并 rc0」拆成「每路 rc0 + 聚合校验」。通过须**同时**满足：

| 序号 | 验收项 | 判据 |
| --- | --- | --- |
| 1 | 每路 rc0 | 每路日志末行 `EXIT_CODE=0` 且 `LastTaskResult=0`；任一路非 0 不通过 |
| 2 | 分区并集 | 四区间互不重叠、并集 = 全部锚号；记录数 = 127、唯一锚号 = 127、缺失 0、重叠 0 |
| 3 | 抓取 | 127/127 `caught=true`；0 未生效（`applied` 非 true）、0 环境失败（`environmental=true`）、0 未抓到 |
| 4 | 还原复跑 | 每锚 `restore.restored`、`restore.libIntact`、`restore.recheckGreen` 均为 true（未生效锚 `recheckGreen=null`，无需还原复跑） |
| 5 | 污染检查 | 每路污染检查 0 个失败标记；lib 指纹与初始一致；结束后 `--check-anchors` 仍 127/127 |
| 6 | 套件一致 | 四路 JSONL 的 `suitesHash` 相同（同一份 SUITES，抓取口径可比） |
| 7 | 重试留痕 | 每次重试在 JSONL `restore.retries` 与日志「还原复跑重试留痕」中逐条记录：锚号、第一次失败套件与断言、重试结果；两次都红判还原失败（退出码 2），不得吞掉 |

重试只发生在「还原复跑」一层，抓取判定、lib 指纹、污染检查不重试（脚本既有设计，本文不复述）。
耗时对外口径：墙钟 = 首路启动到末路结束；单跑外推 = 锚数 × 单锚耗时（本机实测 73-78 秒/锚，
127 锚约 2.58-2.75 小时）；加速 = 单跑外推 / 墙钟。

## 五、何时不该并行

1. **清洁窗口被占用时不得并行**：运行窗口内还有其它工位要改 `lib/`、`test/` 等复制项，或还要跑
   其它测试套件时，不得启动并行闸。独占清洁窗口只在所有写码工位结束后开（等窗口或串行跑，
   不能边改边跑）；也不得与其它测试并行（CPU 争用会拖红性能断言，且污染无法归因）。
2. **单进程内多锚不可拆**：脚本是单线程顺序执行（每锚 = 施加变异 + 两轮全部套件 + 还原复跑），
   没有线程/协程级并行，一个 tempDir 只服务一个进程。并行只能按进程分区；不要试图在单进程内
   改脚本开线程跑多锚，也不要让两路共享 tempDir 或结果文件。
3. **验收口径要求「单进程连续跑完全部锚并 rc0」时不适用**：分区聚合口径是「每路验收再汇总」，
   与单进程口径不等价；需要单进程口径时按串行跑法另行安排窗口（本页不展开）。
4. **资源不足时不适用**：每路都要跑完整基线 + 两轮 27 个套件，四路实测 compute 合计 12070 秒；
   核数/内存不足时加速比下降，且 CPU 争用会把性能断言（如 `test.mjs` 的规模耗时比断言）拖红，
   触发还原复跑重试。
5. **锚表或 SUITES 刚改过、尚未重新做全量验锚时不适用**：先 `--check-anchors` 127/127 再分区启动；
   改过锚表或套件表后旧结果文件不可续用。
6. **只做定点验证（`--only=Mxx`）时不需要并行**：单锚直接跑即可，分区开销大于收益。

## 六、实测数据（2026-12-08，四路并发）

条件：Windows 本机 32 核 / 约 14 GB 空闲；锚表 127（M1-M127）、SUITES 27；四路进程级并发，
每路独立隐藏计划任务（`-Hidden`、`-AllowStartIfOnBatteries`、`-DontStopIfGoingOnBatteries`、
trigger 2099 占位、手动 `Start-ScheduledTask`）。

| 路 | 锚区间 | 锚数 | rc | 抓取 | 还原复跑 | 重试 | 污染检查 | 墙钟 | 平均锚耗时 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| p1 | M1-M32 | 32 | 0 | 32/32 | 32/32 | 0 | 92 通过 / 0 失败 | 3025 秒 | 93 秒 |
| p2 | M33-M64 | 32 | 0 | 32/32 | 32/32 | 0 | 92 通过 / 0 失败 | 3093 秒 | 95 秒 |
| p3 | M65-M96 | 32 | 0 | 32/32 | 32/32 | 1（M65） | 92 通过 / 0 失败 | 3116 秒 | 96 秒 |
| p4 | M97-M127 | 31 | 0 | 31/31 | 31/31 | 2（M106、M127） | 92 通过 / 0 失败 | 3059 秒 | 97 秒 |

摘要：127/127 被抓、0 未生效 / 0 环境失败 / 0 未抓到；127/127 锚还原复跑全绿；每路污染检查
通过；四路 `suitesHash` 一致。重试留痕 3 次（M65 / M106 / M127），三次均第一次红在
`test/test.mjs` 的 `[60] A-02 规模翻倍耗时比 < 3`（负载相关的性能断言），重试一次后全绿。

耗时：四路墙钟 **3116 秒（51 分 56 秒，19:13:28 → 20:05:23）**；单跑外推 127 × 73-78 秒 =
2.58-2.75 小时（任务书口径约 2.7 小时），加速 **2.98-3.18 倍**（约 3 倍）；四路 compute 合计
12070 秒，并发利用率 3.87 倍。

证据位置：`reports/mutation-gate.md` 第六节（逐路结果、JSONL 字段、重试逐条记录、清洁窗口核对）；
`test/TEST-PLAN.md` §6.9/§11.3（操作口径补充；`test/` 为开发态目录，不入库）。

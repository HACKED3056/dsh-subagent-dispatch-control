# 工位报告：B1 AGENTS 纪律四条 + K6 两态文案

- 日期：2026-12-08
- 工位：b1-agents（task-76）；批次：B 类批次 B1（纪律与机制增强）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 写域内写入：AGENTS.md、lib/tools.mjs（send_interrupt 文案面）、test/test-integration.mjs（§26.27）、reports/fix-b1-agents.md
- 写域外未改：lib/stuck.mjs（B2 写域）、lib/dispatch-gate.mjs、test/test-mutation.mjs、update.md、TODO.md
- 声明档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书给定）

## 一、结论

1. **验收①完成（AGENTS.md 四条纪律 + B3 组织结构条目）**：新增 9 条、共 32 行，既有条目零删除零改动
   （`git diff AGENTS.md` = 32 insertions(+), 0 deletions）。落点：
   - §一 执行者分层：+1 条（line 23）实现层向下拆分延伸句，说明不改变白名单；
   - §二 长任务规则：+2 条（line 31 计划书「为什么」优先；line 44 子代理中途自评上报）；
   - §三 派发与并发纪律：+4 条（line 66 禁复用与审计独立；line 71 组织结构派发 owner 责任制；
     line 75 拆分判据；line 79 worker 无 spawn 能力时的上报路径）；
   - §四 模型档与路由纪律：+1 条（line 119 暂停落定确认，紧邻既有两态叫停条目）；
   - §六 报告与产出契约：+1 条（line 140 有子任务时 owner 报告补子任务验收结论）。
   B3 组织结构条目采用 reports/fix-b3-org.md §4.6 的粘贴版措辞，保留 lead 指定三条硬边界
   （向下拆路数计入既有并发授权且 worker 不得自授权、子任务一律全新 agent、主任务 complete 权不下放）。
2. **验收②完成（K6 两态统一）**：lib/tools.mjs 的 send_interrupt 工具 description 由旧单态
   「结掉共享任务」改为两态原文，与 AGENTS.md §四既有口径逐字一致（`暂停=共享任务保持 in_progress
   （便于续接，不结任务）；终止=complete`）；同文件 inbox 消息文案一并对齐，`lib/tools.mjs` 全文
   「结掉共享任务」零残留。lib/dispatch-gate.mjs 中断提示仍单态，不在本批写域（见 5.1）。
3. **验收③完成**：test/test-integration.mjs 追加 §26.27 共 5 条断言（§26.27.0/a/b/c/d），
   test-integration 由 464 通过 → **469 通过、0 失败**（增量恰 5，既有断言零漂移）；主套件
   test/test.mjs 1752 通过 / 0 失败；test-gap-workflow 125 通过 / 0 失败；锚点校验 127/127。
   锚候选 3 个：find 串均恰命中 1 次代码行、替换后 node --check 合法、定点实测红（见 2.4）。

## 二、证据

### 2.1 AGENTS.md 只增不删与落点

- `git diff --stat`：`AGENTS.md | 32 +++++++`；`git diff -U0 AGENTS.md | grep '^-' | grep -v '^---'` 输出为空。
- 既有 40 条规则（含 §二/§九「当前 113 锚」与 §四「插件文案仍要求 complete」等已过期状态句）
  按纪律一字未删改；过期事实记入 5.1/5.2，未静默修改。
- 纪律到节位的映射（语义归位）：

| 纪律 | 落点 | 行号 | 依据 |
| --- | --- | --- | --- |
| a 暂停落定确认 | §四（紧邻既有暂停/终止两态条目） | 119 | 2026-12-08 实测 i1 仍处于 running 时即宣布休息 |
| b 禁复用与审计独立 | §三（紧邻 claim 纪律） | 66 | i3 四轮续接累计 30.8M tok；审计复用执行者上下文出现自证偏误 |
| c 计划书「为什么」优先 | §二（计划生成纪律） | 31 | 用户 2026-12-08 计划书沟通偏好 |
| d 子代理中途自评上报 | §二（紧邻 worker 侧对等义务） | 44 | 与 reports/fix-b3-org.md §4.2.1 结构化上报同一格式 |
| B3 组织结构协议 | §一（延伸句）/§三（三条）/§六（报告句） | 23/71/75/79/140 | reports/fix-b3-org.md §4.1/§4.2/§4.6 |

### 2.2 K6 改动

`git diff lib/tools.mjs`（4 insertions(+), 2 deletions(-)）：

- description：`'要求它把已完成部分写进报告、结掉共享任务，不要再开新工作。'`
  → `'要求它把已完成部分写进报告、不要再开新工作；'`
  + `'共享任务按两态处置——暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。'`
- inbox 消息：`'\n把已完成部分写进报告、结掉共享任务，不要再开新工作。'`
  → `'\n把已完成部分写进报告、不要再开新工作；共享任务按两态处置——'`
  + `'暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。'`
- 常量核对：`grep -c "结掉共享任务" lib/tools.mjs` → 0；AGENTS.md → 0（本批未动其既有条目）。
- 两态原文与 AGENTS.md §四逐字同词（仅 96 列折行差异，§26.27d 以空白归一后比较）。

### 2.3 测试与静态检查

| 命令 | 结果 |
| --- | --- |
| `node --check lib/tools.mjs` | OK |
| `node --check test/test-integration.mjs` | OK |
| `node test/test-integration.mjs`（改前基线） | 464 通过，0 失败 |
| `node test/test-integration.mjs`（改后） | **469 通过，0 失败**（增量恰 5 = §26.27.0/a/b/c/d） |
| `node test/test.mjs` | 1752 通过，0 失败（含 test-main-3 [61] send_interrupt 既有 30 条；消息文案改动未破坏 B2-1-13/B2-1-23 等断言） |
| `node test/test-gap-workflow.mjs` | 125 通过，0 失败（G21 降级三态断言零漂移） |
| `node test/test-mutation.mjs --check-anchors` | 锚点校验 127/127 通过（本批未改锚表） |

### 2.4 锚候选与定点实测红

方法：临时改 lib/tools.mjs → 跑 test-integration 记录红点 → 还原（脚本 trap EXIT 还原；三次均
`node --check` 通过、`git diff lib/tools.mjs` 恢复为本批 4+/2-）。find 串唯一性：三条 `grep -c` 均 = 1。

| 候选 | file | find | replace | 期望与实测红点 |
| --- | --- | --- | --- | --- |
| B1-1 描述回退单态 | lib/tools.mjs | `要求它把已完成部分写进报告、不要再开新工作；` | `要求它把已完成部分写进报告、结掉共享任务，不要再开新工作。` | §26.27a + §26.27b 红（实测已红） |
| B1-2 inbox 消息回退单态 | lib/tools.mjs | `把已完成部分写进报告、不要再开新工作；共享任务按两态处置——` | `把已完成部分写进报告、结掉共享任务，不要再开新工作。` | §26.27b + §26.27c 红（实测已红） |
| B1-3 两态措辞漂移 | lib/tools.mjs | `共享任务按两态处置——暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。` | `共享任务按两态处置——暂停=保持 in_progress（不结任务）；终止=complete。` | §26.27a 红（实测已红） |

三次定点跑均 exit=1、红点与期望一致；候选编号待锚表工位入组时顺延分配（当前 127 锚）。

### 2.5 协同与依赖

- B3 建议稿 reports/fix-b3-org.md 已落盘并读取 §4.1/§4.2/§4.6/§4.7；AGENTS.md 落字措辞取自 §4.6。
- lead 2026-12-08 消息确认：采用 B3 修正口径（全量变异闸进程级分区可并行、单进程内多锚不可拆、
  清洁窗口内不得与写工位并行），保留三条硬边界；已执行，未采用任务书旧理由「共享变异目录不得拆」。
- test-integration.mjs 与 B2 共享：§26.27 落于文件末尾最终 console.log 之前，发信时 B2 尚未落字；
  已 send_message b2-watchdog 告知 §26.28 追加在 §26.27 之后，节号未撞。
- 本工位与 B2 的写域重叠仅 test-integration.mjs 一节，按约定分节追加；lib/stuck.mjs 未触碰。

## 三、文件

只读清单（未修改）：

- reports/fix-b3-org.md（§4.6 可粘贴落字文本；§4.7 口径修正）
- reports/audit-final-agents.md（K6 缺口原始记录）
- reports/audit-verify-docs-2.md（插件旧单态三处盘点）
- lib/dispatch-gate.mjs（中断提示旧文案定位，未改）
- test/test-mutation.mjs（COPY_FILES 确认 AGENTS.md 不在变异副本；127 锚校验）
- test/test-main-3.mjs（[61] B2-1-13 / B2-1-23 既有断言核对）
- test/test-gap-workflow.mjs（G21 send_interrupt 降级断言核对）
- TODO.md（K6 排队状态）、package.json（脚本入口）

写入清单：

- AGENTS.md（+32 行 / 9 条，0 删除）
- lib/tools.mjs（send_interrupt 工具 description + inbox 消息文案，+4/-2，无逻辑改动）
- test/test-integration.mjs（+§26.27 共 5 条断言）
- reports/fix-b1-agents.md（本文件）

## 四、决策

1. **语义归位而非新增章节**：a→§四（紧邻既有两态叫停条目），b→§三（紧邻 claim 纪律），
   c/d→§二（计划书与 worker 义务），B3 组织结构→§一（白名单延伸一句）+§三（owner/判据/
   无 spawn 三条）+§六（报告补充句）。与 B3 §4.6 三段落字建议一致。
2. **只增不删**：既有 40 条规则一字未动；已过期的「当前 113 锚」「插件文案仍要求 complete」
   状态句不在本批静默改，列入未解决问题 5.1/5.2 由 lead 收尾同步。
3. **K6 写域判断**：任务书 ② 括注 lib/tools.mjs「仅 description 段」，补充要点 3 允许对同文件
   其它同款旧口径一并对齐。inbox 消息文案同属 send_interrupt 文案面，且不影响既有断言
   （B2-1-13 断的是 dispatch-gate 注入文案；B2-1-23 只断「lead 已请求停止」与投递次数），
   故一并对齐，使 lib/tools.mjs 全文零残留；dispatch-gate.mjs 不在写域，不越界。
4. **全量变异闸口径**：按 lead 消息与 B3 §4.6/§4.7 采用修正口径（进程级分区可并行 / 单进程内
   多锚不可拆 / 清洁窗口内不得与写工位并行），不写任务书旧理由；三条硬边界全部保留。
5. **断言设计**：a 锁 description 两态原文与旧词零残留；b 锁 lib/tools.mjs 全文旧词零残留
   （覆盖 description 与 inbox 两面）；c 用真实 execute + 假 subagents 捕获 inbox 投递块；
   d 锁 AGENTS.md 同口径（空白归一后比较，容忍 96 列折行）。d 在变异副本跳过（见 5.5），
   不阻塞 127 锚基线。
6. **节号**：§26.27 为首落者（§26.24/§26.26 当前为空号，无冲突）；已告知 B2 追加 §26.28 于其后。

## 五、未解决问题

1. **K6 未完全闭环**：lib/dispatch-gate.mjs 中断提示仍含旧单态「结掉共享任务
   （team_task_update action: complete）」，不在本批写域；该面是子代理最直接可见的叫停文案。
   建议下一文案批次或 lead 收尾统一为两态，并同步 AGENTS.md §四 既有状态句（现写「插件文案
   待改（TODO 排队）」，因只增不删未改动）。
2. **AGENTS.md 既有过期数字**：§二/§九「当前 113 锚」与实测 127 锚（--check-anchors 127/127）
   不符（A 批扩锚后未同步）；按「既有条目一字不删改」纪律未动，需 lead 收尾按最新锚数同步。
3. **update.md / TODO.md 未更新**：本批测试数字（test-integration 464 → 469）、K6 落地状态、
   锚候选待入组等需进变更日志/待办；不在 B1 写域（TODO.md 另有 B2 在改），由 lead 收尾。
4. **锚候选待入组**：B1-1/B1-2/B1-3 已定点实测红（2.4），但未写入 test/test-mutation.mjs
   （不在 B1 写域）；入组编号待锚表工位分配（当前 127 锚，新编号顺延）。
5. **§26.27d 的副本覆盖缺口**：test-mutation.mjs 的 COPY_FILES 不含 AGENTS.md，变异副本中该
   断言跳过（仓库环境硬断言）。若要求锚在副本也验证文档对齐，需把 AGENTS.md 加入复制清单
   （属锚表/变异脚本写域，非 B1）；当前三条候选均可由 a/b/c 在副本抓到，不影响抓取率。
6. **B3 遗留裁决项**：模板单一源、子任务立项阈值等见 reports/fix-b3-org.md §五，不在 B1 范围。

# A1 文档一致性审计报告（audit-verify-docs）

日期：2026-12-07
工位：audit-verify-docs（task-24，三层结构审计层 A1）
对象：F1（文档重构 + pre-commit hook）、F2（插件文案 N5/N3/N4 + 契约句表→树）、F3（解析器接线 + 树 effort 归位）之后的文档侧一致性
纪律：本报告只读审计；除本文件外未写入仓库任何文件；不采信 F1/F2/F3 自述，全部独立核验与复现。

## 一、结论

1. **46 条矩阵核对：一致 43 条 / 不一致 3 条（AG-17、AG-20、AG-21），无「删错」、无整条丢失。**
   46 条全部能在新 AGENTS.md / docs/CONFORMANCE.md / scripts/pre-commit.mjs 找到落点；AG-39 的唯一删除有明确替代策略句。
   3 条不一致是同一根因：变更日志字段 schema 的指针指向 `scripts/pre-commit.mjs`，但脚本只实现日期提示、测试数字、锚号变化三项，未定义/校验版本档位、提交 hash、路由对账、部署状态（真实字段清单仍在 `update.md:3`，非本批文件）。
2. **口径漂移：AG-11 与插件行为一致；AG-25 与闸门实际一致；AG-15 的文档两态与插件叫停文案「结掉共享任务」仍正面矛盾（F2 未修，记为遗留）。**
   另发现 AG-12 配套句「F2 批次在途」已过时（F2 已落地 N5）、第八节排队清单把 3 项已落地事项仍列为「在途」、第八节「TODO.md 升级排队节」为悬空引用。
3. **契约句与实现一致：`依赖表` 旧口径在 AGENTS.md/docs/lib/client.js 全部归零，仅 test/ 断言内以「旧词零残留」方式出现；独立实测「计划结构」解析与缩进树输出，与「依赖树」口径相符（用户原文 golden：nodes=2 / edges=1 / W2.modelTier=glm-5.3-flashx / effort=max）。**
4. **宿主注入行为：本会话注入的是工作树新版 AGENTS.md（sha256 `c5cb3a49…`，101 行，8009 字节），不是 HEAD 旧版（`957dfb37…`，46 行）。**
   注入正文含新版独有句（CONFORMANCE 指针、「87 锚约 40 分钟」、「已提交批次才同步」），不含旧版独有句（25-30 分钟、归档 zip 备份、一律显式传三件套）。
5. **hook 三场景独立复现全部符合预期（临时 worktree 内完成，主仓零污染）：**
   a 正常提交 → 通过 `exit=0`；b 缺 update.md → 拦截 `exit=1`；c 数字格式错（459 通过 / 3 失败）→ 拦截 `exit=1`。
   附加 d 纯文档批次 → 放行 `exit=0`；附加 e 缺 TODO.md → 拦截 `exit=1`。实测输出见 2.5。
6. **不该写的复扫：未发现 F1 引入死代码；CONFORMANCE 新增节按名称引用、无编号冲突，三条可核声明（order 11/12、owner 补记 claim/reassign-self、wire 三字段）均核实成立；README 叫停降级口径与 docs/PACKAGE-README 语义一致、无夸大。**
   发现的问题集中在引用与时效：TODO.md 无「升级排队」节（悬空）、update.md/TODO.md 仍引用旧章节名「变更日志纪律」、README 内部「解析不到按 1 路」与「计划闸要求显式路数」两处口径打架（后两条为遗留，非 F1 引入）。
7. **问题分级：P1 阻塞 0 项 / P2 建议 4 项 / P3 记录 10 项。** 明细见 2.7。A1 判定：文档侧无阻塞项；P2 均属文档指代与时效，建议 lead 收尾提交时一并修正。

## 二、证据

### 2.0 验证基线与方法

| 项 | 值 |
|---|---|
| 审计时间 | 2026-12-07 09:38-09:50（Asia/Shanghai） |
| 仓库 / HEAD | D:/桌面/github上传/dsh-subagent-dispatch-control；`fd2f530`（main） |
| 工作树状态 | 已修改 10 个文件（AGENTS.md、README.md、docs/CONFORMANCE.md、docs/FLOW-COVERAGE.md、docs/STAGE3-CONTRACT.md、docs/wiki/使用指南.md、lib/dispatch-gate.mjs、lib/inject.mjs、lib/tools.mjs、lib/workflow-plan.mjs）+ reports/ 未跟踪报告 9 份 |
| AGENTS.md 工作树 | sha256 `c5cb3a499cc17bd4b6082c2a3908c413b41bd3cd6d0afea9ec412b17f247e3c8`，101 行，8009 字节，mtime 2026-12-07 01:08:03 |
| AGENTS.md HEAD | sha256 `957dfb37ddf47d9e20b0eab57bfdc877d6c834666149d5e7f6250f357f125fde`，46 行 |
| CONFORMANCE.md | sha256 `882d9a757c9b9f4311f44ecd2a333980e3e132eb9b0426711a3803539ffaaba9`，305 行 |
| README.md | sha256 `59ead72769c4a4d5ba8947068df5a34f0e2bd0295081a4d7c05f9d7d6c9975a9` |
| scripts/pre-commit.mjs | sha256 `a6f23a6f9c0260f620e17ed57ab0ca892fc6c82673479e37b06c54e64887a5b0`，321 行（被 `.gitignore:9 /scripts/` 忽略，开发态资产） |
| 运行环境 | node v24.21.0；git 2.56.0.windows.4.niugit |
| 本工位声明档 | provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（按任务书三件套记录；本工位无回执可核，如实标注） |

方法：46 条以 reports/audit-final-agents.md 的 2.2 矩阵为「原判定」，以 reports/fix-f1-docs-hook.md 的 2.2 落点表为「F1 自述」，逐条对照工作树文件行号独立核验；hook 三场景在临时 worktree 独立构造复现；宿主注入以本会话 system-reminder 正文与工作树/HEAD 两版文件比对；契约句以 grep 全仓 + 实际调用解析函数复核。

注：审计矩阵的行号基准是审计当时 AGENTS.md 工作区版（含当时未提交的 L27 暂停规则，见 reports/audit-d1-docs.md:24、:59）；HEAD 提交版该行不存在。该规则已被 F1 并入新版「四、第 4 条」（AGENTS.md:55-58），内容未丢。

### 2.1 46 条逐条核对表

列说明：原判定取 audit-final-agents.md 2.2 矩阵的归属判定；F1 处置取 fix-f1-docs-hook.md 2.2；证据行号为工作树当前版本。「一致/不一致」判据：有可核验落点（规则句或机检验证）或明确删除理由为一致；落点指向的文件不含对应内容、且无删除理由为不一致。

| AG-n | 原判定 | F1 处置 | 实际落点 | 证据行号 | 核对 |
|---|---|---|---|---|---|
| AG-1 | 两者配合 | 改写 | 一、主模型定位句 + B′ 阈值段 | AGENTS.md:11、19-21 | 一致 |
| AG-2 | 两者配合 | 保留 | 一、白名单第 1 项 | AGENTS.md:14 | 一致 |
| AG-3 | 保留文档 | 保留 | 一、白名单第 2 项 | AGENTS.md:15 | 一致 |
| AG-4 | 保留文档 | 保留 | 一、白名单第 3 项 | AGENTS.md:16 | 一致 |
| AG-5 | 两者配合 | 改写 | 一、白名单第 4 项 + B′ 阈值段 | AGENTS.md:17、19-21 | 一致 |
| AG-6 | 两者配合 | 改写 | 一、白名单外收束段（近似口径 + 阈值） | AGENTS.md:19-21 | 一致 |
| AG-7 | 两者配合 | 保留 | 二、第 1 条（每路写明预计耗时） | AGENTS.md:25 | 一致（插件侧种子行字段待裁决，见 P3-08） |
| AG-8 | 保留文档 | 保留 | 二、第 1 条（>3 分钟命令型任务写成工位） | AGENTS.md:25-27 | 一致 |
| AG-9 | 保留文档 | 保留 | 二、第 2 条（起 job 前自问能否下放） | AGENTS.md:28 | 一致 |
| AG-10 | 保留文档 | 改写 | 二、第 3 条（87 锚约 40 分钟） | AGENTS.md:29-30 | 一致 |
| AG-11 | 两者配合 | 改写 | 四、第 1 条（条件式优先序 trade-off） | AGENTS.md:45-48 | 一致 |
| AG-12 | 两者配合 | 改写 | 四、第 3 条（禁令 + 三件套配套句） | AGENTS.md:51-54 | 一致（配套句时效见 P3-01） |
| AG-13 | 保留文档 | 改写 | 四、第 3 条（路由偏离措辞 + 审计报告指针） | AGENTS.md:52-53 | 一致 |
| AG-14 | 两者配合 | 保留 | 四、第 2 条（回执/check/面板核对 + 叫停重派） | AGENTS.md:49-50 | 一致 |
| AG-15 | 两者配合 | 改写 | 四、第 4 条（暂停/终止两态 + 逐个叫停 + 硬停条件） | AGENTS.md:55-58 | 一致（插件文案矛盾遗留，见 P2-04） |
| AG-16 | 升级插件（仓库工具） | 下沉 | 五、指针 + hook 缺 update.md 拦截 | AGENTS.md:63；scripts/pre-commit.mjs:183-185 | 一致 |
| AG-17 | 升级插件（仓库工具） | 下沉 | 五、指针 + hook 仅日期提示；版本档位/提交 hash 无清单、无校验 | AGENTS.md:63-65；pre-commit.mjs:209-211 | 不一致（P2-01） |
| AG-18 | 升级插件（仓库工具） | 下沉 | 五、指针 + hook 顶部新增条目判据（间接） | AGENTS.md:63；pre-commit.mjs:196-207 | 一致（间接机检） |
| AG-19 | 升级插件（仓库工具 + test-counts） | 下沉 | 五、指针 + 测试数字格式与 0 失败校验 | AGENTS.md:64；pre-commit.mjs:213-221 | 一致 |
| AG-20 | 两者配合 | 下沉 | 仅五、通用指针；hook 全文无「路由对账」字段 | AGENTS.md:63-64；pre-commit.mjs 全 321 行 | 不一致（P2-01） |
| AG-21 | 升级插件（仓库工具） | 下沉 | 仅五、通用指针；hook 全文无「部署状态」字段 | AGENTS.md:63-64；pre-commit.mjs 全 321 行 | 不一致（P2-01） |
| AG-22 | 升级插件（仓库工具） | 下沉 | 五、指针 + hook 顶部新增条目（间接） | AGENTS.md:63；pre-commit.mjs:196-207 | 一致（间接机检） |
| AG-23 | 升级插件（仓库工具） | 下沉 | 五、锚号示例 61 → 87 + hook 锚号变化校验 | AGENTS.md:65；pre-commit.mjs:223-225 | 一致 |
| AG-24 | 升级插件（仓库工具） | 下沉 | 五、指针 + hook 缺 TODO.md 拦截 | AGENTS.md:63；pre-commit.mjs:186-188 | 一致 |
| AG-25 | 两者配合 | 改写 | 三、第 1 条（两条授权路径 + fail-open 口子） | AGENTS.md:34-37 | 一致 |
| AG-26 | 两者配合 | 改写 | 三、第 2 条（write_scopes advisory 口径） | AGENTS.md:38-40 | 一致 |
| AG-27 | 两者配合 | 保留 | 三、第 3 条（首条 claim / 完成 complete） | AGENTS.md:41 | 一致 |
| AG-28 | 保留文档 | 保留 | 五、质量纪律条（终审独立复核 glm 档） | AGENTS.md:67 | 一致 |
| AG-29 | 保留文档 | 保留 | 五、质量纪律条（断言只增不减） | AGENTS.md:67 | 一致 |
| AG-30 | 两者配合 | 保留 | 五、质量纪律条 + 锚表单一事实源 | AGENTS.md:65、67 | 一致 |
| AG-31 | 保留文档（下沉） | 下沉 | CONFORMANCE「wire 三字段齐备」 | docs/CONFORMANCE.md:251-259 | 一致 |
| AG-32 | 保留文档（下沉） | 下沉 | CONFORMANCE「无单槽注册」（order 11/12 可核） | CONFORMANCE.md:261-267；client.js:3688、10296 | 一致 |
| AG-33 | 保留文档（下沉） | 下沉 | CONFORMANCE「可选服务 ctx.get?.() + try/catch」 | CONFORMANCE.md:269-277 | 一致 |
| AG-34 | 保留文档（下沉） | 下沉 | CONFORMANCE「PostToolDecision 追加不改」 | CONFORMANCE.md:279-286 | 一致 |
| AG-35 | 保留文档（下沉） | 下沉 | CONFORMANCE「waterfall next() 恰一次」 | CONFORMANCE.md:288-295 | 一致 |
| AG-36 | 保留文档（下沉） | 下沉 | CONFORMANCE「共享任务板只读」（owner 补记唯一例外） | CONFORMANCE.md:297-305；todo-gate.mjs:704-720 | 一致 |
| AG-37 | 保留文档 | 保留 | 九、第 1 条（仓库路径） | AGENTS.md:95 | 一致 |
| AG-38 | 保留文档 | 保留 | 九、第 2 条（test/scripts gitignore + 归档失效） | AGENTS.md:96-97；.gitignore:8-9 | 一致 |
| AG-39 | 删除归档 | 删除 | 旧「归档 zip 备份」表述删除；替代策略句并入九、第 2 条 | AGENTS.md:96-97；fix-f1-docs-hook.md:80 | 一致（有删除理由） |
| AG-40 | 保留文档 | 保留 | 九、第 3 条（变异闸入口） | AGENTS.md:98 | 一致 |
| AG-41 | 保留文档 | 保留 | 九、第 3 条（--check-anchors 87 锚） | AGENTS.md:98 | 一致 |
| AG-42 | 保留文档 | 保留 | 九、第 3 条（--only=Mxx 定点） | AGENTS.md:98 | 一致 |
| AG-43 | 两者配合 | 保留 | 九、第 4 条（部署目录 + 已提交批次才同步） | AGENTS.md:99-100 | 一致 |
| AG-44 | 保留文档 | 保留 | 九、第 5 条（MSYS /tmp） | AGENTS.md:101 | 一致 |
| AG-45 | 保留文档 | 保留 | 九、第 5 条（python 用 Windows 路径） | AGENTS.md:101 | 一致 |
| AG-46 | 保留文档 | 保留 | 九、第 5 条（bash heredoc 单引号） | AGENTS.md:101 | 一致 |

统计：一致 43 条（其中 AG-18、AG-22 为「顶部新增条目」间接机检，AG-7 带待裁决备注）；不一致 3 条（AG-17、AG-20、AG-21），根因同一（P2-01），不涉及规则文本丢失。

F1 报告分布自洽性核对：保留 20 + 改写 10 + 下沉 15 + 删除 1 = 46，与表一致。但 fix-f1-docs-hook.md:89 写「口径改写 6 组」实际列了 8 个编号（AG-1/5/6、AG-11、AG-12、AG-15、AG-25、AG-26），应为 8 组（P3-07，仅报告数字瑕疵）。

新 AGENTS.md 条目数独立统计：24 个 bullet + 4 个编号项 + 一、节 2 段 = 30 条，满足「≤30 条」验收（依据：`grep -c '^- '` = 24，`grep -cE '^[0-9]+\. '` = 4，一、节两段散文各计 1）。

### 2.2 口径漂移复扫

| 断点 | 文档口径 | 插件实际 | 证据 | 结论 |
|---|---|---|---|---|
| AG-11 条件式优先序 | 精确档位/逐字对账 → 手动三件套；否则不传，让界面/tier 注入生效；显式传参会令注入让路 | 调用方显式指定 provider/model（含只给 reasoning_effort）→ 不注入（willInject=false）；否则按「已确认 tier > 界面选择」注入；显式不带 effort 会按官方规则清除 effort | AGENTS.md:45-48；lib/inject.mjs:288-292、320、347-361；lib/route.mjs:104-108、127-139、201-218 | 一致（判据同源，仅文档未写 tier 优先于界面选择的顺序，属简化不属矛盾） |
| AG-15 暂停两态 | 暂停=共享任务保持 in_progress；终止=complete；叫停逐个调用，硬停是条件发生 | 叫停文案三处要求「结掉共享任务（team_task_update action: complete）」：工具描述、消息文案、中断提示 | AGENTS.md:55-58；lib/dispatch-gate.mjs:752；lib/tools.mjs:3370、3489 | 不一致（P2-04，遗留；F2 未修，F1 报告 6.5-1 已列为遗留） |
| AG-25 放行口子 | 拿不到 agent.session.id 时放行并 warn 一次（逃生阀），不得把「闸没拦」当授权 | `sessionKeyOf` 为 undefined → `warnOnce('no-session-key', …)` + `verdict={block:false}`；另有机制不可用、sanityCap、agent.id≠session.id 等 fail-open 分支 | AGENTS.md:34-37；lib/gate.mjs:552-558（另 :576-579、:587-590、:597-600、:619-622） | 一致（行为符）；文档只写一种口子、且借用了代码里指 sanityCap 的「逃生阀」一词（P3-04） |
| AG-12 配套句 | 「提示文案正在改为三件套口径（F2 批次，TODO 排队），落地前以本文件为准」 | F2 已落地：两处提示均为三件套句 | AGENTS.md:53-54；lib/inject.mjs:232；lib/tools.mjs:1010 | 时效过期（P3-01），不构成行为矛盾 |
| 第八节在途清单 | 「当前在途：两件套文案改三件套口径与词表单一源（先修）、计划契约句表改树口径、…、pre-commit 变更日志校验脚本」 | 三项已落地：N5 三件套句、D-06 依赖表→依赖树、scripts/pre-commit.mjs 已建 | AGENTS.md:88-91；lib/tools.mjs:429；scripts/pre-commit.mjs 全文 | 时效过期（P2-02） |
| 第八节排队指针 | 「排队与工作量见 TODO.md『升级排队』节」 | TODO.md 仅两节：「进行中 / 待办」「已完成（本会话）」 | AGENTS.md:88；TODO.md:1、6、19 | 悬空引用（P2-03） |
| 变更日志章节名 | update.md、TODO.md 均引用「AGENTS.md『变更日志纪律』」 | 新 AGENTS 章节为「五、变更日志与质量纪律」 | update.md:3；TODO.md:4；AGENTS.md:61 | 引用失效（P3-02，F1 改写章节名而两文件不在其写域） |
| 词表「显式/手动」 | 「手动指定」用于来源标签；「显式传参」用于动作描述 | 插件提示仍写「显式传 provider/model」；AGENTS.md:47 写「显式传参会令注入让路」 | AGENTS.md:46-47；lib/inject.mjs:232；lib/tools.mjs:1010；docs/FLOW-COVERAGE.md:62、144 | 两种词形并存（P3-05，D-01 未展开项） |

### 2.3 契约句与实现一致性（「依赖表」旧口径残留）

grep 范围：`*.md`、`*.mjs`、`*.js`，排除 reports/、node_modules、.git。

- AGENTS.md / README.md / docs/ / lib/ / client.js：`依赖表` 命中 0 处。
- 仅 test/test-integration.mjs:6493、6741、6745、6748、6750 出现旧词，且全部是「旧词零残留」断言（`assert.equal(PLAN_STRUCTURE_CONTRACT.includes('依赖表'), false)`、种子行不得残留旧词），属有意保留。
- 契约常量现行文本：`lib/tools.mjs:429`「…批准后回执将展示阶段-工位-依赖树。」；JSDoc :416、:422、:442 同步为「依赖树」。
- 独立实测（不经 F2/F3 报告，直接调用实现；用户 2026-12-06 原文，单行写法）：

```text
nodes=2 edges=1 warnings=0
W2.modelTier=glm-5.3-flashx W2.effort=max
--- 树输出 ---
├─ 阶段1 · 1 个工位
│    └─ 工位W1（deepseek-flash · effort=max）
└─ 阶段2 · 1 个工位
     └─ 工位W2（glm-5.3-flashx · effort=max）  依赖 W1
```

结论：契约句「依赖树」与实际呈现（缩进树）一致，旧口径零残留。

### 2.4 宿主注入行为实测

方法：本会话 system-reminder 的「Instructions from: AGENTS.md」正文与工作树文件、HEAD 提交版三方比对；注入源是磁盘工作树文件（非 git 对象）。

| 比对点 | 工作树（注入源） | HEAD 提交版 | 注入正文实际出现 |
|---|---|---|---|
| 源码级硬约束指针句 | 有（AGENTS.md:7「按名称引用，不写编号」） | 无 | 有 |
| 变异全量时长 | 「当前 87 锚约 40 分钟」（:29） | 「≈ 25-30 分钟」（HEAD:21） | 有新版句，无旧版句 |
| 归档表述 | 「归档 zip 停在 1.1.0，已失效」（:96-97） | 「归档 zip 备份」（HEAD:43） | 有新版句，无旧版句 |
| 派发路由纪律 | 条件式优先序（:45-48） | 「一律显式传 provider/model/reasoning_effort」（HEAD:24） | 有新版句，无旧版句 |
| 部署同步例外 | 「已提交批次才同步（未提交 WIP 不部署）」（:99-100） | 「改后同步，宿主重启生效」（HEAD:45） | 有 |

结论：本会话宿主注入的是**新版工作树 AGENTS.md**。注入 digest（源文件 sha256）：`c5cb3a499cc17bd4b6082c2a3908c413b41bd3cd6d0afea9ec412b17f247e3c8`（101 行 / 8009 字节）；旧版对照 `957dfb37ddf47d9e20b0eab57bfdc877d6c834666149d5e7f6250f357f125fde`（46 行）。文件 mtime 2026-12-07 01:08:03 早于本会话开始时间，注入无竞态。

### 2.5 hook 三场景独立复现（临时 worktree）

演练环境：`git worktree add --detach /d/tmp-a1-hook HEAD`（同仓 worktree，HEAD=fd2f530，独立索引）；把工作树 `scripts/pre-commit.mjs`（sha256 `a6f23a6f…`）复制进临时 worktree；node v24.21.0；每场景先 `git reset --hard HEAD` 再构造 staged 状态。全部在临时 worktree 内执行，主仓工作树与索引未参与。

**场景 a：正常提交（插件改动 + update.md 顶部新条目 + TODO.md 同批，测试数字两种格式 + 锚号变化字段）**

```text
===== 场景 a：正常提交 =====
变更日志机检通过：update.md + TODO.md 同批、顶部新增条目、测试数字与锚号变化字段合格。
exit=0
```

**场景 b：缺 update.md（插件改动 + TODO.md，无 update.md）**

```text
===== 场景 b：缺 update.md =====
变更日志机检未通过（退出码 1）：
- staged 缺少 update.md：插件改动批次必须在 update.md 顶部追加一节（本次提交是否漏了变更日志）。
修正后重新 git add 再提交。紧急绕过用 git commit --no-verify，并须在 update.md 下一节留痕。
exit=1
```

**场景 c：数字格式错（459 通过 / 3 失败）**

```text
===== 场景 c：数字格式错 =====
变更日志机检未通过（退出码 1）：
- 测试数字失败数必须为 0，发现：「459 通过 / 3 失败」。套件确有失败时先修复再提交，不得带失败数字入日志。
修正后重新 git add 再提交。紧急绕过用 git commit --no-verify，并须在 update.md 下一节留痕。
exit=1
```

**附加场景（验证不过度拦截、不漏拦）**

| 场景 | 构造 | 实测 |
|---|---|---|
| d 纯文档批次 | 只改 README.md | `变更日志机检：staged 未涉及插件改动面（lib/、client.js、package.json、cordis.patch.yml、update.md、TODO.md），按文档/报告批次放行。` exit=0 |
| e 缺 TODO.md | 插件改动 + update.md 新条目，无 TODO.md | 报「staged 缺少 TODO.md：update.md 与 TODO.md 必须同批提交」；exit=1 |

**主仓零污染核对**：演练后 `git worktree remove --force /d/tmp-a1-hook` + 删除目录；`git worktree list` 仅 main；`.git/hooks/` 除 sample 外无新增文件（未安装 hook）；主仓 `git status` 与演练前一致（10 个已修改文件 + 9 份未跟踪报告）。
未覆盖项：`--install` 安装路径与真实 `git commit` 拦截未在本工位复现（不属任务三场景；F1 报告 6.3 声称已在隔离 git init 仓库验证，本工位不采信亦不否认）。

### 2.6 不该写的复扫

1. **CONFORMANCE 新增节（:242-305）无编号冲突**：六条按名称（wire 三字段齐备 / 无单槽注册 / 可选服务 ctx.get?.() + try/catch / PostToolDecision 追加不改 / waterfall next() 恰一次 / 共享任务板只读），未写「第 N 条」，与 AGENTS.md:7 的指针一致。
   三条可核声明抽样核实成立：
   - order 11/12：client.js:3688（order: 11）、client.js:10296（order: 12）；
   - owner 补记唯一写例外：todo-gate.mjs:704-720（`claim` / `reassign-self` 两种转移，不 complete/delete）；
   - wire 三字段：lib/notice.mjs:996-1001（viewSchema / view / summary 齐备，另有 assertUnclaimedFactsWireShape 形状护栏）。
2. **README 降级口径与 PACKAGE-README 一致**：README:27、:52、:157、:164 与 docs/PACKAGE-README.md:193-199 均为「优先硬停、条件不足则软叫停、逐通道如实回报、长工具调用延迟 1-2 分钟、不谎报」；README:164「三个通道尽力送达」与文中「软通道无法中断该次调用」自洽，无夸大。旧口径（三通道同时生效 / 不会留下跑到一半的状态 / 手动硬叫停 / 随时可停）在 README 与 docs/ 中 grep 归零。
3. **docs 三文件 diff 最小化**：FLOW-COVERAGE.md 与 STAGE3-CONTRACT.md 仅「显式指定」→「手动指定」各 2 处/1 处；使用指南.md 仅叫停两段降级，与 README 同款；无顺手改动。
4. **F1 写域吻合**：`git diff --stat` 中文档侧恰为 AGENTS.md、README.md、docs/CONFORMANCE.md、docs/FLOW-COVERAGE.md、docs/STAGE3-CONTRACT.md、docs/wiki/使用指南.md 六个文件 + 新建 scripts/pre-commit.mjs（被 gitignore）；lib/ 4 个文件的改动属 F2/F3 范围（见各自报告），未发现 F1 越界痕迹。
5. **发现的问题（引用与时效，非死代码）**：见 P2-02、P2-03、P3-02、P3-03、P3-06、P3-07、P3-09、P3-10。
6. **hook 触发面覆盖缺口**：package.json `files` 含 lib、client.js、cordis.patch.yml、vendor、locale、docs、icon.svg（package.json:25-35）；pre-commit.mjs:37-42 的 PLUGIN_SURFACE 只含 lib/、client.js、package.json、cordis.patch.yml。只改 locale/（运行时 UI 文案）或 vendor/ 的批次会被整批放行，不触发 update.md/TODO.md 校验（P3-06）。
7. **F1 报告措辞**：「消除仓库内三套编号的不一致」（fix-f1-docs-hook.md 决策 5）宜限定为「文档内」；源码注释仍保留多套旧编号（见 P3-03）。

### 2.7 问题清单（分级）

**P1 阻塞：0 项。** 未发现删错规则、整条丢失、文档与实现相反的硬伤，也未发现会直接导致执行错误或验收失败的文档缺陷。

**P2 建议（4 项）**

| 编号 | 问题 | 证据 | 建议 |
|---|---|---|---|
| P2-01 | 变更日志字段 schema 指针空转：AG-17/20/21 的落点指向 `scripts/pre-commit.mjs`，但脚本只实现日期提示、测试数字、锚号变化；无版本档位、提交 hash、路由对账、部署状态的字段清单或校验（grep 这些词在脚本内仅注释提到 hash 不校验）。真实字段清单仍在 update.md:3（非本批文件）。 | AGENTS.md:63-65；scripts/pre-commit.mjs:183-225、:19-20；update.md:3 | 指针改为「字段清单见 update.md 头注；可机检子集（同批、顶部新增、测试数字、锚号）见 scripts/pre-commit.mjs」；或在 hook 帮助里补字段清单并声明机检边界。 |
| P2-02 | 第八节排队清单时效：3 项已落地仍列「当前在途」——两件套文案改三件套（F2 N5）、计划契约句表改树口径（F2 D-06）、pre-commit 变更日志校验脚本（F1 已建）。与节标题「未落地前不得当已生效引用」形成反向误导。 | AGENTS.md:88-91；lib/tools.mjs:429；lib/inject.mjs:232；lib/tools.mjs:1010；scripts/pre-commit.mjs 全文 | lead 收尾提交时更新第八节：移出已完成项；「词表单一源」若仍未完成可单列。 |
| P2-03 | 第八节「排队与工作量见 TODO.md『升级排队』节」为悬空引用：TODO.md 只有「进行中 / 待办」「已完成（本会话）」两节，无「升级排队」节。 | AGENTS.md:88；TODO.md:1、6、19 | 改为指向 TODO.md「进行中 / 待办」的遗留技术项，或由 lead 在 TODO 补「升级排队」节。 |
| P2-04 | AG-15 两态与插件叫停文案仍正面矛盾（遗留，F2 未修）：文档要求暂停保持 in_progress，插件叫停文案三处要求「结掉共享任务（team_task_update action: complete）」。暂停时子代理按插件文案结案，会丢「可续接」语义。 | AGENTS.md:55-58；lib/dispatch-gate.mjs:752；lib/tools.mjs:3370、3489 | 下一文案批次改两态：暂停提示「保持 in_progress 便于续接」、终止提示「complete」；或给 send_interrupt 增加收尾模式参数。 |

**P3 记录（10 项）**

| 编号 | 问题 | 证据 | 备注 |
|---|---|---|---|
| P3-01 | AG-12 配套句「提示文案正在改为三件套口径（F2 批次，TODO 排队）」时效过期，F2 已落地两处三件套句。 | AGENTS.md:53-54；lib/inject.mjs:232；lib/tools.mjs:1010 | 随 P2-02 一并更新。 |
| P3-02 | 章节名引用失效：update.md:3、TODO.md:4 仍引用「AGENTS.md『变更日志纪律』」，新章节名为「五、变更日志与质量纪律」。属 F1 改写章节名引入（两文件不在 F1 写域）。 | update.md:3；TODO.md:4；AGENTS.md:61 | 建议随批次改引用名；或 AGENTS 保留「变更日志纪律」作为小节别名。 |
| P3-03 | 六硬约束旧编号在源码注释仍并存：lib/client.js:22、31；lib/badge-policy.mjs:339；lib/tools.mjs:25、1259；lib/dispatch-command.mjs:19；lib/notice.mjs:1988；test/test-notice-cap.mjs:215（wire 被称「第 3 条」）等，顺序与旧文档编号不一致。F1 已在文档层去编号，但报告「消除三套编号」表述应限定为文档内。 | 见左；docs/CONFORMANCE.md:244-246 | 属既有漂移（D1 C8/H8），F1 未引入、未处理；K8 待定。 |
| P3-04 | 「逃生阀」术语混用：AGENTS.md:36 把「拿不到 session.id 放行」称逃生阀；gate.mjs:251、576、619 的「逃生阀」指 sanityCap（在跑数异常）。 | AGENTS.md:36；lib/gate.mjs:251、552-558、576-579 | 建议文档写「无会话标识时 fail-open」，避免同名不同物。 |
| P3-05 | 词表「显式传参/显式传」与「手动指定」并存：AGENTS.md:47、lib/inject.mjs:232、lib/tools.mjs:1010、docs/FLOW-COVERAGE.md:62、144（均为动词短语，非来源标签）。F2 R5 已记录 D-01 未展开。 | 见左 | 建议下一文案批次统一，或明确「动作=显式传参 / 来源=手动指定」的用词边界。 |
| P3-06 | hook 触发面遗漏插件运行时资源：package.json files 含 locale/、vendor/、icon.svg，PLUGIN_SURFACE 不含；纯 locale 改动批次不触发变更日志机检。 | package.json:25-35；scripts/pre-commit.mjs:37-42 | 建议 PLUGIN_SURFACE 加 `^locale/`、`^vendor/`、`^icon\.svg$`。 |
| P3-07 | F1 报告数字瑕疵：「口径改写 6 组」实际列 8 个编号。 | reports/fix-f1-docs-hook.md:89 | 仅报告准确性，不影响文档正文。 |
| P3-08 | AG-7 插件侧（计划种子行「预计耗时」字段）未落地：K3 三报告分歧待用户裁决，F1 只落文档侧；不应据此认为 AG-7「两者配合」已闭环。 | AGENTS.md:25；lib/tools.mjs:469-490（种子行无耗时字段）；reports/audit-final-agents.md:137（K3 待裁决） | 待裁决项，非 F1 缺陷。 |
| P3-09 | README 内部口径打架（遗留，非本批引入）：README:24「计划闸要求显式路数」与 README:22「解析不到显式路数时一律按 1 路保守执行」冲突；实现为保守 1 路。F1 报告 6.5-5 已列为未纳入项。 | README.md:22、24；lib/plan-gate.mjs（保守 1 路逻辑） | 建议下一文档批次改 README:24 为「计划闸要求给出路数（解析不到按 1 路保守执行）」。 |
| P3-10 | docs/PACKAGE-README.md:193 标题仍为「主代理硬叫停」、:195 首句「三通道叫停」，正文已如实写条件硬停与降级；与 README 新版语义一致但标题措辞未同步。 | docs/PACKAGE-README.md:193-199；README.md:157、164 | 观察项；若统一口径可改标题为「条件硬停 + 软叫停」。 |

## 三、文件

### 3.1 只读查阅（未修改）

- AGENTS.md（工作树版 + `git show HEAD:AGENTS.md` 旧版对照）
- docs/CONFORMANCE.md、docs/PACKAGE-README.md、docs/FLOW-COVERAGE.md、docs/STAGE3-CONTRACT.md、docs/wiki/使用指南.md
- README.md、update.md、TODO.md、.gitignore、package.json
- scripts/pre-commit.mjs、scripts/test-counts.mjs（存在性核对）
- lib/gate.mjs、lib/inject.mjs、lib/route.mjs、lib/tools.mjs、lib/dispatch-gate.mjs、lib/notice.mjs、lib/todo-gate.mjs、lib/plan-gate.mjs、lib/projection.mjs、lib/workflow-plan.mjs（按行号取证）
- client.js（order 11/12 取证）
- reports/audit-final-agents.md（46 条矩阵）、reports/fix-f1-docs-hook.md、reports/fix-f2-copy-n3n4.md、reports/fix-f3-parser-wire.md、reports/audit-d1-docs.md、reports/diff-audit-1.1.1-to-head.md
- test/test-integration.mjs（旧词断言位置）、test/test-notice-cap.mjs（编号注释）

### 3.2 本工位写入

- `reports/audit-verify-docs.md`（本文件，唯一仓库写入）

### 3.3 临时资产（已删除，不在仓库内）

- `D:/tmp-a1-hook/`（临时 git worktree，`git worktree add --detach HEAD` 建立；内含 `run-hook-tests.sh` 测试脚本与复制的 pre-commit.mjs）
- 清理：`git worktree remove --force` + 目录删除；清理后 `git worktree list` 仅 main，`.git/hooks/` 无新增，主仓 `git status` 与演练前一致。

## 四、决策

1. **核对口径**：以「规则是否仍有可核验落点或明确删除理由」判一致；落点指向的文件不含该字段内容即判不一致（AG-17/20/21）。不因 F1 落点表自述「已落盘」而免检。
2. **AG-17/20/21 定为不一致而非 P1**：三条的规则实体（变更日志字段清单）仍在 update.md:3 头注，行为纪律未被删除，只是 AGENTS 指针指错了文件；判 P2-01 一项、按 3 条不一致计入核对表，避免重复计问题。
3. **AG-15 定 P2 遗留而非 P1**：文档侧两态口径本身正确且比旧版更诚实；矛盾来自插件文案（F2 未修，F1 已列为遗留），不改文档即可避免错误行为，属下一文案批次事项，不阻塞本批 GO 判定（最终 GO/NO-GO 由 R 工位汇总）。
4. **hook 复现判定**：三场景实际输出与 F1 自述逐字一致，且附加场景证明不过度拦截（纯文档放行）与不漏拦（缺 TODO 拦截）；独立复现成立。`--install` 路径未复现，如实标注未覆盖，不据此否定 F1 自述。
5. **宿主注入判定**：以「注入正文含新版独有句、不含旧版独有句」+ 文件 digest 双重证据判定注入新版；宿主读取磁盘工作树而非 git 对象，故 F1 未提交的改动已在本会话生效（风险提示：这也意味未提交 WIP 会即時影响所有新会话的行为契约）。
6. **不采信自述的执行方式**：46 条逐条看文件行号、hook 三场景重新构造、契约句独立调用实现验证、注入行为比对会话正文；F1/F2/F3 报告只用于拿「原判定/预期」，不作为证据。

## 五、未解决问题

1. **P2-01 至 P2-04 待 lead 裁决/收尾**：字段 schema 指针（建议改指向 update.md 头注）、第八节时效与悬空引用、AG-15 插件文案矛盾。前两项可在 lead 收尾提交的 AGENTS.md 批次内一并改；AG-15 需插件文案批次（或 lead 在 AGENTS 加例外说明，二选一）。
2. **AGENTS 第八节更新与 TODO 对齐**：F1 报告 6.5-2 只提了 AG-12 配套句；本工位实测发现第八节还有 3 项已完成事项与 1 个悬空 TODO 节引用，建议同批处理（P2-02、P2-03、P3-01）。
3. **word 表边界未定（D-01/N14）**：动作描述「显式传参」与来源标签「手动指定」是否统一、插件提示是否改「手动」，会牵动 §26.20a/b 断言与 M82-M87 锚表，需 lead 裁决（P3-05）。
4. **hook 触发面是否扩展**：locale/vendor/icon 是否纳入插件改动面（P3-06），以及 `--install` 与 `--no-verify` 留痕纪律的落地方式（脚本不入库，克隆方需自行安装）——待 lead 定。
5. **K3（长任务机检）/ K8（六硬约束编号注释是否顺手修）等审计遗留**：仍待用户裁决（P3-03、P3-08）。
6. **本次审计未覆盖**：全套件回归与锚校验（A2 负责）；`--install` 与真实 commit 拦截（F1 自测项）；部署目录与本批次的一致性（部署由 lead 收尾批次统一执行）。

—— 报告结束（audit-verify-docs，2026-12-07）

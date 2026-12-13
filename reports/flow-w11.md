# reports/flow-w11.md — W11 文档清理工位报告（TODO.md 删除 + pre-commit 去依赖 + AGENTS.md 六节重组）

## 一、结论

三个验收块全部完成，本工位产物已落盘、未 git 提交（留 lead 复核后随批次提交）。

1. **TODO.md 删除与机检去依赖（完成）**：`git rm TODO.md` 已执行（文件从跟踪与磁盘同时移除，删除记录在暂存区）；`scripts/pre-commit.mjs` 删除 TODO 强制同批逻辑（`TODO_FILE` 常量、`hasTodo` 分支、「staged 缺少 TODO.md」报错、头注/用法/hook 注释/成功回执中的 TODO.md 表述），**update.md 机检语义全部保留**（顶部新增条目、测试数字格式与 0 失败、锚号变化字段、日期提示、--no-verify 留痕口径）。临时索引四场景自测：staged 含 lib 文件 + update.md（无 TODO.md）→ 通过（exit 0）；staged 只有 lib 文件 → 仅拦截「缺少 update.md」（无任何 TODO 要求）；staged 为空 → 按文档/报告批次放行。真实暂存区未做任何临时实验性改动（用 `GIT_INDEX_FILE` 独立临时索引，不写 lib/、不动真实索引，避免干扰并行变异闸）。
2. **AGENTS.md 重组（完成）**：全文重写为六节（总则 / 任务与计划纪律 / 并发与派发纪律 / 模型档与质量纪律 / 报告契约 / 插件行为速查与仓库事实），原九节归并、原第八节「建议升级插件」整节删除。**177 行 → 146 行（−31 行，−17.5%），16836 → 15638 字节，9 节 → 6 节，45 → 44 条规则条目**；唯一删除的规则条目是原第八节排队清单（其载体 TODO.md 已删除）。纪律条目逐字保留（仅节归并、同类相邻、历史依据注脚压缩），66 条抽样规则关键词去空白口径在新文件中 0 缺失；两处「插件（send_interrupt / 路由固化实例提示）文案待改（TODO 排队）」改写为「未排期」；每节末尾统一加「依据档案」一行；头注补 2026-12-12 用户裁决行。`node test/test-integration.mjs` 复跑 477/0（含 §26.27d「AGENTS.md 两态口径与插件文案逐字一致」通过）。
3. **收尾自检与报告（完成）**：TODO.md 指令性引用清零（AGENTS.md / scripts / docs / README / package.json / lib / client.js 均为 0；AGENTS.md 仅头注保留 1 处 2026-12-12 删除裁决记录，为任务书要求）；当前暂存状态跑 `node scripts/pre-commit.mjs` 按文档/报告批次放行、exit 0；报告本文件落盘。

**必须让 lead 知道的三个后果（详见第五节）**：

- `test/test-gap-client.mjs` 的 PC-05/PC-06（缺 TODO.md 拦截用例）因语义变更预期转红，实测 179 通过 / 2 失败；test/ 为开发态资产且不在本工位写域，需测试跟进工位更新。
- 并行变异闸 v-gate-150 若在本次改动**之后**重新启动/续跑（会重新复制 `scripts/` 到临时目录），`test-gap-client` 基线将红导致闸中止；闸当前已启动的进程使用启动时复制的旧版脚本，不受影响。
- 本批提交前机检会因「update.md 顶部小节不是本提交新增」拦截（1.3.0-dev 顶部节已在 HEAD 提交，任务书要求只追加一行），需 lead 在提交时二选一处置（见决策 1）。

## 二、证据

### 2.1 AGENTS.md 新旧结构对照

| 旧章节（行号） | 新章节（行号） | 处理 |
|---|---|---|
| 头注（1-7） | 头注（1-8） | 保留来源/体例，补 2026-12-12 用户裁决行 |
| 一、执行者分层（9-24） | 一、总则（10-28） | 原样归入（白名单四类、B′/D 事后提醒、向下拆分） |
| 二、长任务规则（26-53） | 二、任务与计划纪律（29-52） | 9 条全保留，删条目内嵌「依据：2026-12-07 …」注脚 |
| 三、派发与并发纪律（55-102） | 三、并发与派发纪律（53-90） | 14 条全保留，删依据注脚，公共写点去掉 TODO.md |
| 四、模型档与路由纪律（104-125） | 四、模型档与质量纪律（91-115） | 6 条并入；TODO 排队改「未排期」；两态句逐字保留 |
| 五、变更日志与质量纪律（127-135） | 同上（合并） | 2 条并入；机检口径去掉 TODO.md 字样 |
| 六、报告与产出契约（137-143） | 五、报告契约（116-124） | 原样保留（含插件文案指向本节的说明） |
| 七、插件行为面（145-157） | 六、插件行为速查与仓库事实（125-146） | 4 条并入 |
| 八、建议升级插件（159-166） | 无 | **整节删除**（排队清单属 TODO 性质，随 TODO.md 移除；未落地项不得引用） |
| 九、仓库事实（168-177） | 六、插件行为速查与仓库事实（合并） | 5 条并入 |

行数/体积对照：旧 177 行 / 16836 字节 / 9 节 / 45 条（`^- ` 计）；新 146 行 / 15638 字节 / 6 节 / 44 条。原「主模型亲做白名单（仅四类）」编号列表保留。

### 2.2 规则关键词抽样对照表（旧文件 vs 新文件；去空白口径）

| 节 | 规则关键词 | 旧 | 新 |
|---|---|---|---|
| 总则 | 白名单 / 该派不派 / 派发断流 / 亲做 | 有 | 有 |
| 总则 | §三「组织结构派发」向下拆分协议指针 | 有 | 有 |
| 任务与计划 | 判断前置到计划书 / >3 分钟命令型下放 | 有 | 有 |
| 任务与计划 | 计划书「为什么」优先 | 有 | 有 |
| 任务与计划 | 起后台 job 前自问「能否下放」 | 有 | 有 |
| 任务与计划 | 变异测试全量 150 锚 / 并行跑法见 docs/MUTATION-PARALLEL.md | 有 | 有 |
| 任务与计划 | 单工位 ≤3 个验收块 / ≤20 分钟 / 整跑型长任务例外 | 有 | 有 |
| 任务与计划 | worker 侧对等义务 / 中途自评上报 | 有 | 有 |
| 任务与计划 | 大工程门槛制（proposal / detailed-design / tasks） | 有 | 有 |
| 任务与计划 | prompt.md 定位 | 有 | 有 |
| 并发与派发 | 并发授权两路径 / 并发确认卡 / 逃生阀 | 有 | 有 |
| 并发与派发 | 会话级开关默认关、闸关不等于授权豁免 | 有 | 有 |
| 并发与派发 | 写域互斥 / write_scopes 声明纪律 / 公共写点登记 | 有 | 有 |
| 并发与派发 | claim 第一条 / 主模型不代领 | 有 | 有 |
| 并发与派发 | 禁复用与审计独立 / handoff | 有 | 有 |
| 并发与派发 | 组织结构派发 owner 责任制 / 主任务 complete 权不下放 | 有 | 有 |
| 并发与派发 | 拆分判据三条 / 不可并行独占型任务 | 有 | 有 |
| 并发与派发 | worker 无 spawn 上报 | 有 | 有 |
| 并发与派发 | 提问纪律 / 阻塞式工具前置声明（ask_user_question 2 小时 25 分） | 有 | 有 |
| 并发与派发 | 错误不降级 / 无人值守决策 / 阻塞纪律 / 进度面板纪律 | 有 | 有 |
| 模型档与质量 | 三件套同传 / reasoning_effort / 核对实际档 | 有 | 有 |
| 模型档与质量 | 禁 subagent_glm / 路由偏离审计指针 | 有 | 有 |
| 模型档与质量 | 暂停=共享任务保持 in_progress、终止=complete / 暂停落定确认 | 有 | 有 |
| 模型档与质量 | 开工 check 自检 / pre-commit.mjs / test-counts.mjs / 锚号 61 → 87 | 有 | 有 |
| 模型档与质量 | 断言只增不减 / 修法配变异锚 / 终审独立复核 | 有 | 有 |
| 报告契约 | reports/<工位名>.md 五段 / fix-b3-org.md 4.2 | 有 | 有 |
| 行为速查与仓库事实 | 四道硬闸 / 放行回执 / 提醒收件箱 / 卡死看门狗 / 系统提示两段 | 有 | 有 |
| 行为速查与仓库事实 | /dispatch off\|on / /tier / 自动路由注入 / send_interrupt 三通道 | 有 | 有 |
| 行为速查与仓库事实 | 仓库路径 / test\&scripts .gitignore / 150 锚入口 / 部署目录 CLIENT_REV / MSYS 注意 | 有 | 有 |

机器复核：脚本抽样 **66 条规则关键词，新文件缺失 0 条**（`replace(/\s+/g,'')` 去空白口径，因新文件按 124 显示列重新折行；两条按字面量会因跨行断开的关键词——「3 个验收块」「暂停=共享任务保持 in_progress」——内容均在，且后者由 test-integration §26.27d 逐字断言通过）。

### 2.3 禁项与改写核对

| 检查项 | 结果 |
|---|---|
| emoji / 感叹号（全角与半角） | 0 命中 |
| 条目内嵌「依据：2026-07-…」类长注脚 | 0 命中（`依据：2026` 0 处） |
| 旧「TODO 排队」措辞 | 0 命中；两处改为「插件文案待改（未排期）」 |
| 旧单态「结掉共享任务」 | 0 命中（test-integration §26.27d 要求） |
| 两态原文「暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete」 | 在（test-integration §26.27d 通过） |
| 每节「依据档案」行 | 6/6 节齐 |
| 事故依据注脚替代 | 统一为「依据档案：本节各条的历史事故与实证记录见 reports/ 对应审计报告」 |

### 2.4 机检脚本自测（临时索引 `GIT_INDEX_FILE`，真实索引零改动；不写 lib/）

临时索引以真实索引副本为基线（含本批 TODO.md 删除），lib 探针文件与 update.md 内容均用 `git hash-object -w` + `git update-index --cacheinfo` 写入临时索引，工作树不产生 lib/ 文件。

**场景 1：staged 含 lib 文件 + update.md（模拟本批新增顶部小节），无 TODO.md → 通过**

```
--- 临时索引 staged 清单 ---
D	TODO.md
A	lib/__w11_selftest_probe.mjs
M	update.md
变更日志机检通过：update.md 同批、顶部新增条目、测试数字与锚号变化字段合格。
exit=0
```

**场景 2：staged 只有 lib 文件、无 update.md → 仅报缺少 update.md（无 TODO 要求）**

```
变更日志机检未通过（退出码 1）：
- staged 缺少 update.md：插件改动批次必须在 update.md 顶部追加一节（本次提交是否漏了变更日志）。
修正后重新 git add 再提交。紧急绕过用 git commit --no-verify，并须在 update.md 下一节留痕。
exit=1
```

**场景 3：staged 为空（索引=HEAD） → 放行**

```
变更日志机检：staged 未涉及插件改动面（lib/、client.js、package.json、cordis.patch.yml、update.md），按文档/报告批次放行。
exit=0
```

**场景 4（语义对照，暴露既有规则而非本工位引入）：staged lib + 工作树真实 update.md（顶部 1.3.0-dev 小节已在 HEAD 提交、本批未新增顶部节）**

```
- update.md 顶部小节不是本提交新增：staged diff 中没有「## 1.3.0-dev 并发判断会话级开关（默认关）— 2026-12-11」这一行。
exit=1
```

说明：场景 1 的「update.md 顶部新增小节」是临时索引里的模拟内容（真实副本新增模拟小节，不落工作树）；本批按任务书只在 1.3.0-dev 条目内追加一行，因此提交前机检会在该既有规则上被拦（与 TODO 无关），处置见决策 1。

**真实索引当前态（工作树未暂存 AGENTS/scripts/update.md）**

```
$ node scripts/pre-commit.mjs
变更日志机检：staged 未涉及插件改动面（lib/、client.js、package.json、cordis.patch.yml、update.md），按文档/报告批次放行。
exit=0
```

### 2.5 TODO.md 引用扫描（全仓）

| 范围 | 残留数 | 处置 |
|---|---|---|
| AGENTS.md | 1 | 仅头注「2026-12-12 用户裁决：删 TODO.md、重组本文件结构，升级排队清单移除」（任务书要求的裁决记录），无指令性引用 |
| scripts/（pre-commit.mjs、test-counts.mjs） | 0 | 已清零 |
| README.md | 0 | 无需清理 |
| docs/（含 PACKAGE-README、CONFORMANCE、MUTATION-PARALLEL 等） | 0 | 无需清理 |
| package.json / cordis.patch.yml / locale / lib / client.js | 0 | 无引用 |
| update.md | 4 | :42 为本批新增说明（任务书要求）；:27「见 TODO.md」活指针、:38 部署清单、:398 历史建档记录为**历史条目**（update.md 纪律「只追加不改旧条目」），未改，见未解决问题 4 |
| test/（.gitignore 开发态，非本工位写域） | 13 处 / 6 文件 | PC-05/06 等旧语义用例需测试跟进工位更新；本次实测 179 通过 / 2 失败 |
| reports/（历史审计报告 95 文件，只读） | 245 处 / 55 文件 | 历史记录，不清理（写域外） |

### 2.6 复跑证据

| 命令 | 结果 | 说明 |
|---|---|---|
| `node test/test-integration.mjs` | **477 通过 / 0 失败**，exit 0 | 含 §26.27d「AGENTS.md 四节两态口径与插件文案逐字一致（旧单态零残留）」通过，证明重写保留了插件对齐的逐字句 |
| `node test/test-gap-client.mjs` | **179 通过 / 2 失败**，exit 1 | 失败恰为 PC-05「缺 TODO.md rc1」（actual 0 / expect 1）与 PC-06「缺 TODO.md 错误文案」（actual false / expect true）——语义变更的预期红，见未解决问题 1 |
| `node --check scripts/pre-commit.mjs` | 通过 | 语法合法 |
| `node scripts/pre-commit.mjs`（当前暂存态） | 放行，exit 0 | 见 2.4 末尾 |
| `grep TODO scripts/` | 0 命中 | 去依赖干净 |

### 2.7 最终 git 状态

```
$ git status --short
 M AGENTS.md
D  TODO.md
 M scripts/pre-commit.mjs
 M update.md
$ git diff --cached --name-status
D	TODO.md
```

说明：TODO.md 删除已由 `git rm` 进暂存区（预期，任务书要求）；AGENTS.md / scripts/pre-commit.mjs / update.md 为工作树修改未暂存；本报告未跟踪。未执行任何 commit / 部署。

## 三、文件

### 3.1 只读清单

- TODO.md（删除前全文读取，99 行；删除后内容以 HEAD 版本为历史）
- update.md（头注 + 1.3.0-dev 节 + 各节标题定位，只读；写入仅追加一行）
- scripts/pre-commit.mjs（全文 321 行，改写依据）
- test/test-integration.mjs（§26.27d AGENTS 逐字断言段，只读）
- test/test-gap-client.mjs（[PC] 用例段，只读，用于确认预期红范围）
- test/test-mutation.mjs（COPY_FILES/COPY_DIRS 与 SUITES，只读，评估并行闸影响）
- docs/、README.md、.gitignore、package.json（TODO.md 引用扫描，只读）
- `.git/index`（仅复制为临时索引副本；真实索引未被测试改动）

### 3.2 写入清单

- TODO.md：`git rm`（跟踪与磁盘移除，暂存区记录 D）
- AGENTS.md：全文重写（177 → 146 行；六节；原第八节删除；头注补裁决行；依据注脚压缩）
- scripts/pre-commit.mjs：8 行新增 / 13 行删除（删 TODO 依赖，保留 update.md 机检语义）
- update.md：追加 2 行（空行 + 1 段 W11 文档收口说明），位于 1.3.0-dev 节「终审结论」之后
- reports/flow-w11.md：本报告（新建）

### 3.3 未触碰（写域外）

lib/、test/、client.js、package.json、docs/、reports/ 其它文件、部署目录 ~/.dsh/plugins/dsh-subagent-dispatch-control、.git 配置与真实暂存内容（仅 git rm 的预期暂存）。

## 四、决策

1. **update.md 按任务书只追加一行，未新建顶部小节**；由此提交本批时机检会拦「顶部小节不是本提交新增」（场景 4 实测，属 F1 脚本既有语义，与 TODO 无关）。候选处置交 lead 裁决：A) 提交前在 update.md 顶部新增「1.3.0-dev 文档收口（W11）」小节（含日期与测试数字，锚表可写「150/150 不变」，机检可过）；B) 本批不 stage update.md（纯文档/报告批次直接放行，但 update.md 一行说明留在工作树）；C) `--no-verify` 绕过并按纪律留痕。本工位未擅自新建小节或改脚本语义。
2. **自测用独立临时索引 + 临时工作树外文件**，不改真实暂存区、不在 lib/ 落任何临时文件——避免与并行变异闸（v-gate-150）清洁窗口冲突。场景 1 的「update.md 顶部新增小节」为模拟内容（真实批次需按决策 1 落地才能通过同一机检）。
3. **AGENTS 折行宽度取 124 显示列**（可读性优先），得 146 行；任务书目标是 130 行左右，进一步压缩必须合并/删减纪律条目（与「条目逐字保留」冲突），未做，待 lead 裁决是否要求更短。
4. **原第八节整节删除**：排队清单的载体（TODO.md）已删除，未落地项不得当已生效引用；已落地项已散落在各节事实与 update.md 历史条目，无需保留清单。
5. **依据注脚压缩**：删除条目内嵌「依据：2026-… 实证」长注脚，统一为每节末「依据档案」一行（reports/ 可查）；保留活文档短指针（reports/fix-b3-org.md 4.1/4.2、reports/route-deviation-audit.md、docs/MUTATION-PARALLEL.md、docs/CONFORMANCE.md、scripts/*、test/test-mutation.mjs）。
6. **悬空 TODO 措辞改写**：两处「插件文案待改（TODO 排队）」→「（未排期）」；不写成已排期或已落地。
7. **不提交、不部署、不暂存 AGENTS/scripts/update.md**：按任务书留 W11 产物由 lead 复核后与发版序列一起决定提交时点。

## 五、未解决问题

1. **测试侧跟进（P1，阻塞全量回归）**：`test/test-gap-client.mjs` 的 PC-05/PC-06 预期红（实测 179 通过 / 2 失败），同文件 `TOUCH_TODO` / `BASELINE_TODO` 夹具、`test/TEST-PLAN.md`（:129、:782）与 `test/coverage/I6.md`（:310-311）、`test/coverage/G6.md`（:23）的「缺 TODO.md 拦截」口径均需更新；`test/test-mutation.mjs:2050` 仅注释引用 TODO.md（不影响锚）。test/ 为 .gitignore 开发态资产且不在本工位写域，需 lead 派测试跟进工位在下一轮全量回归/变异闸重启前完成。
2. **并行变异闸时序（P1）**：v-gate-150 启动时已把旧版 `scripts/` 复制进自己的临时目录，当前进程不受本次脚本改动影响；但闸一旦重新启动或续跑，新复制的 `scripts/pre-commit.mjs` 会让 `test-gap-client` 基线红（基线不绿即中止）。建议：等测试跟进更新 PC-05/06 后再重启/续跑闸，或由 lead 裁决闸结果口径的处置。本工位未跑 test-mutation.mjs。
3. **update.md 提交机检**：见决策 1，本批若按原样 stage update.md 会被「顶部小节不是本提交新增」拦截；需 lead 在提交前裁决 A/B/C。
4. **update.md 历史引用与章节号漂移（P3）**：删除 TODO.md 后，update.md:27「（见 TODO.md）」成悬空活指针；AGENTS 重编号后 update.md:21（§三/§七/§二/§九）、:38（§九）、:140（§四）、:146（§七/§二/§九）等历史条目中的章节号指向新结构时语义漂移（部分仍能用、部分不再对应）。按「只追加不改旧条目」未改；建议 lead 在下一节勘误或在批量文档批统一处置。
5. **外部章节号引用（P3）**：`client.js:4217` 注释引用 `AGENTS.md「部署与生效」`（旧节名早已不存在，属既有漂移，非本工位引入）；`test/test-integration.mjs` §26.27d 相关注释说明「把 AGENTS.md 加进 COPY_FILES 属锚表工位写域」——本次重写不影响其断言（已复跑绿），如后续把 AGENTS.md 纳入变异闸复制清单，需重新核对该逐字断言。
6. **行数目标差（P3）**：任务书目标 130 行左右，实到 146 行（仍较旧文件 −17.5%）；在「条目内容逐字保留为主」约束下，进一步压缩只能牺牲纪律条目或采用更宽的不可读折行，本工位未做，待 lead 裁决是否需要。
7. **部署目录陈旧副本（P3）**：部署目录 ~/.dsh/plugins/dsh-subagent-dispatch-control 仍含旧版 TODO.md 与旧版 scripts/pre-commit.mjs（部署纪律「已提交批次才同步」，本批未部署，未核对）；lead 提交部署时需把 TODO.md 从部署目录移除或按部署批重建副本。

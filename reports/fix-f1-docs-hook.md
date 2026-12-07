# fix-f1-docs-hook.md — F1 文档重构 + pre-commit hook（交付报告）

> **状态：已完成（2026-12-07 08:5x 续接并收口）。** task-21 于本轮完成后 complete。
> 报告结构：第一至五节为暂停时点（2026-12-07 01:2x）快照；第六节「续接段」为本轮（用户说继续运行后）
> 完成的三项剩余工作与三场景实测输出，两者合并即为本工位的完整交付记录。
> 暂停指令期间未开新的修改工作；续接段只做 lead 指定的三项，未重改 AGENTS.md / docs/CONFORMANCE.md。

## 一、结论（暂停时点快照）

1. **已完成并落盘**：
   - `AGENTS.md` 按 `reports/audit-final-agents.md` 4.2 重写稿重构完成：46 条规则收敛为 **30 条规则条目**（24 条 bullet + 4 条白名单编号项 + 2 条段落式总则），删除 16 条、改写 10 条、下沉 15 条、保留 20 条（逐条落点见 2.2）。
   - `docs/CONFORMANCE.md` 追加「六、源码级硬约束（本仓库评审与测试纪律）」：六条约束**按名称**分节收编（wire 三字段齐备、无单槽注册、可选服务 ctx.get?.() + try/catch、PostToolDecision 追加不改、waterfall next() 恰一次、共享任务板只读），不写「第 N 条」编号，并写明 owner 补记这一唯一写例外。
   - AGENTS.md 旧口径清零：`翻车`、`25-30 分钟`、`44 → 61`、`归档 zip 备份` 均已不存在；新口径 `87 锚约 40 分钟`、`61 → 87`、`路由偏离（产物合格，成本/流程偏离）` 已落盘。
   - lead 暂停指令前落在工作区的 AGENTS.md「暂停/中止先叫停」WIP 句已被重写吸收（并入 AG-15 两态口径，未丢失）。
2. **未完成（待续接）**：
   - `README.md` 与 `docs/wiki/使用指南.md` 叫停文案降级（硬停是条件发生、长工具调用期间提示延迟）。
   - docs 旧词「显式指定」→「手动指定」3 处（`docs/FLOW-COVERAGE.md:62,144`、`docs/STAGE3-CONTRACT.md:215`）。
   - 新建 `scripts/pre-commit.mjs` 与三场景自测（临时 worktree）。
   - 本报告第二节的 hook 证据与第五节的未解决问题定稿。
3. **写域核对**：`git status` 中本工位改动仅 `AGENTS.md`、`docs/CONFORMANCE.md`（以及本报告）；未触碰 `lib/`、`client.js`、`test/`、`TODO.md`、`update.md`。`lib/workflow-plan.mjs` 的 M 状态是其他工位的 WIP，与本工位无关。

## 二、证据

### 2.1 只读核对结果（暂停时点）

| 检查 | 命令/判据 | 结果 |
|---|---|---|
| AGENTS 条目数 | `grep -c '^- '` 24 + `grep -c '^[0-9]\. '` 4 + 2 条段落式总则 | 30 条，满足 ≤30 |
| AGENTS 旧数字/措辞 | grep `翻车\|25-30 分钟\|44 → 61\|归档 zip 备份` | 0 命中 |
| AGENTS 新数字/措辞 | grep `87 锚约 40 分钟\|61 → 87\|路由偏离` | 均命中（L29、L52、L65） |
| CONFORMANCE 新节 | 六条约束按名称分节 | 6 个名称小节齐全（L242 起），无「第 N 条」编号 |
| docs 旧词残留 | grep `显式指定`（docs 顶层两文件） | 仍有 3 处：`docs/FLOW-COVERAGE.md:62,144`、`docs/STAGE3-CONTRACT.md:215`（待改） |
| README/wiki 叫停旧口径 | grep `三通道同时生效\|跑到一半\|硬叫停\|随时可停` | 仍有 5 处：`README.md:52,157,164`、`docs/wiki/使用指南.md:61,68`（待改；README:27 也需同步） |
| 基线锚 | `node test/test-mutation.mjs --check-anchors` | 87/87 通过（暂停前只读跑过，未改动测试资产） |

### 2.2 46 条逐条落点表

处置口径：**保留**=内容不变（含合并到同一新条目）；**改写**=口径/数字/措辞变化；**下沉**=细则迁出 AGENTS（机检脚本或 CONFORMANCE）；**删除**=旧表述失效，不再保留为规则。

| AG-n | 处置 | 新位置 / 理由 | 状态 |
|---|---|---|---|
| AG-1 | 改写 | 一、总则段：补 B′ 事后提醒的近似口径与阈值（写操作 ≥3 次才提醒，前 2 次静默） | 已落盘 |
| AG-2 | 保留 | 一、白名单第 1 项（并发卡审批 / 计划提交） | 已落盘 |
| AG-3 | 保留 | 一、白名单第 2 项（跨工位冲突仲裁） | 已落盘 |
| AG-4 | 保留 | 一、白名单第 3 项（合并部署 / 提交推送最终裁决） | 已落盘 |
| AG-5 | 改写 | 一、白名单第 4 项 + 收束段：单行修复仍在白名单，但披露 B′ 阈值（前 2 次亲做不提醒） | 已落盘 |
| AG-6 | 改写 | 一、收束段：白名单外一律派工位；B′ 近似口径（命令类也算写操作），不构成豁免 | 已落盘 |
| AG-7 | 保留 | 二、第 1 条（计划每路写明预计耗时） | 已落盘 |
| AG-8 | 保留 | 二、第 1 条（>3 分钟命令型任务计划里写成工位，与 AG-7 合并为一条） | 已落盘 |
| AG-9 | 保留 | 二、第 2 条（起 job 前自问能否下放） | 已落盘 |
| AG-10 | 改写 | 二、第 3 条：25-30 分钟 → 87 锚约 40 分钟（实测，final-review-i7） | 已落盘 |
| AG-11 | 改写 | 四、第 1 条：条件式优先序（精确档位/逐字对账→三件套；否则不传让界面/tier 注入生效，显式传参会让注入让路） | 已落盘 |
| AG-12 | 改写 | 四、第 3 条：禁令保留，补配套句（提示文案改三件套口径，F2 批次在途） | 已落盘 |
| AG-13 | 改写 | 四、第 3 条：翻车 → 路由偏离（产物合格，成本/流程偏离），保留审计报告指针 | 已落盘 |
| AG-14 | 保留 | 四、第 2 条：回执模型档行仅多路 reserve 路出现；单路用 check 自检/面板 facts 核对，不一致叫停重派 | 已落盘 |
| AG-15 | 改写 | 四、第 4 条：暂停=保持 in_progress / 终止=complete；叫停逐个调用；硬停是条件发生，软叫停逐通道如实回报 | 已落盘 |
| AG-16 | 下沉 | 五、指针 → `scripts/pre-commit.mjs`（staged 含 update.md + 顶部新增条目） | 指针已落盘，hook 待建 |
| AG-17 | 下沉 | 同上：字段 schema 归 hook；hash 语义（代码提交 hash）不机检值 | 指针已落盘，hook 待建 |
| AG-18 | 下沉 | 同上：批次内容字段在 hook 的「新增条目」判据内 | 指针已落盘，hook 待建 |
| AG-19 | 下沉 | 同上：测试数字格式由 hook 校验（`NNN 通过 / 0 失败` 或 `NN/NN`），数字生成器 `scripts/test-counts.mjs` | 指针已落盘，hook 待建 |
| AG-20 | 下沉 | 同上：路由对账字段人工填写，不入机检（数据可由 check/tier 对账行提供） | 指针已落盘，hook 待建 |
| AG-21 | 下沉 | 同上：部署状态字段人工填写（部署动作不在 git 事实内） | 指针已落盘，hook 待建 |
| AG-22 | 下沉 | 同上：只追加不改旧条目属编辑纪律；hook 以「顶部新增条目」判据间接兜底 | 指针已落盘，hook 待建 |
| AG-23 | 下沉 | 同上：锚号变化字段由 hook 校验（声称变化则须有 N → M）；示例 61 → 87 留在指针行 | 指针已落盘，hook 待建 |
| AG-24 | 下沉 | 同上：update.md 与 TODO.md 同批提交由 hook 校验 staged 清单 | 指针已落盘，hook 待建 |
| AG-25 | 改写 | 三、第 1 条：降为机制说明（并发确认闸会拦）+ 两条合法授权路径；补放行口子（拿不到 agent.session.id 时放行并 warn，不得当授权） | 已落盘 |
| AG-26 | 改写 | 三、第 2 条：advisory 口径（write_scopes 是声明非事实、前缀相交≠冲突、宿主不硬拦、靠终审复核） | 已落盘 |
| AG-27 | 保留 | 三、第 3 条（worker prompt 首条 claim/complete；主模型不代领不代改） | 已落盘 |
| AG-28 | 保留 | 五、质量纪律条（终审独立复核，glm 档，不信口头汇报） | 已落盘 |
| AG-29 | 保留 | 五、质量纪律条（测试断言只增不减） | 已落盘 |
| AG-30 | 保留 | 五、质量纪律条（每个修法配变异锚，修坏必红；锚表单一事实源） | 已落盘 |
| AG-31 | 下沉 | `docs/CONFORMANCE.md` →「wire 三字段齐备」 | 已落盘 |
| AG-32 | 下沉 | 同上 →「无单槽注册」（表述可核化：header.actions list 条目 order 11/12） | 已落盘 |
| AG-33 | 下沉 | 同上 →「可选服务 ctx.get?.() + try/catch」 | 已落盘 |
| AG-34 | 下沉 | 同上 →「PostToolDecision 追加不改」 | 已落盘 |
| AG-35 | 下沉 | 同上 →「waterfall next() 恰一次」 | 已落盘 |
| AG-36 | 下沉 | 同上 →「共享任务板只读」；owner 补记（claim / reassign-self）为唯一写例外 | 已落盘 |
| AG-37 | 保留 | 九、第 1 条（仓库路径） | 已落盘 |
| AG-38 | 保留 | 九、第 2 条（test/scripts 在 .gitignore） | 已落盘 |
| AG-39 | 删除 | 旧「归档 zip 备份」表述删除（归档停在 1.1.0 已失效）；替代策略句（发版刷新或脱敏入库，策略待定）并入 AG-38 落点 | 已落盘 |
| AG-40 | 保留 | 九、第 3 条（变异闸入口 node test/test-mutation.mjs） | 已落盘 |
| AG-41 | 保留 | 九、第 3 条（--check-anchors 秒级验锚唯一，当前 87 锚） | 已落盘 |
| AG-42 | 保留 | 九、第 3 条（--only=Mxx 定点） | 已落盘 |
| AG-43 | 保留 | 九、第 4 条（部署目录；补「已提交批次才同步、未提交 WIP 不部署」例外） | 已落盘 |
| AG-44 | 保留 | 九、第 5 条（MSYS /tmp ≠ node fs '/tmp'） | 已落盘 |
| AG-45 | 保留 | 九、第 5 条（python 用 Windows 路径） | 已落盘 |
| AG-46 | 保留 | 九、第 5 条（bash heredoc 单引号防转义） | 已落盘 |

**分布合计**：保留 20 条（AG-2/3/4/7/8/9/14/27/28/29/30/37/38/40/41/42/43/44/45/46）；改写 10 条（AG-1/5/6/10/11/12/13/15/25/26；其中口径改写 6 组 = AG-1/5/6 + AG-11 + AG-12 + AG-15 + AG-25 + AG-26，数字/措辞刷新 2 条 = AG-10/AG-13）；下沉 15 条（AG-16~24 共 9 条 → hook；AG-31~36 共 6 条 → CONFORMANCE）；删除 1 条（AG-39）。合计 46 条，无遗漏。

### 2.3 AGENTS.md 新结构（30 条）

| 节 | 条目数 | 覆盖旧编号 |
|---|---:|---|
| 一、执行者分层 | 6（2 段 + 4 编号项） | AG-1~6 |
| 二、长任务规则 | 3 | AG-7~10 |
| 三、派发与并发纪律 | 3 | AG-25~27 |
| 四、模型档与路由纪律 | 5 | AG-11~15 + 开工 check 新规 |
| 五、变更日志与质量纪律 | 2 | AG-16~24 指针 + AG-28~30 |
| 六、报告与产出契约 | 2 | 新增（消 ARTIFACT_CONTRACT 悬空引用） |
| 七、插件行为面 | 3 | 机制清单（非规则，来自 D2 盘点） |
| 八、建议升级插件 | 1 | 排队指针（与 TODO 对齐） |
| 九、仓库事实 | 5 | AG-37/38+39/40~42/43/44~46 |

### 2.4 docs/CONFORMANCE.md 追加节（按名称，无编号）

`## 六、源码级硬约束（本仓库评审与测试纪律）` 下六个名称小节：wire 三字段齐备、
无单槽注册、可选服务 ctx.get?.() + try/catch、PostToolDecision 追加不改、
waterfall next() 恰一次、共享任务板只读。每节写「要求 / 为什么 / 边界 / 验证归属」，
并注明这六条属「运行时不自检、测试与评审承担」的源码纪律；共享任务板只读节写明
owner 补记（claim / reassign-self）是唯一写例外。

### 2.5 续接用：待改文案的既有原文与目标口径（尚未落盘）

**README.md / docs/wiki/使用指南.md 叫停降级**（目标口径参照 `docs/PACKAGE-README.md:193-200` 的降级诚实段：硬停是条件发生、逐通道如实回报、长工具调用期间提示延迟）：
- 旧口径：「三通道同时生效」「不会留下跑到一半的状态」「手动硬叫停」「随时可停」。
- 目标：硬停仅在宿主提供 `subagents.interrupt` 且能解析目标会话时发生，否则软叫停并逐通道如实回报；提示在子代理下一次工具分派前可见，长工具调用进行中可能延迟 1-2 分钟；回执按「硬中断 / 标志 / 消息」逐通道报告，不谎报已硬停。
- 命中位置：`README.md:27,52,157,164`、`docs/wiki/使用指南.md:61,68`（共 6 处）。

**docs 旧词**：`docs/FLOW-COVERAGE.md:62,144`、`docs/STAGE3-CONTRACT.md:215` 中「显式指定」→「手动指定」（只换词，不改断言口径）。

### 2.6 续接用：scripts/pre-commit.mjs 设计定稿（尚未创建）

纯 Node（无 husky/CI、无第三方依赖），从 `git rev-parse --show-toplevel` 定位仓库，用 `spawnSync('git', ...)` 读暂存区：
1. 触发面：staged 含 `lib/`、`client.js`、`package.json`、`cordis.patch.yml` 视为「插件改动批次」；文档/报告批次放行（对齐 D3 5.5 的验证口径「文档批次只改 md → 放行」，避免误伤本批文档提交）。
2. 插件批次必检：staged 含 `update.md` 且含 `TODO.md`（AG-24）。
3. 顶部新增条目：解析暂存版 `update.md` 顶部首个 `## ` 小节标题，要求该标题行出现在 `git diff --cached -U0 -- update.md` 的新增行中（不校验 hash 值；hash 在 commit 前不可知）。
4. 测试数字：顶部条目内「测试」相关行须匹配 `NNN 通过 / 0 失败` 或套件名后 `NN/NN`，且失败数为 0；不强制跑全套件，不读 `test/`（gitignored）。
5. 锚号变化：若条目出现「锚号变化 / 锚数变化 / 变异锚…变化」类声称，则必须出现 `N → M` 形式；示例 61 → 87。
6. 失败：中文逐条说明 + 非零退出；`--install` 把 `#!/bin/sh` 包装写入 `.git/hooks/pre-commit`（内容为 `exec node <repo>/scripts/pre-commit.mjs`；已存在且非本脚本生成时需 `--force`，不自动改 git 配置）；`--help` 打印用法。
7. 自测计划：临时 worktree（`git worktree add --detach`）中复制脚本，三场景——正常通过、缺 update.md 拦截、数字格式错拦截；不安装 hook 到主仓库（linked worktree 的 hooks 与主仓库共享，避免污染）。另加隔离 `git init` 临时仓库验证 `--install` 包装可用。

## 三、文件

### 3.1 只读查阅（未修改）

- `reports/audit-final-agents.md`（46 条矩阵 + 4.2 重写稿）、`reports/audit-d1-docs.md`、`reports/audit-d3-conflict.md`、`reports/diff-audit-1.1.1-to-head.md`、`reports/final-review-i7.md`（40 分钟与 87 锚实测来源）
- `README.md`、`docs/PACKAGE-README.md`、`docs/FLOW-COVERAGE.md`、`docs/STAGE3-CONTRACT.md`、`docs/wiki/使用指南.md`
- `update.md`、`TODO.md`、`.gitignore`、`package.json`、`scripts/test-counts.mjs`、`lib/gate.mjs`、`lib/todo-gate.mjs`、`lib/notice.mjs`、`lib/dispatch-gate.mjs`（只读取证）

### 3.2 本工位写入

| 文件 | 改动 |
|---|---|
| `AGENTS.md` | 全量重写：46 条 → 30 条规则条目（见 2.2/2.3） |
| `docs/CONFORMANCE.md` | 追加「六、源码级硬约束」六条按名称小节（+58 行） |
| `reports/fix-f1-docs-hook.md` | 本暂停快照报告（新建） |

### 3.3 未触碰

`lib/`、`client.js`、`test/`、`TODO.md`、`update.md` 一字未改；`scripts/pre-commit.mjs` 尚未创建。

## 四、决策

1. **AGENTS 体例**：采 audit-final 4.2 重写稿的分节与「只写要求+意图+边界、不复述插件文案原文」原则；机制细节用机制名指向 `docs/PACKAGE-README.md`。
2. **条件式优先序（AG-11）**：采 D3 方案（精确档位/逐字对账 → 三件套；其余不传让注入生效），并在条目内写明 trade-off（显式传参会令注入让路），避免两种「正确执行」互相拆台。
3. **暂停两态（AG-15）**：暂停=任务板保持 in_progress（可续接）；终止=complete。插件 `send_interrupt` 提示里「结掉共享任务」与文档两态口径的正面矛盾**不在本工位修**（属插件文案写域），记为遗留。
4. **变更日志族下沉**：AGENTS 只留一条指针（hook + test-counts + 锚表单一事实源）；字段细节目录不再写入 AGENTS，避免第二份 schema 漂移。AG-39 删除旧归档表述，替代策略句并入 AG-38 落点。
5. **六硬约束按名称**：CONFORMANCE 内不写「第 N 条」，AGENTS 头部只留一句指针，消除仓库内三套编号的不一致。
6. **hook 触发面**：只对插件改动批次（lib/client/package/cordis）强制 update.md + TODO.md；纯文档/报告批次放行——依据 D3 5.5「文档批次只改 md → 应放行」的验证口径，避免把变更日志纪律扩大到不相关提交。
7. **暂停响应**：按 lead 指令与 AGENTS 两态口径保持 task-21 in_progress，不 complete；只写报告，不改其它文件。

## 五、未解决问题（续接清单）

1. **AGENTS.md 机制清单提到「F2 批次」**：F2（task-22）合入后应将「提示文案正在改为三件套口径（F2 批次，TODO 排队）」改为已完成状态或删除在途措辞。
2. **AG-15 与插件文案的正面矛盾未闭环**：`send_interrupt` 工具描述/中断提示仍要求「结掉共享任务（complete）」，与 AGENTS「暂停=保持 in_progress」冲突；要么改插件文案（建议并入文案批次），要么在 AGENTS 加例外说明。
3. **README 与 wiki 叫停文案尚未降级**（6 处，见 2.5），docs 旧词 3 处尚未替换；`scripts/pre-commit.mjs` 未创建、三场景未自测。
4. **README 其它陈旧口径未纳入本任务**：README:24「计划闸要求显式路数」（实现为解析不到按 1 路保守执行）、README:22 写域句未提宿主 `write_scopes` 警告（audit-final P3/P4）。本任务书未列，待 lead 决定是否下一文档批次处理。
5. **docs/badge/ 下仍有 3 处「显式指定」**（`DETAIL.md:75`、`TEST-PLAN.md:96,190`）：属历史插件文档，不在审计残留清单与本任务写域口径内，是否统一待定。
6. **scripts/ 在 .gitignore**：`scripts/pre-commit.mjs` 属开发态资产，入库与否不由本工位决定；`.git/hooks/pre-commit` 也是本地安装，克隆方需自行 `--install`。hook 只能防本地误提交，`--no-verify` 仍可绕过（纪律文本已在 AGENTS 写明）。
7. **hook 的「顶部新增条目」判据边界**：若有人把新内容追加到已有顶部小节（而非新增 `##` 节），会被拦截；这是有意从严（每批次应新增一节），但需在脚本中文说明里写清补救方式。
8. **task-21 状态**：保持 in_progress，owner 仍为 fix-docs-hook；续接时从 2.5/2.6 的文案与 hook 设计直接执行，无需重新推导。

---

## 六、续接段（2026-12-07 08:5x，用户说继续运行后完成）

本节记录本轮完成的三项剩余工作；第二节 2.5/2.6 的设计已按原样实施，差异与实测输出见下。
本轮未重改 `AGENTS.md`、`docs/CONFORMANCE.md`（复核无错误，无需回改）。

### 6.1 结论

1. **叫停文案降级完成**：`README.md` 3 处（L27/L52/L157/L164 共 4 行命中）+ `docs/wiki/使用指南.md` 2 处（L61/L68），旧口径「三通道同时生效」「不会留下跑到一半的状态」「手动硬叫停」「随时可停」全部清零；统一为「硬停仅在宿主提供 `subagents.interrupt` 且能解析目标会话时发生，否则软叫停并逐通道如实回报；长工具调用期间提示可能延迟 1-2 分钟」。口径来源 `docs/PACKAGE-README.md:193-200`。
2. **docs 旧词统一完成**：`docs/FLOW-COVERAGE.md:62,144` 与 `docs/STAGE3-CONTRACT.md:215` 的「显式指定」→「手动指定」，共 3 处，grep 归零（只换呈现词，未动断言数与测试口径）。
3. **`scripts/pre-commit.mjs` 已创建**（纯 Node，零依赖，约 300 行）：插件改动面触发、update.md + TODO.md 同批、顶部新增条目、测试数字格式与 0 失败、锚号变化字段、`--install` 可选写 hook、`--help`、`--force`。三场景 + 三个附加场景实测全部符合预期（6.3）。
4. **验证**：主仓 `git status` 不含本工位对 `lib/`、`client.js`、`test/` 的任何改动；自测在临时 worktree 与隔离 `git init` 仓库完成，主仓 worktree 列表仅 main、`.git/hooks/` 无新增 hook 文件。

### 6.2 改动文件清单（本轮）

| 文件 | 改动 | 说明 |
|---|---|---|
| `README.md` | 4 行改写 | L27 控制层能力条、L52 对比表「终止」行、L157 手动叫停导语、L164 三通道段 |
| `docs/wiki/使用指南.md` | 2 行改写 | L61 导语、L68 三通道段 |
| `docs/FLOW-COVERAGE.md` | 2 行替换 | L62、L144 的「显式指定」→「手动指定」 |
| `docs/STAGE3-CONTRACT.md` | 1 行替换 | L215 的「显式指定」→「手动指定」 |
| `scripts/pre-commit.mjs` | 新建 | 纯 Node 机检脚本（见 6.4 行为说明） |
| `reports/fix-f1-docs-hook.md` | 追加本节 + 首部状态行更新 | 交付记录 |

未触碰：`AGENTS.md`、`docs/CONFORMANCE.md`、`lib/`、`client.js`、`test/`、`TODO.md`、`update.md`。

### 6.3 hook 三场景自测（实际输出）

演练方式：`git worktree add --detach <临时目录> HEAD`（与 main 同仓但不影响工作树与索引），在临时 worktree 内复制 `scripts/pre-commit.mjs`，逐场景 `git reset --hard` 后构造 staged 状态；另建独立 `git init` 临时仓库验证 `--install` 的真实 commit 拦截。跑完 `git worktree remove --force` 并删除临时目录。**未在主仓安装任何 hook。**

**场景 a：正常提交（插件改动 + update.md 顶部新条目 + TODO.md 同批）**

```text
===== 场景 a：正常提交（插件改动 + update.md 新条目 + TODO.md 同批） =====
变更日志机检通过：update.md + TODO.md 同批、顶部新增条目、测试数字与锚号变化字段合格。
exit=0
```

构造的条目：`## 1.1.4-dev（hook 自测）— 2026-12-07` + `**测试**：test.mjs 1752/0、test-integration 459 通过 / 0 失败。` + `**变异锚**：61 → 87。`（同时覆盖两种数字格式与锚号变化字段）。

**场景 b：缺 update.md 拦截**

```text
===== 场景 b：缺 update.md（插件改动 + TODO.md，无 update.md） =====
变更日志机检未通过（退出码 1）：
- staged 缺少 update.md：插件改动批次必须在 update.md 顶部追加一节（本次提交是否漏了变更日志）。
修正后重新 git add 再提交。紧急绕过用 git commit --no-verify，并须在 update.md 下一节留痕。
exit=1
```

**场景 c：数字格式错拦截**

```text
===== 场景 c：测试数字格式错（459 通过 / 3 失败） =====
变更日志机检未通过（退出码 1）：
- 测试数字失败数必须为 0，发现：「459 通过 / 3 失败」。套件确有失败时先修复再提交，不得带失败数字入日志。
修正后重新 git add 再提交。紧急绕过用 git commit --no-verify，并须在 update.md 下一节留痕。
exit=1
```

**附加场景（超出任务书要求，验证边界不被误伤/漏放）**

| 场景 | 构造 | 实测结果 |
|---|---|---|
| b2 缺 TODO.md | 插件改动 + update.md 新条目，无 TODO.md | exit=1，报「staged 缺少 TODO.md：update.md 与 TODO.md 必须同批提交」 |
| d 纯文档批次 | 只改 `README.md` | exit=0，输出「staged 未涉及插件改动面……按文档/报告批次放行」（本批文档提交不会被误拦） |
| e 锚号变化声称无值 | 条目写「本批锚号有变化」但无 `N → M` | exit=1，报「顶部条目声称锚号变化，但未写明『N → M』形式的锚号变化字段」 |
| f 只改旧条目未新增 | 插件改动 + update.md 尾部追加注释（顶部小节未变） | exit=1，报「update.md 顶部小节不是本提交新增：staged diff 中没有『## 1.1.3-dev 追加（树接线修复）— 2026-12-06』这一行」 |
| g `--install` + 真实 commit | 隔离 `git init` 仓库，`node scripts/pre-commit.mjs --install` 后提交 | 安装 exit=0；无 update.md/TODO.md 的插件提交被 hook 拦截（commit-blocked-exit=1）；补齐后提交放行（commit-passed-exit=0），`git log` 出现该提交 |

`--install` 生成的 hook 文件实际内容（隔离仓库实测）：

```sh
#!/bin/sh
# F1_CHANGELOG_HOOK：由 scripts/pre-commit.mjs --install 生成。
# 校验 staged 含插件改动时必须同批提交 update.md + TODO.md，并检查顶部条目/测试数字/锚号变化字段。
# 卸载：删除本文件。绕过：git commit --no-verify（故意绕过须在 update.md 留痕）。
if ! command -v node >/dev/null 2>&1; then
  echo "pre-commit：未找到 node，无法执行变更日志机检（请把 node 加入 PATH，或删除本 hook）" >&2
  exit 1
fi
exec node '<仓库绝对路径>/scripts/pre-commit.mjs' "$@"
```

主仓零污染核对：`git worktree list` 仅 main；`.git/hooks/` 下无新增文件（仅 sample）；`git status` 无测试残留；`scripts/pre-commit.mjs` 仍被 `.gitignore` 的 `/scripts/` 忽略（开发态资产，未入库）。

### 6.4 hook 行为与边界（实现口径）

- **触发面**：staged 含 `lib/`、`client.js`、`package.json`、`cordis.patch.yml` 之一，或已 staged `update.md`/`TODO.md` 之一。其余（纯文档、报告、README）直接放行并打印一句说明。
- **必检项**：update.md 与 TODO.md 同批 staged；update.md 顶部第一个 `## ` 小节标题必须出现在 `git diff --cached -U0 -- update.md` 的新增行里（不校验 hash 值，hash 在 commit 前不可知）；该小节内须有测试数字（`套件 N/M` 或 `N 通过 / M 失败`，兼容全角斜杠）且失败数为 0；若声称锚号变化（「锚号/锚数/变异锚 + 变化/增减/变动/调整」），必须出现 `N → M`（兼容 `->`、`=>`、`~>`）。
- **不做的**：不跑测试套件、不读 `test/`（gitignored）、不校验 hash 值、不校验工作树未 staged 内容、不修改 git 配置。
- **退出码**：0 通过/放行；1 机检未通过；2 用法或安装/环境错误（含未知参数、非 git 仓库、`--install` 遇非本脚本 hook 且未加 `--force`）。
- **绕过与留痕**：失败信息固定提示 `git commit --no-verify` 可绕过但须在 update.md 下一节留痕，与 AGENTS.md 的纪律文本一致。

### 6.5 未解决问题（续接段收口后）

1. **AG-15 与插件文案的矛盾仍遗留（未闭环）**：`lib/tools.mjs` 的 `send_interrupt` 工具描述与 `lib/dispatch-gate.mjs` 的中断提示仍要求「结掉共享任务（team_task_update action: complete）」，与 AGENTS.md「暂停=保持 in_progress、终止=complete」两态口径正面冲突。本工位写域不含 `lib/`，且本轮 lead 明确要求不动插件代码，故只做文档侧如实口径；建议并入插件文案批次（F2 之后的文案工位）或由 lead 在 AGENTS 加例外说明，二选一。
2. **`AGENTS.md` 第八节「F2 批次在途」措辞待更新**：F2（task-22）已产出报告 `reports/fix-f2-copy-n3n4.md`，合入后应把「提示文案正在改为三件套口径（F2 批次，TODO 排队）」改为已完成或删除在途措辞。本轮按要求未改 AGENTS.md。
3. **`scripts/pre-commit.mjs` 不入库**：`/scripts/` 在 `.gitignore`，克隆方拿不到脚本，需另行分发；`.git/hooks/pre-commit` 也需本地 `--install`。hook 只能防本地误提交，`--no-verify` 与「不经 git 的提交」仍可绕过。
4. **「顶部新增条目」判据从严**：把内容追加进已有顶部小节（而非新增 `##` 节）会被拦截，这是有意设计（每批次应新增一节），脚本的中文说明已写补救方式（在本提交顶部新增一节，旧条目有误在下一节勘误）。
5. **README 其它陈旧口径未纳入本任务**：`README.md:24`「计划闸要求显式路数」（实现为解析不到按 1 路保守执行）、`README.md:22` 写域句未提宿主 `write_scopes` 警告（audit-final P3/P4）。待 lead 决定是否下一文档批次处理。
6. **`docs/badge/` 下仍有 3 处「显式指定」**（`DETAIL.md:75`、`TEST-PLAN.md:96,190`）：属历史插件文档，不在审计残留清单与本轮写域口径内，是否统一待定。

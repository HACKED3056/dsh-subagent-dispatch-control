# update.md — 变更日志（update log）

> 规则（见 AGENTS.md「变更日志纪律」）：每个插件改动批次（一个 issue 或一个修复批次）提交时，在本文件**顶部**追加一节。格式固定：版本徽标档位、日期、提交 hash、批次内容、测试数字、路由对账、部署状态。只追加不改旧条目；旧条目有误在下一节勘误。

---

## 1.1.3-dev 追加（树接线修复）— 2026-12-06

**提交**：`9ba2f7f`（fix: 计划结构树接进 suggest_concurrency 派发链；742c2b0..9ba2f7f 已推送）

**内容**（用户截图实证的 W5 接线盲区闭合）：
- 批准回执接树（主修）：suggest_concurrency 放行分支追加「计划结构（阶段-工位-模型档-依赖）：」+ formatPlanWorkflowTree（readPlanApproval 只读不焚；无 workflow 整段缺席零回归）
- 并发确认卡接树：segments「各路模型档」行后追加短树段（超长截断一句话）
- spawn 平铺回执保留为明细（取舍见 reports/fix-tree-wiring.md）

**测试**：integration 459/0（+§26.23 六条）、test.mjs 1752/0、command-dispatch 60/0（/dispatch 零回归）、plan-gate 232/0；四锚候选 M88-M91（已实测定点红）待终审入组。

**路由对账**：deepseek-flash 显式（无偏离，effort=默认（未指定）如实记录）。

**部署**：lib/tools.mjs 已同步部署目录（sha MATCH，语法 OK）；宿主重启生效。

---

## 1.1.3-dev（Issue#7 批次，未发版）— 2026-12-06

**提交**：见本批 git log（feat(issue#7)：六工位）。仓库：492859a → 本批。

**批次内容**（Issue#7 R1-R4 + 审计衍生修，六工位写域互斥并发）：

1. **W1 R1 tier 透出**：`/tier` 绑定呈现全线含 effort（combinedOf → `provider/model · effort=XX`，缺席不加空缀）；绑定回执/查看/选择器/用法五处同步；TIER-ROUTING.md §11 补 effort 字段与诚实口径。
2. **W2 R2+修3 check 三态**：check 报告新增「派发 effort：」三态行（显式指定/继承主代理/默认（未指定））+ tier 对账行（绑定含 effort → 将用 XX；无 → 模型默认兜底文案）。
3. **W3 R3 plan-gate 软提示**：isModelTierMissing 纯函数（多路且无模型档痕迹 → 批准记录带提示行，软强制不拦截）。
4. **W4 deep effort 下钻**：深度思考子菜单新增「推理等级 ›」（deepEfforts 视图 + writeDeepEffort 只改 deepEffort 通道）；同模型重选携带既有 effort；deep 行未指定 title 标「模型默认」——补上「深度绑定模型但跑默认强度」的 UI 静默缺口。
5. **W5 R4 收窄**：解析健壮性（「依赖 A、B、C、D」多目标/半角逗号/依赖名形态放宽/前向引用——M1 实证缺口闭合）；formatPlanWorkflowTree 缩进树（├─/└─ 行首前缀无宽度对齐问题）+ /dispatch 批准回执切树（无 workflow 零回归；表函数保留）。
6. **W6 三件套提示+文案可读化**：显式传 provider/model 未带 reasoning_effort → check problems 提示「官方路由变化规则会清除 effort，请三件套同传」（堵「UI 选的 Xhigh 静默失效」陷阱）；「显式指定」→「手动指定」全库统一（route reason/回执后缀/白名单提示）。
7. **lead 仲裁项**：W2 冻结区 tools.mjs:714 术语统一 + §26.21a 期望同步（W6 未解决问题 1 的闭合）；M49 锚串同步 W3 新增行。

**测试数字**（终审独立复跑，全部 rc=0）：test-tier-command 93/0、test-integration 453/0、test-plan-gate 232/0、test-command-dispatch 60/0、test-badge-client 505/0、test.mjs 1752/0、test-client 1523/0（抽验）、test-functional 21/0、test-contract 34/0、test-badge-integration exit 0。

**变异锚**：61 → **87**（26 新锚 M62-M87 按来源分组；M55 退役处置——回执表→树切换后红点改 §5gT.6/8/9）；全量闸 **87/87 全抓**（0 漏网 0 未生效；全量单跑 rc=2 为 3 处还原复跑瞬时抖动 M4/M17/M36，定点复验均 1/1 抓到 + 复绿 + rc=0，判环境抖动非漏洞；日志 /tmp/tmut-i7-final.log）。

**路由对账**（修4，六路 + 终审）：W1-W6 计划档 deepseek-flash / 实际档 deepseek-flash（显式传参，无偏离）；effort 六路均默认（未指定）——显式传参未带 effort 的已知陷阱（W6 本批落地提示守护）；终审 glm-5.3（subagent_glm，终审纪律档正确用法）。W5/W3 报告路由行由 lead 补正（终审 5.3 遗留项 1/2）。

**部署状态**：见提交后部署记录（本批文件已同步 ~/.dsh/plugins，sha 对账见提交信息；宿主重启生效）。

**本批仓库事实变更**：docs/TIER-ROUTING.md §7/§11 断言计数 82→93；test-integration 新增 §26.21/§26.22；test-plan-gate 新增 §9/§10；test-badge-client 新增 §[19]；reports/ 新增 i7-w1~w6 + final-review-i7。

---

## 1.1.2-dev（M1 批次，未发版）— 2026-12-06

**提交**：`8fc9c67`（feat(issue#1): M1 结构化计划 + artifact 五段契约 + 路由偏离审计修复；492859a..8fc9c67 已推送）

**批次内容**（Issue#1 M1 + 路由偏离审计修复）：

1. **W1 计划结构化解析**：新建 `lib/workflow-plan.mjs`（`parsePlanWorkflow`：「计划结构：」段 → nodes/edges/parseWarnings，fail-closed 不臆造）；`lib/plan-gate.mjs` 批准记录新增可选 `workflow` 字段（null 时键缺席）。
2. **W2 呈现层**：`PLAN_STRUCTURE_CONTRACT` 种子行契约句（固定追加在执行者契约句后、领取纪律句前）；`formatPlanWorkflowTable` 四列纯文本表；`/dispatch` 批准回执追加计划结构表段（无节点表 → 整段缺席零回归）。
3. **W3 artifact 五段契约**：`ARTIFACT_CONTRACT`（结论/证据/文件/决策/未解决问题）单一文案源 + 派发放行回执固定注入。
4. **路由偏离审计 + 修复**（用户面板发现「计划 deepseek-flash 实际 glm」）：
   - 审计：`reports/route-deviation-audit.md`（主因 subagent_glm 实例固化路由 + 三个静默点）
   - 修1：AGENTS.md 派发工具选择纪律（实现工位一律标准 subagent + 显式传参；禁 subagent_glm）
   - 修2：注入跳过可见化——inject 会话级节流提示 + check 报告「路由固化实例」⚠ 警示 + 派发回执对账行
5. **M54 测试网漏洞修复**（终审发现）：§6.5 自证循环恒真断言改字面量 + §6.5b 源码护栏双锁。

**测试数字**（终审 + lead 独立复跑）：test-plan-gate 182/0、test-command-dispatch 53/0、test-integration 437/0、test.mjs 1752/0、其余 18 套件全绿；变异锚 44 → 61 全抓（分段闸：前 53 锚 + 后 8 锚补跑，M54 修复后 61/61）。

**路由对账**（修4 首份清单，详见 reports/final-review-m1.md §4.1）：W1-W3 计划档 deepseek-flash / 实际 glm-5.3-flash（偏离，已审计处置，产物合格）；修2 deepseek-flash 一致；终审 glm 一致。

**部署状态**：9 文件已同步 `~/.dsh/plugins/dsh-subagent-dispatch-control/`（sha 全 MATCH，备份 .bak-m1-<时间戳>）；宿主重启后生效（已重启并验证：修2 警示段出现在 check 报告；台账孤儿 start×2 手工补 end 收口）。

**本批仓库事实变更**：lib 文件 29 → 30（新增 workflow-plan.mjs）；新增 `reports/` 目录（6 份批次报告，入库）。

---

## 1.1.1（前一版本，历史摘要）

- `80c27b3`：screenshots.json、repository 字段、awesome-dsh-plugin 提交适配
- `fec4969`：Issue#2 任务生命周期提醒（1.1.0）
- `62ded64`：Issue#5 叫停标志按父会话隔离
- `54a69b2`：Issue#3 信号对账卡
- `5da646b`：Issue#4 提醒收件箱（持久队列 + 重投）
- `a474a04` + `f902e9f`：Issue#6 执行者契约 A0/B′/D + A0+/B0+ 模型档展示（Closes #6）
- `492859a`：AGENTS.md + TODO.md 建档

# update.md — 变更日志（update log）

> 规则（见 AGENTS.md「变更日志纪律」）：每个插件改动批次（一个 issue 或一个修复批次）提交时，在本文件**顶部**追加一节。格式固定：版本徽标档位、日期、提交 hash、批次内容、测试数字、路由对账、部署状态。只追加不改旧条目；旧条目有误在下一节勘误。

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

**部署状态**：9 文件已同步 `~/.dsh/plugins/dsh-subagent-dispatch-control/`（sha 全 MATCH，备份 .bak-m1-<时间戳>）；宿主重启后生效。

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

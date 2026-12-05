# TODO.md — 当前任务快照（2026-12-06 00:5x，lead 维护）

> 每次会话恢复/暂停时更新此文件；完成的事项移入下方「已完成」归档。

## 进行中 / 待办

1. **M1 收尾（Issue#1 M1 批次）**：三工位 + 修2 已交付全绿，剩：
   - 终审工位独立复核（glm 档；含路由偏离记录 + 修4验收清单 + 变异闸全量跑）
   - 变异锚并入：W1 五锚 M80-M84 / W3 两锚 M45-M46 / W2 四锚 A-D / 修2 六锚 M1-M6 → 全量 44→61 锚
   - 全套件 + 变异全绿 → 合并提交推送部署（提交信息注明：实际路由偏离计划档，审计见 reports/route-deviation-audit.md；修2 已堵三静默点）
2. **[待用户确认文案] 长任务计划书化 + B'' 护栏** → 追加进 Issue#6（已关闭，作经验固化评论）
3. **Issue#7 实现**（R1-R4；修3「计划档 vs 实际档对账」建议并入 R2）
4. **发版 1.2.0**：npm latest 仍是 1.1.1，GitHub 已积 #3/#4/#6/#1-M1 四批成果待发版
5. **宿主重启提醒**：部署更新后重启生效，验证面板新标注（含修2 注入提示）
6. **Issue#1 后续**：M2（worktree 隔离进调度）/ M3（fan-in 合并）/ M4（workflow 台账面板）按 MVP 拆分表排队

## 已完成（本会话）

- Issue#3 信号对账卡（54a69b2）、Issue#4 提醒收件箱（5da646b）、Issue#6 两批（a474a04 + f902e9f，Closes #6）
- AGENTS.md + TODO.md 建档并推送（492859a）
- **Issue#1 M1 三工位**（写域互斥并发，实际路由 glm-5.3-flash 偏离计划档 deepseek-flash——产物已验证，偏离已审计）：
  - W1 计划结构化解析：lib/workflow-plan.mjs 新建（parsePlanWorkflow）+ plan-gate 批准接线（169/0）
  - W2 呈现层：PLAN_STRUCTURE_CONTRACT + formatPlanWorkflowTable + 回执表格（182/0 + 52/0 + 合并收敛 429/0）
  - W3 artifact 五段契约：ARTIFACT_CONTRACT + 放行回执注入（新增 5 断言）
- **路由偏离审计**（reports/route-deviation-audit.md）：主因 subagent_glm 实例固化路由 + 三个静默点；修1（AGENTS.md 派发工具纪律）已落地
- **修2 注入可见化**（task-4，标准 subagent + 显式 deepseek-flash 派发——修1 纪律首次践行）：注入跳过提示 + check 警示段 + 回执对账行（437/0 + 1752/0，六锚候选）
- m8-probe：M8 间歇崩溃定性为环境性（非缺陷）

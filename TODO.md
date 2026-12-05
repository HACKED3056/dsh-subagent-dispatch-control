# TODO.md — 当前任务快照（2026-12-06 02:0x，lead 维护）

> 每次会话恢复/暂停时更新此文件；完成的事项移入下方「已完成」归档。
> 插件改动批次必须同步 update.md（规则见 AGENTS.md「变更日志纪律」）。

## 进行中 / 待办

1. **[待用户操作] 宿主重启验证**：M1 批次已部署（8fc9c67，sha 全 MATCH），重启后验证面板四项：主模型亲做中标注 / 模型档显示 / 提醒收件箱角标 / 修2 注入提示（误用固化实例时出现「界面选择未生效」）。
2. **[待用户确认文案] 长任务计划书化 + B'' 护栏** → 追加进 Issue#6（已关闭，作经验固化评论）：
   - 计划模板固定段加「每路预计耗时」；>3 分钟命令型任务在计划里就必须写成工位
   - 插件 B'' 判定：主模型长命令执行 + 无对应工位 → 注入提醒
3. **Issue#7 实现**（R1-R4）：
   - R1 tier 绑定 effort 接线（/tier 显示 + 派发自动带）
   - R2 check 报告 effort 三态（继承/显式/默认）——**修3「计划档 vs 实际档」自动对账建议并入此项**
   - R3 plan-gate 模型档缺失软强制提示
   - R4 计划回执「阶段-工位-模型档」表（MVP，formatPlanWorkflowTable 已交付可复用）；DAG 图形视图挂 #1
4. **发版 1.2.0**：npm latest 仍是 1.1.1，GitHub 已积四批成果（#3/#4/#6/#1-M1，d99ef34→8fc9c67）待发版；两市场自动跟进无需 PR。
5. **Issue#1 后续批次**：M2（worktree 隔离进调度：官方 create_worktree + subagent cwd 已调研可接线）/ M3（fan-in 合并节点）/ M4（workflow 台账与面板按 node/stage 展示）。
6. **面板显示父路由的结构缺口**（审计 P1-3 + 修2 未解决项）：resolveChildRoute 读不到实例 agentOptions，需宿主暴露实例配置或 facts 补实例路由——待宿主侧能力，暂挂。

## 已完成（本会话）

- Issue#3 信号对账卡（54a69b2）、Issue#4 提醒收件箱（5da646b）、Issue#6 两批（a474a04 + f902e9f，Closes #6）
- AGENTS.md + TODO.md 建档并推送（492859a）
- **Issue#1 M1 三工位**（写域互斥并发，实际路由 glm-5.3-flash 偏离计划档 deepseek-flash——已审计处置，产物终审全绿）：
  - W1 计划结构化解析：lib/workflow-plan.mjs 新建（parsePlanWorkflow）+ plan-gate 批准接线
  - W2 呈现层：PLAN_STRUCTURE_CONTRACT + formatPlanWorkflowTable + 回执表格
  - W3 artifact 五段契约：ARTIFACT_CONTRACT + 放行回执注入
- **路由偏离审计**（reports/route-deviation-audit.md）：修1（AGENTS.md 派发工具纪律）+ 修2（三静默点全堵：注入提示/check 警示/回执对账）落地
- **终审**（glm 档，独立复跑不信口头）：主四套 + 抽验五套全绿；变异锚 44→61 并入 + 分段全量闸；发现 M54 自证循环漏洞
- **M54 漏洞 lead 仲裁修复**：§6.5 字面量断言 + §6.5b 双锁 → 61/61 全抓
- **M1 收尾**：提交 8fc9c67 推送、9 文件部署 sha 全 MATCH、update.md 变更日志建档（本文件与 AGENTS.md 变更日志纪律同批生效）
- m8-probe：M8 间歇崩溃定性为环境性（非缺陷）

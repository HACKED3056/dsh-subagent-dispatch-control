# TODO.md — 当前任务快照（2026-12-06 16:0x，lead 维护）

> 每次会话恢复/暂停时更新此文件；完成的事项移入下方「已完成」归档。
> 插件改动批次必须同步 update.md（规则见 AGENTS.md「变更日志纪律」）。

## 进行中 / 待办

1. **[待用户操作] 宿主重启验证**：Issue#7 批次已部署（7cf74cb，11 文件 sha 全 MATCH），重启后验证四项：①徽标「深度思考代理模型」子菜单出现「推理等级 ›」下钻（选等级生效）；②/tier 查看各档绑定显示 effort；③下次 /dispatch 批准回执为缩进树（含 effort 标注）；④check 报告出现「派发 effort：」三态行与三件套提示（手动传参未带 effort 时）。
2. **[待用户确认文案] 长任务计划书化 + B'' 护栏** → 追加进 Issue#6（已关闭，作经验固化评论）。
3. **Issue#1 M2**（worktree 隔离进调度）：官方 create_worktree + subagent cwd 已调研可接线。
4. **发版 1.2.0**：npm latest 仍是 1.1.1，GitHub 已积五批成果（#3/#4/#6/#1-M1/#7，d99ef34→7cf74cb）待发版；两市场自动跟进无需 PR。
5. **Issue#1 M3/M4**：fan-in 合并节点；workflow 台账（DAG 图形视图用户已裁决参考 dsh-context Fleet 渲染，不自绘）。
6. **遗留技术项**（各终审报告 5.3，按优先级排）：
   - 变异闸 runner 还原复跑加一次重试（87 锚长跑 3/87 瞬时抖动观察项）
   - check 主行 tier-aware（W2 未解决问题 1：主行 tier-blind 与对账行张力，行为变更需单独评审）
   - auto-injected 带 effort 分支补专属红项（W2 未解决问题 2）
   - 面板显示父路由的结构缺口（审计 P1-3：实例 agentOptions 读不到，待宿主暴露）
7. **宿主侧（另行报修）**：magpie 网关 GLM 模板 tool_call → OpenAI arguments 转换的转义/标签泄漏（D:/software/dsh/.diag/toolcall-json-failures-20261205.md）。

## 已完成（本会话）

- Issue#3（54a69b2）、Issue#4（5da646b）、Issue#6 两批（a474a04+f902e9f，Closes #6）、AGENTS/TODO 建档（492859a）
- **Issue#1 M1 三工位 + 路由偏离审计**（8fc9c67）：parsePlanWorkflow + 批准接线；契约句/种子行/回执表；ARTIFACT_CONTRACT；修1（派发工具纪律）+修2（三静默点全堵）；M54 自证循环漏洞修复；61/61 变异闸
- update.md 变更日志建档 + AGENTS.md 变更日志纪律（bf83cc5）
- 宿主重启验证（M1 后）：修2 警示段生效实证；台账孤儿 start×2 手工补 end 收口
- **Issue#7 六工位**（7cf74cb，写域互斥并发，deepseek-flash 显式传参无偏离）：
  - W1 /tier effort 全线透出；W2 check 三态+tier 对账；W3 plan-gate 软提示
  - W4 deep 子菜单「推理等级 ›」下钻（deepEffort UI 接线，静默缺口闭合）
  - W5 缩进树回执+多目标依赖解析（M1 缺口闭合）；W6 三件套提示+「手动指定」文案统一
  - 终审 87/87 全抓（61→87 锚，M55 退役处置）；修4 对账六路无偏离
- m8-probe：M8 间歇崩溃定性为环境性（非缺陷）

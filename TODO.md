# TODO.md — 当前任务快照（2026-12-07，lead 维护）

> 每次会话恢复/暂停时更新此文件；完成的事项移入下方「已完成」归档。
> 插件改动批次必须同步 update.md（规则见 AGENTS.md「变更日志纪律」）。

## 进行中 / 待办

1. **[待用户操作] 宿主重启验证**：Issue#7 批次已部署（7cf74cb，11 文件 sha 全 MATCH），重启后验证四项：①徽标「深度思考代理模型」子菜单出现「推理等级 ›」下钻（选等级生效）；②/tier 查看各档绑定显示 effort；③下次 /dispatch 批准回执为缩进树（含 effort 标注）；④check 报告出现「派发 effort：」三态行与三件套提示（手动传参未带 effort 时）。
2. **[lead] 本批提交与部署**：update.md 1.1.4-dev 条目的提交 hash 与部署状态待回填；提交前跑 `node scripts/pre-commit.mjs`（staged 含 update.md + TODO.md）；提交后按 AG-43 同步部署目录（~/.dsh/plugins/dsh-subagent-dispatch-control），宿主重启生效。
3. **Issue#1 M2**（worktree 隔离进调度）：官方 create_worktree + subagent cwd 已调研可接线。
4. **发版 1.2.0**：npm latest 仍是 1.1.1，GitHub 已积五批成果（#3/#4/#6/#1-M1/#7，d99ef34→7cf74cb）待发版；两市场自动跟进无需 PR。
5. **Issue#1 M3/M4**：fan-in 合并节点；workflow 台账（DAG 图形视图用户已裁决参考 dsh-context Fleet 渲染，不自绘）。
6. **遗留技术项**（各终审报告 5.3，按优先级排）：
   - 变异闸 runner 还原复跑加一次重试（当前 113 锚；历史观察：长跑 3/87 次瞬时抖动）
   - check 主行 tier-aware（W2 未解决问题 1：主行 tier-blind 与对账行张力，行为变更需单独评审）
   - auto-injected 带 effort 分支补专属红项（W2 未解决问题 2）
   - 面板显示父路由的结构缺口（审计 P1-3：实例 agentOptions 读不到，待宿主暴露）
7. **宿主侧（另行报修）**：magpie 网关 GLM 模板 tool_call → OpenAI arguments 转换的转义/标签泄漏（D:/software/dsh/.diag/toolcall-json-failures-20261205.md）。

## 本批遗留（2026-12-07，来自 R 汇总 reports/fix-audit-result.md 表 c；均不阻塞）

### 未修 P3（R 汇总口径 27 项；表 c 逐行 28 行，差 1 项口径待 lead 复核）

- 文档 / 术语 / 时效类（16 项）：AG-12 配套句时效、update/TODO 章节名引用失效、源码注释旧编号、逃生阀术语混用、词表「显式传参/显式传」并存、hook 触发面遗漏 locale/vendor/icon、F1 报告数字瑕疵（口径改写 6 组实为 8 组）、AG-7 种子行「预计耗时」字段未落地（K3 待裁决）、PACKAGE-README:193 标题旧语义、AG-15 例外句无排期落点、第八节指针不精确、提问/阻塞纪律缺例外标注、三件套/四件套术语不一致、N-12 依据句略宽、旧词「显式指定」残留 5 处、任务板 task-33 描述与实际执行不一致（板面记录问题）。
- 解析器类（A2，10 项）：effort 为空的三段式不告警、括号未闭合时子项归属错、中文数字阶段行静默丢子项、混合写法丢节点、同阶段互指无环检测、重复边不去重、阶段行标签误触发依赖警告、§12c.5/§5g.1e includes 形态、种子行五段未列计划结构契约句、§12c.6 断言标题「2 边」实为 1 边。
- A2b 新引入（2 项）：F6b 阶段护栏误伤「第X阶段 + 空白 + 路数」（fail-closed 丢路数）、F6a「并发」子串启发把「并发问题排查」当并发意图（fail-open 授权 2 路）。

### 待裁决（6 项）

1. K3：长任务插件侧机检（种子行「预计耗时」字段）是否做、做哪版。
2. K4：写域越界提醒是否做（AGENTS 第八节在途，待裁决）。
3. K6：send_interrupt 插件文案是否本轮同批改两态（AGENTS 例外句已闭环行为面）。
4. A2b P3-1 修法：isStageOrdinalLaneNumber 是否按「序数成分判断」收紧（会改 §14 既有断言面，需先定口径）。
5. A2b P3-2 判据口径：阶段标签里「并发」须独立词还是子串（需同步契约句引导）。
6. 词表单一源（D-01）：「显式传参/显式传」与「手动指定」是否统一（牵动 §26.20a/b 断言与 M82-M87 锚表）。

### 下一批候选（7 项，按优先级）

1. 文档 P3 批量清理（纯指代/时效类，一个最小文档工位可清完）。
2. A2b 两个 P3 最小修（F6b 阶段护栏收紧 + F6a「并发」独立词判据）+ 变异锚。
3. 「find 整串落在注释行 → 报错」护栏提升到 --check-anchors 机制层（A2 P2-1 根因；当前仅 §13g 测试侧护栏覆盖 M79 一个锚）。
4. hook PLUGIN_SURFACE 扩展 locale/vendor/icon（仓库脚本，非插件改动面）。
5. AGENTS 第八节在途项：计划档 vs 实际档批次对账、claim 首条软提示、后台 job 标志软提示、M17 提示接线。
6. 宿主计划卡 Markdown 渲染真机实测（文本可解析、回执树同形已证；GUI 渲染需真机提交一次计划确认）。
7. docs/TIER-ROUTING.md:276「131 断言」陈旧数字下一文档批次顺带核对。

## 已完成（本会话）

- Issue#3（54a69b2）、Issue#4（5da646b）、Issue#6 两批（a474a04+f902e9f，Closes #6）、AGENTS/TODO 建档（492859a）
- **Issue#1 M1 三工位 + 路由偏离审计**（8fc9c67）：parsePlanWorkflow + 批准接线；契约句/种子行/回执表；ARTIFACT_CONTRACT；修1（派发工具纪律）+修2（三静默点全堵）；M54 自证循环漏洞修复；61/61 变异闸
- update.md 变更日志建档 + AGENTS.md 变更日志纪律（bf83cc5）
- 宿主重启验证（M1 后）：修2 警示段生效实证；台账孤儿 start×2 手工补 end 收口
- **Issue#7 六工位**（7cf74cb，写域互斥并发，deepseek-flash 显式传参无偏离）：
  - W1 /tier effort 全线透出；W2 check 三态+tier 对账；W3 plan-gate 软提示
  - W4 deep 子菜单「推理等级 ›」下钻（deepEffort UI 接线，静默缺口闭合）
  - W5 缩进树回执+多目标依赖解析（M1 缺口闭合）；W6 三件套提示+「手动指定」文案统一
  - 终审 87/87 全抓（锚数 61→87，M55 退役处置）；修4 对账六路无偏离
- **F1-F6 修复 + 收尾批次**（2026-12-07，条目见 update.md 1.1.4-dev；锚数 87 → 113）：
  - 文档：AGENTS.md 46 → 38 条、六硬约束按名称分节、授权语义 8 落点同步、字段指针如实化
  - 插件：N1-N5 五项修复；计划结构改 Markdown 列表；解析器接线；列表区终止判据；授权链三处（结构推断 / 阶段护栏 / 源节点计数）
  - 仓库脚本：pre-commit 变更日志机检（三场景 + 附加场景自测，A1/A1b 两轮独立复现）；锚入组 26 锚（M88-M113，1 条假锚拒入）；全量闸 113/113 + rc=0（44 分 09 秒、未分段）
  - 收尾-1a/1b/1c/2/3 完成（1b：变更日志条目与 TODO 同步，字段核对见 reports/fix-close-1b-changelog.md）；A1/A2/A1b/A2b 两轮审计终态 P1=0、P2=0（遗留转上方「本批遗留」）
- m8-probe：M8 间歇崩溃定性为环境性（非缺陷）

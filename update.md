# update.md — 变更日志（update log）

> 规则（见 AGENTS.md「变更日志纪律」）：每个插件改动批次（一个 issue 或一个修复批次）提交时，在本文件**顶部**追加一节。格式固定：版本徽标档位、日期、提交 hash、批次内容、测试数字、路由对账、部署状态。只追加不改旧条目；旧条目有误在下一节勘误。

---

## 1.3.0（发版：并发判断会话级开关 + 闸门自证与纪律全局注入）— 2026-12-13

**版本档位**：1.3.0（发版条目）。package.json 1.3.1-dev → 1.3.0（用户裁决：两批合并发布——开关与纪律注入本是同一痛点的两半，不拆版本）；README 版本徽标 1.2.0 → 1.3.0。

**日期**：2026-12-13（Asia/Shanghai）。

**提交 hash**：发版提交 `8f89a04`（push 后 rebase 落地；npm 发布完成，registry latest 已指 1.3.0）；部署目录已按文件清单精确同步（AGENTS.md / TODO.md 已从部署清单剔除，避免宿主指令链误读）。

**批次内容**（两大块合并：A. 并发判断会话级开关，2026-12-11 起 W1-W10 + W11/W12 文档收口；B. 闸门自证与纪律全局注入，2026-12-13 W1-W3。批次历史逐条明细见下方「1.3.1-dev」「1.3.0-dev」两节原始条目，内容保留不改）：

**A 块（并发判断会话级开关，默认关）**：状态层 flow-state.mjs + /dispatch off|on 子命令 + plan-gate 批准旁路与摘除 + 三闸关态旁路（关闸不关账）+ suggest_concurrency 关态短路 + 系统提示段两态 + 子代理模型菜单拨杆开关行（官方 Switch 同构复刻 + W8 瘦身对齐菜单节奏）。
**B 块（闸门自证与纪律全局注入）**：systemPrompt 第三段 team-preflight:conduct 四条核心纪律全局注入（任意 cwd 生效，不再依赖仓库 AGENTS.md）；闸降级可见化（异常/逃生阀/环境不可用分支注入「按放行处理+原因」，不再静默 warn）；串行降级事后检测（已授权 limit>=2 且最后一路 end 后 10 分钟零新派发 → 注入疑似未声明串行降级提醒，只提醒不拦）。
**C 块（文档与机制收口）**：TODO.md 删除（用户裁决）+ pre-commit 机检去 TODO 依赖；AGENTS.md 九节 177 行重组为六节 146 行（排队清单整节删除，历史注脚收编）；全量 150 锚变异闸门禁通过（150/150 + 四路 rc0 + 60 分 41 秒，reports/rel-gate-130.md）。

**测试数字**（`node scripts/test-counts.mjs` 实测，33 套件；与静态断言计数分列、不相加）：汇总行 check 合计 **6526 通过 / 0 失败**，33/33 套件退出码 0。关键套件：test.mjs 1756/0、test-client 1577/0、test-badge-client 590/0、test-integration 477/0、test-plan-gate 475/0、test-gap-client 183/0、test-flow-command 61/0、test-flow-gates 33/0、test-flow-tool 36/0、test-conduct-prompt 41/0、test-gate-notice 50/0。

**锚号变化**：142 → 153（A 块 M143-M150 入组 8 条 + M20 重指向；B 块 M151-M153 入组 3 条；变异闸 SUITES 27 → 32；`--check-anchors` 153/153；全部逐锚 `--only` 抓取率 1/1）。全量 150 锚变异闸已在 153 锚口径前完成门禁（150/150 + rc0），153 口径的三新锚已逐锚定点红验证；153 锚全量整跑留下一发版批（如有）。

**effect 计数三口径**：6 / 10 / 5（B 块前 6/9/5；conduct 第三段令全服务口径 +1，无 systemPrompt 服务档不登记空 effect——FIX17 纪律，计划 7/10/6 预估差异已留痕）。

**路由对账**：A/B 块各工位计划档均为 magpie/auto/deepseek-flash · effort=max 显式三件套；终审两轮（W6 主批、W9 开关行 UI）均为 magpie/auto/glm-5.3-flashx 显式三件套，独立全新 agent；未见偏离记录。

**终审结论**：W6 主批 PASS-with-issues（两问题已处置）；W9 开关行 PASS-with-issues（W10 收口其中两项）；B 块并入 1.3.0 前经 lead 独立复核（33 套件全绿 + 锚 153/153 复跑）。

**部署状态**：开发期已按用户指示多次直推部署目录（开关 UI 验证，既成事实例外已在原条目留痕）；发版提交后将按文件清单精确同步（含从部署清单剔除 AGENTS.md 的既定裁决——避免部署副本被宿主指令链误读）；宿主重启生效，拨杆 UI 与 conduct 提示段待用户真机验收。

---

## 1.3.1-dev 纪律全局注入 + 闸降级可见化 + 串行降级检测（W1-W3，2026-12-13）

**版本徽标档位**：1.3.1-dev（未发版；package.json 1.3.0-dev → 1.3.1-dev）。

**日期**：2026-12-13（Asia/Shanghai）。

**提交 hash**：待 lead 落笔（本条目由 W3 收尾工位落笔，未 git 提交、未部署）。

**批次内容**（1.3.1「闸门自证与纪律全局注入」；W1/W2 实现，W3 收尾）：

1. **纪律全局注入**（W1）：`lib/services.mjs` 新增导出常量 `CONDUCT_PROMPT_TEXT`（283 码点，预算上限 400）与第三个 systemPrompt 段 `team-preflight:conduct`（order base+2、回退 502）；承载四条跨仓库纪律（错误不降级 / 阻塞声明 / 任务书粒度 / 禁复用）与段尾 AGENTS.md 指引句，纯静态字符串，判断层关态开态同串。新套件 `test/test-conduct-prompt.mjs` 41 断言。
2. **闸降级可见化**（W2）：新增零依赖叶子模块 `lib/gate-notice.mjs`（231 行；容量 512 FIFO / TTL 20 分钟 / 读后清），并发确认闸四个降级分支在既有 `warnOnce` 之外叠加 `noteGateDegraded`，把「本次按放行处理 + 降级原因 + 放行不等于已授权」注入模型上下文；无会话键分支按取舍只留宿主日志（不造无法消费的假注入通道）。
3. **串行降级检测**（W2）：`subagent/end` 收尾后记「最后一路 end」时刻，下一次派发进入 guard 判定前检查「距最后 end > 10 分钟且仍无在跑/在途」→ 入队 `serial-suspect` 提醒（只提醒不拦截、无定时器、每轮最多一次）；`lib/notice.mjs` post-execute 注入段新增两段 section。新套件 `test/test-gate-notice.mjs` 50 断言。
4. **本收口工位（W3）**：版本与套件注册（package.json 1.3.0-dev → 1.3.1-dev、test:all 31 → 33、test-counts SUITES 31 → 33）；effect 三口径过期点同步（scripts/effect-probe.mjs expected 9 → 10、lib/index.js 注释 2 提示/9 → 3 提示/10、docs 两处 6/5/9 → 6/5/10）；变异闸 SUITES 30 → 32 并入 M151-M153 三锚；写域外最小必要同步：`test/test-gap-client.mjs` 8 处套件计数（SUITES 31 → 33、BADGE_DIR 输出 33 → 35 等）与 `test/test-main-4.mjs` [63] 版本期望 1.3.0-dev → 1.3.0（不改则 9 条断言红）。

**测试数字**（`node scripts/test-counts.mjs` 实测，33 套件；与静态断言计数分列、不相加）：汇总行 check 合计 6526 通过 / 0 失败，33/33 套件退出码 0。关键套件：test.mjs 1756/0、test-client 1577/0、test-badge-client 590/0、test-badge-integration 86/0、test-integration 477/0、test-plan-gate 475/0、test-gap-client 183/0、test-conduct-prompt 41/0、test-gate-notice 50/0。package.json test:all 同集合 33 套件注册齐全（新增两套件已入列）。

**路由对账**：本批 W1/W2/W3 计划档均为 magpie/auto/deepseek-flash · effort=max 显式三件套；W3 回执与本行一致。

**锚号变化**：150 → 153（M151-M153 入组 3 条：纪律段文案 / 闸降级可见化接线 / 串行检测钩子；变异闸 SUITES 30 → 32 使新套件能抓到红点；`--check-anchors` 153/153；M151-M153 逐锚 `--only` 抓取率 1/1、退出码 0）。候选取舍与未入组理由见 reports/conduct-gate.md 第三节。

**effect 计数差异留痕**：计划 7/10/6 → 实际 6/10/5。原因：无 systemPrompt 服务档不登记空 effect（FIX17 纪律），计划预估未算准服务档位；实际值由 scripts/effect-probe.mjs 复跑与 test.mjs [44] 断言共同锚定。

**部署状态**：未部署（未 git 提交）；待 lead 提交后按 AGENTS 纪律同步 ~/.dsh/plugins/dsh-subagent-dispatch-control 并重启宿主生效。

---

## 1.3.0-dev 并发判断会话级开关（默认关）— 2026-12-11

**版本档位**：1.3.0-dev（未发版；package.json 1.2.0 → 1.3.0-dev）。

**日期**：2026-12-11（Asia/Shanghai）。

**提交 hash**：待 lead 落笔（本条目由 W5 收口工位落笔，未 git 提交、未部署）。

**批次内容**（会话级「并发判断干预层」开关，默认关；W1-W4 实现 + W5 收口）：

1. **状态层与命令入口**（W1）：新增 `lib/flow-state.mjs`——`flowEnabledOf` 同步读 settings 会话表 `dispatchFlow` 字段（'on' / 'off'，缺失与脏值回退默认关）；`/dispatch off|on` 子命令写同一字段，off 写成功后才撤销既有并发确认并摘除既有计划批准；plan-gate 增加关态批准旁路与 `clearPlanApprovalFor`；`Config.dispatchFlowDefault` 接线一次。
2. **三闸关态旁路**（W2）：并发确认闸、进度面板闸、派发硬闸在会话键取得之后、判定/占位之前旁路——关态放行；关闸不关账（台账 / 中断 / 报错 / 投影 / 面板照常）；读取异常按默认关处理。
3. **工具与提示层两态**（W3）：`suggest_concurrency` 关态短路（不评分、不弹卡、不进 plan-first，返回固定引导文本，单一常量源）；系统提示 `tool:suggest_concurrency` 段 text 函数化（关态短引导，开态与引入前逐字一致）。
4. **UI 入口**（W4）：子代理模型菜单新增「并发判断」分组与开关行（显示值只认字面量 'on'；写入通道 `writeFlowToggle` 只改 `dispatchFlow`，写失败如实 warn；zh/en i18n 各 5 键）。
5. **本收口工位（W5）**：版本与套件注册（package.json 1.3.0-dev、test:all 28 → 31、test-counts SUITES 28 → 31）；AGENTS.md §三开关边界 / §七行为面一行 / §二与§九锚数 142 → 150；docs/PACKAGE-README.md 新增开关机制段（默认关、两入口、关态边界、观察面保留清单、UI 与命令撤销差异）；批次标记 v1.1.2 → 1.3.0-dev（仅 lib/*.mjs 与 client.js 注释行，代码零改动）；变异锚修 M20 指向 + 入组 M143-M150 共 8 锚，变异闸 SUITES 27 → 30。

**测试数字**（`node scripts/test-counts.mjs` 实测，31 套件；与静态断言计数分列、不相加）：汇总行 check 合计 **6404 通过 / 0 失败**，31/31 套件退出码 0。关键套件：test.mjs 1756/0、test-client 1571/0、test-badge-client 567/0、test-badge-integration 86/0、test-integration 477/0、test-plan-gate 475/0、test-command-dispatch 103/0、test-flow-command 61/0、test-flow-gates 33/0、test-flow-tool 36/0、test-concurrency-count 88/0、test-gap-client 181/0。静态 `assert.` 总行数另计 **1807**（与上表不相加）。`npm run test:all` 31 套件链路 rc=0。

**路由对账**：本批 W1-W5 计划档均为 magpie/auto/deepseek-flash · effort=max 显式三件套；W5 回执与本行一致；W1-W4 由 lead 按回执复核（本条目由 W5 落笔，未见偏离记录）。

**锚号变化**：142 → 150（M143-M150 入组 8 条；修 M20 指向（lib/gate.mjs 现状缩进，语义不变）；`--check-anchors` 150/150；M143-M150 逐锚 `--only` 抓取率 1/1）。全量 150 锚变异闸整跑不在本批，留待发版批（见 TODO.md）。

**部署状态**：未部署（未 git 提交）；待 lead 提交后按 AGENTS 纪律同步 ~/.dsh/plugins/dsh-subagent-dispatch-control 并重启宿主生效；菜单开关行无 GUI 真机点验。

**批次内容（续：W7/W8 两轮视觉收口；W10 收口补记，本节上段 W1-W5 条目保留不动）**：

6. **开关行拨杆化（W7）**：并发判断开关行由文字值 OptionRow 改为官方 Switch 同构复刻：36×20 胶囊轨道（padding 2 / radius 999px）、16px 圆点（radius 50% / `transform .12s ease`）、选中 `--dsw-alias-brand-primary`、未选 `--dsw-alias-border-l3`、`role=switch` 与 `aria-checked`；左侧 label 加信息钮（ⓘ 与原生 title 提示；本插件无 Tooltip 原语，按诚实降级记录，不伪造弹层）；行 hover 与 focus 环按官方 token 复刻，无法区分 focus-visible 的两处降级已如实注释。状态读取层与写入通道 writeFlowToggle 零改动。
7. **开关行瘦身（W8）**：去掉「并发判断」可见分组标题，改纯 div 容器并保留 `role=group` 与 `aria-label` 的 aria 分组语义（i18n 键不删）；行内边距与圆角由官方面板语境改按本菜单 optionStyle 节奏（'6px 7px' 与 --dsw-radius-sm），行高 34px、space-between、gap 16 保留；官方 Switch 原语本体零偏离。

**测试数字（W7/W8 复跑演进；W5 原始数字见本节上段，保留不删）**：test-client 1571 → 1577（1577 通过 / 0 失败；W7 +6）；test-badge-client 567 → 590（590 通过 / 0 失败；W7 +22、W8 +1）；两套件增量合计 +29。W10 收口复跑同值，另 `--check-anchors` 150/150 通过、`node --check client.js` 通过。

**部署状态（W10 补记；本节上段记「未部署」，实际部署为提交前既成事实例外）**：按用户指示先部署验证，部署发生在 git 提交之前：W5 全批 15 文件（清单：AGENTS.md、TODO.md、package.json、update.md、docs/PACKAGE-README.md、lib 9 文件、client.js）同步部署目录，W7/W8 仅 client.js 直推部署目录，构成 AGENTS.md §九「已提交批次才同步」的既成事实例外。例外原因：用户要求先部署验证开关行 UI，未等 git 提交。核对方式：部署副本与工作树 `cmp` 逐字节一致（W7/W8 已实测；W10 收口复核 client.js 并再次同步）。W10 收口将 client.js `CLIENT_REV` 由 'v1.1.1' bump 为 'v1.3.0-dev'（部署核对锚），client.js 同步部署目录后逐字节一致，部署副本 `CLIENT_REV` 核对为 'v1.3.0-dev'。复核另发现清单中的部署副本 lib/index.js 仍为 HEAD 版（缺 1.3.0-dev 的 dispatchFlowDefault 接线，属 W5 部署漏项），本工位写域只含 client.js，未补同步，已上报 lead。**lead 补同步（2026-12-11 18:2x）**：lib/index.js 与 update.md（本条目 W10 补记版）已补同步部署目录并 cmp 一致，另顺手对齐部署目录里的旧副本 scripts/test-counts.mjs（非运行面）；全目录 cmp 清点后除历史 .bak-* 备份外零不一致，修正口径：W5 实际同步 14/15 文件（漏 index.js），本行补齐即全批 15+1 文件齐。未提交、未发版保持占位：提交 hash 与发版字段待 lead 回填。

**终审结论**：W6 主批终审 PASS-with-issues（两问题已处置）；W9 开关行终审 PASS-with-issues（本工位 W10 收口其中两项：update.md 补记与断言窗口化，CLIENT_REV bump 同批落地）。

**文档收口（W11，2026-12-12）**：TODO.md 删除与机检去依赖：用户裁决用户不需要持久任务账本，后续待办靠会话内任务板与 update.md；pre-commit 同批要求收敛为仅 update.md；AGENTS.md 同批重组为六节（原九节归并，「建议升级插件」排队清单整节删除，未落地项不再引用）。

---

## 1.2.0（发版：用户向更新说明重写 + 1.1.4-dev 全批收口）— 2026-12-09

**版本档位**：1.2.0（发版条目）。版本徽标档位 1.2.0。package.json 与 README 版本徽标当前仍为 1.1.1，由发版提交统一同步——本工位写域仅 README.md / update.md / reports，未改版本字段，占位待发版提交回填。

**日期**：2026-12-09（Asia/Shanghai）。

**提交 hash**：发版提交 `0d24a20`（package.json 1.2.0）；npm 发布完成，registry latest 已指 1.2.0。

**批次内容**（本版收口 1.1.4-dev 期间全部批次；逐批明细见本文件下方各节，只追加不改旧条目）：

1. **A 批（A 类修复，W1-W7 + R/V/D/F）**：闸族缺省台账崩溃、档位会话淘汰改最近使用、通知与徽标族四处缺陷、面板封顶与换行、test:all 20→28 与计数脚本、变异脚本断点续跑、结果诊断 disposer 接线。
2. **TEST-DOC**：6 个缺口套件（616 条新断言）、28 次回归三方对账、测试总文档 TEST-PLAN.md（初版 729 行）。
3. **F 批（F1-F9 + 收尾）**：AGENTS 规则矩阵 46→38 条、N1-N5 五项缺陷、计划树 Markdown 双表示与工位职责摘要、授权结构推断、列表区终止判据、pre-commit 变更日志机检、锚 87→113。
4. **B 批（B1-B5 + W8）**：AGENTS 四纪律新增 9 条与 K6 两态、卡死看门狗进模型上下文、组织结构派发协议、变异闸并行跑法文档、锚 127→137、面板修复二（名称恢复、横条消除、高度收紧、滚动条配色）。
5. **W9-W11（用户面板三轮反馈）**：W9 居中、W10 以进度按钮为锚点居中两侧伸展、W11 报错角标。
6. **R1（本批）**：README 新增「1.2.0 更新内容」节与 update.md 本条目，按 magpie 更新日志体例重写用户向说明（四节计数、行尾标签、前后对比表、内部编号翻译对照表）。

**用户向摘要**（完整正文见 README.md「1.2.0 更新内容」节；终版三节计数：新功能 6 条 / 改进 3 条 / 错误修复 12 条，共 21 条——用户两轮裁决后删去性能优化节与三张开发侧数据表，README 用户版不再出现断言数 / 锚点数 / 加速倍数等开发证据，逐条删改对照见 reports/fix-r1-changelog.md 2.5）：

1. **新功能**：计划批准卡显示阶段-工位-依赖树与每工位一句话职责；子代理 10 分钟无回执自动提醒进主模型上下文（先看存活迹象防误报）；进度胶囊旁红色「N 报错」角标；面板以进度按钮为锚点居中向两侧伸展；深度思考档新增推理等级下钻；变异测试四路并发与断点续跑（跨夜实测）；提交前自动检查变更日志。
2. **改进**：协作纪律新增 9 条（既有 40 条只增不删）；叫停说明改暂停与终止两态；test:all 20→28 个套件与测试总文档 TEST-PLAN.md；变异闸并行跑法文档；计划书「为什么」优先；组织结构派发负责人制。
3. **性能优化**：测试网 6136→6163 条（0 失败）；137 锚全量闸单跑外推约 3.85 小时 → 四路并发 62 分 42 秒（加速 3.69 倍）；面板 978.4px→420px 封顶、554.4px→min(320px, 50vh)。
4. **错误修复**：面板长文本撑爆与名称挤没、报错无提示、监听器泄漏、淘汰误杀刚更新会话、档位绑定不校验与脏记录、暂停过早宣布、并发误判降级、单行计划书丢工位、长任务无回执 131 分钟才发现、插件提示与纪律口径矛盾。

**测试数字**：test.mjs 1752/0；test:all 28 套件两轮 rc0、27 个汇总行全 0 失败；汇总行 check 合计 6163 通过 / 0 失败（A 批 6136）；静态 assert. 1806 行（A 批 1756）；gap 6 套件 537 check；test-client 1554/0、test-badge-client 520/0（W11 增量）；test-integration 477/0；锚点校验 137/137。**锚号变化 44 → 137**（1.1.1 基线 44；本版 A 批 117 → 127、B 批 127 → 137）；全量变异闸 137/137 被抓、0 未生效 / 0 环境失败 / 0 未抓到、还原复跑全绿、重试 0 次，四路并发两段墙钟 62 分 42 秒（加速 3.69 倍）。

**路由对账**：本版各批实现工位计划档均为 deepseek-flash·effort=max 显式三件套，逐批对账见下方各节；R1 为派发子代理实例，无「本次派发模型档」回执行可核，如实标注未核；F 终审为 glm-5.3-flashx 显式三件套。

**部署状态**：本条目只改 README.md / update.md / reports/（文档面，无 lib/ 与 client.js 改动 → 无部署动作）；1.2.0 发版提交由 lead 执行，提交后按 AGENTS 纪律同步 ~/.dsh/plugins/dsh-subagent-dispatch-control 并重启宿主生效。

---

## 1.1.4-dev 追加（W11 报错角标，未发版）— 2026-12-09

**版本档位**：1.1.4-dev（未发版；随 1.2.0 统一发）。

**提交 hash**：随本批提交回填。

**内容**：用户截图实证——子代理报错后展开行正确显示红 ✕「（报错）」，但收起态进度胶囊旁无任何显示（顶部 0/1·0%）。根因（lead 源码定位）：agentProgressOf 统计中报错 agent 四个集合（completed/running/paused/orphan）都不进（有 errorAt 非孤儿形态）→ 整个漏统计；收起态只有 运行中/已暂停/已停止 三种角标。修法：agentProgressOf 新增 errorIds/error（判据与行渲染 agentRowStateOf :8566 逐字同源 `ledger.status==='error' && (endedAt!=null || errorAt!=null)`，命中即 continue 不进任何既有集合）；CSS 新增 `.tp-error:not(.tp-row)`（danger 红 #e5484d 与行内 ✕ 同色系）；收起态第四角标「N 报错」（title「报错的子代理数」，与三种既有角标可并存互不吞）；aria-label 追加「，N 报错」。**percent 口径不变：报错不计入 completed 分子**（报错 ≠ 完成，不虚增百分比）。test-client 追加 §35 十四条断言（含四角标并存、errorAt-only、保守不误报）；test-badge-client §9 护栏五条（判据串恰 2 处钉同源）。

**测试**：test-client 1554 通过 / 0 失败（1540+14）；test-badge-client 520 通过 / 0 失败（515+5）；零回归抽跑 test.mjs 1752/0、test-agent-error 46/0；锚点校验 137 全过 0 失败。锚候选 W11-A/W11-B 影子副本实测修坏必红（真文件零污染），待入组。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

**部署状态**：本批仅改 client.js → 随本提交部署；宿主重启后生效（红色「N 报错」角标观感待用户确认）。

**遗留**（报告第五节）：理论缺口——摘要报 running 而同 id 台账已 error 的极端时序下 errorIds 不收（真实场景 isRunning=false 已覆盖，前移判据会改 running 语义，留裁决）；展开态 head 无第四角标（角标现只在收起态 trigger）。

---

## 1.1.4-dev 追加（W10 面板以触发器为锚点居中，未发版）— 2026-12-09

**版本档位**：1.1.4-dev（未发版；随 1.2.0 统一发）。

**提交 hash**：随本批提交回填。

**内容**：用户第三轮定位裁决（覆盖 W9 视口居中）——「居中按进度（触发器）为锚点；超越内容时向两边拉伸，不要单边」。主规则改 `top:calc(anchor(bottom) + 8px); left:12px; right:12px; justify-self:anchor-center; bottom:auto`：`justify-self:anchor-center` 使菜单**中心精确对齐触发器中心**（偏差 0），`width:max-content` 保持内容少时窄、多时**两侧均衡伸展**（封顶 420 不变）；`left/right:12px` 为视口夹取安全带（inset-modified containing block），触发器被宿主皮肤顶出右缘 57px 时菜单自动平移回带内（右缘=视口右缘-12px）。删除 W9 的 `transform:translateX(-50%)`（避免双重偏移）；候选取舍：静态偏移 left:calc(anchor(center)-210px) 窄内容偏 53.2-90px 弃用、anchor(center)+translate 无法配 @position-try 夹取（实测左缘 -144.8px 出屏）弃用、position-area:center 抢垂直 top 弃用。回退两条（老宿主无 anchor → 视口居中；无 justify-self:anchor-center → 视口居中保底）均补 right:auto；`#tp-menu-body` 定位不并入 id 规则（保住 @supports 回退特异性）。

**测试**：test-client 1540 通过 / 0 失败（1538+2，W9 视口居中断言改锚点居中语义，menuRule 防假绿模式）；test-badge-client 515 通过 / 0 失败（514+1，w10MenuRule 护栏 + 中间世代回退断言）；test.mjs 1752/0 不变；锚点校验 137 全过 0 失败。隔离页真实 Chromium 158 三项实测：窄内容（313.6/240 宽）中心偏差 0、宽内容两侧各 210、右溢 57px 场景菜单完整在视口内（32/32 项检查 true）。锚候选 W10-A/W10-B 已定向复验真红，待入组。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

**部署状态**：本批仅改 client.js → 随本提交部署；宿主重启后生效（活体观感待用户确认）。

**遗留**：极窄视口（<264px）min-width 240 与安全带的预存在边界、垂直向底部溢出（W8 遗留）均记录未修；W9/W10 锚候选（W9-A/B、W10-A/B 共 4 条）待下轮统一入组。

---

## 1.1.4-dev 追加（W9 面板展开位置居中，未发版）— 2026-12-09

**版本档位**：1.1.4-dev（未发版；随 1.2.0 统一发）。

**提交 hash**：随本批提交回填。

**内容**：用户裁决「展开时直接居中（图二红框样式）」——反驳保留锚定右缘的三点理由（反正挡内容 / 点击外部即收起 / 偏好居中）。`.tp-menu` 主规则 `right:anchor(right)` 改 `left:50%;transform:translateX(-50%)`（垂直保持 anchor(bottom)+8px）；老宿主回退 `top:56px;right:16px` 同步改居中；`#tp-menu-body` 不含定位属性未动。**附带收益**：菜单不再跟随触发器右缘，W4 遗留的「菜单右溢出 57px」自动消除（触发器自身右溢出仍属宿主皮肤、未修）。隔离页实测：菜单中心偏差 0.2px、菜单右缘 723（旧跟到 1083）、封顶 420/285.2 与纵向滚动不变；触发器位置移动不影响菜单居中（位置无关性验证）。断言防假绿教训：首版全文正则会被 @supports 回退里的同款 left:50% 假绿，改为只取第一条 .tp-menu 规则体（test-client 复用 menuRule / badge 新增 w9MenuRule）。

**测试**：test-client 1538 通过 / 0 失败（1536+2：居中断言 + 反 anchor(right) 断言，替换 1 条旧定位断言）；test-badge-client 514 通过 / 0 失败（513+1 合并包护栏）；`node test/test-mutation.mjs --check-anchors` 137 锚全部通过、0 失败（既有锚零影响）。锚候选 W9-A/W9-B 已定向复验真红（主规则居中 / 老宿主回退），待 lead 入组。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

**部署状态**：本批仅改 client.js → 随本提交部署；宿主重启后生效。

---

## 1.1.4-dev 追加（B 类增强：纪律与机制 + W8 面板修复二，未发版）— 2026-12-09

**版本档位**：1.1.4-dev（未发版；package.json 版本号不变，A+B 全修好后统一发版 1.2.0）。

**日期**：2026-12-09（Asia/Shanghai）。

**提交 hash**：随本批提交回填。

**批次内容**（B1-B5 + W8 + R/V/F，TEST-DOC 收官遗留的 B 类全修 + 用户面板三轮反馈）：

1. **B1**：AGENTS.md 四纪律落地（暂停落定确认、禁复用与审计独立、计划书「为什么」优先、子代理中途自评上报）+ B3 组织结构派发条目（owner 责任制 / 拆分三判据 / worker 无 spawn 上报路径），9 条 32 行只增不删；K6 两态统一——lib/tools.mjs send_interrupt description 旧「结掉共享任务」单态改两态（暂停=in_progress / 终止=complete），与 AGENTS §四逐字对齐。
2. **B2**：卡死看门狗升级——「子代理 X 已 N 分钟无回执」注入模型上下文（stuck.mjs 检测 → 父会话队列 ≤8 → notice.mjs 既有监听器消费，零新增监听器）；存活信号两态判死（有活动迹象不判死 / 无活动疑似已死 / 活动源不可读按无活动处理并标注），阈值 10 分钟可配、节流 30 分钟；V 工位与 v-gate 两条误报实证写进注释。
3. **B3**：组织结构派发协议建议稿（reports/fix-b3-org.md 342 行，owner 责任制 / 拆分判据 / 结构化上报模板 / 与现有机制分工对照），B1 引用其 §4.6 落字 AGENTS.md。
4. **B4**：变异闸并行跑法文档化——test-mutation.mjs 头注释 +13 行纯注释（代码 sha 未变）+ docs/MUTATION-PARALLEL.md 303 行（四路完整命令 / 验收口径 / 不适用场景，PowerShell 5.1 演练通过）。
5. **B8/W8**：面板修复二（用户三轮截图反馈）——横向滚动条消除 + 子代理名称恢复（同源单因：flex 挤压 + 1.4px 溢出）；**模型档行内小字整个删除**（用户裁决「模型不写了删除吧」）；恢复 1.1.1 两行结构（主行名称+右侧 metrics / 副行工位名·模式）；高度收紧 min(320px,50vh)（纵向滚动为主，不一次性铺满）；长文本换行保持；**滚动条配色统一**（#tp-menu-body ID 规则：去上下箭头按钮、thumb 中性灰 rgba(128,128,128,.35)、track 透明，压过宿主皮肤）。
6. **B5**：锚收口 127 → 137（新增 M128-M137 十条：B1×3 两态文案守卫、B2×3 看门狗守卫、W8×4 面板守卫；M44/M125 原地重写——find 串随删档/改高度失效，语义延续）。
7. **lead 白名单仲裁**（2 处单行）：AGENTS §七看门狗口径行（B2 落地后同步）；§二/§九「113 锚」→ 137 口径（本收尾）。

**测试**：test.mjs 1752/0；R(B 批) test:all 28 套件两轮 rc0（33.3s/32.7s），27 汇总行全 0 失败；双口径（沿 A 批纪律分列）：汇总行 check 合计 **6163**（A 批 6136 + 27：integration 477 / client 1536 / badge-client 513）、静态 `assert.` 合计 **1806**（A 批 1756 + 50）；gap 6 套件 537 check = 64/71/125/44/52/181，独立进程 8/8 rc0。V(B 批)：**四路分区并发全量 137 锚**（p1=M1-34/p2=M35-68/p3=M69-102/p4=M103-137，各 rc0，并集不重叠恰为 1..137）——**137/137 被抓、0 未生效/环境失败/未抓到、还原复跑全绿、污染检查 93✓/0✗、重试 0 次**；含跨夜用户暂停 + `--resume` 断点续跑实战（66 锚保留 + 71 锚补跑，已跑锚零重跑）；墙钟合计 **62 分 42 秒**、137 锚 13876 秒、加速 **3.69 倍**；跑前后 `--check-anchors` 均 **137/137**。F 独立终审（glm-5.3-flashx 显式三件套）：修法证据 12 处复核 0 实质缺陷、复跑 4 套件与基线逐位一致、新锚 10 条 find 全命中代码行、写域越界 0 项，**GO**。

**锚号变化**：127 → 137（M128-M137 入组 + M44/M125 原地重写；来源逐锚见 reports/mutation-gate-b.md 6.3）。

**路由对账**：B1-B5/R/V 均为 `magpie/auto/deepseek-flash · effort=max` 显式三件套，一致；F 为 `magpie/auto/glm-5.3-flashx · effort=max` 显式三件套（回执一致）。

**部署状态**：本批改 AGENTS.md、lib/{tools,stuck,notice}.mjs、client.js、scripts（无）→ 部署至 ~/.dsh/plugins/dsh-subagent-dispatch-control；**宿主重启后生效**，面板六项修复需重启后用户活体验证（隔离复测页已验证布局与配色，不覆盖宿主皮肤真实数据）。

**遗留**（详见 reports/final-review-b.md 五）：

- lib/dispatch-gate.mjs:752 中断提示仍单态（B1 写域外，下一批顺带）；lib/index.js 装配注释与 test-main-2 §43 头注释旧口径同。
- docs/PACKAGE-README.md 36 锚、FLOW-COVERAGE 36/36 历史快照漂移（文档批顺带）。
- TEST-PLAN.md / coverage 片段 B 批数字回填（D 类文档同步批）。
- 面板活体验证依赖部署 + 宿主重启（用户操作）；触发器右溢出 57px 宿主皮肤布局问题未修。
- B3 残留：worker spawn 能力、任务板 parent 字段、子任务立项阈值、模板单一源（是否移 docs/）待裁决。
- 发版 1.2.0：A+B 全修好 + 用户活体验证通过后统一执行。

---

## 1.1.4-dev 追加（A 类修复：缺陷 / 工具 / UI，未发版）— 2026-12-08

**版本档位**：1.1.4-dev（未发版；package.json 版本号不变，待 B 类批后统一发版）。

**日期**：2026-12-08（Asia/Shanghai）。

**提交 hash**：随本批提交回填。

**批次内容**（W1-W7 七路修复 + R/V/D/F 四段验收，TEST-DOC 批次收官遗留的 A 类全修）：

1. **W1**（O-G1-01）：`lib/gate-state.mjs` 补默认 `NOOP_LEDGER`（getEpochDiskState→null、append 系列→false 的「磁盘层不可用」既有降级语义）+ JSDoc；生产路径（gate.mjs 恒注入）行为逐字等价。
2. **W2**（B-I2-01，用户裁决 LRU）：`lib/tier-config.mjs` 与 `lib/tier-state.mjs` 的 512 容量写入口改「先删再设」——更新已存在键刷新最近使用序，容量与淘汰口径不变。
3. **W3**：`lib/notice.mjs` B1（installResultDiagnostics 返回 disposer）+ B6（SPAWN_ROUTE_SOURCES 纳入 confirmed-tier）；`lib/badge-sync.mjs` B2（syncTierBinding 校验 tier∈deep/standard/cheap）+ B3（readTierBindings 脏 entry→undefined）；G5b-N09-2/N09-4 用例同步新语义。
4. **W4**（面板）：`client.js` 新增 `#tp-menu-body` 封顶规则（ID 特异性 1,0,0 压过宿主皮肤 dsh-claude-style 的 0,3,1，无 !important）+ `.tp-text` 改 `overflow-wrap:anywhere;white-space:normal`（去 nowrap/省略号）；P3-10 注释 160→173。根因经活体诊断：宿主皮肤 `calc(--dsh-claude-page-width - 48px)` 覆盖了 `.tp-menu` 原封顶（computed 978.4px/554.4px 实证），非注入丢弃。
5. **W5**（D7/D8）：package.json `test:all` 20→28（补 command-dispatch/harness/6 gap）；scripts/test-counts.mjs SUITES 21→28 + 零断言套件特判（仅 rc0 且无汇总行记 0/0/0，解析失败仍判异常）；TEST-PLAN 三处混合节注记 + 并发 352 口径；lead 授权跨写域改 gap-client 9 条硬编码期望。
6. **W6**（工具）：test-mutation.mjs 加 `--results-file=<jsonl>`（每锚 appendFileSync 落盘，含 anchorHash/suitesHash/runId）+ `--resume`（跳过可信完成锚；五类漂移校验拒绝 rc=2；撕裂行容忍重跑该锚）+ `--from/--to` 区间 + `--help`；SUITES 21→27（+6 gap，不含 harness）；计划任务电源参数文档化。
7. **W7**（B1 闭环）：`lib/index.js` 接住 installResultDiagnostics 的 disposer 并并入既有 ctx.effect 闭包（effect 计数 6/9/5 与标签逐字不变，catch 分支同时回收两个 disposer）。

**测试**：test.mjs 1752/0；test:all 28 套件两轮 rc0 / 0 失败（R 实测）；gap 6 套件 537 通过 / 0 失败（64/71/125/44/52/181 check 口径，静态 274）。**双口径**（本批起分列、严禁相加；上一批「gap 616」为口径混用，本条目即勘误——静态断言 144 混入五个 check 数，既非 check 合计 537 亦非静态合计 274，结论不受影响）：汇总行 check 数 28 套件合计 **6136**；静态 `assert.` 行数合计 **1756**。V：锚 **117 → 127**（M118 gate-state / M119-M120 LRU / M121-M124 B1·B6·B2·B3 / M125-M126 面板 / M127 index.js 接线），SUITES 27，**四路并发分区全量**（p1=M1-32/p2=M33-64/p3=M65-96/p4=M97-127，各 rc0，并集不重叠恰为 1..127）——**127/127 被抓、0 未生效/环境失败/未抓到、还原复跑全绿、污染检查全过、重试留痕 3 次**（M65/M106/M127 均环境性性能断言重试全绿）；墙钟 **51 分 56 秒**（单跑外推 2.7 小时，加速约 3 倍）；`--check-anchors` **127/127**。F 独立终审（glm-5.3-flashx）：修法证据复核 15 处、复跑全绿、新锚抽查 8 个无假锚、写域越界 0，**GO**。

**锚号变化**：117 → 127（M118-M127，来源逐锚见 reports/mutation-gate.md §六）。

**路由对账**：W1-W7/R/V/D 均为 `magpie/auto/deepseek-flash · effort=max` 显式三件套，一致；F 为 `magpie/auto/glm-5.3-flashx · effort=max` 显式三件套（回执与计划档一致）。

**部署状态**：本批改 lib/ 与 client.js → 部署至 ~/.dsh/plugins/dsh-subagent-dispatch-control（sha 核对）；**宿主重启后生效**，面板修复（封顶+换行）需重启后活体验证（触发器右溢出 57px 为宿主皮肤布局问题，未修，待用户反馈）。

**遗留**（详见 reports/final-review-a.md 五）：

- P3 观察项：`lib/notice.mjs` 孤儿检测三张表仍 FIFO（W4-25 历史决策自洽），与 W2 LRU 方向并存，是否统一待裁决。
- W4 记录：宿主皮肤使触发器右边缘超出视口 1026（菜单右溢出约 57px），非本插件改动，未修。
- B 类（纪律与机制增强：AGENTS.md 四条纪律、卡死存活信号进模型上下文、worker spawn、worktree 并行、变异闸并行化沉淀）为下一批。
- 面板活体验证依赖部署 + 宿主重启（用户操作）。

---

## 1.1.4-dev 追加（TEST-DOC 测试文档化与缺口补全，未发版）— 2026-12-08

**版本档位**：1.1.4-dev（未发版；package.json 仍 1.1.1）。

**日期**：2026-12-08（Asia/Shanghai）。

**提交 hash**：随本批提交回填。

**批次内容**（六阶段；本批**不改 lib/ 与 client.js**，无插件代码改动）：

1. 盘点 I1-I6：29 个 `lib/*.mjs` + `lib/index.js` + `client.js` + `scripts/pre-commit.mjs` + `scripts/test-counts.mjs` + `test/support.mjs` 全覆盖（`locale/*.json` 间接覆盖注明），登记 **122 项缺口**（闸族 10 / 档位路由 23 / 工作流命令 24 / 运行时台账 18 / 通知徽标 14 / 客户端脚本 33）。
2. 补缺口 G1-G6：新建 6 个独立可跑 gap 套件 `test/test-gap-{gates,tier,workflow,runtime,notice,client}.mjs`（**616 新断言**），各域既有套件零回归。
3. R 全量回归：28 次运行（`test:all` 20 命令 + 显式补跑 `test-command-dispatch` / `test-harness` + 6 个 gap 套件）三方对账，差异清单 D1-D8。
4. V 变异闸：M114-M117 入组（锚 113 → 117）+ 全量闸验收（口径见「遗留」）。
5. M 总文档：`test/TEST-PLAN.md`（729 行，十章）+ `reports/testdoc-merge.md`（169 行）。
6. F 独立终审：`reports/final-review-testdoc.md`，**GO**。

`test/` 全部 gitignored：TEST-PLAN.md、gap 套件、coverage 片段仅本机开发态，不入库。

**测试**：R 28 次运行全 rc0、0 失败；归一总断言 **6456 通过 / 0 失败**（test:all 自报 5497 + command-dispatch 95 + gap 519，口径归一后 6456）；gap 套件 616（58/64/125/44/144/181）逐项一致；V 分批聚合 **6/6 批各自 rc0**，汇总 117/117 被抓、0 未生效 / 0 环境失败 / 0 未抓到、117/117 锚「lib 指纹与初始一致 + 还原复跑全绿」、每批污染检查全通过、重试留痕 3 次（M37 / M38 / M54，均第一次红或崩 → 重试全绿）；`node test/test-mutation.mjs --check-anchors` **117/117**；F 独立复核（亲跑 28 次运行 + 20 个模块矩阵抽查 + 写域越界 0 项）GO。

**锚号变化**：113 → 117（M114-M117：F8 围栏跳过分支 / 契约双表示引导；F9 摘要捕获 / 树渲染）。

**路由对账**：I/G/R/V/M 实现工位 = `magpie/auto/deepseek-flash · effort=max` 显式三件套，一致。F 终审用 `subagent_glm`：回执实际档 `magpie/qoder-cn/mmodel_latest · effort=max`（继承主代理，界面选择 deepseek-flash 未生效），与计划 glm 档不一致；插件读不到该实例 agentOptions，实际模型未能确证，已向用户披露并按用户「默认即可」放行。

**部署状态**：无 lib/ 与 client.js 改动 → 无部署；宿主未重启。

**遗留**：

- V 验收口径由「单进程全量 rc0」改为「分批聚合」（lead 仲裁 + 用户同意）：四次环境性终止——run7 停 21/117（机制未定，与 GPU RTD3 事件相隔 100 秒未证因果）、run8 停 6/117（宿主重启回收）、run9 停 57/117（合盖进入新型待机 + 任务计划程序默认电源策略）、run10 停 28/117（用户误关可见 cmd 窗口致 `^C` / 0xC000013A）。
- D7：`package.json` 的 `test:all` 缺 `test-command-dispatch` 与 `test-harness`（只记录，未改）。
- D8：6 个 gap 套件未登记 `scripts/test-counts.mjs` 的 SUITES 与 `package.json` 的 `test:all`（只记录，未改）。
- F 记录级 6 条：节级归因 3 处混合节口径偏差（completion [39] 记 29 实测 27、stuck [43] 记 132 实测 137、tools [60] 记 57 实测 59）、并发 352 来源清单含 X11/X15 但求和不含、integration / functional 若干语义子集未逐条机械核验、D7 / D8、update.md 回填、mutation-gate.md 头部状态行时序歧义（已补指针）。
- 疑似缺陷只记录未修：O-G1-01（`createGateState` 未注入 ledger 时探针 TypeError）、B-I2-01（tier-config / tier-state 512 FIFO P3）、通知族 B1 / B6、badge B2 / B3、P3-10（`client.js:34` 注释 160 键 vs 实测 173）。

---

## 1.1.4-dev 追加（F9 树节点职责摘要）— 2026-12-08

**提交**：随本批提交回填。

**内容**：用户提议「树看不出每个工位干什么，要像任务板 subject 一样」→ 工位行支持可选一句话职责摘要（闭括号后、依赖子句前；可含 task id）；解析器 node 新增可选 summary 字段（无摘要键缺席；不参与路数/依赖计算）；树渲染在模型档后、依赖前显示摘要（无摘要逐字不变）；契约句加摘要示例（413→494 码点，固定段 655，余量 1345）。§18 追加 31 条 + dispatch §10 追加 10 条。

**测试**：plan-gate 475/0（444+31）、command-dispatch 95/0（85+10）、integration 464/0、test.mjs 1752/0、锚 113/113；带摘要双表示实测 summaries 捕获正确、树渲染同源。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

**遗留**：F8+F9 共四锚候选（M114-M117）待入组；全量闸随入组批次跑；摘要含「依赖/；/→」按既有子句判据切分（契约句只引导一句话）；无括号工位项不捕获摘要（fail-closed）。

---

## 1.1.4-dev 追加（F8 计划书 markdown 双表示树）— 2026-12-07

**提交**：随本批提交回填。

**内容**：用户实证「嵌套列表渲染成圆点不是树」→ 契约句改双表示：「计划结构」段 = Markdown 嵌套列表（机读，授权推断沿用）+ 紧跟 ``` 围栏代码块内 ├─ └─ 缩进树（人读，等宽原样显示，与 formatPlanWorkflowTree 输出同构）。解析器加围栏状态机（块内跳过不产节点；未闭合 fail-closed 警告）；契约句 413 码点（种子固定段 574，余量 1426）。§17 追加 25 条断言；M41/M53/M96/M103 禁改区与既有骨架子串全部保留。

**测试**：plan-gate 444/0（419+25）、command-dispatch 85/0、integration 464/0、test.mjs 1752/0、锚 113/113；双表示实测 nodes=3/edges=2/warnings=0，插件渲染树与块内树逐字相同。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

**遗留**：两锚候选（围栏跳过分支/契约句双表示引导）待入组 M114-M115；~~~ 围栏不认（契约句只引导 ```）；全量闸本批未重跑（纯增量 + 锚校验全绿，随下批入组时一起跑）。

---

## 1.1.4-dev 追加（F7b 错误不降级纪律）— 2026-12-07

**提交**：随本批提交回填。

**内容**：AGENTS.md 三节两处（39→40 条）——①写域冲突条款改写：「拆不开改串行或由主模型仲裁」→「拆不开报用户裁决（写明冲突点与候选方案），不得自行改串行」；②新增「错误不降级」纪律：已获并发授权后遇任何错误（闸误判/授权解析失败/工具故障/工位失败）第一动作如实报用户并给候选处置，不得未经用户确认把并发降级为串行；评分器效率结论属事前分析不受此限（用户仍可否决）。依据：2026-12-07 并发卡三次误判串行，lead 未经确认自行改串行执行（用户裁决纠偏）。

**测试**：纯文档改动；锚 113/113 复跑零回归；恰 2 hunk（7+/2-），既有条目除目标半句外逐字节零改动（三法核验）。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

---

## 1.1.4-dev 追加（F7a 阻塞式工具前置声明纪律）— 2026-12-07

**提交**：随本批提交回填。

**内容**：AGENTS.md 三节补「阻塞式工具前置声明」1 条 bullet（38→39 条）。依据：2026-12-07 lead 调 ask_user_question 阻塞 2 小时 25 分未退出未声明（用户截图质问）。源码定性：插件闸 90 秒提问超时（facts-store.mjs ASK_TIMEOUT_MS）只覆盖 suggest_concurrency 与确认链；宿主 ask_user_question 属 legacy 阻塞 schema（无 timeout 字段，等待本无限期——timed 模式的 120 秒 pending 语义本机不生效）。纪律：调用前先发普通消息声明；能等答案的优先普通消息提问并结束本轮；仅必须当场拿到答案才用阻塞工具。

**测试**：纯文档改动；锚 113/113、test.mjs 1752/0 复跑零回归；既有 38 条零改动（逐字节核验）。

**路由对账**：deepseek-flash·effort=max 显式三件套，一致。

**宿主报修**：ask_user_question legacy 阻塞 schema 无超时退出与 pending 语义（建议文本见 reports/fix-f7a-blocking-tool.md 2.8，待用户提交 DSH 官方）。

---

## 1.1.4-dev（F1-F6 修复 + 收尾批次，未发版）— 2026-12-07

**版本档位**：1.1.4-dev（对应版本徽标档位；未发版，package.json 仍为 1.1.1，发版另批）。

**日期**：2026-12-07（Asia/Shanghai）。

**提交 hash**：`e1e75b4`（已推送 fd2f530..e1e75b4；本条目随该提交入库，hash 由 lead 在提交后回填）。

**批次内容**（八类，一句话一条）：

1. 文档规则矩阵：AGENTS.md 46 条收敛为 38 条（46 条基线逐条核对 0 不一致；增补 6 条 + 2 条阻塞纪律），docs/CONFORMANCE.md 六硬约束按名称分节。
2. N1-N5 五项缺陷修复：树 effort 误标 / 单行计划书丢节点 / check 三行矛盾 / 回执模型档行转义 / 两件套与三件套统一；用户原文 golden 逐字通过。
3. 计划结构改 Markdown 嵌套列表：树进计划书本体（宿主原生渲染），括号只写模型档（provider/model·effort=xx）纪律句钉死；「依赖 阶段N 全部」展开。
4. 解析器接线：单行切分 + 括号三段式归位 + effort 单列归一 + 多目标依赖；契约句「依赖表」改「依赖树」。
5. 列表区终止判据：四类终止（空行 / 散文行 / 旧写法行 / 缩进回退）；完整计划书假工位 nodes=8/edges=12 → 3/2；M79 假锚恢复为代码行。
6. 授权链三处：结构推断（DAG 源节点数、lanesSource=structure 如实标注、不冒充用户明示）+ 中文数字识别；阶段序号护栏；源节点计数消除链式虚高。
7. 仓库脚本：scripts/pre-commit.mjs 变更日志机检（非插件改动面；三场景 + 附加场景自测，A1/A1b 两轮独立复现）。
8. 锚入组：M88-M113 共 26 锚入组、1 条假锚拒入（find 命中 0），锚数 87 → 113。

**测试数字**（终态实测，全部 0 失败）：test-plan-gate 419 通过 / 0 失败；test-command-dispatch 85 通过 / 0 失败；test-integration 464 通过 / 0 失败；test.mjs 1752 通过 / 0 失败；test-tier-command 93 通过 / 0 失败；test-badge-client 505 通过 / 0 失败；锚校验 113/113；全量变异闸 113/113（退出码 0、44 分 09 秒、单次跑完未分段）；还原核验 58 文件 sha256 与运行前一致。

**锚号变化**：87 → 113（收尾-2 入组 M88-M113 共 26 锚、1 条假锚拒入；--check-anchors 113/113；全量变异闸 113/113 + rc=0）。

**路由对账**：本批修复层 9 路 + 收尾层 4 路 + 审计层 4 路共 17 路，计划档均为 provider=magpie / model=auto/deepseek-flash / reasoning_effort=max 显式三件套，实际档与计划一致（单路派发无回执模型档行可核的工位如实标注未核）；R 汇总工位计划档 glm-5.3（终审纪律档），实际 magpie/auto/glm-5.3-flash、effort 未传（subagent_glm 实例固化），一致；备注：派发回执显示父路由 minimax-m4 属插件读不到实例 agentOptions 的已知显示局限（P1-3），非本批路由偏离。

**部署状态**：15 文件已同步 ~/.dsh/plugins（sha 全 MATCH，备份 .bak-1.1.4-20261207-1928，语法检查全 OK）；宿主重启后生效（本批提交后按 AG-43 同步 ~/.dsh/plugins/dsh-subagent-dispatch-control，宿主重启生效；提交前不部署）。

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

# reports/final-review-i7.md — Issue#7 批次终审报告（独立复核 + 锚并入 87 + 全量闸 + 修4 对账）

终审工位：i7-final-review（任务板 task-12）。日期：2026-12-06。
模型档：glm 档（终审纪律档，subagent_glm 派发）；effort 未显式传参（默认，见 4.1）。
纪律：本报告全部数字为终审工位亲自复跑所得，不采信任何口头汇报；六份报告（reports/i7-w1~w6.md）逐份读毕，关键断言点均对源码逐字核过。写域仅 test/test-mutation.mjs 与本报告；lib/、client.js、其它测试文件一字未动。

## 一、结论

Issue#7 六工位批次（W1 tier 透出 effort、W2 check 报告 effort 三态 + tier 对账、W3 plan-gate 模型档缺失软提示、W4 deepEffort UI 接线、W5 缩进树回执 + 解析健壮性、W6 「手动指定」文案 + 三件套提示）**通过终审**：

- 六大主套件独立复跑全绿，数字与 lead 合并态完全一致：test-tier-command 93/0、test-integration 453/0、test-plan-gate 232/0、test-command-dispatch 60/0、test-badge-client 505/0、test.mjs 1752/0，全部退出码 0。
- 另抽 4 套件复跑全绿（exit 0）：test-client 1523/0、test-badge-integration（86 项断言输出全对勾）、test-functional 21/0、test-contract（34 条契约断言输出全对勾）。
- 并入前既有锚 --check-anchors 61/61（rc=0，含 M49 串已同步）；并入 26 个新锚（M62-M87）后 87/87（rc=0）。
- M55 退役处置完成并实测验证：--only=M55 抓取面恰为 test-plan-gate §5gT.6/§5gT.8/§5gT.9，与改写后 expect 逐字相符；回执侧旧红点（§6.6）确认不再出现（回执已切缩进树，§6.6c 保持绿属预期）。
- 定点红抽验 6 锚（M55、M62、M66、M73、M79、M84）：各 1/1 真红、rc=0，覆盖六个来源与两种红形态（断言红 + M73 进程崩溃红）。
- 全量变异闸 87 锚：抓取率 **87/87**（0 漏网、0 未生效）；全量单跑 rc=2 为三处还原复跑瞬时未全绿（M4/M17/M36 老锚，定点复验均全绿 + rc=0，判环境抖动），如实记录见 2.4。
- 六份报告复核一致（落点、断言区块均对源码核过）；两处 find 串与报告记录有出入，已按实际 grep 结果入组并记录偏差（见 5.2）；一处报告遗留事项已被 lead 仲裁改动覆盖（W6 术语统一，见 5.2 第 4 条），属预期。
- 修4 对账清单：六路计划档 deepseek-flash、实际档 deepseek-flash 显式，与 lead 回执对账一致；effort 均为默认（未指定）如实记录——这正是 W6 所修陷阱，W6 已落地三件套提示与防坑句。详见 4.1。

## 二、证据

### 2.1 测试矩阵（终审独立复跑，全部 rc=0）

| 套件 | 终审实跑结果 | 备注 |
| --- | --- | --- |
| test-tier-command.mjs | 93 通过，0 失败 | 与任务书期望一致（W1：82 + §9 十一条） |
| test-integration.mjs | 453 通过，0 失败 | 与任务书期望一致（W2 445 + W6 §26.22 八条） |
| test-plan-gate.mjs | 232 通过，0 失败 | 与任务书期望一致（182 + W3 §9 25 条 + W5 §10 25 条） |
| test-command-dispatch.mjs | 60 通过，0 失败 | 与任务书期望一致（53 + W5 七条，§6 系列改树断言） |
| test-badge-client.mjs | 505 通过，0 失败 | 与任务书期望一致（474 + W4 §[19] 三十一条） |
| test.mjs | 1752 通过，0 失败 | 与任务书期望一致 |
| test-mutation.mjs --check-anchors（并入前） | 61/61 通过 | 含 M49（W3 在途期曾 60/61，合并态已收敛） |
| test-client.mjs（抽验） | 1523 通过，0 失败 | exit 0 |
| test-badge-integration.mjs（抽验） | exit 0 | 逐项对勾输出，无「结果」汇总行格式 |
| test-functional.mjs（抽验） | 21 通过，0 失败 | exit 0 |
| test-contract.mjs（抽验） | exit 0 | 逐项对勾输出，无「结果」汇总行格式 |

日志：/tmp/i7-rerun.log（逐套件 exit 码留档）。

### 2.2 六报告抽点对源码（每份报告抽关键断言点核验，全部一致）

1. **W1（i7-w1.md）**：报告称 combinedOf 拼接 effort、新增 bindTargetOf、示例改用 bindTargetOf。
   源码核验：lib/command.mjs:180-181 `combinedOf = (route) => route.provider + '/' + route.model + (typeof route?.effort === 'string' && route.effort !== '' ? ' · effort=' + route.effort : '')`；:188 `bindTargetOf = (route) => route.provider + '/' + route.model`；:208 「可直接指定」示例 `bindTargetOf(routes[0])`。与报告逐字一致。测试侧 test-tier-command.mjs §9.x 计 11 处，与「新增 §9 十一条」相符；--only=M62 实测红含 §8.8/§9.1/§9.4/§9.5/§9.9，与 W1 实测记录相符。
2. **W2（i7-w2.md）**：报告称新增 dispatchEffortStateOf / tierReconcileLineOf 两纯函数并在 buildReport 插三处。
   源码核验：lib/tools.mjs:710 dispatchEffortStateOf、:712 `return '默认（未指定，模型默认强度）'`、:735 tierReconcileLineOf、:800 三态行装配、:807 tier 对账装配。与报告一致。测试侧 test-integration.mjs §26.21 区块在（--only=M66 实测红恰为 §26.21c/d/f/g，与 W2 实测记录相符）。
3. **W3（i7-w3.md）**：报告称新增导出 PLAN_MODEL_TIER_NOTICE（:342）与 isModelTierMissing（:356）、批准分支 attach（:451）。
   源码核验：lib/plan-gate.mjs:342 常量逐字含「提示：计划正文含多路派发但未写明模型档…」；:356 纯函数；:451 `if (isModelTierMissing(planText)) approval.modelTierNotice = PLAN_MODEL_TIER_NOTICE`。与报告逐字一致。
4. **W4（i7-w4.md）**：报告称新增 'deepEfforts' 视图、buildDeepEffortRows、外壳 onSelectDeepEffort 接线、writeDeepEffort 写通道。
   源码核验：client.js:515/557 文案 key menu.deep.effort.back.hint（zh/en）；:2718 外壳接线 `onSelectDeepEffort: (effort) => stores.writeDeepEffort(sessionId, effort)`；:2947-2949 下钻行渲染条件；:3009 buildDeepEffortRows；:3392 deepEfforts 视图分派分支。与报告一致。测试侧 test-badge-client.mjs [19] 区块在（--only=M73 实测进程崩溃红、--only=M76 实测红含 ③/⑥ 断言，与 W4 实测记录相符）。
5. **W5（i7-w5.md）**：报告称两遍式解析（pendingDeps 记账 + 第二遍落边）、formatPlanWorkflowTree 新导出、回执切树。
   源码核验：lib/workflow-plan.mjs:95 pendingDeps、:176 记账、:183 第二遍落边；lib/tools.mjs:568 `export function formatPlanWorkflowTree(workflow)`；lib/dispatch-command.mjs:29 import formatPlanWorkflowTree、:70 planStructureSectionOf 内消费树。与报告一致。测试侧 test-plan-gate.mjs §10f 七处、test-command-dispatch.mjs §6.6c 断言「回执不再含旧四列表头」（:327-328）逐字在。
6. **W6（i7-w6.md）**：报告称 route reason / 回执后缀 / 白名单提示统一为「手动指定」、三件套提示进 problems、防坑句两处。
   源码核验：lib/route.mjs:209 `reason: resolved.explicit ? '手动指定' : '继承主代理'`；lib/dispatch-gate.mjs:200 `return '（手动指定）'`；lib/tools.mjs:837 白名单提示、:889 三件套提示正文、:1069 防坑句。与报告逐字一致。测试侧 test-integration.mjs §26.22 区块在（--only=M84 实测 §26.22b 红，与 W6 实测记录相符）。

### 2.3 锚并入（入组流程执行记录）

1. **基线**：并入前 --check-anchors 61/61（rc=0）。
2. **find 串唯一性**：26 个候选逐一在目标源码 grep，全部恰好命中 1 次。与报告记录有出入的两处按实际 grep 结果入组（W2-1、W4-A5，见 5.2）。
3. **replace 语法合法**：test-mutation.mjs 自身 node --check 通过；各 replace 均保持语法骨架（关分支 / 改判据 / 删行留注释 / 字面量替换；M81 为纯字符替换无注释，M85/M86/M87 为字符串字面量内部替换）。
4. **并入后校验**：--check-anchors → 87/87 通过（rc=0）。
5. **M55 退役处置**（按任务书，采用 W5 建议的 expect 改写方案）：find 串保留（表函数 formatPlanWorkflowTable 仍导出且被 §5gT 直测），expect 改写为「§5gT.6/§5gT.8/§5gT.9 红；§6.6c 保持绿（表形态已由缩进树取代，回执侧红点退役）」，注释补退役原因。实测 --only=M55：抓取面恰为 §5gT.6/§5gT.8/§5gT.9（test-plan-gate 一套件），与改写后 expect 逐字相符，回执侧无红（§6.6c 绿属预期）。
6. **定点红抽验 ≥3**：实抽 6 锚 --only=M55/M62/M66/M73/M79/M84，各 1/1 真红、rc=0（日志 /tmp/i7-only.log）。覆盖：W1（M62，断言红）、W2（M66，四断言红）、W4（M73，进程崩溃红形态——证实崩溃形态同样计抓）、W5（M79，双套件红）、W6（M84，提示红）与退役锚 M55。

### 2.4 全量变异闸（87 锚）

- 命令：node test/test-mutation.mjs 全量 87 锚，后台 job 执行，日志 /tmp/tmut-i7-final.log（单次跑完，未中断、未分段）。
- 抓取率：**87/87**——87 锚全部生效、全部被抓（抓取率明细表 87 行全部「生效」且带抓到的套件/断言）、87 次「已写回原始内容，lib/ 指纹与初始一致」、插件目录污染检查全部 ✓、隔离自检 ✓。0 未生效、0 环境性失败、0 未抓到。
- 退出码口径（如实记录）：全量单跑 rc=2，原因非漏网而是**三处「还原后复跑未全绿」**（M4、M17、M36 三个既有老锚，日志行 138/486/984；lib 指纹均一致，属运行时红非还原缺陷）。三锚随即 --only 定点复验（/tmp/i7-recheck-3.log）：各 1/1 抓到、还原后复跑全绿、rc=0——同锚同环境下不可复现，判为长跑（约 40 分钟、87×42 次套件子进程）负载下的环境瞬时抖动，非测试网漏洞、非还原缺陷。按 M1 终审先例「全量闸异常如实记录 + 定点补证」口径处置。
- 合并终值判定：抓取率 87/87 达成（判据 N/N）；rc 项如实记录为「全量单跑 rc=2（三处还原复跑瞬时未全绿，三锚定点复验均全绿 + 1/1 + rc=0）」。终审结论：测试网对 87 锚全部有效，无新增漏洞。

## 三、文件

本工位写域内改动（仅两处）：

| 文件 | 改动 |
| --- | --- |
| test/test-mutation.mjs | M55 条目更新（title/invariant/expect/注释，find 与 replace 串一字未动）；M62-M87 共 26 锚追加（按 W1-W6 来源分组，含分组注释头与各锚实测注释）；未改动 M1-M54、M56-M61 任何一行 |
| reports/final-review-i7.md | 本报告 |

其余全部只读：lib/、client.js、docs/、其它测试文件一字未动。终审过程使用的临时校验脚本 reports/i7-anchor-check.mjs（26 候选 grep 计数 + 现锚复核）已用毕删除，未留仓库。

## 四、决策（含修4 对账清单与锚号映射）

### 4.1 修4 对账清单：计划档 vs 实际档 vs effort

| 路 | 计划档 | 实际档 | effort | 依据与备注 |
| --- | --- | --- | --- | --- |
| W1（i7-w1-tier，task-6） | deepseek-flash | magpie/auto/deepseek-flash（显式） | 默认（未指定） | i7-w1.md:6「路由：magpie / auto/deepseek-flash（派发 prompt 显式声明）」 |
| W2（i7-w2-check，task-7） | deepseek-flash | magpie/auto/deepseek-flash（显式） | 默认（未指定） | i7-w2.md:4「计划档 magpie/auto/deepseek-flash；实际档 magpie/auto/deepseek-flash（显式）」 |
| W3（i7-w3-plangate，task-8） | deepseek-flash | magpie/auto/deepseek-flash（显式，按 lead 回执对账） | 默认（未指定） | i7-w3.md:4 只写「计划档」未写实际档，实际档采 lead 回执对账口径（见 5.3 第 2 条） |
| W4（i7-w4-deepeffort，task-9） | deepseek-flash | magpie/auto/deepseek-flash（显式） | 默认（未指定） | i7-w4.md:4「显式 provider=magpie / model=auto/deepseek-flash」 |
| W5（i7-w5-tree，task-10） | deepseek-flash | magpie/auto/deepseek-flash（按 lead 回执对账） | 默认（未指定） | i7-w5.md 报告头部未记录路由声明（证据缺口，见 5.3 第 1 条） |
| W6（i7-w6-explicit，task-11） | deepseek-flash | magpie/auto/deepseek-flash（显式） | 默认（未指定） | i7-w6.md:4「显式 provider=model，未带 reasoning_effort——本工位修的正是这个陷阱」 |
| 终审（i7-final-review，task-12，本工位） | glm（终审纪律档） | glm-5.3-flash | 默认（未显式传参） | 本报告头部与运行环境实际档位 |

对账结论：六路计划档与实际档一致（deepseek-flash 显式），与 lead 合并态回执对账一致，无路由偏离。effort 六路均未显式传参，按「默认（未指定，模型默认强度）」如实记录——这正是 Issue#7 W6 落地的三件套提示所守护的诚实口径（check 报告「派发 effort：默认（未指定，模型默认强度）」行 + 提示「若想沿用界面选择的思考强度，请同时传 reasoning_effort」）。对账依据限制：本工位无原始 request/header 存档可独立比对（记录在宿主侧，lead 持有），按各路报告自述 + lead 回执对账口径采信，同 M1 终审先例。

### 4.2 锚号映射（报告候选编号 → 锚表编号）

| 锚表 | 来源报告候选 | 文件 | 变异对象 |
| --- | --- | --- | --- |
| M62 | i7-w1.md W1-A | lib/command.mjs | combinedOf effort 拼接删除 |
| M63 | i7-w1.md W1-B | lib/command.mjs | 直接指定示例退回展示串 |
| M64 | i7-w2.md W2-1 | lib/tools.mjs | 派发 effort 三态行装配删除 |
| M65 | i7-w2.md W2-2 | lib/tools.mjs | effort 默认态漂移成假继承 |
| M66 | i7-w2.md W2-3 | lib/tools.mjs | tier 对账行装配删除 |
| M67 | i7-w2.md W2-4 | lib/tools.mjs | tier 对账白名单守卫失效 |
| M68 | i7-w2.md W2-5 | lib/tools.mjs | tier 对账无路由分支静默缺席 |
| M69 | i7-w3.md M-W3-1 | lib/plan-gate.mjs | modelTierNotice 提示注入删除 |
| M70 | i7-w3.md M-W3-2 | lib/plan-gate.mjs | 检测函数恒 false |
| M71 | i7-w3.md M-W3-3 | lib/plan-gate.mjs | 多路判据删除（误报面） |
| M72 | i7-w3.md M-W3-4 | lib/plan-gate.mjs | 模型档痕迹检测删除（误报面） |
| M73 | i7-w4.md A1 | client.js | deepEfforts 视图分支禁用（崩溃红形态） |
| M74 | i7-w4.md A2 | client.js | 模型行 onActivate 不携带当前 effort |
| M75 | i7-w4.md A3 | client.js | 下钻行渲染条件恒假（崩溃红形态） |
| M76 | i7-w4.md A4 | client.js | writeDeepEffort 空串哨兵失效 |
| M77 | i7-w4.md A5 | client.js | deep 行 title 退回旧式（不再标「模型默认」） |
| M78 | i7-w4.md A6 | client.js | 外壳 onSelectDeepEffort 接线删除（崩溃红形态） |
| M79 | i7-w5.md 候选 A | lib/workflow-plan.mjs | 多目标解析砍成只认第一目标 |
| M80 | i7-w5.md 候选 B | lib/tools.mjs | 缩进树函数禁用（回执树段变空） |
| M81 | i7-w5.md 候选 D | lib/tools.mjs | 阶段行行首前缀漂移 |
| M82 | i7-w6.md W6-A | lib/route.mjs | reason 文案退回「显式指定」 |
| M83 | i7-w6.md W6-B | lib/dispatch-gate.mjs | 回执来源后缀退回「（显式指定）」 |
| M84 | i7-w6.md W6-C | lib/tools.mjs | 三件套提示判据删除 |
| M85 | i7-w6.md W6-D | lib/tools.mjs | 白名单兜底提示退回旧词 |
| M86 | i7-w6.md W6-E | lib/tools.mjs | 三件套提示头退回旧词 |
| M87 | i7-w6.md W6-F | lib/tools.mjs | 工具说明防坑句删除 |

锚号决策：26 候选 = W1 两 + W2 五 + W3 四 + W4 六 + W5 三 + W6 六；W5 候选 C（回执装配点删除）与既有 M52 同锚不重复入组（按任务书与 W5 报告建议）。总锚数 61 + 26 = 87。

## 五、六报告复核结论与未解决问题

### 5.1 复核结论（逐份）

| 报告 | 复核结论 | 抽点核验 |
| --- | --- | --- |
| i7-w1.md | 一致 | combinedOf/bindTargetOf/示例落点逐字相符；§9 十一条在；锚 M62/M63 实测红与报告记录相符 |
| i7-w2.md | 一致（一处 find 串形态偏差，见 5.2） | 两纯函数与三处装配点逐字相符；§26.21 区块在；锚 M64-M68 实测红与报告记录相符 |
| i7-w3.md | 一致 | 常量/纯函数/批准分支三落点逐字相符；锚 M69-M72 实测红与报告记录相符（--check-anchors 含 M49 已收敛） |
| i7-w4.md | 一致（一处 find 串形态偏差 + 三锚等价形态改写，见 5.2） | 文案 key/接线/渲染条件/视图分派逐字相符；[19] 区块在；M73/M76 实测红与报告记录相符 |
| i7-w5.md | 一致（报告头部缺路由声明，见 5.3） | 两遍解析/树函数/回执消费三落点逐字相符；§10f 与 §6.6c 在；M79 实测红与报告记录相符 |
| i7-w6.md | 一致（一处遗留事项已被 lead 仲裁覆盖，见 5.2 第 4 条） | reason/后缀/提示三处文案逐字相符；§26.22 区块在；M84 实测红与报告记录相符 |

### 5.2 偏差与预期差异记录（如实，非缺陷）

1. **W2-1 find 串与源码有出入**：报告 find 为「lines.push(\`派发 effort：\`」（截断形态），实际源码为整行模板串「lines.push(\`派发 effort：      ${dispatchEffortStateOf(decision)}\`)\」（含对齐空格与插值）。按任务书「以实际 grep 结果为准」，M64 以整行为锚入组，唯一命中已验证。
2. **W4-A5 find 串与源码有出入**：报告 find 为单行压缩形态（deepBinding == null 一行式），实际源码为「deepBinding === null || deepBinding === undefined」两行式 + 逐行三元。M77 改以实际代码行（:3154 行尾三元）为锚入组，唯一命中已验证。
3. **W4 A1/A3/A6 入组形态改写**：报告描述为「整块删除」（replace 空串），整块删除在本锚表机制下不可直接表达（find 必须逐字且 replace 后需语法合法）。M73 改为分支条件禁用（else if (false)）、M75 改为渲染条件恒假、M78 改为外壳接线删除，红形态与报告实测一致（进程 exit 1 崩红，runner 计抓），语法均合法。
4. **W6 报告遗留事项 1 已被 lead 仲裁覆盖（预期差异）**：W6 报告称 tools.mjs:714 三态行仍写「（显式指定）」属术语双轨、建议后续统一。终审实测 tools.mjs:714 已为「（手动指定）」，与 lead「手动指定文案已全库统一（含 §26.21a 期望已同步）」的仲裁一致；W6 报告为仲裁前时点快照，此差异属预期。W2 报告 2.2 场景样例中的「（显式指定）」同理（样例早于统一）。
5. **W2 报告在途数字与终审终态自洽**：W2 报告 445/0（+§26.21 八条）→ W6 报告 453/0（+§26.22 八条）→ 终审复跑 453/0，链条自洽。W3 报告在途 60/61（M49）→ 合并态 61/61 → 终审 61/61，收敛自洽。

### 5.3 未解决问题

1. **W5 报告头部未记录路由声明（修4 证据缺口，待 lead 补正）**：i7-w5.md 头部无「计划档/实际档」行，本报告 4.1 对 W5 路由采 lead 回执对账口径。建议 lead 回写 W5 报告路由行或在台账中补记，修4 链条才完整。
2. **W3 报告只写计划档未写实际档（同上性质，轻）**：i7-w3.md:4 只有「计划档」一行；实际档采 lead 对账口径。
3. **W2 报告未解决问题 1（主行 tier-blind 与对账行张力）仍未裁决**：check 主决策不读已确认档位而 inject 读，会话有 tier 绑定时主行与对账行 effort 可能不同值。当前按「对账行负责 tier 真相」处理（§26.21 钉住）；若要求主行 tier-aware 属行为变更，留 lead 裁决。
4. **W2 报告未解决问题 2（auto-injected 带 effort 的「按界面选择生效」分支无专属红项）仍未补**：属断言覆盖面增量建议，非缺陷；后续批次可补 §26.21 一例。
5. **W6 报告遗留事项已闭合的回写建议**：W6 报告未解决问题 1（术语双轨）已由 lead 仲裁落地（见 5.2 第 4 条），建议 lead 在台账注明闭合；W6 报告未解决问题 4（test-main-1/test-functional 跨写域期望词同步的纪律确认）已由 lead「文案已全库统一」仲裁实际接受，同样建议回写闭合。两报告文件为只读，本工位不回写。
6. **全量闸耗时随锚数线性增长（承接 M1 终审先例第 5 条）**：87 锚单次全量闸显著长于 61 锚时代；后续批次若继续增锚，建议锚表分组 --only 分片或工程化并行，非本批动作。
7. **test/ 与 scripts/ 在 .gitignore（承接 M1 终审先例第 6 条）**：锚表追加与测试改动的入库路径依赖归档备份流程，提示 lead 按 AGENTS.md 既有口径处理。
8. **全量闸还原复跑的瞬时抖动（本批新观察，记录性不阻塞）**：87 锚长跑中出现 3/87 次还原复跑瞬时未全绿（M4/M17/M36，定点复验均绿），脚本对还原复跑没有基线那样的重试机制。属 runner 韧性观察项，建议后续给还原复跑加一次重试或对时序敏感套件单独标定，非本批动作。

## 附：终审数字终值（全量变异闸）

- 全量 87 锚（/tmp/tmut-i7-final.log，单次跑完约 40 分钟，无中断无分段）：87 生效、87 抓到、0 未生效、0 环境性失败、0 漏网；抓取率 **87/87**。
- 退出码如实记录：全量单跑 rc=2（三处「还原后复跑未全绿」：M4/M17/M36 既有老锚，lib 指纹均一致）。三锚定点复验（/tmp/i7-recheck-3.log）：抓取率 1/1 ×3、还原后复跑全绿 ×3、rc=0 ×3——不可复现，判环境瞬时抖动（长跑 87×42 次子进程负载），非测试网漏洞、非还原缺陷。
- 新增锚（M62-M87 共 26 个）在全量闸中零漏网、零还原异常；定点抽验 6 锚与三锚复验共 9 次 --only 定点运行全部 rc=0。

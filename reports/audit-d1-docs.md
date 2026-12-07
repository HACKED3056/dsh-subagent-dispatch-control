# D1 文档层审计 — AGENTS.md 规则逐条分类

- 工位：audit-d1-docs（D1，任务板 task-16）
- 日期：2026-12-06
- 仓库：`D:/桌面/github上传/dsh-subagent-dispatch-control`（bash：`/d/桌面/github上传/dsh-subagent-dispatch-control`）
- 审计对象：`AGENTS.md`（47 行，sha256 `28c1dffc…291a07b`；工作区为已修改态，见证据 2.3）
- 方法：只读通读 + 源码/测试/报告/部署对账；除本报告外未写任何文件
- 说明：本轮只做文档层分类与证据对账；插件机制的强度与覆盖细节由 D2 复核，矛盾裁决由 D3/D4 完成

---

## 一、结论

1. **规则全量覆盖：共 46 条（AG-1…AG-46）**，覆盖 AGENTS.md 全部五节：执行者分层（AG-1…AG-6）、长任务规则（AG-7…AG-10）、派发工具选择纪律（AG-11…AG-15）、变更日志纪律（AG-16…AG-24）、派发纪律含六硬约束（AG-25…AG-36）、仓库事实（AG-37…AG-46）。一条不漏，逐条有分类与失效后果。

2. **分类分布：a) 纯行为约定 16 条，b) 与插件功能重叠 25 条，c) 适合升级插件机制 2 条，d) 疑似过时或背景失效 3 条。**
   - 重叠高度集中：派发/计划/任务板/六硬约束几乎都有插件对应物，说明 AGENTS.md 与插件已形成「文档+机制」双轨。
   - 纯行为约定仍占约三分之一：仲裁、合并裁决、终审复核、变更日志、断言纪律等依赖模型判断力，插件无法替代。
   - 真正无插件支撑且值得升级的集中在「长任务」一节（AG-7/AG-8），是本报告给 D3 的头号升级候选。
   - 3 条背景失效：AG-10 的「25-30 分钟」时长已滞后、AG-38/AG-39 的「归档 zip 备份」已停在 1.1.0。

3. **关键发现（按风险排序）：**
   - **暂停叫停规则与插件文案正面冲突**：AGENTS L27 要求「任务板保持 in_progress 便于续接」，但 `send_interrupt` 工具描述（`lib/tools.mjs:3332`）和中断提示（`lib/dispatch-gate.mjs:748`）都要求「结掉共享任务（team_task_update action: complete）」。这不是措辞差异，而是两种收尾语义（可续接 vs 结案）。D3 必须裁决，D4 重写时统一。
   - **暂停规则是未提交的新规**：`git diff AGENTS.md` 仅新增 L27 一行（+1），mtime 22:45；报告 `reports/fix-parse-approval.md` 22:43 的暂停收尾与任务板 task-14 的「暂停记录 2026-12-06 22:45…保持 in_progress」可佐证事件，但「工位 A 又跑了 6 分钟」在仓库内无日志可逐字核实。
   - **长任务规则（AG-7/8/9/10）是最大空白**：`lib/` 中没有任何 job 时长/后台任务/预计耗时检测（grep 仅命中散文与 timeout），plan-gate 只检查「模型档缺失」（`lib/plan-gate.mjs:342,356`），不检查预计耗时；「>3 分钟必须工位化」目前纯靠模型自觉。
   - **变更日志纪律（AG-16…AG-24）无法机检**：`lib/` 与 `test/` 中没有任何 `update.md` / `TODO.md` 引用；插件运行期看不到 git commit，9 条规则完全靠提交习惯，需 CI/git hook 或人工清单兜底。
   - **历史引用总体可靠但有 3 处需修**：M1 三工位路由偏离审计（`reports/route-deviation-audit.md`）内容与 AGENTS 描述一致，但审计定性是「路由/成本偏离、产物合格」，用「翻车」偏重；锚号示例「44 → 61」已滞后（现 61→87，M88-M91 待入组）；「25-30 分钟」已滞后（87 锚实测约 40 分钟）。
   - **六条硬约束的编号在仓库内不统一**：AGENTS 顺序是 wire=1、可选服务=3；`test/test-notice-cap.mjs:215` 把 wire 叫「第 3 条」，`test/test-tier-card.mjs:366` 把可选服务叫「第 4 条」；`docs/STAGE3-CONTRACT.md:127` 另有一组不同的「六条」。按编号引用会错位，建议只按名称引用。
   - **仓库事实基本为真**：`test/`、`scripts/` 确未被 git 跟踪（`git ls-files` 0 条）；`node test/test-mutation.mjs --check-anchors` 实测 **87/87 通过**；MSYS `/tmp` 与 node `'/tmp'` 确为不同目录（前者 `C:\Users\HACKED\AppData\Local\Temp`，后者 `D:\tmp`）；部署目录 sha 抽验 8 个关键文件中 6 个一致，2 个不一致（`lib/workflow-plan.mjs` 为暂停中的未提交 WIP、`AGENTS.md` 为未提交的暂停新规），属预期漂移但规则本身未写明「WIP 不部署」的例外。
   - **归档备份已过期**：`.gitignore` 声明的归档是 `D:/桌面/历史归档-测试-1.1.0.zip`（1,208,040 B，2026-12-01 21:48），当前开发态已到 1.1.3-dev，最新的 test/scripts 资产没有可追溯备份。

4. **总体判断**：AGENTS.md 仍是有效的协作契约，但已进入「文档与插件双轨维护」阶段。25 条重叠规则如果继续在文档里重复机制细节，会产生文案漂移（本次已发现暂停语义冲突就是先例）。建议 D4 重写时按「文档写意图 + 一句机制指向」处理重叠项，把长任务检测、计划档对账、写域前置校验列入升级队列，并立即修正 3 处过期引用。

---

## 二、证据

### 2.1 规则清单（AG-1…AG-46）

> 分类口径：a) 纯行为约定（需模型判断力，无法机检）；b) 与插件功能重叠（列出疑似机制名/源码锚点，D2 详核）；c) 适合升级为插件机制（能机检/能强制）；d) 疑似过时或背景失效。
> 失效后果主标签取四类之一：静默跑偏 / 用户可感知 / 测试网能抓 / 完全无感知。

| AG-n | 节/行 | 原文摘要 | 分类 | 疑似插件对应 | 失效后果 |
|---|---|---|---|---|---|
| AG-1 | 执行者分层 L8 | 主模型=决策（拆分/派发/路数/仲裁）+审查（验收）；一切实现与长执行=子代理 | b | Issue#6 B′/D 护栏 `lib/notice.mjs:1184`；写动作判定 `:1264`；亲做阈值 `:1226`；执行者契约 `lib/tools.mjs:408` | 静默跑偏（主模型亲做无硬拦，只有提醒） |
| AG-2 | 白名单 L11 | 主模型可亲做：并发卡审批/计划提交（exit_plan_mode） | b | `suggest_concurrency` `lib/tools.mjs:1418`；并发确认硬闸 `lib/gate.mjs:379`；计划批准 `lib/plan-gate.mjs:139,175` | 用户可感知（确认卡缺席；派发闸可兜底） |
| AG-3 | 白名单 L12 | 主模型可亲做：跨工位冲突仲裁 | a | 无仲裁机制；写域声明仅用于提醒 `lib/notice.mjs:1317` | 静默跑偏（冲突可能无感知） |
| AG-4 | 白名单 L13 | 主模型可亲做：合并部署/提交推送最终裁决 | a | 无部署/提交闸；`update.md` 部署字段靠人工 | 静默跑偏（部署漂移） |
| AG-5 | 白名单 L14 | 主模型可亲做：单行级仲裁修复（如一处文档文案同步） | b | 执行者契约 `lib/tools.mjs:408`；B′ 亲做计数阈值 3 `lib/notice.mjs:1226` | 静默跑偏（≤2 次亲做不提醒） |
| AG-6 | 白名单 L16 | 白名单之外写代码/写测试/改文档/跑长命令一律派工位 | b | 执行者契约 `lib/tools.mjs:408`；B′/D 提醒 `lib/notice.mjs:1184`；任务占用闸 `lib/dispatch-gate.mjs` | 静默跑偏（只提醒，不按工具类型硬拦） |
| AG-7 | 长任务 L19 | 计划生成时每路写明预计耗时 | c | plan-gate 只查模型档缺失 `lib/plan-gate.mjs:342,356`；无耗时字段/解析 | 静默跑偏（计划缺时长维度） |
| AG-8 | 长任务 L19 | 预计 >3 分钟命令型任务在计划里写成工位，不许主模型亲起 job | c | `lib/` 无 job 时长/类型检测（grep 仅散文与 timeout）；plan-gate 不管时长 | 静默跑偏（主模型亲起长 job） |
| AG-9 | 长任务 L20 | 起后台 job 前自问「能否下放」；能派则派，合并/秒级查询才做 | a | 无机制（宿主 job 事件未接入） | 静默跑偏 |
| AG-10 | 长任务 L21 | 变异全量 ≈25-30 分钟，一律派工位起 job、收结果、解读日志 | d | 工位执行要求有效；时长已滞后：61 锚 53 锚约 30 分钟（`reports/final-review-m1.md:141`），87 锚约 40 分钟（`reports/final-review-i7.md:165`） | 静默跑偏（亲跑则成本/时长；数字失真） |
| AG-11 | 派发工具 L24 | 派发实现工位一律标准 `subagent`，显式传 provider/model/reasoning_effort（与计划书逐字一致） | b | 自检 `lib/tools.mjs:1023`；路由解析 `lib/route.mjs:91,127,184`；自动注入 `lib/inject.mjs:288-293`；派发闸白名单 | 静默跑偏（自动注入可掩盖漏传） |
| AG-12 | 派发工具 L25 | 禁用 `subagent_glm` 派发实现工位：实例固化 glm-5.3-flash，schema 无 provider/model | b | 实例探测 `lib/inject.mjs:131`；check「路由固化」警示（修2）；回执对账行 `lib/dispatch-gate.mjs:141` | 静默跑偏（实际档偏离计划，需看回执） |
| AG-13 | 派发工具 L25 | 引用审计 `reports/route-deviation-audit.md`（M1 三工位实测翻车） | b | 报告存在 70 行；修2 三静默点警示；无自动引用校验 | 完全无感知（报告丢失/过期无校验） |
| AG-14 | 派发工具 L26 | 派发后第一动作核对回执「本次派发模型档」行与计划一致；不一致立即 `send_interrupt` 叫停重派 | b | 回执行 `lib/dispatch-gate.mjs:129,215`；路由固化行 `:141`；无计划档 vs 实际档自动对账 | 静默跑偏（偏离需人工逐路核对） |
| AG-15 | 派发工具 L27 | 用户暂停/中止时第一动作 `send_interrupt` 叫停所有运行中子代理（硬停+收尾报告+任务板保持 in_progress 便于续接） | b | `send_interrupt` `lib/tools.mjs:3323-3339`（三通道）；中断标志 `lib/gate.mjs:392-396`；收尾提示 `lib/dispatch-gate.mjs:743-751` | 用户可感知（子代理继续跑，成本/时长） |
| AG-16 | 变更日志 L30 | 每个插件改动批次提交时在 `update.md` 顶部追加一节，不得跳过 | a | 无机检（`lib/`、`test/` 均无 `update.md` 引用） | 完全无感知 |
| AG-17 | 变更日志 L31 | 固定字段：版本档位、日期、提交 hash | a | 无机检；人工自查 | 完全无感知 |
| AG-18 | 变更日志 L31 | 固定字段：批次内容（一句话一条） | a | 无机检 | 完全无感知 |
| AG-19 | 变更日志 L31 | 固定字段：测试数字（各套件实跑通过数） | a | 无机检；测试报告为人工证据 | 静默跑偏（假数字可骗过验收） |
| AG-20 | 变更日志 L31 | 固定字段：路由对账（每路计划档 vs 实际档，偏离注明处置） | b | check 报告 tier 对账行 `lib/tools.mjs:784,863`；spawn 回执；计划档 vs 实际档仍人工 | 静默跑偏（成本偏离） |
| AG-21 | 变更日志 L31 | 固定字段：部署状态（是否同步 `~/.dsh/plugins` 与 sha 对账） | a | 无部署闸；本次 sha 抽验 6/8 一致 | 完全无感知（部署漂移） |
| AG-22 | 变更日志 L32 | 只追加不改旧条目；旧条目有误在下一节勘误，不回写 | a | 无机检 | 完全无感知 |
| AG-23 | 变更日志 L33 | 变异锚有增减时条目写明锚号变化（如 44 → 61） | b | 锚表 `test/test-mutation.mjs`；无 update.md 与锚表一致性闸；示例已滞后（现 61→87） | 静默跑偏（锚记录与闸脱节） |
| AG-24 | 变更日志 L34 | `update.md` 与 `TODO.md` 同批次一起提交 | a | 无机检 | 完全无感知 |
| AG-25 | 派发纪律 L37 | 多路派发先弹并发卡确认（`suggest_concurrency`） | b | `suggest_concurrency` `lib/tools.mjs:1418,1425`；硬闸 `lib/gate.mjs:379`；装配 `lib/index.js:224` | 用户可感知（跳过确认） |
| AG-26 | 派发纪律 L38 | 每路写域互斥 | b | 任务占用/可领取校验 `lib/dispatch-gate.mjs`；写域声明仅提醒 `lib/notice.mjs:1317`；无写锁 | 静默跑偏（并发写覆盖） |
| AG-27 | 派发纪律 L38 | worker prompt 第一条写明领取 task-XXX（claim），完成后 complete | b | `TASK_CLAIM_DISCIPLINE` `lib/tools.mjs:378`；派发回执 `lib/dispatch-gate.mjs:606,663`；todo-gate 任务板一致性提醒 | 用户可感知（任务板/面板不一致） |
| AG-28 | 派发纪律 L39 | 终审独立复核（不信口头汇报，glm 档） | a | tier/路由可查，但复核行为无机制 | 静默跑偏（假汇报） |
| AG-29 | 派发纪律 L39 | 测试断言只增不减 | a | 无 CI/断言计数闸 | 完全无感知（弱化断言仍绿） |
| AG-30 | 派发纪律 L39 | 每个修法配变异锚（修坏必红） | b | 锚表/全量闸 `test/test-mutation.mjs`；「每个修法」无强制 | 静默跑偏（缺锚修法不被闸覆盖） |
| AG-31 | 六硬约束 L40 | wire 三字段齐备 | b | `lib/badge-policy.mjs:288-335`；`lib/notice.mjs:951-981`；测试硬断言 `test/test-notice-cap.mjs:215` | 测试网能抓 |
| AG-32 | 六硬约束 L40 | 无单槽注册 | b | README「只注册 list 条目，不占单一槽位」`README.md:199`；槽位 order 11/12 `README.md:187`；无同名源码锚点 | 用户可感知（槽位冲突/UI 异常） |
| AG-33 | 六硬约束 L40 | 可选服务 `ctx.get?.()` + try/catch | b | `lib/inject.mjs:52,147`；`lib/badge-sync.mjs:29`；`lib/command.mjs:21`；`lib/dispatch-command.mjs:19` | 测试网能抓 |
| AG-34 | 六硬约束 L40 | `PostToolDecision` 追加不改 | b | `lib/notice.mjs:2068`；`docs/CONFORMANCE.md:194`；组装 `lib/notice.mjs:1983,2015` | 测试网能抓 |
| AG-35 | 六硬约束 L40 | waterfall `next()` 恰一次 | b | `lib/inject.mjs:299-311`；`lib/dispatch-gate.mjs:936-945`；`lib/gate.mjs:662-669`；`lib/completion.mjs:232` | 测试网能抓 |
| AG-36 | 六硬约束 L40 | 共享任务板只读 | b | 唯一读取点 `lib/notice.mjs:150,227`；`README.md:188,213`；dispatch-gate 读 tasks 不写 | 用户可感知（改坏任务状态） |
| AG-37 | 仓库事实 L43 | 仓库路径 `D:/桌面/...`；bash 换 `/d/桌面/...` | a | 环境事实；`/d/桌面` 本次已验证可用 | 静默跑偏（改错目录） |
| AG-38 | 仓库事实 L44 | `test/` 与 `scripts/` 在 `.gitignore`（开发态不入库） | d | `.gitignore:7-9`；`git ls-files test scripts` 为 0；归档过期见 AG-39 | 完全无感知（测试资产丢失时才发现） |
| AG-39 | 仓库事实 L44 | 归档 zip 备份 | d | `D:/桌面/历史归档-测试-1.1.0.zip`，1,208,040 B，2026-12-01 21:48；当前 1.1.3-dev 未归档 | 完全无感知 |
| AG-40 | 仓库事实 L45 | 变异闸入口 `node test/test-mutation.mjs` | b | 入口存在；本次 `--check-anchors` 实测 87/87 | 测试网能抓 |
| AG-41 | 仓库事实 L45 | `--check-anchors` 秒级验锚唯一 | b | `test/test-mutation.mjs:1505-1511,1574-1590`；实测 87/87 | 测试网能抓 |
| AG-42 | 仓库事实 L45 | `--only=Mxx` 定点 | b | `test/test-mutation.mjs:1508,1511` | 测试网能抓 |
| AG-43 | 仓库事实 L46 | 部署目录 `~/.dsh/plugins/...`，改后同步，宿主重启生效 | b | 部署目录存在；sha 抽验 6/8 一致（`lib/workflow-plan.mjs`、`AGENTS.md` 不一致）；有 `.bak-i7-20261206-1552`、`.bak-m1-20261206-0152` 备份 | 用户可感知（跑旧版本） |
| AG-44 | 仓库事实 L47 | MSYS `/tmp` ≠ node fs `'/tmp'` | a | 实测：bash `/tmp`→`C:\Users\HACKED\AppData\Local\Temp`；node `'/tmp'`→`D:\tmp` | 静默跑偏（脚本找不到文件） |
| AG-45 | 仓库事实 L47 | python 用 Windows 路径 | a | Python 3.13.15 存在；路径语义未全面验证 | 静默跑偏 |
| AG-46 | 仓库事实 L47 | bash heredoc 单引号防转义 | a | 标准 shell 行为 | 静默跑偏 |

### 2.2 历史引用对账

| 编号 | AGENTS 引用 | 仓库可核证据 | 对账结论 |
|---|---|---|---|
| H1 | L4「Issue#6 执行者分层原则」 | commit `a474a04` message；`docs/PACKAGE-README.md:336`；`lib/tools.mjs:371-408`、`lib/plan-gate.mjs:34-40` | 可核 |
| H2 | L4「用户 2026-12-05 的两次行为纠偏」 | `lib/tools.mjs:2652`「issue #6「补强」段，用户 2026-12-05 实测两层」；A0/A0+ 两批次见 `docs/PACKAGE-README.md:336` | 部分可核：两层实测有记录；「两次行为纠偏」无逐条清单/报告 |
| H3 | L18「长任务规则（2026-12-05 纠偏）」 | `reports/i7-w1.md:109`、`reports/i7-w5.md:116` 引用该规则；无原始纠偏记录 | 规则可核；来源事件无独立留档 |
| H4 | L25「2026-12-06 M1 三工位实测翻车」 | `reports/route-deviation-audit.md:1-70`（日期 2026-12-06 00:30）；`reports/final-review-m1.md:95` | 可核；但审计定性为「路由/成本偏离，产物本身合格」，用「翻车」偏重，建议改为「路由偏离」 |
| H5 | L27「2026-12-06 用户实证纠偏：说了暂停，工位 A 又跑了 6 分钟」 | 任务板 task-14 描述「暂停记录 2026-12-06 22:45…本工位保持 in_progress、不 release」；`reports/fix-parse-approval.md:4`「按 lead 指令暂停收尾（未完成，可续接）」、`:124`；文件 mtime：报告 22:43、AGENTS 22:45；`git diff AGENTS.md` 仅 +L27 一行（未提交） | 暂停事件可核；「6 分钟」「才被提醒」无仓库日志，无法逐字核实；新规尚未提交 |
| H6 | L33「如 44 → 61」（锚号变化示例） | `update.md:65` 记录 1.1.2 批次 44→61；`update.md:40` 记录 1.1.3 61→87；`reports/final-review-i7.md:165` 87/87；M88-M91 见 `update.md:16`、`reports/fix-tree-wiring.md:68-71,129-144`；`test/test-mutation.mjs` 当前无 M88（grep 0） | 历史示例当时准确，现已滞后；建议改为「61 → 87（M88-M91 待入组）」 |
| H7 | L25「审计见 reports/route-deviation-audit.md」 | 文件存在，70 行，内容与描述一致（实例 agentOptions 固化、schema 无 provider/model、三静默点） | 可核 |
| H8 | L40「六条硬约束」 | `test/test-notice-cap.mjs:215` 称 wire 为「第 3 条」；`test/test-tier-card.mjs:366` 称可选服务为「第 4 条」；AGENTS 顺序 wire=1、可选服务=3；`docs/STAGE3-CONTRACT.md:127-140` 另有不同「六条」 | 名称可核；编号在仓库内不一致，按编号引用会错位 |
| H9 | L46「部署目录…宿主重启生效」 | `update.md:20` 部署 sha MATCH；`TODO.md:8`「[待用户操作] 宿主重启验证」 | 部署记录可核；重启后的四项验证仍待用户操作（TODO 明示） |

### 2.3 事实核验（只读命令与结果）

1. **git 状态**：HEAD `fd2f530`；工作区 `M AGENTS.md`、`M lib/workflow-plan.mjs`、`?? reports/fix-parse-approval.md`。`AGENTS.md` 未提交改动恰为 L27 暂停规则一行。工作区 mtime：AGENTS 22:45:24、`lib/workflow-plan.mjs` 22:42:51、`reports/fix-parse-approval.md` 22:43:53、`update.md` 19:49、`TODO.md` 18:42。
2. **规则条数**：AGENTS.md 47 行，拆出 46 条规则（六硬约束拆为 6 行、白名单拆为 5 行、变更日志固定字段拆为 5 行、仓库事实拆为 10 行）。
3. **变异锚**：`node test/test-mutation.mjs --check-anchors` 实跑输出「锚点校验：87/87 通过」；`M87` 为当前末锚（`test/test-mutation.mjs:1258`），全仓 grep 无 M88-M91（仅出现在 `update.md:16`、`reports/fix-tree-wiring.md`、`reports/fix-parse-approval.md:122` 的候选/引用语境）。
4. **gitignore/归档**：`git ls-files test scripts | wc -l` = 0；`.gitignore:7-9` 为 `/test/`、`/scripts/`；归档文件 `D:/桌面/历史归档-测试-1.1.0.zip` 存在（2026-12-01 21:48，1,208,040 B），文件名版本 1.1.0。
5. **部署对账**：对 8 个关键文件做 sha256 对比——一致 6 个（`lib/tools.mjs`、`lib/index.js`、`client.js`、`package.json`、`update.md`、`TODO.md`），不一致 2 个（`lib/workflow-plan.mjs`：仓库 `9a15e5…` vs 部署 `36d992…`；`AGENTS.md`：仓库 `28c1df…` vs 部署不同）。前者是 task-14 暂停中的未提交 WIP，后者是未提交的 L27 新规；部署目录另有 `.bak-i7-20261206-1552`、`.bak-m1-20261206-0152` 备份。
6. **环境事实**：`node -v` = v24.21.0；`python --version` = 3.13.15；bash `/tmp` 的 Windows 路径 = `C:\Users\HACKED\AppData\Local\Temp`，node `fs.realpathSync('/tmp')` = `D:\tmp`；`/d/桌面` 可访问（当前 cwd 即仓库）。
7. **版本/发布状态**：`package.json:3` 为 1.1.1；`update.md` 顶部为 1.1.3-dev（树接线修复，2026-12-06）；`TODO.md:8-10` 记录「宿主重启验证待用户操作」「发版 1.2.0 待办」。
8. **插件对文档的机检面**：`lib/`、`test/` 中无 `update.md` / `TODO.md` 内容检查；`lib/` 中无后台 job/预计耗时/>3 分钟检测；plan-gate 仅有模型档缺失软提示 `lib/plan-gate.mjs:342,356`。
9. **六硬约束编号**：`test/test-notice-cap.mjs:215`（wire=第 3 条）、`test/test-tier-card.mjs:366`（可选服务=第 4 条）与 AGENTS 顺序不一致；`docs/STAGE3-CONTRACT.md:127` 的六条是另一组开发期约束，不应与 AGENTS 的六条混用编号。
10. **任务板只读核对**：task-14 为 `in_progress`（暂停记录，owner fix-parse-approval）；task-15 为 `pending` 且 `blocked_by: [task-14]`；本轮 task-16（本工位）已 claim；task-17/18 由其它工位 in_progress；task-19 pending 且依赖 16/17/18。与 AGENTS L27「保持 in_progress 便于续接」一致。

---

## 三、文件

### 3.1 只读查阅（未修改）

- 契约与仓库事实：`AGENTS.md`、`.gitignore`、`update.md`、`TODO.md`、`package.json`、`cordis.patch.yml`、`README.md`
- 文档：`docs/PACKAGE-README.md`、`docs/CONFORMANCE.md`、`docs/STAGE3-CONTRACT.md`、`docs/FLOW-COVERAGE.md`、`docs/TIER-ROUTING.md`
- 源码：`lib/tools.mjs`、`lib/dispatch-gate.mjs`、`lib/inject.mjs`、`lib/notice.mjs`、`lib/gate.mjs`、`lib/route.mjs`、`lib/plan-gate.mjs`、`lib/concurrency.mjs`、`lib/badge-policy.mjs`、`lib/services.mjs`、`lib/workflow-plan.mjs`
- 测试：`test/test-mutation.mjs`、`test/test-tier-card.mjs`、`test/test-notice-cap.mjs`、`test/test-integration.mjs`
- 报告：`reports/route-deviation-audit.md`、`reports/fix-parse-approval.md`、`reports/fix-tree-wiring.md`、`reports/final-review-m1.md`、`reports/final-review-i7.md`
- 环境：部署目录 `C:/Users/HACKED/.dsh/plugins/dsh-subagent-dispatch-control`；归档 `D:/桌面/历史归档-测试-1.1.0.zip`；任务板（只读）

### 3.2 写入

- 仅 `reports/audit-d1-docs.md`（本报告）。
- 未修改 `AGENTS.md` 及任何其它文件；只读命令 `node test/test-mutation.mjs --check-anchors` 不写源码（仅校验 find 串），运行后工作区状态无新增改动。

---

## 四、决策

### 4.1 归属判定（供 D4 重写使用）

- **保留文档（纯行为/判断类，共 16 条）**：AG-3、AG-4、AG-9、AG-16、AG-17、AG-18、AG-19、AG-21、AG-22、AG-24、AG-28、AG-29、AG-37、AG-44、AG-45、AG-46。这些必须写清意图和验收口径，插件无法替代判断。
- **文档写意图 + 插件做兜底（重叠类，共 25 条）**：AG-1、AG-2、AG-5、AG-6、AG-11、AG-12、AG-13、AG-14、AG-15、AG-20、AG-23、AG-25、AG-26、AG-27、AG-30、AG-31、AG-32、AG-33、AG-34、AG-35、AG-36、AG-40、AG-41、AG-42、AG-43。建议文档只保留一句「要求 + 机制名」，不再复制机制细节（六硬约束尤其应下沉到 `docs/CONFORMANCE.md` 或测试层，避免双份文案漂移）。
- **升级插件（c 类，共 2 条）**：AG-7（计划预计耗时）、AG-8（>3 分钟任务工位化）。另建议把 AG-6/AG-9/AG-10 的「长任务检测」作为同一升级包一并设计（见 4.2 C4）。
- **删除或改写（d 类，共 3 条）**：AG-10 的「25-30 分钟」改为「随锚数增长，当前 87 锚约 40 分钟（见 reports/final-review-i7.md）」；AG-38/AG-39 要么刷新归档 zip（当前仅 1.1.0），要么把 test/scripts 纳入仓库/发布资产，不能继续用 1.1.0 的旧备份当唯一兜底。

### 4.2 给 D3 的输入：文档要求但插件可能做不到/存在矛盾（候选点）

| 编号 | 文档要求 | 插件现状/证据 | 矛盾类型 | 建议处置方向 |
|---|---|---|---|---|
| C1 | 暂停时任务板保持 `in_progress` 便于续接（AGENTS L27） | `send_interrupt` 描述要求「结掉共享任务」（`lib/tools.mjs:3332`）；中断提示同（`lib/dispatch-gate.mjs:748`） | 正面矛盾（收尾语义） | 区分「暂停（保持 in_progress）」与「终止（complete）」；或给 `send_interrupt` 增加收尾模式参数；D3 裁决后统一两处文案 |
| C2 | 暂停第一动作是「硬停」（AGENTS L27） | `send_interrupt` 优先宿主 `subagents.interrupt`，无 API/解析不出目标时降级软通道（`lib/tools.mjs:3329-3338`；`docs/PACKAGE-README.md:193-199`） | 能力边界 | 文档改为「优先硬停；不可用时软叫停并如实回报」，避免把降级当违约 |
| C3 | 每批提交必须写变更日志（AG-16…AG-24） | `lib/`、`test/` 无 `update.md` 检查；插件运行期看不到 git commit；无 CI | 插件边界外 | 放 git hook/CI 检查清单；插件只负责在派发回执提示「批次收尾记得 update.md」，不能承诺机检 |
| C4 | >3 分钟任务必须工位化，主模型不许亲起 job（AG-7/8/9/10） | `lib/` 无 job 时长/后台任务检测；plan-gate 只查模型档（`lib/plan-gate.mjs:342,356`） | 无支撑（可升级） | 新增「计划必须写预计耗时」解析 + 后台 job 启动提示（工具级软提示/硬提示可讨论）；至少把 AG-7 做成 plan-gate 提示 |
| C5 | 显式传三件套（AG-11） | `lib/inject.mjs:288-293` 在未显式传时自动注入；`check_subagent_selection` 只对「显式传参」路径做提示（`lib/tools.mjs:1037-1043`） | 语义张力（显式 vs 自动兜底） | 文档写明「显式优先；自动注入只是兜底，回执必须标注来源」；否则「漏传被自动补上」会让显式纪律失去训练效果 |
| C6 | 派发后人工核对回执与计划档（AG-14） | 回执行存在（`lib/dispatch-gate.mjs:129,215`），但没有「计划档 vs 实际档」自动对账；审计修3 原提案只部分落到 tier 对账（W2，`lib/tools.mjs:784,863`） | 缺口（可升级） | 用 workflow nodes 的 modelTier 与 spawnRoute 比对，回执标警告；或至少把「逐路核对」做成终审检查清单项 |
| C7 | 「无单槽注册」（AG-32） | 仓库无同名源码锚/测试；README 只说「只注册 list 条目，不占单一槽位」（`README.md:199`） | 表述模糊 | D2 核实槽位注册事实；D4 改为可核验的表述（如「只注册 `conversation.session.header.actions` 的 list 条目，order 11/12」） |
| C8 | 六条硬约束按编号引用（AG-31…AG-36） | 测试中 wire 被称「第 3 条」、可选服务被称「第 4 条」（`test/test-notice-cap.mjs:215`、`test/test-tier-card.mjs:366`），与 AGENTS 顺序不同 | 编号漂移 | 只按名称引用；或在 AGENTS 中明确「编号仅按本文件顺序」并修正测试注释 |
| C9 | 每路写域互斥（AG-26） | 任务板 `write_scopes` 是 advisory；dispatch-gate 只查任务占用（`lib/dispatch-gate.mjs` 占用/可领取分支）；notice 只在写后提醒（`lib/notice.mjs:1317`） | 软约束被当硬约束 | 文档标「advisory 提醒，不是锁」；若升级，做写前 scope 冲突检查（需宿主文件事件） |
| C10 | 部署目录「改后同步」（AG-43） | 当前暂停中的 WIP（`lib/workflow-plan.mjs`）和未提交的 AGENTS L27 与部署目录不一致；`update.md` 只对已提交批次做 sha 记录 | 规则缺少例外 | 文档补「已提交批次才同步；未提交 WIP 不部署」；部署记录按批次绑定 commit |
| C11 | 归档 zip 备份（AG-38/AG-39） | 归档仅 1.1.0（2026-12-01）；`test/`、`scripts/` 未入库；当前 1.1.3-dev 测试资产无备份 | 背景失效 | 每次发版刷新归档；或把 test/scripts 改为可入库（脱敏后） |
| C12 | 锚号变化必须写进 update.md（AG-23） | 当前示例「44→61」已过期（现 61→87）；`update.md:16` 称 M88-M91 候选待入组，`reports/fix-parse-approval.md:122` 却写「与既有 M88 同锚」 | 文档/记录不一致 | 统一「候选 vs 已入组」状态；示例改为 61→87；锚表作为单一事实源 |
| C13 | 「M1 三工位实测翻车」（AGENTS L25） | 审计报告定性为路由/成本偏离，产物合格（`reports/route-deviation-audit.md`；`reports/final-review-m1.md:95`） | 措辞过重 | 改为「M1 三工位路由偏离（产物合格，成本/流程偏离）」 |
| C14 | 「用户 2026-12-05 的两次行为纠偏」（AGENTS L4） | 仅 `lib/tools.mjs:2652` 记录「实测两层」；无「两次纠偏」逐条记录 | 引用不可核 | 补一条来源注（Issue#6 A0/A0+ 两批）或弱化为「Issue#6 相关纠偏」 |

### 4.3 建议的 AGENTS.md 最小修改（本轮不改，供 D4 采纳）

1. L21：把「25-30 分钟」改为「随锚数增长，当前 87 锚约 40 分钟（以 reports/final-review-i7.md 为准）」。
2. L33：示例「44 → 61」改为「61 → 87（M88-M91 待入组）」。
3. L27：明确「暂停=保持 in_progress，终止=complete」，并与插件 `send_interrupt` 文案对齐；补「优先硬停，无 API 时软叫停如实回报」。
4. L25：把「翻车」改为「路由偏离（产物合格）」并保留报告链接。
5. L40：六条硬约束按名称引用，不按编号；或整体下沉到 `docs/CONFORMANCE.md` 并在此处只留链接。
6. L24/L26：补一句「自动注入仅为兜底，显式传参优先；回执来源必须可见」。
7. L44：补归档策略（发版刷新；或 test/scripts 入库），并注明 1.1.0 归档为历史遗留。
8. L46：补「已提交批次才同步部署；WIP 不部署」的例外。

### 4.4 交接建议

- **D2**：优先复核 C1（暂停语义）、C5（自动注入与显式传参）、C7（无单槽）、C9（写域互斥）的源码事实与机制强度；D1 的「疑似对应」列只给候选锚点，未做强度定级。
- **D3**：把 C1、C6、C10 作为「文档要求 vs 插件实际」的三大矛盾案例深析；C3/C4/C11 作为「插件边界外/无支撑」案例。
- **D4**：按 4.3 做最小编辑，并按 4.1 的归属重排 AGENTS.md；升级项进 TODO.md 技术项（与既有「变异闸重试」「check 主行 tier-aware」等去重）。

---

## 五、未解决问题

1. **「工位 A 又跑了 6 分钟」无法逐字核实**：仓库内只有 task-14 暂停记录（22:45）与 `reports/fix-parse-approval.md`（22:43）可以佐证「暂停收尾」事件；「6 分钟」「才被提醒」属会话级观察，没有日志/报告留档。建议 D3 若需要该证据，向 lead 索取会话时间线。
2. **「用户 2026-12-05 的两次行为纠偏」缺少逐条记录**：可核的是 Issue#6 A0/A0+ 两批与 `lib/tools.mjs:2652` 的「实测两层」；「两次纠偏」的准确所指仍需 lead 确认。
3. **「无单槽注册」缺少源码级定义**：全仓 grep 无「单槽」对应实现/测试；只有 README 的「不占单一槽位」表述。D2 需确认它指槽位数量、注册方式还是 order 约束。
4. **六条硬约束的权威编号未定**：AGENTS、两份测试注释、`docs/STAGE3-CONTRACT.md` 至少三套说法；D4 重写前需决定「按名称」还是「保留编号并修正测试」。
5. **M88-M91 的状态记录冲突**：`update.md:16` 称候选待入组，`reports/fix-parse-approval.md:122` 称「与既有 M88 同锚」；当前锚表只有 M1-M87（`--check-anchors` 87/87）。谁先谁后、入组时是否去重，需要下一批终审定案。
6. **归档 zip 的处置策略未定**：是每次发版刷新 1.1.0 归档，还是把 test/scripts 纳入版本控制；涉及仓库体积与发布流程，不属于 D1 可决定项。
7. **暂停规则的提交与部署归属未定**：L27 目前只在工作区，未进 `update.md` 条目，也未同步部署目录的 `AGENTS.md`；按 AG-16 该批次提交时需补条目并说明。
8. **「自动注入 vs 显式传参」的产品口径未定**：插件行为（`lib/inject.mjs:288-293`）与文档纪律（AG-11）同时成立时，是否允许「不显式传、靠自动注入」；需 D3/D4 给出优先级与回执披露规则。
9. **部署漂移是否算违规未定**：`lib/workflow-plan.mjs`（暂停 WIP）与 `AGENTS.md`（新规）当前与部署目录不一致；若按字面「改后同步」算违规，需要明确「未提交/WIP 不部署」的例外。
10. **测试数字未在本工位复跑**：本次只跑 `--check-anchors`（87/87，只读）。AGENTS 引用的各套件通过数（如 test.mjs 1752/0）来自 `update.md` 与终审报告，D1 未独立复跑；D2/D4 若需数字背书应另起只读复核。

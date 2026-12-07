# 收尾-3 全量变异闸报告（113 锚，task-38）

工位：fix-close-3-fullgate（子代理，显式 provider=magpie / model=auto/deepseek-flash / reasoning_effort=max）
批次：收尾-3 全量变异闸（113 锚整跑 + 还原核验）
日期：2026-12-07
写域：reports/fix-close-3-fullgate.md（唯一写入）；lib/、test/、client.js 及其余全部只读
状态：已完成（后台 job 单次跑完，无中断、无分段）

## 一、结论

1. **抓取率 113/113**：113 锚全部「生效」且全部「被抓」；0 未生效、0 未抓到、0 环境性失败。闸日志末段原文「抓取率：113/113」。
2. **退出码 0**：闸自身输出「退出码 0：全部变异被抓，测试网有效。」；启动器记录的 node 退出码 rc=0，日志末行「=== full-gate end 2026-12-07T16:57:08+08:00 rc=0 ===」。
3. **耗时 44 分 09 秒**（16:12:59 起 → 16:57:08 止，含基线与环境自检）；平均约 23-24 秒/锚，与「87 锚约 40 分钟」基线的线性外推一致（113 锚理论外推约 52 分钟，实测略低）。
4. **未分段**：单次全量跑完，无中断、无 rc≠0、无环境性失败，不存在需要 `--only` 分段补跑的情形。
5. **还原核验通过**：闸内 113/113 锚均为「已写回原始内容，lib/ 指纹与初始一致；还原后复跑：全绿」；闸外 lib/ + test/ + client.js 共 58 个文件 sha256 与运行前逐一相同；插件目录污染检查 86 个受监视文件全部 ✓、0 ✗；另做还原后独立复跑 21 个常规套件，全部 rc=0、0 失败。
6. **运行期间无并发写入**：四个 10 分钟检查点（cp1-cp4）对 lib/、test/、client.js 的指纹巡检均为 SAME。

## 二、证据

### 2.1 运行环境与命令

- 命令：`node test/test-mutation.mjs`（全量，不带 `--only` / `--keep`），以后台 job 启动；完整输出（含起止时间与退出码）落 `/tmp/tmut-final-113.log`（3222 行 / 299300 字节）。
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control；node v24.21.0；插件目录即仓库根。
- 运行前锚点校验：`node test/test-mutation.mjs --check-anchors` → 「锚点校验：113/113 通过」（rc=0）。
- 环境自检：route-badge 目录 D:/software/dsh/bundles/dsh-subagent-route-badge 找到；隔离自检「每子进程独立 DSH_TP_HOME = ✓」（parent 未设置，child 为独立临时 HOME）。
- 并发写入核查：开工前系统内无其它 node 变异进程；本工位全程未执行任何 lib/、test/ 写操作（唯一写为本报告）。
- 基线（未变异副本）：21 个常规套件全部通过（「基线全绿，可以开始变异」）。其中带具体数字的口径：test.mjs 1752、test-client 1523、test-badge-client 505、test-integration 464、test-functional 21、test-late-service 12、test-agent-error 46、test-badge-sync 65、test-plan-gate 419、test-resume 56、test-tier-card 61、test-tier-command 93、test-tier-config 45、test-command-dispatch 85，均 0 失败；其余 7 套件输出为「? 通过 / 0 失败」口径，同样 0 失败。

### 2.2 进度检查点（每 10 分钟，日志增长与已完成锚数）

| 检查点 | 时间 | 已完成锚数 | 日志行数 | lib/test/client.js 指纹 |
| --- | --- | --- | --- | --- |
| cp1 | 16:24:10 | 29/113 | 807 | 一致 |
| cp2 | 16:34:17 | 55/113 | 1494 | 一致（cp2b 16:34:28 内联重算确认） |
| cp3 | 16:45:06 | 82/113 | 2198 | 一致 |
| cp4 | 16:55:18 | 108/113 | 2882 | 一致 |

段速：cp1→cp2 26 锚 / 10.1 分钟，cp2→cp3 27 锚 / 10.8 分钟，cp3→cp4 26 锚 / 10.2 分钟，约 23.3-24.0 秒/锚，全程无明显减速。

### 2.3 逐锚结果摘要（113 行）

命中套件数分布：1 个套件 76 锚、2 个 23 锚、3 个 10 锚、4 个 2 锚（M6、M26）、5 个 1 锚（M8）、14 个 1 锚（M16）。套件级红点合计 179（76×1+23×2+10×3+2×4+5+14=179），与日志「✗ 被抓」行数 179 一致；113 锚 × 21 套件 = 2373 行套件结果 = 179 红 + 2194 绿，数目闭合。

| 锚号 | 变异标题 | 抓到的套件（数量） | 还原后复跑 |
| --- | --- | --- | --- |
| M1 | 删除 single 降级（决策层） | 2（test/test.mjs, test/test-concurrency-count.mjs） | 全绿 |
| M2 | 效率 low 只改文案不改 mode（决策层） | 1（test/test.mjs） | 全绿 |
| M3 | 渲染层忽略 onlyFor（渲染层） | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M4 | range.max 与 concurrency 解耦（决策层） | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M5 | 读路径懒注册复活（P1-2） | 1（test/test-integration.mjs） | 全绿 |
| M6 | deepCap 的 high 分支漂移为 5（P1-6，锚已随 P1-2 单点化） | 4（test/test.mjs, test/test-integration.mjs, test/test-functional.mjs, test/test-concurrency-count.mjs） | 全绿 |
| M7 | 并发确认闸失效：把「在途≥1 就拦」改成永不拦（round-7） | 3（test/test.mjs, test/test-client.mjs, test/test-integration.mjs） | 全绿 |
| M8 | 并发确认闸过度拦截：已确认单路也被拦（round-7，锚随 v8 按 N 改写） | 5（test/test.mjs, test/test-client.mjs, test/test-integration.mjs, test/test-plan-gate.mjs, test/test-tier-ledger.mjs） | 全绿 |
| M9 | 进度硬闸失效：真并发 + 无 todo 也不再拦（round-8） | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M10 | 进度硬闸过度拦截：单路派发也拦（round-8） | 3（test/test.mjs, test/test-integration.mjs, test/test-functional.mjs） | 全绿 |
| M11 | turn/start 不再清理上一轮在跑记录（A-01 回归，round-9） | 2（test/test.mjs, test/test-plan-gate.mjs） | 全绿 |
| M12 | 占位 todo 绕过回归：isValidTodoPanel 只看条数不看 in_progress（E-02 回归） | 1（test/test.mjs） | 全绿 |
| M13 | 占位 todo 绕过回归：MIN_TODO_ITEMS 降为 1（E-02 回归） | 1（test/test.mjs） | 全绿 |
| M14 | 撤销 A-01 修复：turn/start 不再出清上一轮 run | 1（test/test.mjs） | 全绿 |
| M15 | 撤销 C3-02 修复：end 不按 runId 精确删除（退化为整表清空） | 1（test/test.mjs） | 全绿 |
| M16 | 撤销 A-02 兜底：关掉 TTL 孤儿回收 | 14（test/test.mjs, test/test-client.mjs, test/test-badge-integration.mjs, test/test-integration.mjs, test/test-functional.mjs, test/test-late-service.mjs, test/test-agent-error.mjs, test/test-concurrency-count.mjs, test/test-plan-gate.mjs, test/test-resume.mjs, test/test-tier-card.mjs, test/test-tier-command.mjs, test/test-tier-ledger.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M17 | 撤销 sanityCap 逃生阀：end 大面积丢失时永久锁死 | 1（test/test.mjs） | 全绿 |
| M18 | 完成提醒失效：subagent/end 不再记账（round-10） | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M19 | 完成提醒诱导谎报：失败也提示改成 completed（round-10） | 1（test/test.mjs） | 全绿 |
| M20 | D-02 恒真断言：删掉 gate.mjs 的 key===undefined 降级分支 | 1（test/test.mjs） | 全绿 |
| M21 | D-03 恒真断言：删掉 todo-gate.mjs 的 enabled 守卫 | 1（test/test.mjs） | 全绿 |
| M22 | 信封缺 role：注入的 user/message 会被官方校验拒绝（FIX6-MSGID） | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M23 | 信封缺 id：导致 stored session lacks an identified message（FIX6-MSGID） | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M24 | X15 轮起点：roundStartByEpoch 边界比较 >= 漂移为 > | 1（test/test-client.mjs） | 全绿 |
| M25 | 决策纪元：answered===true 不再写轮纪元（M13 拆分回归） | 1（test/test.mjs） | 全绿 |
| M26 | notify 恒定外层 store：去重 WeakMap 挪进 handler（每次新建→去重失效） | 4（test/test.mjs, test/test-integration.mjs, test/test-functional.mjs, test/test-tier-ledger.mjs） | 全绿 |
| M27 | NEW-1 回归：计划解析不到路数时回退推荐值 8（而非保守 1） | 2（test/test-concurrency-count.mjs, test/test-plan-gate.mjs） | 全绿 |
| M28 | W2-F-01 回归：不校验 approved === true（用户取消也写批准） | 1（test/test-plan-gate.mjs） | 全绿 |
| M29 | NEW-1 残留回归：串行计划不再收紧既有并发确认 | 2（test/test-plan-gate.mjs, test/test-tier-ledger.mjs） | 全绿 |
| M30 | tier-policy 单条白名单兜底失效（无匹配时不再用唯一路由） | 1（test/test-tier-policy.mjs） | 全绿 |
| M31 | tier-config TTL 失效：过期绑定仍被读回 | 1（test/test-tier-config.mjs） | 全绿 |
| M32 | W4-04 回归：/tier 忽略官方 enabled:false（把禁用白名单当可绑定清单） | 1（test/test-tier-command.mjs） | 全绿 |
| M33 | badge-sync 字段级 null 不再删除（「继承/清除」删不掉绑定） | 2（test/test-badge-sync.mjs, test/test-tier-command.mjs） | 全绿 |
| M34 | NEW-3 回归：只读单元识别失效（审计只读被误判为写冲突） | 1（test/test-concurrency-count.mjs） | 全绿 |
| M35 | 恢复死亡语义回归：max-tokens / refusal 不再算「未完成」 | 1（test/test-resume.mjs） | 全绿 |
| M36 | tier-state TTL 清扫失效：过期确认档位永不过期 | 1（test/test-tier-ledger.mjs） | 全绿 |
| M37 | Issue#3 冲突检测被删：依赖+显式并发混合语料不再产出信号对账事实 | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M38 | Issue#3 对账事实码未注册：mode.serial.dependentConflict 从 FACT_RULES 删除 | 2（test/test.mjs, test/test-integration.mjs） | 全绿 |
| M39 | Issue#4 重投判定被删：未确认提醒永不重投（提醒收件箱） | 1（test/test-integration.mjs） | 全绿 |
| M40 | Issue#4 投递计数不累计：count 恒 0 → 重投永不到上限（提醒收件箱） | 1（test/test-integration.mjs） | 全绿 |
| M41 | Issue#6 A0 执行者契约句被删：种子行不再要求逐路写明执行者（执行者分层） | 2（test/test-integration.mjs, test/test-plan-gate.mjs） | 全绿 |
| M42 | Issue#6 断流注入分支被删：该派不派命中后不再向 next() 追加提醒（只改 facts 不改上下文） | 1（test/test-integration.mjs） | 全绿 |
| M43 | Issue#6 A0+ 契约句模型档段被删：种子行不再要求写明每路模型档（模型档维度） | 1（test/test-plan-gate.mjs） | 全绿 |
| M44 | Issue#6 B0+ 面板档位显示分支被删：子代理实际路由不再可见（诚实呈现） | 1（test/test-client.mjs） | 全绿 |
| M45 | W1(M80) 计划「→」顺序链被删：节点表只剩节点没有顺序边（计划结构化解析） | 1（test/test-plan-gate.mjs） | 全绿 |
| M46 | W1(M81) 显式依赖边被删：「依赖 X、Y」不再连边（计划结构化解析） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M47 | W1(M82) 引导词漂移：「计划结构：」变「计划结构XX：」（fail-closed 必须抓到） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M48 | W1(M83) 批准分支不写 workflow：批准记录永远没有节点表（计划结构化解析） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M49 | W1(M84) 键缺席语义破坏：null 冒充键缺席（计划结构化解析） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M50 | W3(M45) artifact 五段契约注入段被删：放行回执不再携带五段要求 | 1（test/test-integration.mjs） | 全绿 |
| M51 | W3(M46) ARTIFACT_CONTRACT 常量删子段：单一文案源被静默截短 | 1（test/test-integration.mjs） | 全绿 |
| M52 | W2(锚A) 回执表段装配被删：/dispatch 不再追加计划结构表（呈现层） | 1（test/test-command-dispatch.mjs） | 全绿 |
| M53 | W2(锚B) 种子行结构契约句被删：计划引导不再要求附「计划结构」段（呈现层） | 2（test/test-integration.mjs, test/test-plan-gate.mjs） | 全绿 |
| M54 | W2(锚C) 表段前缀漂移：前导行不再是「计划结构（阶段-工位-模型档-依赖）：」（呈现层） | 1（test/test-command-dispatch.mjs） | 全绿 |
| M55 | W2(锚D) 表头漂移：四列表头不再是「阶段 \| 工位 \| 模型档 \| 依赖」（呈现层 · 回执侧红点已随表→树切换退役） | 1（test/test-plan-gate.mjs） | 全绿 |
| M56 | 修2(M1) 注入跳过提示分支被删：界面选择未生效时用户不再收到任何提示（注入跳过可见化） | 1（test/test-integration.mjs） | 全绿 |
| M57 | 修2(M2) 自检警示被关：check 报告不再列「路由固化」实例（注入跳过可见化） | 1（test/test-integration.mjs） | 全绿 |
| M58 | 修2(M3) 回执对账行被删：放行回执不再说明「路由固化，界面选择未生效」（注入跳过可见化） | 1（test/test-integration.mjs） | 全绿 |
| M59 | 修2(M4) 半开 schema 判据被删：只有 provider 或只有 model 的异常定义被误判 fixed（注入跳过可见化） | 1（test/test-integration.mjs） | 全绿 |
| M60 | 修2(M5) 会话节流被删：同会话每次派发都重发提示（注入跳过可见化） | 1（test/test-integration.mjs） | 全绿 |
| M61 | 修2(M6) 无选择早退收窄：null 不再显式早退（源码护栏 · 注入跳过可见化） | 1（test/test-integration.mjs） | 全绿 |
| M62 | W1(A) combinedOf 的 effort 拼接被删：绑定呈现不再透出 effort（tier 透出） | 1（test/test-tier-command.mjs） | 全绿 |
| M63 | W1(B) 「可直接指定」示例退回展示串：示例带 effort= 用户抄不进去（tier 透出） | 1（test/test-tier-command.mjs） | 全绿 |
| M64 | W2(1) 「派发 effort」三态行装配被删：check 报告不再给出派发 effort | 1（test/test-integration.mjs） | 全绿 |
| M65 | W2(2) effort 默认态文案漂移成假「继承」：无 effort 场景说谎 | 1（test/test-integration.mjs） | 全绿 |
| M66 | W2(3) tier 对账行装配被删：tier 绑定实际档对账静默消失（审计修 3） | 1（test/test-integration.mjs） | 全绿 |
| M67 | W2(4) tier 对账白名单守卫失效：对账行承诺注入方根本不会注入的 effort（审计修 3 诚实边界） | 1（test/test-integration.mjs） | 全绿 |
| M68 | W2(5) tier 对账无路由分支静默缺席：「未解析出白名单路由」诚实信息丢失（审计修 3） | 1（test/test-integration.mjs） | 全绿 |
| M69 | W3(1) modelTierNotice 提示注入被删：批准条目不再携带模型档缺失提示（软提示不拦截） | 1（test/test-plan-gate.mjs） | 全绿 |
| M70 | W3(2) 检测函数恒 false：多路无模型档也判「不需要提示」（软提示整体失效） | 1（test/test-plan-gate.mjs） | 全绿 |
| M71 | W3(3) 多路判据被删：单路计划也提示（误报面） | 1（test/test-plan-gate.mjs） | 全绿 |
| M72 | W3(4) 模型档痕迹检测被删：已写模型档仍提示（误报面） | 1（test/test-plan-gate.mjs） | 全绿 |
| M73 | W4(A1) deepEfforts 视图分支禁用：推理等级下钻不可达（deepEffort UI） | 1（test/test-badge-client.mjs） | 全绿 |
| M74 | W4(A2) 模型行 onActivate 不再携带当前 effort：同模型重选丢 reasoningEffort（deepEffort UI） | 1（test/test-badge-client.mjs） | 全绿 |
| M75 | W4(A3) 下钻行渲染条件恒假：「推理等级 ›」入口静默消失（deepEffort UI） | 1（test/test-badge-client.mjs） | 全绿 |
| M76 | W4(A4) writeDeepEffort 空串哨兵失效：「模型默认」清空被吞（deepEffort UI） | 1（test/test-badge-client.mjs） | 全绿 |
| M77 | W4(A5) deep 行 title 退回旧式：未指定不再标「模型默认」（deepEffort UI） | 1（test/test-badge-client.mjs） | 全绿 |
| M78 | W4(A6) 外壳 onSelectDeepEffort 接线删除：等级选择无处可写（deepEffort UI） | 1（test/test-badge-client.mjs） | 全绿 |
| M79 | W5(A) 多目标解析砍成只认第一目标：依赖 A、B、C、D 只建一条边（解析健壮性） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M80 | W5(B) 缩进树函数禁用：/dispatch 回执计划结构段变空（呈现层） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M81 | W5(D) 阶段行行首前缀漂移：├─/└─ 变 ├—/└—（呈现层） | 3（test/test-integration.mjs, test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M82 | W6(A) reason 文案退回旧词「显式指定」：全库统一漂移（文案可读化） | 3（test/test.mjs, test/test-integration.mjs, test/test-functional.mjs） | 全绿 |
| M83 | W6(B) 回执来源后缀退回「（显式指定）」：派发回执文案漂移（文案可读化） | 1（test/test-integration.mjs） | 全绿 |
| M84 | W6(C) 三件套提示判据删除：effort 被清时用户不再收到提醒（显式传参三件套） | 2（test/test-integration.mjs, test/test-functional.mjs） | 全绿 |
| M85 | W6(D) 白名单兜底提示退回旧词「本次显式指定的」：文案漂移（文案可读化） | 2（test/test-integration.mjs, test/test-functional.mjs） | 全绿 |
| M86 | W6(E) 三件套提示头退回旧词「显式指定了」：提示文案漂移（显式传参三件套） | 1（test/test-integration.mjs） | 全绿 |
| M87 | W6(F) 防坑句被删：check/suggest_concurrency 说明不再提示「与 reasoning_effort 同给」（显式传参三件套） | 1（test/test-integration.mjs） | 全绿 |
| M88 | 收尾-2(树接线 A) 回执树段装配被删：批准回执不再展示计划结构树 | 1（test/test-integration.mjs） | 全绿 |
| M89 | 收尾-2(树接线 B) 卡片「计划结构：」短段装配被删：并发确认卡丢树 | 1（test/test-integration.mjs） | 全绿 |
| M90 | 收尾-2(树接线 C) 卡片取数只读改读后即焚：确认卡把批准消费掉 | 1（test/test-integration.mjs） | 全绿 |
| M91 | 收尾-2(树接线 D) 前导行常量漂移：回执树与 /dispatch 不再逐字一致 | 1（test/test-integration.mjs） | 全绿 |
| M92 | 收尾-2(F2 N5a) inject 三件套句被删：跳过提示不再提醒同传 reasoning_effort | 1（test/test-integration.mjs） | 全绿 |
| M93 | 收尾-2(F2 N5b) check 三件套句被删：固化警示不再提醒同传 reasoning_effort | 1（test/test-integration.mjs） | 全绿 |
| M94 | 收尾-2(F2 N4) 回执行转义被删：恶意路由串原样带出闭合标签 | 1（test/test-integration.mjs） | 全绿 |
| M95 | 收尾-2(F2 N3) tier 对账澄清前缀被删：主行与实际派发的矛盾句消失 | 1（test/test-integration.mjs） | 全绿 |
| M96 | 收尾-2(F2 契约句)「依赖树」回退「依赖表」：种子句与新解析口径漂移 | 2（test/test-integration.mjs, test/test-plan-gate.mjs） | 全绿 |
| M97 | 收尾-2(F3 A) 单行多阶段切分被删：单行写法只认第一段 | 2（test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M98 | 收尾-2(F3 B) 括号三段式归位被关：provider/model·effort 不再拆 effort | 2（test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M99 | 收尾-2(F3 C) effort 单列归一被删：effort 混回模型档串 | 2（test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M100 | 收尾-2(F3 D) 退回「末段即 effort」旧猜法：裸括号末段被误当 effort | 1（test/test-plan-gate.mjs） | 全绿 |
| M101 | 收尾-2(F4 A) 列表解析分支被删：Markdown 嵌套列表写法不再解析 | 2（test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M102 | 收尾-2(F4 B)「依赖 阶段N 全部」展开被删：阶段全量依赖不再建边 | 2（test/test-plan-gate.mjs, test/test-command-dispatch.mjs） | 全绿 |
| M103 | 收尾-2(F4 C) 契约句纪律句被删：括号内只写模型档的约束消失 | 1（test/test-plan-gate.mjs） | 全绿 |
| M104 | 收尾-2(F5 A) 撤销空行终止：列表区越过空行继续吃缩进 bullet | 1（test/test-plan-gate.mjs） | 全绿 |
| M105 | 收尾-2(F5 B) 撤销散文/旧写法行终止：列表区跨段落续接 | 1（test/test-plan-gate.mjs） | 全绿 |
| M106 | 收尾-2(F5 C) 撤销缩进回退终止：同级 bullet 被误吃成工位 | 1（test/test-plan-gate.mjs） | 全绿 |
| M107 | 收尾-2(F6b G2)「N 不得紧邻阶段」护栏被删：阶段2 并发被读成 2 路授权 | 1（test/test-plan-gate.mjs） | 全绿 |
| M108 | 收尾-2(F6a G1) 结构推断分支被删：F4 列表计划不再解锁并发 | 1（test/test-plan-gate.mjs） | 全绿 |
| M109 | 收尾-2(F6a G3) 中文数字映射被删：两路/三路回落 unparsed | 1（test/test-plan-gate.mjs） | 全绿 |
| M110 | 收尾-2(F6a G1) 结构推断不解锁：lanes=2 但不 markConcurrencyConfirmed | 1（test/test-plan-gate.mjs） | 全绿 |
| M111 | 收尾-2(F6c 1) 源节点扣减被删：结构推断退回按工位数计数 | 1（test/test-plan-gate.mjs） | 全绿 |
| M112 | 收尾-2(F6c 2) 跨阶段入边被计入本阶段：真实并发被误判不授权 | 1（test/test-plan-gate.mjs） | 全绿 |
| M113 | 收尾-2(F6c 3) 并发阶段源节点数取累加而非最大：两阶段标并发被算成 4 路 | 1（test/test-plan-gate.mjs） | 全绿 |

### 2.4 未被抓 / 未生效 / 环境性失败锚号

- 未生效：无（113/113 块均输出「替换已生效（内容已改变）」）。
- 未抓到：无（明细表 113 行无「（未抓到）」；「⚠ 未被任何套件抓到」行 0 次）。
- 环境性失败：无（「⚠ 环境失败」行 0 次，「环境性失败（」行 0 次）。
- 结论：需要逐条列号的锚号为空集；不存在未被抓或未生效的锚。

### 2.5 还原与指纹核验

- 闸内自检：113/113 锚输出「还原：已写回原始内容，lib/ 指纹与初始一致；还原后复跑：全绿」；「插件目录污染检查（运行前后 sha256 比对）」覆盖 86 个受监视文件，全部 ✓、0 ✗。
- 临时目录：本闸工作目录 dsh-team-preflight-mutation-TFcT2k 与隔离探针 dsh-tp-mutation-probe-B61xjO 均已删除；16:00 后新增的 dsh-team-preflight-mutation-* 残留为 0。
- 闸外独立核验：
  - sha256 重算 lib/ 29 个 .mjs + test/ 28 个 .mjs + client.js 共 58 个文件，与运行前记录逐一相同（diff 为空）。
  - 还原后独立复跑 21 个常规套件：全部 rc=0、0 失败（通过数 1752/1523/505/86/464/21/34/12/19/46/65/87/419/56/61/93/45/39/57/57/85）。
  - git status 快照：初始 36 行 → 终态 37 行，唯一差异为新增未跟踪文件 `?? reports/fix-close-3-fullgate.md`（本报告），无既有文件状态变化。

### 2.6 异常检索记录

- 精确检索 `^   ⚠ |变异未生效|还原：✗|还原后复跑：✗|环境性失败（|插件目录被污染|退出码 [12]：` → 0 命中。
- 说明一：锚标题中含「未生效」「退出码」字样的行（如 M56、M58 的标题、断言文案）属测试文案原文，不是异常。
- 说明二：日志中多次出现「✗ 被抓  崩溃（退出码 1）」为变异后实现崩溃被套件捕获的形态，按闸设计计为「抓到」，不是失败；本次 113 锚全部按此判据计为抓到。
- 说明三：明细表 113 行、0 行含「（未抓到）」、0 行含「（环境失败）」；结论区仅「抓取率：113/113」与「退出码 0」两行。

## 三、文件

- 只读（一字未动）：lib/ 全部 29 个 .mjs、test/ 全部 28 个 .mjs、client.js；另 docs/、package.json、README.md、AGENTS.md、TODO.md、update.md 等仓库其它文件未触碰。
- 写入（唯一）：reports/fix-close-3-fullgate.md（本报告）。
- 仓库外临时产物（未入仓库）：/tmp/tmut-final-113.log（闸完整日志）、/tmp/tmut-checkpoints.txt（检查点记录）、/tmp/tmut-initial-fp.txt 与 /tmp/tmut-initial-hashes.txt（运行前指纹）、/tmp/tmut-final-hashes.txt（运行后指纹）、/tmp/tmut-anchor-table.md（逐锚表中间产物）、/tmp/tmut-postgate-suites.log（还原后独立复跑记录）、/tmp/gen-table.mjs（日志解析临时脚本）。
- git 视角：无跟踪文件变化；仅新增未跟踪的本报告。

## 四、决策

1. **不分段**：判据（抓取率 113/113 + 退出码 0）一次达成，无中断、无环境性失败，不触发 `--only` 分段补跑；按任务书「若中断或退出码非 0 才分段」执行，本次无此情形。
2. **后台 job + 10 分钟检查点**：按整跑型长任务纪律启动后台 job，每 10 分钟检查日志增长与已完成锚数（cp1-cp4），符合任务书进度检查点要求。
3. **检查点巡检方式**：fingerprint 巡检改为内联 sha256 重算（原 /tmp/fp-check.sh helper 在系统临时目录中被清理，未影响结论：cp2b 重算与 cp3、cp4 巡检均为 SAME）。
4. **还原核验双通道**：闸内自检（每锚还原 + 复跑、插件目录 sha256 污染检查）+ 闸外独立复跑 21 套件与 58 文件 sha256 比对，两者结论一致。
5. **异常处置**：无异常可处置；「崩溃（退出码 1）」按闸设计计为抓到，不另处置；全程未发生并发写入，未触发「发现并发写入立即记录并停止」。

## 五、未解决问题

1. 系统临时目录残留 32 个历史 `dsh-team-preflight-mutation-*` 目录（mtime 从 2026-11-30 至 2026-12-07 00:01），非本闸产生（本闸 16:00 后新增残留 0）；建议后续统一清理，非本批动作。
2. 全量闸耗时随锚数线性增长（本次 113 锚 44 分 09 秒）；锚表继续增长时，建议按 `--only` 分片或工程化并行（承接 reports/final-review-i7.md 未解决第 6 条）。
3. 还原后复跑仍未内置重试机制（承接 reports/final-review-i7.md 未解决第 8 条）；本次 0 抖动，但长跑负载下仍有瞬时抖动可能。
4. test/ 与 scripts/ 在 .gitignore（承接前例）：锚表与测试改动的入库依赖归档流程；本工位未改动该口径，仅提示。
5. 完整闸日志位于系统临时目录（/tmp/tmut-final-113.log），属仓库外易失证据；如需长期留存需 lead 决定归档方式（本工位写域不含归档动作）。

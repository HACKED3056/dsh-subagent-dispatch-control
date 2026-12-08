# gap-client —— G6 缺口用例实施报告（G6a scripts + G6b support）

- 工位：TEST-DOC G6（G6a 第一_pass task-55、G6b 第二_pass task-61、G6c 第三_pass task-62，owner i6-client）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control；HEAD 6014020；日期 2026-12-08；node v24.21.0
- 范围：G6a = scripts/pre-commit.mjs + scripts/test-counts.mjs 共 13 条缺口（I6-11 至 I6-23）；G6b = test/support.mjs 共 10 条缺口（I6-24 至 I6-33）；G6c = client.js + lib/index.js 共 10 条缺口（I6-01 至 I6-10，其中 I6-10 record-only）；来源 test/coverage/I6.md 第二节
- 交付物：test/test-gap-client.mjs（scripts 节 + support 节 + client/index 节）、test/coverage/G6.md、本报告（五段主体为 G6a；G6b 见第六节；G6c 见第七节）

## 一、结论

1. G6a 完成：13/13 缺口全部实现为可跑用例，新增 81 条断言（pre-commit 节 42 条，PC-01 至 PC-42；test-counts 节 39 条，TC-01 至 TC-39）。node test/test-gap-client.mjs 实跑 81 通过 / 0 失败，rc0，耗时 17 秒。
2. 零回归：本域既有套件复跑 test/test-client.mjs 1523 通过 / 0 失败、test/test-badge-client.mjs 505 通过 / 0 失败，与 I6 基线逐位一致。scripts/ 与既有 test/ 一字未改（git status 核查无修改）。
3. record-only 纪律执行：I6.md 的 9 条 P3 疑似问题只登记、不建用例；P3 级缺口 I6-16 因属可验证行为路径而建用例（PC-22/PC-23）。
4. 临时 fixtures 全部落 os.tmpdir() 并自动清理：主仓库无 hooks、无 fixture 残留；os.tmpdir 下 gap-* 残留抽查为 0。
5. G6b（task-61，support 10 缺口）与 G6c（task-62，client.js + lib/index.js 10 缺口）按 lead 指令未启动，等通知后在同一套件文件尾部追加。

## 二、证据

1. 实跑输出：`node test/test-gap-client.mjs` → 「=== G6a 结果: 81 通过, 0 失败 ===」，rc0，耗时 17 秒（/d/tmp/i6-gap-client.log 留存）。
2. pre-commit 覆盖证据（42 条，见 test/test-gap-client.mjs 的 [PC] 节）：临时 git 仓库 fixture 基线提交后逐场景 reset/clean；PC-01/02 正常通过；PC-03 至 PC-08 缺 update.md、缺 TODO.md、纯文档放行；PC-09 至 PC-12 无「## 」小节、顶部小节非本提交新增；PC-13 至 PC-19 三种数字格式通过、失败数非 0 拦截、裸 N/M 条件边界（行含 ASCII 字母不计入）；PC-20/21 锚号变化缺 N→M；PC-22/23 标题缺日期 warning 且 rc0；PC-24 至 PC-38 CLI 与安装（--help、未知参数、非 git 目录、--install 写 hook、幂等、覆盖保护、--force）；PC-39 至 PC-42 中文与空格路径、CRLF、暂存区删除 update.md 读取失败。
3. test-counts 覆盖证据（39 条，见 [TC] 节）：TC-01 至 TC-06 从 scripts/test-counts.mjs 源码抽取 parseCounts 后单测三种汇总行正则（显式格式 / 断言句格式 / 01 项格式）、混合时显式优先、未命中返回 null 对；TC-07 至 TC-12 runSuite 重活分支源码护栏（mktemp HOME、清理、timeout 300000、删除 NODE_OPTIONS / DSH_SUBROUTE_HOME / DSH_PROJCACHE_DIR）；TC-13 至 TC-18 清单一致性（SUITES 21 条、无重复、文件均存在、test:all 20 条、差集为 test/test-command-dispatch.mjs、BADGE_DIR 表达式）；TC-19 至 TC-25 临时插件树 + 21 个假套件端到端（表格 21 行、数字解析、汇总文案、HOME 独立且位于 os.tmpdir、运行后清理）；TC-26 至 TC-30 --json 结构；TC-31 至 TC-35 bad 判定与退出码（失败数非 0 / 无汇总行显示问号 / 子进程非零退出均 rc1）；TC-36 至 TC-39 BADGE_DIR 兄弟目录存在分支（23 行、含 01 参照源两行）。
4. 回归证据：test-client 1523 通过 / 0 失败、test-badge-client 505 通过 / 0 失败（均以临时 DSH_TP_HOME 运行）。
5. 清理证据：os.tmpdir 下无 gap-* 目录残留；主仓库 git status 无 scripts/、lib/、client.js、既有 test/ 的修改。
6. 覆盖登记：缺口 ID → 用例 ID → 断言数 → 状态的完整表见 test/coverage/G6.md 第二节；拆分为 G6a/G6b/G6c 的 task 与 blocked_by 链见第三节。

## 三、文件

只读清单（本_pass 未改一字）：

- scripts/pre-commit.mjs（321 行，机检逻辑与文案来源）
- scripts/test-counts.mjs（101 行，parseCounts/runSuite/SUITES 来源）
- package.json（test:all 与 test:* 清单对账，未改）
- 既有套件：test/test-client.mjs、test/test-badge-client.mjs（回归复跑）
- 参考文档：test/coverage/I6.md（缺口清单）、AGENTS.md（纪律）、update.md（未改）

写入清单：

- test/test-gap-client.mjs（新建，scripts 节 81 条断言；后续 G6b/G6c 在尾部追加）
- test/coverage/G6.md（新建，覆盖登记 + 归属裁定 + 拆分记录）
- reports/gap-client.md（本文件，G6a_pass 五段）

仓库外临时产物（自动清理，不入库）：os.tmpdir 下 gap-pc-*/gap-tc-* 临时 git 仓库与插件树（进程退出时删除）；/d/tmp/i6-gap-client.log、/d/tmp/i6-client-g6.log、/d/tmp/i6-badge-g6.log（实跑日志）。

## 四、决策

1. pre-commit 验证用「临时 git 仓库 + 脚本副本」fixture，而不是在 main 仓库构造 staged 状态：夹具仓库每场景 git reset --hard + git clean 复位，--install 只写夹具仓库 .git/hooks，主仓库零污染；路径统一走 node os.tmpdir()（不使用 MSYS /tmp 字面量）。
2. test-counts 的 parseCounts 用「源码抽取 + new Function」单测，不复制正则逻辑：避免测试与实现双份漂移（与 test-badge-integration 抽取 assertWireShape 的既有做法同款）。
3. bad 判定与退出码用「临时插件树 + 21 个假套件」端到端验证，而非 mock spawnSync：假套件即时退出，既不触发真实 21 套件整跑（遵守 lead 约束），又真实覆盖 bad 过滤与 process.exitCode 路径。
4. runSuite 的 mktemp HOME / env 清洗 / 300s 超时 / 清理分支用源码护栏断言（无法在秒级测试中真实等待 300s），并在端到端夹具中验证 HOME 隔离与运行后清理两项可快验行为。
5. record-only：9 条 P3 疑似问题不建用例，只在报告与本文件登记；不因 P3 把现状行为判为红灯。
6. test:all 缺 test-command-dispatch 只钉现状（TC-16/TC-17），不擅自改 package.json；是否补列由 lead 裁决。
7. G6b/G6c 不提前开工：写域与文件共享，按 blocked_by 链顺序执行，避免同一套件文件并发追加冲突。

## 五、未解决问题

1. record-only 的 9 条 P3 疑似问题维持未修：pre-commit 4 条（数字正则假阳性边界、锚号变化动词表偏窄、linked worktree 下 --install 路径未验证、失败输出信息量有限）；test-counts 3 条（spawnSync error 未单独提示、文件头「18 → 20」历史口径漂移、300s timeout 路径不可快测）；support.mjs 2 条（pass/fail 死变量、on 移除最后 handler 后 listeners 残留）——support 两条留给 G6b 复核定性。
2. pre-commit 的 linked worktree 安装场景（git rev-parse --git-path hooks 在 linked worktree 的相对/绝对形态）仍无测试；本_pass 的 --install 用例只覆盖主工作树形态，是否补测待 lead 裁决。
3. test-counts 真实 21 套件整跑的耗时与失败聚合行为不在本 gap 套件内验证（由 R 阶段全量回归覆盖）。
4. G6b（support 10 缺口）与 G6c（client.js + lib/index.js 10 缺口）待 lead 通知后启动；三_pass 完成后需由 R 阶段核对 test:all 是否纳入 test/test-gap-client.mjs（当前 package.json 未含该套件，属已知流程缺口）。

## 六、G6b_pass（test/support.mjs）

### 结论

1. G6b 完成：10/10 缺口（I6-24 至 I6-33）全部实现为可跑直测，新增 63 条断言（SP-01 至 SP-63）。node test/test-gap-client.mjs 实跑 G6a + G6b 合计 144 通过 / 0 失败，rc0，耗时 15 秒（G6a 81 条 + G6b 63 条）。
2. 零回归：test/test.mjs 复跑 1752 通过 / 0 失败，与 I6 基线逐位一致（support.mjs 是 test.mjs 的断言底座）。test/support.mjs 本体未改一字（support 只读），既有套件零修改。
3. record-only 纪律执行：support 的 2 条 P3 疑似问题（pass/fail 死变量、on 移除最后 handler 后 listeners 残留）不建用例；其中 on 移除后的行为只作为观测直测（SP-32/SP-33 验证 tail 非函数分支），不在本_pass 定性为缺陷。
4. 覆盖方式：直接 import test/support.mjs 的导出做直测，不复制 harness 逻辑、不改本体；[SP] 节追加在 G6a 节之后、汇总行之前，G6a 的 81 条断言与计数未变。

### 证据

1. 实跑输出：=== G6 结果（G6a + G6b）: 144 通过, 0 失败 ===，rc0，耗时 15 秒（/d/tmp/i6-gap-client-g6b.log 留存）。
2. 缺口→用例→断言数登记：test/coverage/G6.md 第二节 G6b 表（10 行，63 条断言：I6-24 6 条、I6-25 16 条、I6-26 5 条、I6-27 6 条、I6-28 3 条、I6-29 7 条、I6-30 7 条、I6-31 5 条、I6-32 4 条、I6-33 4 条）。
3. 分支覆盖要点：fakeCtx Proxy 的 get 抛错/has 陷阱/symbol 键/CORDIS_API 与 DECLARED（SP-01 至 SP-06）；服务矩阵 settings 缺失与 null 区分、projections present/missing/late 与读取计数、tools discovery、llm providers、agentTeams、systemPrompt（SP-07 至 SP-22）；inject 回调抛错吞掉与返回形态（SP-23 至 SP-27）；on disposer 移除与 waterfall 空链 tail 非函数返回 Promise（SP-28 至 SP-33，使用顶层 await）；effect mock（SP-34 至 SP-36）；fakeAgent options 分支（此前 0 使用）与无参/header/sessionId（SP-37 至 SP-43）；route 三助手边界与全角括号贪婪匹配（SP-44 至 SP-50）；deepFreeze 原始值/已冻结/嵌套（SP-51 至 SP-55）；checker 与 getCurrentSection 导出面直测（SP-56 至 SP-59）；FROZEN_CORPUS 24 条契约（SP-60 至 SP-63）。
4. 清理与污染证据：os.tmpdir 下 gap-pc-*、gap-tc-* 残留均为 0（精确前缀复核）；git status 无 scripts/、lib/、client.js、test/support.mjs、既有 test/ 的修改。
5. 回归证据：test.mjs 1752 通过 / 0 失败；G6a 基线 test-client 1523 与 test-badge-client 505 未受本_pass 影响（本_pass 未动 client.js 与 scripts）。

### 文件

只读清单（G6b 未改一字）：test/support.mjs（365 行，直测对象）、test/test.mjs（回归对象）、test/test-main-1..4.mjs（support 消费方，未改）、test/test-harness.mjs（checker 来源，未改）、既有套件与 scripts/ 全部。

写入清单：test/test-gap-client.mjs（追加 [SP] 节，文件从 431 行增至 569 行）、test/coverage/G6.md（追加 G6b 登记与证据）、reports/gap-client.md（本节）。

### 决策

1. 直测而非复制：support.mjs 的导出函数直接 import 调用，避免测试复制一份 harness 逻辑造成双份漂移；不改 support 本体。
2. 服务矩阵用 fakeCtx 选项逐一构造（projections 三态、uiSelection null、discovery、team、providers、systemPrompt、inject），覆盖 fakeCtx 内部分支而不依赖既有套件的间接使用。
3. waterfall 空链 tail 非函数分支返回 Promise，用顶层 await 断言 resolve 值，避免把异步语义写成同步假绿。
4. 追加顺序：G6b 节固定在 G6a 节之后、汇总行之前；G6a 的 81 条断言与用例 ID 不改动，只增不减。
5. 疑似问题仍只记录：support 两条 P3 观察不因 G6b 直测而升级为缺陷，保持 record-only，待后续需要时由 lead 裁决。

### 未解决问题

1. support.mjs:25-26 的 pass/fail 死变量仍存在（W7-006 拆分残留）；support.mjs 的 on 移除最后一个 handler 后 listeners[event] 仍保留组合函数——两条维持 record-only，本_pass 不做定性、不修本体。
2. G6c（task-62，client.js + lib/index.js 10 缺口）未启动，按 lead 指令等通知后再追加；三_pass 完成后由 R 阶段核对 test:all 是否纳入 test/test-gap-client.mjs。

## 七、G6c_pass（client.js + lib/index.js）

### 结论

1. G6c 完成：9/9 可实施缺口（I6-01 至 I6-09）实现，新增 37 条断言（CL-01 至 CL-37）；I6-10（lib/index.js 变异锚 0/113）按 record-only 登记给 V 阶段，不建用例。
2. G6 三_pass 收尾：全套件 181 通过 / 0 失败，rc0，耗时 16 秒（G6a 81 + G6b 63 + G6c 37）。
3. 零回归：test/test-client.mjs 1523 / 0、test/test-badge-client.mjs 505 / 0、test/test.mjs 1752 / 0 三套分别复跑，均与 I6 基线逐位一致；client.js 与 lib/index.js 本体未改一字，既有套件零修改。
4. 覆盖口径：client.js 按 Q5=A 只做 Node 侧模拟（最小 __ModuleLoader__ / React / document 替身）；lib/index.js 直测 Config 与 inject，config 透传与两段装配顺序采用「源码护栏 + 行为冒烟/顺序插桩」组合，badge 异步安装失败用注入 throw 的 fakeCtx 复现降级路径。
5. 新观察（record-only）P3-10：client.js:34 注释称 __test 保留 02 的 160 个键，实测面板 173 键（含 __badge 共 174），注释与实现漂移，本_pass 只登记不修。

### 证据

1. 实跑输出：=== G6 结果（G6a + G6b + G6c）: 181 通过, 0 失败 ===，rc0，耗时 16 秒（/d/tmp/i6-gap-client-g6c-final.log 留存）。
2. 缺口→用例→断言数登记：test/coverage/G6.md 第二节 G6c 表（10 行，9 条可实施缺口 37 条断言：I6-01 5、I6-02 5、I6-03 5、I6-04 7、I6-05 2、I6-06 4、I6-07 3、I6-08 4、I6-09 2；I6-10 record-only 0）。
3. 分支覆盖要点：合并 apply 双 section 隔离（slots.inject 第 1/2 次抛错分别命中徽标/面板，CL-01 至 CL-05）；__test 导出面 174 键与 __badge 接缝（CL-06 至 CL-10）；加载契约（无 loader 抛 TypeError、两次 load 独立 spec、factory 二次调用状态独立，CL-11 至 CL-15）；Config 默认值 180/300/3 与边界/非法值/键集合（CL-16 至 CL-22）；inject ['tools'] 与 name（CL-23/CL-24）；config 透传八处源码护栏 + 完整 config apply 冒烟（CL-25 至 CL-28）；badge 安装失败降级三条（CL-29 至 CL-31）；两段装配顺序四条（CL-32 至 CL-35）；Config fallback 源码护栏（CL-36/CL-37）。
4. 回归证据：test-client 1523 通过 / 0 失败、test-badge-client 505 通过 / 0 失败、test.mjs 1752 通过 / 0 失败（均以临时 DSH_TP_HOME 运行）。
5. 清理与污染证据：os.tmpdir 下 gap-pc-*、gap-tc-* 残留为 0；git status 无 client.js、lib/、scripts/、既有 test/ 的修改。

### 文件

只读清单（G6c 未改一字）：client.js、lib/index.js、test/test-client.mjs、test/test-badge-client.mjs、test/test.mjs、test/support.mjs 与其余既有套件、scripts/ 全部。

写入清单：test/test-gap-client.mjs（追加 [CL] 节，文件从 568 行增至 752 行）、test/coverage/G6.md（追加 G6c 登记与全_pass 汇总）、reports/gap-client.md（本节）。

### 决策

1. client.js 加载替身在本套件内独立实现（最小 loader/React/document），不 import 既有套件的内部 helper，避免改动 test-client/test-badge-client；Q5=A 口径下不做活体浏览器。
2. 合并 apply 隔离用「slots.inject 第 N 次抛错」序列定位 section（徽标先装配、面板后装配），一次夹具同时验证正向与反向隔离，且断言 apply 不向外抛。
3. I6-06 config 透传选择「八处源码护栏 + 完整 config 的 apply 冒烟」而非全链路阈值端到端：aging 阈值行为需构造未认领任务板与时钟推进，超出单 pass 20 分钟粒度，且 notice 侧阈值语义已由 test-integration §26.15 覆盖；本_pass 钉住入口接线与装配面不变。
4. I6-09 的 fallback 分支依赖模块级 BadgeConfig，无法在不改实现的前提下注入异常，按 I6 提案用源码护栏覆盖并如实标注。
5. I6-10 变异锚缺口按 record-only 登记，交给 V 阶段（117 锚全量闸之后另行评估），不在 G6 断言范围内。
6. P3-10 注释漂移只记录不修，不影响任何断言红灯。

### 未解决问题

1. I6-06 的阈值端到端（未认领老化提醒按传入 unclaimedWarnSeconds/reRemind* 触发）仍只有源码护栏 + 装配冒烟；若 lead 要求行为级，需要另开小 pass 构造任务板 aging 夹具。
2. I6-10（lib/index.js 变异锚 0/113）待 V 阶段评估是否补锚；G6 三_pass 不涉及变异表。
3. P3-10（client.js:34 注释 160 键与实际 173 键漂移）未修，维持 record-only。
4. test:all 仍未包含 test/test-gap-client.mjs（R 阶段已按流程缺口登记；本_pass 不改 package.json）。
5. G6 域三_pass 至此收尾：G6.md 已含全_pass 汇总与拆分记录（G6a 81 + G6b 63 + G6c 37 = 181），后续由 R 阶段做全量回归与三方数字对账。

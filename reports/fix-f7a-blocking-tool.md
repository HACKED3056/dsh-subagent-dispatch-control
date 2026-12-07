# F7a 报告：AGENTS.md 补「阻塞式工具前置声明」纪律

## 一、结论

1. **落地完成（1 个验收块）**：AGENTS.md 三节「派发与并发纪律」内，在「提问纪律」（L55-56）之后、
   「无人值守决策规则」（现 L63-65）之前新增 1 条 bullet，占**新行 L57-L62**（6 个渲染行，bullet 起始行 L57）。
2. **纯新增、既有零改动**：`git diff --numstat` = **6 insertions / 0 deletions**，单 hunk
   （`@@ -55,4 +55,10 @@`）。另用脚本硬核验：把新增 6 行从现文件剔除后与 `git show HEAD:AGENTS.md`
   **逐字节完全一致**，既有 32 条 bullet 行**逐行字符串相同**（不是只靠 diff 观感）。
3. **条数 38 → 39**。计数口径沿用本仓库既往审计口径（A1 → F1 → 收尾-1a 一脉）：
   **32 条 bullet + 4 条白名单编号项 + 2 段一、节总则散文 = 38 条**，新增 1 条 bullet 后
   **33 + 4 + 2 = 39 条**。既往上限「≤38」相应放宽到 39，属本任务书明文授权（见四、决策 6）。
4. **依据经源码核实，非转述任务书**：插件闸的 90 秒提问超时确为 `lib/facts-store.mjs:61`
   `ASK_TIMEOUT_MS = 90_000`，调用点只有两处——`lib/tools.mjs:3287`（suggest_concurrency 提问）与
   `lib/command.mjs:334`（/tier 选择器确认链）；宿主 `ask_user_question` 在插件侧无任何握手
   （`lib/services.mjs:257` 明言「与宿主 ask_user_question 不互通」）。因此「90 秒闸管不到宿主工具」成立。
5. **宿主侧取证有超出任务书预期的发现**（直接决定报修文本怎么写，见二、7）：DSH 的 user-questions
   文档载明 timed 模式**默认 `timeout=120` 秒**并有 pending 语义，但**legacy 阻塞 schema 是无限期等待**；
   本会话拿到的 `ask_user_question` schema 只有 id/question/header/options/multi_select、**没有 timeout 字段**
   ——即本机处于 legacy 模式，等待**本就无上限**。所以「标称超时与实测不符」的准确表述是
   「文档里的 timeout 属 timed 模式，实际生效的 legacy 模式无该字段」，而非「有超时但没触发」。

## 二、证据

### 2.1 插入点行号（改前 / 改后对照）

| 位置 | 改前（HEAD） | 改后（工作树） | 变化 |
| --- | --- | --- | --- |
| 提问纪律（首行） | L55-56 | L55-56 | 未动 |
| **阻塞式工具前置声明（新增）** | — | **L57-L62** | 新增 6 行 |
| 无人值守决策规则（首行） | L57-59 | L63-65 | 整体后移 6 行 |
| 阻塞纪律（首行） | L60-61 | L66-67 | 整体后移 6 行 |
| 进度面板纪律（首行） | L62-63 | L68-69 | 整体后移 6 行 |
| 全文件行数 | 128（129 含末尾空行） | 134（135） | +6 |

### 2.2 git diff 原文（唯一 hunk，纯新增）

```
$ git diff --numstat -- AGENTS.md
6       0       AGENTS.md

$ git diff -U2 -- AGENTS.md
@@ -55,4 +55,10 @@
 - 提问纪律：计划阶段出现任何不明确，必须先向用户提问，不得猜测；提问是计划阶段的义务，
   不是可选项。
+- 阻塞式工具前置声明：宿主的 ask_user_question 等待用户回答期间主模型无输出通道（2026-12-07
+  实测阻塞 2 小时 25 分未退出：宿主工具无计时退出，插件闸的 90 秒提问超时只覆盖
+  suggest_concurrency 与确认链，管不到宿主工具）。调用前必须先发一条普通消息声明「即将提问 X，
+  你回答前我无法行动」；能等答案的决策优先在普通消息里提问并结束本轮（会话显示空闲可打断），
+  仅当必须当场拿到答案才用阻塞工具。插件闸（suggest_concurrency、确认链）自带 90 秒超时与
+  重弹卡，无需此声明。
 - 无人值守决策规则：用户已授权全程无人工参与的长跑，不明确按仓库文档为准；文档冲突或空白
   处取更保守方案，写入决策记录后继续；确实无法判定的记为 open question，不阻塞、不等待
```

### 2.3 「既有 38 条零改动」硬核验（脚本，不靠观感）

```
拟剔除行数: 6                       # 现文件第 57-62 行
首行: - 阻塞式工具前置声明：宿主的 ask_user_quest
末行:   重弹卡，无需此声明。
剔除后与 HEAD 完全一致: true         # 逐字节比较，非 diff 文本比较
HEAD 字节: 11035 当前字节: 11693
HEAD 行数: 129 当前行数: 135
HEAD bullet 数: 32 剔除后 bullet 数: 32 逐行相同: true
```

### 2.4 条数口径（38 → 39）

| 项 | 改前 | 改后 | 命令口径 |
| --- | --- | --- | --- |
| bullet | 32 | 33 | `grep -c '^- ' AGENTS.md` |
| 白名单编号项 | 4 | 4 | `grep -cE '^[0-9]+\. ' AGENTS.md` |
| 一、节总则散文段 | 2 | 2 | 一、节「主模型 = 决策…」与「白名单之外的一切…」两段 |
| **合计** | **38** | **39** | 32+4+2 → 33+4+2 |

口径来源：reports/audit-verify-docs-2.md 2.1（38 = 32 bullet + 4 白名单编号项 + 2 段总则）、
reports/fix-close-1a-agents.md 2.3（36 → 38 同口径：bullet 32 + 编号项 4 + 散文 2）。

### 2.5 文案纪律核验

```
全角感叹号: 0 处（U+FF01 计数）
半角感叹号: 0 处（U+0021 计数）
emoji: none
中文占比行数: 6 / 6
显示宽度序列: 91,79,94,92,89,22   # 与三节既有行宽 84-99 同档
```

### 2.6 插件闸 90 秒覆盖范围（源码核实）

| 事实 | 出处 | 原文要点 |
| --- | --- | --- |
| 超时常量 90 秒 | `lib/facts-store.mjs:61` | `export const ASK_TIMEOUT_MS = 90_000` |
| deadline 原语 | `lib/facts-store.mjs:92` | `askWithDeadline(questions, request, timeoutMs)`，自己 Promise.race 兜底，防「接受请求但永不 resolve」 |
| 调用点一 | `lib/tools.mjs:3287` | `const asked = await askWithDeadline(questions, request, ASK_TIMEOUT_MS)`（suggest_concurrency 并发确认卡） |
| 调用点二 | `lib/command.mjs:334` | `const asked = await askWithDeadline(questions, request, askTimeoutMs)`（/tier 选择器确认链） |
| 门禁与宿主工具不互通 | `lib/services.mjs:257` | 「E-04：并发数是唯一由本插件卡片解锁的信息，与宿主 ask_user_question 不互通」 |

结论：插件能在自己两处提问上兜住 90 秒，对宿主工具调用没有任何拦截或计时能力。

### 2.7 宿主侧取证（报修依据，实测 + 文档）

读取方式与限制：运行时给出的 checkout 路径 `D:\software\dsh\resources\app.asar\dsh\` 是 asar **归档内路径**，
不能当目录读；本工位改为对 `D:\software\dsh\resources\app.asar`（200 MB，只读）做二进制定位
（字节偏移约 117241422 起为用户提问工具的文档与实现片段）。因此**给不出文件名与源码行号，只给字节偏移**，
如实记录在未解决问题第 5 条。

从该片段读到的原文要点：

| 事实 | 原文（摘） |
| --- | --- |
| 存在两套 schema | 「随附 preset 会公开原有的阻塞式 `ask_user_question` schema。自定义 Cordis 行设置 `mode: timed` 后，会切换到包含问题 id、提示语、标题、选项、多选标志、`timeout` 与待处理结果的异步 schema」 |
| timed 模式默认 120 秒 | `function registerTimedAskUser(ctx, timeout = 120)`；「可选的单次调用 `timeout` 以秒为单位；如果没有回答就无法安全继续，请使用 `-1`。超时绝不表示批准」 |
| timed 到期不挂起 | 「有限时长的 timed 调用若没有 answerer，则在到期后返回 pending」「计时到期的调用返回 `{"pending":true,"callId":...}`」 |
| **legacy 无限期** | 「**Legacy 调用和 `timeout: -1` 调用会等待回答或取消**」 |
| timeout 校验范围 | `validateTimeout`：必须为 -1 或 1 到 2147483 之间的正整数（秒） |

本会话实际拿到的 `ask_user_question` schema 字段：`header`、`id`、`question`、`options`（含 label/description）、
`multi_select`——**无 `timeout` 字段**。即本机加载的是 legacy 阻塞 schema，等待无上限，与 2026-12-07
实测「阻塞 2 小时 25 分未退出」的方向完全吻合。

### 2.8 宿主报修建议文本（报 DSH 官方，可直接提交）

> **标题**：ask_user_question 在 legacy 阻塞 schema 下无超时退出与 pending 语义，等待可无限期
>
> **现象**：2026-12-07 一次 `ask_user_question` 调用持续阻塞 2 小时 25 分未返回，调用方（主模型）在
> 等待期间没有任何输出通道，也无法自行中断；页面显示「正在调用工具 2 小时 25 分 50 秒」。
>
> **与文档的差异**：user-questions 文档载明 timed 模式有 `timeout`（`registerTimedAskUser` 默认 120 秒），
> 到期返回 `{"pending":true,...}` 而非挂起；同时载明「Legacy 调用和 `timeout: -1` 调用会等待回答或取消」。
> 本机实际加载的工具 schema 不含 `timeout` 字段，属 legacy 模式——因此文档中存在的 120 秒默认超时
> 在本机不生效，等待确为无限期。用户观感即「标称有超时、实测永不超时」。
>
> **建议**：
> 1. 让 legacy 阻塞 schema 也具备上限或 pending 语义（超时返回 pending 结果而非永久挂起）；
> 2. 或在文档与工具描述里醒目标注「legacy 模式无超时，等待可能无限期」，避免上层误判；
> 3. timed 模式提供可配置默认超时并使其成为默认，工具 schema 稳定暴露 `timeout` 字段；
> 4. 等待期间向客户端暴露「仍在等待」的可见状态（至少可被调用方感知），并保留可编程取消
>    （AbortSignal 或调用 id 取消）以返回可辨识结果。
>
> **影响面**：任何走 legacy 阻塞 schema 的交互都可能无限期挂起；上层若无外部计时就无从声明阻塞，
> 只能靠用户手动打断。

## 三、文件

### 只读清单（读取但未修改）

- AGENTS.md（`git show HEAD:AGENTS.md` 基线版，用于零改动核验）
- lib/facts-store.mjs（L55-100：ASK_TIMEOUT_MS / askWithDeadline 注释原文）
- lib/tools.mjs（L3276-3292：suggest_concurrency 提问调用点）
- lib/command.mjs（L45、L310、L334、L432：/tier 确认链调用点）
- lib/services.mjs（L257-260：与宿主 ask_user_question 不互通的既有注释）
- reports/audit-verify-docs-2.md、reports/fix-close-1a-agents.md、reports/fix-f1-docs-hook.md（条数口径出处）
- .gitignore（确认 reports/ 未被忽略，报告随仓库入库）
- D:\software\dsh\resources\app.asar（200 MB，仅二进制只读定位，未改动）

### 写入清单

| 文件 | 改动 |
| --- | --- |
| AGENTS.md | +6 行 / -0 行，三节新增 1 条 bullet（L57-L62） |
| reports/fix-f7a-blocking-tool.md | 本报告（新建） |

写域核对：未触碰 lib/、client.js、test/、scripts/、docs/、README.md、TODO.md、update.md
（`git status --porcelain` 仅 ` M AGENTS.md` 与本报告未跟踪项）。

## 四、决策

1. **文案照任务书目标文案落地，只做折行**：逐句比对未增删语义——仍是「无输出通道 + 实测依据内嵌 →
   调用前先发普通消息声明 → 能等答案的优先普通消息提问并结束本轮 → 仅必须当场拿答案才用阻塞工具 →
   插件闸自带 90 秒无需此声明」五段结构。折行宽度 91/79/94/92/89/22，与三节既有 84-99 同档。
2. **位置严格按任务书**：插在「提问纪律」与「无人值守决策规则」之间，**没有**挪到既有「阻塞纪律」
   （现 L66-67）旁边。理由：a) 任务书明确该插入点；b) 验收要求「既有 38 条零改动」，移动既有条目即违约。
   语义上也自洽：新条与「提问纪律」同族（何时该提问、怎么提问），既有「阻塞纪律」管的是已经等进去之后的声明。
3. **「90 秒」写「只覆盖 suggest_concurrency 与确认链」**：与实际两处调用点一致（suggest_concurrency 提问、
   /tier 选择器确认链）；不写成「覆盖所有插件提问」以免夸大。精确调用点行号已列在 2.6。
4. **不复述插件文案原文**：正文只出现机制名（ask_user_question、suggest_concurrency、确认链）与常量语义
   （90 秒、重弹卡），未引用任何插件提示句字面文本，符合文件头「只写要求、意图与边界，机制细节查机制名」体例。
5. **报修措辞取「模式差异」而非「超时失效」**：宿主文档里 timeout 与 pending 都真实存在，只是绑定在 timed 模式；
   若笼统写「标称超时失效」会误导官方排查方向。2.8 的文本按「legacy 无超时 + timed 有 120 秒默认」如实分层陈述。
6. **条数上限放宽如实登记**：既往口径上限 ≤38，本条使其到 39。任务书原文「条数 38→39，上限相应放宽并在报告
   说明」即为授权来源，本报告 2.4 给出完整计数口径便于终审复核。
7. **报告随仓库入库**：reports/ 未被 .gitignore 覆盖（已用 `git check-ignore` 验证），本报告与既有 39 份报告
   同目录同格式（五段）。

## 五、未解决问题

1. **宿主报修尚未对外提交**：本工位只产出 2.8 的文本，仓库内没有向 DSH 官方提交 issue 的通道与授权；
   建议 lead 决定提交渠道（官方仓库 issue 或反馈入口）后落笔。
2. **插件侧没有任何机制兜底**：AGENTS.md 这条纪律只能靠自觉，插件管不到宿主工具。若要机制化，
   可行方向是在 `tools/execute` 瀑布里检测 `ask_user_question` 调用并注入一条前置提醒（属插件改动，
   涉及 lib/inject.mjs 或 tools.mjs，本次写域外，需另派工位并评估对既有 113 锚与套件数字的影响）。
3. **「等待期间主模型无输出通道」未做可复现计时实验**：该结论来自用户实证（截图 2 小时 25 分 50 秒）与
   宿主机制文档推断（legacy 调用等待回答或取消），本工位无法安全复现长时间阻塞，未取得自测数据。
4. **两条阻塞相关纪律的边界表述**：新增「阻塞式工具前置声明」（L57-62）与既有「阻塞纪律」（L66-67）
   在「等待超 10 分钟须声明」这一层有措辞重叠——前者管「调用前预防」，后者管「等待中声明」，无逻辑冲突，
   但未在文件中显式写出分工。是否合并/互相引用，留给 lead 裁决（若合并会动既有条目，超出本次零改动约束）。
5. **宿主取证的粒度限制**：asar 只能二进制 grep，2.7 的引用给不出文件名与行号（仅有字节偏移约 117241422）；
   仓库已有 `scripts/extract-host-runtime.mjs` 可抽出 `.host-runtime/`（该目录在 .gitignore，出库走脱敏流程），
   若官方报修需要精确出处，建议由 lead 决定是否抽运行时取证。
6. **本会话 legacy 模式的判定依据**是「工具 schema 无 timeout 字段」这一间接证据；未直接读取宿主 profile 的
   user-questions 插件配置行。若需坐实「为何是 legacy」，需读 profile 配置（属宿主侧文件，本次未触碰）。

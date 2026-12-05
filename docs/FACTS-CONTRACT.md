# 阶段 2 契约：结构化 facts（根因 A）

> **状态：已冻结。** 本文件是阶段 2 的唯一裁决依据。
> A/B/C/D/E 五个执行者之间**不得口头协商改契约**；有异议报 lead 裁定。
> 冻结时间：2026-11-19（§6 INV-1 已于同日勘误，见该节）
> 基线（2026-11-28 实跑，数字由 `scripts/test-counts.mjs` 生成）：单元 `test.mjs` **1752 通过 / 0 失败**、集成 `test-integration.mjs` **388 通过 / 0 失败**。
> 备份：~/.dsh/plugins/dsh-team-preflight.bak-stage2-2026-11-19T01-24-27/

---

## 0. 为什么改（现场证据，非推测）

三处现行矛盾，均由「文案在决策过程中生成 + 事后正则回删」导致：

| # | 任务 | 现象 |
|---|---|---|
| 1 | 并发检查这 1 个文件 | 结论「不派发」，理由仍写「检测到可并行信号（并发）→ **可同时开工**」 |
| 2 | 并发深度审查这些模块的架构 | 结论「串行」，理由仍写「检测到并行意图但未给出数量 → **按保守值摊派**」（回删正则漏网） |
| 3 | 审查这 8 个模块的架构设计，每个都要深度分析 | 理由段同一事实说两遍（决策 1 与决策 2 各推一条） |

**结构性解法**：决策层只产出 facts（无中文），渲染层按**最终** mode 过滤后生成文案。
结论改变 = 重新渲染 ⇒ 过期文案在结构上不可能存在 ⇒ 删除全部散文正则。

---

## 1. verdict 新形状

    {
      mode: 'serial' | 'parallel' | 'single',
      concurrency: number,                    // 最终值
      concurrencyRange: { min: number, max: number },  // min = 可下调下限；max = 推荐值
                                            //   parallel 时恒有 max === concurrency（定理，见 §9）；serial/single 为 1
      batches: number,
      efficiency: 'high' | 'moderate' | 'low' | 'neutral' | 'negative',
      efficiencyGain: number | null,          // 新增：加速比（number，非文案）
                                            //   parallel → number
                                            //   serial 且由效率降级而来（efficiency==='low'）→ 保留原 gain（number）
                                            //   serial 本来就走串行（efficiency==='neutral'）→ null
                                            //   single → null
      writeRisk: 'none' | 'low' | 'medium' | 'high',
      modelTier: 'cheap' | 'standard' | 'deep',
      confidence: 'high' | 'medium' | 'low',
      facts: Fact[],                          // 新增：唯一过程证据
    }

**删除字段**（已核实仅被 index.js 的 buildConcurrencyReport 消费，test.mjs 零引用）：
reasons / warnings / efficiencyNote / writeRiskNote / splitHint

**不变**：scoreTask(task) 签名、dimensions 形状、所有启发式数值。
同一输入下 mode / concurrency / concurrencyRange / batches / efficiency / writeRisk /
modelTier / confidence 必须与改造前**逐值相等**。

---

## 2. Fact 形状与铁律

    { code: 'mode.parallel.signal', words: ['批量'] }
    { code: 'concurrency.scaleOverCap', subtasks: 50, cap: 8 }
    { code: 'efficiency.downgraded' }

**铁律 1（证据而非文案）**：fact 只携带**输入证据**，禁止任何中文散文。
- 允许的 payload 键（白名单，仅此 7 个）：words / parallelWords / subtasks / cap / gain / scatter / deep
- 允许的中文字符串值：仅 words 与 parallelWords 数组内的元素（用户原文关键词）
- 禁止：箭头、顿号、括号等排版字符出现在任何 fact 字段里

**铁律 2（数字单一真相源）**：所有「N 路 / N 批 / N×」一律由渲染层从**最终 verdict** 插值。
fact 不得携带结论数字（concurrency / batches 绝不进 payload）。
唯一例外：cap（策略常量 8）与 gain（输入计算结果，不是结论）。

**铁律 3（改口必须显式）**：任何「先判并行、后改串行/single」的路径，都必须留下解释改口的 fact
（concurrency.singleUnit / efficiency.downgradeReason / efficiency.downgraded）。
被推翻的旧 fact 因 onlyFor 不匹配而不进入渲染。

---

## 3. 事实码全表（37 条，冻结）

字段说明：
- bucket：reason → 理由列表；warning → 注意列表；note → 紧跟在标量标签下的缩进说明
- onlyFor：**最终** mode 白名单；「—」表示不限
- supersededBy：若这些 code 同时存在，本条不渲染（声明式去重，非正则）

插值约定（写作 $W / $parallelWords / $C / $G / $M / $Gmin，实现时替换为模板变量）：
- $W = fact.words.join('、')（最多 3 个，由决策层截断）
- $parallelWords = fact.parallelWords.join('、')（最多 3 个，由决策层截断；缺省时实现兜底为「并行」）
- $C = 最终 verdict.concurrency
- $G = verdict.efficiencyGain.toFixed(1)
- $M = 最终 verdict.concurrencyRange.min
- $Gmin = fact.gain.toFixed(1)（**按 min 计算的加速比**；不得用 verdict.efficiencyGain —— 那是按 c 计算的）

| # | code | bucket | onlyFor | supersededBy | payload | 渲染文案（逐字） |
|---|---|---|---|---|---|---|
| 1 | mode.serial.explicit | reason | serial | — | words | 用户明确要求串行（$W）→ 不并发 |
| 2 | mode.serial.dependent | reason | serial | — | words | 检测到依赖信号（$W）→ 子任务需按序执行 |
| 3 | mode.serial.dependentMedium | reason | serial | — | words | 检测到阶段性依赖（$W）→ 建议小批串行 |
| 4 | mode.parallel.signal | reason | parallel | — | words | 检测到可并行信号（$W）→ 可同时开工 |
| 5 | mode.parallel.scale | reason | parallel | concurrency.byScale | subtasks | 任务规模 ${subtasks} 项，且无强依赖信号 → 适合并行 |
| 6 | mode.single.noSignal | reason | single | — | — | 未检测到明确的并行或依赖信号，且规模不足以摊派 |
| 7 | serial.rationale | reason | serial | — | — | 串行执行：并发会因等待前序输出而空转 |
| 8 | serial.explicitRequest | reason | serial | — | — | 按你的要求串行执行：不并发，按顺序逐个处理 |
| 9 | concurrency.byScale | reason | parallel | — | subtasks | 规模 ${subtasks} 项且无强依赖 → 按规模摊派并发 |
| 10 | concurrency.scaleOverCap | warning | parallel | — | subtasks,cap | 规模 ${subtasks} 超过建议上限 ${cap}，多出的部分建议分批；单批过大时主会话中转成本会吃掉并行收益 |
| 11 | concurrency.singleUnit | reason | single | — | — | 只有 1 个可派发单元 → 并发无意义，主会话直接做 |
| 12 | concurrency.defaultThree | reason | parallel | — | — | 检测到并行意图但未给出数量 → 按保守值摊派 |
| 13 | concurrency.noCount | warning | parallel | — | — | 任务描述里没有数量词，建议在描述里写明「N 个 X」以便精确估算 |
| 14 | concurrency.deepCap | reason | parallel | — | deep | 难度较高 → 单批并行度上限 $C（深度任务协调成本更高） |
| 15 | tier.deep | reason | — | — | words | 检测到高思考难度信号（$W）→ 建议用深度模型 |
| 16 | tier.standard.medium | reason | — | — | — | 中等思考难度 → 用标准档即可 |
| 17 | tier.cheap | reason | — | — | words | 检测到操作型强信号（$W）且无难度信号 → 建议用便宜快速的模型 |
| 18 | tier.standard.mixed | reason | — | — | — | 检测到操作型信号，但也存在难度信号 → 保守用标准档 |
| 19 | tier.standard.none | reason | — | — | — | 未检测到明显难度信号 → 用标准档 |
| 20 | tier.unknownTaskType | warning | parallel | — | — | 只给出了数量、未说明任务类型：并发数可参考，但模型档只能按标准档猜测。建议在描述里补「做什么」（如「审查」还是「重命名」），才能判断该用深度档还是便宜档 |
| 21 | gap.deepScatter | reason | parallel | — | scatter | scatter=high →（补齐原四维表缺口：散乱高+难度高 → 并行但收敛并发、升级模型档）；scatter=none →（规模大 + 深度任务 → 并行但收敛并发、升级模型档） |
| 22 | gap.deepScatterCap | warning | parallel | — | scatter | scatter=high → 散乱度高且难度高：并发收敛到 $C（深度任务单路耗时长，并发过多会让主会话长时间等待；宁可少并行也不要假并行）<br>⚠ 注意：$C 后**没有「路」字**，断言时用 `收敛到 \d+` 而非 `收敛到 \d+ 路`（见 §6 勘误 2）；scatter=none → 规模大且难度高：并发收敛到 $C（括号内全文同上） |
| 23 | efficiency.single | note | single | — | — | 不派发：派发成本高于任务本身 |
| 24 | efficiency.serialNeutral | note | serial | — | — | facts 含 serial.explicitRequest → 「串行：按你的要求不并发」；否则 → 「串行：并发无收益（子任务有先后依赖）」 |
| 25 | efficiency.high | note | parallel | — | — | 约 $G× 加速，协调成本可接受 → 值得并发 |
| 26 | efficiency.moderate | note | parallel | — | — | 约 $G× 加速，但协调成本占比不低 → 可并发，收益中等 |
| 27 | efficiency.downgraded | note | serial | — | — | 加速比仅约 $G×，而协调成本高 → 并发收益为负，建议串行 |
| 28 | efficiency.downgradeReason | reason | serial | — | — | 虽然规模与散乱度允许并发，但效率评估为低（约 $G× 加速 < 协调成本）→ 最终建议串行 |
| 29 | efficiency.downgradeWarning | warning | serial | — | — | 效率评估为「低」：原计划的并发协调成本会吃掉并行收益（约 $G×），已改为串行建议 |
| 30 | concurrency.rangeFloorLow | warning | parallel | — | gain | 若按区间下限 $M 路执行，效率会降为低（约 $Gmin× 加速）；建议至少 $C 路 |
| 31 | write.none | note | serial,single | — | — | 不并发，无写冲突 |
| 32 | write.high | note | parallel | — | — | 操作型任务会写文件，并发可能互相覆盖 —— 必须先划分各自的写入范围（writeScopes） |
| 33 | write.medium | note | parallel | — | — | 可能涉及写入，建议先确认各子任务改的文件不重叠 |
| 34 | write.low.analysis | note | parallel | — | — | 分析型任务以只读为主，写冲突风险低 |
| 35 | write.low.default | note | parallel | — | — | 未检测到写入型信号，默认按低风险处理（仍建议确认） |
| 36 | confidence.low | warning | — | — | — | 信号很少，这是粗略建议；任务描述写得越具体（做什么、几个、有无先后），判断越准 |
| 37 | mode.serial.dependentConflict | reason | serial | — | words,parallelWords | 信号对账：依赖推断（$W）与你显式表达的并行意图（$parallelWords）同时出现，可能是两段式指令（先串行阶段、后并行阶段）；本建议不作裁决，计划正文须显式写明路数 |

**efficiency 档位与 note 的对应**（决策层必须二选一，不得同时缺）：
high→#25 / moderate→#26 / low（降级后）→#27 / neutral（serial）→#24 / negative（single）→#23

---

## 4. 决策层 → 事实码映射表（A 的 1:1 移植清单）

| 原 concurrency.mjs 行（改造前） | 原 push | 新 code |
|---|---|---|
| 295 | reasons 用户明确要求串行… | mode.serial.explicit |
| 298 | reasons 检测到依赖信号… | mode.serial.dependent |
| 304 | reasons 检测到阶段性依赖… | mode.serial.dependentMedium |
| 806-814（Issue#3 新增） | reasons plan.reason='dependencyConflict'（mode 仍 serial）→ 信号对账：依赖推断（…）与你显式表达的并行意图（…）同时出现… | mode.serial.dependentConflict |
| 307 | reasons 检测到可并行信号… | mode.parallel.signal |
| 310 | reasons 任务规模 N 项… | mode.parallel.scale |
| 313 | reasons 未检测到明确的并行或依赖信号… | mode.single.noSignal |
| 329 | reasons 规模 N 项且无强依赖… | concurrency.byScale |
| 331-335 | warnings 规模 N 超过建议上限… | concurrency.scaleOverCap |
| 340 | reasons 只有 1 个可派发单元… | concurrency.singleUnit |
| 344 | reasons 检测到并行意图但未给出数量… | concurrency.defaultThree |
| 345 | warnings 任务描述里没有数量词… | concurrency.noCount |
| 348 | reasons 串行执行：并发会因等待前序输出而空转 | serial.rationale |
| 359 | reasons 检测到高思考难度信号… | tier.deep |
| 362 | reasons 中等思考难度… | tier.standard.medium |
| 365 | reasons 检测到操作型强信号… | tier.cheap |
| 369 | reasons 检测到操作型信号，但也存在难度信号… | tier.standard.mixed |
| 372 | reasons 未检测到明显难度信号… | tier.standard.none |
| 386-389 | warnings 散乱度高且难度高：并发收敛到… | gap.deepScatterCap |
| 392-396 | reasons（补齐原四维表缺口…）/（规模大 + 深度任务…） | gap.deepScatter |
| 412 | warnings 信号很少，这是粗略建议… | confidence.low |
| 429-432 | warnings 只给出了数量、未说明任务类型… | tier.unknownTaskType |
| 461 | reasons 难度较高 → 单批并行度上限 N… | concurrency.deepCap |
| 485 | efficiencyNote 不派发：派发成本高于任务本身 | efficiency.single |
| 488 | efficiencyNote 串行：并发无收益… | efficiency.serialNeutral |
| 521 | efficiencyNote 约 X× 加速，协调成本可接受… | efficiency.high |
| 524 | efficiencyNote 约 X× 加速，但协调成本占比不低… | efficiency.moderate |
| 527 | efficiencyNote 加速比仅约 X×… | efficiency.downgraded |
| 553-556 | reasons 虽然规模与散乱度允许并发… | efficiency.downgradeReason |
| 557-560 | warnings 效率评估为「低」… | efficiency.downgradeWarning |
| 586 | writeRiskNote 不并发，无写冲突 | write.none |
| 589 | writeRiskNote 操作型任务会写文件… | write.high |
| 592 | writeRiskNote 可能涉及写入… | write.medium |
| 595 | writeRiskNote 分析型任务以只读为主… | write.low.analysis |
| 598 | writeRiskNote 未检测到写入型信号… | write.low.default |
| 602-612 | splitHint 共 5 个 return（parallel 有数量 / parallel 无数量 / serial 显式 / serial 依赖 / single），即 4 类拆分文案 + single 兜底；serial 分支依赖 facts 里的 `serial.explicitRequest` | **不建 fact**，渲染层由 (mode, concurrency, batches, dimensions.scale.count) 直接算 |
| **544-552** | parallelReasonPattern / staleWarningPattern 正则回删 | **整段删除**，由 onlyFor + supersededBy 取代 |

**顺序要求**：facts 的 push 顺序必须与上表行号顺序一致（保证渲染出的理由顺序与今天相同）。

> **P2-7b 增补（2026-11-19）**：`concurrency.rangeFloorLow` 在效率评估之后、`write.*` 之前 push
> （对应本表位置：`efficiency.downgradeWarning` 之后、`write.none` 之前）。仅当最终
> mode=parallel 且 `concurrencyRange.min < concurrency` 且 `efficiencyOf(min)` 判定为 `low` 时出现。

> **执行者 A 已交付（2026-11-19）**：34 处 facts.push，顺序经脚本比对 **34/34 匹配**本表；
> 24 条语料 8 个标量字段与备份实现 **逐值相等**。此表转为回归基准。

---

## 5. 渲染层接口（B 实现，C 测试）

    // lib/messages.mjs
    export const FACT_RULES                       // { [code]: { bucket, onlyFor?, supersededBy?, text(fact, verdict) } }
    export function renderFacts(facts, verdict)   // → { reasons: string[], warnings: string[] }
    export function noteOf(facts, verdict, prefix?)  // → string；无则 ''
                                              //   契约初版签名是 noteOf(facts, bucket)，但报告需要两条 note
                                              //   （效率说明 + 写冲突说明，同在 note bucket）。实现为超集：
                                              //   noteOf(facts,'note') 按初版工作；
                                              //   noteOf(facts,verdict) 取首条并按最终 mode 过滤；
                                              //   noteOf(facts,verdict,'efficiency.'|'write.') 按 code 前缀取。
                                              //   过滤仍只走唯一的 visible()，不新增第二套判定。
    export function labelOf(level)                // high→高 medium→中 low→低 其它→—
    export function efficiencyLabel(efficiency)   // 现有 5 档中文标签
    export function writeRiskLabel(writeRisk)     // 现有 4 档中文标签
    export function tierLabel(modelTier)          // 深度档 / 标准档 / 便宜快速档
    export function confidenceLabel(confidence)   // 现有中文标签
    export function modeLine(verdict)             // 建议：并发 N 路 / 建议：串行（按序执行） / 建议：不派发（主会话直接做）
    export function rangeLines(verdict)           // 可下调至 min 路（推荐 max 路）/ 共需 N 批
    export function splitHintOf(verdict, subtasks)
    export function executionTips(verdict)        // 现有「执行要点（官方要求）」块

    // lib/report.mjs
    export function buildConcurrencyReport(task, dimensions, verdict, team, policy)  // 签名不变

**过滤实现（唯一一处，不得复制）**：

    const visible = (rule, facts, mode) =>
      (rule.onlyFor === undefined || rule.onlyFor.includes(mode))
      && (rule.supersededBy === undefined
          || !rule.supersededBy.some((c) => facts.some((f) => f.code === c)))

**未知 code 兜底**：renderFacts 遇到无规则 code，在 reasons 末尾追加
「⚠ 内部：未注册的事实码 <code>」（测试断言语料下永不出现）。

**模块纯净度**（W3-F-12 更正）：messages.mjs / report.mjs **零 ctx.、零 I/O**；
messages.mjs **零 import concurrency.mjs**。report.mjs 允许**单向** `import { ... } from './concurrency.mjs'`
（report.mjs → concurrency.mjs 无回边，不构成循环依赖；旧文写「report.mjs 零 import concurrency.mjs」已过期）。

---

## 6. 三条可执行不变式（C/D 必须断言）

**INV-1（无散文）**：scoreTask() 返回的 verdict 不得含
reasons / warnings / splitHint / efficiencyNote / writeRiskNote 任一键。

verdict.facts 中每个 fact 的键 ∈ {code, words, parallelWords, subtasks, cap, gain, scatter, deep}。

字符串值分三类校验（**code 键豁免散文校验** —— 见下方勘误）：

1. code：必须匹配 ^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$
   （小写起头、点分段、每段小写起头；允许 camelCase 的后续段，如 byScale）
2. scatter / deep：必须 ∈ 固定枚举
   scatter ∈ {'high','none'}，deep ∈ {'high','medium','low','none'}
3. words / parallelWords 数组元素：允许中文（是用户原文关键词），但
   - 每个元素 length ≤ 12
   - 不得含排版字符 → 、 （ ）
   - 数组 length ≤ 3

另：任何 fact 不得携带 concurrency / batches 键（结论数字不进 payload）。

> **勘误（2026-11-19，由执行者 A 发现，lead 裁定）**
> 本文件初版写的是「任何字符串值若不在 words 数组内，必须匹配 ^[a-z][a-z0-9.]*$」。
> 该规则与 §3 冻结的 34 条事实码**自相矛盾**：其中 14 条是 camelCase
> （concurrency.byScale / concurrency.singleUnit / gap.deepScatterCap /
> tier.unknownTaskType / mode.serial.dependentMedium / efficiency.downgradeReason 等），
> 按字面执行会让**全部 24 条语料都判失败**。
> 已改为上面的三分法：code 走独立的 code 正则，scatter/deep 走枚举，
> words 走长度与标点约束。实现与测试一律以本勘误版为准。

**INV-2（serial/single 不得出现并行话术）**：最终 mode ≠ parallel 时，整份报告
**不得包含**下列任一正则命中：
可同时开工 / 按规模摊派并发 / 适合并行 / 共需 \d+ 批 / 可下调至 /
收敛到 \d+ 路 / 超过建议上限 / 同一条消息 /
建议为每个子任务建一条任务板条目 / 建议降到 2-3 路

> **勘误 2（2026-11-19，由执行者 C 发现，lead 复核裁定）**
>
> 上表 10 条正则中有 **2 条是恒真断言**（永远不可能命中，因此对 INV-2 零保护）：
>
> | 正则 | 为什么恒真 | 修正 |
> |---|---|---|
> | `适合并行` | 该文案属 `mode.parallel.scale`，而它被 `concurrency.byScale` `supersededBy` 去重，**永不渲染**（见 §8 差异 3） | 保留在清单里（无害），但**不得**把它当作有效保护；真正的保护是 `按规模摊派并发` |
> | `收敛到 \d+ 路` | `gap.deepScatterCap` 的实际文案是「并发收敛到 4（深度任务…」——数字后**没有「路」字** | 改为 `收敛到 \d+`（去掉「路」） |
>
> **lead 实测依据**：15 条 parallel 语料 × 6 种 team/policy 组合 = 90 份报告，
> 逐条正则在 parallel 报告中命中次数为：可同时开工 36 / 按规模摊派并发 84 /
> **适合并行 0** / 共需 \d+ 批 66 / 可下调至 90 / **收敛到 \d+ 路 0** /
> 超过建议上限 60 / 同一条消息 90 / 任务板条目 30 / 降到 2-3 路 30。
> 命中 0 的两条即恒真。
>
> 实现与测试以本勘误为准：`收敛到 \d+ 路` → `收敛到 \d+`。
> `适合并行` 保留但标注为「已被 supersededBy 覆盖，非有效保护」。

**INV-3（parallel 数字一致）**：最终 mode = parallel 时，报告中每一处
「并发 (\d+) 路」捕获组都必须 === verdict.concurrency。

---

## 7. 冻结语料（24 条，C/E 共用，不得增删）

    批量重命名这 50 个函数
    审查这 8 个模块的架构设计，每个都要深度分析
    深度审查这 3 个模块的架构
    并发检查这 1 个文件
    检查这 10 个文件
    不要并发，按顺序处理这 10 个文件
    先分析架构问题，然后重构核心模块
    帮我看看这个函数
    10 个文件
    分阶段处理这 10 个文件，每阶段依赖上一阶段
    并发扫描 20 个仓库的安全问题
    rename 50 functions in batch
    analyze the architecture
    strengthen the 10 functions
    重命名这 10 个文件
    批量并发处理，然后基于结果再汇总
    并发深度审查这些模块的架构
    并发检查这些文件
    分析并评估这 10 个文件
    重命名并分析这 10 个文件
    同时评估这 5 个接口的性能，并给出优化方案
    逐个审查这 6 个模块的安全性
    深度审查这 20 个模块的架构，每个都要彻底分析
    并发评估这 3 个接口的性能

覆盖：3 种 mode × 5 档 efficiency × 4 档 writeRisk × 3 档 modelTier × 3 档 confidence。
（实测：37 个事实码全部被覆盖）

---

## 8. 与改造前的文案差异（只允许这 4 类，已实测穷举）

> **修订（2026-11-19，由执行者 B 发现，lead 用真实报告级 diff 裁定）**
> 初版写「只允许 3 处」，漏了第 4 类 `concurrency.noCount` 警告。
> 实测方法：24 条冻结语料 × 3 种 Team 状态 = **72 份报告**，
> 新旧实现逐行多重集 diff。结果：**新增行 0 条**，删除行恰好 4 类。
> 全部删除都是「过期事实按最终 mode 被 `onlyFor` 过滤」的必然结果，无一例外。

| # | 消失的文案 | 触发任务 | 原因 |
|---|---|---|---|
| 1 | 检测到可并行信号（并发）→ 可同时开工 | 并发检查这 1 个文件 | 证据 1（single 下并行话术） |
| 2 | 检测到并行意图但未给出数量 → 按保守值摊派 | 并发深度审查这些模块的架构 | 证据 2（正则漏网） |
| 3 | 任务规模 N 项，且无强依赖信号 → 适合并行 | 所有「规模派生并行」的任务 | 证据 3（`mode.parallel.scale` 被 `concurrency.byScale` supersede） |
| 4 | ⚠ 任务描述里没有数量词，建议在描述里写明「N 个 X」以便精确估算 | 并发深度审查这些模块的架构 | 与 #2 同源：`concurrency.noCount` 的 `onlyFor: ['parallel']`，降级 serial 后不渲染 |

**实测统计（72 份报告 diff，阶段 2 基线）**：
- 新增行：**0**（没有任何一行文案被改写或新增）
- 字节完全相同：39 / 72；差异报告 33 / 72，差异**仅**为上述 4 类行的删除
- 标量差异（8 个字段 × 72 份）：**0**

> **P2-7 / P2-7b 之后的更新（2026-11-19，执行者 RANGE 实测）**：本节的「新增行 0」只对
> **阶段 2 基线**成立。区间语义正名 + 下限警告落地后，72 份报告实测：
> 差异 **45 / 72**，差异恰好 2 类 ——
> （a）15 条 parallel 语料 × 3 Team 态 = 45 份把「可接受区间 2–N 路（上下文吃紧取下限）」
> 替换为「可下调至 2 路（推荐 N 路；上下文吃紧取下限）」；
> （b）5 条语料（#2 / #19 / #21 / #23 / #24）× 3 = 15 份新增一条 `concurrency.rangeFloorLow`
> 注意项（其中 #21 / #24 原先没有「注意：」段，故同时新增该段标题与前置空行）。
> **标量差异仍为 0**（24 语料 × 9 字段逐值相等）；非 parallel 的 27 份报告逐字不变。
> §8 的「4 类消失」结论不受影响（新警告不属于并行话术，INV-2 扫描仍全绿）。

其余所有文案**逐字不变**。数值（mode / concurrency / range / batches / efficiency /
writeRisk / modelTier / confidence）**全部不变**。

---

## 9. 遗留与已修状态（截至 2026-11-19）

- 「不要并发，按顺序处理…」措辞失实 → **已修（2026-11-19）**：显式串行改推 `serial.explicitRequest`，文案「按你的要求串行执行：不并发，按顺序逐个处理」；依赖导致的串行仍用 `serial.rationale`。
- range.max === concurrency（P2-7）→ **定性为设计使然（2026-11-19）**：推荐值 = min(规模上限, 难度上限)，
  且区间必须包含推荐值，故对有数量词的并行任务恒有 max === concurrency。区间语义已正名为
  「推荐值（max）+ 可下调下限（min）」，用户可见文案为「可下调至 min 路（推荐 c 路；上下文吃紧取下限）」；
  数值零变化，详见 docs/RANGE-PLAN.md。
- 区间下限的效率可行性（P2-7b）→ **已修（2026-11-19）**：新增第 36 个事实码 `concurrency.rangeFloorLow`；
  mode=parallel 且 min < concurrency 且按 min 计算的效率档为 low 时，注意段提示
  「若按区间下限 N 路执行，效率会降为低（约 X× 加速）；建议至少 c 路」。24 条冻结语料中 5 条
  （#2 / #19 / #21 / #23 / #24）触发。
- signals 冗余（P2-8）→ 已修（2026-11-19）：删除 decide 的 signals 参数，置信度改用 4 个维度的 level !== 'none' 计数（不改变行为）。
- isConcurrencySafe 懒注册（P1-2）→ **已修（阶段 3）**：`readAllowedModels` 改为纯读，
  只等待 `apply` 已发起的投影注册；读路径绝不注册，服务晚到降级为「本会话未记录策略」
  （不补偿性注册，避免在工具执行期改父级状态、违反只读声明）。
- concurrency.deepCap 的 payload 携带 deep 档位（A 的实现在决策层传入），
  渲染文案按契约用 $C 插值最终并发数，payload 仅作可追溯证据，B 可忽略。
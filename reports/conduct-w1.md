# conduct-w1 — 1.3.1 W1：纪律全局注入（systemPrompt 第三段 team-preflight:conduct）

## 结论

- 完成：`lib/services.mjs` 的 `installConcurrencyPrompt` 新增第三个 systemPrompt section
  `team-preflight:conduct`，order 接在既有两段之后（base+3，同款 `Number.isFinite` 防御：
  base+2，非有限值回退 502）。text 为**纯静态字符串**（导出常量 `CONDUCT_PROMPT_TEXT`，
  283 码点，预算上限 400），承载四条核心纪律（错误不降级 / 阻塞声明 / 任务书粒度 / 禁复用）
  与段尾 AGENTS.md 指引句；与「并发判断」会话级开关无关，关态开态同串。注册失败
  try/catch 降级与既有两段同款（服务缺失静默跳过、section 抛错 warn 一次）。
- 新套件 `test/test-conduct-prompt.mjs` 41 断言全绿（段注册 / 四条关键短语 + AGENTS.md /
  纯静态关态开态同串 / 三 order 递增 / 长度预算 / 服务缺失与抛错降级）。
- effect 计数契约：实际前后值 **fakeCtx 基线 6、全服务 9→10、enabled:false 5**（即 6/9/5 →
  6/10/5）。任务书给的目标 7/10/6 在当前设计下不可达（详见「决策」第 3 条与「未解决问题」
  第 1 条）：前两档的 fakeCtx 不提供 systemPrompt 服务，`installConcurrencyPrompt` 整段跳过，
  不登记 no-op effect（与 FIX17「enabled:false 不登记 no-op effect」纪律一致）；只有全服务档
  多 1 条提示 effect。已按实际值同步 `[44]`，并把「2 提示」类表述改为「3 提示」。
- 复跑：`test-conduct-prompt` 41/0；`test.mjs` 1756/0（断言总数不变，只改期望值）；
  `test-functional` 21/0；`test-resume` 60/0（D 段无段数量断言，第三段共存零适配）。
  另复跑 28 个相邻/全量套件全部退出码 0（数字见「证据」）。未 git 提交。

## 证据

### 新套件（独立可跑）

```
node test/test-conduct-prompt.mjs
=== 结果: 41 通过, 0 失败 ===   (rc=0)
```

覆盖点：A1-A9 段注册与 order 递增（base=100 → 101/102/103；回退 500/501/502）；
B1-B11 四条关键短语（不得擅自 / 阻塞中 / 3 个验收块 / 全新子代理）+ AGENTS.md 原句；
C1-C7 纯静态（typeof string；假 settings 关态/开态两 agent 求值同串且与常量逐字相等）；
D1-D4 与既有两段共存（主段/Team 段仍为函数、name 唯一）；E1-E10 长度 ≤400 且 ≥250、
无 emoji、无感叹号、服务缺失/getter 抛错/section 抛错三种降级。

### effect 三口径实测（scripts/effect-probe.mjs 同口径独立进程）

改动前（基线）：fakeCtx 基线 6 / 全服务 9 / enabled:false 5。

改动后（本工位实测）：

```
node --input-type=module -e '…apply(fakeCtx)…'
fakeCtx baseline: 6
full service: 10
enabled:false: 5
```

`[44]` 已同步：默认安装 6（不变）、enabled:false 5（不变）、全服务 9→10，断言文案
「投影 + 2 提示 + 3 闸 + 看门狗 + 委派提示 = 9」→「投影 + 3 提示 + 3 闸 + 看门狗 +
委派提示 = 10」。`test/test-functional.mjs` F14 的 6 为同一 fakeCtx 无 systemPrompt 口径，
数值不变，只在注释里留痕第三段与全服务档 10 的对应关系。

### 复跑矩阵

| 套件 | 结果 | 退出码 |
| --- | --- | --- |
| `test/test-conduct-prompt.mjs` | 41 通过 / 0 失败 | 0 |
| `test/test.mjs`（含 test-main-1..4） | 1756 通过 / 0 失败 | 0 |
| `test/test-functional.mjs` | 21 通过 / 0 失败 | 0 |
| `test/test-resume.mjs` | 60 通过 / 0 失败 | 0 |
| `test/test-integration.mjs` | 477 通过 / 0 失败 | 0 |
| `test/test-plan-gate.mjs` | 475 通过 / 0 失败 | 0 |
| `test/test-command-dispatch.mjs` | 103 通过 / 0 失败 | 0 |
| `test/test-client.mjs` | 1577 通过 / 0 失败 | 0 |
| `test/test-badge-client.mjs` | 590 通过 / 0 失败 | 0 |
| `test/test-flow-tool.mjs` | 36 通过 / 0 失败 | 0 |
| `test/test-late-service.mjs` | 12 通过 / 0 失败 | 0 |
| `test/test-gap-notice.mjs` | 52 通过 / 0 失败 | 0 |
| `test/test-gap-runtime.mjs` | 44 通过 / 0 失败 | 0 |
| `test/test-gap-client.mjs` | 183 通过 / 0 失败 | 0 |
| `test/test-contract.mjs` | 34 通过 / 0 失败 | 0 |
| 其余 15 套件（client 之外） | 见逐条输出 | 全部 0 |

（`test-gap-notice.mjs` 的两条 `effects.length === 6` 断言仍绿，正是本工位选择
「服务缺失不登记 no-op effect」的直接证据。）

### 源码落点

- `lib/services.mjs:255`：`CONDUCT_PROMPT_TEXT`（283 码点）与 JSDoc（为什么静态、为什么不随
  开关分流、为什么段尾指向 AGENTS.md）。
- `lib/services.mjs:329-341`：第三个 `ctx.effect(() => systemPrompt.section({…}))`，
  name `team-preflight:conduct`，order `Number.isFinite(order) ? order + 2 : 502`，
  text 直接为常量。
- `test/test-main-2.mjs:2700-2740`：`[44]` 注释与三条断言更新（`test.mjs` 只是入口聚合器，
  `[44]` 的物理落点在 test-main-2 分片；任务书写 `test/test.mjs`，按 grep 结果落到实际文件）。
- `test/test-functional.mjs:839-847`：F14 注释留痕（数值不变）。
- `test/test-conduct-prompt.mjs`：新套件（41 断言）。

## 文件

只读（本工位未改，仅阅读/核对）：

- `lib/index.js`（effect 计数注释与 apply 装配顺序）
- `lib/flow-state.mjs`（flowEnabledOf 读取链，构造关态/开态假 settings）
- `test/support.mjs`（fakeCtx / effect 计数 mock 的现状）
- `scripts/effect-probe.mjs`（三口径探针，当前预期 9 已过期）
- `test/test-gap-notice.mjs`（fakeCtx 基线 6 的两条外部证据）
- `AGENTS.md`、`docs/CONFORMANCE.md`（纪律来源与文案体例）

写入：

- `lib/services.mjs`：新增常量 + 第三段注册 + 注释同步（2 条 effect → 3 条）。
- `test/test-conduct-prompt.mjs`：新建，独立可跑。
- `test/test-main-2.mjs`：`[44]` 三处断言的文案/期望值同步（6 不变、5 不变、9→10）。
- `test/test-functional.mjs`：F14 注释留痕（断言值 6 不变）。
- `reports/conduct-w1.md`：本报告。

未改：`test/test-resume.mjs`（D 段按 name 查找、无段数量断言，第三段共存零适配）；
`lib/gate.mjs` / `lib/notice.mjs`（W2 并行写域）；`package.json`；`test-mutation.mjs`；
未 git 提交。

## 决策

1. 文案形态：四条纪律各一句人话 + 段尾指引句，常量单点导出 `CONDUCT_PROMPT_TEXT`。
   text 用纯静态字符串而非函数——纪律是跨会话、跨开关的硬约束，与判断层开关无关；
   做成函数反而会让「关态是否也要注入」变成一个新分歧。283 码点落在「约 300」且
   ≤400 预算内。段首句写明「判断层关闭时同样生效」，避免读者误以为关态免责。
2. order 口径：主段 `order = base+1`（回退 500）、Team 段 `order+1`（回退 501）、
   纪律段 `order+2`（回退 502）。沿用既有两次 `Number.isFinite` 表达，不引入新的
   base 改写，最小差异、回退链单调。
3. **effect 三口径实际值 6/9/5 → 6/10/5（非任务书目标 7/10/6）**：
   - fakeCtx 基线 6 与 enabled:false 5 两档的假 ctx 都**不提供 systemPrompt 服务**；
     `installConcurrencyPrompt` 的整段注册（含新的第三段）在服务缺失时静默跳过，
     不登记 no-op effect。因此这两档不因第三段 +1。
   - 全服务档（systemPrompt + inject）多 1 条提示 effect：9 → 10。
   - 若强行让三档全部 +1（凑 7/10/6），必须在无 systemPrompt 服务时也登记一条
     什么都不做的 effect：直接违反本仓库 FIX17「enabled:false 不登记 no-op effect」
     的既定纪律，并与任务书「服务缺失静默跳过」自相矛盾；还会连带把
     `test/test-gap-notice.mjs` 的两条 6 断红（该文件不在本工位写域）。
   - 因此按实际行为同步 `[44]`，把目标值 7/10/6 作为口径差异上报 lead 裁决（见
     「未解决问题」第 1 条）。请求的 7/10/6 中「全服务 +1」已落实；另两档 +1 未落实，
     因为实现语义不允许。
4. 写域判读：任务书写 `test/test.mjs [44]`，但该文件只是 31 行入口聚合器，三处断言
   物理落在 `test/test-main-2.mjs`（grep "个 effect" 唯一定位）。按任务意图（同步
   [44] 计数契约）改实际文件，并在本报告留痕；F14 在 `test-functional` 内按指示同步
   （数值不变，注释留痕）。未越界改 `scripts/effect-probe.mjs`、`lib/index.js` 等写域外
   文件，只登记其过期点（见「未解决问题」）。
5. 降级形态：与既有两段完全同款——服务缺失静默跳过；`ctx.get` 抛错同义；section
   注册抛错被 try/catch 吞掉并 `ctx.logger.warn` 一次。新套件 E5-E10 逐项钉死，
   防未来把「纪律段」误改成会阻断插件加载的硬依赖。
6. 断言只增不减：既有两个套件的断言条数不变（只改期望值与注释）；新增 41 条断言。

## 未解决问题

1. **effect 口径冲突（需 lead 裁决）**：任务书目标 6/9/5 → 7/10/6，实际为 6/10/5。
   若 lead 坚持 7/10/6，需要（a）把第三段注册改为「服务缺失也登记 no-op effect」的
   无条件形态（违背 FIX17 与「服务缺失静默跳过」），并（b）扩写域同步
   `test/test-gap-notice.mjs` 两条 6→7。当前按实际行为绿态收口，等裁决后可再改。
2. `scripts/effect-probe.mjs` 过期（写域外，未改）：头注 line 10「全服务 9」与
   line 55 `expected: 9`；现会 9→10 红。建议 lead 派一行同步（数字改为 10），
   它被 `[44]` 注释引为「可复跑证据」，留着红会让下一工位误判。
3. `lib/index.js` 过期注释（写域外，未改）：line 163-165「test.mjs [44] 的 effect=6 …
   全服务宿主实测 effect=9（含 services.mjs 的 2 个 systemPrompt effect …）」与
   line 181-184「全服务基线（systemPrompt + inject + sessionProjections）：8 → 9」。
   建议随 effect-probe 一并同步为「2→3 提示 / 9→10」。
4. 文档计数同步（写域外，未改）：`docs/PACKAGE-README.md:802` 与
   `docs/TIER-ROUTING.md:272` 仍写「effect 计数三档 6/5/9」，属历史文档口径，
   本批收口时建议统一为 6/5/10 或改为按名称引用 `[44]`。
5. 新套件未登记进套件清单：`scripts/test-counts.mjs` 的 SUITES（31 套）与
   `package.json test:all` 均未含 `test/test-conduct-prompt.mjs`（两者都不在本工位写域）。
   当前用独立命令可跑；若要纳入常规矩阵，需 lead 在批次收口时登记（数量 31→32）。
6. 变异锚候选（待并入 `test/test-mutation.mjs`，本工位不动锚表）：
   - 删 `text: CONDUCT_PROMPT_TEXT,` / 或从常量删「不得擅自」→ 新套件 B2 红；
   - 删常量中的「AGENTS.md」→ B6/B7 红；
   - 把第三段 order 改成 `order + 1`（与 Team 段同 order）→ A7 红；
   - 把 `text` 改成函数 `() => CONDUCT_PROMPT_TEXT` → C2/C4 红。
7. 部署与提交：按任务纪律未 git 提交、未部署；待 lead 批次收口统一处理。

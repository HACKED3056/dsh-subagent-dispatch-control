# FLOW 层覆盖矩阵（J1–J8）

> ⚠️ 本文件为 2026-11-19 快照，可能与当前实现不一致；引用前请以代码与实跑测试为准。

> 文档性质：**覆盖证据清单，不是 FLOW 通过声明**。
> 生成日期：2026-11-19
> 被测对象：`dsh-team-preflight@1.1.0`（本文件是 2026-11-19 的 **1.1.0 历史快照**；当前交付版为 `@1.4.0`，见 `package.json:3`）
> ⚠ §6.1 的四套件数字是 1.1.0 时期的实跑值，现行 v1.4.0 已漂移——引用前请以当前实跑为准（见 §6.1 末的 2026-11-24 实测补记）。
> 规范依据：`dsh-plugin-guide@0.5.9` 的 `docs/flow.md`（J1–J8 定义、最低证据与状态规则）
> 运行环境：Node `v24.21.0` / `win32 x64`；命令均在插件目录执行
> 写作用域：本文件为只读取证文档。2026-11-19 第二轮审计后同步过一次测试计数
> （新增 `test.mjs` [31]–[33]、`test-functional.mjs` F16/F17、`test-integration.mjs` §16）；
> 同日晚 FIX3-CARD 又新增 `test.mjs` [34] 与 `test-functional.mjs` F18，因此本轮再次同步：
> F1–F18 的断言数与四套件基线按实跑结果更新。**当前口径（2026-11-28）**：`test.mjs` 1752、`test-integration` 388、`test-functional` 21 条旅程 0 失败；数字统一由 `scripts/test-counts.mjs` 生成（W7-007），本文历史日期行仅代表当时快照。
> `lib/` 未改动（回归验证期间临时回退过修复点，已逐字恢复并以 sha256 核对）。

## 0. 先读：证据纪律

FLOW 的 `pass` 必须由真实宿主的命令、退出码、日志哈希与时间戳支撑（`dsh-plugin-guide/docs/flow.md:24-30`、`:167-173`）。本文件把证据分成四类：

| 标签 | 含义 | 能否算 FLOW pass |
|---|---|---|
| `automated (fixture)` | `test-functional.mjs` 在 `Proxy` 复刻的 Cordis ctx 里通过；不是真实 DSH 宿主 | **否** |
| `static` | 只读源码 / `package.json` / README 的推断 | **否**（`docs/flow.md:169-170`） |
| `not-run` | 未执行 | **否**（`docs/flow.md:251`） |
| `na` | 有理由的跳过（如无 `dsh.client`） | **否**（`docs/flow.md:171`） |

当前 `dsh-levels` 实跑结果（2026-11-19）：

```text
flow.state = "not-run"
passed = 0
reason = "no --flow-evidence file; run dsh-flow-collect.mjs and re-run the audit"
```

本文件不是 `dsh-flow-evidence/2` 证据文件，也不能替代它。

## 1. J1–J8 定义

来源：`dsh-plugin-guide/docs/flow.md:8-17`（与 `docs/levels.md:50-57` 一致）。

| J | 旅程 | 最低证据（规范原文摘要） |
|---|---|---|
| J1 | install / remove | `dsh plugin --profile demo add .` → dump config → `remove` → dump；不得手改 profile |
| J2 | enable / disable | 同一稳定 id 下禁用/启用，组合配置中可见变化 |
| J3 | configuration | 空配置可启动；非法字段报出字段路径；volatile 变化重启 0 次 |
| J4 | first success | 五分钟 quickstart；错误含原因、下一条命令、文档锚点 |
| J5 | permissions | capabilities/labels/commitments/disclosure 与 README 一致，无禁用背书词；**static only，不算 pass** |
| J6 | upgrade / rollback / uninstall | 升级、回滚、卸载后数据保留、无残留 |
| J7 | observability | 正常、缺服务、端口冲突三种情况可从日志诊断；启动行打印 `name@version` |
| J8 | client / server | headless、web、client-disabled 三种模式可用或被明确拒绝；无 `dsh.client` 时 `na` |

## 2. F1–F18 → J 映射（逐条）

断言数取自 `test/test-functional.mjs` 的实际运行输出（2026-11-19 第四轮，18 通过 / 0 失败 / 合计 164 条断言），不是静态估算。定义行号指向 `test-functional.mjs`。

| F | 测试函数（定义行） | 断言数 | 主映射 J | 也支撑 | 关键覆盖点 |
|---|---|---|---:|---|---|
| F1 | 全新安装：apply 注册 3 个工具（`test-functional.mjs:435`，B2 后含 send_interrupt） | 18 | J1 | J4 | apply 注册 2 个工具、名称/顺序、描述声明、`isConcurrencySafe`、三个事件监听器、apply 只注册一次投影 |
| F2 | check_subagent_selection 正常路径：6 个字段齐全、结论正确（`:471`） | 9 | J4 | — | Team 模式、主代理路由、界面选择、本次将使用、白名单条数/内容、结论 |
| F3 | 界面选择生效：「本次将使用」=== 界面选择的路由（`:489`） | 4 | J3 | J4 | settings namespace 的 UI 选择被读到并按界面选择展示 |
| F4 | 显式传 provider/model：显示「手动指定」并通过白名单校验（`:506`） | 4 | J4 | — | 显式路由标注与白名单内通过 |
| F5 | 白名单外显式路由：报告「委派会被拒绝」警告（`:526`） | 2 | J4 | — | 白名单外警告结论与原文 |
| F6 | 无策略降级：显示「本会话未记录策略」且不抛错（`:548`） | 3 | J3 | J7 | 投影/设置/Team 服务全缺失时不抛错、诚实降级、不补偿注册 |
| F7 | suggest_concurrency 四种典型任务：mode / concurrency / batches / efficiency 精确（`:566`） | 17 | J4 | — | 四类任务的机制、并发数、分批、效率、模型档 |
| F8 | 委派注入：subagent 带 modelSelection schema 时注入 provider/model（`:617`） | 8 | J4 | — | 注入 provider/model/effort、不原地改参数、下游拿到注入对象 |
| F9 | 委派注入：不含 modelSelection 的实例不注入（保守）（`:647`） | 7 | J4 | — | subagent_glm / 退化 schema 不注入 |
| F10 | subagent_fork 不注入：即使 schema 含 provider/model（`:678`） | 4 | J4 | — | 按工具名排除 fork |
| F11 | post-execute 提示：含路由、含 Team 状态、相同内容不重复（`:703`） | 6 | J4 | — | snapshot 提示、source.kind、路由/Team 文案、去重 |
| F12 | tools/result 路由标记：content 含 delegated with <route>（`:728`） | 3 | J4 | — | 原始输出保留、路由标记追加、去重不吞标记 |
| F13 | P1-2 回归：工具执行不注册，register 次数恒为 1（`:761`） | 6 | J7 | J6 | 工具执行期零状态变更、服务缺失/晚到不补注册、诚实降级 |
| F14 | 卸载清理：ctx.effect cleanup 后 dispose 恰好 1 次，无泄漏（`:800`） | 7 | J6 | — | 1 个 effect、标签、dispose 恰好 1 次、卸载后读路径降级、无重新注册 |
| F15 | 并发调用：10 路并发 check_subagent_selection 结果一致且只注册 1 次（`:819`） | 7 | J7 | J4 | 10 路并发一致、非空守卫、只注册 1 次、无 dispose/告警 |
| F16 | P1-1/P1-2 输出级：无策略显式路由与 reasoning_effort 完整性（`:838`） | 9 | J4 | J3、J7 | 无策略时显式非父路由报「委派会被拒绝」、显式父路由合法、只给 effort 报官方拒绝原因、三字段齐备不报 |
| F17 | P1-3 用户改选一致性：覆盖版不得残留并行执行指令（`:893`） | 30 | J4 | J3 | 先证明按建议时确有执行要点/这 N 路必须在/分消息警告（反恒真基线），再断言改选串行与不派发两条路径均换成覆盖版、且不含任何并行指令；ask:false 路径不被覆盖逻辑外溢 |
| F18 | FIX3-CARD 确认卡「依据」段：四维摘要 + 理由进卡片，且不误伤 options（`:993`） | 20 | J4 | J3 | 卡片正文含「依据：」段（可并行性/依赖/难度/规模四维摘要 + 规模具体项数）、≤3 条「•」理由且逐条可在报告「理由：」段找到（两处不得说两套话）、原有评定/模型档/效率标量行仍在、options 仍为 3 个且首个是推荐项、提问 id 与标题稳定 |

合计：**18 条测试 / 164 条断言 / 0 失败**（本机实跑）。

## 3. J1–J8 覆盖矩阵

| J | 旅程 | 自动化证据（fixture 级） | 静态证据 | 真实宿主执行 | 本文件判定 |
|---|---|---|---|---|---|
| J1 | install / remove | F1=18（apply 注册 2 工具）、F14=7（卸载 cleanup） | `package.json:8-20` 入口/导出/engines；`README.md:354-361` 安装位置 | `dsh plugin --profile ... add/remove` **not-run** | `not-run`（仅 fixture 组件级） |
| J2 | enable / disable | 无 | `package.json:2` name、`30-37` `dsh.kind=plugin`；宿主负责 stable id | 禁用/启用与组合配置 **not-run** | `static`（not-run，不是 pass） |
| J3 | configuration | F3=4（settings 选择）、F6=3（服务缺失降级）、F16=9 / F17=30（缺服务与用户选择两条配置面路径）、F18=20（无策略时确认卡正文给出可读依据） | 无插件 Config/schema：`grep -rn "export const Config\|export const schema\|volatile" lib/ package.json` 无输出；settings 选择来自 route-badge namespace（`lib/services.mjs:37-38`） | 空配置/非法字段/volatile 重启 **not-run**（本插件无配置面） | `not-run`（部分 fixture） |
| J4 | first success | F2=9、F3=4、F4=4、F5=2、F7=17、F8=8、F9=7、F10=4、F11=6、F12=3、F16=9、F17=30、F18=20（合计 123） | `README.md:48-192` 工具输出示例；`README.md:308-315` 自测命令 | 干净 profile 按 README quickstart 首次成功 **not-run** | `not-run`（fixture 覆盖最广，但非宿主） |
| J5 | permissions | 无（规范要求 static） | `package.json` 的 `dsh` 块：`capabilities: ["tools:register","system-prompt:write"]`、`labels: ["prompt-modification"]`；无 `commitments`/`disclosure` 字段（可选）；README 未把 official/verified/certified/secure/audited 用作背书声明（唯一匹配是 provider 名称 `deepseek-official/deepseek-flash`，`README.md:69`、`:177`） | 规范定义为 static preflight，**不算 pass** | `static`（never pass） |
| J6 | upgrade / rollback / uninstall | F14=7（插件卸载 effect cleanup） | `README.md:354-361` 安装位置；无版本升级说明 | 升级/回滚/卸载真实数据保留 **not-run** | `not-run`（仅插件卸载钩子） |
| J7 | observability | F6=3（缺服务降级）、F13=6（执行期不注册）、F15=7（并发稳定）、F16=9（缺服务下的警告与诚实降级）＝25 | `lib/services.mjs:24-35` warnOnce 一次性告警；无启动 `name@version` 行（无服务端口） | 正常/缺服务/端口冲突日志诊断 **not-run** | `not-run`（部分 fixture） |
| J8 | client / server | 无 | `package.json` 无 `dsh.client`；`dsh-levels` G4 `hasClient: false`，reason `no dsh.client declaration` | headless/web/client-disabled **not-run** | `na`（no dsh.client，不是 pass） |

## 4. 分 J 说明（哪些是自动化、哪些是静态、哪些没跑）

- **J1 install / remove**：F1 证明 `apply()` 在模拟 ctx 中注册了 3 个工具（B2 后含 send_interrupt）；F14 证明 `ctx.effect` cleanup 会 dispose 投影单元。两者都没有执行 `dsh plugin add/remove`，没有写/读 profile，不能替代真实安装/卸载证据。
- **J2 enable / disable**：没有任何自动化用例；只能从 `package.json` 的 `name` 与 `dsh.kind=plugin` 静态推断宿主会提供稳定 id。真实启用/禁用 **not-run**。
- **J3 configuration**：本插件没有 `Config` schema，也没有 `volatile()` 字段，因此「空配置启动 / 非法字段 / volatile 重启」没有可执行的插件配置面。F3/F6/F16 覆盖的是运行期读取 settings 服务与缺服务降级，F17 覆盖用户经 `userQuestions` 卡片的运行期选择，F18 覆盖该卡片正文里的「依据」段（四维摘要 + 理由）；这些都不等于配置旅程。
- **J4 first success**：F2–F12 覆盖工具报告、委派注入、提示与路由标记，F7 覆盖四类典型任务的输出精确值，F16/F17/F18 覆盖 P1-1/P1-2/P1-3 三条审计修复与 FIX3-CARD 确认卡「依据」段的输出级回归；这是本插件自动化覆盖的主体（123 条断言）。但它们全部发生在 `createRealisticCtx()` 的 Proxy 假 ctx 中；README quickstart 的真实首次成功 **not-run**。
- **J5 permissions**：按 `docs/flow.md:169-170` 的规定，J5 是 static preflight，**永远不能算 FLOW pass**。本次只核对 `package.json` 的 capabilities/labels 与 README 的表述一致，不是权限审计。
- **J6 upgrade / rollback / uninstall**：F14 只覆盖插件卸载时 `ctx.effect` cleanup 的生命周期钩子；真实升级、回滚、卸载后的数据保留与残留检查 **not-run**。
- **J7 observability**：F6/F13/F15/F16 覆盖缺服务降级、工具执行不产生状态变更、并发调用稳定、以及「无策略时必须先报『本会话未记录策略』再报路由/effort 问题」；但没有任何启动日志、`name@version` 行或端口冲突场景，也没有真实宿主日志。故只算部分 fixture。
- **J8 client / server**：插件没有 `dsh.client`（`package.json` 无该字段，`dsh-levels` G4 明确 `hasClient: false`），按 `docs/flow.md:171` 记 `na`（理由：`no dsh.client`），不是 pass。

## 5. 本插件可诚实声明的 FLOW 结论

### 可以声明

1. 在本机环境（Node `v24.21.0` / `win32 x64`），`test/test-functional.mjs` 退出码 0：**21 条旅程 / 0 失败**（2026-11-28 实跑；2026-11-19 历史快照为 18 通过 / 164 条断言）。
2. 这是 **fixture 级自动化覆盖**：`test-functional.mjs` 用 `Proxy` 复刻 Cordis ctx（`test-functional.mjs:37-233`），并以 `tools/execute` → `tools/post-execute` → `tools/result` 的 waterfall 语义调用工具；它验证的是插件代码在近似 Cordis 语义下的功能行为。
3. 自动化覆盖的 J：**J1、J3、J4、J6、J7 有组件级 fixture 证据**；J2、J5、J8 没有自动化证据（J5/J8 按规范为 static/na）。
4. 未覆盖的 J（真实宿主）：J1、J2、J3、J4、J6、J7 的安装/启用/配置/首次成功/升级/卸载/可观测性均 **not-run**；J5 static only；J8 `na`。

### 不能声明

- 不能声明 **FLOW pass**、**FLOW runtime**、**J1–J8 已验证** 或「用户旅程已验收」。
- 不能把 `test-functional.mjs` 的 18/18 说成 FLOW 通过率；它不是 FLOW 评分，也不是宿主运行证据。
- 不能声明真实安装、升级、回滚、卸载、端口/日志可观测性可用——这些没有在本机执行。

### FLOW 状态

> **FLOW: `not-run`** —— 8 个 J 中 0 个有真实宿主 runtime 证据；`dsh-levels` 同样输出 `flow.state = "not-run"`、`passed: 0`。
>
> 可诚实声明的自动化覆盖范围是：21 条 fixture 旅程（2026-11-28 实跑），映射到 J1/J3/J4/J6/J7 的插件内行为；这不是 FLOW 结论。

## 6. 复现命令与输出摘要

> **测试脚本不在发布包**（开发态套件；1.1.0 起仓库也不再跟踪，见历史归档）。下文命令是历史快照口径，只保留套件名供追溯，不再给可直接执行的 `node test/...` 命令。

命令（在插件目录执行；历史快照）：

```sh
cd ~/.dsh/plugins/dsh-team-preflight
test/test-functional.mjs
```

2026-11-19 实际输出（环境：Node v24.21.0 / win32 x64）：

```text
=== dsh-team-preflight 功能测试（F1–F18）===

  ✓ F1 全新安装：apply 注册 3 个工具（B2 后含 send_interrupt）（18 条断言）
  ✓ F2 check_subagent_selection 正常路径：6 个字段齐全、结论正确（9 条断言）
  ✓ F3 界面选择生效：「本次将使用」=== 界面选择的路由（4 条断言）
  ✓ F4 显式传 provider/model：显示「手动指定」并通过白名单校验（4 条断言）
  ✓ F5 白名单外显式路由：报告「委派会被拒绝」警告（2 条断言）
  ✓ F6 无策略降级：显示「本会话未记录策略」且不抛错（3 条断言）
  ✓ F7 suggest_concurrency 四种典型任务：mode / concurrency / batches / efficiency 精确（17 条断言）
  ✓ F8 委派注入：subagent 带 modelSelection schema 时注入 provider/model（8 条断言）
  ✓ F9 委派注入：不含 modelSelection 的实例不注入（保守）（7 条断言）
  ✓ F10 subagent_fork 不注入：即使 schema 含 provider/model（4 条断言）
  ✓ F11 post-execute 提示：含路由、含 Team 状态、相同内容不重复（6 条断言）
  ✓ F12 tools/result 路由标记：content 含 delegated with <route>（3 条断言）
  ✓ F13 P1-2 回归：工具执行不注册，register 次数恒为 1（6 条断言）
  ✓ F14 卸载清理：ctx.effect cleanup 后 dispose 恰好 1 次，无泄漏（7 条断言）
  ✓ F15 并发调用：10 路并发 check_subagent_selection 结果一致且只注册 1 次（7 条断言）
  ✓ F16 P1-1/P1-2 输出级：无策略显式路由与 reasoning_effort 完整性（9 条断言）
  ✓ F17 P1-3 用户改选一致性：覆盖版不得残留并行执行指令（30 条断言）
  ✓ F18 FIX3-CARD 确认卡「依据」段：四维摘要 + 理由进卡片，且不误伤 options（20 条断言）

=== 结果: 18 通过, 0 失败 ===
```

三层审计命令（只读）：

```sh
npx -y -p dsh-standards@1.6.12 dsh-levels . --format json
```

关键字段（本次实跑）：

```json
{
  "flow": {
    "state": "not-run",
    "passed": 0,
    "reason": "no --flow-evidence file; run dsh-flow-collect.mjs and re-run the audit"
  }
}
```

### 6.1 四套件基线（本机实跑；会随版本漂移，引用前以实跑为准）

| 套件 | 命令 | 实跑结果（2026-11-28，`scripts/test-counts.mjs`） |
|---|---|---|
| `test.mjs` | `test/test.mjs` | **1752 通过 / 0 失败** |
| `test-integration.mjs` | `BADGE_DIR=... test/test-integration.mjs` | **388 通过 / 0 失败**（§8 改为临时 fixture；§15.11 允许子进程时正常跑） |
| `test-functional.mjs` | `test/test-functional.mjs` | **21 条旅程 / 0 失败** |
| `test-mutation.mjs` | `BADGE_DIR=... test/test-mutation.mjs` | **36/36 全抓**（每个变异/还原子进程独立 mkdtemp HOME；退出码 0） |

> **本文件基线会随版本漂移，引用前以实跑为准。** 文中涉及实现代码的定位（`lib/services.mjs` 的 `UI_SELECTION_NS` / `ctx.get?.('settings')` 等）请以**符号名**为准，行号仅为 1.1.0 快照。

> 这四组数字是测试套件基线，不是 FLOW 结论；其中只有 `test-functional.mjs` 的 18 条旅程映射到本文件的 fixture 覆盖表，其余三套用于回归与测试网有效性。
>
> 本轮（FIX3-CARD）差值：`test.mjs` 386 → 412（+26，新增 [34] 确认卡「依据」段 26 条断言）、
> `test-functional.mjs` 17 → 18 条旅程 / 144 → 164 条断言（+20，新增 F18）；`test-integration.mjs` 143 与 `test-mutation.mjs` 6/6 不变。
>
> 再上一轮（2026-11-19 第二轮审计，与 356 / 131 / 15 / 6 的差值）：
> `test.mjs` +30（[31] P1-1 8 条、[32] P1-2 7 条、[33] P2-5/P2-6/P3-1 15 条）、
> `test-functional.mjs` +2 条旅程 / +39 条断言（F16 9 条、F17 30 条）、
> `test-integration.mjs` +12（§16 P1-3 覆盖版结构护栏 5 条 + 真实行为 7 条）。

## 7. 若要把 FLOW 从 not-run 变成 runtime，还缺什么

按 `docs/flow.md:196-205` 的最低证据，逐 J 还需要真实宿主操作（本文件全部未执行）：

| J | 需要实际执行并留证的动作 |
|---|---|
| J1 | `dsh plugin --profile demo add .` → 配置 dump → `dsh plugin --profile demo remove` → dump；记录两次 dump 与哈希，确认 profile 未被手改 |
| J2 | 对同一行 id 执行 disable / enable，各 dump 一次，确认稳定 id 的变化可见 |
| J3 | 空配置启动、非法字段启动（应报字段路径）、修改 volatile 字段（应 0 次重启） |
| J4 | 在干净 profile 按 README quickstart 完成首次成功；无凭据启动应停在清晰凭据边界 |
| J5 | static 预检：capabilities/labels/commitments/disclosure 与 README 对照（本文件只做了简要核对，不是审计） |
| J6 | 安装 `--previous` → 升级 → 回滚 → 卸载；记录版本变化、数据保留、无残留 |
| J7 | 正常启动、缺服务启动、端口冲突三种情况的日志；启动行应含 `name@version` |
| J8 | headless/web/client-disabled 三种模式；无 `dsh.client` 时写出 `na` 理由（本插件属于后者） |

> 完成上述任一 J 的真实运行后，应写入 `dsh-flow-evidence/2` 文件（`docs/flow.md:24-146`），再交给 `dsh-levels --flow-evidence` 验证；本文件不能替代该证据文件。

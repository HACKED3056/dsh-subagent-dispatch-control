# W10 收口工位报告：W9 终审两项可修项收口（update.md 补记、CLIENT_REV bump、负断言窗口化）

> 工位：w10-audit-close（标准 subagent 工位，全新上下文）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（工作目录即仓库）
> 日期：2026-12-11（Asia/Shanghai）
> 档位：magpie / auto/deepseek-flash / reasoning_effort=max（显式三件套）
> 上游：reports/final-review-flow-ui.md（W9 独立终审，PASS-with-issues，问题 1 与问题 2 归本工位收口）
> 工作树全部改动未 git 提交，本工位不提交。

## 一、结论

三个验收块全部完成，判定 GO（提交、部署补全与发版仍归 lead）：

1. **update.md 补记完成**：顶部 1.3.0-dev 条目内（:31-40）追加 W7 拨杆化与 W8 瘦身两轮视觉改动、测试数字演进（test-client 1571 → 1577、test-badge-client 567 → 590，标注 W7 +6 / W7 +22 / W8 +1，W5 原始数字保留不删）、部署状态既成事实例外留痕（原因 + cmp 核对方式 + CLIENT_REV 核对锚）、W6/W9 两轮终审结论一行；既有行未改。
2. **CLIENT_REV bump 完成**：client.js:4221 `'v1.1.1'` → `'v1.3.0-dev'`（全仓唯一赋值，仅改字符串值）；部署副本已同步，`cmp` 逐字节一致，部署副本 CLIENT_REV 核对为 `'v1.3.0-dev'`。
3. **负断言窗口化完成**：test/test-client.mjs 的 menuitemcheckbox 负断言窗口化到开关行渲染子树（:10145-10159），断言语义不变、断言数量不减（套件仍 1577 条）；四项复跑全绿。
4. **复跑数字**：test-client **1577 通过 / 0 失败**；test-badge-client **590 通过 / 0 失败**；`--check-anchors` **150/150 通过**；`node --check client.js` 通过；四项退出码均 0。
5. **部署核对**：工作树与部署副本 client.js 的 sha256 同为 `57198d48…a50701`，字节数同为 630080；部署目录本轮只有 client.js 一个文件发生改动。
6. **复核发现一项部署缺口（未修，上报 lead）**：部署副本 `lib/index.js` 与工作树不一致，等于 git HEAD（1.2.0）版本，缺 1.3.0-dev 的 `dispatchFlowDefault` 接线（W5 部署清单列为 15 文件之一但实际未落盘）；按本工位写域（只同步 client.js）未补同步，处置见第五节问题 1。

## 二、证据

### 2.1 update.md 追加（顶部 1.3.0-dev 条目，:31-40，仅插入不改既有行）

- `:31` 批次内容（续）：W7/W8 两轮视觉收口，接原条目第 1-5 项续写第 6、7 项。
- `:33` W7 拨杆化：官方 Switch 同构复刻（36×20 胶囊轨道 / padding 2 / radius 999px、16px 圆点 / radius 50% / `transform .12s ease`、选中 `--dsw-alias-brand-primary`、未选 `--dsw-alias-border-l3`、`role=switch` 与 `aria-checked`、信息钮 ⓘ + 原生 title、Tooltip 无原语按诚实降级记录、状态层与 writeFlowToggle 零改动）。
- `:34` W8 瘦身：去「并发判断」可见分组标题改纯 div 容器（保留 `role=group` 与 `aria-label`，i18n 键不删）、行 padding/radius 对齐本菜单 optionStyle 节奏（'6px 7px' / --dsw-radius-sm）、行高 34px / space-between / gap 16 保留。
- `:36` 测试数字演进：`test-client 1571 → 1577（1577 通过 / 0 失败；W7 +6）；test-badge-client 567 → 590（590 通过 / 0 失败；W7 +22、W8 +1）；两套件增量合计 +29`；W5 原始数字保留在本节上段（:23），未删。
- `:38` 部署状态补记：W5 全批 15 文件清单 + W7/W8 仅 client.js 直推部署目录，构成 AGENTS.md §九「已提交批次才同步」的既成事实例外；记录例外原因（用户要求先部署验证、未等提交）与核对方式（cmp 逐字节一致）；记录 CLIENT_REV bump 与部署副本核对锚；记录发现 lib/index.js 部署漏项并上报 lead；未提交、未发版字段保持占位。
- `:40` 终审结论一行：W6 主批 PASS-with-issues（两问题已处置）；W9 开关行 PASS-with-issues（本工位收口其中两项）。
- 既有行核对：:7-29（版本档位、日期、提交 hash、批次内容 1-5、测试数字 W5 原值、路由对账、锚号变化、部署状态原值「未部署」）逐行未改。
- 文体核对：中文、无 emoji、无感叹号；测试数字保留机检可读形态「N 通过 / 0 失败」。

### 2.2 CLIENT_REV bump 与部署核对

- 改前 `client.js:4221: const CLIENT_REV = 'v1.1.1'`，改后 `client.js:4221: const CLIENT_REV = 'v1.3.0-dev'`；文件字节 630076 → 630080（+4，字符串由 6 字符增至 10 字符）。
- 全仓唯一赋值核对：`grep -rn "const CLIENT_REV =" client.js lib/ test/ scripts/` 仅 client.js:4221 一处；其余命中为读取/导出（`rev: CLIENT_REV`、`diag.rev === mod.__test.CLIENT_REV`、`CLIENT_REV,`）。
- 同步命令：`cp client.js ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js`；`cmp` 无输出（逐字节一致）。
- sha256 双侧一致：`57198d4843d5ea89377253fc23a45ec2abd180500b8fce9ff73f80c6b4a50701`（工作树 / 部署副本）。
- 部署副本核对锚自证：部署副本 :4221 输出 `const CLIENT_REV = 'v1.3.0-dev'`。
- 部署目录改动范围：`find <部署目录> -type f -newermt '2026-12-11 18:15'` 仅命中 `client.js`。

### 2.3 负断言窗口化（W9 问题 2 收口）

- 改前（原 :10145-10147）：`!source.includes("role: 'menuitemcheckbox'")` 对 client.js 全文件扫描。
- 改后（:10145-10159，含原因注释）：取开关行渲染子树窗口——起点 `function FlowSwitch(props)`，终点下一个 `[K] 槽位外壳` 注释，`source.slice` 得 4927 字节窗口（实测 windowStart=96997、windowEnd=101924）；窗口内含 FlowSwitch 与 FlowToggleRow 两组件，不含 grp-flow 容器（:3518）与其它菜单行；窗口内负断言 menuitemcheckbox 不再出现；`value: flowOn ? …` 三元只可能来自旧开关行实现，保留全文件负断言；注释写明窗口化原因与 `:10155 flowRowBaseStyle` 窗口化先例。
- 语义自证（node -e 复刻断言表达式）：原文件断言 true；向窗口内注入 `role: 'menuitemcheckbox'` → 断言 false（变红）；向窗口外（其它菜单行位置）注入 → 断言 true（不误红）。
- 断言数量：仍为同一处 1 条 `ok`，套件总数不变（1577，与 W9 实测一致）。

### 2.4 复跑（本工位亲自运行）

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `node test/test-client.mjs` | **1577 通过 / 0 失败** | 0 |
| `node test/test-badge-client.mjs` | **590 通过 / 0 失败** | 0 |
| `node test/test-mutation.mjs --check-anchors` | **150/150 通过** | 0 |
| `node --check client.js` | 语法检查通过 | 0 |

### 2.5 部署副本一致性复核（15 文件清单逐项 cmp，工作树 vs 部署副本）

| 文件 | cmp |
| --- | --- |
| AGENTS.md / TODO.md / package.json | SAME |
| update.md | DIFF（本工位本轮补记造成，文档面按写域不部署，非部署缺口） |
| docs/PACKAGE-README.md | SAME |
| lib/flow-state.mjs / dispatch-command.mjs / dispatch-gate.mjs / gate.mjs / plan-gate.mjs / services.mjs / todo-gate.mjs / tools.mjs | SAME（8 文件） |
| lib/index.js | **DIFF（部署副本 = git HEAD 版，W5 部署漏项，见第五节问题 1）** |
| client.js | SAME（本工位同步后） |

- `git show HEAD:lib/index.js | cmp` 部署副本：一致（部署副本停留在 1.2.0/HEAD 版）；工作树 lib/index.js 含 `import { setFlowDefault }` 与 apply 内 `setFlowDefault(config?.dispatchFlowDefault === true)`，部署副本无此接线；部署副本 lib/flow-state.mjs 已含 `export function setFlowDefault`（17:24 同步）。
- 部署副本 lib/index.js mtime 停在 2026-12-08 21:15，早于 W5 批次（2026-12-11 17:24）。

### 2.6 未提交状态

- `git log -1` 仍为 `36bbe5d`；`git status` 相对开工基线无新增修改文件（update.md、client.js、test/test-client.mjs 本就在未提交混叠中；reports/flow-w10.md 为新增未跟踪报告）；未 `git add`、未 commit。

## 三、文件

### 3.1 只读清单

- reports/final-review-flow-ui.md（W9 终审问题 1、问题 2）
- reports/final-review-flow.md（W6 终审结论核对）
- reports/flow-w7.md、reports/flow-w8.md（测试数字与部署核对对照）
- reports/flow-switch.md（W5 收口报告，原记「未部署」，与本轮部署例外留痕对照）
- client.js（FlowSwitch/FlowToggleRow 段 :2548-2745、CLIENT_REV :4221、grp-flow :3518）
- test/test-client.mjs（§[36] 窗口化前后 :10076-10194）
- scripts/pre-commit.mjs（update.md 机检字段口径只读核对）
- update.md（顶部 1.3.0-dev 条目 :7-40 与头注）
- ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js、lib/index.js、lib/flow-state.mjs、update.md（部署副本核对）
- git HEAD:lib/index.js（cmp 基准）

### 3.2 写入清单

- update.md（顶部 1.3.0-dev 条目追加 :31-40，既有行未动）
- client.js（仅 :4221 CLIENT_REV 字符串值）
- test/test-client.mjs（仅 :10145-10159 该负断言窗口化及原因注释）
- reports/flow-w10.md（本报告）
- 部署副本 ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js（按验收块三同步，仅此一个部署文件）

## 四、决策

1. **update.md 追加不改写**：遵守「不改既有行」，W5 原测试数字（1571/567）与部署状态原值（「未部署」）保留；新段落以「复跑演进」「补记」标注覆盖关系，读者可看到历史值与演进链。未新增「## 」小节，避免 pre-commit 机检把新小节当作本提交顶部条目（顶部条目仍是 1.3.0-dev）。
2. **断言窗口边界取 FlowSwitch → 下一个 [K] 区段注释**：该窗口恰为 W7 视觉复刻的整个渲染子树（含两组件），既覆盖旧文字值行可能复活的落点，又不扫 grp-flow 之后的其它菜单行；`value: flowOn` 三元保留全文件负断言（该串只可能来自旧开关行实现，无合法复用场景，保留更强覆盖面）。
3. **CLIENT_REV 只改字符串值**：不改注释、不改导出；bump 后立即同步部署副本并核对，避免核对锚与部署态脱节。
4. **lib/index.js 部署缺口不修**：本工位写域只含 client.js；在 update.md 部署字段与报告第五节留痕，处置由 lead 裁决（不自行扩大部署范围）。
5. **不提交、不发版**：未 git add/commit，未改 package.json/版本字段；测试复跑只读，未污染工作树。

## 五、未解决问题

1. **部署副本 lib/index.js 与工作树不一致（部署完整性，待 lead 裁决）**：部署副本等于 git HEAD（1.2.0）版，缺 1.3.0-dev 的 `dispatchFlowDefault` 接线；该文件在 W5「全批 15 文件」部署清单内，但部署副本 mtime 停在 2026-12-08，属 W5 部署漏项（本轮复核发现）。影响面：宿主加载的部署插件缺这一处 Config 接线；因该默认值本身为 false 且宿主通常未配置该键，实际行为影响低，但部署态与工作树不一致，核对纪律要求补齐或明示豁免。建议 lead 裁决：提交后按清单重新同步 lib/index.js 并 cmp 复核，或在 update.md 明确记录跳过原因。本工位按写域未补同步。
2. **无 GUI 真机点验（沿用 W6/W9）**：开关行真实外观、点击切换、回显刷新、hover/focus 环与 i18n 展示仍只有逻辑测试覆盖；CLIENT_REV 新值需宿主重启后才能在 runtime diag 的 rev 字段观察到。
3. **W1-W8 未提交混叠（W9 问题 3 延续）**：无法按 commit 级 diff 切分各工位改动；本工位仅动声明写域三处，相对开工基线无新增修改文件，但混叠本身要等提交后才能按 diff 复核。
4. **部署例外账未销**：本批仍未提交，AGENTS.md §九「已提交批次才同步」的例外状态持续；lead 提交时需把本报告与 update.md 部署字段一并复核，并决定 lib/index.js 与「未提交 WIP 直推」留痕的最终口径。

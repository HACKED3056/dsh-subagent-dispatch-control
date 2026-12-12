# W9 独立终审报告：并发判断开关行 UI 全链路（W7 拨杆化 + W8 瘦身后的当前态）

> 工位：w9-ui-review（独立终审，全新上下文，不复用任何实现工位会话）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 日期：2026-12-11
> 档位：magpie / auto/glm-5.3-flashx / reasoning_effort=max
> 方法：只看代码与亲自实测，不采信任何工位报告的自述结论；报告仅作对照清单使用。未修任何文件。

## 一、结论

**PASS-with-issues**（3 个低危/观感问题 + 1 项沿用 W6 的未解决项；均非行为缺陷，不阻塞收口）。

逐项判定：

| 审计项 | 判定 |
| --- | --- |
| 1. FlowSwitch / FlowToggleRow 结构、a11y、焦点环 | 通过（焦点环与行点亮的两处「诚实降级」注释均如实） |
| 2. grp-flow 纯容器 | 通过（纯 div + role=group + aria-label，无可见标题，key 稳定） |
| 3. writeFlowToggle / readHostSession → flowEnabled 接线 | 通过（与 writeDeepBinding 同构，W7/W8 未动语义） |
| 4. 与官方 Switch/行规格偏差 | 通过（原语规格逐项一致；W8 行 padding/radius 属合理语境适配，判定不修） |
| 5. 测试断言置换质量 | 通过（三态/点击/ops/信息钮/disabled 面全覆盖，无防护被顺手删掉） |
| 6. 独立实测 | 通过（1577/0、590/0、150/150、M150 抓取率 1/1、node --check 通过、部署副本逐字节一致） |
| 7. 越界扫描 | 通过（名称与语义面未出 client.js + 两测试文件的开关行区块；方法学边界见问题 3） |

## 二、证据

### 2.1 FlowSwitch（client.js:2620-2661）与 FlowToggleRow（client.js:2679-2745）

DOM 与 a11y：

- Switch 为 `button[type=button][role=switch][aria-checked][aria-label][title][disabled]`，内部单个 `span[aria-hidden]` 圆点（client.js:2649-2660）。与官方 Switch 原语同构。
- `aria-checked` 只认 `checked === true`（client.js:2652），与读取层「只认字面量 'on'」同口径。
- `disabled` 由 `typeof onChange !== 'function'` 推导（client.js:2622），外部直挂 RouteBadge 时组件仍渲染、按官方 disabled 视觉降级（opacity .5 / cursor default，client.js:2626）。
- 信息钮为 `button[type=button]`，`title` 与 `aria-label` 都承载 `t('menu.flow.hint')`（client.js:2710-2731）；无 Tooltip 原语下的 title 降级，注释写明「不伪造弹层」（client.js:2672-2673、2713）。
- 圆点位移 `translate(16px)`：轨道 36 − 2×padding 2 − 圆点 16 = 16px 行程，算术自洽。

焦点环加与清（client.js:2638-2648）：

- `setFocusRing` 只操作 `event.currentTarget` 的 inline outline / outlineOffset；onFocus 置环、onBlur 清环，两条路径都落到同一函数，无遗漏分支。
- 失焦路径核对：唯一置环点是 onFocus，唯一清环点是 onBlur；组件卸载时 inline style 随节点销毁，无残留通道。disabled 态下按钮不接收焦点，onFocus 不触发，无「disabled 仍显环」问题。
- 注释如实性：client.js:2635-2637 写明「无法区分 focus-visible 与鼠标聚焦，按聚焦即显环处理（诚实降级）」——与实现一致（onFocus 无条件置环，鼠标点击也会显环）。属已声明的降级，不是注释失实。
- 行级 onFocus/onBlur 冒泡：client.js:2694-2696 写明「此口径下信息钮聚焦也会点亮行，属诚实降级」——与实现一致（行级 onFocus 置 hover，信息钮聚焦会冒泡点亮整行）。注释如实。
- hover 只在 writable 时挂（client.js:2690-2700），与官方 `.row:has(.toggle:not(:disabled)):hover` 前提一致；不可写时不给可点反馈，§[20]⑧ 有断言钉住（test/test-badge-client.mjs:3901-3902）。

开关行仍是一个未加 tabindex 的 div，点击行体不切换（只有 Switch 可点），与官方行交互一致。

### 2.2 grp-flow 容器（client.js:3517-3528，buildMainRows 第三段）

- `h('div', { key: 'grp-flow', role: 'group', 'aria-label': t('menu.group.flow') }, [FlowToggleRow])`：纯 div、role=group、aria-label 用 i18n 键，children 只有 `key: 'flow-toggle'` 一行，不渲染可见标题。
- key 为静态字符串 `'grp-flow'` / `'flow-toggle'`，列表无动态序号，键稳定。
- client.js 内 `grp-flow` 仅此一处（grep 全文 4 处命中均为本容器与注释；MenuGroup 写法未残留）。
- `menu.flow.on` / `menu.flow.off` 两键保留在 zh/en 字典（client.js:524-525、572-573），行内不渲染，与 W8 注释口径一致（client.js:3514-3515）。

### 2.3 writeFlowToggle（client.js:1627-1674）与读数接线

与 writeDeepBinding（client.js:1483-1545）逐段对照：

| 结构 | writeDeepBinding | writeFlowToggle | 同构 |
| --- | --- | --- | --- |
| sessionId 空值早退 | `:1484` | `:1628` | 是 |
| readTable：快照 null/undefined → undefined；sessions 缺失 → {}；parseSessions 失败 → {} | `:1485-1491` | `:1629-1635` | 是 |
| buildOps：form 不可用 / mutate 非函数 → undefined | `:1492-1499` | `:1636-1643` | 是 |
| 快照不可读 → 放弃（不按空表覆盖） | `:1501-1502` | `:1645-1646` | 是 |
| entry 浅拷贝 + 先删后插（键移表尾） | `:1504-1506` | `:1648-1650` | 是 |
| 只改本条目自有字段 | deep 三字段 | 仅 `dispatchFlow`（`:1651`） | 是 |
| trimSessions 容量裁剪 | `:1523` | `:1654` | 是 |
| writeSessionsTable await 真实 mutate | `:1525-1532` | `:1656-1663` | 是 |
| 失败 console.warn 一次 | `:1533-1541` | `:1664-1672` | 是 |

有意差异（W4 已声明，W6 已审，W7/W8 未动）：无「删除恢复默认」分支，显式写 `'on'`/`'off'`；只接受严格 `true` 写 `'on'`（client.js:1617-1623 注释与 `:1651` 实现一致）。

读数接线：`useHostBridgeSync` 复合快照 `{ deepBinding, flowEnabled }`（client.js:2889-2925），复用既有 `form.subscribe(rebind)`，不新增 hook、不新增订阅；`flowEnabled: stores.readHostSession?.(sessionId)?.dispatchFlow === 'on'`（client.js:2913）只认字面量。外壳 `flowEnabled: hostBridgeState.flowEnabled === true` + `onToggleFlow: (enabled) => stores.writeFlowToggle(sessionId, enabled)`（client.js:3026-3027）。行内 `onChange` 不 await Promise、不关菜单（client.js:2736-2740），与旧 OptionRow onActivate 行为一致。

W4 落点在当前工作树的行号漂移（writeFlowToggle 1623 → 1627、grp-flow 3299 → 3517 等）全部由 W7 新增的 FlowSwitch/FlowToggleRow 组件块（client.js:2548-2745，约 200 行）整体插入引起，属位置漂移而非语义改动；W7/W8 未触碰 writeFlowToggle/writeDeepBinding 函数体。

### 2.4 与官方事实的偏差核对

任务书给定的官方规格 vs 当前实现：

| 官方事实 | 实现 | 判定 |
| --- | --- | --- |
| 轨道 36×20 / padding 2 / 999px | client.js:2568-2572 | 一致 |
| 圆点 16×16 / 50% / transform .12s | client.js:2578-2581、2633 | 一致（transition 为 `transform .12s ease`，测试断言同串） |
| 选中 `--dsw-alias-brand-primary` | client.js:2625 | 一致 |
| 未选 `--dsw-alias-border-l3` | client.js:2625 | 一致 |
| disabled opacity .5 | client.js:2626 | 一致 |
| focus ring token | client.js:2642 | 一致（`--dsw-focus-ring-width` solid `--dsw-focus-ring-color,var(--dsw-alias-state-business-primary)`，offset 2px） |
| 行 '0 8px' / `--dsw-radius-md` | client.js:2599-2600 用 '6px 7px' / `var(--dsw-radius-sm)` | 有意偏离 |

W8 行 padding/radius 偏离的判定：**合理的语境适配，不是应修的偏差**。理由：

1. 官方 '0 8px' / radius-md 是面板语境；本菜单相邻 OptionRow 的节奏是 '6px 7px' / radius-sm（client.js:314-331 optionStyle）。照搬官方行口径会让开关行比相邻行更宽更凸、行节奏脱节——这是用户拿官方截图对比后的判定（client.js:2558-2562、2586-2589 注释如实记录）。
2. 行高 34px、space-between、gap 16 仍按官方行保留（client.js:2596-2598），Switch 原语本体零偏离。
3. 偏离被测试双向钉住：§[20]① 断言 padding '6px 7px' / radius-sm（test/test-badge-client.mjs:3688-3696），§[36]② 用 flowRowBaseStyle 窗口断言同一组值（test/test-client.mjs:10153-10160），不是无守卫的随手改。

### 2.5 测试断言置换质量（对照 reports/flow-w4.md 记录的置换前面，以代码实况为准）

test/test-badge-client.mjs §[20]（:3582-3921）当前 70 条断言（W4 47 → W7 +22 → W8 +1，与套件总数 567 → 589 → 590 对账一致）。W4 记录的行为面逐项核对：

| W4 原行为面 | 现落点 | 状态 |
| --- | --- | --- |
| 渲染三态（on/off/缺失/脏值） | ② 五例 × aria-checked + flowOn 入参（:3740-3766），含数字 123、'ON' 变体 | 保留并加强（文字值改为 aria-checked 语义） |
| 点击切换 ops 形状 / 字段保留 / 键移表尾 | ③（:3788-3800） | 保留 |
| 菜单不关、仍在主视图 | ③（:3801-3804） | 保留 |
| 回显刷新 | ③ aria-checked / flowOn / transform 三断言（:3806-3813） | 保留（文字值「开启」由拨杆状态替代） |
| 双向切换 | ③ 再点写回 off（:3814-3820） | 保留 |
| 外壳直调 await 真实结果 | ④（:3823-3838） | 保留 |
| 快照不可读放弃写入 | ⑤（:3841-3863） | 保留 |
| 既有分组零漂移 | ⑥（:3866-3883） | 保留 |
| i18n 五键两侧同在 | ⑦（:3905-3921） | 保留 |
| 信息钮 | ① 尺寸/title/aria-label/ⓘ 降级（:3723-3732） | W7 新增，覆盖面扩大 |
| 无写入通道 disabled | ⑧（:3885-3903） | W7 新增 |
| 旧文字值行已移除 | ① 不出现开启/关闭、无同名 OptionRow（:3733-3737）+ §[36]② 负断言 | 保留为负断言 |

未被顺手删掉的防护确认：快照不可读不抛错且一次 mutate 都不发生（⑤）、其它会话条目原样（③⑤）、只写单条 set sessions（③ 正反向）、直调写入只改 dispatchFlow（④）、行内不出现文字值（①②）均在。W8 把「分组 label = 并发判断」拆为「div/role/aria-label」+「无可见 label 子节点」（:3678-3686），覆盖面不减反增。

test/test-client.mjs §[36]（:10076-10179）当前 23 条（W4 17 → W7 +6 → W8 两条护栏 1:1 改写计数不变，与 1571 → 1577 → 1577 对账一致）。字典键集合、writeFlowToggle 读-改-写正则、writeSessionsTable 链路护栏均在；W8 容器护栏改为纯 div 正则（:10132-10134）、布局护栏窗口化取 flowRowBaseStyle 段避免假命中（:10153-10160），改写是 1:1 不是删防护。

M150 锚（test/test-mutation.mjs:2126-2133）find 串 `flowEnabled: stores.readHostSession?.(sessionId)?.dispatchFlow === 'on',` 在当前 client.js 仍唯一命中，未因 W7/W8 漂移。

### 2.6 独立实测（本工位亲自跑，非转述）

| 命令 | 结果 |
| --- | --- |
| `node test/test-client.mjs` | **1577 通过 / 0 失败**，退出码 0 |
| `node test/test-badge-client.mjs` | **590 通过 / 0 失败**，退出码 0 |
| `node test/test-mutation.mjs --check-anchors` | **150/150 通过** |
| `node test/test-mutation.mjs --only=M150` | **抓取率 1/1，退出码 0**（变异被抓，还原复跑全绿） |
| `node --check client.js` | 通过（SYNTAX_OK） |
| `cmp ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js client.js` | 无输出（逐字节一致）；两次复核均一致 |

部署副本字节数 630076，与工作树一致；ops_inspect 报告的文件 revision `55449d6a…` 与 W8 报告记录的 sha256 前缀一致。

### 2.7 越界扫描

- `FlowSwitch` / `FlowToggleRow` / `grp-flow` / `writeFlowToggle` / `menu.flow.*` 全仓命中只在 client.js、test/test-badge-client.mjs、test/test-client.mjs、reports/*、TODO.md、update.md；lib/、index.js 零命中。
- client.js 无残留 `MenuGroup grp-flow` 写法（grep `grp-flow` 仅 :3518 容器与注释）。
- 字典 5 键仍只 5 键，zh/en 两侧同在（§[20]⑦ 与 §[36]① 双重钉住）。
- writeFlowToggle / readHostSession 函数体与 W6 终审描述一致，未被 W7/W8 改语义。
- 测试数字对账：W4 567/1571 → W7 589/1577 → W8 590/1577 → 本次实测 590/1577，链路闭合。

方法学边界（如实声明）：本批 W1-W8 全部未提交（git status 混叠），无法按 commit 把 W7/W8 与 W1-W5 的 client.js 改动逐 hunk 切开。越界结论基于三件事的交集：当前态名称扫描无外溢、W6 已审的写入通道/字典区当前态未变、两套件全绿且开关行断言面与 W7/W8 自述的改动区吻合。不排除混叠中藏着未被名称扫描命中的无关微改，但两套件 2167 条断言全绿将其压到很低。

## 三、文件

### 3.1 只读清单

- client.js（FlowSwitch/FlowToggleRow :2548-2745、writeFlowToggle :1627-1674、writeDeepBinding :1483-1545、useHostBridgeSync :2860-2928、buildMainRows grp-flow :3487-3528、字典 :522-526/:570-574、optionStyle :314-331、CLIENT_REV :4221）
- test/test-badge-client.mjs（§[20] :3582-3921）
- test/test-client.mjs（§[36] :10076-10179）
- test/test-mutation.mjs（M150 :2126-2133，只读核对 find 串）
- reports/flow-w4.md、reports/flow-w7.md、reports/flow-w8.md、reports/final-review-flow.md（对照清单，不采信自述结论）
- update.md（部署/批次字段核对）
- ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js（部署副本，cmp）

### 3.2 写入清单

- reports/final-review-flow-ui.md（本报告，唯一写入）

## 四、决策

1. **W8 行 padding/radius 偏离官方行**：判合理语境适配，不修。官方口径是面板语境，本菜单相邻行是 optionStyle 节奏；Switch 原语本体（36×20/2/999/16/50%/.12s/双色 token/disabled .5/focus ring）逐项一致。已双向入测。
2. **焦点环「聚焦即显环」与「信息钮聚焦点亮行」**：两处均为注释如实的诚实降级，不判缺陷。inline style 无法表达 `:focus-visible` / `:has(:focus-visible)`，复刻手段与声明一致。若后续要收窄，需注入样式表（成本高于收益），不建议本批动。
3. **writeFlowToggle 视为 W4/W6 产物未被 W7/W8 触碰**：函数体当前态与 W6 终审描述逐段同构，行号漂移可由 W7 组件块插入完全解释。不重开 W6 结论。
4. **测试置换**：判定为「语义更新 + 覆盖面扩大」，不是删防护。三态从文字值改为 aria-checked 是随呈现层升级的必要置换，脏值/缺失/大小写变体用例保留。
5. **结论取 PASS-with-issues 而非 PASS**：问题 1、2 是真实存在、可复现的流程/护栏精度问题（虽零行为影响）；问题 3 是方法学边界，应留痕。判定权在 lead。

## 五、未解决问题

1. **问题 1（低危，流程/文档漂移）**：update.md 的 1.3.0-dev 批次头（update.md:7 起）批次内容清单停在 W5 收口口径，未记录 W7 拨杆化、W8 瘦身与纯容器两轮视觉改动及对应测试数字（590/1577）；client.js:4221 `CLIENT_REV` 仍为 `'v1.1.1'`，收口前无法用该标记区分部署态。复现：读 update.md 头部 1.3.0-dev 段对照 reports/flow-w7.md 与 reports/flow-w8.md 的实测数字；读 client.js:4221。建议：收口批在 update.md 1.3.0-dev 段补 W7/W8 两行（内容 + 测试数字 + 部署字段）；CLIENT_REV 是否随 WIP bump 由 lead 裁决（W7 任务书明确不 bump；但 W7/W8 已按任务书把未提交 WIP 直推部署目录，与 AGENTS.md §九「已提交批次才同步」构成既成事实的例外，需在 update.md 部署字段留痕，否则下一工位无法对账）。
2. **问题 2（观感，护栏精度）**：test/test-client.mjs:10146 `!source.includes("role: 'menuitemcheckbox'")` 是 client.js 全文件负断言。当前全仓无该串、断言为绿；若未来其它菜单行合法使用 menuitemcheckbox 角色会误红。建议：收口时不动；下次触碰 §[36] 时把负断言窗口化到 grp-flow/开关行代码段（同 :10155 flowRowBaseStyle 窗口化先例）。
3. **问题 3（方法学边界，非缺陷）**：W1-W8 未提交混叠，W7/W8「只动 client.js + 两测试文件开关行区块」无法按 commit 逐 hunk 证明，本工位以名称扫描 + W6 描述对账 + 测试数字链闭合作交集判定（见 2.7）。若 lead 需要 commit 级证据，须等本批提交后按 diff 切分复核。
4. **沿用 W6 的未解决项**：无 GUI 真机点验。开关行真实外观、点击切换、回显刷新、hover/focus 环与 i18n 展示只有逻辑测试覆盖（本工位同样无浏览器），W6 终审（reports/final-review-flow.md:84）已记录，当前态仍未补。建议用户重启宿主后按官方截图对比点验一次。
5. **观感残留（不计问题数）**：test/test-badge-client.mjs:3584 段首注释仍写「分组 + 开关行」，与 W8 纯容器口径措辞不一（钉住的判据 ① :3591-3592 已更新为纯 div）。零行为影响，下次触碰 §[20] 时顺手对齐即可。

（本工位未修任何文件；以上问题均只记录上报，处置由 lead 裁决。）

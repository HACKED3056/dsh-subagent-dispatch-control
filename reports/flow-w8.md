# W8 工位报告：并发判断开关行瘦身（去掉可见分组标题 + 行内边距与圆角对齐本菜单节奏）

> 工位：w8-flow-slim
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 批次：v1.3.0-dev 并发判断开关视觉修订（只动呈现层；FlowSwitch 拨杆本体、写入通道、字典、footer 提示行零改动）
> 日期：2026-12-11

## 一、结论

两处根因按任务书修复，两个验收块全部落地：

1. **可见分组标题去除**：buildMainRows 的 grp-flow 从
   `h(MenuGroup, { key: 'grp-flow', label: t('menu.group.flow') }, [...])`
   改为纯 `div` 容器（`key: 'grp-flow'` / `role: 'group'` /
   `'aria-label': t('menu.group.flow')`），不再渲染约 26px 的灰色小标题；
   开关行直接跟在主菜单最后一行之后，对齐官方「启用智能体团队协作」行无分组标题的形态。
   i18n 键 `menu.group.flow` 保留（改作 aria-label 用），字典 zh/en 一字未改、未删键。
2. **行节奏对齐本菜单**：`flowRowBaseStyle` 的 padding `'0 8px'` → `'6px 7px'`、
   borderRadius `'var(--dsw-radius-md)'` → `'var(--dsw-radius-sm)'`，与本菜单
   `optionStyle`（client.js:314，OptionRow 行）的 `'6px 7px'` / `--dsw-radius-sm` 一致；
   minHeight 34px、space-between、gap 16 保持官方行口径（与本菜单 OptionRow 同高）。
   注释同步写明：官方 TeamModeToggle 的 `0 8px` / radius-md 是面板语境，不照搬。
   其它一律未动：FlowSwitch（36×20 原语规格）、写入通道（writeFlowToggle）、
   hover/focus 逻辑、菜单不关行为、字典、footer 提示行。
3. **测试与部署**：
   - `node test/test-client.mjs`：1577 通过 / 0 失败（断言数不减，护栏 1:1 更新）
   - `node test/test-badge-client.mjs`：**590 通过 / 0 失败**（589 → 590，新增
     「容器无可见 label 子节点」1 条，无净删除）
   - `node --check client.js` 通过
   - `node test/test-mutation.mjs --check-anchors`：150/150 通过（M150 等既有锚未漂移）
   - 部署：`cp client.js ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js` 后
     `cmp` 无输出、两侧 sha256 一致（630076 字节）；只同步这一个文件，未 git 提交。

## 二、证据

### 2.1 复跑数字（改动前实测基线 → 改动后实测）

| 套件 | 改动前 | 改动后 | 说明 |
| --- | --- | --- | --- |
| node test/test-client.mjs | 1577 通过 / 0 失败 | **1577 通过 / 0 失败** | §[36] 两条护栏按 1:1 更新（容器写法 + 布局值），计数不变 |
| node test/test-badge-client.mjs | 589 通过 / 0 失败 | **590 通过 / 0 失败** | §[20] ① 原「分组 label = 并发判断」拆为「div/role/aria-label」断言 + 新增「无可见 label 子节点」断言 |

§[20] 其余拨杆断言零漂移并全部通过：三态（on/off/缺失/数字脏值/大小写变体）、
点击写入 ops 形状与菜单不关、信息钮、无写入通道 disabled、写入通道 read-modify-write、
既有主菜单分组、zh/en 字典键集合。

新增/更新断言的实跑输出（节选）：

```text
 ok  ① 主菜单含开关容器（key grp-flow）
 ok  ① 容器为纯 div、role=group、aria-label=并发判断
 ok  ① 容器无可见 label 子节点（group children 只有 flow-toggle 行）
 ok  ① 容器内含开关行（FlowToggleRow）
 ok  ① 开关行在 grp-flow 容器内（容器只含这一行）
 ok  ① 行布局对齐本菜单 OptionRow 节奏（min-height / 对齐 / 间距 / 内边距 / 圆角）
```

### 2.2 静态与守护检查

| 项 | 结果 |
| --- | --- |
| node --check client.js | 通过 |
| node test/test-mutation.mjs --check-anchors | 150/150 通过（M150 find 串未漂移） |
| test/ 内残留旧引用扫描：`label: t('menu.group.flow')`、`h(MenuGroup, { key: 'grp-flow'`、`padding: '0 8px'`、`--dsw-radius-md` | 0 命中 |
| client.js 字节数 | 628177（W7 态）→ 630076（本工位态） |
| 部署副本 cmp / sha256 | cmp 无输出；两侧 `55449d6a…ac403e` 一致 |
| 新增文案 emoji / 中文感叹号 | 0 / 0 |

### 2.3 关键落点行号（client.js，当前工作树）

- W8 样式口径注释：L2558-L2562。
- 行基础样式 `flowRowBaseStyle`：L2591；`padding: '6px 7px'` L2599、
  `borderRadius: 'var(--dsw-radius-sm)'` L2600、`minHeight: '34px'` L2598 保持。
- 开关行组件 `FlowToggleRow`：L2679（组件体与 hover/Switch 接线未动）。
- `buildMainRows` JSDoc：L3371-L3376（写明开关行是无可见标题的裸行）。
- grp-flow W8 说明注释：L3507-L3513。
- 纯 div 容器 + `FlowToggleRow`：L3517-L3527（`key: 'grp-flow'` L3518、
  `role: 'group'` L3519、`'aria-label': t('menu.group.flow')` L3520）。

测试落点：

- `test/test-badge-client.mjs`：§[20] 容器断言 L3679/L3681、行布局断言 L3688。
- `test/test-client.mjs`：§[36] `key: 'grp-flow'` 存在断言 L10129、
  纯 div 容器护栏 L10132、flowRowBaseStyle 窗口化布局护栏 L10155-L10157。

### 2.4 部署核对原始输出（节选）

```text
CMP_SAME
-rwxrwxrwx 1 HACKED HACKED 630076 Dec 11 18:03 client.js
-rwxrwxrwx 1 HACKED HACKED 630076 Dec 11 18:05 .../.dsh/plugins/dsh-subagent-dispatch-control/client.js
55449d6a3c858e583730259168c3b8e34f9d3369c5e63782e039e72a60ac403e  client.js
55449d6a3c858e583730259168c3b8e34f9d3369c5e63782e039e72a60ac403e  .../.dsh/plugins/dsh-subagent-dispatch-control/client.js
```

## 三、文件

### 3.1 只读清单

- client.js：FlowSwitch / flowSwitchTrackStyle / flowSwitchThumbStyle（拨杆本体）、
  writeFlowToggle 写入通道、hover/focus 逻辑、字典（zh/en）、footer 提示行、
  其它菜单分组（grp-inherit / grp-pick / grp-models 等）——逐项核对未改。
- test/test-mutation.mjs（只跑 `--check-anchors`，未改锚表）。
- AGENTS.md（协作与报告五段契约）。
- 官方行事实：宿主 TeamModeToggle 行口径（由任务书给出，按条核对，未改宿主文件）。

### 3.2 写入清单

- client.js（grp-flow 容器改纯 div + flowRowBaseStyle 内边距/圆角 + 对应注释）
- test/test-badge-client.mjs（§[20] 容器断言与行布局期望同步，新增 1 条断言）
- test/test-client.mjs（§[36] 容器护栏与布局护栏同步）
- reports/flow-w8.md（本报告）
- ~/.dsh/plugins/dsh-subagent-dispatch-control/client.js（部署副本，cmp 一致；其它文件未动）

## 四、决策

1. **用纯 div 而不是 `MenuGroup` 的 label: undefined**：任务书指定纯 div 容器。
   即便 MenuGroup 的 label 为空，分组组件仍可能保留分组间距语义；纯 div 能确保
   「零可见标题行、零额外留白」，同时用 `role: 'group'` + `aria-label`
   保住可访问性分组语义（键 `menu.group.flow` 保留不删、字典不改）。
2. **i18n 键保留不删**：`menu.group.flow` 改作 aria-label 使用；`menu.flow.on` /
   `menu.flow.off` 按 W7 决定继续保留（行内不渲染、命令回执与测试仍核对字典）。
   本工位不改键、不改字典，测试的字典断言零漂移。
3. **测试断言按语义替换而非删除**：§[20] 原「分组 label = 并发判断」与新实现直接
   冲突，替换为「纯 div / role group / aria-label」+「无可见 label 子节点」两条，
   总数 589 → 590，不净删除；§[20] 其余拨杆断言与 §[36] `key: 'grp-flow'` 存在断言
   保留，`key` 语义仍真（容器 key 仍在）。
4. **test-client 布局护栏窗口化**：新期望 `'6px 7px'` / `--dsw-radius-sm` 与
   `optionStyle` 同值，若仍用全局 `source.includes` 会命中 optionStyle 变成假护栏；
   改为截取 `const flowRowBaseStyle = {` 起 600 字符窗口核对，护栏仍能钉住开关行。
   这是测试实现细节，未扩大生产代码改动范围。
5. **`6px 7px` 取 OptionRow 全值**：垂直 6px 与相邻 OptionRow 完全同值，行高仍由
   minHeight 34px 保证；水平 7px 让容器内左右与其它菜单行对齐。行高、space-between、
   gap 16 保留官方行口径（三者与本菜单 OptionRow 同高不冲突）。
6. **部署为未提交 WIP 直推**：按任务书要求只同步 client.js 供宿主重启验收；
   仓库 AGENTS.md「未提交 WIP 不部署」纪律本次由任务书覆盖。未做 git 提交、
   未改 update.md / TODO.md（批次变更日志由 lead 汇总）。
7. **任务板记账缺口如实记录**：本工位启动时共享任务板最新条目为 task-96，
   无 W8 条目（任务以 lead 消息直接下达），因此未调用 team_task_update
   claim/complete；请 lead 在任务板上补记，或接受本报告作为完成凭据。

## 五、未解决问题

1. **宿主活体视觉待用户验收**：本工位只验证了渲染树结构与样式值，未在 Electron
   宿主里截图对比。重启宿主后需用户确认：开关行上方不再出现「并发判断」灰色小标题
   与约 26px 额外高度、行内边距/圆角与相邻菜单行一致、行高仍为 34px 节奏。
2. **W7 遗留两项未动**（按「不扩大范围」纪律）：disabled 态无专属文案（受 5 键约束，
   需新增键才能明确「不可用」说明）；官方开关行是否支持整行点击切换未核实。
3. **部署为未提交 WIP 直推**：合并批次时需在 update.md 补测试数字与部署字段；
   本工位只动 client.js 一个文件，lib/ 与字典未变，无其它部署文件需同步。

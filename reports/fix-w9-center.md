# W9 面板展开位置改水平居中（含老宿主回退同步）

工位：w9-center（面板微调 W9，task-85）。写域：client.js、test/test-client.mjs、
test/test-badge-client.mjs、reports/fix-w9-center.md。
路由：deepseek-flash · effort=max。开工 2026-12-09 14:29，收工约 14:52。

## 一、结论

1. **展开位置改为视口水平居中（已交付）**。用户裁决（2026-12-09，图二红框位置样式；
   已反驳三点保留理由：反正都挡内容、点击别处即收起、偏好居中）：
   `.tp-menu` 定位由 `right:anchor(right)`（右缘对齐触发器）改为
   `left:50%;transform:translateX(-50%)`（视口水平居中）；垂直保持
   `top:calc(anchor(bottom) + 8px)` 紧跟触发器下方。`position:fixed`、
   `position-anchor:var(--tp-anchor)` 与 anchor 机制未动。
2. **三处落点核对结果**：主规则 `.tp-menu`（client.js:3984）已改；
   `#tp-menu-body` 规则（:3996）**不含定位属性**（只有 max-width / max-height /
   scrollbar），按任务书「若含定位」条件不改；`@supports not (position-anchor)`
   老宿主回退（:4000-4002）同步改为 `top:56px;left:50%;transform:translateX(-50%)`，
   删掉 `right:16px`（残留会与居中裁决矛盾）。三处结论均落盘在下文证据与决策。
3. **DOM 隔离页实测居中成立、垂直关系与封顶不变**。在 1026x570 视口、且模拟宿主皮肤
   「页头比视口宽 57px、触发器右缘超出视口 57px」的现场下：菜单中心与视口中心偏差
   仅 **0.2px**，菜单顶边 = 触发器底边 + **8px**，宽 = **420px**（600px 不可压缩内容被封顶），
   高 = **285.2px** = min(320px, 50vh)（封顶生效且纵向可滚：scrollHeight 405 > clientHeight 273）。
   触发器从右缘（right=1083.4）移到左侧（right=300）后菜单中心不变（513.2px），
   证明菜单不再跟随触发器。
4. **附带收益成立：菜单侧「右溢出 57px」问题消失**。此前 `right:anchor(right)` 让菜单右缘
   跟随触发器右缘（reports/fix-a-panel.md 未解决 3：触发器 right=1083 > 视口 1026，
   菜单右缘被带到 1083，右溢出约 57px）。居中后菜单右缘 = 723.2，稳定落在视口内，
   与触发器是否越界无关。触发器自身的右溢出仍是宿主皮肤布局问题，与本插件无关。
5. **两套件零回归、断言只增不减**：test-client **1536 → 1538 通过 / 0 失败**；
   test-badge-client **513 → 514 通过 / 0 失败**。变异锚 `--check-anchors` **137/137**
   仍全绿（本轮未新增锚，锚候选见第二节与第三节，入组归 lead）。
6. **两个锚候选均定向复验「修坏必红」**：主规则回退右缘对齐 → test-client 2 红 +
   test-badge-client 1 红；老宿主回退回退 `right:16px` → test-client 回退断言 1 红。

## 二、证据

### 2.1 隔离复测页（DOM 实测）

做法：用生成脚本从仓库 client.js 的 `CSS = \`...\`` 模板字面量原样抽取全部 CSS（无插值，
逐字），生成隔离页（临时目录，非仓库产物），页头宽 = 视口 + 57px 模拟宿主皮肤现场，
菜单内放 600px 不可压缩子元素与 20 行长列表，然后用 chrome-devtools MCP 的
evaluate_script 读取 rect / computed / CSSOM。视口 1026x570。

实测值（JSON 原始返回节选）：

- 触发器 rect：left 1029.6、right 1083.4、top 8、bottom 32（right - 1026 = **57**，
  复现 fix-a-panel.md 未解决 3 的触发器越界现场）。
- 菜单 rect：left **303.2**、right **723.2**、top **40**、bottom 325.2、
  width **420**、height **285.2**。
- 水平居中：中心 = (303.2 + 723.2) / 2 = 513.2，视口中心 = 513，偏差 **0.2px**。
- 垂直关系：菜单 top 40 − 触发器 bottom 32 = **8px**。
- computed：`left:513.2px`、`top:40px`、`transform:matrix(1,0,0,1,-210,0)`
  （即 translateX(-50%)，420px 的一半）、`max-width:420px`、
  `max-height:285.2px`（= min(320px, 50vh)）、`position:fixed`。
- 封顶与滚动：宽恰好 = min(420, 100vw−24) = 420；高恰好 = min(320, 50vh) = 285；
  `scrollHeight 405 > clientHeight 273`（内容多时纵向滚动保留）。
- 触发器位置无关性：把页头宽从 calc(100vw + 57px) 改成 300px 后，触发器 right 1083.4 → 300，
  菜单中心仍 **513.2**（与视口中心偏差 0.2px），说明菜单不再跟随触发器左/右缘。
- 老宿主回退规则在 CSSOM 中解析正确：`CSSSupportsRule` 的 conditionText =
  `not (position-anchor: --tp)`，内部规则 = `.tp-menu { top: 56px; left: 50%;
  transform: translateX(-50%); }`；现代宿主 `CSS.supports('position-anchor: --tp')` = true，
  回退未生效（computed top = 40px 而非 56px），符合预期。
- 10 项检查全部 true：anchorSupported / triggerRightOverflow57 / horizontalCentered /
  verticalBelowTrigger8 / widthCapped420OrViewport / widthEqualsCap /
  heightCapped320OrHalfVh / insideViewport / fallbackRulePresent / fallbackNotApplied。

局限（如实记录）：chrome-devtools MCP 的 take_screenshot 与 resize_page 两次调用均在 50 秒
超时（截图未取到、窄视口未实测）；封顶公式本轮未改动，窄视口分支依靠 computed
max-width=420px 与 max-height=285.2px=50vh 证明公式解析正常。

### 2.2 测试与锚校验

- 改前基线（本会话实测）：`node test/test-client.mjs` = **1536 通过, 0 失败**；
  `node test/test-badge-client.mjs` = **513 通过, 0 失败**。
- 改后：test-client = **1538 通过, 0 失败**（+2）；test-badge-client = **514 通过, 0 失败**（+1）。
  `node test/test-mutation.mjs --check-anchors` = **锚点校验：137/137 通过**（既有锚 find 串
  与新源码不冲突，无需改锚）。
- test-client [5b] 用 1 条反漂移断言替换旧的「CSS 含 anchor(right) 对齐」：
  `W9：菜单规则不再用 anchor(right) 右缘对齐（改为视口水平居中）`；
  新增 2 条：`W9：菜单水平居中（主规则 .tp-menu 含 left:50% 与 transform:translateX(-50%)）`、
  `W9：老宿主 @supports 回退顶部居中且不再 right:16px（top:56px + left:50% + translateX）`。
- test-badge-client [9] 安全面新增 1 条合并包护栏：
  `合并包：进度面板水平居中（主规则 .tp-menu 含 left:50% + translateX(-50%)，无 anchor(right)）`。
- 自证循环修正（如实记录）：首版居中断言用 `source` 全文匹配，定向复验发现当主规则被改回
  右缘对齐时，`@supports` 回退规则里的 `left:50% + translateX(-50%)` 会让断言**假绿**；
  已改为只取第一条 `.tp-menu` 规则体（test-client 复用既有 `menuRule`，test-badge-client 新增
  `w9MenuRule` 提取），复验后主规则回退会真红。

### 2.3 锚候选定向复验（临时副本，client.js 每次还原并核对 sha）

复验方式同既往报告：对仓库 client.js 做 find/replace，跑两套件取红断言，随后还原；
还原后 sha 一致（e2fba65df36a），仓库源码未被遗留修改。

- 候选 W9-A（打主规则居中；find 命中 1 次）：
  - find：`top:calc(anchor(bottom) + 8px);left:50%;transform:translateX(-50%);right:auto;bottom:auto;`
  - replace：`top:calc(anchor(bottom) + 8px);right:anchor(right);bottom:auto;left:auto;`
  - 实测红：test-client 1536 通过 / **2 失败** ——
    `✗ W9：菜单规则不再用 anchor(right) 右缘对齐（改为视口水平居中）`、
    `✗ W9：菜单水平居中（主规则 .tp-menu 含 left:50% 与 transform:translateX(-50%)）`；
    test-badge-client 513 通过 / **1 失败** ——
    `FAIL 合并包：进度面板水平居中（主规则 .tp-menu 含 left:50% + translateX(-50%)，无 anchor(right)）`。
- 候选 W9-B（打老宿主回退；find 命中 1 次）：
  - find：`  .tp-menu{top:56px;left:50%;transform:translateX(-50%)}`
  - replace：`  .tp-menu{top:56px;right:16px}`
  - 实测红：test-client 1537 通过 / **1 失败** ——
    `✗ W9：老宿主 @supports 回退顶部居中且不再 right:16px（top:56px + left:50% + translateX）`；
    test-badge-client 514 通过 / 0 失败（合并包护栏不覆盖回退，符合预期）。

## 三、文件

写入清单（仅本工位写域，共 4 个）：

- `client.js`：
  - `:3976-3983` 注释：定位策略改为「垂直紧跟触发器 + 视口水平居中」，写明 W9 用户裁决与
    右溢出 57px 附带收益；
  - `:3984` `.tp-menu` 主规则：`right:anchor(right);...;left:auto` →
    `left:50%;transform:translateX(-50%);right:auto`（封顶 / 滚动 / 阴影等其余属性不变）；
  - `:3993-4002` `@supports not (position-anchor: --tp)` 回退：`top:56px;right:16px` →
    `top:56px;left:50%;transform:translateX(-50%)`，注释说明不得残留 right:16px；
  - `:3996` `#tp-menu-body` 规则未改（不含定位属性，按任务书条件不适用），仅作核对对象。
- `test/test-client.mjs`：`[5b]` 节替换 1 条、新增 2 条 W9 断言（见 2.2）。
- `test/test-badge-client.mjs`：`[9]` 节新增 1 条合并包 W9 护栏（见 2.2）。
- `reports/fix-w9-center.md`：本报告。

只读清单（未改）：

- `test/test-mutation.mjs`（只读锚格式与 `--check-anchors`；锚候选见 2.3，入组不在本工位写域）。
- `update.md` / `TODO.md`（公共写点归 lead；其中「菜单右溢出约 57px 未修」口径需按 W9 更新）。
- `~/.dsh/plugins/dsh-subagent-dispatch-control/client.js`（部署副本；WIP 不部署，未同步、未核对）。
- 隔离复测页与生成/复验脚本（临时目录 `%TEMP%/w9-verify/`，非仓库产物，收工不保留交付价值）。
- 活体 DSH GUI（chrome-devtools MCP 仅打开隔离页做测量；未改宿主、未注入活体页面）。
- `reports/fix-a-panel.md`（只读引用其「未解决 3」右溢出 57px 现场作为对照）。

## 四、决策

1. **居中基准取视口中心，不是「相对触发器中心」**。用户说的是图二红框位置样式；触发器在
   宿主皮肤里可能越界（右缘 1083 > 视口 1026），相对触发器居中会跟着越界，视口居中才能
   稳定落到「红框」位置，并顺带消除菜单侧右溢出。实现用 `left:50%` + `transform:translateX(-50%)`：
   `width:max-content` 下无法用 margin 负值（需要已知宽度），transform 百分比以自身盒宽为基准，
   对 240-420px 动态宽度都成立。
2. **只改水平轴**：垂直仍 `top:calc(anchor(bottom) + 8px)`，`position-anchor` / anchor 机制、
   `position:fixed`、z-index、封顶（min(420px,100vw-24px) / min(320px,50vh)）、滚动条配色全部不动；
   故 W4/W8 的既有断言与锚不受影响（`--check-anchors` 137/137 佐证）。
3. **显式写 `right:auto`**：与 `left:50%` 配对，避免宿主或后续规则残留 right 值参与宽度计算
   （left/right 同时指定会把 max-content 宽度约束成区间，偏离封顶语义）。
4. **老宿主回退同款居中并删 `right:16px`**：不支持 anchor 的宿主只丢 `anchor()` 声明，基础规则里
   的 `left:50% + translateX(-50%)` 仍生效，回退只需补 `top:56px`；保留 `right:16px` 会重新
   右缘对齐，与 W9 裁决矛盾，故删。回退内仍重述 left/transform，作自包含说明。
5. **`#tp-menu-body` 规则不动**：它以 id 特异性 1,0,0 只重写宽高封顶与滚动条，不含定位属性；
   宿主皮肤 `body[data-dsh-claude-style] [role="dialog"]:not(...)` 规则只含 max-width/max-height
   （reports/fix-a-panel.md 有活体证据），不涉及 left/top/transform，居中不会被皮肤覆盖。
   若未来皮肤规则扩到定位属性，再按同一手法把定位并入 id 规则。
6. **测试断言钉「第一条 `.tp-menu` 规则体 + 属性组合」**：不接受全文常量包含（会被回退规则
   假绿），也不接受只断言字符串存在（自证循环）；主规则与回退规则分别由 1 条断言看守。
   断言只增不减（1536→1538、513→514），符合 AGENTS 第五节。
7. **附带收益按事实登记**：菜单不再跟随触发器右缘，因此 fix-a-panel.md「未解决 3」的
   菜单侧右溢出 57px 自动消失；触发器自身右溢出仍属宿主皮肤，不在本工位处理。

## 五、未解决问题

1. **部署与活体验证实为未完成**：client.js 改动未部署（按 AGENTS 第九节，WIP 不部署），
   `~/.dsh/plugins/...` 仍是旧版；需 lead 合并提交后同步部署并由用户重启宿主，
   在活体 GUI 上确认「展开即居中」的观感（本工位只有隔离页 DOM 数据）。
2. **变异锚入组归 lead**：候选 W9-A / W9-B 已完成定向复验（第二节 2.3），但
   `test/test-mutation.mjs` 不在本工位写域，未入组；当前锚表 137，入组后锚数递增，
   需按 MUTATION-PARALLEL 口径跑全量或定点闸。
3. **公共写点口径待更新**：`TODO.md` #19 与 `update.md` W4 行仍写「菜单右溢出约 57px 未修」，
   W9 后菜单侧已消除，仅触发器侧宿主皮肤问题保留；两文件归 lead 统一改，
   并需补本批 update.md 条目与测试数字（1538 / 514）。
4. **老宿主回退只有 test-client 覆盖**：test-badge-client 的合并包护栏未加回退断言（合并包
   与源同文件，测试面分工沿用既往惯例）；若 lead 要求双套件覆盖，可再追加 1 条断言。
5. **窄视口未实测**（工具限制）：resize_page 两次调用超时/未生效，视口固定 1026x570；
   `min(420px,100vw-24px)` 的 100vw 分支未在新视口下复测（本轮未改该公式，风险低）。
6. **疑似新 bug（只记录不修）**：本轮未发现功能缺陷。记录两点残余风险：居中后菜单与触发器
   在宽视口下水平距离较远（用户已接受「反正都挡内容」）；若宿主皮肤未来给
   `body/html` 加 transform/filter，fixed 定位包含块会改变，居中基准可能偏移（低概率）。
7. **自证循环教训复用**：首版断言在定向复验中假绿，说明「新断言必须先用锚候选打红」是必要步骤；
   后续工位改 CSS 定位类规则时建议沿用「提取第一条规则体」的断言手法。
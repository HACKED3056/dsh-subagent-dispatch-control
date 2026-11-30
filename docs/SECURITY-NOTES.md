# 安全自查说明（SECURITY-NOTES）

> ⚠️ 本文件为 2026-11-19 快照，可能与当前实现不一致；引用前请以代码与实跑测试为准。

> **这不是安全审计，不是安全认证，也不是“安全”背书。**
> 本文只做两件事：① 逐字记录 `dsh-standards@1.6.12` 的 DSC-17 advisory；② 对 `lib/` 做静态 grep 自查。
> **未做**：沙箱运行、网络抓包、文件访问追踪、子进程追踪、提示词污染测试、真实宿主运行。
> 生成日期：2026-11-19 · 被测对象：`dsh-team-preflight@1.4.0`

## 1. 检查器命令与 DSC-17 advisory 原文

### 1.1 命令（任务指定）

```sh
npx -y dsh-standards@1.6.12 check . --scope entry --entry-claim static --no-exec --host-version 0.2.2-rc.3 2>&1 | tail -60
```

执行目录：`C:\Users\HACKED\.dsh\plugins\dsh-team-preflight`
执行时间：2026-11-19 12:38（Asia/Shanghai）
环境：Node `v24.21.0` / `win32 x64`

### 1.2 输出摘录（原文，含 DSC-17 行）

```text
## Security (advisory)

- Status: **incomplete** · blocking 0 · warn 1 · advisory 0 · partial 3 · notRun 1
- DSC-17 WARN — 6 dotenv/environment clue(s); partial: 17 read argument(s) are dynamic and could not be statically resolved
- DSC-22 NA — no registry metadata/attestation input; not-run
- Static clues only: this block is not a security proof, audit, or certification.
```

同一次输出的 ENTRY 结论：`Status: **pass** (exit 0)`、`Level: DSH-ENTRY recognized`、`blocking 0 (prereq 3/6)`。但 `--no-exec` 表示检查器**没有执行插件代码**；`DSC-04`–`DSC-09` 全部记为 `ERROR / not-run`，`DSC-14` 记为 `NA / not-run`（entry static claim: no runtime evidence）。因此 ENTRY 的 static pass 不能推出运行时通过。

### 1.3 DSC-17 的计数解释

`DSC-17 WARN — 6 dotenv/environment clue(s); partial: 17 read argument(s) are dynamic and could not be statically resolved` 由两部分构成：

1. **6 条 dotenv/environment clue**：检查器 JSON 的 `C-17.2` 明细全部指向 `test-integration.mjs`，不是 `lib/`：
   - `test-integration.mjs:196`：`fs.readFileSync(path.join(PREFLIGHT_DIR, 'lib/projection.mjs'), 'utf8')` 读取模块源码；
   - `test-integration.mjs:547`：`fs.readFileSync(`${CACHE_DIR}/${f}`, 'utf8')` 读取投影缓存 JSON；
   - `test-integration.mjs:877`：`fs.readdirSync(libDir)` 列 `lib/` 源文件；
   - `test-integration.mjs:885`：`fs.readFileSync(file, 'utf8')` 读源文件；
   - `test-integration.mjs:1607-1608`：`fs.readFileSync(path.join(PREFLIGHT_DIR, 'lib/concurrency.mjs' | 'README.md'))` 读取被测源码/文档。
   
   这些是**测试夹具读取本地源文件**的路径变量；检查器把它们与同函数内的“credential-like literal”做了启发式关联。它们不读取环境变量，也不读取 `$DSH_HOME/.credentials.yaml`、`~/.ssh` 等凭据文件。

2. **17 条 dynamic read arguments**：检查器 JSON 的 `C-17.4` 明细列出 14 个具体位置（6 条 C-17.2 WARN + 8 条 C-17.4 NA），全部在 `test-integration.mjs`：`:193`、`:194`、`:547`、`:759`、`:822`、`:877`、`:885`、`:901`、`:925`、`:1073`、`:1087`、`:1607`、`:1608`。这些是测试用法（读 `lib/` 源码、读缓存目录、扫文件），不是插件运行时代码。
   
   计数口径以检查器 headline 的 `17 read argument(s)` 为准；JSON 明细列出的 14 个位置是其中的具体证据点（其余为同一批扫描的未展开项），**没有一条落在 `lib/`**。

**版本差异说明（必须诚实记录）**：委托说明写的是“3 dotenv/environment clues”；本次用 `dsh-standards@1.6.12` 在同一命令上实跑得到 **6 条**。本文按实跑输出记录 6 条，不按预期值覆盖实跑值。若需要固定 3 条，应核对检查器版本/扫描范围（`test-integration.mjs` 的体量已随阶段 3/4 变化）。

**关键边界**：DSC-17 的 WARN 保留在 `--scope entry` 的独立 `security` advisory 块中；只有 `--scope security` 下 `DSC-15`/`DSC-16`/`DSC-17` 才可能 blocking（`dsh-plugin-guide/docs/security.md:22-30`、`:269-272`）。本报告没有把 DSC-17 当作运行时漏洞，也没有把它当作“无问题”。

## 2. 逐条静态自查

以下 grep 均在 `C:\Users\HACKED\.dsh\plugins\dsh-team-preflight` 执行；输出为实际结果。

> **范围说明**：发布物 `files` 现含 `client.js`（浏览器半），安全自查范围需覆盖 client 半；下表 grep 仅扫描 `lib/`（Host 半），`client.js` 未逐条扫描。

| 检查项 | 结论 | 证据（命令与结果） |
|---|---|---|
| 网络请求 | **未发现** | `grep -nE "fetch\(|node:http|node:https|node:net|WebSocket|XMLHttpRequest" lib/*.mjs lib/*.js` → 无匹配（exit 1）。`lib/` 无网络 API 调用。 |
| 读环境变量 | **未发现** | `grep -nE "process\.env|process\.argv|process\.cwd" lib/*.mjs lib/*.js` → 无匹配（exit 1）；`grep -rn "process\." lib/` → 无匹配。 |
| 写文件 | **未发现** | `grep -nE "writeFile|appendFile|createWriteStream|mkdir|unlink|rmSync|node:fs|from 'fs'" lib/*.mjs lib/*.js` → 无匹配（exit 1）。`lib/` 无 `node:fs` import。（早前版本关键词表里曾出现字符串 `'rename'`，当前版本已无。） |
| 执行子进程 | **未发现** | `grep -nE "child_process|spawn\(|execSync|execFile|fork\(" lib/*.mjs lib/*.js` → 无匹配（exit 1）。 |
| 动态 eval | **未发现** | `grep -nE "\beval\(|new Function\(|vm\.run|module\._compile|process\.binding" lib/*.mjs lib/*.js` → 无匹配（exit 1）。`grep -n "import(" lib/*.mjs lib/*.js` 只命中 `lib/index.js:37`、`lib/tools.mjs:239` 的 JSDoc 类型注释 `import('@deepseek-ai/cordis')`（注释不是可执行代码，动态 import 无运行时调用）。 |
| 生命周期脚本 | **未发现** | `package.json` 现有 22 个 `scripts`（18 个套件入口 + `test:effects` / `test:fast` / `test:all` / `test:counts`；历史脚本 `extract-host-runtime` 已删除，W6 工程类清理），但**都不是生命周期钩子**（无 `preinstall` / `install` / `postinstall` / `prepare` / `prepublish` 等），安装时不会自动执行。 |
| 运行时依赖 | **无** | `package.json:22-29` 只有可选 `peerDependencies` `@deepseek-ai/dsh`；无 `dependencies`/`devDependencies`/`optionalDependencies`。`lib/*.mjs` 的 import：本地 `./*.mjs` 与 `node:crypto`（`lib/notice.mjs:8`）——后者是 Node 内置模块，仅用于 `randomUUID`。 |
| 宿主服务读取 | **存在（in-process）** | `ctx.get?.('sessionProjections')`（`lib/projection.mjs:132`、`:272`）、`ctx.get?.('settings')`（`lib/services.mjs:66`）、`ctx.get?.('agentTeams')`（`:43`）、`ctx.get?.('tools')`（`:98`、`lib/inject.mjs:45`）、`ctx.get?.('systemPrompt')`（`:122`）、`ctx.get?.('userQuestions')`（`lib/tools.mjs:288`）。这些是 Cordis 进程内服务读取，不是文件/环境变量/网络。 |
| 系统提示写入 | **存在（固定文本）** | `lib/services.mjs:128-135`：`ctx.effect(() => systemPrompt.section({ name: 'tool:suggest_concurrency', order, text: '当任务可能需要拆成多个子代理并发执行时…' }))`。这是本插件注册的固定系统提示段；不是动态外部文本。 |
| 凭据读取 | **未发现** | `grep -nE "credentials|credential|DSH_HOME|\.credentials|ssh|aws|netrc|npmrc" lib/*.mjs lib/*.js` → 无匹配（exit 1）。`readUiSelection` 读的是 settings 服务（`lib/services.mjs:66-86`），不是凭据。 |
| 数据外发 | **未发现** | 无 `fetch`/网络 API；插件不打开 socket、不写文件。 |
| 提示注入防护（静态） | **部分** | `lib/notice.mjs:64` 对 `</system-reminder>` 做大小写不敏感转义；但这不是完整提示注入防护，也不是安全审计。 |

### 2.1 关于 `system-prompt:write` 的静态观察

`package.json` 的 `dsh` 块现声明 `capabilities: ["tools:register","system-prompt:write"]`、`labels: ["prompt-modification"]`（2026-11-24 已按语义补全）。`dsh-plugin-guide/docs/entry.md:217-223` 的静态触发表把 `ctx.systemPrompt.section(` 映射到 `system-prompt:write`；本插件实际通过 `ctx.get?.('systemPrompt')` 再调用 `.section(...)`（`lib/services.mjs` 的 `systemPrompt.section` 写入），所以 `dsh-standards` 的静态扫描没有把它识别为触发（检查器未报 FAIL/WARN）。这是**检查器口径与语义行为之间的差异**；本次据此把 `system-prompt:write` 与 `prompt-modification` 显式声明，使「声明」与「语义行为」对齐（宿主对未知/额外 capability 值零校验，证据链见审计定论）。这是声明对齐，不是安全结论，也不改变本文「不是安全审计」的边界。

## 3. 这不是安全审计：边界清单

- **没有沙箱运行**：插件与宿主同进程、同用户权限；`dsh.capabilities` 只是声明，宿主不据此隔离（`dsh-plugin-guide/docs/security.md:3-9`、`:36-41`）。
- **没有运行时网络/文件/子进程观测**：静态 grep 只能看到已知源码形态；动态构造的调用、间接 import、运行时条件分支均可能绕过字符串扫描。
- **没有执行插件代码**：命令带 `--no-exec`；`DSC-04`–`DSC-09` 为 `not-run`，`DSC-14` 为 `NA`（entry static claim: no runtime evidence）。
- **不是漏洞扫描**：没有 fuzz、没有依赖 CVE 扫描、没有提示注入红队测试。
- **不是安全认证/背书**：本文件不写“安全”“无风险”“可放心安装”；安全验证状态应记为 `not-run`。

## 4. 结论

- **DSC-17 advisory 原文**（本次实跑）：`DSC-17 WARN — 6 dotenv/environment clue(s); partial: 17 read argument(s) are dynamic and could not be statically resolved`。
- 该 advisory 的所有明细都落在 `test-integration.mjs` 的测试文件读取上；`lib/`（实际发布的运行时）没有 `node:fs` / 网络 / 子进程 / 环境变量 / eval 的证据。发布物由 `package.json:13-17` 的 `files` 白名单限制为 `lib`、`client.js`、`README.md`、`LICENSE`，测试文件不在发布物中。注意：`client.js` 是浏览器半（Client 半），已随发布物分发，**安全自查范围需覆盖 client 半**。
- 因此：**静态层面未发现网络请求、环境变量读取、文件写入、子进程或动态 eval 的代码证据；但这不是安全审计，不能证明运行时安全。** 安全验证状态：`not-run`。
- 若要升级为运行时安全结论，需要：带网络策略与文件/进程捕获的沙箱、对 `lib/` 做实际执行跟踪、以及 `--scope security` 的静态检查复核（`dsh-plugin-guide/docs/security.md:217-235`）。

## 5. 复现

```sh
cd ~/.dsh/plugins/dsh-team-preflight

# DSC-17 advisory（任务指定命令）
npx -y dsh-standards@1.6.12 check . --scope entry --entry-claim static --no-exec --host-version 0.2.2-rc.3 2>&1 | tail -60

# 静态自查 grep
grep -nE "fetch\(|node:http|node:https|node:net|WebSocket|XMLHttpRequest" lib/*.mjs lib/*.js
grep -nE "process\.env|process\.argv|process\.cwd" lib/*.mjs lib/*.js
grep -nE "writeFile|appendFile|createWriteStream|mkdir|unlink|rmSync|node:fs|from 'fs'" lib/*.mjs lib/*.js
grep -nE "child_process|spawn\(|execSync|execFile|fork\(" lib/*.mjs lib/*.js
grep -nE "\beval\(|new Function\(|vm\.run|module\._compile|process\.binding" lib/*.mjs lib/*.js
```

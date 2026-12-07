#!/usr/bin/env node
/**
 * scripts/pre-commit.mjs —— 变更日志机检（本地 git hook，纯 Node，无 husky/CI 依赖）。
 *
 * 背景：AGENTS.md 的变更日志纪律长期靠自觉，实测 3/3 批次违约（D3 git 取证）。
 * 本脚本把可机检的部分落到提交入口：staged 含插件改动时，必须同批提交 update.md 与
 * TODO.md，且 update.md 顶部有本批新增条目、测试数字格式合格、锚号变化字段齐全。
 *
 * 用法：
 *   node scripts/pre-commit.mjs              # 检查当前暂存区（默认行为）
 *   node scripts/pre-commit.mjs --install    # 可选：把本脚本包装写入 .git/hooks/pre-commit
 *   node scripts/pre-commit.mjs --install --force   # 覆盖已存在的非本脚本 hook
 *   node scripts/pre-commit.mjs --help       # 用法
 *
 * 设计边界（为什么这样做）：
 *   1. 只对「插件改动批次」强制：staged 含 lib/、client.js、package.json、cordis.patch.yml
 *      （或已 staged update.md / TODO.md 之一）时触发；纯文档/报告批次放行，避免把变更日志
 *      纪律扩大到不相关提交（审计 D3 5.5 的验证口径）。
 *   2. 只校验「顶部有新增条目」，不校验提交 hash 值：hash 语义是代码提交 hash，commit 前
 *      不可知；日志提交 hash 由 update.md 头部说明承载。
 *   3. 测试数字只校验格式与「0 失败」，不强制跑全套件（hook 必须秒级）：数字来源可用
 *      node scripts/test-counts.mjs 生成后粘贴。
 *   4. 不读 test/（gitignored，开发态资产）；不修改 git 配置，--install 只写 hook 文件。
 *   5. hook 可被 git commit --no-verify 绕过；故意绕过须按纪律留痕（AGENTS.md）。
 *
 * 退出码：0 = 通过或跳过；1 = 机检未通过；2 = 用法/安装/环境错误。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const HOOK_MARKER = 'F1_CHANGELOG_HOOK'

/** 插件改动面：命中则视为「插件改动批次」，必须带变更日志。 */
const PLUGIN_SURFACE = [
  /^lib\//,
  /^client\.js$/,
  /^package\.json$/,
  /^cordis\.patch\.yml$/,
]

const UPDATE_FILE = 'update.md'
const TODO_FILE = 'TODO.md'

const HELP = `用法：
  node scripts/pre-commit.mjs                检查暂存区（默认）
  node scripts/pre-commit.mjs --install      安装为 .git/hooks/pre-commit
  node scripts/pre-commit.mjs --install --force  覆盖已存在的其它 hook
  node scripts/pre-commit.mjs --help         显示本说明

检查内容（staged 含插件改动时）：
  1. update.md 与 TODO.md 必须同批 staged；
  2. update.md 顶部必须有本提交新增的「## 」批次小节；
  3. 该小节的测试数字必须是「套件 N/M」或「N 通过 / 0 失败」，且失败数为 0；
  4. 条目若声称锚号变化，必须写明「N → M」（示例：61 → 87）。
说明：测试数字可用 node scripts/test-counts.mjs 生成；hook 不跑全套件，也不读 test/。`

function git(args, opts = {}) {
  const result = spawnSync('git', args, {
    cwd: opts.cwd ?? process.cwd(),
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  })
  if (result.error) {
    return { ok: false, error: String(result.error.message ?? result.error), stdout: '', stderr: '' }
  }
  if (result.status !== 0) {
    return { ok: false, error: (result.stderr || result.stdout || '').trim() || ('git ' + args.join(' ')), stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
  }
  return { ok: true, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

function repoRootOf() {
  const result = git(['rev-parse', '--show-toplevel'])
  if (!result.ok) return { ok: false, error: result.error }
  const root = result.stdout.trim()
  if (!root) return { ok: false, error: 'git rev-parse --show-toplevel 返回空路径' }
  return { ok: true, root }
}

/** staged 文件清单（-z 以兼容中文与空格路径）。 */
function stagedFilesOf(root) {
  const result = git(['diff', '--cached', '--name-only', '-z'], { cwd: root })
  if (!result.ok) return { ok: false, error: result.error }
  const files = result.stdout.split('\u0000').filter((name) => name.length > 0)
  return { ok: true, files }
}

function isPluginSurface(file) {
  return PLUGIN_SURFACE.some((pattern) => pattern.test(file))
}

/** 读取暂存区文件内容（不是工作树内容）。 */
function readStagedFile(root, file) {
  const result = git(['show', ':' + file], { cwd: root })
  if (!result.ok) return { ok: false, error: result.error }
  return { ok: true, text: result.stdout }
}

/** 本提交在 update.md 中的新增行（去掉 diff 头，返回 trim 后的集合）。 */
function addedLinesOf(root, file) {
  const result = git(['diff', '--cached', '--unified=0', '--', file], { cwd: root })
  if (!result.ok) return { ok: false, error: result.error }
  const added = new Set()
  for (const line of result.stdout.split(/\r?\n/)) {
    if (line.startsWith('+++') || !line.startsWith('+')) continue
    added.add(line.slice(1).trim())
  }
  return { ok: true, added }
}

/** 取 update.md 顶部的第一个「## 」小节（标题 + 正文）。 */
function topSectionOf(text) {
  const lines = text.split(/\r?\n/)
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (/^##\s+\S/.test(lines[i])) { start = i; break }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##\s+\S/.test(lines[i])) { end = i; break }
  }
  return {
    heading: lines[start].trim(),
    text: lines.slice(start + 1, end).join('\n'),
  }
}

const NUM = '(\\d+)'

/** 找出顶部小节里的测试数字：显式「N 通过 / M 失败」、套件名 + N/M、测试行裸 N/M。 */
function testCountsOf(sectionText) {
  const pairs = []
  const lines = sectionText.split(/\r?\n/)
  for (const line of lines) {
    if (!/测试|通过|失败|test/i.test(line)) continue
    let match
    const explicit = new RegExp(NUM + '\\s*通过\\s*[/／]\\s*' + NUM + '\\s*失败', 'g')
    while ((match = explicit.exec(line)) !== null) {
      pairs.push({ raw: match[0], pass: Number(match[1]), fail: Number(match[2]) })
    }
    const named = new RegExp('([A-Za-z][A-Za-z0-9_.\\-/]*)\\s+' + NUM + '\\s*[/／]\\s*' + NUM, 'g')
    while ((match = named.exec(line)) !== null) {
      pairs.push({ raw: match[0], pass: Number(match[2]), fail: Number(match[3]) })
    }
    // 「测试」行上的裸 N/M（无套件名）只在失败数为 0 时计入，避免把锚统计误当测试失败。
    if (/测试/.test(line) && !/[A-Za-z]/.test(line)) {
      const bare = new RegExp(NUM + '\\s*[/／]\\s*' + NUM, 'g')
      while ((match = bare.exec(line)) !== null) {
        if (Number(match[2]) === 0) pairs.push({ raw: match[0], pass: Number(match[1]), fail: 0 })
      }
    }
  }
  return pairs
}

/** 条目是否声称「锚号变化」：声称了就必须出现 N → M。 */
function hasAnchorChangeClaim(sectionText) {
  return /(?:锚号|锚数|变异锚)[^。\n]{0,12}(?:变化|增减|变动|调整)/.test(sectionText)
}

function hasAnchorChangeValue(sectionText) {
  return sectionText.split(/\r?\n/).some((line) => /锚/.test(line) && /\d+\s*(?:→|->|=>|~>)\s*\d+/.test(line))
}

function checkChangelog(root, staged) {
  const errors = []
  const warnings = []
  const hasUpdate = staged.includes(UPDATE_FILE)
  const hasTodo = staged.includes(TODO_FILE)
  const pluginTouched = staged.some(isPluginSurface)
  const changelogTouched = hasUpdate || hasTodo

  if (!pluginTouched && !changelogTouched) {
    console.log('变更日志机检：staged 未涉及插件改动面（lib/、client.js、package.json、cordis.patch.yml、update.md、TODO.md），按文档/报告批次放行。')
    return { errors, warnings, skipped: true }
  }

  if (!hasUpdate) {
    errors.push('staged 缺少 update.md：插件改动批次必须在 update.md 顶部追加一节（本次提交是否漏了变更日志）。')
  }
  if (!hasTodo) {
    errors.push('staged 缺少 TODO.md：update.md 与 TODO.md 必须同批提交（update.md 记改了什么，TODO.md 记接下来做什么）。')
  }
  if (errors.length > 0) return { errors, warnings }

  const update = readStagedFile(root, UPDATE_FILE)
  if (!update.ok) {
    errors.push('无法读取暂存区的 update.md（文件可能被删除或索引异常）：' + update.error)
    return { errors, warnings }
  }
  const top = topSectionOf(update.text)
  if (top === null) {
    errors.push('update.md 顶部找不到「## 」批次小节：请在本提交顶部新增一节，不得只改旧条目。')
    return { errors, warnings }
  }

  const added = addedLinesOf(root, UPDATE_FILE)
  if (!added.ok) {
    errors.push('无法读取 update.md 的 staged diff：' + added.error)
  } else if (!added.added.has(top.heading)) {
    errors.push('update.md 顶部小节不是本提交新增：staged diff 中没有「' + top.heading + '」这一行。请在本提交顶部新增一节（旧条目有误在下一节勘误）。')
  }

  if (!/\d{4}-\d{2}-\d{2}/.test(top.heading)) {
    warnings.push('顶部小节标题未含日期（YYYY-MM-DD）：字段 schema 要求日期，建议补全。')
  }

  const pairs = testCountsOf(top.text)
  if (pairs.length === 0) {
    errors.push('顶部条目缺少测试数字：需形如「test.mjs 1752/0」或「459 通过 / 0 失败」（数字可用 node scripts/test-counts.mjs 生成，不要求本 hook 跑全套件）。')
  } else {
    const bad = pairs.filter((pair) => pair.fail !== 0)
    if (bad.length > 0) {
      errors.push('测试数字失败数必须为 0，发现：' + bad.map((pair) => '「' + pair.raw + '」').join('、') + '。套件确有失败时先修复再提交，不得带失败数字入日志。')
    }
  }

  if (hasAnchorChangeClaim(top.text) && !hasAnchorChangeValue(top.text)) {
    errors.push('顶部条目声称锚号变化，但未写明「N → M」形式的锚号变化字段（示例：61 → 87）。')
  }

  return { errors, warnings }
}

function quoteSh(value) {
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

function installHook(root) {
  const hooksDirResult = git(['rev-parse', '--git-path', 'hooks'], { cwd: root })
  if (!hooksDirResult.ok) {
    console.error('安装失败：无法定位 git hooks 目录：' + hooksDirResult.error)
    return 2
  }
  const hooksDir = path.resolve(root, hooksDirResult.stdout.trim())
  const hookPath = path.join(hooksDir, 'pre-commit')
  const scriptForSh = SCRIPT_PATH.replace(/\\/g, '/')
  const content = [
    '#!/bin/sh',
    '# ' + HOOK_MARKER + '：由 scripts/pre-commit.mjs --install 生成。',
    '# 校验 staged 含插件改动时必须同批提交 update.md + TODO.md，并检查顶部条目/测试数字/锚号变化字段。',
    '# 卸载：删除本文件。绕过：git commit --no-verify（故意绕过须在 update.md 留痕）。',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "pre-commit：未找到 node，无法执行变更日志机检（请把 node 加入 PATH，或删除本 hook）" >&2',
    '  exit 1',
    'fi',
    'exec node ' + quoteSh(scriptForSh) + ' "$@"',
    '',
  ].join('\n')

  if (fs.existsSync(hookPath)) {
    const existing = fs.readFileSync(hookPath, 'utf8')
    if (!existing.includes(HOOK_MARKER) && !process.argv.includes('--force')) {
      console.error('安装失败：' + hookPath + ' 已存在且不是本脚本生成的 hook。')
      console.error('如确认要覆盖，请加 --force；脚本不会自动修改 git 配置。')
      return 2
    }
  }

  try {
    fs.mkdirSync(hooksDir, { recursive: true })
    fs.writeFileSync(hookPath, content, 'utf8')
    try { fs.chmodSync(hookPath, 0o755) } catch { /* Windows 上 chmod 可能无效，不阻断 */ }
  } catch (error) {
    console.error('安装失败：写入 ' + hookPath + ' 出错：' + String(error.message ?? error))
    return 2
  }
  console.log('已安装 pre-commit hook：' + hookPath)
  console.log('说明：--install 只写 hook 文件，不修改 git 配置；卸载删除该文件即可；--no-verify 可绕过，故意绕过须留痕。')
  return 0
}

function main() {
  const args = process.argv.slice(2)
  const known = new Set(['--install', '--force', '--help', '-h'])
  const unknown = args.filter((arg) => !known.has(arg))
  if (unknown.length > 0) {
    console.error('用法错误：未知参数 ' + unknown.join(' ') + '。')
    console.error(HELP)
    return 2
  }
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP)
    return 0
  }

  const rootResult = repoRootOf()
  if (!rootResult.ok) {
    console.error('无法定位 git 仓库根目录：' + rootResult.error)
    return 2
  }
  const root = rootResult.root

  if (args.includes('--install')) return installHook(root)

  const stagedResult = stagedFilesOf(root)
  if (!stagedResult.ok) {
    console.error('无法读取暂存区文件清单：' + stagedResult.error)
    return 2
  }

  const { errors, warnings, skipped } = checkChangelog(root, stagedResult.files)
  for (const warning of warnings) console.log('提示：' + warning)
  if (errors.length > 0) {
    console.error('变更日志机检未通过（退出码 1）：')
    for (const error of errors) console.error('- ' + error)
    console.error('修正后重新 git add 再提交。紧急绕过用 git commit --no-verify，并须在 update.md 下一节留痕。')
    return 1
  }
  if (skipped !== true) {
    console.log('变更日志机检通过：update.md + TODO.md 同批、顶部新增条目、测试数字与锚号变化字段合格。')
  }
  return 0
}

process.exitCode = main()

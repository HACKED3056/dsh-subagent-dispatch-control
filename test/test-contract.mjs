/**
 * 跨插件契约测试：02-team-preflight <-> 01-route-badge。
 *
 * 为什么需要这个文件（L2-C2 新发现，两份 L1 都漏）：
 * 02 的界面选择读取靠一个硬编码字符串：
 *     lib/services.mjs:  const UI_SELECTION_NS = 'subagent-route-badge'
 * 它必须与 01 的三处定义同时成立：
 *     01/package.json      name 后缀（@local/dsh-subagent-route-badge）
 *     01/cordis.patch.yml  id: subagent-route-badge
 *     01/client.js         const NS = 'subagent-route-badge' / const BRIDGE_NS = ...
 * 并且 01 的 settings Config 字段名（provider/model/effort）必须与 02 的读取
 * 路径（value.provider / value.model / value.effort -> reasoningEffort）一致。
 *
 * 当前契约是正确的，但保护是假的：02 的所有测试都用硬编码 fake
 * （describe: () => [{ ns: 'subagent-route-badge', value: ... }]），01 的两个
 * 测试文件也从不引用 02。于是任一侧改名 -> 02 静默降级成「插件未安装 /
 * 继承父代理」，而 7 个套件全绿。
 *
 * 本文件直接读 01 的真实文件做断言（行为级 + 源码级），任一侧改名会立刻红。
 *
 * 布局：与 test-integration.mjs 同款解析 —— 审查包布局（02 与 01 平级）优先，
 * 也支持 BADGE_DIR / PREFLIGHT_DIR 环境变量覆盖（已安装布局）。
 *
 * 运行：node test/test-contract.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

let pass = 0
let fail = 0
function check(name, fn) {
  try {
    fn()
    pass += 1
    console.log('  ✓ ' + name)
  } catch (error) {
    fail += 1
    console.log('  ✗ ' + name)
    console.log('      ' + (error?.message ?? error))
  }
}

// 【变更 2026-11-30 仓库整理】测试脚本已集中到 test/：HERE 取插件根（上一级），相对路径基准不变。
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function resolvePluginDir(envVar, relativeCandidate, machineFallback, what) {
  const chain = [process.env[envVar]]
  if (relativeCandidate !== undefined) chain.push(path.resolve(HERE, relativeCandidate))
  for (const candidate of chain) {
    if (candidate === undefined) continue
    try {
      if (existsSync(candidate)) return { dir: candidate, fallback: false }
    } catch {}
  }
  if (machineFallback !== undefined) {
    try {
      if (existsSync(machineFallback)) {
        console.warn(
          '⚠ ' + what + '：包内相对路径不存在，回退到机器路径\n'
          + '  ' + machineFallback + '\n'
          + '  这可能不是包内代码，请确认你测的是预期版本。',
        )
        return { dir: machineFallback, fallback: true }
      }
    } catch {}
  }
  const tried = [...chain, machineFallback].filter(Boolean)
  throw new Error(
    '找不到 ' + what + '。尝试过：\n' + tried.map((c) => '  ' + c).join('\n')
    + '\n可用环境变量 ' + envVar + ' 指定。',
  )
}

const BADGE_DIR = resolvePluginDir(
  'BADGE_DIR',
  '../01-route-badge',
  'D:/software/dsh/bundles/dsh-subagent-route-badge',
  'route-badge 插件目录',
).dir
const PREFLIGHT_DIR = resolvePluginDir(
  'PREFLIGHT_DIR',
  '.',
  'C:/Users/HACKED/.dsh/plugins/dsh-team-preflight',
  'team-preflight 插件目录',
).dir

console.log('route-badge  目录:', BADGE_DIR)
console.log('team-preflight 目录:', PREFLIGHT_DIR)

const BADGE_PKG_PATH = path.join(BADGE_DIR, 'package.json')
const BADGE_PATCH_PATH = path.join(BADGE_DIR, 'cordis.patch.yml')
const BADGE_CLIENT_PATH = path.join(BADGE_DIR, 'client.js')
const BADGE_INDEX_PATH = path.join(BADGE_DIR, 'index.js')
const BADGE_ICON_PATH = path.join(BADGE_DIR, 'icon.svg')
const PREFLIGHT_SERVICES_PATH = path.join(PREFLIGHT_DIR, 'lib/services.mjs')

const badgePkg = JSON.parse(readFileSync(BADGE_PKG_PATH, 'utf8'))
const badgePatchSrc = existsSync(BADGE_PATCH_PATH) ? readFileSync(BADGE_PATCH_PATH, 'utf8') : ''
const badgeClientSrc = readFileSync(BADGE_CLIENT_PATH, 'utf8')
const preflightServicesSrc = readFileSync(PREFLIGHT_SERVICES_PATH, 'utf8')

// ═══════════════════════════════════════════════════════════════
// 1. 从 01 的真实文件里取出契约值（不硬编码任何一侧）
// ═══════════════════════════════════════════════════════════════

/**
 * 从源码里取 const NAME = 'literal' 的字面量。
 *
 * 为什么用正则而不是 import：01/client.js 是浏览器 bundle
 * （window.__ModuleLoader__.load 包裹），Node 里无法直接 import；
 * 这两个常量也未从模块导出。02/services.mjs 的 UI_SELECTION_NS 同理未导出。
 */
function extractStringConst(source, name) {
  const pattern = new RegExp('(?:const|let|var)\\s+' + name + "\\s*=\\s*'([^']*)'")
  const match = pattern.exec(source)
  return match === null ? undefined : match[1]
}

const badgeNs = extractStringConst(badgeClientSrc, 'NS')
const badgeBridgeNs = extractStringConst(badgeClientSrc, 'BRIDGE_NS')
const preflightNs = extractStringConst(preflightServicesSrc, 'UI_SELECTION_NS')

const patchIdMatch = /-\s*id:\s*(\S+)/.exec(badgePatchSrc)
const patchId = patchIdMatch === null ? undefined : patchIdMatch[1]
const patchNameMatch = /-\s*id:\s*\S+\s*\n\s*name:\s*'([^']+)'/.exec(badgePatchSrc)
const patchName = patchNameMatch === null ? undefined : patchNameMatch[1]

// ═══════════════════════════════════════════════════════════════
// 2. 01 Host 半边：name / Config（字段名与 volatile 元数据）
// ═══════════════════════════════════════════════════════════════

let badgeIndex = {}
let badgeIndexError
try {
  badgeIndex = await import(pathToFileURL(BADGE_INDEX_PATH).href)
} catch (error) {
  badgeIndexError = error
}
const badgeIndexName = badgeIndex.name

/**
 * Config.toJSON() 的三种形态：
 *   真实 schemastery：{ uid, refs: { "<uid>": { dict: { provider: 2, model: 5, effort: 8 }, ... } } }
 *   降级 schema：      { type: 'object', properties: { provider, model, effort } }
 *   其他版本：          { dict: {...} }（直接挂在根上）
 * 统一归一成 { fields, volatileFields, realSchema }。
 */
function badgeConfigShape() {
  if (badgeIndexError !== undefined) return { error: badgeIndexError }
  try {
    const json = badgeIndex.Config?.toJSON?.()
    if (json === undefined || json === null) {
      return { fields: [], volatileFields: [], realSchema: false }
    }
    const refs = json.refs ?? {}
    const root = (json.uid !== undefined ? refs[String(json.uid)] : undefined) ?? json
    const dict = typeof root.dict === 'object' && root.dict !== null ? root.dict : undefined
    if (dict !== undefined) {
      const fields = Object.keys(dict)
      const volatileFields = fields.filter((field) => refs[String(dict[field])]?.meta?.volatile === true)
      return { fields, volatileFields, realSchema: true }
    }
    const properties = typeof json.properties === 'object' && json.properties !== null
      ? json.properties
      : undefined
    if (properties !== undefined) {
      return { fields: Object.keys(properties), volatileFields: [], realSchema: false }
    }
    return { fields: [], volatileFields: [], realSchema: false }
  } catch (error) {
    return { error }
  }
}

const badgeConfig = badgeConfigShape()

// 02 侧读取路径（从 services.mjs 源码提取，与实现同源）
const preflightReadPaths = [...preflightServicesSrc.matchAll(/found\.value\?\.([A-Za-z_$][\w$]*)/g)]
  .map((match) => match[1])

// 01 侧 bridge 写入路径（client.js 里 const ops = [...] 的 path 数组）
function bridgeOpsPaths(source) {
  const block = /const ops = \[([\s\S]*?)\n\s*\]/.exec(source)
  if (block === null) return []
  const paths = []
  for (const match of block[1].matchAll(/\{\s*op:\s*'set'\s*,\s*path:\s*\[\s*'([^']+)'\s*\]/g)) {
    paths.push(match[1])
  }
  return paths
}
const badgeBridgeOpsPaths = bridgeOpsPaths(badgeClientSrc)

// 02 侧加载 readUiSelection（行为级验证）
let preflightServices = {}
let preflightServicesError
try {
  preflightServices = await import(pathToFileURL(PREFLIGHT_SERVICES_PATH).href)
} catch (error) {
  preflightServicesError = error
}

/** 最小 ctx：settings.describe() 返回一条 namespace 记录。 */
function ctxWithSelection(ns, value) {
  return {
    get(name) {
      if (name !== 'settings') return undefined
      return { describe: () => [{ ns, value }] }
    },
    logger: { warn() {} },
  }
}

// ═══════════════════════════════════════════════════════════════
// 3. 契约断言
// ═══════════════════════════════════════════════════════════════

console.log('\n=== C1. 01 侧：package.json / cordis.patch.yml / index.js / client.js 必须同名 ===')
{
  check('§C1.1 01 的四个来源都能取到非空 namespace（防止下面的相等断言恒真）', () => {
    assert.equal(typeof badgePkg.name, 'string')
    assert.ok(badgePkg.name !== '', 'package.json name 为空')
    for (const entry of [
      ['client.js NS', badgeNs],
      ['client.js BRIDGE_NS', badgeBridgeNs],
      ['cordis.patch.yml id', patchId],
      ['index.js export name', badgeIndexName],
    ]) {
      assert.equal(typeof entry[1], 'string',
        entry[0] + ' 取不到（等于 undefined -> 下面的相等断言会失去意义）')
      assert.ok(entry[1] !== '', entry[0] + ' 为空')
    }
  })

  check('§C1.2 client.js 的 BRIDGE_NS === NS（写 Host 的 namespace 与 locale/组件 namespace 同名）', () => {
    assert.equal(badgeBridgeNs, badgeNs)
  })

  check('§C1.3 cordis.patch.yml 的 id === client.js 的 NS 常量', () => {
    assert.equal(patchId, badgeNs)
  })

  check('§C1.4 index.js 的 export const name === cordis.patch.yml 的 id', () => {
    assert.equal(badgeIndexName, patchId)
  })

  check('§C1.5 package.json 的 name 以该 namespace 结尾（@local/dsh-subagent-route-badge -> subagent-route-badge）', () => {
    // 注意：这里刻意用 endsWith 而不是严格相等 —— 包名带 @local/ 作用域和 dsh- 前缀，
    // 与 settings namespace 的真实关系就是「包名以插件名结尾」。
    assert.ok(badgePkg.name.endsWith(badgeNs),
      'package.json name ' + JSON.stringify(badgePkg.name)
      + ' 不以 ' + JSON.stringify(badgeNs) + ' 结尾')
  })

  check('§C1.6 cordis.patch.yml 的 name === package.json 的 name（patch 指向的包必须就是本包）', () => {
    assert.equal(patchName, badgePkg.name)
  })

  check('§C1.7 01 package.json 声明了 bundle.patch 且文件真实存在（否则 patch id 不生效，契约前提不成立）', () => {
    assert.equal(badgePkg.dsh?.bundle?.patch, './cordis.patch.yml')
    assert.equal(existsSync(BADGE_PATCH_PATH), true, 'cordis.patch.yml 不存在')
  })
}

console.log('\n=== C1b. 02 侧：cordis.patch.yml 的 id/name 与 package.json / index.js 同名（对齐 01 的 C1.4）===')
{
  // F12（30-审计修复 t7）：02 早先**未随包** cordis.patch.yml，导致「02 patch 声明与
  // manifest 一致」在包内不可核对（C1 系列只覆盖 01）。此节直接读 02 的真实文件做断言。
  const preflightPkg = JSON.parse(readFileSync(path.join(PREFLIGHT_DIR, 'package.json'), 'utf8'))
  const preflightPatchPath = path.join(PREFLIGHT_DIR, 'cordis.patch.yml')
  const preflightPatchSrc = existsSync(preflightPatchPath) ? readFileSync(preflightPatchPath, 'utf8') : ''
  const preflightIndexSrc = readFileSync(path.join(PREFLIGHT_DIR, 'lib/index.js'), 'utf8')
  const pfPatchIdMatch = /-\s*id:\s*(\S+)/.exec(preflightPatchSrc)
  const pfPatchId = pfPatchIdMatch === null ? undefined : pfPatchIdMatch[1]
  const pfPatchNameMatch = /-\s*id:\s*\S+\s*\n\s*name:\s*'([^']+)'/.exec(preflightPatchSrc)
  const pfPatchName = pfPatchNameMatch === null ? undefined : pfPatchNameMatch[1]
  const pfIndexNameMatch = /export\s+const\s+name\s*=\s*'([^']+)'/.exec(preflightIndexSrc)
  const pfIndexName = pfIndexNameMatch === null ? undefined : pfIndexNameMatch[1]

  check('§C1b.1 02 cordis.patch.yml 随包且 id/name/index name 都取到非空（防止下面相等断言恒真）', () => {
    assert.equal(existsSync(preflightPatchPath), true, '02 cordis.patch.yml 未随包（F12 回归）')
    for (const entry of [['patch id', pfPatchId], ['patch name', pfPatchName], ['index.js name', pfIndexName]]) {
      assert.equal(typeof entry[1], 'string', entry[0] + ' 取不到')
      assert.ok(entry[1] !== '', entry[0] + ' 为空')
    }
  })

  check('§C1b.2 02 patch 的 id === lib/index.js 的 export const name（对齐 01 C1.4）', () => {
    assert.equal(pfPatchId, pfIndexName)
  })

  check('§C1b.3 02 patch 的 name === package.json 的 name（对齐 01 C1.6）', () => {
    assert.equal(pfPatchName, preflightPkg.name)
  })

  check('§C1b.4 02/合并包 package.json 的 name 是合并单包名，且 patch id 仍是历史 settings namespace【变更 2026-11-29 63-合并 M3】', () => {
    // 【变更 M3】原名以 patch id（subagent-route-badge）结尾；合并包改名 dsh-subagent-dispatch-control 后
    // 不再成立 —— 但 patch id 必须**保持** subagent-route-badge（M1 约束：dsh-settings namespace = 条目 id，
    // 改了 01 既有会话路由数据读不到）。因此这里改为钉住「包名 = 新包名 且 id = 旧 namespace」两个事实。
    assert.equal(preflightPkg.name, 'dsh-subagent-dispatch-control')
    assert.equal(pfPatchId, 'subagent-route-badge')
  })
}

console.log('\n=== C2. 02 侧：UI_SELECTION_NS 必须等于 01 的 namespace ===')
{
  check('§C2.1 02 lib/services.mjs 的 UI_SELECTION_NS === 01 的 NS', () => {
    assert.equal(typeof preflightNs, 'string',
      '取不到 02 的 UI_SELECTION_NS（services.mjs 的声明形式变了？）')
    assert.equal(preflightNs, badgeNs,
      '02 读的 settings namespace ' + JSON.stringify(preflightNs)
      + ' 与 01 写的 ' + JSON.stringify(badgeNs) + ' 不一致 —— 界面选择会静默失效')
  })

  check('§C2.2 01 的真实 namespace 能通过 02 的 readUiSelection 读到（行为级，不是字符串比对）', () => {
    assert.equal(preflightServicesError, undefined,
      '02 lib/services.mjs 加载失败：' + String(preflightServicesError?.message ?? preflightServicesError))
    const selection = preflightServices.readUiSelection(ctxWithSelection(badgeNs, { provider: 'p1', model: 'm1' }))
    assert.notEqual(selection, undefined, '01 的 namespace 读不到 -> 02 会当成「插件未安装」静默降级')
    assert.notEqual(selection, null, '01 的 namespace 被当成「继承父代理」')
    assert.equal(selection.provider, 'p1')
    assert.equal(selection.model, 'm1')
  })

  check('§C2.3 namespace 必须精确匹配：01 的 NS 多一个字符 -> 02 必须返回 undefined', () => {
    const selection = preflightServices.readUiSelection(ctxWithSelection(badgeNs + '-x', { provider: 'p1', model: 'm1' }))
    assert.equal(selection, undefined)
  })

  check('§C2.4 02 lib/ 下只有 services.mjs 出现该 namespace 字面量（单一来源，禁止别处硬编码副本）', () => {
    const libDir = path.join(PREFLIGHT_DIR, 'lib')
    const libFiles = readdirSync(libDir).filter((file) => file.endsWith('.mjs')).sort()
    const quoted = "'" + badgeNs + "'"
    const owners = libFiles.filter((file) => readFileSync(path.join(libDir, file), 'utf8').includes(quoted))
    assert.deepEqual(owners, ['services.mjs'],
      'namespace 字面量出现在多个文件：' + JSON.stringify(owners) + '（只允许 services.mjs 一处）')
  })

  check('§C2.5 inject.mjs / notice.mjs 不得自行读 settings（必须复用 services.readUiSelection）', () => {
    const libDir = path.join(PREFLIGHT_DIR, 'lib')
    for (const file of ['inject.mjs', 'notice.mjs']) {
      const source = readFileSync(path.join(libDir, file), 'utf8')
      const codeOnly = source.split('\n')
        .filter((line) => {
          const trimmed = line.trim()
          return !trimmed.startsWith('*') && !trimmed.startsWith('//') && !trimmed.startsWith('/*')
        })
        .join('\n')
      assert.equal(codeOnly.includes('settings.describe('), false,
        file + ' 自行读 settings（应复用 readUiSelection，否则会出现第二个读取口径）')
      assert.ok(codeOnly.includes('readUiSelection'), file + ' 未复用 readUiSelection')
    }
  })
}

console.log('\n=== C3. 桥接字段结构：01 写什么 / 02 读什么 / Config 声明什么，必须一致 ===')
{
  check('§C3.1 01 的 bridge ops 路径可解析且包含 provider 与 model', () => {
    assert.ok(badgeBridgeOpsPaths.length > 0,
      'client.js 里找不到 const ops = [... set path ...]（桥接写出逻辑变了？）')
    assert.ok(badgeBridgeOpsPaths.includes('provider'),
      'bridge ops 不写 provider：' + JSON.stringify(badgeBridgeOpsPaths))
    assert.ok(badgeBridgeOpsPaths.includes('model'),
      'bridge ops 不写 model：' + JSON.stringify(badgeBridgeOpsPaths))
  })

  check('§C3.2 02 读取的每个字段，01 的 bridge 都真的写入（改任一侧字段名 -> 红）', () => {
    assert.ok(preflightReadPaths.length > 0, '从 services.mjs 提取不到 found.value?.<field> 读取路径')
    const missing = preflightReadPaths.filter((field) => !badgeBridgeOpsPaths.includes(field))
    assert.deepEqual(missing, [],
      '02 读这些字段但 01 的 bridge 不写：' + JSON.stringify(missing)
      + '（02 会读出 undefined -> 静默降级）')
  })

  check('§C3.3 01 的 bridge 写入字段都在 Config 里声明（未声明的 path 会让整次 mutate 抛错）', () => {
    assert.equal(badgeConfig.error, undefined,
      '01 Config 取不到：' + String(badgeConfig.error?.message ?? badgeConfig.error))
    const undeclared = badgeBridgeOpsPaths.filter((field) => !badgeConfig.fields.includes(field))
    assert.deepEqual(undeclared, [],
      'bridge 写入未在 Config 声明的字段：' + JSON.stringify(undeclared))
  })

  check('§C3.4 02 需要的 provider/model 都在 01 的 Config 字段里', () => {
    for (const field of ['provider', 'model']) {
      assert.ok(badgeConfig.fields.includes(field),
        '01 Config 缺字段 ' + field + '，实际：' + JSON.stringify(badgeConfig.fields))
    }
  })

  check('§C3.5 Config 的字段全部是 volatile（否则 dsh-settings 拒绝 mutate -> 02 静默读不到选择）', () => {
    assert.equal(badgeConfig.realSchema, true,
      '01 用的是降级 schema（vendor schemastery 未加载）：没有 volatile 字段，界面选择同步会失效')
    assert.deepEqual(badgeConfig.volatileFields, badgeConfig.fields,
      '非 volatile 字段：'
      + JSON.stringify(badgeConfig.fields.filter((field) => !badgeConfig.volatileFields.includes(field))))
  })

  check('§C3.6 行为级字段映射：用 01 Config 的真实字段名组成 value -> 02 必须映射成 provider/model/reasoningEffort', () => {
    assert.equal(preflightServicesError, undefined,
      '02 lib/services.mjs 加载失败：' + String(preflightServicesError?.message ?? preflightServicesError))
    assert.ok(badgeConfig.fields.length > 0, '01 Config 字段集合为空')
    const value = {}
    for (const field of badgeConfig.fields) {
      if (field === 'provider') value[field] = 'p1'
      else if (field === 'model') value[field] = 'm1'
      else value[field] = 'high'
    }
    const selection = preflightServices.readUiSelection(ctxWithSelection(badgeNs, value))
    assert.notEqual(selection, null, '02 把 01 写出的 value 当成「继承父代理」')
    assert.notEqual(selection, undefined, '02 读不到 01 写出的 value')
    assert.equal(selection.provider, 'p1')
    assert.equal(selection.model, 'm1')
    // effort 字段名：01 侧叫 effort，02 侧要映射成内部 reasoningEffort。
    // 若 01 把 effort 改名（或 02 改读别的字段），这里会变 undefined -> 红。
    assert.ok(badgeConfig.fields.includes('effort'),
      '01 Config 没有 effort 字段（02 的 reasoningEffort 映射失去来源）：' + JSON.stringify(badgeConfig.fields))
    assert.equal(selection.reasoningEffort, 'high',
      'effort 没有被 02 映射到 reasoningEffort：' + JSON.stringify(selection))
  })

  check('§C3.7 Config 是平铺字段而非嵌套（02 读的是 found.value?.provider 平铺路径）', () => {
    assert.ok(badgeConfig.fields.includes('provider') && badgeConfig.fields.includes('model'),
      'Config 不是平铺的 provider/model 字段：' + JSON.stringify(badgeConfig.fields))
  })
}

console.log('\n=== C4. 工程化：契约测试必须能被单独调度 ===')
{
  const preflightPkg = JSON.parse(readFileSync(path.join(PREFLIGHT_DIR, 'package.json'), 'utf8'))
  check('§C4.1 02 package.json 收录 test:contract 脚本（本文件必须能独立运行）', () => {
    assert.equal(typeof preflightPkg.scripts?.['test:contract'], 'string',
      'package.json scripts 缺 test:contract')
    assert.ok(preflightPkg.scripts['test:contract'].includes('test-contract.mjs'))
  })
  check('§C4.2 BADGE_DIR 解析到的是完整插件目录（icon.svg 存在，提供可读证据）', () => {
    assert.equal(existsSync(BADGE_ICON_PATH), true, 'icon.svg 不存在：BADGE_DIR 解析可能不对')
  })
}

// ═══════════════════════════════════════════════════════════════
// C5. 跨插件 sessions 行为级往返（S2 闭环 / ARB-P2-02）
//   01 真实 mergeSessions/buildOps 产物 → 02 真实 readUiSelection
//
// 背景：S2 的缺口是「两侧测试各自用自造 fixture、无一条交叉」——01 单侧把
// 会话表内层键 effort 改名（reasoningEffort）或把条目嵌套进 route 时，02 会
// 静默降级（丢 effort / 当作继承父代理），而各套件仍可全绿。本组用与 01
// test-client.mjs 同构的最小 React/ModuleLoader/ctx 替身**真实加载**
// BADGE_DIR/client.js，真实调用 onSelect 走 selectionHandle.write →
// buildOps/mergeSessions，收集 mutate ops 的原始产物（sessions JSON 字符串），
// 再喂给 02 lib/services.mjs 的真实 readUiSelection（非复刻）。
//   - 正向 §C5.1–C5.7：01 真实写出的值 → 02 精确读回（provider/model/
//     reasoningEffort 逐字段、跨会话独立、继承=null）。
//   - 反向 §C5.8–C5.9：模拟 01 单侧改形，证明同一条正向断言体
//     assertSelectionRoundTrip 必然抛错（a.k.a. 测试必须红）——契约网抓得住。
// ═══════════════════════════════════════════════════════════════

/** 正向往返断言体：可被反向用例包进 assert.throws 复用（反向 = 证明它必然红）。 */
function assertSelectionRoundTrip(actual, expected) {
  assert.deepEqual(actual, expected)
}

const roundTrip = await (async () => {
  try {
    // ── 一、最小 React / ModuleLoader 替身（与 01 test-client.mjs 同构）──
    const instances = new Map()
    let activeKey = null
    const bucketOf = (key) => {
      if (!instances.has(key)) instances.set(key, { hooks: [], cursor: 0, effects: [], layout: [] })
      return instances.get(key)
    }
    const resetInstance = (key) => { const b = bucketOf(key); b.cursor = 0; b.effects = []; b.layout = []; return b }
    const element = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) })
    const React = {
      createElement: element,
      useState(initial) { const b = bucketOf(activeKey); const i = b.cursor++; if (b.hooks[i] === undefined) b.hooks[i] = typeof initial === 'function' ? initial() : initial; return [b.hooks[i], (v) => { b.hooks[i] = typeof v === 'function' ? v(b.hooks[i]) : v; b.dirty = true }] },
      useEffect(fn) { bucketOf(activeKey).effects.push(fn); return () => {} },
      useLayoutEffect(fn) { bucketOf(activeKey).layout.push(fn); return () => {} },
      useMemo(fn) { const b = bucketOf(activeKey); const i = b.cursor++; if (b.hooks[i] === undefined) b.hooks[i] = { v: fn() }; return b.hooks[i].v },
      useCallback(fn) { const b = bucketOf(activeKey); const i = b.cursor++; if (b.hooks[i] === undefined) b.hooks[i] = { v: fn }; return b.hooks[i].v },
      useRef(initial) { const b = bucketOf(activeKey); const i = b.cursor++; if (b.hooks[i] === undefined) b.hooks[i] = { current: initial }; return b.hooks[i] },
      useSyncExternalStore(subscribe, getSnapshot) { subscribe(); return getSnapshot() },
    }
    const createPortal = (node) => ({ type: '__PORTAL__', props: {}, children: [node] })
    let spec = null
    const fakeWindow = {
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      innerWidth: 1280,
      __ModuleLoader__: { load(input) { spec = input } },
    }
    const requireFn = (name) => {
      if (name === 'react') return React
      if (name === 'react-dom') return { createPortal }
      if (name === '@deepseek-ai/dsh-client-ui-primitives') return {
        MenuSurface: (p) => element('div', p, p.children),
        MenuGroup: (p) => element('div', p, p.children),
        IconCheckOutlineRegular: (p) => element('span', p),
        IconChevronDownOutlineRegular: (p) => element('span', p),
        IconArrowRightOutlineRegular: (p) => element('span', p),
      }
      throw new Error('unexpected require: ' + name)
    }
    new Function('window', badgeClientSrc)(fakeWindow)
    const mod = spec.factory(requireFn)

    // ── 二、cordis ctx 替身 + 真实 Host 语义的桥接表单（收集 mutate ops）──
    const modelDirectories = {
      service: {
        directoryFor() {
          return {
            store: {
              getSnapshot: () => ({ status: 'ready', groups: [{ id: 'magpie', name: 'magpie', models: [
                { id: 'auto/deepseek-flash', name: 'flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'low' } },
                { id: 'auto/glm-5.3', name: 'glm', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }], defaultEffort: 'low' } },
              ] }] }),
              subscribe() { return () => {} },
            },
            load() { return Promise.resolve() },
            select() { throw new Error('select must never be called') },
          }
        },
      },
    }
    function makeCtxCollecting(configForms, modelDirectoriesService) {
      const registered = []
      const pendingCalls = []
      const activate = (pending) => {
        if (pending.active !== undefined) return
        const scope = {}
        if (pending.deps.includes('configForms')) scope.configForms = configForms.service
        if (pending.deps.includes('modelDirectories')) scope.modelDirectories = modelDirectoriesService
        pending.active = pending.callback(scope)
      }
      const ctx = {
        effect(fn) { const d = fn(); return () => { try { d?.() } catch {} } },
        get(name) { if (name === 'configForms') return configForms.service; return undefined },
        locale: {
          register() { return () => {} },
          bind() { return (key) => key },
        },
        inject(deps, callback) { const pending = { deps, callback, active: undefined }; pendingCalls.push(pending); activate(pending); return () => {} },
        slots: {
          inject(slot, fn) { fn(); return () => {} },
          register(descriptor, component) { registered.push({ descriptor, component }); return () => {} },
        },
        on() { return () => {} },
      }
      return { ctx, registered }
    }
    function makeConfigForms() {
      const allowlistScope = {
        getSnapshot: () => ({ status: 'ready', value: { enabled: true, allowedModels: [
          { provider: 'magpie', model: 'auto/deepseek-flash' },
          { provider: 'magpie', model: 'auto/glm-5.3' },
        ] } }),
        subscribe() { return () => {} },
      }
      const bridgeValue = { provider: '', model: '', effort: '', sessions: '' }
      const mutateCalls = []
      const form = {
        mutate(ops) {
          mutateCalls.push({ ops })
          for (const op of ops ?? []) {
            if (op?.op === 'set' && Array.isArray(op.path) && op.path.length === 1) bridgeValue[op.path[0]] = op.value
          }
          return Promise.resolve(true)
        },
        getSnapshot: () => ({ status: 'ready', value: bridgeValue }),
        subscribe() { return () => {} },
      }
      return {
        service: { get(namespace) { return namespace === 'subagent-model-selection-settings' ? allowlistScope : (namespace === 'subagent-route-badge' ? form : undefined) } },
        form, mutateCalls, bridgeValue,
      }
    }

    // ── 三、渲染循环（最小化：外壳 + 主体两层）──
    const KEYS = { shell: 'shell', badge: 'badge' }
    function renderComponent(key, component, props) {
      const b = resetInstance(key)
      activeKey = key
      let out
      try { out = component(props) } catch { activeKey = null; return null }
      activeKey = null
      const effects = b.effects.splice(0)
      const layout = b.layout.splice(0)
      for (const fn of layout) { try { fn() } catch {} }
      for (const fn of effects) { try { fn() } catch {} }
      return out
    }
    function flushEffects(key) {
      const b = bucketOf(key)
      const layout = b.layout.splice(0)
      const effects = b.effects.splice(0)
      for (const fn of [...layout, ...effects]) { try { fn() } catch {} }
    }
    function slotProps(overrides = {}) {
      const selection = 'modelSelection' in overrides ? overrides.modelSelection : { next: { provider: 'magpie', model: 'auto/deepseek-flash' }, lastUsed: null }
      return {
        sessionId: overrides.sessionId ?? 'session-1',
        useProjection(key) { if (key === 'modelSelection') return selection; return undefined },
        useSession: () => overrides.addressed ?? false,
        useSessions: () => false,
      }
    }
    function mount(app, props) {
      const shell = renderComponent(KEYS.shell, app.component, props)
      if (shell === null || shell === undefined) return { shell: null, badgeProps: null }
      const badgeProps = shell.props
      renderComponent(KEYS.badge, shell.type, badgeProps)
      flushEffects(KEYS.shell)
      flushEffects(KEYS.badge)
      return { shell, badgeProps }
    }
    function boot() {
      const configForms = makeConfigForms()
      const made = makeCtxCollecting(configForms, modelDirectories.service)
      mod.apply(made.ctx)
      const entry = made.registered[0]
      instances.clear()
      return { configForms, component: entry?.component }
    }
    const settleMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    // settings.describe() 形状交给 02 真实读取器（ns 用 01 真实 NS，非硬编码）
    const ctxFromValue = (value) => ({ get: (name) => name === 'settings' ? { describe: () => [{ ns: badgeNs, value }] } : undefined })

    // ── 四、真实写入 A：模型（无 effort）──
    const appModel = boot()
    const mModel = mount(appModel, slotProps({ sessionId: 'session-1' }))
    if (mModel.badgeProps === null) throw new Error('01 组件未挂载（badgeProps 为空）')
    mModel.badgeProps.onSelect({ provider: 'magpie', model: 'auto/deepseek-flash' })
    await settleMs(60)
    const opsModel = appModel.configForms.mutateCalls.at(-1)?.ops
    const tableModel = opsModel === undefined ? {} : JSON.parse(opsModel.at(-1).value)
    const valueModel = { ...appModel.configForms.bridgeValue }
    const selModel = preflightServices.readUiSelection(ctxFromValue(valueModel), 'session-1')
    const selOther = preflightServices.readUiSelection(ctxFromValue(valueModel), 'session-other')

    // ── 五、真实写入 B：带 effort ──
    const appEffort = boot()
    const mEffort = mount(appEffort, slotProps({ sessionId: 'session-1' }))
    mEffort.badgeProps.onSelect({ provider: 'magpie', model: 'auto/glm-5.3', reasoningEffort: 'high' })
    await settleMs(60)
    const opsEffort = appEffort.configForms.mutateCalls.at(-1)?.ops
    const tableEffort = JSON.parse(opsEffort.at(-1).value)
    const valueEffort = { ...appEffort.configForms.bridgeValue }
    const selEffort = preflightServices.readUiSelection(ctxFromValue(valueEffort), 'session-1')

    // ── 六、真实写入 C：另一会话（独立条目）──
    const appB = boot()
    const mB = mount(appB, slotProps({ sessionId: 'session-B' }))
    mB.badgeProps.onSelect({ provider: 'magpie', model: 'auto/deepseek-flash' })
    await settleMs(60)
    const opsB = appB.configForms.mutateCalls.at(-1)?.ops
    const tableB = JSON.parse(opsB.at(-1).value)
    const valueB = { ...appB.configForms.bridgeValue }
    const selB = preflightServices.readUiSelection(ctxFromValue(valueB), 'session-B')
    const selBforA = preflightServices.readUiSelection(ctxFromValue(valueB), 'session-1')

    // ── 七、反向素材：以真实产物为基，模拟 01 单侧改形 ──
    // 反向 A：把真实条目内层键 effort 改名 reasoningEffort（02 仍读 effort）
    const realEntry = tableEffort['session-1']
    const entryRenamed = { ...realEntry, reasoningEffort: realEntry.effort }
    delete entryRenamed.effort
    const selRenamed = preflightServices.readUiSelection(
      ctxFromValue({ provider: '', model: '', effort: '', sessions: JSON.stringify({ 'session-1': entryRenamed }) }),
      'session-1',
    )
    // 反向 B：把真实条目嵌套进 route（02 只读平铺 provider/model）
    const entryNested = { route: { provider: realEntry.provider, model: realEntry.model } }
    const selNested = preflightServices.readUiSelection(
      ctxFromValue({ provider: '', model: '', effort: '', sessions: JSON.stringify({ 'session-1': entryNested }) }),
      'session-1',
    )

    return {
      opsModel, tableModel, selModel, selOther,
      tableEffort, selEffort,
      tableB, selB, selBforA,
      selRenamed, selNested,
    }
  } catch (error) {
    return { error }
  }
})()

console.log('\n=== C5. 跨插件 sessions 行为级往返（01 真实 mergeSessions 产物 → 02 真实 readUiSelection）===')
{
  const ready = () => {
    assert.equal(roundTrip.error, undefined,
      '01 真实 client.js 驱动失败：' + String(roundTrip.error?.message ?? roundTrip.error))
  }

  check('§C5.1 01 真实写入 = 4 条 set op（旧三键空串哨兵 + sessions），键序固定', () => {
    ready()
    assert.deepEqual(roundTrip.opsModel.map((op) => op.path[0]), ['provider', 'model', 'effort', 'sessions'])
    assert.deepEqual([roundTrip.opsModel[0].value, roundTrip.opsModel[1].value, roundTrip.opsModel[2].value], ['', '', ''])
  })

  check('§C5.2 01 真实 mergeSessions 产物：无 effort 时本会话条目 = {provider, model, effort:""}', () => {
    ready()
    assert.deepEqual(roundTrip.tableModel['session-1'], { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' })
  })

  check('§C5.3 正向往返：01 真实产物 → 02 readUiSelection = {provider, model}（无 effort 不虚构 reasoningEffort）', () => {
    ready()
    assertSelectionRoundTrip(roundTrip.selModel, { provider: 'magpie', model: 'auto/deepseek-flash' })
  })

  check('§C5.4 正向往返：表里无条目的会话 → 02 读 null（继承父代理，不误读他会话）', () => {
    ready()
    assert.equal(roundTrip.selOther, null)
  })

  check('§C5.5 01 真实 mergeSessions 产物：带 effort 条目 = {provider, model, effort:"high"}', () => {
    ready()
    assert.deepEqual(roundTrip.tableEffort['session-1'], { provider: 'magpie', model: 'auto/glm-5.3', effort: 'high' })
  })

  check('§C5.6 正向往返（核心）：01 真实产物 effort=high → 02 = {provider, model, reasoningEffort:high} 逐字段精确映射', () => {
    ready()
    assertSelectionRoundTrip(roundTrip.selEffort, { provider: 'magpie', model: 'auto/glm-5.3', reasoningEffort: 'high' })
  })

  check('§C5.7 多会话独立：会话 B 真实条目 → 02 读 B 得选择、读 A 得 null', () => {
    ready()
    assert.deepEqual(roundTrip.tableB['session-B'], { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' })
    assertSelectionRoundTrip(roundTrip.selB, { provider: 'magpie', model: 'auto/deepseek-flash' })
    assert.equal(roundTrip.selBforA, null)
  })

  check('§C5.8 反向A（关键）：01 单侧把 effort 改名 reasoningEffort → 02 静默丢 effort，同一条正向断言体必然抛错（测试必须红）', () => {
    ready()
    // 02 现状：读出 {provider, model}，effort 被静默丢弃、无任何报错
    assert.deepEqual(roundTrip.selRenamed, { provider: 'magpie', model: 'auto/glm-5.3' },
      '02 对改名后的产物读出了非「丢 effort」的结果，反例前提不成立')
    // 同一条正向断言体（期望 effort 精确映射）在单侧改形下必须抛错 —— 即契约网会红
    assert.throws(
      () => assertSelectionRoundTrip(roundTrip.selRenamed, { provider: 'magpie', model: 'auto/glm-5.3', reasoningEffort: 'high' }),
      '单侧改形后正向断言仍通过 —— 契约网抓不住 effort 静默丢失（S2 未闭环）',
    )
  })

  check('§C5.9 反向B（关键）：01 单侧嵌套 route → 02 返回 null（=继承父代理，静默忽略），同一条正向断言体必然抛错（测试必须红）', () => {
    ready()
    assert.equal(roundTrip.selNested, null, '02 未把嵌套 route 当作继承（形状与预期不符）')
    assert.throws(
      () => assertSelectionRoundTrip(roundTrip.selNested, { provider: 'magpie', model: 'auto/glm-5.3', reasoningEffort: 'high' }),
      '单侧嵌套后正向断言仍通过 —— 契约网抓不住选择被静默忽略（S2 未闭环）',
    )
  })
}

console.log('\n' + (fail === 0
  ? '=== 跨插件契约: ' + pass + ' 通过, 0 失败 ===\n'
  : '=== 跨插件契约: ' + pass + ' 通过, ' + fail + ' 失败 ===\n'))
if (fail > 0) process.exitCode = 1

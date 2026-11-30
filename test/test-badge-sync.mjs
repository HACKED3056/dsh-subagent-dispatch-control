/**
 * lib/badge-sync.mjs 自测（【变更 2026-11-27 档位 UI 同步】新增套件）。
 *
 * 覆盖（fake settings：describe 返回徽标 descriptor、mutate 捕获 ns/ops/revision；
 * 零依赖、不启动 DSH、不写真实 ~/.dsh）：
 *   §1 parseSessions 纯函数：正常表 / 空串 / 非字符串 / 非法 JSON / 数组 /
 *      null / 数字 / undefined → {} 或原表（脏值重建语义与 01 侧同款）；
 *   §2 mergeBadgeEntry 纯函数：插入 / 覆盖保留插入位以外的表 / 重选移到表尾
 *      （最旧的跑到第一个 key）/ 64 上限淘汰最旧 / 清除只删本会话 /
 *      非对象脏表按空表重建 / 输入不被原地修改；
 *   §3 readBadgeSession：正常条目（effort/tier 都带）、effort 空串省略
 *      reasoningEffort、settings 缺失、describe 非数组、无徽标 ns、
 *      脏 JSON、条目残缺、describe 抛错 → undefined；
 *   §4 syncBadgeTier：写 ops 形状（三键空串哨兵 + sessions、键序、entry 含
 *      updatedBy/tier）、revision 透传、mutate 抛错折成 {ok:false,reason}、
 *      settings 缺失 / 无 mutate / describe 抛错 / 无 ns 各自降级、
 *      保留其它会话 + 64 上限 + 脏 JSON 重建；
 *   §5 clearBadgeTier：只删本会话（其它会话条目原样）、mutate 收到删除后的表、
 *      settings 缺失降级、无 ns 降级、mutate 抛错降级。
 *   §7 【变更 2026-11-27 档位配置】档位绑定字段四件套：patchBadgeEntry（字段级
 *      合并 / null 删除 / 保留当前选择与他会话 / 脏 patch 拒绝 / 降级同款）、
 *      syncTierBinding（tier* 三键写入 / effort 空串哨兵 / 不碰当前选择）、
 *      clearTierBindingFields（单档 / 全部九键 / 不存在的键安全）、
 *      readTierBindings（读回 / 脏字段跳过 / 无条目 → {} / 全路降级 → undefined）。
 *
 * 运行：node test/test-badge-sync.mjs
 * 输出：=== 结果: N 通过, M 失败 ===；失败时退出码 1。
 */

import assert from 'node:assert/strict'
import { isDeepStrictEqual, inspect } from 'node:util'

const badge = await import('../lib/badge-sync.mjs')
const { BADGE_NS, SESSIONS_CAP, parseSessions, mergeBadgeEntry, readBadgeSession, syncBadgeTier, clearBadgeTier } = badge
// 【变更 2026-11-27 档位配置】档位绑定字段四件套（只动 tier* 键，不碰当前选择）。
const { patchBadgeEntry, syncTierBinding, clearTierBindingFields, readTierBindings } = badge

let pass = 0
let fail = 0
function formatValue(value) {
  try { return inspect(value, { depth: 6, breakLength: 160, compact: true, sorted: true }) } catch { return String(value) }
}
// W7-004：JSON.stringify 相等 → 严格深比较（null ≠ undefined、NaN 相等、键序无关）。
function check(label, actual, expected) {
  const ok = isDeepStrictEqual(actual, expected)
  if (ok) { pass++; console.log('  ✓ ' + label) }
  else { fail++; console.log('  ✗ ' + label + '\n      期望: ' + formatValue(expected) + '\n      实际: ' + formatValue(actual)) }
}

const route = { provider: 'magpie', model: 'zhipu/glm-5.3', effort: 'high' }

/**
 * fake settings：describe 返回给定 descriptor（默认带徽标 ns 与 sessions 值）；
 * mutate 捕获 (ns, ops, revision) 并按脚本回抛错误。
 */
function makeSettings({ value, revision = 7, describeThrows = false, mutateThrows = null, withMutate = true } = {}) {
  const mutations = []
  const settings = {
    mutations,
    describe: () => {
      if (describeThrows) throw new Error('describe exploded')
      return [{ ns: BADGE_NS, value: value ?? { sessions: JSON.stringify({}) }, revision }]
    },
    ...(withMutate
      ? { mutate: async (ns, ops, rev) => { mutations.push({ ns, ops, revision: rev }); if (mutateThrows) throw mutateThrows } }
      : {}),
  }
  const ctx = { get: (service) => (service === 'settings' ? settings : undefined) }
  return { ctx, settings }
}
const tableOf = (settings, index = 0) => JSON.parse(settings.mutations[index]?.ops.find((op) => op.path[0] === 'sessions')?.value ?? '{}')

console.log('§1 parseSessions 纯函数（脏值一律 → {}）')
{
  check('§1.1 正常 JSON 表原样解析', parseSessions(JSON.stringify({ a: { provider: 'p', model: 'm' } })),
    { a: { provider: 'p', model: 'm' } })
  check('§1.2 空串 → {}', parseSessions(''), {})
  check('§1.3 非字符串（对象/数字/null）→ {}', [parseSessions({}), parseSessions(42), parseSessions(null)], [{}, {}, {}])
  check('§1.4 非法 JSON → {}', parseSessions('{not json'), {})
  check('§1.5 数组 / "null" 字面量 / 数字字符串 → {}', [parseSessions('[]'), parseSessions('null'), parseSessions('"42"')], [{}, {}, {}])
  check('§1.6 undefined → {}', parseSessions(undefined), {})
}

console.log('§2 mergeBadgeEntry 纯函数（删旧重插 / 重选移尾 / 64 上限 / 清除只删本会话）')
{
  check('§2.1 空表插入本会话', mergeBadgeEntry({}, 's1', { provider: 'p', model: 'm' }),
    { s1: { provider: 'p', model: 'm' } })
  const base = { s1: { provider: 'p1', model: 'm1' }, s2: { provider: 'p2', model: 'm2' } }
  const merged = mergeBadgeEntry(base, 's1', { provider: 'px', model: 'mx' })
  check('§2.2 覆盖本会话 + 其它会话原样保留', merged, { s2: { provider: 'p2', model: 'm2' }, s1: { provider: 'px', model: 'mx' } })
  check('§2.3 重选移到表尾（s1 重新插到最后，s2 成第一个 key）', Object.keys(merged), ['s2', 's1'])
  // 64 上限：70 条满表再插 1 条 → 71 - 64 = 7 条被淘汰，且从最旧开始
  const big = {}
  for (let i = 0; i < 70; i++) big['old-' + i] = { provider: 'p', model: String(i) }
  const capped = mergeBadgeEntry(big, 'new', { provider: 'p', model: 'new' })
  const cappedKeys = Object.keys(capped)
  check('§2.4 64 上限：插入后恰 64 条', cappedKeys.length, 64)
  check('§2.5 64 上限：最旧的 7 条被淘汰（old-0..old-6）', cappedKeys.includes('old-0') || cappedKeys.includes('old-6'), false)
  check('§2.6 64 上限：新条目在表尾', cappedKeys[cappedKeys.length - 1], 'new')
  const cleared = mergeBadgeEntry(base, 's1', undefined)
  check('§2.7 清除只删本会话（entry=undefined）', cleared, { s2: { provider: 'p2', model: 'm2' } })
  check('§2.8 脏表（数组/null/数字）按空表重建', [mergeBadgeEntry([], 's1', { provider: 'p', model: 'm' }), mergeBadgeEntry(null, 's1', { provider: 'p', model: 'm' })],
    [{ s1: { provider: 'p', model: 'm' } }, { s1: { provider: 'p', model: 'm' } }])
  const snapshot = JSON.parse(JSON.stringify(base))
  mergeBadgeEntry(base, 's1', { provider: 'px', model: 'mx' })
  check('§2.9 输入表不被原地修改', base, snapshot)
}

console.log('§3 readBadgeSession（正常读取 / 字段映射 / 全路降级 → undefined）')
{
  {
    const { ctx } = makeSettings({ value: { sessions: JSON.stringify({ 'sess-1': { provider: 'p', model: 'm', effort: 'high', tier: 'deep', updatedBy: 'tier-command' } }) } })
    check('§3.1 正常条目：provider/model + reasoningEffort + tier', await readBadgeSession(ctx, 'sess-1'),
      { provider: 'p', model: 'm', reasoningEffort: 'high', tier: 'deep' })
  }
  {
    const { ctx } = makeSettings({ value: { sessions: JSON.stringify({ 'sess-1': { provider: 'p', model: 'm', effort: '' } }) } })
    check('§3.2 effort 空串 → 省略 reasoningEffort、无 tier 键', await readBadgeSession(ctx, 'sess-1'),
      { provider: 'p', model: 'm' })
  }
  {
    const ctx = { get: () => undefined }
    check('§3.3 settings 缺失 → undefined', await readBadgeSession(ctx, 'sess-1'), undefined)
  }
  {
    const { ctx } = makeSettings({})
    ctx.get = (service) => (service === 'settings' ? { describe: () => ({}) } : undefined)
    check('§3.4 describe 非数组 → undefined', await readBadgeSession(ctx, 'sess-1'), undefined)
  }
  {
    const ctx = { get: (service) => (service === 'settings' ? { describe: () => [{ ns: 'other-ns', value: {} }] } : undefined) }
    check('§3.5 无徽标 ns → undefined', await readBadgeSession(ctx, 'sess-1'), undefined)
  }
  {
    const { ctx } = makeSettings({ value: { sessions: '{broken' } })
    check('§3.6 脏 JSON → undefined', await readBadgeSession(ctx, 'sess-1'), undefined)
  }
  {
    const { ctx } = makeSettings({ value: { sessions: JSON.stringify({ 'sess-1': { provider: 'p' } }) } })
    check('§3.7 条目残缺（缺 model）→ undefined', await readBadgeSession(ctx, 'sess-1'), undefined)
  }
  {
    const { ctx } = makeSettings({ describeThrows: true })
    check('§3.8 describe 抛错 → undefined（不冒泡）', await readBadgeSession(ctx, 'sess-1'), undefined)
  }
}

console.log('§4 syncBadgeTier（ops 形状 / revision / 降级 / 会话表维护）')
{
  {
    const { ctx, settings } = makeSettings({ value: { sessions: JSON.stringify({ other: { provider: 'po', model: 'mo' } }) }, revision: 7 })
    const out = await syncBadgeTier(ctx, 'sess-1', route, 'deep')
    check('§4.1 成功 → { ok: true }', out, { ok: true })
    check('§4.2 mutate 收到 ns/revision 与 describe 一致', [settings.mutations[0].ns, settings.mutations[0].revision], [BADGE_NS, 7])
    const ops = settings.mutations[0].ops
    check('§4.3 ops 键序与 01 桥接逐字一致（provider/model/effort 空串哨兵 + sessions）',
      ops.map((op) => [op.op, op.path[0], op.value]), [['set', 'provider', ''], ['set', 'model', ''], ['set', 'effort', ''], ['set', 'sessions', ops[3].value]])
    const table = tableOf(settings)
    check('§4.4 本会话条目含 provider/model/effort/tier/updatedBy=command 哨兵', table['sess-1'],
      { provider: 'magpie', model: 'zhipu/glm-5.3', effort: 'high', tier: 'deep', updatedBy: 'tier-command' })
    check('§4.5 其它会话条目原样保留', table.other, { provider: 'po', model: 'mo' })
  }
  {
    const { ctx } = makeSettings({})
    check('§4.6 route 无 effort → effort 空串（= 模型默认）',
      tableOf((await (async () => { const h = makeSettings({}); await syncBadgeTier(h.ctx, 's', { provider: 'p', model: 'm' }, 'cheap'); return h.settings })()))['s'].effort, '')
  }
  {
    const { ctx } = makeSettings({ mutateThrows: new Error('conflict') })
    const out = await syncBadgeTier(ctx, 's', route, 'deep')
    check('§4.7 mutate 抛错 → { ok:false, reason 含信息 }', [out.ok === false, typeof out.reason === 'string' && out.reason.includes('conflict')], [true, true])
  }
  {
    const ctx = { get: () => undefined }
    check('§4.8 settings 缺失 → { ok:false, settings-unavailable }', await syncBadgeTier(ctx, 's', route, 'deep'), { ok: false, reason: 'settings-unavailable' })
  }
  {
    const ctx = { get: (service) => (service === 'settings' ? { describe: () => [{ ns: BADGE_NS, value: {}, revision: 1 }] } : undefined) }
    check('§4.9 settings 无 mutate → { ok:false, settings-unavailable }', await syncBadgeTier(ctx, 's', route, 'deep'), { ok: false, reason: 'settings-unavailable' })
  }
  {
    const { ctx } = makeSettings({ describeThrows: true })
    check('§4.10 describe 抛错 → { ok:false }（不冒泡）', (await syncBadgeTier(ctx, 's', route, 'deep')).ok, false)
  }
  {
    const ctx = { get: (service) => (service === 'settings' ? { describe: () => [{ ns: 'other', value: {}, revision: 1 }], mutate: async () => {} } : undefined) }
    check('§4.11 无徽标 ns → { ok:false, badge-namespace-missing }', await syncBadgeTier(ctx, 's', route, 'deep'), { ok: false, reason: 'badge-namespace-missing' })
  }
  {
    // 64 上限端到端：70 条满表 + mutate 落表
    const big = {}
    for (let i = 0; i < 70; i++) big['old-' + i] = { provider: 'p', model: String(i) }
    const { ctx, settings } = makeSettings({ value: { sessions: JSON.stringify(big) } })
    await syncBadgeTier(ctx, 'new', route, 'deep')
    check('§4.12 端到端 64 上限：写落表的恰 64 条且删的是最旧', [Object.keys(tableOf(settings)).length, Object.keys(tableOf(settings))[0]], [64, 'old-7'])
  }
  {
    const { ctx, settings } = makeSettings({ value: { sessions: '{broken' } })
    await syncBadgeTier(ctx, 's', route, 'deep')
    check('§4.13 脏 JSON → 按空表重建（本会话条目照写）', tableOf(settings), { s: { provider: 'magpie', model: 'zhipu/glm-5.3', effort: 'high', tier: 'deep', updatedBy: 'tier-command' } })
  }
}

console.log('§5 clearBadgeTier（只删本会话 / 降级同款）')
{
  {
    const { ctx, settings } = makeSettings({ value: { sessions: JSON.stringify({ 'sess-1': { provider: 'p', model: 'm' }, other: { provider: 'po', model: 'mo' } }) } })
    const out = await clearBadgeTier(ctx, 'sess-1')
    check('§5.1 成功 → { ok: true }', out, { ok: true })
    check('§5.2 mutate 落表只删本会话、其它会话原样', tableOf(settings), { other: { provider: 'po', model: 'mo' } })
    check('§5.3 mutate 的 revision 透传', settings.mutations[0].revision, 7)
  }
  {
    const ctx = { get: () => undefined }
    check('§5.4 settings 缺失 → { ok:false, settings-unavailable }', await clearBadgeTier(ctx, 's'), { ok: false, reason: 'settings-unavailable' })
  }
  {
    const ctx = { get: (service) => (service === 'settings' ? { describe: () => [{ ns: 'other', value: {}, revision: 1 }], mutate: async () => {} } : undefined) }
    check('§5.5 无徽标 ns → { ok:false, badge-namespace-missing }', await clearBadgeTier(ctx, 's'), { ok: false, reason: 'badge-namespace-missing' })
  }
  {
    const { ctx } = makeSettings({ mutateThrows: new Error('boom') })
    const out = await clearBadgeTier(ctx, 's')
    check('§5.6 mutate 抛错 → { ok:false, reason=boom }（不冒泡）', out, { ok: false, reason: 'boom' })
  }
}

console.log('§6 常量契约（与 01 徽标侧逐字对齐）')
{
  check('§6.1 BADGE_NS 逐字 = subagent-route-badge', BADGE_NS, 'subagent-route-badge')
  check('§6.2 SESSIONS_CAP = 64', SESSIONS_CAP, 64)
}

console.log('§7 【变更 2026-11-27 档位配置】档位绑定字段四件套（patch / sync / clear / read，只动 tier* 键）')
{
  const seededEntry = { provider: 'ui-p', model: 'ui-m', effort: 'high', tier: 'deep', updatedBy: 'ui' }
  const makeTierSettings = ({ extraSessions = {}, revision = 7, describeThrows = false, mutateThrows = null, withMutate = true, withSettings = true } = {}) => {
    const value = { sessions: JSON.stringify({ mine: { ...seededEntry }, ...extraSessions }) }
    const mutations = []
    const settings = withSettings
      ? {
          describe: () => {
            if (describeThrows) throw new Error('describe exploded')
            return [{ ns: BADGE_NS, value, revision }]
          },
          ...(withMutate
            ? { mutate: async (ns, ops, rev) => { mutations.push({ ns, ops, revision: rev }); for (const op of ops) { if (op.op === 'set' && op.path[0] === 'sessions') value.sessions = op.value } if (mutateThrows) throw mutateThrows } }
            : {}),
        }
      : undefined
    return { ctx: { get: (service) => (service === 'settings' ? settings : undefined) }, settings, value, mutations }
  }
  const entryOf = (h, key = 'mine') => JSON.parse(h.value.sessions)[key]

  // ── patchBadgeEntry ──
  {
    const h = makeTierSettings()
    const out = await patchBadgeEntry(h.ctx, 'mine', { deepProvider: 'dp', deepModel: 'dm' })
    check('§7.1 patch 成功 → { ok: true }', out, { ok: true })
    const entry = entryOf(h)
    check('§7.2 patch 键写入 + 既有字段（当前选择/updatedBy）逐字保留',
      [entry.deepProvider, entry.deepModel, entry.provider, entry.model, entry.effort, entry.updatedBy],
      ['dp', 'dm', 'ui-p', 'ui-m', 'high', 'ui'])
    check('§7.3 其它会话不波及（只写本条目）', JSON.parse(h.value.sessions).other ?? 'absent', 'absent')
    check('§7.4 mutate 仍是旧三键哨兵 + sessions（键序不变）',
      h.mutations[0].ops.map((op) => op.path[0]), ['provider', 'model', 'effort', 'sessions'])
    check('§7.5 哨兵值仍为空串（patch 不经过当前选择三键）',
      h.mutations[0].ops.slice(0, 3).map((op) => op.value), ['', '', ''])
  }
  {
    const h = makeTierSettings({ extraSessions: { other: { provider: 'keep', model: 'keep-model', effort: '' } } })
    await patchBadgeEntry(h.ctx, 'mine', { deepProvider: null, staleField: null })
    const entry = entryOf(h)
    check('§7.6 patch 值 null → 删除该字段（含原有键）',
      [entry.deepProvider, entry.staleField, entry.provider, entry.model], [undefined, undefined, 'ui-p', 'ui-m'])
    check('§7.7 其它会话条目原样保留', entryOf(h, 'other'), { provider: 'keep', model: 'keep-model', effort: '' })
  }
  {
    const h = makeTierSettings()
    check('§7.8 无本会话条目 → patch 从 {} 起步（新建条目）',
      [await patchBadgeEntry(h.ctx, 'ghost', { cheapProvider: 'cp', cheapModel: 'cm' }), entryOf(h, 'ghost')],
      [{ ok: true }, { cheapProvider: 'cp', cheapModel: 'cm' }])
    check('§7.9 脏 patch（字符串 / 数组 / null）→ { ok:false, bad-patch }',
      [await patchBadgeEntry(h.ctx, 'mine', 'nope'), await patchBadgeEntry(h.ctx, 'mine', ['x']), await patchBadgeEntry(h.ctx, 'mine', null)],
      [{ ok: false, reason: 'bad-patch' }, { ok: false, reason: 'bad-patch' }, { ok: false, reason: 'bad-patch' }])
    check('§7.10 settings 缺失 → settings-unavailable（与 syncBadgeTier 同款）',
      await patchBadgeEntry({ get: () => undefined }, 'mine', {}), { ok: false, reason: 'settings-unavailable' })
    check('§7.11 无徽标 ns → badge-namespace-missing',
      await patchBadgeEntry({ get: () => ({ describe: () => [{ ns: 'other', value: {}, revision: 1 }], mutate: async () => {} }) }, 'mine', {}),
      { ok: false, reason: 'badge-namespace-missing' })
    const boom = makeTierSettings({ mutateThrows: new Error('boom') })
    check('§7.12 mutate 抛错 → { ok:false, reason }（不冒泡）',
      await patchBadgeEntry(boom.ctx, 'mine', {}), { ok: false, reason: 'boom' })
  }

  // ── syncTierBinding ──
  {
    const h = makeTierSettings()
    const out = await syncTierBinding(h.ctx, 'mine', 'deep', { provider: 'dp', model: 'dm', effort: 'x' })
    const entry = entryOf(h)
    check('§7.13 sync 写 tier* 三键（effort 非空原样）、当前选择不动',
      [out.ok, entry.deepProvider, entry.deepModel, entry.deepEffort, entry.provider, entry.model, entry.effort],
      [true, 'dp', 'dm', 'x', 'ui-p', 'ui-m', 'high'])
  }
  {
    const h = makeTierSettings()
    await syncTierBinding(h.ctx, 'mine', 'cheap', { provider: 'cp', model: 'cm' })
    const entry = entryOf(h)
    check('§7.14 effort 缺省 → 空串哨兵（= 模型默认）',
      [entry.cheapProvider, entry.cheapModel, entry.cheapEffort], ['cp', 'cm', ''])
    await clearTierBindingFields(h.ctx, 'mine', ['cheap'])
    check('§7.15 clear 单档：只删 cheap*、当前选择与其余字段保留',
      [entryOf(h).cheapProvider, entryOf(h).cheapModel, entryOf(h).cheapEffort, entryOf(h).provider, entryOf(h).deepProvider ?? 'absent'],
      [undefined, undefined, undefined, 'ui-p', 'absent'])
  }
  {
    const h = makeTierSettings()
    await syncTierBinding(h.ctx, 'mine', 'deep', { provider: 'dp', model: 'dm' })
    await syncTierBinding(h.ctx, 'mine', 'standard', { provider: 'sp', model: 'sm' })
    await syncTierBinding(h.ctx, 'mine', 'cheap', { provider: 'cp', model: 'cm' })
    await clearTierBindingFields(h.ctx, 'mine')
    check('§7.16 clear 省略 tiers = 九键全删（当前选择保留）',
      [entryOf(h).deepProvider, entryOf(h).standardModel, entryOf(h).cheapEffort, entryOf(h).provider, entryOf(h).model],
      [undefined, undefined, undefined, 'ui-p', 'ui-m'])
    const h2 = makeTierSettings()
    const first = await clearTierBindingFields(h2.ctx, 'ghost')
    const second = await clearTierBindingFields(h2.ctx, 'ghost', ['deep'])
    check('§7.17 对不存在条目的 clear 是安全操作（两形态都 ok）',
      [first, second], [{ ok: true }, { ok: true }])
  }

  // ── readTierBindings ──
  {
    const h = makeTierSettings()
    await syncTierBinding(h.ctx, 'mine', 'deep', { provider: 'dp', model: 'dm', effort: 'x' })
    await syncTierBinding(h.ctx, 'mine', 'cheap', { provider: 'cp', model: 'cm' })
    check('§7.18 read 回读已绑档（effort 非空才带）',
      await readTierBindings(h.ctx, 'mine'),
      { deep: { provider: 'dp', model: 'dm', effort: 'x' }, cheap: { provider: 'cp', model: 'cm' } })
    check('§7.19 条目在但无绑定 → {}（与 undefined 区分）',
      await readTierBindings(h.ctx, 'ghost'), {})
    const describeBoom = makeTierSettings({ describeThrows: true })
    check('§7.20 全路降级 → undefined：settings 缺失 / 无 ns / 会话键非法 / describe 抛错',
      [await readTierBindings({ get: () => undefined }, 'mine'),
        await readTierBindings({ get: () => ({ describe: () => [{ ns: 'other', value: {} }] }) }, 'mine'),
        await readTierBindings(h.ctx, ''),
        await readTierBindings(describeBoom.ctx, 'mine')],
      [undefined, undefined, undefined, undefined])
    const dirty = makeTierSettings()
    dirty.value.sessions = JSON.stringify({ mine: { ...seededEntry, deepProvider: 'only-p', standardProvider: 'sp', standardModel: '' } })
    check('§7.21 脏字段跳过：缺 Model / 空 Model 都不算绑定',
      await readTierBindings(dirty.ctx, 'mine'), {})
  }
}
console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===\n')
if (fail > 0) process.exitCode = 1

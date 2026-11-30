/**
 * 台账（ledger）模块（W2-F-06）：epochs.jsonl / ledger.jsonl 的磁盘读写与纪元（epoch）。
 * 从 gate.mjs 的「P2 磁盘事实源」整段迁出（v11/v12/v13 全部写侧/读侧纪律原样保留）。
 *
 * 依赖方向：ledger.mjs → run-registry.mjs（字段规整 helper）；不 import gate.mjs（无环）。
 * tier-state 由 gate.mjs 顶层动态加载后注入（?tier-bare 测试钩子的模块解析语义不变）；
 * 内存纪元读取由 gate.mjs 通过 setMemoryEpochReader 注入（内存命中优先、未命中才读磁盘）。
 */
import { appendFileSync, closeSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, realpathSync, rmSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { finiteNumberOf, nonEmptyStringOf } from './run-registry.mjs'

/**
 * 落盘根（供测试/诊断断言）。null = 本进程禁用落盘。
 * DSH_TP_HOME 优先（测试重定向接缝，N3 DSH_SUBROUTE_HOME 同款）；
 * 测试进程（argv[1] 命中 test*.mjs / test*.js）未重定向时返回 null —— 纵深防御，
 * 即使套件漏配重定向也绝不写真实 ~/.dsh；生产宿主 argv 是 DSH 主程序，回落 homedir()。
 */
export function ledgerRootOf() {
  const redirect = process.env.DSH_TP_HOME
  if (typeof redirect === 'string') {
    // A-09（R1 P2-3 / R2-SEC-11）：旧实现只判 `!== ''` —— 空白值 "  " 被当成落盘根，
    // 在**进程 cwd 下真建了一个名为 "  " 的目录**（R1 实证）；相对路径静默按 cwd 解析。
    // 现在：trim 后非空 **且** 绝对路径才采纳，任一不满足即整体禁用落盘（返回 null）。
    // 为什么禁用而不是回落 homedir()：DSH_TP_HOME 是显式的重定向意图，误配时静默写
    // 真实 ~/.dsh 比「磁盘层不生效」更糟（与既有纵深防御方向一致）——尤其对探针：
    // 「空白值被当成未设置」会让探针的自带重定向静默失效，转而写真实 home，
    // 正是 R1 指出的「测试卫生承诺失效」。宁可磁盘层不生效（内存层与闸判定不受影响）。
    const trimmed = redirect.trim()
    return trimmed !== '' && isAbsolute(trimmed) ? trimmed : null
  }
  const entry = String(process.argv?.[1] ?? '')
  if (/(^|[\\/])test[^\\/]*\.(mjs|js)$/i.test(entry)) return null
  try { return homedir() } catch { return null }
}

/** 台账快照复验的最小间隔（ms）缺省值（A-05 节流）。 */
export const DEFAULT_DISK_REVALIDATE_MS = 250

/** 子代理会话 → 所属派发反查表容量上限（v13 agent/error）。 */
const MAX_CHILD_RUN_BY_SESSION = 512

/**
 * 创建一个台账实例（每个 gate.mjs 模块实例一个；?query 测试实例之间缓存互不共享）。
 */
export function createLedger(options = {}) {
  const warnOnce = typeof options.warnOnce === 'function' ? options.warnOnce : () => {}
  const getCtx = typeof options.getCtx === 'function' ? options.getCtx : () => null
  // 档位路由显式化（第二波）：确认档位的磁盘事实由 tier-state.mjs 持有。
  // 防御性加载在 gate.mjs 顶层完成（?tier-bare 实例的模块解析钩子语义依赖其 URL）；
  // 模块缺失 / 加载失败 → readTierFactOf 恒 null（台账照记，只是不带档位字段）。
  const tierStateMod = options.tierStateMod ?? null
  let readMemoryEpoch = typeof options.readMemoryEpoch === 'function' ? options.readMemoryEpoch : () => undefined
  /** 构造磁盘告警参数（A-03）。未安装 / 无 logger → 返回 undefined（appendJsonLine 静默）。 */
  const diskWarnOf = () => {
    const ctx = getCtx()
    return ctx === null || ctx === undefined ? undefined : { ctx }
  }

  /** 读「当前轮确认档位」（可选事实，第二波档位路由显式化）。 */
  function readTierFactOf(key) {
    const read = tierStateMod?.readConfirmedTier
    if (typeof read !== 'function') return null
    try {
      const confirmed = read(key)
      if (confirmed === null || confirmed === undefined) return null
      if (typeof confirmed !== 'object' || Array.isArray(confirmed)) return null
      const tier = typeof confirmed.tier === 'string' && confirmed.tier !== '' ? confirmed.tier : null
      const route = confirmed.route !== null && typeof confirmed.route === 'object' ? confirmed.route : null
      const model = typeof route?.model === 'string' && route.model !== '' ? route.model : null
      if (tier === null && model === null) return null
      return { tier, model }
    } catch {
      return null
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // P2 磁盘事实源（v11，2026-11-25）：epochs.jsonl + ledger.jsonl
  // 设计与纪律见文件头 v11 块；此处只放实现。
  // ═══════════════════════════════════════════════════════════════════════════


  /**
   * 会话目录：encodeURIComponent 保证路径段安全（无分隔符、无路径逃逸）；禁用/非法 key → null。
   *
   * A-11（R1 P3-1 / R2-SEC-08 / R4-07）：encodeURIComponent **不转义点号**，于是 key `'..'`
   * 编码后仍是 `'..'` → 逃出 sessions/ 一层（写到 team-preflight/ 下）；`'.'` 直接撞
   * sessions/ 自身。这两个 key 现在一律拒绝（返回 null = 该会话落盘/读盘整体 no-op），
   * 与「禁用落盘」同一条降级路径，不影响内存层与闸判定。
   */
  /**
   * key -> { root, dir } 会话目录缓存。
   *
   * 为什么需要：sessionDirOf 在投影 view 热路径上（每事件），ledgerRootOf + encodeURIComponent +
   * join 合计 ~3.5µs —— 比缓存命中后的读盘逻辑本身还贵。带 root 校验，重定向变更即失效。
   * 容量上限防跨会话无限增长（与 confirmationEpochs 的 512 FIFO 同款纪律，A-12 的同一族）。
   */
  const sessionDirCache = new Map()
  const MAX_SESSION_DIR_CACHE = 512

  function sessionDirOf(key) {
    const root = ledgerRootOf()
    // W2-F-23：miss（禁盘 / 非法 key）也按 root 缓存 —— 禁盘场景下每个投影折叠 / 台账事件
    // 都会重算一次 ledgerRootOf + encodeURIComponent（旧实现只缓存命中项）。缓存带 root
    // 哨兵（null 也是合法 root 值），DSH_TP_HOME 在进程内变了（测试会改）时自然失效。
    if (root === null) {
      const cachedNull = sessionDirCache.get(key)
      if (cachedNull !== undefined && cachedNull.root === null) return null
      if (sessionDirCache.size >= MAX_SESSION_DIR_CACHE) sessionDirCache.clear()
      sessionDirCache.set(key, { root: null, dir: null })
      return null
    }
    if (typeof key !== 'string' || key === '') return null
    const cached = sessionDirCache.get(key)
    // 缓存项带 root：DSH_TP_HOME 在进程内变了（测试会改）也不会拿到旧根下的目录。
    if (cached !== undefined && cached.root === root) return cached.dir
    const segment = encodeURIComponent(key)
    if (segment === '.' || segment === '..') {
      if (sessionDirCache.size >= MAX_SESSION_DIR_CACHE) sessionDirCache.clear()
      sessionDirCache.set(key, { root, dir: null })
      return null
    }
    const dir = join(root, '.dsh', 'team-preflight', 'sessions', segment)
    if (sessionDirCache.size >= MAX_SESSION_DIR_CACHE) sessionDirCache.clear()
    sessionDirCache.set(key, { root, dir })
    return dir
  }

  /** 目录已建缓存（`<sessionDir>` 粒度；A-03 起可撤销）。 */
  const tpDirsCreated = new Set()

  /**
   * 需要先补换行的 JSONL 文件（绝对路径）：本进程尚未成功写过该文件。
   *
   * A-04：JSONL 追加前的「末字节是换行」前置校验**只在首次写该文件时做一次**，
   * 之后从集合里移除 —— 常态路径（绝大多数写入）零额外 syscall，只有「本进程第一次
   * 写这个文件」和「上次写失败后重试」才付一次 open/read/close。
   */
  const jsonlTailChecked = new Set()

  /** 末字节是否为换行（文件不存在 → 视为「无需补」，返回 true）；读失败按需补处理。 */
  function endsWithNewline(path) {
    let fd = -1
    try {
      fd = openSync(path, 'r')
      const buffer = Buffer.allocUnsafe(1)
      const read = readSync(fd, buffer, 0, 1, statSync(path).size - 1)
      if (read !== 1) return true // 空文件：无半行可粘
      return buffer[0] === 0x0a
    } catch {
      // 文件不存在（ENOENT）→ 没有历史内容，不需要补换行。其它读错误也按「不需要」处理：
      // 宁可少补一次也不要把正常写入变成两条空行（多一行空行读侧会跳过，无害但脏）。
      return true
    } finally {
      if (fd >= 0) { try { closeSync(fd) } catch { /* 已关闭 */ } }
    }
  }

  /**
   * 追加一行 JSONL（目录懒建）；失败返回 false，绝不抛错。
   *
   * ── A-03（R3 P1-1 / R2-SEC-04 / R4-05）：断链自愈 ──
   * 旧实现：mkdirSync 成功后把 dir 记进 tpDirsCreated，此后**永不复查**。目录被外部删除
   * （磁盘清理 / 用户删 .dsh / 容器卷重置 / DSH_TP_HOME 挂载点重建）后，appendFileSync
   * 静默 ENOENT → 该会话的磁盘层在**同进程内永久死亡**直到重启，且完全无日志。
   * 现在：append 失败即撤销缓存 → 重建目录 → **重试一次**；重试成功 warnOnce 一次（自愈
   * 可见），最终失败也 warnOnce 一次（不再完全静默）。
   *
   * ── A-04（R3 P1-2 / R4-02）：半行防粘连 ──
   * 宿主在 appendFileSync 中途被强杀会留下无换行的残行，下一条正常记录被拼到残行尾部，
   * 两条一起变成坏行（仲裁实测：只吞紧随其后的 1 条）。现在首次写某文件前校验末字节，
   * 非换行则先补一个换行 —— 残行仍是坏行（读侧跳过），但新记录独立成行、可被重建。
   *
   * @param {string|null} dir 会话目录（null = 落盘禁用）
   * @param {string} fileName 'epochs.jsonl' | 'ledger.jsonl'
   * @param {object} payload 待序列化的行
   * @param {object} [warn] { ctx, tag } —— 提供时对自愈/失败各告警一次
   * @returns {boolean}
   */
  function appendJsonLine(dir, fileName, payload, warn) {
    if (dir === null) return false
    const target = join(dir, fileName)
    const writeOnce = () => {
      if (!jsonlTailChecked.has(target)) {
        if (!endsWithNewline(target)) appendFileSync(target, '\n', 'utf8')
        jsonlTailChecked.add(target)
      }
      appendFileSync(target, JSON.stringify(payload) + '\n', 'utf8')
    }
    const ensureDir = () => {
      if (tpDirsCreated.has(dir)) return
      mkdirSync(dir, { recursive: true })
      tpDirsCreated.add(dir)
    }
    try {
      ensureDir()
      writeOnce()
      return true
    } catch {
      // 第一次失败：可能是「缓存说目录在、其实被删了」或「本进程首次写时补换行失败」。
      // 两者都靠「撤销缓存 + 重试一次」覆盖 —— 重试会重新 mkdir、重新校验末字节。
      tpDirsCreated.delete(dir)
      jsonlTailChecked.delete(target)
      try {
        ensureDir()
        writeOnce()
        if (warn !== undefined) {
          warnOnce(warn.ctx, 'disk-recovered:' + target,
            '磁盘台账目录曾被外部删除，已自愈重建并补写（' + fileName + '）')
        }
        return true
      } catch {
        tpDirsCreated.delete(dir)
        jsonlTailChecked.delete(target)
        if (warn !== undefined) {
          warnOnce(warn.ctx, 'disk-write-failed:' + target,
            '磁盘台账写入失败（已重试一次）：' + fileName + ' —— 磁盘层暂不可用，内存层不受影响')
        }
        return false
      }
    }
  }

  // ── epochs.jsonl：纪元历史（confirm/decision 推进展示纪元；revoke 仅记录事实）──
  /**
   * key -> { mtimeMs, size, epoch: {epochTime,seq}|null, view: 冻结快照|undefined }
   *
   * A-05（R3 P2-1）起 **miss 结果也缓存**（mtimeMs=0, size=-1 的哨兵项）：旧实现 `catch`
   * 分支直接 `return { missing: true }` 不写缓存 → 每个**从未确认过**的会话，每次投影折叠
   * 都付一次 statSync（R3 实测 22.7µs/事件，未确认/已确认 = 136.6x）。绝大多数会话是串行
   * 使用、从不点「并发确认」，这就是一条全生命周期的成本税。
   * 失效点齐全：本进程写入成功即 delete（appendEpochLine）、单会话 reset / 整体 reset /
   * dispose 也 delete/clear —— 所以「本进程写完立刻能读到」的语义不变。
   */
  /**
   * 纪元「续写基线」作废标记（W7-001，P1）。
   *
   * 背景：`recordConfirmationEpoch` 在内存无记录时会读磁盘 epochs.jsonl 续写 seq ——
   * 这是「宿主重启后纪元单调不回退」的基础。但 `resetConcurrencyConfirmation()` 是
   * **显式重置**（测试与卸载用）：旧实现只清内存，下一次确认又把磁盘历史读回来，
   * seq 从 N+1 继续 —— 于是同一 DSH_TP_HOME 换进程重跑永远得不到 seq=1
   * （W7-001：test.mjs 同 HOME 二跑 1722 通过 / 10 失败、test-client 1383 / 3 失败；
   * test-mutation 的「还原后复跑必须全绿」因此 26/26 假阳性）。
   *
   * 现在：显式重置同时作废**续写基线** ——
   *   · 单会话 reset：向该会话 epochs.jsonl 追加一条 kind:'reset' 墓碑行（append-only），
   *     磁盘读侧遇到 reset 行即「此前纪元作废」→ 跨进程也一致；同时在本进程记入
   *     epochDiskVoidedKeys（磁盘写失败时的兜底）；
   *   · 整体 reset：无法枚举未知会话键，故置进程级标记 epochDiskContinuationVoided ——
   *     本进程后续确认一律从 seq=1 起算（磁盘历史仍可由 readConfirmationEpochFromDisk
   *     只读查看，A-19 的「磁盘读回」契约不受影响）。
   * 只影响**写侧续写基线**，不影响内存层判定、闸放行与磁盘只读事实。
   */
  const epochDiskCache = new Map()
  /** key -> 上次 stat 复验时刻（A-05 节流，见 epochDiskState / readLedgerSnapshotByKey）。 */
  const epochRevalidatedAt = new Map()

  /** 读某会话的磁盘纪元文件（按 mtime+size 缓存，miss 也缓存）。
   *
   * 脏读防御：坏 JSON / 非对象 / 字段缺失的行跳过；只认 confirm|decision
   * （revoke 不推进展示纪元，v10：撤销不清纪元）；文件不存在/读失败 → { missing: true }。
   *
   * A-19（R3 P2-3）：**最后一条有效行胜出**，不再「取最大 epochTime」。
   * 内存侧 recordConfirmationEpoch 是「最后一次写入」语义（epochTime 不同即 seq+1，以最新为准），
   * 磁盘读侧原先却是「最大 epochTime」——两者在**时钟回拨**时冲突：回拨后写下的新决策
   * {1000,2} 在重启后被回拨前的旧纪元 {5000,1} 压过，面板把旧轮 agent 全拉回来
   * （NTP 校正 / 容器迁移 / 手动改系统时间都能触发，R3 C2b 实证）。
   * append-only 文件的自然语义就是「最后写入者胜出」，与内存侧统一。
   * 注意：仍然逐行**校验**（坏行/字段缺失行跳过），只是不再跨行比较大小。
   */
  function epochDiskState(key, dir) {
    const target = join(dir, 'epochs.jsonl')
    const cached = epochDiskCache.get(key)
    // A-05 关键：**先查缓存，再决定要不要 stat**。旧实现（以及只在 catch 里写缓存的半吊子
    // 修法）stat 都在前面 —— miss 结果缓存了也省不下 syscall，136x 成本税一分不减。
    // 复验窗口内直接返回缓存项（miss 与 hit 同款），窗口外才付一次 stat。
    if (cached !== undefined && !revalidationDue(epochRevalidatedAt, key)) return cached
    epochRevalidatedAt.set(key, Date.now())
    let stat = null
    try { stat = statSync(target) } catch {
      // A-05：miss 也缓存（哨兵 mtimeMs=0 / size=-1，不会与真实 stat 相等）。
      const missingEntry = { mtimeMs: 0, size: -1, missing: true }
      epochDiskCache.set(key, missingEntry)
      return missingEntry
    }
    if (cached !== undefined && cached.missing !== true
      && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached
    let epoch = null
    try {
      const raw = readFileSync(target, 'utf8')
      for (const line of raw.split('\n')) {
        const trimmed = line.trim()
        if (trimmed === '') continue
        let parsed
        try { parsed = JSON.parse(trimmed) } catch { continue }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue
        // W7-001：显式 reset 墓碑行 —— 此行之前的纪元整体作废（append-only，不删历史）。
        // 最后一条有效行胜出 → reset 之后若又有 confirm/decision，按新事实重建。
        if (parsed.kind === 'reset') { epoch = null; continue }
        if (parsed.kind !== 'confirm' && parsed.kind !== 'decision') continue
        const epochTime = finiteNumberOf(parsed.epochTime)
        const seq = finiteNumberOf(parsed.seq)
        if (epochTime === null || seq === null) continue
        // A-19：最后一条有效行胜出（不比较大小）。
        epoch = { epochTime, seq }
      }
    } catch { epoch = null }
    const entry = {
      mtimeMs: stat.mtimeMs, size: stat.size, epoch,
      view: epoch === null ? undefined : Object.freeze({ epochTime: epoch.epochTime, seq: epoch.seq }),
    }
    epochDiskCache.set(key, entry)
    return entry
  }

  /**
   * 确认纪元的磁盘兜底读（投影 view 的「磁盘」层；内存命中优先，未命中才读磁盘）。
   * 返回冻结快照或 undefined；引用稳定（文件未变时同一冻结对象，V11 R1 契约同款）。
   */
  function readConfirmationEpochFromDisk(key) {
    if (typeof key !== 'string' || key === '') return undefined
    const memory = readMemoryEpoch(key)
    if (memory !== undefined) return memory
    const dir = sessionDirOf(key)
    if (dir === null) return undefined
    const state = epochDiskState(key, dir)
    if (state.missing === true) return undefined
    return state.view ?? undefined
  }

  /**
   * 追加一条纪元历史（recordConfirmationEpoch 单一漏斗；失败静默返回 false）。
   * @param {string} key
   * @param {object} entry { kind, epochTime, seq, at }
   * @param {object} [warn] { ctx } —— A-03：磁盘自愈/失败各告警一次
   */
  function appendEpochLine(key, entry, warn) {
    const dir = sessionDirOf(key)
    if (dir === null) return false
    const ok = appendJsonLine(dir, 'epochs.jsonl', { ...entry, sessionKey: key }, warn)
    if (ok) epochDiskCache.delete(key) // 下次读盘重新 stat（本进程内存已是权威值）
    invalidateLedgerSnapshot(key)      // 台账快照内嵌 epoch 字段，纪元变化即失效
    return ok
  }

  /**
   * 追加一条「纪元重置」墓碑行（W7-001，单会话 reset 专用）。
   *
   * append-only：不删除/截断 epochs.jsonl（磁盘是历史事实），只追加 {kind:'reset'}；
   * 读侧（epochDiskState）遇到 reset 行即把此前纪元视为作废，之后有新 confirm/decision
   * 再按新事实重建。写失败静默（与 appendEpochLine 同一条降级路径）。
   * @param {string} key sessionKey
   * @returns {boolean}
   */
  function appendEpochResetTombstone(key) {
    return appendEpochLine(key, { kind: 'reset' }, diskWarnOf())
  }

  // ── ledger.jsonl：派发台账（start/end 两行配对，追加式事件流）──
  const ledgerRunsBySession = new Map() // key -> Map<runId, runRow>
  /**
   * key -> 已水合的磁盘签名 { mtimeMs, size }（A-05；旧实现是「每进程每 key 一次」的 Set）。
   *
   * 旧语义（`ledgerDiskTouched`）：每进程每 key 只水合一次 → 本进程水合之后，任何**外部**
   * 追加（双实例 / 双窗口 / 宿主 + CLI / 热重载旧实例仍在跑）永远读不到（R1 P2-1 探针、
   * R3 C5 实证）。这直接违背文件头 v11 ⑥「磁盘 = 宿主侧权威历史（跨重启、跨浏览器）」的
   * 承诺——在同进程多实例场景下不成立。
   * 现在按 (mtimeMs, size) 增量水合：文件没变 → 零 syscall 直接返回（与旧实现同成本）；
   * 文件变了 → 重新读全量并重放（applyLedgerEvent 幂等，重复重放安全）。
   */
  const ledgerDiskHydrated = new Map()
  /**
   * key -> 冻结快照 | null（引用稳定，V11 R1 契约同款）。
   *
   * A-05：缓存项与磁盘签名绑定（ledgerSnapshotSignature）。签名取自 ledger.jsonl +
   * epochs.jsonl 的 (mtimeMs, size)：文件没变 → 返回**同一个**冻结引用（引用稳定契约不破），
   * 变了 → 重建。两文件都不存在时走「双 miss」分支，零 syscall 返回 null。
   */
  const ledgerSnapshotCache = new Map()
  /** key -> 生成该快照时的磁盘签名（A-05：外部追加后必须让快照失效，否则面板长期分叉）。 */
  const ledgerSnapshotSignature = new Map()
  /** key -> 上次复验磁盘的时刻（配合 diskRevalidateMs 做节流，见 readLedgerSnapshotByKey）。 */
  const ledgerRevalidatedAt = new Map()
  /**
   * 快照复验的最小间隔（ms）。
   *
   * view 由宿主投影折叠器每事件调用；逐次 stat 会把「一次性水合」的成本税搬到热路径。
   * 默认 250ms：事件风暴下 syscall 与事件数解耦；同时保证外部追加在一个窗口内可见。
   * 0 = 每次复验（测试用；`installConcurrencyGate({ diskRevalidateMs: 0 })`）。
   */
  let diskRevalidateMs = DEFAULT_DISK_REVALIDATE_MS

  /** 从宿主 runInfo 构造台账行；agentId（childId）缺失 → null（无法配对重建，丢弃）。 */
  function ledgerRowOfRunInfo(info) {
    const agentId = nonEmptyStringOf(info?.id)
    if (agentId === null) return null
    const runId = nonEmptyStringOf(info?.runId) ?? agentId
    return {
      runId,
      agentId,
      childSessionId: agentId, // DSH 语义：childId 即子代理会话标识（stuck.mjs 同口径）
      name: nonEmptyStringOf(info?.name) ?? agentId,
      mode: null,              // 宿主 runInfo 不携带 catalog 语义的 mode → 重建行按 unknown 渲染
      provider: nonEmptyStringOf(info?.provider),
      createdAt: null,
      endedAt: null,
      stopReason: null,
      // v13：报错事实（本进程 start 时初始化为 null；由 agent/error 行 / applyLedgerEvent 填）。
      errorAt: null,
      errorMessage: null,
      // 【变更 2026-11-28 启动恢复检查】中断事实（本进程 start 时初始化为 null；
      // 由 send_interrupt 落盘的 kind:'interrupt' 行经 applyLedgerEvent 重建时填）。
      interruptAt: null,
      interruptReason: null,
    }
  }

  /**
   * 台账事件合并（幂等：同 runId 重复 start 取更早 createdAt；重复 end 取更晚 endedAt）。
   *
   * 档位记账（第二波）：start 行的 tier/model 为**可选附加字段**——旧格式行没有这两键 →
   * 重放行 tier/model 为 null（旧行为逐字不变）；新格式行带档位 → 重放进内存行，
   * 快照行以 tier: null 之外的真值呈现。脏值归 null（绝不透传）。
   */
  function applyLedgerEvent(runs, parsed) {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return
    if (parsed.kind === 'start') {
      const agentId = nonEmptyStringOf(parsed.agentId)
      const runId = nonEmptyStringOf(parsed.runId) ?? agentId
      const createdAt = finiteNumberOf(parsed.createdAt)
      if (runId === null || agentId === null || createdAt === null) return
      const existing = runs.get(runId)
      if (existing !== undefined && existing.createdAt !== null && existing.createdAt <= createdAt) return
      // 档位记账（可选字段）：旧格式行无 tier/model 键 → null（行为不变）；
      // 脏值（非字符串 tier / 非 string model）→ null，与既有逐字段防御同口径。
      const runTier = typeof parsed.tier === 'string' && parsed.tier !== '' ? parsed.tier : null
      const runModel = typeof parsed.model === 'string' && parsed.model !== '' ? parsed.model : null
      runs.set(runId, {
        runId, agentId, childSessionId: agentId,
        name: nonEmptyStringOf(parsed.name) ?? agentId,
        mode: nonEmptyStringOf(parsed.mode),
        tier: runTier, model: runModel,
        createdAt, endedAt: null, stopReason: null,
        // v13：报错事实（agent/error 行重建）。null = 无报错（旧格式行等价，行为不变）。
        errorAt: null, errorMessage: null,
        // 【变更 2026-11-28 启动恢复检查】中断事实（send_interrupt 的 kind:'interrupt' 行
        // 重建）。null = 无中断事实（旧格式行等价，行为不变）。
        interruptAt: null, interruptReason: null,
      })
      return
    }
    if (parsed.kind === 'end') {
      const runId = nonEmptyStringOf(parsed.runId) ?? nonEmptyStringOf(parsed.agentId)
      const endedAt = finiteNumberOf(parsed.endedAt)
      if (runId === null || endedAt === null) return
      const existing = runs.get(runId)
      if (existing === undefined) return // 孤儿 end（start 缺失）→ 无法重建行，忽略
      if (existing.endedAt !== null && existing.endedAt <= endedAt) return
      existing.endedAt = endedAt
      existing.stopReason = nonEmptyStringOf(parsed.stopReason)
      return
    }
    // v13：agent/error 行（ledgerRecordError 落盘）。报错 ≠ 收场：只记 errorAt /
    // stopReason='error' / errorMessage，**不设置 endedAt** —— run 是否结束仍只由 end 行定。
    // 孤儿 error（start 缺失）与孤儿 end 同款忽略；at 缺失（脏行）整行忽略（不臆造时刻）。
    if (parsed.kind === 'error') {
      const runId = nonEmptyStringOf(parsed.runId) ?? nonEmptyStringOf(parsed.agentId)
      const agentId = nonEmptyStringOf(parsed.agentId)
      const errorAt = finiteNumberOf(parsed.at)
      if (runId === null || agentId === null || errorAt === null) return
      const existing = runs.get(runId)
      if (existing === undefined) return // 孤儿 error（start 缺失）→ 无法重建行，忽略
      if (nonEmptyStringOf(existing.agentId) !== agentId) return // runId 撞号的不同 agent → 不串行
      // 报错历史无条件保留（errorAt / errorMessage）；收场判词只归 end 行：已收场
      // （endedAt 非 null）的报错**不再**把 stopReason 改回 'error' —— 否则「本进程内存行
      // 已 end + 磁盘全量重放」路径里，随后的 end 行会因 endedAt 相等幂等早退，收场判词
      // 被永远卡在 'error'（A7 实证：start→error→end 后应 completed 却停在 error）。
      existing.errorAt = errorAt
      existing.errorMessage = nonEmptyStringOf(parsed.message)
      if (existing.endedAt === null) existing.stopReason = 'error'
    }
    // 【变更 2026-11-28 启动恢复检查】send_interrupt 的中断记账行（kind:'interrupt'，
    // appendInterruptLedgerLine 落盘：{ agent, reason, at, epochSeq, targetKey, sessionKey }）。
    // 归属判定按 targetKey 双形态 + agent 名三路兜底：
    //   · targetKey='s:<childSessionId>'（解析出目标会话时写入）→ 按 childSessionId 找 run；
    //   · targetKey='n:<agentName>'（名字兜底）/ parsed.agent（targetKey 缺失的脏行）→ 按 run 名找。
    // 时刻与理由照录 run 的中断字段；脏值（at 缺失 / 非有限）整行忽略，绝不臆造时刻。
    if (parsed.kind === 'interrupt') {
      const at = finiteNumberOf(parsed.at)
      if (at === null) return
      const targetKeyStr = nonEmptyStringOf(parsed.targetKey)
      const agentName = nonEmptyStringOf(parsed.agent)
      let run = null
      if (targetKeyStr !== null) {
        if (targetKeyStr.startsWith('s:')) {
          const sessionId = targetKeyStr.slice(2)
          for (const candidate of runs.values()) {
            if (candidate.childSessionId === sessionId || candidate.agentId === sessionId) { run = candidate; break }
          }
        } else if (targetKeyStr.startsWith('n:')) {
          const name = targetKeyStr.slice(2)
          for (const candidate of runs.values()) {
            if (candidate.name === name || candidate.agentId === name) { run = candidate; break }
          }
        }
      }
      if (run === null && agentName !== null) {
        for (const candidate of runs.values()) {
          if (candidate.name === agentName || candidate.agentId === agentName) { run = candidate; break }
        }
      }
      if (run === null) return // 无落点的中断行（start 缺失 / 名字对不上）→ 无法归属，忽略
      run.interruptAt = at
      run.interruptReason = nonEmptyStringOf(parsed.reason)
    }
  }

  /**
   * 把磁盘台账水合进内存（A-05：按 (mtimeMs, size) 增量，文件没变则零 syscall）。
   *
   * 重放是幂等的：applyLedgerEvent 对同 runId 的 start 取更早 createdAt、end 取更晚
   * endedAt，且本进程自己写入的行早已在内存表里（重放结果不变）——所以「文件变了就
   * 全量重读重放」既正确又简单，不需要维护文件偏移。
   *
   * 脏行防御同上（逐行独立 JSON.parse，坏行跳过）；文件不存在 / 读失败 → 内存从现有表
   * 开始（已含本进程写入），并记下 miss 签名避免每事件重试读。
   *
   * @param {string} key
   * @param {string} dir
   * @returns {{ mtimeMs: number, size: number }} 本次水合所依据的签名
   */
  function hydrateLedgerFromDisk(key, dir) {
    const target = join(dir, 'ledger.jsonl')
    let stat = null
    try { stat = statSync(target) } catch {
      const miss = { mtimeMs: 0, size: -1, missing: true }
      ledgerDiskHydrated.set(key, miss)
      return miss
    }
    const signature = { mtimeMs: stat.mtimeMs, size: stat.size }
    const seen = ledgerDiskHydrated.get(key)
    if (seen !== undefined && seen.mtimeMs === signature.mtimeMs && seen.size === signature.size) return signature
    ledgerDiskHydrated.set(key, signature)
    try {
      const raw = readFileSync(target, 'utf8')
      let runs = ledgerRunsBySession.get(key)
      if (runs === undefined) { runs = new Map(); ledgerRunsBySession.set(key, runs) }
      for (const line of raw.split('\n')) {
        const trimmed = line.trim()
        if (trimmed === '') continue
        let parsed
        try { parsed = JSON.parse(trimmed) } catch { continue }
        applyLedgerEvent(runs, parsed)
      }
    } catch { /* 文件不存在 / 读失败 → 内存从现有表开始（已含本进程写入） */ }
    return signature
  }

  /**
   * 登记一次派发开始（既有 subagent/start 监听器内调用；磁盘失败静默）。
   * @param {string} key sessionKey
   * @param {object} info 宿主 runInfo
   * @param {number} at 事件时刻
   * @param {object} [warn] { ctx } —— 提供时磁盘自愈/失败各告警一次（A-03）
   */
  function ledgerRecordStart(key, info, at, warn) {
    if (typeof key !== 'string' || key === '') return
    const row = ledgerRowOfRunInfo(info)
    if (row === null) return
    row.createdAt = finiteNumberOf(at)
    if (row.createdAt === null) return
    // 档位记账（可选字段）：从 tier-state 读当前轮确认档位；无确认 / 过期 / 通道不可用
    // → null，落盘行**键级缺席**（与旧格式完全同形，向后兼容）。
    const tierFact = readTierFactOf(key)
    row.tier = tierFact?.tier ?? null
    row.model = tierFact?.model ?? null
    let runs = ledgerRunsBySession.get(key)
    if (runs === undefined) { runs = new Map(); ledgerRunsBySession.set(key, runs) }
    const existing = runs.get(row.runId)
    if (existing !== undefined && existing.createdAt !== null && existing.createdAt <= row.createdAt) return
    runs.set(row.runId, row)
    const dir = sessionDirOf(key)
    if (dir !== null) {
      appendJsonLine(dir, 'ledger.jsonl', {
        kind: 'start', agentId: row.agentId, runId: row.runId, name: row.name,
        mode: row.mode, provider: row.provider, createdAt: row.createdAt, sessionKey: key,
        // 档位记账（新增字段，不改既有字段）：tier/model —— JSON.stringify 丢 undefined，
        // 这里恒为 string|null，无档位时键存在值为 null（读取侧缺失与 null 同口径）。
        tier: row.tier, model: row.model,
      }, warn)
    }
    invalidateLedgerSnapshot(key)
  }

  /**
   * 登记一次派发结束（既有 subagent/end 监听器内调用；磁盘失败静默）。
   * @param {string} key sessionKey
   * @param {object} info 宿主 runInfo
   * @param {number} at 事件时刻
   * @param {object} [warn] { ctx } —— 提供时磁盘自愈/失败各告警一次（A-03）
   */
  function ledgerRecordEnd(key, info, at, warn) {
    if (typeof key !== 'string' || key === '') return
    const agentId = nonEmptyStringOf(info?.id)
    const runId = nonEmptyStringOf(info?.runId) ?? agentId
    const endedAt = finiteNumberOf(at)
    if (runId === null || endedAt === null) return
    const runs = ledgerRunsBySession.get(key)
    const existing = runs === undefined ? undefined : runs.get(runId)
    if (existing !== undefined) {
      if (existing.endedAt !== null && existing.endedAt <= endedAt) return
      existing.endedAt = endedAt
      existing.stopReason = nonEmptyStringOf(info?.stopReason)
    }
    const dir = sessionDirOf(key)
    if (dir !== null) {
      appendJsonLine(dir, 'ledger.jsonl', {
        kind: 'end', agentId, runId, endedAt,
        stopReason: nonEmptyStringOf(info?.stopReason), sessionKey: key,
      }, warn)
    }
    invalidateLedgerSnapshot(key)
  }

  /**
   * 登记一次「子代理报错」（v13 新增；agent/error 监听器内调用；失败静默）。
   *
   * 宿主 agent/error 只证明「该子代理某 step/turn 报错」，不证明 run 收场 —— 所以这里
   * 只追加一条 kind:'error' 行（读侧记 errorAt / stopReason='error'，**不动 endedAt**）。
   * message 截断 200 字符：报错文本可能极长（含堆栈），台账行是事实索引不是全文归档。
   * @param {string} key sessionKey（发起方会话，来自 childRunBySession 反查）
   * @param {{runId: string|null, agentId: string}} ids run 定位信息（agentId 作 runId 缺失兜底同 start/end）
   * @param {number} at 事件时刻
   * @param {unknown} error 宿主 payload 的 error 字段（Error / 字符串 / 对象，取 message 兜底 String()）
   * @param {object} [warn] { ctx } —— 磁盘自愈/失败各告警一次（A-03 同款）
   */
  function ledgerRecordError(key, ids, at, error, warn) {
    try {
      if (typeof key !== 'string' || key === '') return
      const runId = nonEmptyStringOf(ids?.runId) ?? nonEmptyStringOf(ids?.agentId)
      const agentId = nonEmptyStringOf(ids?.agentId)
      const atNum = finiteNumberOf(at)
      if (runId === null || agentId === null || atNum === null) return
      // message 规整：优先 Error.message / 对象 message（非空字符串），否则 String(error) 兜底；
      // 截断 200 字符（含堆栈的完整报错不该撑爆台账行）。取文本失败 → null（行照写，message 缺席）。
      let message = null
      const rawMessage = typeof error === 'string' && error !== '' ? error
        : (error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== '')
          ? error.message
          : null
      if (rawMessage !== null) message = rawMessage
      else {
        try { message = String(error) } catch { message = null }
      }
      if (typeof message === 'string' && message.length > 200) message = message.slice(0, 200)
      const dir = sessionDirOf(key)
      if (dir !== null) {
        appendJsonLine(dir, 'ledger.jsonl', {
          kind: 'error', agentId, runId, at: atNum,
          // message 与 stopReason 同款：非空字符串；取不到 → null（键存在，值 null）
          message: nonEmptyStringOf(message), sessionKey: key,
        }, warn)
      }
      invalidateLedgerSnapshot(key)
    } catch { /* 记账失败绝不影响 agent/error 主流程（宿主自己的错误通道） */ }
  }

  /** 台账快照缓存失效（新事实落盘 / 纪元变化时调用）。 */
  function invalidateLedgerSnapshot(key) {
    ledgerSnapshotCache.delete(key)
    ledgerSnapshotSignature.delete(key)
  }

  /** 两文件的组合磁盘签名（用于判定快照是否过期）；文件缺失记 null。 */
  function ledgerDiskSignatureOf(dir) {
    const sigOf = (name) => {
      try {
        const stat = statSync(join(dir, name))
        return stat.mtimeMs + ':' + stat.size
      } catch { return '-' }
    }
    return sigOf('ledger.jsonl') + '|' + sigOf('epochs.jsonl')
  }

  /**
   * 读某会话的台账快照（投影 view 用）：{ epoch, agents } 或 null（无任何事实）。
   * 引用稳定：无新事实时两次读取返回同一冻结对象（V11 R1 契约同款）；
   * agents 行形状与 catalog 行同构：{ id, name, mode, createdAt, endedAt, status }。
   *
   * ── A-05：缓存命中前先验磁盘签名（节流）──
   * 旧实现命中即返回，签名概念都不存在 → 外部追加（双实例 / 热重载旧实例仍在跑 / 运维
   * 脚本补台账）在本进程水合之后永远不可见，面板与磁盘事实长期分叉（R1 P2-1、R3 C5）。
   * 现在：缓存项与 (ledger.jsonl, epochs.jsonl) 的 (mtimeMs,size) 组合签名绑定 ——
   *   · 签名不变 → 返回**同一个**冻结引用（引用稳定契约不破，宿主 Object.is 抑制重复发布）；
   *   · 签名变了 → 重新水合 + 重建快照（新引用，正确触发一次投影发布）。
   *
   * 为什么必须节流：view 由宿主投影折叠器**每事件**调用一次，逐次 stat 会把「一次性水合」
   * 的成本税原样搬到这条热路径上（等于用 A-05 的修法制造另一个 A-05）。所以每个 key 最多
   * 每 `diskRevalidateMs` 复验一次（默认 250ms），窗口内直接返回缓存引用 —— 事件风暴下
   * syscall 数与事件数**解耦**。`diskRevalidateMs: 0` 关闭节流（测试用；语义级断言需要
   * 「追加后立刻可见」）。
   */
  function readLedgerSnapshotByKey(key) {
    if (typeof key !== 'string' || key === '') return null
    const dir = sessionDirOf(key)
    if (dir === null) {
      // 落盘禁用（测试未重定向 / A-09 非法根 / A-11 非法 key）：只有内存事实。
      const cached = ledgerSnapshotCache.get(key)
      if (cached !== undefined) return cached
      return buildLedgerSnapshot(key)
    }
    const cached = ledgerSnapshotCache.get(key)
    if (cached !== undefined && !revalidationDue(ledgerRevalidatedAt, key)) return cached
    ledgerRevalidatedAt.set(key, Date.now())
    const signature = ledgerDiskSignatureOf(dir)
    if (cached !== undefined && ledgerSnapshotSignature.get(key) === signature) return cached
    hydrateLedgerFromDisk(key, dir)
    // 水合后再取一次签名：读盘期间文件可能又被追加（本进程自己的写入也在此列）。
    const after = ledgerDiskSignatureOf(dir)
    const snapshot = buildLedgerSnapshot(key)
    ledgerSnapshotCache.set(key, snapshot)
    ledgerSnapshotSignature.set(key, after)
    return snapshot
  }

  /**
   * 本 key 是否到了可以复验磁盘的时机（A-05 节流）。
   *
   * 用**真实时间**而不是注入的 gate 时钟：闸时钟在测试里常被冻住（`now: () => 1000`），
   * 拿它做节流会让「外部追加可见」永远测不出来。需要确定性时用 diskRevalidateMs: 0。
   * @param {Map<string, number>} map 该层自己的「上次复验时刻」表
   * @param {string} key
   * @returns {boolean}
   */
  function revalidationDue(map, key) {
    if (!(diskRevalidateMs > 0)) return true
    const last = map.get(key)
    if (last === undefined) return true
    return Date.now() - last >= diskRevalidateMs
  }

  /**
   * 由内存台账 + 磁盘纪元组装冻结快照；无任何事实 → null。
   * @param {string} key
   * @returns {object|null}
   */
  function buildLedgerSnapshot(key) {
    const runs = ledgerRunsBySession.get(key)
    let agents = null
    if (runs !== undefined && runs.size > 0) {
      const rows = []
      for (const run of runs.values()) {
        rows.push({
          id: run.agentId,
          name: run.name,
          mode: run.mode ?? 'unknown',
          // 档位附加字段（第二波）：null 缺席（不挂键），有确认档位才带真值。
          // 既有形状关键字段（id/name/mode/createdAt/endedAt/status）一个不改。
          ...(run.tier === null ? {} : { tier: run.tier }),
          ...(run.model === null ? {} : { model: run.model }),
          // v13：报错附加字段——errorAt null 缺席（不挂键，旧格式行快照形状逐字不变），
          // 有报错事实才带（errorMessage 不出快照：行内展示由客户端状态映射，不透传长文本）。
          ...(run.errorAt === null ? {} : { errorAt: run.errorAt }),
          // 【变更 2026-11-28 启动恢复检查】收场判词（end 行 stopReason）与中断事实按同一条
          // 「null 不挂键」纪律透出：stopReason 有值（end 行写入）才挂键，interruptAt 有
          // 中断记账才挂键——旧格式行快照形状逐字不变；客户端据此区分「已结束」与
          // 「手动中止 / 意外中止」。
          ...(run.stopReason === null ? {} : { stopReason: run.stopReason }),
          ...(run.interruptAt === null ? {} : { interruptAt: run.interruptAt }),
          createdAt: run.createdAt,
          endedAt: run.endedAt,
          // v13：status——未收场（endedAt===null）但有报错事实 → 'error'（面板显示确切
          // 「报错」而非「疑似中断」）；无报错照旧 'running'。收场分支不变（stopReason
          // 已被 error 行置 'error'，end 后的报错行同样显式映射，旧行为等价保留）。
          status: run.endedAt === null
            ? (run.errorAt !== null ? 'error' : 'running')
            : (run.stopReason === 'completed' ? 'completed' : run.stopReason === 'error' ? 'error' : 'ended'),
        })
      }
      rows.sort((a, b) => a.createdAt - b.createdAt)
      agents = Object.freeze(rows)
    }
    const epoch = readConfirmationEpochFromDisk(key) ?? null
    if (agents === null && epoch === null) return null
    return Object.freeze({ epoch, agents })
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V-INT 打断阀门（批次 2 / B2-1，2026-11-26）：中断标志投影 + 执行代对账 + 中断记账
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * 中断标志投影：Map<targetKey, { requested, at, reason, epochSeq, agent, targetKey }>。
   *
   * ── 为什么需要（根因实证 00:31）────────────────────────────────
   * send_message 的投递模型是 inbox → **下一个 step 边界**注入：子代理正在长 step 连击
   * （run_code / 长探针）时，停止消息延迟 1-2 分钟且无法中断正在执行的工具调用
   * （实测叫停 w-batch-verify 135 秒）。宿主传输层掐 SSE 流的做法（见
   * 记录体系研究 §一 / §七-2）——DSH 插件层没有这个
   * 原语，硬掐做不了。可抄的只有两条：①执行代对账（停止意图带期望执行代，不符则拒绝，
   * 防「停止意图过期、误杀新任务」的乐观并发控制）；②优雅停机只能靠派发约定。
   *
   * 本投影就是 ② 的载体：**标志**（不是消息）在工具层被读到 → 下一次工具分派的结果上
   * 直接带「lead 已请求停止」提示，子代理秒级可见，不等 step 边界。
   * 这是插件层能做的最近似「掐流」：截断**下一次**工具调用的语义面，而不是当前流。
   *
   * ── targetKey 的两种形态（为什么不能只用名字）──────────────────
   *   「s:<childSessionId>」 写入时已解析出目标会话（send_interrupt 经
   *                         ctx.subagents.resolveName，或 subagent/start 的 name→id 表）
   *   「n:<agentName>」      解析不到会话时的名字兜底（读取侧靠 subagent/start 建立的
   *                         sessionId→name 反查表匹配）
   * 读取侧（子代理自己的工具分派）手里只有自己的 agent/session，**拿不到自己的名字**，
   * 所以纯名字键在读取侧无法命中——两张反查表（名字↔会话）是让两种键都能对上的唯一办法。
   *
   * ── 执行代（epochSeq）为什么取「轮次代数」而不是 confirmationEpochs.seq ──
   * 设计文档写「epochSeq 即执行代：写入时取当前确认纪元 seq」。落地时取的是 gate 既有的
   * **轮次代数** currentGen(sessionKey)（turn/start 自增，turnGenBySession），原因有二：
   *   ① 子代理会话几乎不会有确认纪元 —— confirmationEpochs 只由主会话的
   *      suggest_concurrency（markConcurrencyConfirmed / recordDecisionEpoch）写入，
   *      拿它给子代理做对账等于恒 undefined，永远无法对账（对账形同虚设）；
   *   ② 设计要防的语义是「子代理在标志写入后**换轮**（新确认 / 新任务）→ 旧标志自动失效」，
   *      而「换轮」在 gate 里的唯一既有真相源就是 turn/start 自增的轮次代数。
   * 写入侧与读取侧取同一个函数，即使宿主不给子代理会话 emit turn/start（两侧恒 0）也
   * 保持自洽——那时执行代退化为 TTL 单保险（fail-open，方向与全模块一致）。
   *
   * ── 双保险 ──
   *   ① 执行代不符 → 视为陈旧标志，**忽略并删除**（绝不误伤新一轮）；
   *   ② TTL 10 分钟：读取时判过期即失效（防止子代理已换轮但两侧代数都停在 0 的极端情形）。
   *
   * ── 生命周期（与 confirmationEpochs 同款纪律）──
   *   · FIFO 上限 512（防跨会话 / 跨子代理无限增长），最近写入排到末尾；
   *   · 子代理收尾（subagent/end）即自动清该目标全部键；
   *   · resetConcurrencyConfirmation / dispose 整体清空。
   * @type {Map<string, { requested: boolean, at: number, reason: string, epochSeq: number|null, agent: string, targetKey: string }>}
   */
  let interruptFlags = new Map()


  // ── v13：子代理会话 → 所属派发的反查表（agent/error 捕获用）──
  const childRunBySession = new Map()

  /** 登记一条反查（FIFO 上限同款纪律）。 */
  function rememberChildRun(childSessionId, record) {
    if (typeof childSessionId !== 'string' || childSessionId === '') return
    childRunBySession.delete(childSessionId)
    childRunBySession.set(childSessionId, record)
    if (childRunBySession.size > MAX_CHILD_RUN_BY_SESSION) {
      const oldest = childRunBySession.keys().next()
      if (!oldest.done) childRunBySession.delete(oldest.value)
    }
  }
  function childRunOf(childSessionId) { return childRunBySession.get(childSessionId) }
  function forgetChildRun(childSessionId) { childRunBySession.delete(childSessionId) }
  function clearChildRunsForSession(key) {
    for (const [childId, rec] of childRunBySession) {
      if (rec.key === key) childRunBySession.delete(childId)
    }
  }
  function resetChildRuns() { childRunBySession.clear() }

  /** 通用台账行追加（中断记账等非 start/end 事实共用；失败静默）。 */
  function appendLedgerLine(sessionKey, payload) {
    try {
      const dir = sessionDirOf(sessionKey)
      if (dir === null) return false
      appendJsonLine(dir, 'ledger.jsonl', { ...payload, sessionKey }, diskWarnOf())
      invalidateLedgerSnapshot(sessionKey)
      return true
    } catch { return false }
  }

  /** 读某会话的磁盘纪元状态（dir 非法 → null；供 gate-state 的续写读取）。 */
  function getEpochDiskState(key) {
    const dir = sessionDirOf(key)
    if (dir === null) return null
    return epochDiskState(key, dir)
  }

  /** 注入内存纪元读取（gate-state.readConfirmationEpochByKey 的延迟绑定，避免模块环）。 */
  function setMemoryEpochReader(fn) { if (typeof fn === 'function') readMemoryEpoch = fn }

  /** 覆盖快照复验节流（installConcurrencyGate 的 diskRevalidateMs 选项）。 */
  function setDiskRevalidateMs(value) { diskRevalidateMs = value }

  /** 单会话磁盘缓存失效（单会话 reset）。 */
  function clearKeyCaches(key) {
    epochDiskCache.delete(key)
    epochRevalidatedAt.delete(key)
    ledgerRunsBySession.delete(key)
    ledgerDiskHydrated.delete(key)
    ledgerSnapshotCache.delete(key)
    ledgerSnapshotSignature.delete(key)
    ledgerRevalidatedAt.delete(key)
  }

  /** 整体磁盘缓存清理；includeIo=true 时连目录/末字节缓存一并清（dispose 语义）。 */
  function resetAllCaches(includeIo = false) {
    epochDiskCache.clear()
    epochRevalidatedAt.clear()
    sessionDirCache.clear()
    ledgerRunsBySession.clear()
    ledgerDiskHydrated.clear()
    ledgerSnapshotCache.clear()
    ledgerSnapshotSignature.clear()
    ledgerRevalidatedAt.clear()
    if (includeIo) {
      tpDirsCreated.clear()
      jsonlTailChecked.clear()
    }
  }

  /** v13 测试后门用：直接折叠一批台账事件（模块私有 applyLedgerEvent 的透传）。 */
  function foldLedgerEvent(runs, parsed) {
    if (runs instanceof Map) { applyLedgerEvent(runs, parsed); return runs }
    const fresh = new Map()
    applyLedgerEvent(fresh, parsed)
    return fresh
  }

  return {
    ledgerRootOf,
    sessionDirOf,
    diskWarnOf,
    appendJsonLine,
    readConfirmationEpochFromDisk,
    appendEpochLine,
    appendEpochResetTombstone,
    getEpochDiskState,
    ledgerRecordStart,
    ledgerRecordEnd,
    ledgerRecordError,
    readLedgerSnapshotByKey,
    invalidateLedgerSnapshot,
    appendLedgerLine,
    setMemoryEpochReader,
    setDiskRevalidateMs,
    clearKeyCaches,
    resetAllCaches,
    rememberChildRun,
    childRunOf,
    forgetChildRun,
    clearChildRunsForSession,
    resetChildRuns,
    foldLedgerEvent,
  }
}

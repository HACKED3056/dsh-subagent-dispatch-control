/**
 * dsh-team-preflight 逻辑自测（零依赖，不启动 DSH）。
 * 用真实会话数据 + 构造的假 ctx 验证：路由解析、投影读取、报告生成、降级行为。
 * 运行：node test.mjs
 *
 * W7-006（结构性拆分）：本文件只是**入口聚合器** —— 原 1 万行 main() 已按物理顺序拆到
 * test/test-main-1..4.mjs（每段函数 ≤ 400 行，只搬不改：断言文本/顺序/数量不变）；
 * 共享 fakeCtx / 断言器 / 语料在 test/support.mjs。断言总数与输出行序与原入口一致。
 */
import { checker, getCurrentSection } from './test/support.mjs'
import { run as runMain1 } from './test/test-main-1.mjs'
import { run as runMain2 } from './test/test-main-2.mjs'
import { run as runMain3 } from './test/test-main-3.mjs'
import { run as runMain4 } from './test/test-main-4.mjs'

async function main() {
  await runMain1()
  await runMain2()
  await runMain3()
  await runMain4()
  const pass = checker.pass
  const fail = checker.fail
  console.log(`\n=== 结果: ${pass} 通过, ${fail} 失败 ===\n`)
  if (fail > 0) process.exitCode = 1
}

main().catch((error) => {
  // W7-006 定位缓解：报出最后进入的区块，避免只剩「自测异常」四个字。
  console.error('自测异常（最后进入的区块：' + getCurrentSection() + '）:', error)
  process.exitCode = 1
})

#!/usr/bin/env node
/**
 * 修复既有坏数据：清掉名册里「派生显示名」形状的垃圾条目。
 *
 * 病灶：dsh_bus_register（以及早期版本的写入路径）不校验名字，
 * 侧边栏派生显示名（"# session-784653d9... (1)" / "11-08 15:49 · e9f8dca"）
 * 被原样写进 .dsh-bus/names.json。这些名字设计上不可寻址，
 * 留在名册里 = 通讯录出现永远发不出去的名字，还可能撞出歧义。
 *
 * v0.5.2 起写入闸门（src/registry/names.ts 的 assertRegisterableName）已拦住新垃圾；
 * 本脚本清掉历史遗留。判定规则与写入闸门保持一致（# 前缀 / 「日期时间 · id 尾段」）。
 *
 * 用法：
 *   node scripts/repair-garbage-names.mjs <项目根> [更多项目根...]
 *   node scripts/repair-garbage-names.mjs            # 缺省：当前目录
 *
 * 行为：
 *   · 原名册先备份为 names.json.bak-garbage-<时间戳>，再原子替换；
 *   · 只删名字非法的条目，会话 id 键与其它字段不动；
 *   · 幂等：干净的名册跑一遍什么都不改。
 */
import { readFile, writeFile, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** 与 src/registry/names.ts 的 isDerivedDisplayName 保持一致。 */
function isDerivedDisplayName(name) {
  const s = String(name ?? '').trim()
  if (s === '') return false
  if (s.startsWith('#')) return true
  if (/^\d{2}-\d{2} \d{2}:\d{2} · [0-9a-f]{6,8}$/.test(s)) return true
  return false
}

async function repairProject(projectRoot) {
  const file = join(projectRoot, '.dsh-bus', 'names.json')
  if (!existsSync(file)) {
    console.log(`跳过 ${projectRoot}：没有 .dsh-bus/names.json`)
    return { removed: 0 }
  }
  const raw = await readFile(file, 'utf8')
  if (raw.trim() === '') {
    console.log(`跳过 ${projectRoot}：名册是空文件`)
    return { removed: 0 }
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    console.log(`⚠️  ${projectRoot}：names.json 损坏（JSON 解析失败），不动它，人工处理`)
    return { removed: 0 }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    console.log(`⚠️  ${projectRoot}：names.json 顶层不是对象，不动它，人工处理`)
    return { removed: 0 }
  }
  const garbage = []
  for (const [sessionId, entry] of Object.entries(parsed)) {
    if (entry === null || typeof entry !== 'object') continue
    if (typeof entry.name === 'string' && isDerivedDisplayName(entry.name)) {
      garbage.push({ sessionId, name: entry.name })
    }
  }
  if (garbage.length === 0) {
    console.log(`干净 ${projectRoot}：没有派生显示名条目`)
    return { removed: 0 }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const backup = `${file}.bak-garbage-${stamp}`
  await writeFile(backup, raw, 'utf8')
  for (const item of garbage) delete parsed[item.sessionId]
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify(parsed, null, 2) + '\n', 'utf8')
  await rename(temporary, file)
  for (const item of garbage) {
    console.log(`  清除 ${item.sessionId} -> ${item.name}`)
  }
  console.log(`修复 ${projectRoot}：清除 ${garbage.length} 条垃圾名字，备份 ${backup}`)
  return { removed: garbage.length }
}

const roots = process.argv.slice(2).filter(Boolean)
const targets = roots.length > 0 ? roots : [process.cwd()]
let total = 0
for (const root of targets) {
  try {
    total += (await repairProject(root)).removed
  } catch (error) {
    console.log(`⚠️  ${root}：修复失败：${error instanceof Error ? error.message : String(error)}`)
  }
}
console.log(`共清除 ${total} 条派生显示名条目`)

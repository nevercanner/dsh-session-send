import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isDerivedDisplayName,
  assertRegisterableName,
  NameValidationError,
  writeName,
  readNames,
} from '../src/registry/names.ts'

test('isDerivedDisplayName：侧边栏「未报名」标记前缀（# 开头）一律算派生名', () => {
  assert.equal(isDerivedDisplayName('# session-784653d9-2d1d-4c3b-b1af-7e966b (1)'), true)
  assert.equal(isDerivedDisplayName('# # session-784653d9-2d1d-4c3b-b1af-7e96 (1)'), true)
  assert.equal(isDerivedDisplayName('# 跑章选手'), true)
  assert.equal(isDerivedDisplayName('  # session-x'), true) // trim 后仍是 #
})

test('isDerivedDisplayName：「日期时间 · id 尾段」形状算派生名', () => {
  assert.equal(isDerivedDisplayName('11-08 15:49 · e9f8dca'), true)
  assert.equal(isDerivedDisplayName('12-18 01:58 · 4386c7c6'), true)
})

test('isDerivedDisplayName：真名字一律放行', () => {
  assert.equal(isDerivedDisplayName('管线维护'), false)
  assert.equal(isDerivedDisplayName('跑章选手'), false)
  assert.equal(isDerivedDisplayName('✨ 功能｜dsh-tool-toggle 预测式预热与 schema 增量缓存'), false)
  assert.equal(isDerivedDisplayName('11-08'), false) // 只有日期没有「· id」不是派生名
  assert.equal(isDerivedDisplayName(''), false)
  assert.equal(isDerivedDisplayName('   '), false)
})

test('assertRegisterableName：派生显示名抛 NameValidationError（code=E_INVALID_NAME）', () => {
  assert.throws(
    () => assertRegisterableName('# session-784653d9-2d1d-4c3b-b1af-7e966b (1)'),
    (error) => {
      assert.ok(error instanceof NameValidationError)
      assert.equal(error.code, 'E_INVALID_NAME')
      assert.match(error.message, /不可寻址/)
      return true
    },
  )
  assert.throws(() => assertRegisterableName('11-08 15:49 · e9f8dca'), NameValidationError)
  assert.throws(() => assertRegisterableName('  # session-x'), NameValidationError)
})

test('assertRegisterableName：空串（清除登记）与真名字放行', () => {
  assert.doesNotThrow(() => assertRegisterableName(''))
  assert.doesNotThrow(() => assertRegisterableName('   '))
  assert.doesNotThrow(() => assertRegisterableName('管线维护'))
  assert.doesNotThrow(() => assertRegisterableName('✨ 功能｜dsh-tool-toggle 预测式预热与 schema 增量缓存'))
})

test('writeName：派生显示名写入被拒，名册不受影响（真实事故回归）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-bus-name-validate-'))
  try {
    await writeName(dir, 'session-a', '真名')
    await assert.rejects(
      () => writeName(dir, 'session-b', '# session-784653d9-2d1d-4c3b-b1af-7e966b (1)'),
      (error) => {
        assert.ok(error instanceof NameValidationError)
        assert.equal(error.code, 'E_INVALID_NAME')
        return true
      },
    )
    // 拒绝之后：名册里只有先前那条，没有垃圾条目
    const names = await readNames(dir)
    assert.deepEqual(Object.keys(names), ['session-a'])
    assert.equal(names['session-a']?.name, '真名')

    // 清除路径仍然可用（空串 = 清除）
    await writeName(dir, 'session-a', '')
    const after = await readNames(dir)
    assert.equal(after['session-a'], undefined)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

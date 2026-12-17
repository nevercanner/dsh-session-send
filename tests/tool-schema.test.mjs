/**
 * DSH 0.3.x 回归：工具参数必须以标准 JSON Schema 发给模型。
 * 事故：旧 author shorthand 被原样暴露，模型看不到 object/required，转而猜测
 * message/content/payload 等键，工具收到 args.text 为空，表现为「参数被吞」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerBusTools, normalizeParameters, messageBodyOf } from '../src/api/tools.ts'

test('normalizeParameters：shorthand → 标准 JSON Schema（幂等）', () => {
  const schema = normalizeParameters({
    to: { type: 'string', required: true, description: 'recipient' },
    text: { type: 'string', required: true, description: 'body' },
    silent: { type: 'boolean', description: 'quiet' },
  })
  assert.equal(schema.type, 'object')
  assert.deepEqual(schema.required, ['to', 'text'])
  assert.equal(schema.properties.to.type, 'string')
  assert.equal(schema.properties.to.required, undefined, 'required 不应留在属性节点里')
  assert.equal(schema.properties.silent.type, 'boolean')
  assert.equal(normalizeParameters(schema), schema, '已是标准 schema 时原样返回')
})

test('registerBusTools：所有注册工具的 parameters 都是标准 object schema', () => {
  const registered = new Map()
  registerBusTools({
    bus: {},
    tools: { register(definition) { registered.set(definition.name, definition); return () => registered.delete(definition.name) } },
  })
  assert.ok(registered.has('dsh_bus_send'))
  assert.ok(registered.has('dsh_bus_reply'))
  for (const [name, definition] of registered) {
    assert.equal(definition.parameters.type, 'object', name + ' 缺 type:object')
    assert.equal(typeof definition.parameters.properties, 'object', name + ' 缺 properties')
  }
  assert.deepEqual(registered.get('dsh_bus_send').parameters.required, ['to', 'text'])
  assert.deepEqual(registered.get('dsh_bus_reply').parameters.required, ['replyTo', 'text'])
})

test('dsh_bus_send：兼容 message/content/payload 别名，正文不再丢', async () => {
  const calls = []
  let sendTool
  registerBusTools({
    bus: { send: async (request) => { calls.push(request); return { ok: true, messages: [], deliveries: [] } } },
    tools: { register(definition) { if (definition.name === 'dsh_bus_send') sendTool = definition; return () => {} } },
  })
  const exec = { agent: { id: 's-caller' } }
  await sendTool.execute({ to: 's-target', message: 'hello alias' }, exec)
  await sendTool.execute({ to: 's-target', content: 'hello content' }, exec)
  await sendTool.execute({ to: 's-target', payload: { text: 'hello payload' } }, exec)
  await sendTool.execute({ to: 's-target', text: 'hello text' }, exec)
  assert.deepEqual(calls.map((c) => c.payload.text), ['hello alias', 'hello content', 'hello payload', 'hello text'])
  assert.ok(calls.every((c) => c.to === 's-target' && c.from === 's-caller'))
})

test('messageBodyOf：优先 text，空串继续尝试别名，没有则空', () => {
  assert.equal(messageBodyOf({ text: 't', message: 'm' }), 't')
  assert.equal(messageBodyOf({ text: '', message: 'm' }), 'm')
  assert.equal(messageBodyOf({ payload: { content: 'p' } }), 'p')
  assert.equal(messageBodyOf({}), '')
})

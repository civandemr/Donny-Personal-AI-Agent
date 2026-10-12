import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RequestRegistry } from '../src/main/assistant/requestRegistry'

test('starting a new request supersedes and aborts the old one', () => {
  const registry = new RequestRegistry()
  const first = registry.begin(1)
  assert.equal(first.isCurrent(), true)

  const second = registry.begin(1)
  assert.equal(first.controller.signal.aborted, true)
  assert.equal(first.isCurrent(), false)
  assert.equal(second.isCurrent(), true)
})

test('a finishing old request never deletes a newer controller', () => {
  const registry = new RequestRegistry()
  const first = registry.begin(1)
  const second = registry.begin(1)

  registry.finish(1, first.controller)
  assert.equal(registry.isActive(1, second.controller), true, 'newer request must remain active')
  assert.equal(second.isCurrent(), true)
})

test('finishing only removes the matching controller', () => {
  const registry = new RequestRegistry()
  const request = registry.begin(1)
  registry.finish(1, request.controller)
  assert.equal(registry.isActive(1, request.controller), false)
  assert.equal(request.isCurrent(), false)
})

test('cancel aborts the current request and is safe when idle', () => {
  const registry = new RequestRegistry()
  const request = registry.begin(1)
  registry.cancel(1)
  assert.equal(request.controller.signal.aborted, true)
  assert.equal(request.isCurrent(), false)
  assert.doesNotThrow(() => registry.cancel(1))
})

test('late events from a superseded request are ignored', () => {
  const registry = new RequestRegistry()
  const emitted: string[] = []
  const guard = (request: ReturnType<RequestRegistry['begin']>, tag: string): void => {
    if (request.isCurrent()) emitted.push(tag)
  }

  const first = registry.begin(1)
  const second = registry.begin(1)
  guard(first, 'first-delta')
  guard(second, 'second-delta')
  assert.deepEqual(emitted, ['second-delta'])
})

test('clearing a conversation cancels its request without affecting others', () => {
  const registry = new RequestRegistry()
  const a = registry.begin(1)
  const b = registry.begin(2)
  registry.cancel(1)
  assert.equal(a.controller.signal.aborted, true)
  assert.equal(b.controller.signal.aborted, false)
  assert.equal(b.isCurrent(), true)
})

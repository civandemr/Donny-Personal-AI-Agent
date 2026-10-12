import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isAllowedNavigation,
  isTrustedIpcSender,
  resolveExternalOpen
} from '../src/main/navigation'

test('resolveExternalOpen allows legitimate https links', () => {
  assert.equal(resolveExternalOpen('https://github.com/'), 'https://github.com/')
  assert.equal(
    resolveExternalOpen('https://www.brightspace.com/d2l/home'),
    'https://www.brightspace.com/d2l/home'
  )
  assert.equal(
    resolveExternalOpen('https://learn.example.edu/d2l/le/content/1'),
    'https://learn.example.edu/d2l/le/content/1'
  )
})

test('resolveExternalOpen rejects dangerous schemes and hosts', () => {
  const rejected = [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'file:///etc/passwd',
    'file:///Users/civan/Library/Application Support/Donny/donny.db',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'http://example.com/',
    'https://localhost/admin',
    'https://127.0.0.1/',
    'https://10.0.0.5/',
    'https://192.168.1.1/',
    'https://user:pass@github.com/',
    'https://evil.local/',
    'moz-extension://abc/',
    '',
    'not a url'
  ]
  for (const url of rejected) {
    assert.equal(resolveExternalOpen(url), null, `should reject: ${url}`)
  }
})

test('isAllowedNavigation permits the dev server origin only', () => {
  const ctx = { devServerUrl: 'http://localhost:5173', rendererFileUrl: undefined }
  assert.equal(isAllowedNavigation('http://localhost:5173/', ctx), true)
  assert.equal(isAllowedNavigation('http://localhost:5173/index.html', ctx), true)
  assert.equal(isAllowedNavigation('https://evil.example.com/', ctx), false)
  assert.equal(isAllowedNavigation('http://localhost:6006/', ctx), false)
  assert.equal(isAllowedNavigation('javascript:alert(1)', ctx), false)
  assert.equal(isAllowedNavigation('', ctx), false)
})

test('isAllowedNavigation permits only the bundled renderer file', () => {
  const ctx = { rendererFileUrl: 'file:///app/out/renderer/index.html' }
  assert.equal(isAllowedNavigation('file:///app/out/renderer/index.html', ctx), true)
  assert.equal(isAllowedNavigation('file:///app/out/renderer/index.html#/settings', ctx), true)
  assert.equal(isAllowedNavigation('file:///etc/passwd', ctx), false)
  assert.equal(isAllowedNavigation('file:///app/out/renderer/other.html', ctx), false)
  assert.equal(isAllowedNavigation('https://evil.example.com/', ctx), false)
})

test('isAllowedNavigation denies everything without a renderer context', () => {
  assert.equal(isAllowedNavigation('https://github.com/'), false)
  assert.equal(isAllowedNavigation('file:///app/out/renderer/index.html'), false)
})

test('isTrustedIpcSender accepts only the app main frame from an allowed origin', () => {
  const devCtx = { devServerUrl: 'http://localhost:5173' }
  assert.equal(
    isTrustedIpcSender(
      { senderIsMainWindow: true, hasFrame: true, isMainFrame: true, frameUrl: 'http://localhost:5173/' },
      devCtx
    ),
    true
  )

  const fileCtx = { rendererFileUrl: 'file:///app/out/renderer/index.html' }
  assert.equal(
    isTrustedIpcSender(
      {
        senderIsMainWindow: true,
        hasFrame: true,
        isMainFrame: true,
        frameUrl: 'file:///app/out/renderer/index.html'
      },
      fileCtx
    ),
    true
  )
})

test('isTrustedIpcSender fails closed for missing, detached, subframe or foreign senders', () => {
  const ctx = { devServerUrl: 'http://localhost:5173' }
  const base = { senderIsMainWindow: true, hasFrame: true, isMainFrame: true, frameUrl: 'http://localhost:5173/' }

  assert.equal(isTrustedIpcSender({ ...base, hasFrame: false, frameUrl: null }, ctx), false)
  assert.equal(isTrustedIpcSender({ ...base, frameUrl: null }, ctx), false)
  assert.equal(isTrustedIpcSender({ ...base, frameUrl: '' }, ctx), false)
  assert.equal(isTrustedIpcSender({ ...base, isMainFrame: false }, ctx), false)
  assert.equal(isTrustedIpcSender({ ...base, senderIsMainWindow: false }, ctx), false)
  assert.equal(isTrustedIpcSender({ ...base, frameUrl: 'https://evil.example.com/' }, ctx), false)
  assert.equal(isTrustedIpcSender({ ...base, frameUrl: 'javascript:alert(1)' }, ctx), false)
})

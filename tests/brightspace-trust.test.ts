import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateOpenUrl } from '../src/main/integrations/url'

test('exact approved host and its subdomains are trusted', () => {
  const trusted = ['https://mycourses.uni.edu/d2l/home']
  assert.equal(
    validateOpenUrl('https://mycourses.uni.edu/d2l/le/content/1', trusted),
    'https://mycourses.uni.edu/d2l/le/content/1'
  )
  assert.equal(
    validateOpenUrl('https://learn.mycourses.uni.edu/x', trusted),
    'https://learn.mycourses.uni.edu/x'
  )
  assert.equal(validateOpenUrl('https://mycourses.uni.edu/', trusted), 'https://mycourses.uni.edu/')
})

test('institutions sharing a public suffix are NOT trusted peers', () => {
  const trusted = ['https://portal.uni-a.ac.uk/', 'https://portal.example.co.uk/']
  assert.throws(() => validateOpenUrl('https://evil.uni-b.ac.uk/x', trusted), /trusted/i)
  assert.throws(() => validateOpenUrl('https://attacker.co.uk/x', trusted), /trusted/i)
  assert.throws(() => validateOpenUrl('https://ac.uk/', trusted), /trusted/i)
  // The exact configured hosts still work.
  assert.ok(validateOpenUrl('https://portal.uni-a.ac.uk/home', trusted))
  assert.ok(validateOpenUrl('https://portal.example.co.uk/home', trusted))
})

test('built-in Brightspace/D2L domains are trusted, look-alikes are not', () => {
  assert.ok(validateOpenUrl('https://learn.brightspace.com/d2l/home', []))
  assert.ok(validateOpenUrl('https://brightspace.com/', []))
  assert.throws(() => validateOpenUrl('https://evil-brightspace.com/', []), /trusted/i)
  assert.throws(() => validateOpenUrl('https://notbrightspace.com/', []), /trusted/i)
  assert.throws(() => validateOpenUrl('https://brightspace.com.evil.com/', []), /trusted/i)
})

test('homepage fallback works with no feeds configured', () => {
  const trusted = ['https://brightspace.university.edu']
  assert.ok(
    validateOpenUrl('https://brightspace.university.edu/d2l/le/content/9', trusted)
  )
  assert.throws(() => validateOpenUrl('https://other.university.edu/', trusted), /trusted/i)
})

test('only HTTPS links can be opened', () => {
  assert.throws(() => validateOpenUrl('http://mycourses.uni.edu/', ['mycourses.uni.edu']), /HTTPS/i)
  assert.throws(() => validateOpenUrl('javascript:alert(1)', ['mycourses.uni.edu']), /HTTPS|Invalid/i)
})

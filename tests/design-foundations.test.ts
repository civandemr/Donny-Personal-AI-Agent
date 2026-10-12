import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Button, Checkbox, IconButton, SectionHeader, StatusIndicator, Surface } from '../src/renderer/src/components/ui'
import { accentForeground, hexToRgb, lighten } from '../src/renderer/src/lib/color'

// Match the existing render-test harness: esbuild emits classic JSX.
;(globalThis as unknown as { React?: unknown }).React = React

const render = renderToStaticMarkup

test('buttons preserve native form, disabled, and accessible-name attributes', () => {
  const html = render(createElement(Button, { type: 'submit', disabled: true, name: 'save', variant: 'primary' }, 'Save'))
  assert.match(html, /type="submit"/)
  assert.match(html, /disabled=""/)
  assert.match(html, /name="save"/)
  assert.match(html, /text-on-accent/)
  const icon = render(createElement(IconButton, { 'aria-label': 'Close panel', 'aria-pressed': true }, 'x'))
  assert.match(icon, /aria-label="Close panel"/)
  assert.match(icon, /aria-pressed="true"/)
  assert.match(icon, /aria-hidden="true"/)
  assert.match(icon, /type="button"/)
  assert.match(icon, /padding-inline:0/)
})

test('checkbox exposes checked state and supports a contextual accessible name', () => {
  const html = render(createElement(Checkbox, { checked: true, onChange: () => {}, 'aria-label': 'Complete essay', disabled: true }))
  assert.match(html, /role="checkbox"/)
  assert.match(html, /aria-checked="true"/)
  assert.match(html, /aria-label="Complete essay"/)
  assert.match(html, /disabled=""/)
})

test('status communicates with text and only announces when requested', () => {
  const quiet = render(createElement(StatusIndicator, { tone: 'warning', label: 'Waiting for approval' }))
  assert.match(quiet, /Waiting for approval/)
  assert.match(quiet, /aria-hidden="true"/)
  assert.doesNotMatch(quiet, /role="status"/)
  assert.match(render(createElement(StatusIndicator, { label: 'Saved', announce: true })), /role="status"/)
})

test('surfaces forward semantics and containment remains opt-in; headings retain actions and zero counts', () => {
  const base = render(createElement(Surface, { role: 'region', 'aria-label': 'Tasks' }, 'Content'))
  assert.match(base, /role="region"/)
  assert.doesNotMatch(base, /ui-panel-container/)
  assert.match(render(createElement(Surface, { container: true })), /ui-panel-container/)
  const header = render(createElement(SectionHeader, { title: 'Tasks', count: 0, action: createElement(Button, {}, 'Add') }))
  assert.match(header, /<h2[^>]*>Tasks<\/h2>/)
  assert.match(header, />0<\/span>/)
  assert.match(header, />Add<\/button>/)
})

function luminance(channels: number[]): number {
  return channels.reduce((sum, c, i) => {
    const v = c / 255
    return sum + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i]
  }, 0)
}

test('all current accent presets and proposed primary meet 4.5:1 on shared buttons, including hover', () => {
  for (const accent of ['#9a79f2', '#7c8cf8', '#5b8def', '#6bd3c6', '#f0a86a', '#f87171', '#3882f6', '#000', '#fff']) {
    const fg = accentForeground(accent) === '#000000' ? 0 : 1
    const { r, g, b } = hexToRgb(accent)
    const hover = lighten(accent, 0.12).match(/\d+/g)!.map(Number)
    for (const bg of [luminance([r, g, b]), luminance(hover)]) {
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
      assert.ok(ratio >= 4.5, `${accent}: ${ratio}`)
    }
  }
})

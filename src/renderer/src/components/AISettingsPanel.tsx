import { useCallback, useEffect, useState } from 'react'
import type { AIConfigState, AIUsageSummary } from '@shared/types'
import { Button, Dot } from './ui'
import { RefreshIcon } from './Icon'

export function AISettingsPanel() {
  const [config, setConfig] = useState<AIConfigState | null>(null)
  const [usage, setUsage] = useState<AIUsageSummary | null>(null)
  const [keyInput, setKeyInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [test, setTest] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [cfg, usg] = await Promise.all([
      window.donny.ai.getConfig(),
      window.donny.ai.getUsage()
    ])
    setConfig(cfg)
    setUsage(usg)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const patch = useCallback(
    async (p: Partial<AIConfigState>) => {
      setConfig(await window.donny.ai.setConfig(p))
    },
    []
  )

  const saveKey = useCallback(async () => {
    if (!keyInput.trim()) return
    setBusy(true)
    setMessage(null)
    try {
      setConfig(await window.donny.ai.setApiKey(keyInput.trim()))
      setKeyInput('')
      setMessage('API key saved securely in the macOS Keychain')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save key')
    } finally {
      setBusy(false)
    }
  }, [keyInput])

  const removeKey = useCallback(async () => {
    setBusy(true)
    try {
      setConfig(await window.donny.ai.removeApiKey())
      setMessage('API key removed')
    } finally {
      setBusy(false)
    }
  }, [])

  const runTest = useCallback(async () => {
    setBusy(true)
    setTest(null)
    try {
      const res = await window.donny.ai.testConnection()
      setTest(res.message)
    } finally {
      setBusy(false)
    }
  }, [])

  const connected = !!config?.configured

  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">
          AI Provider — DeepSeek
        </h3>
        <span className="inline-flex items-center gap-1.5">
          <Dot color={connected ? '#34d399' : '#64646f'} size={7} />
          <span className="text-[11px] font-medium text-ink-2">
            {connected ? 'Key configured' : 'Not configured'}
          </span>
        </span>
      </div>

      <p className="mb-3 text-[11px] leading-relaxed text-ink-3">
        When AI Chat is enabled, relevant task and course information may be sent to DeepSeek to
        answer your questions. API keys are stored encrypted in the macOS Keychain and are never
        exposed to the app UI. Donny keeps working fully offline when AI is disabled.
      </p>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder={connected ? '•••••••• (replace key)' : 'DeepSeek API key'}
            spellCheck={false}
            className="h-8 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none placeholder:text-ink-3 focus:border-line-strong"
          />
          <Button variant="primary" size="sm" onClick={() => void saveKey()} disabled={busy || !keyInput.trim()}>
            Save
          </Button>
          <Button variant="subtle" size="sm" onClick={() => void runTest()} disabled={busy || !connected}>
            Test
          </Button>
          {connected && (
            <Button variant="danger" size="sm" onClick={() => void removeKey()} disabled={busy}>
              Remove
            </Button>
          )}
        </div>
        {test && <p className="text-[11px] text-ink-2">{test}</p>}
        {message && <p className="text-[11px] text-ink-3">{message}</p>}
      </div>

      <div className="mt-3 space-y-2 border-t border-line pt-3">
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-ink-2">Enable AI features</span>
          <input
            type="checkbox"
            checked={config?.enabled ?? false}
            onChange={(e) => void patch({ enabled: e.target.checked })}
            className="h-4 w-4 accent-[var(--color-accent)]"
          />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-ink-2">
            I consent to sending relevant task/course data to DeepSeek
          </span>
          <input
            type="checkbox"
            checked={config?.consent ?? false}
            onChange={(e) => void patch({ consent: e.target.checked })}
            className="h-4 w-4 accent-[var(--color-accent)]"
          />
        </label>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3">
        <label className="space-y-1">
          <span className="text-[11px] text-ink-3">Model</span>
          <input
            value={config?.model ?? ''}
            onChange={(e) => setConfig((c) => (c ? { ...c, model: e.target.value } : c))}
            onBlur={(e) => void patch({ model: e.target.value })}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-ink-3">Max output tokens</span>
          <input
            type="number"
            value={config?.maxOutputTokens ?? 1024}
            onChange={(e) => void patch({ maxOutputTokens: Number(e.target.value) })}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-ink-3">Monthly budget (USD)</span>
          <input
            type="number"
            step="0.5"
            value={config?.monthlyBudgetUsd ?? 0}
            onChange={(e) => void patch({ monthlyBudgetUsd: Number(e.target.value) })}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-ink-3">$/1M in</span>
            <input
              type="number"
              step="0.01"
              value={config?.priceInPerMTok ?? 0}
              onChange={(e) => void patch({ priceInPerMTok: Number(e.target.value) })}
              className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-ink-3">$/1M out</span>
            <input
              type="number"
              step="0.01"
              value={config?.priceOutPerMTok ?? 0}
              onChange={(e) => void patch({ priceOutPerMTok: Number(e.target.value) })}
              className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
            />
          </label>
        </div>
      </div>

      {usage && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-3 py-2">
          <div className="text-[11px] text-ink-2">
            <span className="tabular">
              {(usage.totalPromptTokens + usage.totalCompletionTokens).toLocaleString()}
            </span>{' '}
            tokens total · est.{' '}
            <span className="tabular">${usage.totalCostUsd.toFixed(4)}</span> · this month{' '}
            <span className="tabular">${usage.monthCostUsd.toFixed(4)}</span>
            {usage.budgetUsd > 0 && (
              <>
                {' '}
                of <span className="tabular">${usage.budgetUsd.toFixed(2)}</span>
              </>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            <RefreshIcon width={12} height={12} />
          </Button>
        </div>
      )}

      {usage?.overBudget && (
        <p className="mt-2 text-[11px] text-[#f87171]">
          Estimated monthly spend has reached your configured budget.
        </p>
      )}
      {usage?.nearBudget && (
        <p className="mt-2 text-[11px] text-[#fbbf24]">
          Estimated monthly spend is approaching your configured budget.
        </p>
      )}
      <p className="mt-2 text-[10px] text-ink-3">
        Costs are local estimates based on your configured prices and may differ from official
        DeepSeek billing.
      </p>
    </section>
  )
}

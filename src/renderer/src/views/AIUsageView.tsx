import { useCallback, useEffect, useRef, useState } from 'react'
import type { AIUsageSummary } from '@shared/types'
import { AIUsageSection } from '../components/AIUsageSection'
import { Button } from '../components/ui'
import '../styles/ai-usage.css'

/** Read-only destination for the existing usage summary. No billing or persistence changes. */
export function AIUsageView() {
  const [usage, setUsage] = useState<AIUsageSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const request = useRef(0)

  const load = useCallback(async () => {
    const current = ++request.current
    setLoading(true)
    setError(false)
    try {
      const summary = await window.donny.ai.getUsage()
      if (current === request.current) setUsage(summary)
    } catch {
      if (current === request.current) setError(true)
    } finally {
      if (current === request.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    return () => { request.current++ }
  }, [load])

  return (
    <div className="ai-usage-page">
      <header className="ai-usage-heading">
        <h2>AI Usage</h2>
        <p>Token consumption and estimated API costs, in one place.</p>
      </header>
      {error && (
        <div className="ai-usage-message" role="alert">
          <p>{usage ? 'Couldn’t refresh usage. Showing the last loaded totals.' : 'Couldn’t load your AI usage.'}</p>
          <Button variant="subtle" onClick={() => void load()} disabled={loading}>Try again</Button>
        </div>
      )}
      {!usage && loading && <p className="ai-usage-message" role="status">Loading usage…</p>}
      {usage && <AIUsageSection usage={usage} onRefresh={() => void load()} refreshing={loading} />}
    </div>
  )
}

/**
 * Budget-guarded provider connection test.
 *
 * Connection tests are billable, so they must obey the same centralized budget
 * policy as chat. The guard and the underlying test are injected so this module
 * stays Electron-free and unit-testable; the real budget guard lives in
 * `usage.assertBudgetAvailable` and the request in `deepseek.testConnection`.
 */
export interface ConnectionTestResult {
  ok: boolean
  message: string
}

export async function runConnectionTest(deps: {
  /** Throws when the estimated budget is exhausted. */
  assertBudget: () => void
  /** Performs the actual provider request; only invoked when in budget. */
  test: () => Promise<ConnectionTestResult>
}): Promise<ConnectionTestResult> {
  try {
    deps.assertBudget()
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Monthly AI budget reached.' }
  }
  return deps.test()
}

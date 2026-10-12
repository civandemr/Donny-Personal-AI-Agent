/**
 * AI provider seam.
 *
 * Phase 1 scaffolding ONLY: no provider is implemented, no network requests
 * are made, and no API keys or tokens are read or stored. Future providers
 * must use official APIs and remain user-configured.
 */
export interface AIMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AIProvider {
  readonly id: string
  readonly label: string
  /** Whether the provider is configured. Always false until real providers land. */
  isConfigured(): boolean
}

const providers: AIProvider[] = []

export function registerProvider(provider: AIProvider): void {
  providers.push(provider)
}

export function listProviders(): readonly AIProvider[] {
  return providers
}

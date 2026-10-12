/**
 * Modular assistant architecture (Phase 1 scaffolding).
 *
 * These modules define the seams for future Donny capabilities:
 *  - providers: AI provider abstractions
 *  - memory:    personal, local memory
 *  - tools:     tool execution (approval-gated)
 *  - approvals: user approval workflow
 *
 * Integrations live under `../integrations`. No AI behavior is implemented yet.
 */
export * from './provider'
export * from './memory'
export * from './tools'
export * from './approvals'
export * from './aiConfig'
export * from './deepseek'
export * from './toolLoop'
export * from './conversations'
export * from './usage'
export * from './chat'

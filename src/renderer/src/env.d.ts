import type { DonnyAPI } from '@shared/api'

declare global {
  interface Window {
    donny: DonnyAPI
  }
}

export {}

// Injected at build time (see electron.vite.config.ts `define`).
export const IS_DEV: boolean = typeof __DONNY_DEV__ !== 'undefined' ? __DONNY_DEV__ : false

export const APP_DISPLAY_NAME = IS_DEV ? 'Donny Dev' : 'Donny'

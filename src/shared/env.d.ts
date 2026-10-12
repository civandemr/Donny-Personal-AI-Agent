// Injected at build time by electron.vite.config.ts (`define`).
// true for dev builds (DONNY_DEV=1), false otherwise.
declare const __DONNY_DEV__: boolean

// Compiled build channel: 'dev' or 'prod'. Used for identity validation.
declare const __DONNY_CHANNEL__: 'dev' | 'prod'

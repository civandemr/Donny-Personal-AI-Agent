import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Strict CSP for the packaged renderer. Injected as a <meta> tag in every
// build, because header-based CSP is unreliable for `file://` documents. Only
// the live dev server (electron-vite serve) skips it, because Vite HMR needs
// inline/eval scripts and a websocket connection.
const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')

function productionCspPlugin(isServe: boolean): Plugin {
  return {
    name: 'donny-production-csp',
    transformIndexHtml(html: string): string {
      if (isServe) return html
      return html.replace(
        '  </head>',
        `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />\n  </head>`
      )
    }
  }
}

export default defineConfig(({ command }) => {
  const IS_SERVE = command === 'serve'
  // Dev builds are produced by `electron-vite serve` or by an explicit
  // DONNY_DEV=1 build (package:dev). A plain `electron-vite build` remains a
  // production build. This makes accidental production identity impossible
  // from the standard `npm run dev` workflow.
  const DEV = process.env.DONNY_DEV === '1' || IS_SERVE
  const define = {
    __DONNY_DEV__: JSON.stringify(DEV),
    __DONNY_CHANNEL__: JSON.stringify(DEV ? 'dev' : 'prod')
  }

  return {
    main: {
      define,
      plugins: [externalizeDepsPlugin()],
      build: {
        rollupOptions: {
          external: ['node:sqlite']
        }
      }
    },
    preload: {
      define,
      plugins: [externalizeDepsPlugin()]
    },
    renderer: {
      define,
      resolve: {
        alias: {
          '@shared': resolve('src/shared'),
          '@': resolve('src/renderer/src')
        }
      },
      plugins: [react(), tailwindcss(), productionCspPlugin(IS_SERVE)]
    }
  }
})

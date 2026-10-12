// Dependency-free test runner: bundles each tests/**/*.test.ts with the
// project's existing esbuild, then executes them with Node's built-in runner.
import { build } from 'esbuild'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const testsDir = path.join(root, 'tests')
// Emit inside the project so Node resolves externalized packages from
// node_modules (some deps use CommonJS and must not be inlined into ESM).
const outDir = path.join(root, 'node_modules', '.cache', 'donny-tests')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

function collect(dir) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...collect(full))
    else if (entry.name.endsWith('.test.ts')) found.push(full)
  }
  return found
}

const files = collect(testsDir)
if (files.length === 0) {
  console.error('No test files found in tests/')
  process.exit(1)
}

const outputs = []
for (const file of files) {
  const outfile = path.join(outDir, path.basename(file).replace(/\.ts$/, '.mjs'))
  try {
    await build({
      entryPoints: [file],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      sourcemap: 'inline',
      // Externalize bare package specifiers; only project source is bundled.
      packages: 'external',
      define: { __DONNY_DEV__: 'true', __DONNY_CHANNEL__: '"dev"' },
      logLevel: 'warning'
    })
  } catch {
    console.error(`Failed to build ${path.relative(root, file)}`)
    process.exit(1)
  }
  outputs.push(outfile)
}

const result = spawnSync('node', ['--test', ...outputs], {
  cwd: root,
  stdio: 'inherit',
  // React's development server build references a global `React`; use the
  // production build for render-only tests.
  env: { ...process.env, NODE_ENV: 'production' }
})

rmSync(outDir, { recursive: true, force: true })
process.exit(result.status ?? 1)

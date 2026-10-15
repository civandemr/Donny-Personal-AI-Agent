import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
const root = path.dirname(new URL(import.meta.url).pathname)
await build({configFile:false,root,base:'./',define:{__DONNY_DEV__:'true',__DONNY_CHANNEL__:'"dev"'},plugins:[react(),tailwindcss()],resolve:{alias:{'@shared':path.resolve(root,'../../src/shared')}},build:{outDir:path.join(root,'rendered'),emptyOutDir:true}})

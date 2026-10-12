import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * Safe Markdown renderer for assistant messages.
 *
 * Security:
 *  - raw HTML is never enabled (no rehype-raw), so it is not executed/rendered
 *  - only http(s) URLs survive; javascript:, data:, file: etc. are stripped
 *  - images are not loaded (alt text only) to avoid external tracking
 *  - links are plain anchors; Electron's window-open/navigation guards route
 *    them to the default browser and never expose IPC
 */

const SAFE_URL = /^https?:\/\//i

export function safeMarkdownUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null
  const trimmed = url.trim()
  return SAFE_URL.test(trimmed) ? trimmed : null
}

const components: Components = {
  a({ href, children }) {
    const safe = safeMarkdownUrl(href)
    if (!safe) return <span>{children}</span>
    return (
      <a href={safe} rel="noreferrer noopener">
        {children}
      </a>
    )
  },
  img({ alt }) {
    return <span className="text-ink-3">[{alt ? `image: ${alt}` : 'image'}]</span>
  },
  table({ children }) {
    return (
      <div className="donny-markdown-table">
        <table>{children}</table>
      </div>
    )
  }
}

export function Markdown({ content }: { content: string }) {
  return (
    <div className="donny-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={components}
        urlTransform={(url) => safeMarkdownUrl(url) ?? ''}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

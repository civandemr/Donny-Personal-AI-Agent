import { StoreProvider } from './store'
import { ConversationProvider } from './conversation'
import { AppShell } from './shell/AppShell'

export default function App() {
  return (
    <StoreProvider>
      <ConversationProvider>
        <AppShell />
      </ConversationProvider>
    </StoreProvider>
  )
}

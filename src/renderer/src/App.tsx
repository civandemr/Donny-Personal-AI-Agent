import { StoreProvider } from './store'
import { AppShell } from './shell/AppShell'

export default function App() {
  return (
    <StoreProvider>
      <AppShell />
    </StoreProvider>
  )
}

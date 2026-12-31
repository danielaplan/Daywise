import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import './design-system.css'
import './field.css'
import './tokens.css'
import './phone.css'
import './calm.css'
import './my-day-v2.css'
import './components/NewTask.css'
import './portrait-scroll.css'
import './portrait-v3.css'
import './liquid-glass.css'
import { AppearanceProvider } from './lib/appearance'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppearanceProvider>
      <App />
    </AppearanceProvider>
  </StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import '@fontsource-variable/geist-mono'
import '@fontsource-variable/funnel-display'
import '@fontsource-variable/funnel-sans'
import { MotionConfig } from 'motion/react'
import { Theme } from '@astryxdesign/core/theme'
import { circuitTheme } from './theme/circuitTheme'
import { minimalTheme } from './theme/minimalTheme'
import App from './App.jsx'
import { initTheme, useStill, useThemeChoice } from './data/theme'
import { StoreProvider } from './data/store.jsx'
import AutoUpdate from './components/AutoUpdate.jsx'
import AuthGate from './components/AuthGate.jsx'
import PublicReport from './pages/PublicReport.jsx'

const shared = window.location.pathname.match(/^\/r\/([a-f0-9]{36})$/)

initTheme()

function Root({ children }) {
  const mode = useThemeChoice()
  const still = useStill()
  return <Theme theme={mode === 'minimal' ? minimalTheme : circuitTheme} mode={mode === 'minimal' ? 'light' : mode}><MotionConfig reducedMotion={still ? 'always' : 'user'}>{children}</MotionConfig></Theme>
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root>
    {shared ? <PublicReport token={shared[1]} /> : (
      <BrowserRouter>
        <AutoUpdate />
        <AuthGate>
          <StoreProvider>
            <App />
          </StoreProvider>
        </AuthGate>
      </BrowserRouter>
    )}
    </Root>
  </StrictMode>,
)

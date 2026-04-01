/**
 * E2E test entry point — bypasses Cognito auth.
 * Renders AppContent directly with a mock user injected via window.__E2E_USER__.
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import { Amplify } from 'aws-amplify'
import '@aws-amplify/ui-react/styles.css'
import '@cloudscape-design/global-styles/index.css'
import { applyMode, Mode } from '@cloudscape-design/global-styles'

applyMode(Mode.Dark)
import { amplifyConfig } from '../config/amplify'
import AppLayout from '@cloudscape-design/components/app-layout'
import SideNavigation from '@cloudscape-design/components/side-navigation'
import SubmitIdea from '../components/SubmitIdea'
import MyIdeas from '../components/MyIdeas'
import AdminTable from '../components/AdminTable'
import LeadershipPortal from '../components/LeadershipPortal'
import ScoringHistory from '../components/ScoringHistory'

Amplify.configure(amplifyConfig)

declare global {
  interface Window {
    __E2E_USER__?: { userId: string; email: string; groups: string[] }
  }
}

type View = 'submit' | 'my-ideas' | 'admin' | 'leadership' | 'scoring-history'

function getUserRole(groups: string[]): 'admin' | 'leadership' | 'user' {
  if (groups.includes('admins')) return 'admin'
  if (groups.includes('leadership')) return 'leadership'
  return 'user'
}

function E2EApp() {
  const e2eUser = window.__E2E_USER__ ?? { userId: 'e2e-user', email: 'e2e@test.com', groups: [] }
  const { userId, email, groups } = e2eUser
  const role = getUserRole(groups)
  const userName = email.split('@')[0]

  const [activeView, setActiveView] = React.useState<View>('submit')

  const navItems = [
    { type: 'link' as const, text: 'Submit Idea', href: '#submit' },
    { type: 'link' as const, text: 'My Ideas', href: '#my-ideas' },
    ...(role === 'admin' || role === 'leadership'
      ? [{ type: 'link' as const, text: 'Admin Table', href: '#admin' }]
      : []),
    ...(role === 'leadership'
      ? [{ type: 'link' as const, text: 'Leadership Portal', href: '#leadership' }]
      : []),
    ...(role === 'admin' || role === 'leadership'
      ? [{ type: 'link' as const, text: 'Scoring History', href: '#scoring-history' }]
      : []),
  ]

  const viewMap: Record<string, View> = {
    '#submit': 'submit',
    '#my-ideas': 'my-ideas',
    '#admin': 'admin',
    '#leadership': 'leadership',
    '#scoring-history': 'scoring-history',
  }

  const renderView = () => {
    switch (activeView) {
      case 'submit': return <SubmitIdea userId={userId} userEmail={email} userName={userName} />
      case 'my-ideas': return <MyIdeas userId={userId} />
      case 'admin': return <AdminTable role={role} userId={userId} />
      case 'leadership': return <LeadershipPortal userId={userId} />
      case 'scoring-history': return <ScoringHistory />
      default: return null
    }
  }

  return (
    <AppLayout
      navigation={
        <SideNavigation
          header={{ text: '🧚 Idea Fairy', href: '#submit' }}
          items={navItems}
          activeHref={`#${activeView}`}
          onFollow={e => {
            e.preventDefault()
            const view = viewMap[e.detail.href]
            if (view) setActiveView(view)
          }}
        />
      }
      content={renderView()}
      toolsHide
    />
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <E2EApp />
  </React.StrictMode>
)

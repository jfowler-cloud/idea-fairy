import { useState, useEffect, useCallback } from 'react'
import { Amplify } from 'aws-amplify'
import { fetchAuthSession } from 'aws-amplify/auth'
import { Authenticator, useTheme, View, Text, Heading } from '@aws-amplify/ui-react'
import '@aws-amplify/ui-react/styles.css'
import '@cloudscape-design/global-styles/index.css'
import AppLayout from '@cloudscape-design/components/app-layout'
import SideNavigation from '@cloudscape-design/components/side-navigation'
import TopNavigation from '@cloudscape-design/components/top-navigation'
import SplitPanel from '@cloudscape-design/components/split-panel'
import Flashbar, { FlashbarProps } from '@cloudscape-design/components/flashbar'
import { applyMode, Mode } from '@cloudscape-design/global-styles'
import { amplifyConfig } from './config/amplify'
import ErrorBoundary from './components/ErrorBoundary'
import type { Idea, ScoringRun } from './types'
import SubmitIdea from './components/SubmitIdea'
import MyIdeas from './components/MyIdeas'
import AdminTable, { IdeaDetail } from './components/AdminTable'
import LeadershipPortal from './components/LeadershipPortal'
import ScoringHistory, { RunDetail } from './components/ScoringHistory'
import RunDemo from './components/RunDemo'

type ToastType = 'success' | 'error' | 'info' | 'warning'

Amplify.configure(amplifyConfig)

type ActiveView = 'submit' | 'my-ideas' | 'admin' | 'leadership' | 'scoring-history'

function AuthHeader() {
  const { tokens } = useTheme()
  return (
    <View textAlign="center" padding={tokens.space.large}>
      <Text fontSize="4xl">🧚</Text>
      <Heading level={3} marginTop={tokens.space.small}>Idea Fairy</Heading>
      <Text fontSize="small" color={tokens.colors.font.secondary}>
        Turn pain points into prioritised ideas
      </Text>
    </View>
  )
}

function AuthFooter() {
  const { tokens } = useTheme()
  return (
    <View textAlign="center" padding={tokens.space.large}>
      <Text fontSize="small" color={tokens.colors.font.secondary}>
        🔒 Secure authentication powered by AWS Cognito
      </Text>
    </View>
  )
}

function getUserRole(groups: string[]): 'admin' | 'leadership' | 'user' {
  if (groups.includes('admins')) return 'admin'
  if (groups.includes('leadership')) return 'leadership'
  return 'user'
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('if-darkMode')
    return saved !== null ? JSON.parse(saved) : true
  })
  const [activeView, setActiveView] = useState<ActiveView>('submit')
  const [demoVisible, setDemoVisible] = useState(false)
  const [groups, setGroups] = useState<string[]>([])
  const [selectedIdea, setSelectedIdea] = useState<Idea | ScoringRun | null>(null)
  const [toasts, setToasts] = useState<FlashbarProps.MessageDefinition[]>([])

  const toast = useCallback((type: ToastType, content: string) => {
    const id = `toast-${Date.now()}`
    setToasts(prev => [...prev, {
      type,
      content,
      id,
      dismissible: true,
      onDismiss: () => setToasts(prev => prev.filter(t => t.id !== id)),
    }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000)
  }, [])

  useEffect(() => {
    fetchAuthSession().then(session => {
      const g: string[] = (session.tokens?.idToken?.payload?.['cognito:groups'] as string[]) ?? []
      setGroups(g)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    applyMode(darkMode ? Mode.Dark : Mode.Light)
    localStorage.setItem('if-darkMode', JSON.stringify(darkMode))
    document.body.classList.toggle('if-dark', darkMode)
    document.body.classList.toggle('if-light', !darkMode)
  }, [darkMode])

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        const filter = document.querySelector<HTMLInputElement>('[data-testid="text-filter"], input[placeholder*="Filter"], input[placeholder*="Search"]')
        filter?.focus()
      }
      if (e.key === 'Escape') {
        if (selectedIdea) setSelectedIdea(null)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [selectedIdea])

  const toggleTheme = () => {
    document.body.classList.add('theme-transitioning')
    setTimeout(() => document.body.classList.remove('theme-transitioning'), 300)
    setDarkMode(d => !d)
  }

  const viewMap: Record<string, ActiveView> = {
    '#submit': 'submit',
    '#my-ideas': 'my-ideas',
    '#admin': 'admin',
    '#leadership': 'leadership',
    '#scoring-history': 'scoring-history',
  }

  return (
    <Authenticator
      hideSignUp
      components={{ Header: AuthHeader, Footer: AuthFooter }}
      formFields={{
        signIn: {
          username: { placeholder: 'Enter your email', label: 'Email' },
          password: { placeholder: 'Enter your password', label: 'Password' },
        },
      }}
    >
      {({ signOut, user }) => {
        const role = getUserRole(groups)
        const isAdmin = groups.includes('admins')
        const isLeadership = groups.includes('leadership')
        const userId = user?.userId ?? ''
        const userEmail = (user as { signInDetails?: { loginId?: string } })?.signInDetails?.loginId ?? ''
        const userName = userEmail.split('@')[0]

        const navItems = [
          { type: 'link' as const, text: 'Submit Idea', href: '#submit' },
          { type: 'link' as const, text: 'My Ideas', href: '#my-ideas' },
          ...(isAdmin || isLeadership
            ? [{ type: 'link' as const, text: 'Admin Table', href: '#admin' }]
            : []),
          ...(isLeadership
            ? [{ type: 'link' as const, text: 'Leadership Portal', href: '#leadership' }]
            : []),
          ...(isAdmin || isLeadership
            ? [{ type: 'link' as const, text: 'Scoring History', href: '#scoring-history' }]
            : []),
        ]

        const renderView = () => {
          switch (activeView) {
            case 'submit': return <SubmitIdea userId={userId} userEmail={userEmail} userName={userName} />
            case 'my-ideas': return <MyIdeas userId={userId} onSelectItem={setSelectedIdea} />
            case 'admin': return <AdminTable role={role} userId={userId} onSelectItem={setSelectedIdea} />
            case 'leadership': return <LeadershipPortal userId={userId} />
            case 'scoring-history': return <ScoringHistory onSelectItem={setSelectedIdea} />
            /* istanbul ignore next */
            default: return null
          }
        }

        return (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
            {toasts.length > 0 && (
              <div className="toast-container">
                <Flashbar items={toasts} />
              </div>
            )}
            <div id="top-nav" style={{ position: 'sticky', top: 0, zIndex: 1000 }}>
              <TopNavigation
                identity={{ href: '#submit', title: 'Idea Fairy' }}
                utilities={[
                  {
                    type: 'button',
                    text: '▶ Demo',
                    onClick: () => setDemoVisible(true),
                  },
                  {
                    type: 'button',
                    text: darkMode ? '☀️ Light' : '🌙 Dark',
                    onClick: toggleTheme,
                  },
                  {
                    type: 'menu-dropdown',
                    text: userEmail || 'User',
                    description: userEmail,
                    iconName: 'user-profile',
                    items: [{ id: 'signout', text: 'Sign out' }],
                    onItemClick: ({ detail }: { detail: { id: string } }) => {
                      if (detail.id === 'signout') signOut?.()
                    },
                  },
                ]}
              />
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <AppLayout
                toolsHide
                headerSelector="#top-nav"
                splitPanelOpen={!!selectedIdea && (activeView === 'admin' || activeView === 'my-ideas' || activeView === 'scoring-history')}
                splitPanelPreferences={{ position: 'side' }}
                onSplitPanelToggle={() => setSelectedIdea(null)}
                splitPanel={
                  <SplitPanel header={activeView === 'scoring-history' ? (selectedIdea?.createdAt ? new Date(selectedIdea.createdAt).toLocaleString() : 'Run Detail') : ((selectedIdea as Idea)?.title ?? 'Idea Detail')} hidePreferencesButton>
                    {selectedIdea
                      ? activeView === 'scoring-history'
                        ? <RunDetail item={selectedIdea as ScoringRun} />
                        : <IdeaDetail item={selectedIdea as Idea} />
                      : null}
                  </SplitPanel>
                }
                navigation={
                  <SideNavigation
                    header={{ text: 'Idea Fairy', href: '#submit' }}
                    items={navItems}
                    activeHref={`#${activeView}`}
                    onFollow={e => {
                      e.preventDefault()
                      const view = viewMap[e.detail.href]
                      if (view) { setActiveView(view); setSelectedIdea(null) }
                    }}
                  />
                }
                content={<ErrorBoundary>{renderView()}</ErrorBoundary>}
              />
            </div>
            <RunDemo
              visible={demoVisible}
              onDismiss={() => { setDemoVisible(false); toast('success', 'Demo data seeded successfully') }}
              userId={userId}
              userEmail={userEmail}
            />
          </div>
        )
      }}
    </Authenticator>
  )
}

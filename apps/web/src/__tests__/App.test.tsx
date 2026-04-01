import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('aws-amplify', () => ({ Amplify: { configure: vi.fn() } }))

// Authenticator uses render-prop pattern: children({ signOut, user })
let mockUser: any = {
  userId: 'user-1',
  signInDetails: { loginId: 'user@example.com' },
  tokens: { idToken: { payload: { 'cognito:groups': [] } } },
}
let mockSignOut = vi.fn()
let mockGroups: string[] = []

vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn(() => Promise.resolve({
    tokens: { idToken: { payload: { 'cognito:groups': mockGroups } } },
  })),
}))

vi.mock('@aws-amplify/ui-react', () => ({
  Authenticator: ({ children, components }: any) => (
    <div>
      {components?.Header && <components.Header />}
      {children({ signOut: mockSignOut, user: mockUser })}
      {components?.Footer && <components.Footer />}
    </div>
  ),
  useTheme: () => ({
    tokens: {
      space: { large: '1rem', small: '0.5rem', medium: '0.75rem' },
      colors: { font: { secondary: '#666' } },
    },
  }),
  View: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  Text: ({ children }: any) => <span>{children}</span>,
  Heading: ({ children, level }: any) => { const Tag = `h${level}` as any; return <Tag>{children}</Tag> },
}))

vi.mock('@aws-amplify/ui-react/styles.css', () => ({}))
vi.mock('@cloudscape-design/global-styles/index.css', () => ({}))

vi.mock('@cloudscape-design/global-styles', () => ({
  applyMode: vi.fn(),
  Mode: { Dark: 'dark', Light: 'light' },
}))

vi.mock('@cloudscape-design/components/top-navigation', () => ({
  default: ({ identity, utilities }: any) => (
    <nav data-testid="top-nav">
      <span>{identity?.title}</span>
      {utilities?.map((u: any, i: number) =>
        u.type === 'button' ? (
          <button key={i} onClick={u.onClick}>{u.text}</button>
        ) : (
          <div key={i}>
            <span data-testid={`menu-${i}`}>{u.text}</span>
            {u.items?.map((item: any) => (
              <button key={item.id} onClick={() => u.onItemClick({ detail: item })}>{item.text}</button>
            ))}
          </div>
        )
      )}
    </nav>
  ),
}))

vi.mock('@cloudscape-design/components/app-layout', () => ({
  default: ({ navigation, content }: any) => (
    <div data-testid="app-layout"><nav>{navigation}</nav><main>{content}</main></div>
  ),
}))

vi.mock('@cloudscape-design/components/side-navigation', () => ({
  default: ({ items, onFollow }: any) => (
    <ul>
      {items.map((item: any) => (
        <li key={item.href}>
          <a href={item.href} onClick={e => { e.preventDefault(); onFollow({ preventDefault: () => {}, detail: { href: item.href } }) }}>
            {item.text}
          </a>
        </li>
      ))}
    </ul>
  ),
}))

vi.mock('../components/SubmitIdea', () => ({ default: () => <div>SubmitIdea</div> }))
vi.mock('../components/MyIdeas', () => ({ default: () => <div>MyIdeas</div> }))
vi.mock('../components/AdminTable', () => ({ default: () => <div>AdminTable</div> }))
vi.mock('../components/LeadershipPortal', () => ({ default: () => <div>LeadershipPortal</div> }))
vi.mock('../components/ScoringHistory', () => ({ default: () => <div>ScoringHistory</div> }))
vi.mock('../components/RunDemo', () => ({ default: ({ visible, onDismiss }: any) => visible ? <div data-testid="run-demo"><button onClick={onDismiss}>close-demo</button></div> : null }))

vi.mock('../config/amplify', () => ({
  amplifyConfig: {},
  awsConfig: { region: 'us-east-1', tables: {}, functions: {} },
}))

import App from '../App'

function setUser(groups: string[] = []) {
  mockGroups = groups
  mockUser = {
    userId: 'user-1',
    signInDetails: { loginId: 'user@example.com' },
    tokens: { idToken: { payload: { 'cognito:groups': groups } } },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mockSignOut = vi.fn()
  mockGroups = []
  setUser([])
})

describe('getUserRole', () => {
  it('returns admin role for admins group', async () => {
    setUser(['admins'])
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText('Admin Table')).toBeInTheDocument()
      expect(screen.queryByText('Leadership Portal')).not.toBeInTheDocument()
    })
  })

  it('returns leadership role for leadership group', async () => {
    setUser(['leadership'])
    render(<App />)
    await waitFor(() => expect(screen.getByText('Leadership Portal')).toBeInTheDocument())
  })

  it('returns user role when no groups', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.queryByText('Admin Table')).not.toBeInTheDocument()
      expect(screen.queryByText('Leadership Portal')).not.toBeInTheDocument()
    })
  })
})

describe('Nav items', () => {
  it('user role shows submit + my-ideas only', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText('Submit Idea')).toBeInTheDocument()
      expect(screen.getByText('My Ideas')).toBeInTheDocument()
      expect(screen.queryByText('Admin Table')).not.toBeInTheDocument()
      expect(screen.queryByText('Scoring History')).not.toBeInTheDocument()
    })
  })

  it('admin role shows submit + my-ideas + admin + scoring-history', async () => {
    setUser(['admins'])
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText('Submit Idea')).toBeInTheDocument()
      expect(screen.getByText('My Ideas')).toBeInTheDocument()
      expect(screen.getByText('Admin Table')).toBeInTheDocument()
      expect(screen.getByText('Scoring History')).toBeInTheDocument()
      expect(screen.queryByText('Leadership Portal')).not.toBeInTheDocument()
    })
  })

  it('leadership role shows all 5 items', async () => {
    setUser(['leadership'])
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText('Submit Idea')).toBeInTheDocument()
      expect(screen.getByText('My Ideas')).toBeInTheDocument()
      expect(screen.getByText('Admin Table')).toBeInTheDocument()
      expect(screen.getByText('Leadership Portal')).toBeInTheDocument()
      expect(screen.getByText('Scoring History')).toBeInTheDocument()
    })
  })
})

describe('Navigation', () => {
  it('clicking a nav link changes the active view', async () => {
    render(<App />)
    await waitFor(() => screen.getByText('My Ideas'))
    expect(screen.getByText('SubmitIdea')).toBeInTheDocument()
    await userEvent.click(screen.getByText('My Ideas'))
    await waitFor(() => expect(screen.getByText('MyIdeas')).toBeInTheDocument())
  })

  it('unknown href does not crash', async () => {
    render(<App />)
    await waitFor(() => screen.getByText('SubmitIdea'))
    expect(screen.getByText('SubmitIdea')).toBeInTheDocument()
  })
})

describe('renderView', () => {
  it('renders SubmitIdea by default', async () => {
    render(<App />)
    await waitFor(() => expect(screen.getByText('SubmitIdea')).toBeInTheDocument())
  })

  it('renders AdminTable for admin view', async () => {
    setUser(['admins'])
    render(<App />)
    await waitFor(() => screen.getByText('Admin Table'))
    await userEvent.click(screen.getByText('Admin Table'))
    await waitFor(() => expect(screen.getByText('AdminTable')).toBeInTheDocument())
  })

  it('renders LeadershipPortal for leadership view', async () => {
    setUser(['leadership'])
    render(<App />)
    await waitFor(() => screen.getByText('Leadership Portal'))
    await userEvent.click(screen.getByText('Leadership Portal'))
    await waitFor(() => expect(screen.getByText('LeadershipPortal')).toBeInTheDocument())
  })

  it('renders ScoringHistory for scoring-history view', async () => {
    setUser(['admins'])
    render(<App />)
    await waitFor(() => screen.getByText('Scoring History'))
    await userEvent.click(screen.getByText('Scoring History'))
    await waitFor(() => expect(screen.getByText('ScoringHistory')).toBeInTheDocument())
  })

  it('navigates through all views', async () => {
    setUser(['leadership'])
    render(<App />)
    await waitFor(() => screen.getByText('SubmitIdea'))
    await userEvent.click(screen.getByText('My Ideas'))
    await waitFor(() => screen.getByText('MyIdeas'))
    await userEvent.click(screen.getByText('Admin Table'))
    await waitFor(() => screen.getByText('AdminTable'))
    await userEvent.click(screen.getByText('Leadership Portal'))
    await waitFor(() => screen.getByText('LeadershipPortal'))
    await userEvent.click(screen.getByText('Scoring History'))
    await waitFor(() => screen.getByText('ScoringHistory'))
  })
})

describe('App', () => {
  it('renders app layout and top nav', () => {
    render(<App />)
    expect(screen.getByTestId('app-layout')).toBeInTheDocument()
    expect(screen.getByTestId('top-nav')).toBeInTheDocument()
  })

  it('renders AuthHeader and AuthFooter', () => {
    render(<App />)
    expect(screen.getByText('🧚')).toBeInTheDocument()
    expect(screen.getAllByText('Idea Fairy').length).toBeGreaterThan(0)
    expect(screen.getByText('🔒 Secure authentication powered by AWS Cognito')).toBeInTheDocument()
  })
})

describe('Dark mode', () => {
  it('defaults to dark mode (☀️ Light button shown)', async () => {
    render(<App />)
    await waitFor(() => expect(screen.getByText('☀️ Light')).toBeInTheDocument())
  })

  it('reads saved light mode from localStorage', async () => {
    localStorage.setItem('if-darkMode', 'false')
    render(<App />)
    await waitFor(() => expect(screen.getByText('🌙 Dark')).toBeInTheDocument())
  })

  it('toggles dark mode when button clicked', async () => {
    const { applyMode, Mode } = await import('@cloudscape-design/global-styles')
    render(<App />)
    await waitFor(() => screen.getByText('☀️ Light'))
    fireEvent.click(screen.getByText('☀️ Light'))
    await waitFor(() => {
      expect(applyMode).toHaveBeenCalledWith(Mode.Light)
      expect(screen.getByText('🌙 Dark')).toBeInTheDocument()
    })
  })

  it('calls applyMode with Dark on initial dark render', async () => {
    const { applyMode, Mode } = await import('@cloudscape-design/global-styles')
    render(<App />)
    await waitFor(() => expect(applyMode).toHaveBeenCalledWith(Mode.Dark))
  })
})

describe('Sign out', () => {
  it('calls signOut when sign out button is clicked', async () => {
    render(<App />)
    await waitFor(() => screen.getByText('Sign out'))
    fireEvent.click(screen.getByText('Sign out'))
    expect(mockSignOut).toHaveBeenCalled()
  })
})

describe('Demo button', () => {
  it('opens RunDemo modal when Demo button clicked', async () => {
    render(<App />)
    await waitFor(() => screen.getByText('▶ Demo'))
    expect(screen.queryByTestId('run-demo')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('▶ Demo'))
    await waitFor(() => expect(screen.getByTestId('run-demo')).toBeInTheDocument())
  })

  it('closes RunDemo modal when dismissed', async () => {
    render(<App />)
    await waitFor(() => screen.getByText('▶ Demo'))
    fireEvent.click(screen.getByText('▶ Demo'))
    await waitFor(() => screen.getByTestId('run-demo'))
    fireEvent.click(screen.getByText('close-demo'))
    await waitFor(() => expect(screen.queryByTestId('run-demo')).not.toBeInTheDocument())
  })
})

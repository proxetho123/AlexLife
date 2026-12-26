import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import './App.css'
import { supabase } from './supabaseClient'
import { enablePushNotifications } from './enablePush.js'
import Login from './components/Login'
import { Today } from './components/Today'
import { Tasks } from './components/Tasks'
import { Notes } from './components/Notes'
import { Trackers } from './components/Trackers'
import { useLocalStorage } from './hooks/useLocalStorage'

const loadAlex = () => import('./components/Alex')
const loadAlexTeams = () => import('./components/AlexTeams')
const loadSettings = () => import('./components/Settings')

const Alex = lazy(loadAlex)
const AlexTeams = lazy(loadAlexTeams)
const Settings = lazy(loadSettings)

function createTemporaryId(type) {
  return `temp-${type}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`
}

const icons = {
  today: <><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 9h18"/></>,
  work: <><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20"/></>,
  alex: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.82 1.82-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.04 1.56V20h-2.58v-.08a1.7 1.7 0 0 0-1.04-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-1.82-1.82.06-.06A1.7 1.7 0 0 0 7.98 15a1.7 1.7 0 0 0-1.56-1.04H6v-2.58h.42A1.7 1.7 0 0 0 7.98 10a1.7 1.7 0 0 0-.34-1.88l-.06-.06 1.82-1.82.06.06A1.7 1.7 0 0 0 11.34 6a1.7 1.7 0 0 0 1.04-1.56V4h2.58v.44A1.7 1.7 0 0 0 16 6a1.7 1.7 0 0 0 1.88-.34l.06-.06 1.82 1.82-.06.06A1.7 1.7 0 0 0 19.34 10a1.7 1.7 0 0 0 1.56 1.04H21v2.58h-.1A1.7 1.7 0 0 0 19.4 15Z"/></>,
}

function Icon({ name }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="sync-error" role="alert">
          {this.state.error instanceof Error ? this.state.error.message : String(this.state.error)}
        </div>
      )
    }
    return this.props.children
  }
}

const mainTabs = [
  { id: 'today', label: 'Today', mobileLabel: 'Today' },
  { id: 'work', label: 'Work', mobileLabel: 'Work' },
  { id: 'alex', label: 'Alex Chat', mobileLabel: 'Alex' },
  { id: 'settings', label: 'Settings', mobileLabel: 'Settings' },
]

const todaySubTabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'notes', label: 'Notes' },
  { id: 'trackers', label: 'Trackers' },
]

const workSubTabs = [
  { id: 'invoices', label: 'Invoices' },
]

const alexSubTabs = [
  { id: 'daily', label: 'Daily Alex' },
  { id: 'teams', label: 'Alex Teams' },
]

function SubHubPopup({ isOpen, menuKey, items, active, onSelect, onClose, onItemPrefetch }) {
  return (
    <>
      <div
        className={`subhub-backdrop ${isOpen ? 'is-open' : ''}`}
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,0.28)' }}
      />
      <div
        className={`subhub-menu ${menuKey ? `subhub-${menuKey}` : ''} ${isOpen ? 'is-open' : ''}`}
        role="menu"
        style={{
          position: 'fixed',
          zIndex: 100,
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          minWidth: '170px',
          padding: '8px',
          borderRadius: '16px',
          background: 'var(--panel, #1e1915)',
          border: '1px solid var(--line, rgba(232,224,210,0.14))',
          boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
        }}
      >
        {items.map((item) => {
          const isActive = active === item.id
          return (
            <button
              key={item.id}
              className="subhub-item"
              type="button"
              role="menuitem"
              onPointerEnter={() => onItemPrefetch?.(item.id)}
              onFocus={() => onItemPrefetch?.(item.id)}
              onClick={() => {
                onSelect(item.id)
                onClose()
              }}
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                border: 'none',
                background: isActive ? 'rgba(201,122,64,0.18)' : 'transparent',
                color: isActive ? 'var(--accent-warm, #c97a40)' : 'var(--text, #ede6d8)',
                fontSize: '14px',
                fontWeight: isActive ? 700 : 500,
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              {item.label}
            </button>
          )
        })}
      </div>
    </>
  )
}

function Invoices() {
  const invoiceUrl = `${import.meta.env.BASE_URL}invoice.html`

  return (
    <section className="invoice-view">
      <header className="invoice-header">
        <div>
          <p className="eyebrow">Work</p>
          <h1>Invoices</h1>
        </div>
        <a href={invoiceUrl} target="_blank" rel="noopener noreferrer">Open full page</a>
      </header>
      <iframe
        src={invoiceUrl}
        title="Invoice generator"
        style={{ width: '100%', height: 'calc(100vh - 140px)', minHeight: '680px', border: 0, display: 'block' }}
      />
    </section>
  )
}

export default function App() {
  const [activeTab, setActiveTab] = useState('today')
  const [todaySubTab, setTodaySubTab] = useState('overview')
  const [workSubTab, setWorkSubTab] = useState('invoices')
  const [alexSubTab, setAlexSubTab] = useState('daily')
  const [openMenu, setOpenMenu] = useState(null)

  const handleTabClick = (tabId) => {
    if (tabId === 'alex') {
      loadAlexTeams()
      loadAlex()
    }
    if (tabId === 'settings') {
      loadSettings()
    }
    if (tabId === 'today' || tabId === 'work' || tabId === 'alex') {
      setOpenMenu((prev) => (prev === tabId ? null : tabId))
      return
    }
    setOpenMenu(null)
    setActiveTab(tabId)
  }

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [tasks, setTasks] = useLocalStorage('alexlife.tasks', [])
  const [notes, setNotes] = useLocalStorage('alexlife.notes', [])
  const [trackers, setTrackers] = useLocalStorage('alexlife.trackers', [])
  const [syncError, setSyncError] = useState('')
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushSubscription, setPushSubscription] = useState(null)
  const [isUpdatingPush, setIsUpdatingPush] = useState(false)
  const [pushToast, setPushToast] = useState('')
  const pushToastTimer = useRef(null)
  const [pushPermission, setPushPermission] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  )

  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(() => {
      loadAlexTeams()
      loadAlex()
    }, 350)
    return () => window.clearTimeout(timer)
  }, [session])

  const showPushToast = (message) => {
    setPushToast(message)
    if (pushToastTimer.current) window.clearTimeout(pushToastTimer.current)
    pushToastTimer.current = window.setTimeout(() => setPushToast(''), 3000)
  }

  const handleEnablePush = async () => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
      showPushToast('Allow notifications in browser/iPhone Settings.')
      return
    }

    const permissionGranted =
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'

    if (permissionGranted) {
      setPushEnabled(true)
      enablePushNotifications()
        .then((subscription) => {
          setPushSubscription(subscription)
          setPushPermission('granted')
          showPushToast('Check-ins enabled!')
        })
        .catch((err) => {
          setPushEnabled(false)
          showPushToast(err.message)
        })
      return
    }

    if (isUpdatingPush) return
    setIsUpdatingPush(true)
    showPushToast("Click 'Allow' on the prompt to enable Alex check-ins")
    try {
      const subscription = await enablePushNotifications()
      setPushSubscription(subscription)
      setPushEnabled(true)
      setPushPermission('granted')
      showPushToast('Check-ins enabled!')
    } catch (err) {
      if (typeof Notification !== 'undefined') setPushPermission(Notification.permission)
      setPushEnabled(false)
      showPushToast(err.message)
    } finally {
      setIsUpdatingPush(false)
    }
  }

  useEffect(() => {
    if (typeof Notification !== 'undefined') setPushPermission(Notification.permission)
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      setPushEnabled(false)
      setPushSubscription(null)
      return
    }

    let cancelled = false
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (cancelled) return
        setPushSubscription(subscription)
        setPushEnabled(Boolean(subscription))
      })
      .catch(() => {
        if (!cancelled) {
          setPushSubscription(null)
          setPushEnabled(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      if (pushToastTimer.current) window.clearTimeout(pushToastTimer.current)
    }
  }, [])

  const handleTestPing = async () => {
    try {
      const registration = await navigator.serviceWorker.ready
      await registration.showNotification('Test Ping', {
        body: "Nice, it works! I’ll send a gentle nudge here when it’s time to check in.",
        icon: '/icons.jpg',
        badge: '/icons.jpg',
        data: { url: '/' },
      })
      showPushToast('Test ping sent!')
    } catch (err) {
      showPushToast(err.message || 'Could not send test ping.')
    }
  }

  const handleMutePush = async () => {
    const subToUnsubscribe = pushSubscription
    setPushEnabled(false)
    setPushSubscription(null)
    showPushToast('Check-ins muted')

    try {
      let subscription = subToUnsubscribe
      if (!subscription && 'serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready
        subscription = await registration.pushManager.getSubscription()
      }
      if (subscription) {
        await subscription.unsubscribe()
      }
    } catch (err) {
      console.warn('Unsubscribe cleanup failed:', err)
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return
    loadData()

    const channel = supabase.channel('pulse-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trackers' }, () => loadData())
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [session])

  useEffect(() => {
    if (!session) return
    const handleFocus = () => loadData()
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [session])

  async function loadData() {
    const [taskResult, noteResult, trackerResult] = await Promise.all([
      supabase.from('tasks').select('id,user_id,title,due_date,priority,category,completed,created_at').order('created_at', { ascending: true }),
      supabase.from('notes').select('id,user_id,content,tags,created_at').order('created_at', { ascending: false }),
      supabase.from('trackers').select('id,user_id,name,current_value,target_value,unit,created_at').order('created_at', { ascending: true }),
    ])
    const failed = [taskResult, noteResult, trackerResult].find(result => result.error)
    if (failed) {
      setSyncError(failed.error.message)
      return
    }
    setSyncError('')
    setTasks(taskResult.data || [])
    setNotes(noteResult.data || [])
    setTrackers(trackerResult.data || [])
  }

  async function addTask(task) {
    const temporaryId = createTemporaryId('task')
    const optimisticTask = {
      id: temporaryId,
      user_id: session.user.id,
      title: task.title,
      due_date: task.due_date ?? null,
      priority: task.priority ?? 'Medium',
      category: task.category ?? 'General',
      completed: task.completed ?? false,
      created_at: new Date().toISOString(),
    }
    setTasks(previous => [...previous, optimisticTask])

    const { data, error } = await supabase.from('tasks').insert({
      title: task.title,
      due_date: task.due_date ?? null,
      priority: task.priority ?? 'Medium',
      category: task.category ?? 'General',
      completed: task.completed ?? false,
      user_id: session.user.id,
    }).select().single()
    if (error) {
      setTasks(previous => previous.filter(item => item.id !== temporaryId))
      setSyncError(error.message)
      return
    }
    setTasks(previous => previous.map(item => item.id === temporaryId ? data : item))
  }

  async function updateTask(id, patch) {
    const allowed = ['title', 'due_date', 'priority', 'category', 'completed']
    const update = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)))
    const previousTask = tasks.find(task => task.id === id)
    setTasks(previous => previous.map(task => task.id === id ? { ...task, ...update } : task))
    const { data, error } = await supabase.from('tasks').update(update).eq('id', id).select().single()
    if (error) {
      setTasks(previous => previous.map(task => task.id === id ? previousTask : task))
      setSyncError(error.message)
      return
    }
    setTasks(previous => previous.map(task => task.id === id ? data : task))
  }

  async function deleteTask(id) {
    const previousIndex = tasks.findIndex(task => task.id === id)
    const previousTask = tasks[previousIndex]
    setTasks(previous => previous.filter(task => task.id !== id))
    const { error } = await supabase.from('tasks').delete().eq('id', id)
    if (error) {
      setTasks(previous => {
        if (previousIndex < 0) return previous
        const restored = [...previous]
        restored.splice(previousIndex, 0, previousTask)
        return restored
      })
      setSyncError(error.message)
    }
  }

  async function addNote(note) {
    const temporaryId = createTemporaryId('note')
    const optimisticNote = {
      id: temporaryId,
      user_id: session.user.id,
      content: note.content,
      tags: note.tags ?? [],
      created_at: new Date().toISOString(),
    }
    setNotes(previous => [optimisticNote, ...previous])

    const { data, error } = await supabase.from('notes').insert({
      content: note.content,
      tags: note.tags ?? [],
      user_id: session.user.id,
    }).select().single()
    if (error) {
      setNotes(previous => previous.filter(item => item.id !== temporaryId))
      setSyncError(error.message)
      return
    }
    setNotes(previous => previous.map(item => item.id === temporaryId ? data : item))
  }

  async function updateNote(id, patch) {
    const allowed = ['content', 'tags']
    const update = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)))
    const previousNote = notes.find(note => note.id === id)
    setNotes(previous => previous.map(note => note.id === id ? { ...note, ...update } : note))
    const { data, error } = await supabase.from('notes').update(update).eq('id', id).select().single()
    if (error) {
      setNotes(previous => previous.map(note => note.id === id ? previousNote : note))
      setSyncError(error.message)
      return
    }
    setNotes(previous => previous.map(note => note.id === id ? data : note))
  }

  async function deleteNote(id) {
    const previousIndex = notes.findIndex(note => note.id === id)
    const previousNote = notes[previousIndex]
    setNotes(previous => previous.filter(note => note.id !== id))
    const { error } = await supabase.from('notes').delete().eq('id', id)
    if (error) {
      setNotes(previous => {
        if (previousIndex < 0) return previous
        const restored = [...previous]
        restored.splice(previousIndex, 0, previousNote)
        return restored
      })
      setSyncError(error.message)
    }
  }

  async function addTracker(tracker) {
    const temporaryId = createTemporaryId('tracker')
    const optimisticTracker = {
      id: temporaryId,
      user_id: session.user.id,
      name: tracker.name,
      current_value: tracker.current_value ?? 0,
      target_value: tracker.target_value ?? 1,
      unit: tracker.unit ?? 'times',
      created_at: new Date().toISOString(),
    }
    setTrackers(previous => [...previous, optimisticTracker])

    const { data, error } = await supabase.from('trackers').insert({
      name: tracker.name,
      current_value: tracker.current_value ?? 0,
      target_value: tracker.target_value ?? 1,
      unit: tracker.unit ?? 'times',
      user_id: session.user.id,
    }).select().single()
    if (error) {
      setTrackers(previous => previous.filter(item => item.id !== temporaryId))
      setSyncError(error.message)
      return
    }
    setTrackers(previous => previous.map(item => item.id === temporaryId ? data : item))
  }

  async function updateTracker(id, patch) {
    const allowed = ['name', 'current_value', 'target_value', 'unit']
    const update = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)))
    const previousTracker = trackers.find(tracker => tracker.id === id)
    setTrackers(previous => previous.map(tracker => tracker.id === id ? { ...tracker, ...update } : tracker))
    const { data, error } = await supabase.from('trackers').update(update).eq('id', id).select().single()
    if (error) {
      setTrackers(previous => previous.map(tracker => tracker.id === id ? previousTracker : tracker))
      setSyncError(error.message)
      return
    }
    setTrackers(previous => previous.map(tracker => tracker.id === id ? data : tracker))
  }

  async function deleteTracker(id) {
    const previousIndex = trackers.findIndex(tracker => tracker.id === id)
    const previousTracker = trackers[previousIndex]
    setTrackers(previous => previous.filter(tracker => tracker.id !== id))
    const { error } = await supabase.from('trackers').delete().eq('id', id)
    if (error) {
      setTrackers(previous => {
        if (previousIndex < 0) return previous
        const restored = [...previous]
        restored.splice(previousIndex, 0, previousTracker)
        return restored
      })
      setSyncError(error.message)
    }
  }

  if (authLoading) {
    return (
      <div
        style={{
          minHeight: '100svh',
          display: 'grid',
          placeItems: 'center',
          background: '#16120f',
          color: '#ede6d8',
          letterSpacing: '0.14em',
          fontSize: '13px',
        }}
      >
        Loading...
      </div>
    )
  }

  if (!session) return <Login />

  return (
    <div className={sidebarOpen ? 'app-shell' : 'app-shell sidebar-hidden'}>
      <aside className="sidebar">
        <div className="brand" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="brand-mark">A</span>
            <span>AlexLife</span>
          </div>
          <button
            type="button"
            className="logout-button"
            onClick={() => setSidebarOpen(false)}
            title="Hide sidebar"
            aria-label="Hide sidebar"
            style={{ fontSize: '15px' }}
          >
            ◧
          </button>
        </div>
        <nav aria-label="Primary navigation">
          {mainTabs.map(tab => (
            <button
              key={tab.id}
              className={activeTab === tab.id ? 'nav-item active' : 'nav-item'}
              onPointerEnter={() => {
                if (tab.id === 'alex') {
                  loadAlexTeams()
                  loadAlex()
                } else if (tab.id === 'settings') {
                  loadSettings()
                }
              }}
              onFocus={() => {
                if (tab.id === 'alex') {
                  loadAlexTeams()
                  loadAlex()
                } else if (tab.id === 'settings') {
                  loadSettings()
                }
              }}
              onClick={() => handleTabClick(tab.id)}
            >
              <Icon name={tab.id} /><span>{tab.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="avatar">CN</div>
          <div>
           <strong>Calvin</strong>
           <small>Personal space</small>
           <small style={{ display: 'block', fontSize: '10px', opacity: 0.65, marginTop: '2px' }}>
              {__APP_VERSION__}
            </small>
          </div>
        </div>
      </aside>

      <main className="main-content" style={{ position: 'relative' }}>
        {syncError && <div className="sync-error">{syncError}</div>}
        <Suspense fallback={null}>
          <ErrorBoundary key={`${activeTab}-${todaySubTab}-${workSubTab}-${alexSubTab}`}>
            {activeTab === 'today' && (
              <>
                {todaySubTab === 'overview' && <Today tasks={tasks} addTask={addTask} updateTask={updateTask} />}
                {todaySubTab === 'tasks' && <Tasks tasks={tasks} addTask={addTask} updateTask={updateTask} deleteTask={deleteTask} />}
                {todaySubTab === 'notes' && <Notes notes={notes} addNote={addNote} deleteNote={deleteNote} />}
                {todaySubTab === 'trackers' && <Trackers trackers={trackers} addTracker={addTracker} updateTracker={updateTracker} deleteTracker={deleteTracker} />}
              </>
            )}
            {activeTab === 'work' && (
              <>
                {workSubTab === 'invoices' && <Invoices />}
              </>
            )}
            {activeTab === 'alex' && (
              alexSubTab === 'daily'
                ? <Alex sidebarOpen={sidebarOpen} onOpenSidebar={() => setSidebarOpen(true)} />
                : <AlexTeams sidebarOpen={sidebarOpen} onOpenSidebar={() => setSidebarOpen(true)} />
            )}
            {activeTab === 'settings' && (
              <Settings
                pushEnabled={pushEnabled}
                pushPermission={pushPermission}
                isUpdatingPush={isUpdatingPush}
                onEnablePush={handleEnablePush}
                onSendTestPing={handleTestPing}
                onMutePush={handleMutePush}
                onSignOut={() => supabase.auth.signOut()}
              />
            )}
          </ErrorBoundary>
        </Suspense>
      </main>

      <SubHubPopup
        isOpen={openMenu === 'today'}
        menuKey="today"
        items={todaySubTabs}
        active={todaySubTab}
        onSelect={(id) => {
          setActiveTab('today')
          setTodaySubTab(id)
        }}
        onClose={() => setOpenMenu(null)}
      />

      <SubHubPopup
        isOpen={openMenu === 'work'}
        menuKey="work"
        items={workSubTabs}
        active={workSubTab}
        onSelect={(id) => {
          setActiveTab('work')
          setWorkSubTab(id)
        }}
        onClose={() => setOpenMenu(null)}
      />

      <SubHubPopup
        isOpen={openMenu === 'alex'}
        menuKey="alex"
        items={alexSubTabs}
        active={alexSubTab}
        onItemPrefetch={(id) => {
          if (id === 'teams') loadAlexTeams()
          if (id === 'daily') loadAlex()
        }}
        onSelect={(id) => {
          setActiveTab('alex')
          setAlexSubTab(id)
        }}
        onClose={() => setOpenMenu(null)}
      />

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {mainTabs.map(tab => (
          <button
            key={tab.id}
            className={activeTab === tab.id ? 'active' : ''}
            onPointerEnter={() => {
              if (tab.id === 'alex') {
                loadAlexTeams()
                loadAlex()
              } else if (tab.id === 'settings') {
                loadSettings()
              }
            }}
            onClick={() => handleTabClick(tab.id)}
          >
            <Icon name={tab.id} /><span>{tab.mobileLabel}</span>
          </button>
        ))}
      </nav>
      {pushToast && (
        <div className="push-toast" role="status" aria-live="polite">
          {pushToast}
        </div>
      )}
    </div>
  )
}

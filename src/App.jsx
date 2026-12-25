import { enablePushNotifications } from './enablePush.js';
import { Component, useEffect, useState } from 'react'
import './App.css'
import { supabase } from './supabaseClient'
import { Today } from './components/Today'
import { Tasks } from './components/Tasks'
import { Notes } from './components/Notes'
import { Trackers } from './components/Trackers'
import { useLocalStorage } from './hooks/useLocalStorage'
import Alex from './components/Alex';

function createTemporaryId(type) {
  return `temp-${type}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`
}

const icons = {
  today: <><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 9h18"/></>,
  tasks: <><rect x="3" y="4" width="18" height="17" rx="3"/><path d="m7 12 3 3 7-7"/></>,
  notes: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></>,
  trackers: <><path d="M4 20V10M10 20V4M16 20v-7M22 20V7"/></>,
  invoices: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h10M7 11h10M7 15h6M7 18h4"/></>,
  alex: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></>,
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

const tabs = [
  { id: 'today', label: 'Today' },
  { id: 'tasks', label: 'Tasks & Time' },
  { id: 'notes', label: 'Notes & Ideas' },
  { id: 'trackers', label: 'Trackers' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'alex', label: 'Alex' },
]

function Invoices() {
  const invoiceUrl = `${import.meta.env.BASE_URL}invoice.html`

  return (
    <section className="invoice-view">
      <header className="invoice-header">
        <div>
          <p className="eyebrow">Business</p>
          <h1>Invoices</h1>
        </div>
        <a href={invoiceUrl} target="_blank" rel="noopener noreferrer">Open full page</a>
      </header>
      <iframe
        src={invoiceUrl}
        title="Invoice generator"
        style={{ width: '100%', height: 'calc(100vh - 140px)', minHeight: '720px', border: 0, display: 'block' }}
      />
    </section>
  )
}

function AuthScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState('login')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setSubmitting(true)
    setMessage('')
    const action = mode === 'login'
      ? supabase.auth.signInWithPassword({ email, password })
      : supabase.auth.signUp({ email, password })
    const { error } = await action
    if (error) setMessage(error.message)
    else if (mode === 'signup') setMessage('Account created. Check your email if confirmation is enabled.')
    setSubmitting(false)
  }

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand auth-brand"><span className="brand-mark">A</span><span>AlexLife</span></div>
        <div>
          <p className="eyebrow">Personal workspace</p>
          <h1>{mode === 'login' ? 'Welcome back' : 'Create account'}</h1>
        </div>
        <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required /></label>
        <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" minLength={6} required /></label>
        {message && <p className="auth-message">{message}</p>}
        <button className="auth-submit" type="submit" disabled={submitting}>{submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Sign up'}</button>
        <button className="auth-switch" type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMessage('') }}>
          {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </main>
  )
}

export default function App() {
  const [activeTab, setActiveTab] = useState('today')
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [tasks, setTasks] = useLocalStorage('alexlife.tasks', [])
  const [notes, setNotes] = useLocalStorage('alexlife.notes', [])
  const [trackers, setTrackers] = useLocalStorage('alexlife.trackers', [])
  const [syncError, setSyncError] = useState('')

  const handleEnablePush = async () => {
  try {
    const subscription = await enablePushNotifications();
    console.log('PUSH SUBSCRIPTION:', JSON.stringify(subscription));
    alert('Notifications enabled! Check console for subscription JSON.');
  } catch (err) {
    alert(err.message);
  }
};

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

  if (authLoading) return <div className="auth-shell"><div className="auth-loading">Loading...</div></div>
  if (!session) return <AuthScreen />

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">A</span><span>AlexLife</span></div>
        <nav aria-label="Primary navigation">
          {tabs.map(tab => (
            <button key={tab.id} className={activeTab === tab.id ? 'nav-item active' : 'nav-item'} onClick={() => setActiveTab(tab.id)}>
              <Icon name={tab.id} /><span>{tab.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="avatar">CN</div>
          <div><strong>Calvin</strong><small>Personal space</small></div>
          <button onClick={handleEnablePush} title="Enable Check-ins">🔔</button>
          <button className="logout-button" onClick={() => supabase.auth.signOut()} aria-label="Sign out">↗</button>
        </div>
      </aside>


      <main className="main-content">
        <button onClick={handleEnablePush}>Enable Check-ins</button>
        {syncError && <div className="sync-error">{syncError}</div>}
        <ErrorBoundary key={activeTab}>
          {activeTab === 'today' && <Today tasks={tasks} addTask={addTask} updateTask={updateTask} />}
          {activeTab === 'tasks' && <Tasks tasks={tasks} addTask={addTask} updateTask={updateTask} deleteTask={deleteTask} />}
          {activeTab === 'notes' && <Notes notes={notes} addNote={addNote} deleteNote={deleteNote} />}
          {activeTab === 'trackers' && <Trackers trackers={trackers} addTracker={addTracker} updateTracker={updateTracker} deleteTracker={deleteTracker} />}
          {activeTab === 'invoices' && <Invoices />}
          {activeTab === 'alex' && <Alex />}          
        </ErrorBoundary>
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {tabs.map(tab => (
          <button key={tab.id} className={activeTab === tab.id ? 'active' : ''} onClick={() => setActiveTab(tab.id)}>
            <Icon name={tab.id} /><span>{tab.id === 'tasks' ? 'Tasks' : tab.id === 'notes' ? 'Notes' : tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}


import { useEffect, useState } from 'react'
import './App.css'
import { supabase } from './supabaseClient'
import { Today } from './components/Today'
import { Tasks } from './components/Tasks'
import { Notes } from './components/Notes'
import { Trackers } from './components/Trackers'

const icons = {
  today: <><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 9h18"/></>,
  tasks: <><rect x="3" y="4" width="18" height="17" rx="3"/><path d="m7 12 3 3 7-7"/></>,
  notes: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></>,
  trackers: <><path d="M4 20V10M10 20V4M16 20v-7M22 20V7"/></>,
}

function Icon({ name }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>
}

const tabs = [
  { id: 'today', label: 'Today' },
  { id: 'tasks', label: 'Tasks & Time' },
  { id: 'notes', label: 'Notes & Ideas' },
  { id: 'trackers', label: 'Trackers' },
]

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
  const [tasks, setTasks] = useState([])
  const [notes, setNotes] = useState([])
  const [trackers, setTrackers] = useState([])
  const [syncError, setSyncError] = useState('')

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

  async function loadData() {
    const [taskResult, noteResult, trackerResult] = await Promise.all([
      supabase.from('tasks').select('*').order('created_at', { ascending: true }),
      supabase.from('notes').select('*').order('created_at', { ascending: false }),
      supabase.from('trackers').select('*').order('created_at', { ascending: true }),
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
    const { error } = await supabase.from('tasks').insert({ ...task, user_id: session.user.id })
    if (error) setSyncError(error.message)
  }

  async function updateTask(id, patch) {
    const { error } = await supabase.from('tasks').update(patch).eq('id', id)
    if (error) setSyncError(error.message)
  }

  async function deleteTask(id) {
    const { error } = await supabase.from('tasks').delete().eq('id', id)
    if (error) setSyncError(error.message)
  }

  async function addNote(note) {
    const { error } = await supabase.from('notes').insert({ ...note, user_id: session.user.id })
    if (error) setSyncError(error.message)
  }

  async function deleteNote(id) {
    const { error } = await supabase.from('notes').delete().eq('id', id)
    if (error) setSyncError(error.message)
  }

  async function addTracker(tracker) {
    const { error } = await supabase.from('trackers').insert({ ...tracker, user_id: session.user.id })
    if (error) setSyncError(error.message)
  }

  async function updateTracker(id, patch) {
    const { error } = await supabase.from('trackers').update(patch).eq('id', id)
    if (error) setSyncError(error.message)
  }

  async function deleteTracker(id) {
    const { error } = await supabase.from('trackers').delete().eq('id', id)
    if (error) setSyncError(error.message)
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
          <button className="logout-button" onClick={() => supabase.auth.signOut()} aria-label="Sign out">↗</button>
        </div>
      </aside>

      <main className="main-content">
        {syncError && <div className="sync-error">{syncError}</div>}
        {activeTab === 'today' && <Today tasks={tasks} addTask={addTask} updateTask={updateTask} />}
        {activeTab === 'tasks' && <Tasks tasks={tasks} addTask={addTask} updateTask={updateTask} deleteTask={deleteTask} />}
        {activeTab === 'notes' && <Notes notes={notes} addNote={addNote} deleteNote={deleteNote} />}
        {activeTab === 'trackers' && <Trackers trackers={trackers} addTracker={addTracker} updateTracker={updateTracker} deleteTracker={deleteTracker} />}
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

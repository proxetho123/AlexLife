import { useState } from 'react'

export function Today({ tasks, addTask, updateTask }) {
  const [quickAdd, setQuickAdd] = useState('')
  const [date] = useState(() =>
    new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  )

  function toggle(id) {
    const item = tasks.find(task => task.id === id)
    updateTask(id, { completed: !item.completed })
  }

  function addQuickItem(event) {
    event.preventDefault()
    const title = quickAdd.trim()
    if (!title) return
    addTask({ title, completed: false, priority: 'High', category: 'General', due_date: null })
    setQuickAdd('')
  }

  const openTasks = tasks.filter(task => !task.completed).length
  const priorities = tasks.filter(task => task.priority === 'High').slice(0, 3)

  return (
    <section className="page today-page">
      <header className="page-header">
        <div><p className="eyebrow">{date}</p><h1>Good morning, Calvin</h1></div>
        <div className="day-stat"><strong>{openTasks}</strong><span>open tasks</span></div>
      </header>

      <div className="today-grid">
        <div className="card priorities-card">
          <div className="card-heading"><div><p className="eyebrow">Focus</p><h2>Top 3 priorities</h2></div><span className="count">{priorities.filter(i => i.completed).length}/{priorities.length}</span></div>
          <div className="priority-list">
            {priorities.map((item, index) => (
              <button className={item.completed ? 'priority done' : 'priority'} key={item.id} onClick={() => toggle(item.id)}>
                <span className="priority-number">0{index + 1}</span>
                <span className="check" aria-hidden="true">{item.completed ? '✓' : ''}</span>
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card quick-card">
          <p className="eyebrow">Quick add</p>
          <h2>Capture a thought</h2>
          <form onSubmit={addQuickItem}>
            <input value={quickAdd} onChange={e => setQuickAdd(e.target.value)} placeholder="What's on your mind?" aria-label="Quick add" />
            <button type="submit" aria-label="Add priority">+</button>
          </form>
        </div>
      </div>
    </section>
  )
}

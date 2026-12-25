import { useState } from 'react'

export function Tasks({ tasks, addTask: onAddTask, updateTask, deleteTask }) {
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [priority, setPriority] = useState('Medium')
  const [category, setCategory] = useState('General')

  function addTask(event) {
    event.preventDefault()
    if (!title.trim()) return
    onAddTask({ title: title.trim(), due_date: dueDate || null, priority, category, completed: false })
    setTitle('')
    setDueDate('')
  }

  function toggle(id) {
    const task = tasks.find(item => item.id === id)
    updateTask(id, { completed: !task.completed })
  }

  return (
    <section className="page">
      <header className="page-header"><div><p className="eyebrow">Planning</p><h1>Tasks & Time</h1></div></header>
      <form className="task-form" onSubmit={addTask}>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Add a task..." aria-label="Task title" />
        <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} aria-label="Due date" />
        <select value={priority} onChange={e => setPriority(e.target.value)} aria-label="Priority">
          <option>High</option><option>Medium</option><option>Low</option>
        </select>
        <input value={category} onChange={e => setCategory(e.target.value)} aria-label="Category" />
        <button type="submit">Add task</button>
      </form>
      <div className="task-list">
        {tasks.map(task => (
          <div className={task.completed ? 'task-row completed' : 'task-row'} key={task.id}>
            <button className="task-check" onClick={() => toggle(task.id)} aria-label={`Mark ${task.title} ${task.completed ? 'incomplete' : 'complete'}`}>{task.completed ? '✓' : ''}</button>
            <div className="task-name"><strong>{task.title}</strong>{task.due_date && <span>{new Date(`${task.due_date}T12:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric' })}</span>}</div>
            <span className={`priority-badge ${task.priority.toLowerCase()}`}>{task.priority}</span>
            <button className="icon-button" onClick={() => deleteTask(task.id)} aria-label={`Delete ${task.title}`}>×</button>
          </div>
        ))}
      </div>
    </section>
  )
}

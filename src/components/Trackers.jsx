import { useState } from 'react'

export function Trackers({ trackers, addTracker: onAddTracker, updateTracker, deleteTracker }) {
  const [name, setName] = useState('')
  const [target, setTarget] = useState(10)
  const [unit, setUnit] = useState('')

  function addTracker(event) {
    event.preventDefault()
    if (!name.trim()) return
    onAddTracker({ name: name.trim(), value: 0, target: Number(target) || 1, unit: unit.trim() || 'times', color: '#9bc8ff' })
    setName(''); setUnit(''); setTarget(10)
  }

  function updateValue(id, value) {
    updateTracker(id, { value: Math.max(0, Number(value) || 0) })
  }

  return (
    <section className="page">
      <header className="page-header"><div><p className="eyebrow">Daily metrics</p><h1>Trackers & Metrics</h1></div></header>
      <div className="tracker-layout">
        <form className="card tracker-form" onSubmit={addTracker}>
          <p className="eyebrow">New tracker</p><h2>Create a metric</h2>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" aria-label="Tracker name" />
          <div className="split-fields"><input type="number" value={target} onChange={e => setTarget(e.target.value)} placeholder="Target" aria-label="Target" /><input value={unit} onChange={e => setUnit(e.target.value)} placeholder="Unit" aria-label="Unit" /></div>
          <button type="submit">Add tracker</button>
        </form>
        <div className="tracker-grid">
          {trackers.map(tracker => {
            const percent = Math.min(100, Math.round(tracker.value / tracker.target * 100))
            return (
              <article className="tracker-card" key={tracker.id}>
                <div className="tracker-top"><div><p>{tracker.name}</p><strong>{tracker.value} <span>/ {tracker.target} {tracker.unit}</span></strong></div><button onClick={() => deleteTracker(tracker.id)} aria-label={`Delete ${tracker.name}`}>×</button></div>
                <div className="progress"><span style={{ width: `${percent}%`, background: tracker.color }} /></div>
                <div className="tracker-actions"><span>{percent}% complete</span><input type="number" min="0" value={tracker.value} onChange={e => updateValue(tracker.id, e.target.value)} aria-label={`Update ${tracker.name}`} /></div>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

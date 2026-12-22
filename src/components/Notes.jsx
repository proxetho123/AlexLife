import { useState } from 'react'

export function Notes({ notes, addNote: onAddNote, deleteNote }) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [search, setSearch] = useState('')

  function addNote(event) {
    event.preventDefault()
    if (!title.trim() && !body.trim()) return
    onAddNote({ title: title.trim() || 'Untitled', body: body.trim(), tags: tags.split(',').map(t => t.trim()).filter(Boolean) })
    setTitle(''); setBody(''); setTags('')
  }

  const filtered = notes.filter(note =>
    `${note.title} ${note.body} ${note.tags.join(' ')}`.toLowerCase().includes(search.toLower())
  )

  return (
    <section className="page">
      <header className="page-header"><div><p className="eyebrow">Library</p><h1>Notes & Ideas</h1></div></header>
      <div className="notes-layout">
        <form className="card note-form" onSubmit={addNote}>
          <p className="eyebrow">Fast note</p>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Note title" aria-label="Note title" />
          <textarea value={body} onChange={e => setBody(e.target.value)} placeholder="Write something..." aria-label="Note body" />
          <input value={tags} onChange={e => setTags(e.target.value)} placeholder="Tags (comma separated)" aria-label="Tags" />
          <button type="submit">Save note</button>
        </form>
        <div className="notes-feed">
          <div className="search-box"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search notes..." aria-label="Search notes" /></div>
          <div className="note-grid">
            {filtered.map(note => (
              <article className="note-card" key={note.id}>
                <div className="note-meta"><span>{note.created_at ? new Date(note.created_at).toLocaleDateString() : 'Today'}</span><button onClick={() => deleteNote(note.id)} aria-label={`Delete ${note.title}`}>×</button></div>
                <h2>{note.title}</h2><p>{note.body}</p>
                <div className="tag-row">{note.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

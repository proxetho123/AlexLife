import { useState } from 'react'

function normalizeTags(tags) {
  if (Array.isArray(tags)) return tags.filter(tag => typeof tag === 'string')
  if (typeof tags === 'string') return tags.split(',').map(tag => tag.trim()).filter(Boolean)
  return []
}

function normalizeText(value) {
  return typeof value === 'string' ? value : ''
}

function formatNoteDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return 'Today'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString() : 'Today'
}

export function Notes({ notes, addNote: onAddNote, deleteNote }) {
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const [search, setSearch] = useState('')
  const noteList = Array.isArray(notes) ? notes : []

  function addNote(event) {
    event.preventDefault()
    if (!content.trim()) return
    onAddNote({ content: content.trim(), tags: tags.split(',').map(tag => tag.trim()).filter(Boolean) })
    setContent('')
    setTags('')
  }

  const filtered = noteList.filter(note => {
    if (!note || typeof note !== 'object') return false
    const noteContent = normalizeText(note.content)
    const noteTags = normalizeTags(note.tags)
    return `${noteContent} ${noteTags.join(' ')}`.toLowerCase().includes(search.toLowerCase())
  })

  return (
    <section className="page">
      <header className="page-header"><div><p className="eyebrow">Library</p><h1>Notes & Ideas</h1></div></header>
      <div className="notes-layout">
        <form className="card note-form" onSubmit={addNote}>
          <p className="eyebrow">Fast note</p>
          <textarea value={content} onChange={e => setContent(e.target.value)} placeholder="Write something..." aria-label="Note content" />
          <input value={tags} onChange={e => setTags(e.target.value)} placeholder="Tags (comma separated)" aria-label="Tags" />
          <button type="submit">Save note</button>
        </form>
        <div className="notes-feed">
          <div className="search-box"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search notes..." aria-label="Search notes" /></div>
          <div className="note-grid">
            {filtered.map((note, index) => (
              <article className="note-card" key={normalizeText(note.id) || `note-${index}`}>
                <div className="note-meta"><span>{formatNoteDate(note.created_at)}</span><button onClick={() => deleteNote(note.id)} aria-label="Delete note">×</button></div>
                <p>{normalizeText(note.content)}</p>
                <div className="tag-row">{normalizeTags(note.tags).map((tag, tagIndex) => <span key={`${tag}-${tagIndex}`}>#{normalizeText(tag)}</span>)}</div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

import { useEffect, useState } from 'react';
import { createPinnedMemory } from '../utils/pinnedMemory';

export default function PinnedMemoryModal({
  title = 'Pinned Memory',
  items,
  onChange,
  onClose,
}) {
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  function resetDraft() {
    setDraft('');
    setEditingId(null);
  }

  function handleSubmit(event) {
    event.preventEvent?.();
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    if (editingId) {
      onChange(items.map((item) => item.id === editingId ? { ...item, text } : item));
    } else {
      onChange([...items, createPinnedMemory(text)]);
    }
    resetDraft();
  }

  function deleteItem(id) {
    onChange(items.filter((item) => item.id !== id));
  }

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={styles.backdrop}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        style={styles.card}
      >
        <div style={styles.header}>
          <div>
            <p style={styles.eyebrow}>Pinned Context</p>
            <h2 style={styles.title}>{title}</h2>
          </div>
          <button type="button" onClick={onClose} style={styles.closeBtn} title="Close" aria-label="Close memory">×</button>
        </div>

        <div style={styles.body}>
          <div style={styles.list}>
            {items.length === 0 ? (
              <div style={styles.empty}>No pinned facts yet.</div>
            ) : items.map((item) => (
              <div key={item.id} style={{ ...styles.item, opacity: item.enabled ? 1 : 0.55 }}>
                <label style={styles.toggle}>
                  <input
                    type="checkbox"
                    checked={item.enabled !== false}
                    onChange={() => onChange(items.map((entry) =>
                      entry.id === item.id ? { ...entry, enabled: entry.enabled === false } : entry
                    ))}
                    style={{ accentColor: '#c97a40' }}
                  />
                </label>
                <div style={styles.itemText}>{item.text}</div>
                <button
                  type="button"
                  onClick={() => { setEditingId(item.id); setDraft(item.text); }}
                  style={styles.itemBtn}
                >
                  Edit
                </button>
                <button type="button" onClick={() => deleteItem(item.id)} style={styles.itemBtn} title="Delete">
                  ×
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} style={styles.form}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={editingId ? 'Edit pinned fact...' : 'Add a pinned fact...'}
              style={styles.input}
              autoFocus
            />
            <div style={styles.actions}>
              {editingId && (
                <button type="button" onClick={resetDraft} style={styles.secondaryBtn}>Cancel</button>
              )}
              <button type="submit" disabled={!draft.trim()} style={styles.primaryBtn}>
                {editingId ? 'Save' : 'Pin'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0, 0, 0, 0.65)',
    backdropFilter: 'blur(4px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '80dvh',
    borderRadius: 14,
    background: 'var(--panel, #1e1915)',
    border: '1px solid var(--line, rgba(232,224,210,0.14))',
    boxShadow: '0 18px 48px rgba(0, 0, 0, 0.48)',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: '16px 18px',
    borderBottom: '1px solid var(--line, rgba(232,224,210,0.12))',
  },
  eyebrow: { margin: '0 0 3px', color: 'var(--accent-warm, #c97a40)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.12em' },
  title: { margin: 0, fontSize: 18, color: 'var(--text, #ede6d8)' },
  closeBtn: { width: 28, height: 28, border: 0, borderRadius: '50%', background: 'transparent', color: 'var(--muted, #a39787)', cursor: 'pointer', fontSize: 18 },
  body: { display: 'flex', flexDirection: 'column', gap: 12, padding: 18 },
  list: { display: 'flex', flexDirection: 'column', gap: 7, maxHeight: '42dvh', overflowY: 'auto' },
  empty: { padding: '14px 0', color: 'var(--muted, #a39787)', fontSize: 12, textAlign: 'center' },
  item: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 42, padding: '7px 8px', borderRadius: 9, border: '1px solid var(--line, rgba(232,224,210,0.12))', background: '#171310' },
  toggle: { display: 'grid', placeItems: 'center' },
  itemText: { flex: 1, minWidth: 0, color: 'var(--text, #ede6d8)', fontSize: 12, lineHeight: 1.4, overflowWrap: 'anywhere' },
  itemBtn: { border: 0, background: 'transparent', color: 'var(--muted, #a39787)', cursor: 'pointer', fontSize: 12 },
  form: { display: 'flex', gap: 8 },
  input: { flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 9, border: '1px solid var(--line, rgba(232,224,210,0.14))', background: '#14100d', color: 'var(--text, #ede6d8)', fontSize: 13, outline: 'none' },
  actions: { display: 'flex', gap: 6 },
  primaryBtn: { padding: '9px 12px', borderRadius: 9, border: '1px solid rgba(201,122,64,0.45)', background: 'rgba(201,122,64,0.16)', color: '#f4efe6', fontSize: 12, fontWeight: 700, cursor: 'pointer' },
  secondaryBtn: { padding: '9px 12px', borderRadius: 9, border: '1px solid var(--line, rgba(232,224,210,0.14))', background: 'transparent', color: 'var(--muted, #a39787)', fontSize: 12, cursor: 'pointer' },
};

import { useEffect, useRef, useState } from 'react';

export default function Alex() {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: 'Hey! I’m Alex. Ask me anything or log a quick check-in—I’ll automatically switch models in the background if one runs out.',
      modelUsed: 'Auto Fallback',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState([]);
  const [activeModel, setActiveModel] = useState('Auto Fallback');
  const bottomRef = useRef(null);

  useEffect(() => {
    fetch('/api/chat')
      .then((r) => r.json())
      .then((d) => setModels(d.models || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessage(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    const nextMessages = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages.map(({ role, content }) => ({ role, content })),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `Error: ${data.error || 'Could not reach any AI model.'}`,
            modelUsed: 'Unavailable',
          },
        ]);
      } else {
        setActiveModel(data.modelUsed);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.reply,
            modelUsed: data.modelUsed,
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: 'Network error. Please try again.',
          modelUsed: 'Offline',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.wrapper}>
      {/* Header + Fallback List */}
      <div style={styles.header}>
        <div>
          <strong style={{ fontSize: 15 }}>Alex</strong>
          <div style={styles.sub}>Active: {activeModel}</div>
        </div>
        <div style={styles.modelList}>
          {models.map((m) => (
            <span
              key={m.id}
              style={{
                ...styles.badge,
                opacity: m.configured ? 1 : 0.4,
                borderColor: activeModel === m.label ? '#22c55e' : '#334155',
              }}
              title={m.configured ? 'Ready in fallback list' : 'API key missing in Vercel'}
            >
              {m.label}
            </span>
          ))}
        </div>
      </div>

      {/* Chat Messages */}
      <div style={styles.messages}>
        {messages.map((msg, i) => (
          <div
            key={i}
            style={{
              ...styles.row,
              justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
            }}
          >
            <div
              style={{
                ...styles.bubble,
                background: msg.role === 'user' ? '#2563eb' : '#1e293b',
              }}
            >
              <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
              {msg.role === 'assistant' && msg.modelUsed && (
                <div style={styles.modelTag}>{msg.modelUsed}</div>
              )}
            </div>
          </div>
        ))}
        {loading && <div style={styles.thinking}>Alex is thinking…</div>}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form onSubmit={sendMessage} style={styles.form}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message Alex..."
          style={styles.input}
        />
        <button type="submit" disabled={loading || !input.trim()} style={styles.button}>
          Send
        </button>
      </form>
    </div>
  );
}

const styles = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    height: 460,
    border: '1px solid #334155',
    borderRadius: 12,
    background: '#0f172a',
    color: '#f8fafc',
    overflow: 'hidden',
    fontFamily: 'system-ui, -apple-system, sans-serif',
  },
  header: {
    padding: '10px 14px',
    borderBottom: '1px solid #1e293b',
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  sub: { fontSize: 12, color: '#94a3b8' },
  modelList: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  badge: {
    fontSize: 11,
    padding: '2px 8px',
    borderRadius: 999,
    border: '1px solid #334155',
    color: '#cbd5e1',
  },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  row: { display: 'flex' },
  bubble: {
    maxWidth: '82%',
    padding: '8px 12px',
    borderRadius: 12,
    fontSize: 14,
    lineHeight: 1.4,
  },
  modelTag: { fontSize: 10, color: '#94a3b8', marginTop: 4 },
  thinking: { fontSize: 12, color: '#94a3b8', paddingLeft: 4 },
  form: {
    display: 'flex',
    gap: 8,
    padding: 10,
    borderTop: '1px solid #1e293b',
  },
  input: {
    flex: 1,
    padding: '10px 12px',
    borderRadius: 8,
    border: '1px solid #334155',
    background: '#1e293b',
    color: '#f8fafc',
    outline: 'none',
    fontSize: 14,
  },
  button: {
    padding: '0 16px',
    borderRadius: 8,
    border: 'none',
    background: '#2563eb',
    color: '#fff',
    fontWeight: 600,
    cursor: 'pointer',
  },
};

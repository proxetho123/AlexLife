import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'alexlife.alex.chats.v1';

const WELCOME_MSG = {
  role: 'assistant',
  content:
    "Hey! I'm Alex. Ask me anything or log a quick check-in—I'll automatically switch models in the background if one runs out.",
  model: 'Auto Fallback',
};

function createNewChat() {
  return {
    id: crypto.randomUUID?.() ?? `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: 'New chat',
    updatedAt: Date.now(),
    messages: [WELCOME_MSG],
  };
}

function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore corrupted storage
  }
  return [createNewChat()];
}

export default function Alex() {
  const [chats, setChats] = useState(loadChats);
  const [activeChatId, setActiveChatId] = useState(() => loadChats()[0].id);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState([]);
  const [activeModel, setActiveModel] = useState('Auto Fallback');
  const bottomRef = useRef(null);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? chats[0];

  // Save chats to localStorage whenever they change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    } catch {
      // ignore quota errors
    }
  }, [chats]);

  // Fetch available model pills from /api/chat
  useEffect(() => {
    fetch('/api/chat')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.models) setModels(data.models);
      })
      .catch(() => {});
  }, []);

  // Scroll to bottom on new message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages?.length, loading]);

  function handleNewChat() {
    const next = createNewChat();
    setChats((prev) => [next, ...prev]);
    setActiveChatId(next.id);
    setActiveModel('Auto Fallback');
    setInput('');
  }

  function handleDeleteChat(e, id) {
    e.stopPropagation();
    setChats((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createNewChat();
        setActiveChatId(fresh.id);
        return [fresh];
      }
      if (activeChatId === id) {
        setActiveChatId(remaining[0].id);
      }
      return remaining;
    });
  }

  async function sendMessage(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading || !activeChat) return;

    const userMsg = { role: 'user', content: text };
    const updatedMessages = [...activeChat.messages, userMsg];
    const isFirstUserMsg = activeChat.title === 'New chat';
    const nextTitle = isFirstUserMsg
      ? text.length > 32
        ? `${text.slice(0, 32)}…`
        : text
      : activeChat.title;

    setInput('');
    setLoading(true);
    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChat.id
          ? { ...c, title: nextTitle, updatedAt: Date.now(), messages: updatedMessages }
          : c
      )
    );

    try {
      const payload = updatedMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map(({ role, content }) => ({ role, content }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: payload }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const errMsg = {
          role: 'assistant',
          content: `Error: ${data.error || 'Request failed.'}`,
          model: 'Unavailable',
        };
        setChats((prev) =>
          prev.map((c) =>
            c.id === activeChat.id
              ? { ...c, updatedAt: Date.now(), messages: [...updatedMessages, errMsg] }
              : c
          )
        );
        return;
      }

      const usedModel = data.model || 'Auto Fallback';
      setActiveModel(usedModel);

      const aiMsg = {
        role: 'assistant',
        content: data.reply,
        model: usedModel,
      };
      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChat.id
            ? { ...c, updatedAt: Date.now(), messages: [...updatedMessages, aiMsg] }
            : c
        )
      );
    } catch (err) {
      const errMsg = {
        role: 'assistant',
        content: `Network error: ${err.message}`,
        model: 'Offline',
      };
      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChat.id
            ? { ...c, updatedAt: Date.now(), messages: [...updatedMessages, errMsg] }
            : c
        )
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.wrapper}>
      {/* Main Chat Area */}
      <section style={styles.chatPanel}>
        <header style={styles.header}>
          <div>
            <div style={styles.titleRow}>
              <h2 style={styles.title}>Alex</h2>
              <span style={styles.activeBadge}>Active: {activeModel}</span>
            </div>
            <div style={styles.pillsRow}>
              {models.map((m) => (
                <span
                  key={m.id}
                  style={{
                    ...styles.pill,
                    opacity: m.available ? 1 : 0.4,
                    borderColor:
                      activeModel === m.label ? '#3b82f6' : 'rgba(255,255,255,0.14)',
                    color: activeModel === m.label ? '#93c5fd' : '#cbd5e1',
                  }}
                >
                  {m.label}
                </span>
              ))}
            </div>
          </div>
        </header>

        <div style={styles.messages}>
          {activeChat?.messages.map((msg, i) => (
            <div
              key={i}
              style={{
                ...styles.bubble,
                ...(msg.role === 'user' ? styles.userBubble : styles.aiBubble),
              }}
            >
              <div style={styles.bubbleText}>{msg.content}</div>
              {msg.model && msg.role === 'assistant' && (
                <div style={styles.modelTag}>{msg.model}</div>
              )}
            </div>
          ))}
          {loading && (
            <div style={{ ...styles.bubble, ...styles.aiBubble, opacity: 0.7 }}>
              Thinking…
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={sendMessage} style={styles.inputBar}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Message Alex..."
            style={styles.input}
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()} style={styles.sendBtn}>
            Send
          </button>
        </form>
      </section>

      {/* Right Chat History Sidebar */}
      <aside style={styles.historyPanel}>
        <button type="button" onClick={handleNewChat} style={styles.newChatBtn}>
          + New chat
        </button>

        <div style={styles.historyLabel}>History</div>

        <div style={styles.historyList}>
          {chats.map((chat) => {
            const isActive = chat.id === activeChat?.id;
            return (
              <div
                key={chat.id}
                onClick={() => setActiveChatId(chat.id)}
                style={{
                  ...styles.historyItem,
                  ...(isActive ? styles.historyItemActive : {}),
                }}
                title={chat.title}
              >
                <span style={styles.historyTitle}>{chat.title}</span>
                <button
                  type="button"
                  onClick={(e) => handleDeleteChat(e, chat.id)}
                  style={styles.deleteBtn}
                  aria-label="Delete chat"
                  title="Delete chat"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

const styles = {
  wrapper: {
    display: 'flex',
    gap: '12px',
    height: 'calc(100vh - 64px)',
    minHeight: '520px',
    width: '100%',
    boxSizing: 'border-box',
  },
  chatPanel: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    background: '#0f172a',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: '14px',
    overflow: 'hidden',
  },
  header: {
    padding: '12px 16px',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
    background: '#111827',
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    marginBottom: '8px',
  },
  title: {
    margin: 0,
    fontSize: '18px',
    color: '#f8fafc',
  },
  activeBadge: {
    fontSize: '12px',
    color: '#94a3b8',
  },
  pillsRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
  },
  pill: {
    fontSize: '11px',
    padding: '3px 10px',
    borderRadius: '999px',
    border: '1px solid rgba(255,255,255,0.14)',
    background: 'rgba(255,255,255,0.04)',
  },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  bubble: {
    maxWidth: '78%',
    padding: '10px 14px',
    borderRadius: '12px',
    fontSize: '14px',
    lineHeight: 1.5,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  userBubble: {
    alignSelf: 'flex-end',
    background: '#2563eb',
    color: '#ffffff',
  },
  aiBubble: {
    alignSelf: 'flex-start',
    background: '#1e293b',
    color: '#e2e8f0',
    border: '1px solid rgba(255,255,255,0.06)',
  },
  bubbleText: {
    margin: 0,
  },
  modelTag: {
    marginTop: '6px',
    fontSize: '11px',
    color: '#94a3b8',
  },
  inputBar: {
    display: 'flex',
    gap: '8px',
    padding: '12px 16px',
    borderTop: '1px solid rgba(255,255,255,0.08)',
    background: '#111827',
  },
  input: {
    flex: 1,
    padding: '10px 14px',
    borderRadius: '10px',
    border: '1px solid rgba(255,255,255,0.14)',
    background: '#0f172a',
    color: '#f8fafc',
    fontSize: '14px',
    outline: 'none',
  },
  sendBtn: {
    padding: '10px 18px',
    borderRadius: '10px',
    border: 'none',
    background: '#2563eb',
    color: '#ffffff',
    fontWeight: 600,
    cursor: 'pointer',
  },
  historyPanel: {
    width: '250px',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    background: '#0f172a',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: '14px',
    padding: '12px',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
  newChatBtn: {
    width: '100%',
    padding: '10px 12px',
    borderRadius: '10px',
    border: '1px solid rgba(59,130,246,0.5)',
    background: 'rgba(37,99,235,0.16)',
    color: '#bfdbfe',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    marginBottom: '14px',
  },
  historyLabel: {
    fontSize: '11px',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    color: '#64748b',
    marginBottom: '8px',
    paddingLeft: '4px',
  },
  historyList: {
    flex: 1,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  historyItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '6px',
    padding: '8px 10px',
    borderRadius: '8px',
    cursor: 'pointer',
    color: '#cbd5e1',
    fontSize: '13px',
    border: '1px solid transparent',
  },
  historyItemActive: {
    background: 'rgba(255,255,255,0.08)',
    color: '#ffffff',
    border: '1px solid rgba(255,255,255,0.12)',
  },
  historyTitle: {
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  deleteBtn: {
    background: 'transparent',
    border: 'none',
    color: '#64748b',
    fontSize: '16px',
    lineHeight: 1,
    cursor: 'pointer',
    padding: '0 4px',
  },
};

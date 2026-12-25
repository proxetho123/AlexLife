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
                      activeModel === m.label ? 'var(--accent, #6b8e67)' : 'var(--line, rgba(232, 224, 210, 0.14))',
                    background:
                      activeModel === m.label ? 'rgba(58, 77, 57, 0.35)' : 'rgba(232, 224, 210, 0.04)',
                    color: activeModel === m.label ? '#dce7d9' : '#c7bcab',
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
    fontFamily: 'inherit',
  },
  chatPanel: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--panel, #1e1915)',
    border: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    borderRadius: '16px',
    overflow: 'hidden',
  },
  header: {
    padding: '14px 18px',
    borderBottom: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    background: '#1a1512',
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
    fontWeight: 600,
    letterSpacing: '-0.02em',
    color: 'var(--text, #ede6d8)',
  },
  activeBadge: {
    fontSize: '12px',
    color: 'var(--muted, #a39787)',
  },
  pillsRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
  },
  pill: {
    fontSize: '11px',
    padding: '4px 11px',
    borderRadius: '999px',
    border: '1px solid var(--line, rgba(232, 224, 210, 0.14))',
    background: 'rgba(232, 224, 210, 0.04)',
    color: '#c7bcab',
  },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  bubble: {
    maxWidth: '76%',
    padding: '12px 16px',
    borderRadius: '14px',
    fontSize: '14px',
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  userBubble: {
    alignSelf: 'flex-end',
    background: '#3a4d39',
    color: '#f4efe6',
    border: '1px solid rgba(107, 142, 103, 0.35)',
  },
  aiBubble: {
    alignSelf: 'flex-start',
    background: 'var(--panel-2, #26201b)',
    color: 'var(--text, #ede6d8)',
    border: '1px solid rgba(232, 224, 210, 0.07)',
  },
  bubbleText: {
    margin: 0,
  },
  modelTag: {
    marginTop: '6px',
    fontSize: '11px',
    color: 'var(--muted, #a39787)',
  },
  inputBar: {
    display: 'flex',
    gap: '8px',
    padding: '14px 18px',
    borderTop: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    background: '#1a1512',
  },
  input: {
    flex: 1,
    padding: '11px 15px',
    borderRadius: '12px',
    border: '1px solid rgba(232, 224, 210, 0.14)',
    background: '#14100d',
    color: 'var(--text, #ede6d8)',
    fontSize: '14px',
    outline: 'none',
  },
  sendBtn: {
    padding: '10px 20px',
    borderRadius: '12px',
    border: '1px solid rgba(201, 122, 64, 0.35)',
    background: 'var(--accent-warm, #c97a40)',
    color: '#16120f',
    fontWeight: 600,
    cursor: 'pointer',
  },
  historyPanel: {
    width: '250px',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--panel, #1e1915)',
    border: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    borderRadius: '16px',
    padding: '14px',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
  newChatBtn: {
    width: '100%',
    padding: '10px 12px',
    borderRadius: '12px',
    border: '1px solid rgba(107, 142, 103, 0.45)',
    background: 'rgba(58, 77, 57, 0.35)',
    color: '#dce7d9',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    marginBottom: '14px',
  },
  historyLabel: {
    fontSize: '11px',
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#8c8070',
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
    padding: '9px 11px',
    borderRadius: '10px',
    cursor: 'pointer',
    color: '#c7bcab',
    fontSize: '13px',
    border: '1px solid transparent',
  },
  historyItemActive: {
    background: 'rgba(232, 224, 210, 0.08)',
    color: 'var(--text, #ede6d8)',
    border: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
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
    color: '#8c8070',
    fontSize: '16px',
    lineHeight: 1,
    cursor: 'pointer',
    padding: '0 4px',
  },
};

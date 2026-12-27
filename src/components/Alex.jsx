import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { copyText } from '../utils/clipboard';
import { createSseReader } from '../utils/streamChat';
import { buildPinnedContext, loadPinnedMemory, savePinnedMemory, createPinnedMemory } from '../utils/pinnedMemory';
import { readTextFile, extractPdfText, resizeImageFile, buildAttachmentContext } from '../utils/attachments';
import PinnedMemoryModal from './PinnedMemoryModal';
import CodeBlock from './CodeBlock';

const STORAGE_KEY = 'alexlife.alex.chats.v1';
const DAILY_MEMORY_KEY = 'alexlife.memory.daily.v1';

function CopyIcon({ checked = false }) {
  return checked ? (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 17v5" />
      <path d="M5 3h14l-2 6v3l3 3H4l3-3V9Z" />
    </svg>
  );
}

const WELCOME_MSG = {
  id: 'welcome-msg',
  role: 'assistant',
  content:
    "Hey! I'm Alex. Ask me anything or log a quick check-in. I'll automatically switch models in the background if one runs out.",
  model: 'Auto Fallback',
};

function makeId(prefix = 'id') {
  return crypto.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createNewChat() {
  return {
    id: makeId('chat'),
    title: 'New chat',
    updatedAt: Date.now(),
    messages: [WELCOME_MSG],
  };
}

function normalizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) return [WELCOME_MSG];
  return rawMessages.map((m, idx) => ({
    ...m,
    id: m?.id || `msg-${idx}-${m?.role || 'item'}`,
  }));
}

function loadLocalChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const seen = new Set();
        const cleaned = [];
        for (const c of parsed) {
          if (!c?.id || seen.has(c.id)) continue;
          seen.add(c.id);
          cleaned.push({
            ...c,
            title: c.title || 'New chat',
            updatedAt: Number.isFinite(Number(c.updatedAt)) ? Number(c.updatedAt) : Date.now(),
            messages: normalizeMessages(c.messages),
          });
        }
        if (cleaned.length > 0) {
          return cleaned.sort((a, b) => b.updatedAt - a.updatedAt);
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return [createNewChat()];
}

function renderInline(text) {
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|`([^`\n]+)`|\*\*([^*]+)\*\*|\*([^*\n]+)\*|(https?:\/\/[^\s]+)/gi;
  const nodes = [];
  let lastIndex = 0;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));

    if (match[1] && match[2]) {
      nodes.push(
        <a key={`link-${match.index}`} href={match[2]} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-warm, #c97a40)', textDecoration: 'underline', textUnderlineOffset: '2px' }}>
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      nodes.push(
        <code key={`code-${match.index}`} style={{ background: 'rgba(232, 224, 210, 0.08)', padding: '1px 5px', borderRadius: '4px', fontSize: '0.92em' }}>
          {match[3]}
        </code>
      );
    } else if (match[4]) {
      nodes.push(<strong key={`bold-${match.index}`} style={{ fontWeight: 700, color: '#f4efe6' }}>{match[4]}</strong>);
    } else if (match[5]) {
      nodes.push(<em key={`italic-${match.index}`}>{match[5]}</em>);
    } else if (match[6]) {
      let url = match[6];
      let trailing = '';
      while (/[.,;!?)\]}]+$/.test(url)) {
        trailing = url.slice(-1) + trailing;
        url = url.slice(0, -1);
      }
      nodes.push(
        <a key={`url-${match.index}`} href={url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-warm, #c97a40)', textDecoration: 'underline', textUnderlineOffset: '2px' }}>
          {url}
        </a>
      );
      if (trailing) nodes.push(trailing);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function FormattedMessage({ content }) {
  if (!content) return null;

  const segments = [];
  const fencePattern = /```([a-zA-Z0-9_-]*)[^\S\r\n]*(?:\r?\n|^)([\s\S]*?)(?:```|$)/g;
  let lastIndex = 0;
  let match;

  while ((match = fencePattern.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: content.slice(lastIndex, match.index) });
    }
    segments.push({
      type: 'code',
      language: match[1] || 'code',
      code: match[2].replace(/^\r?\n/, '').replace(/\r?\n$/, ''),
    });
    lastIndex = fencePattern.lastIndex;
  }

  if (lastIndex < content.length) {
    segments.push({ type: 'text', text: content.slice(lastIndex) });
  }

  if (segments.length === 0) segments.push({ type: 'text', text: content });

  return (
    <div style={{ margin: 0 }}>
      {segments.map((segment, segmentIndex) => {
        if (segment.type === 'code') {
          return (
            <CodeBlock
              key={`code-${segmentIndex}`}
              language={segment.language}
              code={segment.code}
            />
          );
        }

        const lines = segment.text.split(/\r?\n/);
        return lines.map((line, i) => {
          const trimmed = line.trim();

          if (/^(\*{3,}|-{3,})$/.test(trimmed)) {
            return (
              <hr
                key={`${segmentIndex}-${i}`}
                style={{
                  border: 'none',
                  borderTop: '1px solid rgba(232, 224, 210, 0.14)',
                  margin: '10px 0',
                }}
              />
            );
          }

          const headingMatch = trimmed.match(/^#{1,6}\s+(.*)$/);
          if (headingMatch) {
            return (
              <div
                key={`${segmentIndex}-${i}`}
                style={{
                  fontWeight: 700,
                  fontSize: '15px',
                  color: '#f4efe6',
                  marginTop: i === 0 ? 0 : '10px',
                  marginBottom: '4px',
                }}
              >
                {renderInline(headingMatch[1])}
              </div>
            );
          }

          const bulletMatch = line.match(/^\s*[*-]\s+(.*)$/);
          if (bulletMatch) {
            return (
              <div key={`${segmentIndex}-${i}`} style={{ display: 'flex', gap: '8px', paddingLeft: '4px' }}>
                <span style={{ color: '#c97a40' }}>•</span>
                <span>{renderInline(bulletMatch[1])}</span>
              </div>
            );
          }

          if (!trimmed) {
            return <div key={`${segmentIndex}-${i}`} style={{ height: '8px' }} />;
          }

          return <div key={`${segmentIndex}-${i}`}>{renderInline(line)}</div>;
        });
      })}
    </div>
  );
}

function formatTime(isoOrDate) {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-SG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export default function Alex({ sidebarOpen = true, onOpenSidebar }) {
  const initialChatsRef = useRef(null);
  if (!initialChatsRef.current) initialChatsRef.current = loadLocalChats();

  const [chats, setChats] = useState(initialChatsRef.current);
  const [activeChatId, setActiveChatId] = useState(initialChatsRef.current[0].id);
  const [userId, setUserId] = useState(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState([]);
  const [activeModel, setActiveModel] = useState('Auto Fallback');
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 760);
  const [showHistory, setShowHistory] = useState(() => window.innerWidth > 760);
  const [copiedMessageKey, setCopiedMessageKey] = useState('');
  const [editingMessageKey, setEditingMessageKey] = useState('');
  const [editDraft, setEditDraft] = useState('');
  const [hoveredMessageKey, setHoveredMessageKey] = useState('');
  const [showMemory, setShowMemory] = useState(false);
  const [pinnedMemory, setPinnedMemory] = useState(() => loadPinnedMemory(DAILY_MEMORY_KEY));
  const [attachments, setAttachments] = useState([]);
  const [attachmentNotice, setAttachmentNotice] = useState('');

  const bottomRef = useRef(null);
  const textareaRef = useRef(null);
  const attachmentInputRef = useRef(null);
  const abortControllerRef = useRef(null);
  const isStreamingRef = useRef(false);
  const userIdRef = useRef(null);
  const activeChatIdRef = useRef(activeChatId);
  const deletedIdsRef = useRef(new Set());
  const syncedDoneIdsRef = useRef(new Set());
  const syncTimerRef = useRef(null);

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? chats[0];

  const lastUsedModel =
    activeModel && activeModel !== 'Auto Fallback'
      ? activeModel
      : [...(activeChat?.messages || [])]
        .reverse()
        .find((msg) => msg.role === 'assistant' && msg.model && msg.model !== 'Auto Fallback')
        ?.model || null;

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 760);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    savePinnedMemory(DAILY_MEMORY_KEY, pinnedMemory);
  }, [pinnedMemory]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input, activeChatId]);

  async function syncChatToSupabase(chat, uidOverride = null) {
    const uid = uidOverride || userIdRef.current;
    if (!uid || !chat || deletedIdsRef.current.has(chat.id)) return;

    const { error } = await supabase.from('alex_chats').upsert({
      id: chat.id,
      user_id: uid,
      title: chat.title || 'New chat',
      messages: chat.messages || [WELCOME_MSG],
      updated_at: new Date(chat.updatedAt || Date.now()).toISOString(),
    });
    if (error) console.error('Supabase sync error:', error.message);
  }

  // Load & live-sync chats from Supabase once per authenticated user (no activeChatId dep)
  useEffect(() => {
    let mounted = true;
    let channel = null;
    let removeFocus = null;
    let removeAuth = null;

    async function fetchChats(uid, { skipWhileStreaming = false } = {}) {
      if (!uid || !mounted) return;
      if (skipWhileStreaming && isStreamingRef.current) return;

      const { data, error } = await supabase
        .from('alex_chats')
        .select('id, title, messages, updated_at')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false });

      if (error || !mounted || !Array.isArray(data)) {
        if (error) console.error('Supabase load error:', error.message);
        return;
      }

      const mapped = data
        .filter((row) => row?.id && !deletedIdsRef.current.has(row.id))
        .map((row) => ({
          id: row.id,
          title: row.title || 'New chat',
          messages: normalizeMessages(row.messages),
          updatedAt: new Date(row.updated_at).getTime() || Date.now(),
        }));

      setChats((prev) => {
        const filteredPrev = prev.filter((c) => !deletedIdsRef.current.has(c.id));
        const byId = new Map(mapped.map((c) => [c.id, c]));

        for (const localChat of filteredPrev) {
          const remoteChat = byId.get(localChat.id);
          if (!remoteChat) {
            // Keep local chat if not yet in DB
            byId.set(localChat.id, localChat);
          } else if (
            isStreamingRef.current &&
            localChat.id === activeChatIdRef.current
          ) {
            byId.set(localChat.id, localChat);
          } else if (localChat.updatedAt > remoteChat.updatedAt + 1500) {
            byId.set(localChat.id, localChat);
          }
        }

        const merged = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        return merged.length > 0 ? merged : [createNewChat()];
      });

      setActiveChatId((prev) => {
        if (prev && !deletedIdsRef.current.has(prev)) {
          const existsInMapped = mapped.some((c) => c.id === prev);
          if (existsInMapped) return prev;
        }
        return mapped[0]?.id ?? prev;
      });
    }

    function scheduleRealtimeFetch(uid) {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        void fetchChats(uid, { skipWhileStreaming: true });
      }, 250);
    }

    async function setupForUser(uid) {
      if (channel) {
        try {
          await supabase.removeChannel(channel);
        } catch {
          // ignore cleanup error
        }
        channel = null;
      }

      if (!uid || !mounted) return;
      userIdRef.current = uid;
      setUserId(uid);

      await fetchChats(uid);
      if (!mounted) return;

      // Unique channel name per mount prevents "cannot add callbacks after subscribe()"
      const channelName = `alex-chats-sync-${uid}-${makeId('sub')}`;
      channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'alex_chats',
            filter: `user_id=eq.${uid}`,
          },
          () => {
            scheduleRealtimeFetch(uid);
          }
        )
        .subscribe((status, err) => {
          if (err) console.warn('Realtime subscribe error:', status, err);
        });

      const onFocus = () => {
        void fetchChats(uid, { skipWhileStreaming: true });
      };
      window.addEventListener('focus', onFocus);
      removeFocus?.();
      removeFocus = () => window.removeEventListener('focus', onFocus);
    }

    async function initSync() {
      const { data: sessionData } = await supabase.auth.getSession();
      const initialUid = sessionData?.session?.user?.id || null;
      if (initialUid && mounted) {
        await setupForUser(initialUid);
      }

      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        const nextUid = session?.user?.id || null;
        if (nextUid !== userIdRef.current) {
          userIdRef.current = nextUid;
          setUserId(nextUid);
          if (nextUid) {
            void setupForUser(nextUid);
          }
        }
      });

      removeAuth = () => authListener?.subscription?.unsubscribe?.();
    }

    void initSync();

    return () => {
      mounted = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      removeFocus?.();
      removeAuth?.();
      if (channel) {
        try {
          void supabase.removeChannel(channel);
        } catch {
          // ignore cleanup error
        }
        channel = null;
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    } catch {
      // ignore quota errors
    }
  }, [chats]);

  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => data?.session?.access_token)
      .then((accessToken) => {
        if (!accessToken) return null;
        return fetch('/api/chat', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
      })
      .then((r) => (r?.ok ? r.json() : null))
      .then((data) => {
        if (data?.models) setModels(data.models);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages?.length, loading]);

  function handleNewChat() {
    const next = createNewChat();
    setChats((prev) => [next, ...prev.filter((c) => c.id !== next.id)]);
    setActiveChatId(next.id);
    activeChatIdRef.current = next.id;
    setActiveModel('Auto Fallback');
    setInput('');
    if (isMobile) setShowHistory(false);
    void syncChatToSupabase(next);
  }

  function handleSelectChat(id) {
    setActiveChatId(id);
    activeChatIdRef.current = id;
    if (isMobile) setShowHistory(false);
  }

  function handleDeleteChat(e, id) {
    e.stopPropagation();
    deletedIdsRef.current.add(id);

    const remaining = chats.filter((c) => c.id !== id);
    if (remaining.length === 0) {
      const fresh = createNewChat();
      setChats([fresh]);
      setActiveChatId(fresh.id);
      activeChatIdRef.current = fresh.id;
      void syncChatToSupabase(fresh);
    } else {
      setChats(remaining);
      if (activeChatIdRef.current === id) {
        setActiveChatId(remaining[0].id);
        activeChatIdRef.current = remaining[0].id;
      }
    }

    const uid = userIdRef.current;
    if (uid) {
      supabase
        .from('alex_chats')
        .delete()
        .eq('id', id)
        .eq('user_id', uid)
        .then(({ error }) => {
          if (error) console.error('Supabase delete error:', error.message);
        });
    }
  }

  async function handleCopyMessage(messageKey, content) {
    await copyText(content);
    setCopiedMessageKey(messageKey);
    window.setTimeout(() => setCopiedMessageKey((current) => (current === messageKey ? '' : current)), 1500);
  }

  function handlePinMessage(content) {
    const text = content?.trim();
    if (!text) return;
    setPinnedMemory((current) => [...current, createPinnedMemory(text)]);
  }

  async function handleAttachmentFiles(files) {
    const selected = Array.from(files || []);
    for (const file of selected) {
      const lowerName = file.name.toLowerCase();
      try {
        if (/\.(txt|md|csv)$/.test(lowerName)) {
          const text = await readTextFile(file);
          setAttachments((current) => [
            ...current,
            { kind: 'text', name: file.name, mimeType: file.type || 'text/plain', text: text.slice(0, 25000), notice: text.length > 25000 ? 'Text truncated to 25,000 characters.' : '' },
          ]);
        } else if (lowerName.endsWith('.pdf')) {
          const result = await extractPdfText(file);
          setAttachments((current) => [
            ...current,
            { kind: 'text', name: file.name, mimeType: 'application/pdf', text: result.text, notice: result.notice },
          ]);
          if (result.notice) setAttachmentNotice(result.notice);
        } else if (/^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpg|jpeg|webp)$/.test(lowerName)) {
          const result = await resizeImageFile(file);
          setAttachments((current) => [
            ...current,
            { kind: 'image', name: file.name, mimeType: result.mimeType, dataUrl: result.dataUrl },
          ]);
        }
      } catch (err) {
        setAttachmentNotice(err?.message || `Could not read ${file.name}.`);
      }
    }
  }

  async function sendText(text, baseChat = activeChat) {
    text = text.trim();
    if ((!text && attachments.length === 0) || loading || !baseChat) return;

    const attachmentContext = buildAttachmentContext(attachments);
    const imageAttachments = attachments.filter((item) => item.kind === 'image');
    const visibleAttachments = attachments.map((item) => item.name);
    const combinedText = [text || 'Please review the attached files and images.', attachmentContext].filter(Boolean).join('\n\n');

    const userMsg = {
      id: makeId('user'),
      role: 'user',
      content: combinedText,
      attachmentNames: visibleAttachments,
      images: imageAttachments.map((item) => ({
        name: item.name,
        mimeType: item.mimeType,
        dataUrl: item.dataUrl,
      })),
      createdAt: new Date().toISOString(),
    };

    const updatedMessages = [...baseChat.messages, userMsg];
    const isFirstUserMsg = baseChat.title === 'New chat';
    const nextTitle = isFirstUserMsg
      ? text.length > 32
        ? `${text.slice(0, 32)}…`
        : text || 'Attachment'
      : baseChat.title;

    const streamingMessage = {
      id: makeId('stream'),
      role: 'assistant',
      content: '',
      model: 'Auto Fallback',
      sources: [],
      searchProvider: null,
      createdAt: new Date().toISOString(),
    };

    const pendingChat = {
      ...baseChat,
      title: nextTitle,
      updatedAt: Date.now(),
      messages: updatedMessages,
    };

    const streamingChat = {
      ...pendingChat,
      messages: [...updatedMessages, streamingMessage],
    };

    setInput('');
    setAttachments([]);
    setAttachmentNotice('');
    setLoading(true);
    isStreamingRef.current = true;
    setChats((prev) => prev.map((c) => (c.id === baseChat.id ? streamingChat : c)));

    let finalChatToSync = null;

    try {
      const payload = updatedMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map(({ role, content }) => ({ role, content }));

      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          messages: payload,
          webSearch: true,
          stream: true,
          systemPrompt: buildPinnedContext(pinnedMemory) || undefined,
          images: imageAttachments.map((item) => ({ mimeType: item.mimeType, dataUrl: item.dataUrl })),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errChat = {
          ...pendingChat,
          updatedAt: Date.now(),
          messages: [
            ...updatedMessages,
            {
              id: makeId('error'),
              role: 'assistant',
              content: `Error: ${data.error || `Request failed (${res.status}).`}`,
              model: 'Unavailable',
              sources: [],
              searchProvider: null,
              createdAt: new Date().toISOString(),
            },
          ],
        };
        finalChatToSync = errChat;
        setChats((prev) => prev.map((c) => (c.id === baseChat.id ? errChat : c)));
        return;
      }

      const readSse = createSseReader(
        (delta) => {
          setChats((prev) =>
            prev.map((chat) => {
              if (chat.id !== baseChat.id) return chat;
              const messages = [...chat.messages];
              const index = messages.findIndex((message) => message.id === streamingMessage.id);
              if (index >= 0) {
                messages[index] = { ...messages[index], content: `${messages[index].content}${delta}` };
              }
              return { ...chat, messages };
            })
          );
        },
        (done) => {
          setActiveModel(done.model || 'Auto Fallback');
          setChats((prev) =>
            prev.map((chat) => {
              if (chat.id !== baseChat.id) return chat;
              const messages = [...chat.messages];
              const index = messages.findIndex((message) => message.id === streamingMessage.id);
              if (index >= 0) {
                messages[index] = {
                  ...messages[index],
                  model: done.model || 'Auto Fallback',
                  sources: Array.isArray(done.sources) ? done.sources : [],
                  searchProvider: done.searchProvider || null,
                };
              }
              const finalChat = { ...chat, updatedAt: Date.now(), messages };
              if (!syncedDoneIdsRef.current.has(streamingMessage.id)) {
                syncedDoneIdsRef.current.add(streamingMessage.id);
                finalChatToSync = finalChat;
              }
              return finalChat;
            })
          );
        }
      );

      const streamResult = await readSse(res);

      if (streamResult.streamed) {
        if (!streamResult.sawDelta) {
          const errChat = {
            ...pendingChat,
            updatedAt: Date.now(),
            messages: [
              ...updatedMessages,
              {
                id: makeId('error'),
                role: 'assistant',
                content: 'Error: The response stream ended without a reply.',
                model: 'Unavailable',
                sources: [],
                searchProvider: null,
                createdAt: new Date().toISOString(),
              },
            ],
          };
          finalChatToSync = errChat;
          setChats((prev) => prev.map((c) => (c.id === baseChat.id ? errChat : c)));
        }
        return;
      }

      const data = await res.clone().json().catch(() => ({}));
      if (!data.reply || typeof data.reply !== 'string') {
        const errChat = {
          ...pendingChat,
          updatedAt: Date.now(),
          messages: [
            ...updatedMessages,
            {
              id: makeId('error'),
              role: 'assistant',
              content: `Error: ${data.error || 'The provider returned an empty reply.'}`,
              model: 'Unavailable',
              sources: [],
              searchProvider: null,
              createdAt: new Date().toISOString(),
            },
          ],
        };
        finalChatToSync = errChat;
        setChats((prev) => prev.map((c) => (c.id === baseChat.id ? errChat : c)));
        return;
      }

      const usedModel = data.model || data.label || 'Auto Fallback';
      setActiveModel(usedModel);
      const completedChat = {
        ...pendingChat,
        updatedAt: Date.now(),
        messages: [
          ...updatedMessages,
          {
            ...streamingMessage,
            content: data.reply,
            model: usedModel,
            label: data.label,
            sources: Array.isArray(data.sources) ? data.sources : [],
            searchProvider: data.searchProvider || null,
          },
        ],
      };
      finalChatToSync = completedChat;
      setChats((prev) => prev.map((c) => (c.id === baseChat.id ? completedChat : c)));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      const netErrChat = {
        ...pendingChat,
        updatedAt: Date.now(),
        messages: [
          ...updatedMessages,
          {
            id: makeId('net-err'),
            role: 'assistant',
            content: `Network error: ${err.message}`,
            model: 'Offline',
            sources: [],
            searchProvider: null,
            createdAt: new Date().toISOString(),
          },
        ],
      };
      finalChatToSync = netErrChat;
      setChats((prev) => prev.map((c) => (c.id === baseChat.id ? netErrChat : c)));
    } finally {
      abortControllerRef.current = null;
      isStreamingRef.current = false;
      setLoading(false);
      if (finalChatToSync) {
        void syncChatToSupabase(finalChatToSync);
      }
    }
  }

  async function sendMessage(e) {
    e?.preventDefault();
    await sendText(input);
  }

  function handleStopResponse() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isStreamingRef.current = false;
    setLoading(false);
  }

  async function saveEditedMessage(messageIndex) {
    const editedText = editDraft.trim();
    if (!editedText || !activeChat) return;

    const truncatedMessages = activeChat.messages.slice(0, messageIndex);
    const editedChat = {
      ...activeChat,
      messages: truncatedMessages,
    };
    setEditingMessageKey('');
    setEditDraft('');
    await sendText(editedText, editedChat);
  }

  return (
    <div
      style={{
        ...styles.wrapper,
        height: isMobile ? 'calc(100dvh - 68px - env(safe-area-inset-bottom))' : '100dvh',
        padding: isMobile ? '0' : '12px',
        gap: isMobile ? '0' : '12px',
      }}
    >
      <section
        style={{
          ...styles.chatPanel,
          borderRadius: isMobile ? '0' : '16px',
          borderLeft: isMobile ? 'none' : undefined,
          borderRight: isMobile ? 'none' : undefined,
          borderTop: isMobile ? 'none' : undefined,
        }}
      >
        <header
          style={{
            ...styles.header,
            paddingTop: isMobile ? 'max(14px, env(safe-area-inset-top))' : '14px',
          }}
        >
          <div style={styles.headerTop}>
            <div style={styles.titleRow}>
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={onOpenSidebar}
                  title="Show AlexLife menu"
                  aria-label="Show AlexLife menu"
                  style={styles.historyToggleBtn}
                >
                  ☰
                </button>
              )}
              <h2 style={styles.title}>Alex</h2>
            </div>

            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" onClick={() => setShowMemory(true)} style={styles.historyToggleBtn}>
                Memory
              </button>
              <button
                type="button"
                onClick={() => setShowHistory((s) => !s)}
                style={styles.historyToggleBtn}
              >
                {showHistory ? 'Hide History' : 'History'}
              </button>
            </div>
          </div>
          <div style={styles.pillsRow}>
            {models.map((m) => {
              const isActive =
                lastUsedModel === m.id || lastUsedModel === m.label;
              return (
                <span
                  key={m.id}
                  style={{
                    ...styles.pill,
                    opacity: m.available ? 1 : 0.4,
                    borderColor: isActive
                      ? 'var(--accent-warm, #c97a40)'
                      : 'var(--line, rgba(232, 224, 210, 0.14))',
                    background: isActive
                      ? 'rgba(201, 122, 64, 0.18)'
                      : 'rgba(232, 224, 210, 0.04)',
                    color: isActive ? '#f4efe6' : '#c7bcab',
                    boxShadow: isActive
                      ? '0 0 0 1px rgba(201, 122, 64, 0.28)'
                      : 'none',
                  }}
                >
                  {m.label}
                </span>
              );
            })}
          </div>
        </header>

        <div style={styles.messages}>
          {(activeChat?.messages || []).map((msg, i) => {
            const msgKey = String(msg.id || i);
            return (
              <div
                key={msg.id || i}
                style={{
                  alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: isMobile ? '88%' : '76%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start',
                }}
                onMouseEnter={() => setHoveredMessageKey(msgKey)}
                onMouseLeave={() => setHoveredMessageKey('')}
                onPointerDown={() => setHoveredMessageKey(msgKey)}
              >
                <div
                  style={{
                    ...styles.bubble,
                    width: '100%',
                    ...(msg.role === 'user' ? styles.userBubble : styles.aiBubble),
                  }}
                >
                  {editingMessageKey === msgKey && msg.role === 'user' ? (
                    <div>
                      <textarea
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        style={{
                          ...styles.input,
                          width: 'min(520px, 70vw)',
                          minHeight: '72px',
                          resize: 'vertical',
                          marginBottom: '8px',
                        }}
                      />
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          onClick={() => { setEditingMessageKey(''); setEditDraft(''); }}
                          style={styles.editCancelBtn}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => saveEditedMessage(i)}
                          disabled={!editDraft.trim()}
                          style={styles.sendBtnCompact}
                        >
                          Save &amp; Send
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {Array.isArray(msg.images) && msg.images.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                          {msg.images
                            .filter((img) => img?.dataUrl?.startsWith('data:image/'))
                            .map((img, idx) => (
                              <img
                                key={`${img.name || 'img'}-${idx}`}
                                src={img.dataUrl}
                                alt={img.name || 'Uploaded image'}
                                style={{
                                  maxWidth: '220px',
                                  maxHeight: '220px',
                                  borderRadius: '10px',
                                  objectFit: 'cover',
                                  border: '1px solid rgba(255,255,255,0.12)',
                                }}
                              />
                            ))}
                        </div>
                      )}
                      {Array.isArray(msg.attachmentNames) && msg.attachmentNames.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                          {msg.attachmentNames.map((name, idx) => (
                            <span
                              key={`${name}-${idx}`}
                              style={{
                                padding: '4px 8px',
                                borderRadius: '8px',
                                fontSize: '12px',
                                background: 'rgba(255,255,255,0.08)',
                              }}
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      )}
                      <FormattedMessage content={msg.content} />
                    </>
                  )}
                  {msg.role === 'assistant' && loading && !msg.content && (
                    <div style={styles.thinkingRow} aria-live="polite">Thinking…</div>
                  )}
                  {msg.role === 'assistant' && msg.sources?.length > 0 && (
                    <details style={{ marginTop: '8px', fontSize: '12px', color: 'var(--muted, #a39787)' }}>
                      <summary style={{ cursor: 'pointer', userSelect: 'none' }}>
                        Sources ({msg.sources.length})
                        {msg.searchProvider ? ` · via ${msg.searchProvider}` : ''}
                      </summary>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                        {msg.sources.map((s, idx) => (
                          <a
                            key={`${s.url || 'src'}-${idx}`}
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: 'var(--accent-warm, #c97a40)', textDecoration: 'none' }}
                          >
                            {s.title || s.url}
                          </a>
                        ))}
                      </div>
                    </details>
                  )}

                  {(msg.role === 'assistant' && msg.model) || msg.createdAt ? (
                    <div style={styles.modelTag}>
                      {msg.role === 'assistant' && msg.model && (
                        <span>{msg.model}</span>
                      )}
                      {msg.createdAt && (
                        <span>
                          {msg.role === 'assistant' && msg.model ? ' · ' : ''}
                          {formatTime(msg.createdAt)}
                        </span>
                      )}
                    </div>
                  ) : null}
                </div>
                <div
                  style={{
                    ...styles.messageActions,
                    justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                    opacity: hoveredMessageKey === msgKey || copiedMessageKey === msgKey ? 1 : 0,
                    pointerEvents: hoveredMessageKey === msgKey || copiedMessageKey === msgKey ? 'auto' : 'none',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleCopyMessage(msgKey, msg.content)}
                    style={styles.messageActionBtn}
                    title={copiedMessageKey === msgKey ? 'Copied' : msg.role === 'user' ? 'Copy prompt' : 'Copy'}
                    aria-label={copiedMessageKey === msgKey ? 'Copied' : 'Copy'}
                  >
                    <CopyIcon checked={copiedMessageKey === msgKey} />
                  </button>
                  {msg.role === 'user' && (
                    <button
                      type="button"
                      onClick={() => { setEditingMessageKey(msgKey); setEditDraft(msg.content); }}
                      style={styles.messageActionBtn}
                      title="Edit"
                      aria-label="Edit"
                    >
                      <PencilIcon />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handlePinMessage(msg.content)}
                    style={styles.messageActionBtn}
                    title="Pin to memory"
                    aria-label="Pin to memory"
                  >
                    <PinIcon />
                  </button>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        {(attachments.length > 0 || attachmentNotice) && (
          <div style={styles.attachmentsRow}>
            {attachments.map((item, index) => (
              <button
                key={`${item.name}-${index}`}
                type="button"
                onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))}
                style={styles.attachmentChip}
                title={item.notice || `Remove ${item.name}`}
              >
                {item.name}{item.notice ? ' · truncated' : ''} ×
              </button>
            ))}
            {attachmentNotice && <span style={styles.attachmentNotice}>{attachmentNotice}</span>}
          </div>
        )}

        <form onSubmit={sendMessage} style={styles.inputBar}>
          <input
            ref={attachmentInputRef}
            type="file"
            accept=".pdf,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
            multiple
            onChange={(event) => {
              handleAttachmentFiles(event.target.files);
              event.target.value = '';
            }}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            onClick={() => attachmentInputRef.current?.click()}
            disabled={loading}
            style={styles.attachBtn}
            title="Attach file or image"
            aria-label="Attach file or image"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Message Alex..."
            style={{
              ...styles.input,
              resize: 'none',
              minHeight: '44px',
              maxHeight: '140px',
              overflowY: 'auto',
              fontFamily: 'inherit',
              lineHeight: 1.4,
            }}
            disabled={loading}
          />

          {loading ? (
            <button type="button" onClick={handleStopResponse} style={styles.sendBtn}>
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() && attachments.length === 0} style={styles.sendBtn}>
              Send
            </button>
          )}
        </form>
      </section>

      {showMemory && (
        <PinnedMemoryModal
          title="Daily Alex Memory"
          items={pinnedMemory}
          onChange={setPinnedMemory}
          onClose={() => setShowMemory(false)}
        />
      )}

      {isMobile && showHistory && (
        <div
          onClick={() => setShowHistory(false)}
          style={styles.backdrop}
        />
      )}

      {showHistory && (
        <aside
          style={{
            ...styles.historyPanel,
            ...(isMobile ? styles.historyPanelMobile : {}),
          }}
        >
          <button type="button" onClick={handleNewChat} style={styles.newChatBtn}>
            + New chat
          </button>

          <div style={styles.historyLabel}>History</div>

          <div style={styles.historyList}>
            {(chats || []).map((chat) => {
              const isActive = chat.id === activeChat?.id;
              return (
                <div
                  key={chat.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectChat(chat.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectChat(chat.id);
                    }
                  }}
                  style={{
                    ...styles.historyItem,
                    ...(isActive ? styles.historyItemActive : {}),
                  }}
                  title={chat.title}
                >
                  <span style={styles.historyTitle}>{chat.title || 'Untitled'}</span>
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
      )}
    </div>
  );
}

const styles = {
  wrapper: {
    position: 'relative',
    display: 'flex',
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
    overflow: 'hidden',
  },
  header: {
    padding: '14px 16px 12px',
    borderBottom: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    background: '#1a1512',
  },
  headerTop: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '8px',
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    minWidth: 0,
  },
  title: {
    margin: 0,
    fontSize: '18px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
    color: 'var(--text, #ede6d8)',
  },
  historyToggleBtn: {
    padding: '5px 12px',
    borderRadius: '999px',
    border: '1px solid rgba(232, 224, 210, 0.18)',
    background: 'rgba(232, 224, 210, 0.06)',
    color: 'var(--text, #ede6d8)',
    fontSize: '12px',
    cursor: 'pointer',
    flexShrink: 0,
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
    border: '1px solid var(--line, rgba(232, 224, 210, 0.14))',
    background: 'rgba(232, 224, 210, 0.04)',
    color: '#c7bcab',
    whiteSpace: 'nowrap',
    transition: 'all 0.2s ease',
  },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    WebkitOverflowScrolling: 'touch',
  },
  bubble: {
    padding: '11px 14px',
    borderRadius: '14px',
    fontSize: '14px',
    lineHeight: 1.55,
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
  thinkingRow: {
    display: 'inline-flex',
    alignItems: 'center',
    width: 'fit-content',
    marginTop: '6px',
    padding: '5px 9px',
    borderRadius: '999px',
    background: 'rgba(201, 122, 64, 0.12)',
    color: 'var(--accent-warm, #c97a40)',
    fontSize: '11px',
  },
  modelTag: {
    marginTop: '6px',
    fontSize: '11px',
    color: 'var(--muted, #a39787)',
  },
  inputBar: {
    display: 'flex',
    gap: '8px',
    padding: '12px',
    borderTop: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    background: '#1a1512',
  },
  attachmentsRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '6px',
    padding: '8px 12px',
    borderTop: '1px solid var(--line, rgba(232, 224, 210, 0.12))',
    background: '#1a1512',
  },
  attachmentChip: {
    maxWidth: '220px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    padding: '5px 8px',
    borderRadius: '999px',
    border: '1px solid rgba(201, 122, 64, 0.32)',
    background: 'rgba(201, 122, 64, 0.10)',
    color: 'var(--text, #ede6d8)',
    fontSize: '11px',
    cursor: 'pointer',
  },
  attachmentNotice: {
    color: 'var(--accent-warm, #c97a40)',
    fontSize: '11px',
  },
  attachBtn: {
    width: '44px',
    minWidth: '44px',
    height: '44px',
    borderRadius: '12px',
    border: '1px solid var(--line, rgba(232, 224, 210, 0.14))',
    background: 'transparent',
    color: 'var(--muted, #a39787)',
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
  },
  input: {
    flex: 1,
    minWidth: 0,
    padding: '11px 14px',
    borderRadius: '12px',
    border: '1px solid rgba(232, 224, 210, 0.14)',
    background: '#14100d',
    color: 'var(--text, #ede6d8)',
    fontSize: '16px',
    outline: 'none',
  },
  sendBtn: {
    padding: '10px 18px',
    borderRadius: '12px',
    border: '1px solid rgba(201, 122, 64, 0.35)',
    background: 'var(--accent-warm, #c97a40)',
    color: '#16120f',
    fontWeight: 600,
    cursor: 'pointer',
    flexShrink: 0,
  },
  sendBtnCompact: {
    padding: '6px 10px',
    borderRadius: '8px',
    border: '1px solid rgba(201, 122, 64, 0.35)',
    background: 'var(--accent-warm, #c97a40)',
    color: '#16120f',
    fontSize: '11px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  editCancelBtn: {
    padding: '6px 10px',
    borderRadius: '8px',
    border: '1px solid rgba(232, 224, 210, 0.14)',
    background: 'transparent',
    color: 'var(--text, #ede6d8)',
    fontSize: '11px',
    cursor: 'pointer',
  },
  messageActionBtn: {
    width: '28px',
    height: '28px',
    padding: 0,
    borderRadius: '50%',
    border: 0,
    background: 'transparent',
    color: 'var(--text, #ede6d8)',
    cursor: 'pointer',
    display: 'grid',
    placeItems: 'center',
  },
  messageActions: {
    display: 'flex',
    gap: '2px',
    height: '32px',
    alignItems: 'center',
    marginTop: '2px',
    transition: 'opacity 0.16s ease',
  },
  backdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0, 0, 0, 0.55)',
    zIndex: 30,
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
  historyPanelMobile: {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    width: '78vw',
    maxWidth: '300px',
    borderRadius: 0,
    paddingTop: 'max(18px, env(safe-area-inset-top))',
    paddingBottom: 'calc(76px + env(safe-area-inset-bottom))',
    zIndex: 40,
    boxShadow: '-12px 0 40px rgba(0, 0, 0, 0.45)',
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

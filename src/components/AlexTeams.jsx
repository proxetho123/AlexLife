import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { copyText } from '../utils/clipboard';
import { createSseReader } from '../utils/streamChat';
import { buildPinnedContext, loadPinnedMemory, savePinnedMemory, createPinnedMemory } from '../utils/pinnedMemory';
import { readTextFile, extractPdfText, resizeImageFile, buildAttachmentContext } from '../utils/attachments';
import PinnedMemoryModal from './PinnedMemoryModal';
import CodeBlock from './CodeBlock';

const TEAMS_KEY = 'alexlife.teams.v1';
const LEGACY_CHATS_KEY = 'alexlife.teams.chats.v1';
const THREADS_KEY = 'alexlife.teams.threads.v1';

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

const MODEL_OPTIONS = [
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    { id: 'openrouter-free', label: 'OpenRouter Free' },
    { id: 'nvidia-nemotron-3.5-super-vl', label: 'Nemotron 3.5 Super VL' },
];

function uid(prefix) {
    return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`}`;
}

function stripSpeakerPrefix(text, memberName) {
    if (!text) return '';
    let cleaned = text.trim();
    const escapedName = memberName ? memberName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
    if (escapedName) {
        cleaned = cleaned.replace(new RegExp(`^\\[${escapedName}\\]\\s*:\\s*`, 'i'), '');
    }
    cleaned = cleaned.replace(/\n{1,2}\[[^\]]+\]\s*:\s*[\s\S]*$/, '').trim();
    return cleaned || text.trim();
}

function renderTeamsInline(text) {
    const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|`([^`\n]+)`|\*\*([^*]+)\*\*|\*([^*\n]+)\*|(https?:\/\/[^\s]+)/gi;
    const nodes = [];
    let lastIndex = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
        if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));

        if (match[1] && match[2]) {
            nodes.push(
                <a
                    key={`link-${match.index}`}
                    href={match[2]}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--accent-warm, #c97a40)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                >
                    {match[1]}
                </a>
            );
        } else if (match[3]) {
            nodes.push(
                <code
                    key={`code-${match.index}`}
                    style={{ background: 'rgba(232, 224, 210, 0.08)', padding: '1px 5px', borderRadius: '4px', fontSize: '0.92em' }}
                >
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
                <a
                    key={`url-${match.index}`}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--accent-warm, #c97a40)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                >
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

function TeamsFormattedMessage({ content }) {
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
            {segments.map((segment, index) =>
                segment.type === 'code'
                    ? (
                        <CodeBlock
                            key={`code-${index}`}
                            language={segment.language}
                            code={segment.code}
                        />
                    )
                    : (
                        <div
                            key={`text-${index}`}
                            style={{ whiteSpace: 'pre-wrap' }}
                        >
                            {segment.text.split(/\r?\n/).map((line, lineIndex) => (
                                <div key={`line-${index}-${lineIndex}`}>
                                    {renderTeamsInline(line)}
                                </div>
                            ))}
                        </div>
                    )
            )}
        </div>
    );
}

function creativityLabel(value) {
    const score = Math.min(10, Math.max(0, Number(value) || 0));
    if (score === 0) return 'Strict facts only';
    if (score <= 3) return 'Grounded & concise';
    if (score <= 6) return 'Balanced';
    if (score <= 9) return 'Creative & commercial';
    return 'Maximum creative & business ideation';
}

function clampRelayHops(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return 3;
    return Math.min(10, Math.max(3, Math.round(numericValue)));
}

function parseRelayHandoff(text, activeMembers) {
    if (!text || !Array.isArray(activeMembers) || activeMembers.length === 0) {
        return null;
    }

    const handoffText = text.trim();
    const explicitTagMatch =
        handoffText.match(/\[\s*(?:handoff|to)\s*[:=]\s*([^\]]+)\]/i) ||
        handoffText.match(/\b(?:handoff(?:\s+to)?|next(?:\s+speaker)?|to)\s*[:=]\s*(?:\*\*)?([^.\n!?*]+)/i);
    const mentionedNameMatch = handoffText.match(/(?:^|[\s@])(?:@)?([A-Za-z][A-Za-z0-9 .'-]{1,40}?)(?:,|\?|$)/);

    const candidates = [
        explicitTagMatch?.[1],
        mentionedNameMatch?.[1],
    ].filter(Boolean);

    for (const candidate of candidates) {
        const normalizedCandidate = candidate.trim().replace(/[*[\]_]/g, '');
        const target = activeMembers.find((member) => {
            const name = member.name.trim();
            return name.toLowerCase() === normalizedCandidate.toLowerCase()
                || normalizedCandidate.toLowerCase().includes(name.toLowerCase());
        });
        if (target) return target;
    }

    return null;
}

function stripRelayHandoffTag(text) {
    if (!text) return '';
    return text
        .replace(/\[\s*(?:handoff|to)\s*[:=]\s*[^\]]+\]\s*/gi, '')
        .replace(/\b(?:handoff(?:\s+to)?|next(?:\s+speaker)?)\s*[:=]\s*[A-Za-z0-9][^\n]*$/gi, '')
        .trim();
}

function loadDepartments() {
    try {
        const raw = localStorage.getItem(TEAMS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed.map((d) => ({
                    ...d,
                    teams: (d.teams || []).map((t) => ({
                        ...t,
                        members: (t.members ?? t.specialists ?? []).map((m) => ({
                            ...m,
                            model: m.model === 'nemotron-3.5-super-vl' ? 'nvidia-nemotron-3.5-super-vl' : m.model,
                            creativity: Number.isFinite(Number(m.creativity))
                                ? Math.min(10, Math.max(0, Number(m.creativity)))
                                : 5,
                        })),
                    })),
                }));
            }
        }
    } catch {
        // ignore corrupted storage
    }
    return [];
}

function createThread(title = 'New Thread') {
    return {
        id: uid('thread'),
        title,
        updatedAt: new Date().toISOString(),
        messages: [],
    };
}

function loadThreadsStore() {
    try {
        const raw = localStorage.getItem(THREADS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
        }
    } catch {
        // ignore corrupted storage
    }

    try {
        const legacyRaw = localStorage.getItem(LEGACY_CHATS_KEY);
        if (legacyRaw) {
            const legacy = JSON.parse(legacyRaw);
            if (legacy && typeof legacy === 'object') {
                const migrated = {};
                for (const [key, msgs] of Object.entries(legacy)) {
                    const roomKey = key.startsWith('team:') || key.startsWith('member:') ? key : `team:${key}`;
                    const t = createThread('Main Thread');
                    t.messages = Array.isArray(msgs) ? msgs : [];
                    migrated[roomKey] = { activeThreadId: t.id, threads: [t] };
                }
                return migrated;
            }
        }
    } catch {
        // ignore
    }
    return {};
}

function formatTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-SG', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    });
}

function formatThreadDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-SG', { month: 'short', day: 'numeric' });
}

function useIsMobile(breakpoint = 760) {
    const [isMobile, setIsMobile] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth <= breakpoint : false
    );

    useEffect(() => {
        const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
        const update = () => setIsMobile(mq.matches);
        update();
        mq.addEventListener('change', update);
        return () => mq.removeEventListener('change', update);
    }, [breakpoint]);

    return isMobile;
}

export default function AlexTeams({ sidebarOpen = true, onOpenSidebar }) {
    const isMobile = useIsMobile(760);
    const [departments, setDepartments] = useState(loadDepartments);
    const [threadsStore, setThreadsStore] = useState(loadThreadsStore);
    const [activeDeptId, setActiveDeptId] = useState(null);
    const [activeTeamId, setActiveTeamId] = useState(null);

    // 'members' | 'chat'
    const [teamView, setTeamView] = useState('members');
    // 'team' or a member id
    const [chatTarget, setChatTarget] = useState('team');
    const [showHistory, setShowHistory] = useState(false);

    // Create forms
    const [deptName, setDeptName] = useState('');
    const [deptDesc, setDeptDesc] = useState('');
    const [showDeptForm, setShowDeptForm] = useState(false);

    const [teamName, setTeamName] = useState('');
    const [teamDesc, setTeamDesc] = useState('');
    const [showTeamForm, setShowTeamForm] = useState(false);

    const [memberName, setMemberName] = useState('');
    const [memberRole, setMemberRole] = useState('');
    const [memberModel, setMemberModel] = useState(MODEL_OPTIONS[0].id);
    const [memberPrompt, setMemberPrompt] = useState('');
    const [memberCreativity, setMemberCreativity] = useState(5);
    const [showMemberForm, setShowMemberForm] = useState(false);
    const [editingMemberId, setEditingMemberId] = useState(null);

    // Chat state
    const [chatInput, setChatInput] = useState('');
    const [selectedStartMemberId, setSelectedStartMemberId] = useState('');
    const [autoRelay, setAutoRelay] = useState(false);
    const [maxRelayHops, setMaxRelayHops] = useState(3);
    const autoRelayRef = useRef(false);
    const maxRelayHopsRef = useRef(3);
    const [loading, setLoading] = useState(false);
    const [pendingHandoff, setPendingHandoff] = useState(null);
    const [copiedMessageId, setCopiedMessageId] = useState('');
    const [editingMessageId, setEditingMessageId] = useState('');
    const [editDraft, setEditDraft] = useState('');
    const [hoveredMessageId, setHoveredMessageId] = useState('');
    const [showTeamMemory, setShowTeamMemory] = useState(false);
    const [teamMemoryState, setTeamMemoryState] = useState({ key: '', items: [] });
    const [attachments, setAttachments] = useState([]);
    const [attachmentNotice, setAttachmentNotice] = useState('');
    const bottomRef = useRef(null);
    const chatInputRef = useRef(null);
    const abortControllerRef = useRef(null);
    const attachmentInputRef = useRef(null);

    useEffect(() => {
        autoRelayRef.current = autoRelay;
    }, [autoRelay]);

    useEffect(() => {
        maxRelayHopsRef.current = clampRelayHops(maxRelayHops);
    }, [maxRelayHops]);

    useEffect(() => {
        if (!showDeptForm && !showTeamForm && !showMemberForm) return;
        const handleEscape = (e) => {
            if (e.key !== 'Escape') return;
            setShowDeptForm(false);
            setShowTeamForm(false);
            setEditingMemberId(null);
            setShowMemberForm(false);
        };
        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [showDeptForm, showTeamForm, showMemberForm]);

    useEffect(() => {
        try {
            localStorage.setItem(TEAMS_KEY, JSON.stringify(departments));
        } catch {
            // ignore quota errors
        }
    }, [departments]);

    useEffect(() => {
        try {
            localStorage.setItem(THREADS_KEY, JSON.stringify(threadsStore));
        } catch {
            // ignore quota errors
        }
    }, [threadsStore]);

    const activeDept = departments.find((d) => d.id === activeDeptId) ?? null;
    const activeTeam = activeDept?.teams?.find((t) => t.id === activeTeamId) ?? null;
    const teamMemoryKey = activeTeam
        ? `alexlife.memory.team.${activeTeam.id}`
        : 'alexlife.memory.team.none';
    const teamMemory = teamMemoryState.key === teamMemoryKey ? teamMemoryState.items : [];
    const setTeamMemory = (updater) => {
        setTeamMemoryState((previous) => {
            const current = previous.key === teamMemoryKey ? previous.items : [];
            const next = typeof updater === 'function' ? updater(current) : updater;
            return { key: teamMemoryKey, items: next };
        });
    };
    useEffect(() => {
        setTeamMemoryState({ key: teamMemoryKey, items: loadPinnedMemory(teamMemoryKey) });
    }, [teamMemoryKey]);

    useEffect(() => {
        if (teamMemoryState.key === teamMemoryKey) {
            savePinnedMemory(teamMemoryKey, teamMemoryState.items);
        }
    }, [teamMemoryKey, teamMemoryState]);
    const activeMembers = activeTeam?.members || [];
    const isTeamRoom = chatTarget === 'team' || !activeMembers.some((m) => m.id === chatTarget);
    const activeMember = !isTeamRoom
        ? activeMembers.find((m) => m.id === chatTarget) ?? null
        : null;
      
        

    const currentChatKey = activeTeam
        ? isTeamRoom
            ? `team:${activeTeam.id}`
            : `member:${activeMember.id}`
        : null;

    const roomBucket = currentChatKey ? threadsStore[currentChatKey] : null;
    const roomThreads = roomBucket?.threads || [];
    const activeThread =
        roomThreads.find((t) => t.id === roomBucket?.activeThreadId) || roomThreads[0] || null;
    const activeMessages = activeThread?.messages || [];

    useEffect(() => {
        const el = chatInputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }, [chatInput, activeThread?.id, chatTarget]);

    useEffect(() => {
        if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedStartMemberId)) {
            setSelectedStartMemberId(activeMembers[0].id);
        }
    }, [activeTeamId, activeMembers.length, selectedStartMemberId]);

    useEffect(() => {
        if (teamView === 'chat') {
            bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [activeMessages.length, loading, pendingHandoff, teamView, chatTarget, activeThread?.id]);

    function ensureBucket(prev, roomKey) {
        const existing = prev[roomKey];
        if (existing && Array.isArray(existing.threads) && existing.threads.length > 0) {
            return existing;
        }
        const initial = createThread('Thread 1');
        return { activeThreadId: initial.id, threads: [initial] };
    }

    function handleNewThread() {
        if (!currentChatKey) return;
        setPendingHandoff(null);
        setThreadsStore((prev) => {
            const bucket = ensureBucket(prev, currentChatKey);
            const nextThread = createThread(`Thread ${bucket.threads.length + 1}`);
            return {
                ...prev,
                [currentChatKey]: {
                    activeThreadId: nextThread.id,
                    threads: [nextThread, ...bucket.threads],
                },
            };
        });
    }

    function handleSelectThread(threadId) {
        if (!currentChatKey) return;
        setPendingHandoff(null);
        setThreadsStore((prev) => {
            const bucket = ensureBucket(prev, currentChatKey);
            return {
                ...prev,
                [currentChatKey]: { ...bucket, activeThreadId: threadId },
            };
        });
        if (isMobile) setShowHistory(false);
    }

    function handleDeleteThread(threadId) {
        if (!currentChatKey) return;
        setPendingHandoff(null);
        setThreadsStore((prev) => {
            const bucket = ensureBucket(prev, currentChatKey);
            const remaining = bucket.threads.filter((t) => t.id !== threadId);
            if (remaining.length === 0) {
                const fresh = createThread('Thread 1');
                return {
                    ...prev,
                    [currentChatKey]: { activeThreadId: fresh.id, threads: [fresh] },
                };
            }
            const nextActive =
                bucket.activeThreadId === threadId ? remaining[0].id : bucket.activeThreadId;
            return {
                ...prev,
                [currentChatKey]: { activeThreadId: nextActive, threads: remaining },
            };
        });
    }

    function appendMessageToThread(roomKey, threadId, msg) {
        setThreadsStore((prev) => {
            const bucket = ensureBucket(prev, roomKey);
            const targetId = threadId || bucket.activeThreadId || bucket.threads[0].id;
            const updatedThreads = bucket.threads.map((t) => {
                if (t.id !== targetId) return t;
                const firstUserMsg = t.messages.find((m) => m.role === 'user');
                const autoTitle =
                    t.title.startsWith('Thread ') && msg.role === 'user' && !firstUserMsg
                        ? msg.content.slice(0, 34).trim() || t.title
                        : t.title;
                return {
                    ...t,
                    title: autoTitle,
                    updatedAt: new Date().toISOString(),
                    messages: [...t.messages, msg],
                };
            });
            return {
                ...prev,
                [roomKey]: { activeThreadId: targetId, threads: updatedThreads },
            };
        });
    }

    async function handleCopyMessage(messageId, content) {
        await copyText(content);
        setCopiedMessageId(messageId);
        window.setTimeout(
            () => setCopiedMessageId((current) => current === messageId ? '' : current),
            1500
        );
    }

    function handlePinTeamMessage(content) {
        const text = content?.trim();
        if (!text || !activeTeam) return;
        setTeamMemory((current) => [...current, createPinnedMemory(text)]);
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

    async function saveEditedMessage(msg) {
        const editedText = editDraft.trim();
        if (!editedText || !currentChatKey || !activeThread || loading) return;

        const messageIndex = activeThread.messages.findIndex((item) => item.id === msg.id);
        if (messageIndex < 0) return;

        const truncatedMessages = activeThread.messages.slice(0, messageIndex);
        const editedUserMessage = {
            id: uid('msg'),
            role: 'user',
            senderName: 'You',
            content: editedText,
            createdAt: new Date().toISOString(),
        };
        const historySnapshot = [...truncatedMessages, editedUserMessage];
        setPendingHandoff(null);
        setEditingMessageId('');
        setEditDraft('');
        setThreadsStore((prev) => {
            const bucket = ensureBucket(prev, currentChatKey);
            return {
                ...prev,
                [currentChatKey]: {
                    activeThreadId: activeThread.id,
                    threads: bucket.threads.map((thread) =>
                        thread.id === activeThread.id
                            ? {
                                ...thread,
                                updatedAt: new Date().toISOString(),
                                messages: [...truncatedMessages, editedUserMessage],
                            }
                            : thread
                    ),
                },
            };
        });

        if (isTeamRoom) {
            if (!activeTeam || activeMembers.length === 0) return;
            const startMember =
                activeMembers.find((member) => member.id === selectedStartMemberId) ||
                activeMembers[0];
            const imageAttachments = attachments
                .filter((item) => item.kind === 'image')
                .map((item) => ({ mimeType: item.mimeType, dataUrl: item.dataUrl }));
            await runTeamMemberTurn(startMember, editedText, 0, historySnapshot, activeThread.id, imageAttachments);
        } else if (activeMember) {
            setLoading(true);
            try {
                const imageAttachments = attachments
                    .filter((item) => item.kind === 'image')
                    .map((item) => ({ mimeType: item.mimeType, dataUrl: item.dataUrl }));
                abortControllerRef.current?.abort();
                const controller = new AbortController();
                abortControllerRef.current = controller;
                const { reply, model, sources, searchProvider } = await callMemberApi(
                    activeMember,
                    editedText,
                    historySnapshot,
                    undefined,
                    undefined,
                    controller.signal,
                    imageAttachments
                );
                appendMessageToThread(currentChatKey, activeThread.id, {
                    id: uid('msg'),
                    role: 'assistant',
                    senderName: activeMember.name,
                    senderRole: activeMember.role,
                    memberId: activeMember.id,
                    content: reply,
                    model,
                    sources,
                    searchProvider,
                    createdAt: new Date().toISOString(),
                });
            } catch (err) {
                appendMessageToThread(currentChatKey, activeThread.id, {
                    id: uid('msg'),
                    role: 'assistant',
                    senderName: activeMember.name,
                    senderRole: 'Error',
                    content: `Error: ${err.message}`,
                    model: 'Unavailable',
                    sources: [],
                    searchProvider: null,
                    createdAt: new Date().toISOString(),
                });
            } finally {
                setLoading(false);
            }
        }
    }

    function handleClearActiveThread() {
        if (!currentChatKey || !activeThread) return;
        setPendingHandoff(null);
        setThreadsStore((prev) => {
            const bucket = ensureBucket(prev, currentChatKey);
            return {
                ...prev,
                [currentChatKey]: {
                    ...bucket,
                    threads: bucket.threads.map((t) =>
                        t.id === activeThread.id
                            ? { ...t, messages: [], updatedAt: new Date().toISOString() }
                            : t
                    ),
                },
            };
        });
    }

    function handleCreateDept(e) {
        e.preventDefault();
        const name = deptName.trim();
        if (!name) return;
        setDepartments((prev) => [
            ...prev,
            { id: uid('dept'), name, description: deptDesc.trim() || 'Custom department', teams: [] },
        ]);
        setDeptName('');
        setDeptDesc('');
        setShowDeptForm(false);
    }

    function handleDeleteDept(e, deptId) {
        e.stopPropagation();
        setDepartments((prev) => prev.filter((d) => d.id !== deptId));
        if (activeDeptId === deptId) {
            setActiveDeptId(null);
            setActiveTeamId(null);
            setTeamView('members');
            setChatTarget('team');
        }
    }

    function handleCreateTeam(e) {
        e.preventDefault();
        const name = teamName.trim();
        if (!name || !activeDept) return;
        const newTeamId = uid('team');
        setDepartments((prev) =>
            prev.map((d) =>
                d.id === activeDept.id
                    ? {
                        ...d,
                        teams: [
                            ...d.teams,
                            { id: newTeamId, name, description: teamDesc.trim() || 'Focused team', members: [] },
                        ],
                    }
                    : d
            )
        );
        const initialThread = createThread('Thread 1');
        setThreadsStore((prev) => ({
            ...prev,
            [`team:${newTeamId}`]: { activeThreadId: initialThread.id, threads: [initialThread] },
        }));
        setTeamName('');
        setTeamDesc('');
        setShowTeamForm(false);
    }

    function handleDeleteTeam(e, teamId) {
        e.stopPropagation();
        if (!activeDept) return;
        setDepartments((prev) =>
            prev.map((d) =>
                d.id === activeDept.id ? { ...d, teams: d.teams.filter((t) => t.id !== teamId) } : d
            )
        );
        if (activeTeamId === teamId) {
            setActiveTeamId(null);
            setTeamView('members');
            setChatTarget('team');
        }
    }

    function handleCreateMember(e) {
        e.preventDefault();
        const name = memberName.trim();
        if (!name || !activeDept || !activeTeam) return;

        if (editingMemberId) {
            setDepartments((prev) =>
                prev.map((d) =>
                    d.id !== activeDept.id
                        ? d
                        : {
                            ...d,
                            teams: d.teams.map((t) =>
                                t.id !== activeTeam.id
                                    ? t
                                    : {
                                        ...t,
                                        members: (t.members || []).map((m) =>
                                            m.id === editingMemberId
                                                ? {
                                                    ...m,
                                                    name,
                                                    role: memberRole.trim() || 'AI Member',
                                                    model: memberModel,
                                                    systemPrompt: memberPrompt.trim(),
                                                    creativity: Number.isFinite(memberCreativity) ? memberCreativity : 5,
                                                }
                                                : m
                                        ),
                                    }
                            ),
                        }
                )
            );
            setMemberName('');
            setMemberRole('');
            setMemberPrompt('');
            setMemberModel(MODEL_OPTIONS[0].id);
            setMemberCreativity(5);
            setEditingMemberId(null);
            setShowMemberForm(false);
            return;
        }

        const newMemberId = uid('mem');
        const nextMember = {
            id: newMemberId,
            name,
            role: memberRole.trim() || 'AI Member',
            model: memberModel,
            systemPrompt: memberPrompt.trim(),
            creativity: Number.isFinite(memberCreativity) ? memberCreativity : 5,
        };
        setDepartments((prev) =>
            prev.map((d) =>
                d.id !== activeDept.id
                    ? d
                    : {
                        ...d,
                        teams: d.teams.map((t) =>
                            t.id !== activeTeam.id ? t : { ...t, members: [...(t.members || []), nextMember] }
                        ),
                    }
            )
        );
        const initialThread = createThread('Thread 1');
        setThreadsStore((prev) => ({
            ...prev,
            [`member:${newMemberId}`]: { activeThreadId: initialThread.id, threads: [initialThread] },
        }));
        setMemberName('');
        setMemberRole('');
        setMemberPrompt('');
        setMemberModel(MODEL_OPTIONS[0].id);
        setMemberCreativity(5);
        setEditingMemberId(null);
        setShowMemberForm(false);
    }

    function handleDeleteMember(memberId) {
        if (!activeDept || !activeTeam) return;
        setDepartments((prev) =>
            prev.map((d) =>
                d.id !== activeDept.id
                    ? d
                    : {
                        ...d,
                        teams: d.teams.map((t) =>
                            t.id !== activeTeam.id
                                ? t
                                : { ...t, members: (t.members || []).filter((m) => m.id !== memberId) }
                        ),
                    }
            )
        );
        if (chatTarget === memberId) setChatTarget('team');
    }

    function handleEditMember(e, member) {
        e.stopPropagation();
        setEditingMemberId(member.id);
        setMemberName(member.name || '');
        setMemberRole(member.role || '');
        setMemberModel(member.model || MODEL_OPTIONS[0].id);
        setMemberPrompt(member.systemPrompt || '');
        setMemberCreativity(
            Number.isFinite(Number(member.creativity))
                ? Math.min(10, Math.max(0, Number(member.creativity)))
                : 5
        );
        setShowMemberForm(true);
    }

    function handleGoBack() {
        setPendingHandoff(null);
        if (activeTeam && teamView === 'chat') {
            setTeamView('members');
            setShowHistory(false);
        } else if (activeTeam) {
            setActiveTeamId(null);
            setShowMemberForm(false);
            setTeamView('members');
            setChatTarget('team');
        } else if (activeDept) {
            setActiveDeptId(null);
            setShowTeamForm(false);
        }
    }

    function getNextMember(currentMemberId) {
        if (activeMembers.length < 2) return null;
        const idx = activeMembers.findIndex((m) => m.id === currentMemberId);
        if (idx === -1) return activeMembers[0];
        return activeMembers[(idx + 1) % activeMembers.length];
    }

    async function callMemberApi(member, promptText, history, onDelta, onDone, signal, images = []) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (!accessToken) throw new Error('Session expired. Please sign in again.');

        // Keep the latest user prompt pinned so it never drops off during long relays
        const lastUserMsg = [...history].reverse().find((m) => m.role === 'user');
        const tail = history.slice(-10);
        const windowed =
            lastUserMsg && !tail.includes(lastUserMsg)
                ? [lastUserMsg, ...tail]
                : tail;

        const recentMessages = windowed.map((m) => ({
            role: m.role === 'user' ? 'user' : 'assistant',
            content: m.content,
        }));

        const speakerGuard = [
            `You are ${member.name} (${member.role}). Reply strictly in your own voice as a single speaker.`,
            `Never write [Name]: prefixes, dialogue tags, or responses on behalf of other team members.`,
            `Never mention your model name (e.g., Gemini 3.5 Flash-Lite) or run unprompted status reviews.`,
            `Always follow the user's latest task and formatting rules over your default checklist.`,
        ].join(' ');

        const combinedSystemPrompt = member.systemPrompt
            ? `${member.systemPrompt}\n\n${speakerGuard}`
            : speakerGuard;
        const pinnedContext = buildPinnedContext(teamMemory);
        const combinedPromptWithMemory = pinnedContext
            ? `${pinnedContext}\n\n${combinedSystemPrompt}`
            : combinedSystemPrompt;

        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
                systemPrompt: combinedPromptWithMemory,
                preferredModel: member.model || undefined,
                creativity: Math.min(10, Math.max(0, Number(member.creativity ?? 5))),
                webSearch: true,
                forceWebSearch: true,
                stream: true,
                images,
                messages: [...recentMessages, { role: 'user', content: promptText }],
            }),
            signal,
        });

        let streamedReply = '';
        let streamedDone = null;
        const readSse = createSseReader(
            (delta) => {
                streamedReply += delta;
                onDelta?.(delta);
            },
            (done) => {
                streamedDone = done;
                onDone?.(done);
            }
        );
        const streamed = await readSse(res);
        if (streamed) {
            return {
                reply: stripSpeakerPrefix(streamedReply, member.name),
                model: streamedDone?.model || member.model || 'Auto Fallback',
                sources: Array.isArray(streamedDone?.sources) ? streamedDone.sources : [],
                searchProvider: streamedDone?.searchProvider || null,
                streamed: true,
            };
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Request failed.');
        return {
            reply: stripSpeakerPrefix(data.reply || 'No reply returned.', member.name),
            model: data.model || member.model || 'Auto Fallback',
            sources: Array.isArray(data.sources) ? data.sources : [],
            searchProvider: data.searchProvider || null,
        };
    }

    async function handleSendMemberMessage(e) {
        e.preventDefault();
        const text = chatInput.trim();
        if ((!text && attachments.length === 0) || loading || !activeMember || !currentChatKey) return;
        const attachmentContext = buildAttachmentContext(attachments);
        const imageAttachments = attachments
            .filter((item) => item.kind === 'image')
            .map((item) => ({ mimeType: item.mimeType, dataUrl: item.dataUrl }));
        const promptText = [text || 'Please review the attached files and images.', attachmentContext].filter(Boolean).join('\n\n');
        const attachmentNames = attachments.map((item) => item.name);

        const bucket = ensureBucket(threadsStore, currentChatKey);
        const threadId = bucket.activeThreadId || bucket.threads[0].id;
        const baseHistory = bucket.threads.find((t) => t.id === threadId)?.messages || [];

        const userMsg = {
            id: uid('msg'),
            role: 'user',
            senderName: 'You',
            content: promptText,
            attachmentNames,
            createdAt: new Date().toISOString(),
        };
        const historySnapshot = [...baseHistory, userMsg];
        setChatInput('');
        setAttachments([]);
        setAttachmentNotice('');
        appendMessageToThread(currentChatKey, threadId, userMsg);
        setLoading(true);

        const placeholder = {
            id: uid('msg'),
            role: 'assistant',
            senderName: activeMember.name,
            senderRole: activeMember.role,
            memberId: activeMember.id,
            content: '',
            model: activeMember.model || 'Auto Fallback',
            sources: [],
            searchProvider: null,
            createdAt: new Date().toISOString(),
        };
        appendMessageToThread(currentChatKey, threadId, placeholder);

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            const { reply, model, sources, searchProvider, streamed } = await callMemberApi(
                activeMember,
                promptText,
                historySnapshot,
                (delta) => {
                    setThreadsStore((prev) => {
                        const bucket = ensureBucket(prev, currentChatKey);
                        return {
                            ...prev,
                            [currentChatKey]: {
                                activeThreadId: threadId,
                                threads: bucket.threads.map((thread) =>
                                    thread.id === threadId
                                        ? {
                                            ...thread,
                                            messages: thread.messages.map((message) =>
                                                message.id === placeholder.id
                                                    ? { ...message, content: `${message.content}${delta}` }
                                                    : message
                                            ),
                                        }
                                        : thread
                                ),
                            },
                        };
                    });
                },
                (done) => {
                    setThreadsStore((prev) => {
                        const bucket = ensureBucket(prev, currentChatKey);
                        return {
                            ...prev,
                            [currentChatKey]: {
                                activeThreadId: threadId,
                                threads: bucket.threads.map((thread) =>
                                    thread.id === threadId
                                        ? {
                                            ...thread,
                                            messages: thread.messages.map((message) =>
                                                message.id === placeholder.id
                                                    ? {
                                                        ...message,
                                                        model: done.model || model,
                                                        sources: Array.isArray(done.sources) ? done.sources : [],
                                                        searchProvider: done.searchProvider || null,
                                                    }
                                                    : message
                                            ),
                                        }
                                        : thread
                                ),
                            },
                        };
                    });
                },
                controller.signal,
                imageAttachments
            );
            if (!streamed) {
                setThreadsStore((prev) => {
                    const bucket = ensureBucket(prev, currentChatKey);
                    return {
                        ...prev,
                        [currentChatKey]: {
                            activeThreadId: threadId,
                            threads: bucket.threads.map((thread) =>
                                thread.id === threadId
                                    ? {
                                        ...thread,
                                        messages: thread.messages.map((message) =>
                                            message.id === placeholder.id
                                                ? {
                                                    ...message,
                                                    content: reply,
                                                    model,
                                                    sources: Array.isArray(sources) ? sources : [],
                                                    searchProvider: searchProvider || null,
                                                }
                                                : message
                                        ),
                                    }
                                    : thread
                            ),
                        },
                    };
                });
            }
        } catch (err) {
            if (err?.name === 'AbortError') return;
            appendMessageToThread(currentChatKey, threadId, {
                id: uid('msg'),
                role: 'assistant',
                senderName: activeMember.name,
                senderRole: 'Error',
                content: `Error: ${err.message}`,
                model: 'Unavailable',
                sources: [],
                searchProvider: null,
                createdAt: new Date().toISOString(),
            });
        } finally {
            setLoading(false);
        }
    }

    async function runTeamMemberTurn(targetMember, promptText, hopsDone, historySnapshot, threadId, images = []) {
        if (!activeTeam || !targetMember) return;
        const teamChatKey = `team:${activeTeam.id}`;
        setLoading(true);
        setPendingHandoff(null);

        const placeholder = {
            id: uid('msg'),
            role: 'assistant',
            senderName: targetMember.name,
            senderRole: targetMember.role,
            memberId: targetMember.id,
            content: '',
            model: targetMember.model || 'Auto Fallback',
            sources: [],
            searchProvider: null,
            createdAt: new Date().toISOString(),
        };
        appendMessageToThread(teamChatKey, threadId, placeholder);

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            const { reply, model, sources, searchProvider, streamed } = await callMemberApi(
                targetMember,
                promptText,
                historySnapshot,
                (delta) => {
                    setThreadsStore((prev) => {
                        const bucket = ensureBucket(prev, teamChatKey);
                        return {
                            ...prev,
                            [teamChatKey]: {
                                activeThreadId: threadId,
                                threads: bucket.threads.map((thread) =>
                                    thread.id === threadId
                                        ? {
                                            ...thread,
                                            messages: thread.messages.map((message) =>
                                                message.id === placeholder.id
                                                    ? { ...message, content: `${message.content}${delta}` }
                                                    : message
                                            ),
                                        }
                                        : thread
                                ),
                            },
                        };
                    });
                },
                (done) => {
                    setThreadsStore((prev) => {
                        const bucket = ensureBucket(prev, teamChatKey);
                        return {
                            ...prev,
                            [teamChatKey]: {
                                activeThreadId: threadId,
                                threads: bucket.threads.map((thread) =>
                                    thread.id === threadId
                                        ? {
                                            ...thread,
                                            messages: thread.messages.map((message) =>
                                                message.id === placeholder.id
                                                    ? {
                                                        ...message,
                                                        model: done.model || model,
                                                        sources: Array.isArray(done.sources) ? done.sources : [],
                                                        searchProvider: done.searchProvider || null,
                                                    }
                                                    : message
                                            ),
                                        }
                                        : thread
                                ),
                            },
                        };
                    });
                },
                controller.signal,
                images
            );
            const cleanReply = stripRelayHandoffTag(reply);
            const aiMsg = {
                id: placeholder.id,
                role: 'assistant',
                senderName: targetMember.name,
                senderRole: targetMember.role,
                memberId: targetMember.id,
                content: cleanReply || reply,
                model,
                sources,
                searchProvider,
                createdAt: new Date().toISOString(),
            };
            if (!streamed) {
                setThreadsStore((prev) => {
                    const bucket = ensureBucket(prev, teamChatKey);
                    return {
                        ...prev,
                        [teamChatKey]: {
                            activeThreadId: threadId,
                            threads: bucket.threads.map((thread) =>
                                thread.id === threadId
                                    ? {
                                        ...thread,
                                        messages: thread.messages.map((message) =>
                                            message.id === placeholder.id ? aiMsg : message
                                        ),
                                    }
                                    : thread
                            ),
                        },
                    };
                });
            }

            const explicitNextMember = parseRelayHandoff(reply, activeMembers);
            const alternatingNextMember = getNextMember(targetMember.id);
            const nextMember =
                explicitNextMember &&
                explicitNextMember.id !== targetMember.id
                    ? explicitNextMember
                    : alternatingNextMember;
            const updatedHistory = [...historySnapshot, aiMsg];
            if (!nextMember) return;

            const handoffPrompt = `Context from the previous team note:\n${cleanReply || reply}\n\nGive your perspective as ${nextMember.name} (${nextMember.role}) in one speaker voice.`;
            const nextHopsDone = hopsDone + 1;
            const maxAllowedHops = clampRelayHops(maxRelayHopsRef.current);

            if (autoRelayRef.current && nextHopsDone <= maxAllowedHops) {
                await runTeamMemberTurn(nextMember, handoffPrompt, nextHopsDone, updatedHistory, threadId);
            } else if (!autoRelayRef.current) {
                setPendingHandoff({
                    threadId,
                    fromMember: targetMember,
                    toMemberId: nextMember.id,
                    promptText: handoffPrompt,
                    hopsDone: nextHopsDone,
                    historySnapshot: updatedHistory,
                });
            }
        } catch (err) {
            if (err?.name === 'AbortError') return;
            appendMessageToThread(teamChatKey, threadId, {
                id: uid('msg'),
                role: 'assistant',
                senderName: targetMember.name,
                senderRole: 'Error',
                content: `Error: ${err.message}`,
                model: 'Unavailable',
                sources: [],
                searchProvider: null,
                createdAt: new Date().toISOString(),
            });
        } finally {
            setLoading(false);
        }
    }

    async function handleSendTeamMessage(e) {
        e.preventDefault();
        const text = chatInput.trim();
        if ((!text && attachments.length === 0) || loading || !activeTeam || activeMembers.length === 0) return;

        const teamChatKey = `team:${activeTeam.id}`;
        const bucket = ensureBucket(threadsStore, teamChatKey);
        const threadId = bucket.activeThreadId || bucket.threads[0].id;
        const baseHistory = bucket.threads.find((t) => t.id === threadId)?.messages || [];

        const startMember =
            activeMembers.find((m) => m.id === selectedStartMemberId) || activeMembers[0];
        const attachmentContext = buildAttachmentContext(attachments);
        const imageAttachments = attachments
            .filter((item) => item.kind === 'image')
            .map((item) => ({ mimeType: item.mimeType, dataUrl: item.dataUrl }));
        const promptText = [text || 'Please review the attached files and images.', attachmentContext].filter(Boolean).join('\n\n');
        const attachmentNames = attachments.map((item) => item.name);

        const userMsg = {
            id: uid('msg'),
            role: 'user',
            senderName: 'You',
            content: promptText,
            attachmentNames,
            createdAt: new Date().toISOString(),
        };
        const historySnapshot = [...baseHistory, userMsg];
        setChatInput('');
        setAttachments([]);
        setAttachmentNotice('');
        setPendingHandoff(null);
        appendMessageToThread(teamChatKey, threadId, userMsg);
        await runTeamMemberTurn(startMember, promptText, 0, historySnapshot, threadId, imageAttachments);
    }

    function handleStopResponse() {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        setPendingHandoff(null);
        setLoading(false);
    }

    async function handleApproveHandoff() {
        if (!pendingHandoff || loading) return;
        const nextMember = activeMembers.find((m) => m.id === pendingHandoff.toMemberId);
        if (!nextMember) {
            setPendingHandoff(null);
            return;
        }
        await runTeamMemberTurn(
            nextMember,
            pendingHandoff.promptText,
            pendingHandoff.hopsDone,
            pendingHandoff.historySnapshot || activeMessages,
            pendingHandoff.threadId || activeThread?.id
        );
    }

    const isChatView = Boolean(activeDept && activeTeam && teamView === 'chat');

    return (
        <section
            className="page"
            style={{
                ...styles.page,
                ...(isChatView
                    ? isMobile
                        ? styles.pageChatMobile
                        : styles.pageChatDesktop
                    : {}),
            }}
        >
            <header style={{ ...styles.header, ...(isMobile ? styles.headerMobile : {}) }}>
                <div style={styles.headerLeft}>
                    <div style={styles.eyebrowRow}>
                        {!sidebarOpen && (
                            <button
                                type="button"
                                onClick={onOpenSidebar}
                                style={styles.menuBtn}
                                aria-label="Show AlexLife menu"
                            >
                                ☰
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setActiveDeptId(null);
                                setActiveTeamId(null);
                                setTeamView('members');
                                setChatTarget('team');
                                setPendingHandoff(null);
                            }}
                            style={{
                                ...styles.crumbBtn,
                                color: !activeDept ? 'var(--accent-warm, #c97a40)' : 'var(--muted, #a39787)',
                            }}
                        >
                            Alex Teams
                        </button>
                        {activeDept && (
                            <>
                                <span style={styles.crumbSep}>/</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setActiveTeamId(null);
                                        setTeamView('members');
                                        setChatTarget('team');
                                        setPendingHandoff(null);
                                    }}
                                    style={{
                                        ...styles.crumbBtn,
                                        color: !activeTeam ? 'var(--accent-warm, #c97a40)' : 'var(--muted, #a39787)',
                                    }}
                                >
                                    Department
                                </button>
                            </>
                        )}
                        {activeTeam && (
                            <>
                                <span style={styles.crumbSep}>/</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setTeamView('members');
                                        setPendingHandoff(null);
                                    }}
                                    style={{
                                        ...styles.crumbBtn,
                                        color: teamView === 'members' ? 'var(--accent-warm, #c97a40)' : 'var(--muted, #a39787)',
                                    }}
                                >
                                    Team
                                </button>
                            </>
                        )}
                        {isChatView && (
                            <>
                                <span style={styles.crumbSep}>/</span>
                                <span style={{ ...styles.crumbBtn, color: 'var(--accent-warm, #c97a40)' }}>
                                    {isTeamRoom ? 'Chat' : activeMember?.name}
                                </span>
                            </>
                        )}
                    </div>

                    <h1 style={{ ...styles.title, ...(isMobile ? styles.titleMobile : {}) }}>
                        {activeTeam ? activeTeam.name : activeDept ? activeDept.name : 'Departments'}
                    </h1>
                    <p style={styles.subtitle}>
                        {activeTeam
                            ? activeTeam.description
                            : activeDept
                                ? activeDept.description
                                : 'Organize AI teams by department, then configure members inside each team.'}
                    </p>
                </div>

                <div style={{ ...styles.headerActions, ...(isMobile ? styles.headerActionsMobile : {}) }}>
                    {activeTeam && (
                        <button type="button" onClick={() => setShowTeamMemory(true)} style={styles.secondaryBtn}>
                            Memory
                        </button>
                    )}
                    {(activeDept || activeTeam) && (
                        <button type="button" onClick={handleGoBack} style={styles.backBtn}>
                            ← Back
                        </button>
                    )}
                    {!activeDept && (
                        <button
                            type="button"
                            onClick={() => setShowDeptForm((v) => !v)}
                            style={styles.primaryBtn}
                        >
                            {showDeptForm ? 'Cancel' : '+ Create Department'}
                        </button>
                    )}
                    {activeDept && !activeTeam && (
                        <button
                            type="button"
                            onClick={() => setShowTeamForm((v) => !v)}
                            style={styles.primaryBtn}
                        >
                            {showTeamForm ? 'Cancel' : '+ Create Team'}
                        </button>
                    )}
                    {activeTeam && teamView === 'members' && (
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    setChatTarget('team');
                                    setTeamView('chat');
                                    setPendingHandoff(null);
                                }}
                                style={styles.secondaryBtn}
                            >
                                Chat Box
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowMemberForm((v) => {
                                        if (v) setEditingMemberId(null);
                                        return !v;
                                    });
                                    if (!showMemberForm) {
                                        setMemberName('');
                                        setMemberRole('');
                                        setMemberModel(MODEL_OPTIONS[0].id);
                                        setMemberCreativity(5);
                                        setMemberPrompt('');
                                    }
                                }}
                                style={styles.primaryBtn}
                            >
                                {showMemberForm ? 'Cancel' : '+ Add Member'}
                            </button>
                        </>
                    )}
                </div>
            </header>

            {/* LEVEL 1: DEPARTMENTS */}
            {!activeDept && (
                <>
                    {showDeptForm && (
                        <div
                            role="presentation"
                            onMouseDown={(e) => {
                                if (e.target === e.currentTarget) setShowDeptForm(false);
                            }}
                            style={styles.memberModalBackdrop}
                        >
                            <form
                                onSubmit={handleCreateDept}
                                onMouseDown={(e) => e.stopPropagation()}
                                style={styles.memberModalCard}
                            >
                                <div style={styles.memberModalHeader}>
                                    <h2 style={styles.memberModalTitle}>Create Department</h2>
                                    <button
                                        type="button"
                                        onClick={() => setShowDeptForm(false)}
                                        style={styles.deleteBtn}
                                        title="Close"
                                        aria-label="Close department form"
                                    >
                                        ×
                                    </button>
                                </div>
                                <div style={styles.memberModalBody}>
                                    <input
                                        type="text"
                                        placeholder="Department name (e.g. Restaurant Department)"
                                        value={deptName}
                                        onChange={(e) => setDeptName(e.target.value)}
                                        style={styles.input}
                                        required
                                    />
                                    <input
                                        type="text"
                                        placeholder="Short description"
                                        value={deptDesc}
                                        onChange={(e) => setDeptDesc(e.target.value)}
                                        style={styles.input}
                                    />
                                </div>
                                <div style={styles.memberModalActions}>
                                    <button type="button" onClick={() => setShowDeptForm(false)} style={styles.backBtn}>
                                        Cancel
                                    </button>
                                    <button type="submit" style={styles.saveBtn}>Add Department</button>
                                </div>
                            </form>
                        </div>
                    )}

                    <div style={styles.grid}>
                        {departments.map((dept) => {
                            const totalMembers = dept.teams.reduce((sum, t) => sum + (t.members || []).length, 0);
                            return (
                                <div key={dept.id} onClick={() => setActiveDeptId(dept.id)} style={styles.card}>
                                    <div style={styles.cardTop}>
                                        <h2 style={styles.cardTitle}>{dept.name}</h2>
                                        <button
                                            type="button"
                                            onClick={(e) => handleDeleteDept(e, dept.id)}
                                            style={styles.deleteBtn}
                                            title="Delete department"
                                        >
                                            ×
                                        </button>
                                    </div>
                                    <p style={styles.cardDesc}>{dept.description}</p>
                                    <div style={styles.metaRow}>
                                        <span style={styles.badge}>
                                            {dept.teams.length} {dept.teams.length === 1 ? 'Team' : 'Teams'}
                                        </span>
                                        <span style={styles.badge}>
                                            {totalMembers} {totalMembers === 1 ? 'Member' : 'Members'}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}

            {/* LEVEL 2: TEAMS */}
            {activeDept && !activeTeam && (
                <>
                    {showTeamForm && (
                        <div
                            role="presentation"
                            onMouseDown={(e) => {
                                if (e.target === e.currentTarget) setShowTeamForm(false);
                            }}
                            style={styles.memberModalBackdrop}
                        >
                            <form
                                onSubmit={handleCreateTeam}
                                onMouseDown={(e) => e.stopPropagation()}
                                style={styles.memberModalCard}
                            >
                                <div style={styles.memberModalHeader}>
                                    <h2 style={styles.memberModalTitle}>Create Team</h2>
                                    <button
                                        type="button"
                                        onClick={() => setShowTeamForm(false)}
                                        style={styles.deleteBtn}
                                        title="Close"
                                        aria-label="Close team form"
                                    >
                                        ×
                                    </button>
                                </div>
                                <div style={styles.memberModalBody}>
                                    <input
                                        type="text"
                                        placeholder="Team name (e.g. Landscape, Architecture)"
                                        value={teamName}
                                        onChange={(e) => setTeamName(e.target.value)}
                                        style={styles.input}
                                        required
                                    />
                                    <input
                                        type="text"
                                        placeholder="Team focus"
                                        value={teamDesc}
                                        onChange={(e) => setTeamDesc(e.target.value)}
                                        style={styles.input}
                                    />
                                </div>
                                <div style={styles.memberModalActions}>
                                    <button type="button" onClick={() => setShowTeamForm(false)} style={styles.backBtn}>
                                        Cancel
                                    </button>
                                    <button type="submit" style={styles.saveBtn}>Add Team</button>
                                </div>
                            </form>
                        </div>
                    )}

                    {activeDept.teams.length === 0 ? (
                        <div style={styles.emptyCard}>
                            No teams yet in <strong>{activeDept.name}</strong>. Click <strong>+ Create Team</strong> to add one.
                        </div>
                    ) : (
                        <div style={styles.grid}>
                            {activeDept.teams.map((team) => {
                                const count = (team.members || []).length;
                                return (
                                    <div
                                        key={team.id}
                                        onClick={() => {
                                            setActiveTeamId(team.id);
                                            setTeamView('members');
                                            setChatTarget('team');
                                        }}
                                        style={styles.card}
                                    >
                                        <div style={styles.cardTop}>
                                            <h2 style={styles.cardTitle}>{team.name}</h2>
                                            <button
                                                type="button"
                                                onClick={(e) => handleDeleteTeam(e, team.id)}
                                                style={styles.deleteBtn}
                                                title="Delete team"
                                            >
                                                ×
                                            </button>
                                        </div>
                                        <p style={styles.cardDesc}>{team.description}</p>
                                        <div style={styles.metaRow}>
                                            <span style={styles.badge}>
                                                {count} {count === 1 ? 'Member' : 'Members'}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setActiveTeamId(team.id);
                                                    setChatTarget('team');
                                                    setTeamView('chat');
                                                }}
                                                style={styles.chatQuickBtn}
                                            >
                                                Chat Box →
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </>
            )}

            {/* LEVEL 3A: MEMBERS LIST */}
            {activeDept && activeTeam && teamView === 'members' && (
                <>
                    {showMemberForm && (
                        <div
                            role="presentation"
                            onMouseDown={(e) => {
                                if (e.target === e.currentTarget) {
                                    setEditingMemberId(null);
                                    setShowMemberForm(false);
                                }
                            }}
                            style={styles.memberModalBackdrop}
                        >
                            <form
                                onSubmit={handleCreateMember}
                                onMouseDown={(e) => e.stopPropagation()}
                                style={styles.memberModalCard}
                            >
                                <div style={styles.memberModalHeader}>
                                    <h2 style={styles.memberModalTitle}>
                                        {editingMemberId ? 'Edit Member' : 'Add Member'}
                                    </h2>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditingMemberId(null);
                                            setShowMemberForm(false);
                                        }}
                                        style={styles.deleteBtn}
                                        title="Close"
                                        aria-label="Close member form"
                                    >
                                        ×
                                    </button>
                                </div>
                                <div style={styles.memberModalBody}>
                                    <div style={styles.splitRow}>
                                        <input
                                            type="text"
                                            placeholder="Member name (e.g. Julian)"
                                            value={memberName}
                                            onChange={(e) => setMemberName(e.target.value)}
                                            style={styles.input}
                                            required
                                        />
                                        <input
                                            type="text"
                                            placeholder="Role title (e.g. Planting Lead)"
                                            value={memberRole}
                                            onChange={(e) => setMemberRole(e.target.value)}
                                            style={styles.input}
                                        />
                                    </div>
                                    <select
                                        value={memberModel}
                                        onChange={(e) => setMemberModel(e.target.value)}
                                        style={styles.input}
                                    >
                                        {MODEL_OPTIONS.map((m) => (
                                            <option key={m.id} value={m.id}>
                                                {m.label}
                                            </option>
                                        ))}
                                    </select>
                                    <div style={styles.creativityControl}>
                                        <div style={styles.creativityHeader}>
                                            <label htmlFor="member-creativity">Creativity</label>
                                            <strong>{memberCreativity} · {creativityLabel(memberCreativity)}</strong>
                                        </div>
                                        <input
                                            id="member-creativity"
                                            type="range"
                                            min={0}
                                            max={10}
                                            step={1}
                                            value={memberCreativity}
                                            onChange={(e) => setMemberCreativity(Number(e.target.value))}
                                            style={styles.creativitySlider}
                                        />
                                    </div>
                                    <textarea
                                        placeholder="System prompt / instructions for this member..."
                                        value={memberPrompt}
                                        onChange={(e) => setMemberPrompt(e.target.value)}
                                        style={{ ...styles.input, minHeight: '96px', resize: 'vertical' }}
                                    />
                                </div>
                                <div style={styles.memberModalActions}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditingMemberId(null);
                                            setShowMemberForm(false);
                                        }}
                                        style={styles.backBtn}
                                    >
                                        Cancel
                                    </button>
                                    <button type="submit" style={styles.saveBtn}>
                                        {editingMemberId ? 'Save Changes' : 'Add Member'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    )}

                    {activeMembers.length === 0 ? (
                        <div style={styles.emptyCard}>
                            No members yet in <strong>{activeTeam.name}</strong>. Click <strong>+ Add Member</strong>—they will automatically get their own 1-on-1 chat and join the Team Chat.
                        </div>
                    ) : (
                        <div style={styles.grid}>
                            {activeMembers.map((member) => (
                                <div
                                    key={member.id}
                                    onClick={() => {
                                        setChatTarget(member.id);
                                        setTeamView('chat');
                                        setPendingHandoff(null);
                                    }}
                                    style={{
                                        ...styles.memberCard,
                                        ...(chatTarget === member.id ? styles.memberCardActive : null),
                                    }}
                                >
                                    <div style={styles.cardTop}>
                                        <div>
                                            <h2 style={styles.cardTitle}>{member.name}</h2>
                                            <div style={styles.roleText}>{member.role}</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteMember(member.id);
                                            }}
                                            style={styles.deleteBtn}
                                            title="Delete member"
                                        >
                                            ×
                                        </button>
                                    </div>
                                    <p style={styles.cardDesc}>
                                        {member.systemPrompt || 'No custom system prompt set yet.'}
                                    </p>
                                    <div style={styles.metaRow}>
                                        <span style={styles.modelBadge}>
                                            {MODEL_OPTIONS.find((m) => m.id === member.model)?.label || member.model}
                                        </span>
                                        <span style={styles.creativityBadge}>
                                            Creativity {Math.min(10, Math.max(0, Number(member.creativity ?? 5)))}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={(e) => handleEditMember(e, member)}
                                            style={styles.editMemberBtn}
                                            title="Edit member"
                                            aria-label={`Edit ${member.name}`}
                                        >
                                            Edit
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}

            {/* LEVEL 3B: CHAT WORKSPACE */}
            {isChatView && (
                <div style={{ ...styles.workspaceShell, ...(isMobile ? styles.workspaceShellMobile : {}) }}>
                    <aside
                        style={{ ...styles.rosterPane, ...(isMobile ? styles.rosterPaneMobile : {}) }}
                        aria-label="Team chats and members"
                    >
                        <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => {
                                e.currentTarget.blur();
                                setChatTarget('team');
                                setPendingHandoff(null);
                            }}
                            style={{
                                ...styles.pinnedTeamBtn,
                                ...(isMobile ? styles.rosterChipMobile : {}),
                                ...(isTeamRoom ? styles.rosterItemActive : {}),
                            }}
                        >
                            <div style={styles.rosterName}>Team Chat</div>
                            <div style={styles.rosterSub}>
                                {isMobile
                                    ? `${activeMembers.length} members`
                                    : `${activeDept?.name || 'Department'} · ${activeMembers.length} members`}
                            </div>
                        </button>

                        {!isMobile && <div style={styles.rosterLabel}>Members</div>}
                        <div style={{ ...styles.rosterList, ...(isMobile ? styles.rosterListMobile : {}) }}>
                            {activeMembers.length === 0 ? (
                                <div style={styles.rosterEmpty}>No members yet</div>
                            ) : (
                                    activeMembers.map((member, idx) => {
                                        const active = !isTeamRoom && activeMember?.id === member.id;
                                        const nextMember = activeMembers[idx + 1];
                                        const nextActive = nextMember && !isTeamRoom && activeMember?.id === nextMember.id;
                                        const showDivider = !isMobile && !active && !nextActive && idx < activeMembers.length - 1;

                                        return (
                                            <React.Fragment key={member.id}>
                                                <button
                                                    type="button"
                                                    onMouseDown={(e) => e.preventDefault()}
                                                    onClick={(e) => {
                                                        e.currentTarget.blur();
                                                        setChatTarget(member.id);
                                                        setPendingHandoff(null);
                                                    }}
                                                    style={{
                                                        ...styles.rosterItem,
                                                        ...(isMobile ? styles.rosterChipMobile : {}),
                                                        ...(active ? styles.rosterItemActive : {}),
                                                    }}
                                                >
                                                    <div style={styles.rosterName}>{member.name}</div>
                                                    {!isMobile && <div style={styles.rosterSub}>{member.role}</div>}
                                                </button>
                                                {showDivider && (
                                                    <div
                                                        aria-hidden="true"
                                                        style={{
                                                            height: '1px',
                                                            margin: '2px 10px',
                                                            background: 'rgba(232, 224, 210, 0.06)',
                                                        }}
                                                    />
                                                )}
                                            </React.Fragment>
                                        );
                                    })

                            )}
                        </div>
                    </aside>

                    <div style={styles.chatMain}>
                        <div style={styles.chatControlBar}>
                            <div style={styles.controlGroup}>
                                {!isTeamRoom && (
                                    <span style={styles.modelBadge}>
                                        {MODEL_OPTIONS.find((m) => m.id === activeMember?.model)?.label || activeMember?.model}
                                    </span>
                                )}


                                <span style={styles.controlLabel}>
                                    {isTeamRoom
                                        ? `${activeMembers.length} in room`
                                        : `${activeMember?.name} · 1-on-1`}
                                </span>
                                {isTeamRoom && activeMembers.length > 0 && (
                                    <>
                                        <span style={styles.controlLabel}>Start:</span>
                                        <select
                                            value={selectedStartMemberId}
                                            onChange={(e) => setSelectedStartMemberId(e.target.value)}
                                            style={styles.controlSelect}
                                        >
                                            {activeMembers.map((m) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.name}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={maxRelayHops}
                                            onChange={(e) => {
                                                const nextValue = clampRelayHops(e.target.value);
                                                setMaxRelayHops(nextValue);
                                                maxRelayHopsRef.current = nextValue;
                                            }}
                                            style={styles.controlSelect}
                                            aria-label="Max relay hops"
                                        >
                                            {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                                                <option key={n} value={n}>
                                                    {n} hops
                                                </option>
                                            ))}
                                        </select>

                                        <label style={styles.toggleLabel}>
                                            <input
                                                type="checkbox"
                                                checked={autoRelay}
                                                onChange={(e) => {
                                                    setAutoRelay(e.target.checked);
                                                    autoRelayRef.current = e.target.checked;
                                                }}
                                                style={{ accentColor: '#c97a40', cursor: 'pointer' }}
                                            />
                                            <span>Auto-Relay: <strong>{autoRelay ? `ON (${clampRelayHops(maxRelayHops)})` : 'OFF'}</strong></span>
                                        </label>
                                    </>
                                )}
                            </div>

                            <div style={styles.controlGroup}>
                                {activeMessages.length > 0 && (
                                    <button type="button" onClick={handleClearActiveThread} style={styles.clearBtn}>
                                        Clear
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowHistory((v) => !v)}
                                    style={{
                                        ...styles.historyToggleBtn,
                                        ...(showHistory ? styles.historyToggleActive : {}),
                                    }}
                                >
                                    {showHistory ? 'Hide History' : `History (${roomThreads.length || 1})`}
                                </button>
                                <button type="button" onClick={handleNewThread} style={styles.newThreadBtn}>
                                    + New Thread
                                </button>
                            </div>
                        </div>

                        <div style={styles.chatBody}>
                            {showHistory && isMobile && (
                                <aside style={styles.historyDrawerMobile} aria-label="Chat history">
                                    <div style={styles.historyHeader}>
                                        <span style={styles.historyTitle}>Threads</span>
                                        <button
                                            type="button"
                                            onClick={() => setShowHistory(false)}
                                            style={styles.threadDeleteBtn}
                                            aria-label="Close threads"
                                        >
                                            ×
                                        </button>
                                    </div>
                                    <div style={styles.threadListMobile}>
                                        {roomThreads.map((t) => {
                                            const isCurrent = t.id === activeThread?.id;
                                            return (
                                                <div
                                                    key={t.id}
                                                    onClick={() => handleSelectThread(t.id)}
                                                    style={{
                                                        ...styles.threadChipMobile,
                                                        ...(isCurrent ? styles.threadItemActive : {}),
                                                    }}
                                                >
                                                    <div style={styles.threadMain}>
                                                        <div style={styles.threadTitle}>{t.title || 'Untitled'}</div>
                                                        <div style={styles.threadMeta}>
                                                            {t.messages.length} msg · {formatThreadDate(t.updatedAt)}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDeleteThread(t.id);
                                                        }}
                                                        style={styles.threadDeleteBtn}
                                                        title="Delete thread"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </aside>
                            )}

                            <div style={styles.messages}>
                                {activeMessages.length === 0 ? (
                                    <div style={styles.emptyChat}>
                                        {isTeamRoom
                                            ? activeMembers.length === 0
                                                ? 'Go back and add members—they automatically join Team Chat.'
                                                : autoRelay
                                                    ? `Auto-Relay is ON. Messages start with ${activeMembers.find((m) => m.id === selectedStartMemberId)?.name || 'the first member'}.`
                                                    : 'Approval mode is ON. Send a prompt and approve each handoff manually.'
                                            : `Private 1-on-1 chat with ${activeMember?.name} (${activeMember?.role}).`}
                                    </div>
                                ) : (
                                    activeMessages.map((msg) => (
                                        <div
                                            key={msg.id}
                                            style={{
                                                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                                maxWidth: isMobile ? '92%' : '76%',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                            }}
                                            onMouseEnter={() => setHoveredMessageId(msg.id)}
                                            onMouseLeave={() => setHoveredMessageId('')}
                                            onPointerDown={() => setHoveredMessageId(msg.id)}
                                        >
                                            <div
                                                style={{
                                                    ...styles.bubble,
                                                    width: '100%',
                                                    ...(msg.role === 'user' ? styles.userBubble : styles.aiBubble),
                                                }}
                                            >
                                            {msg.role !== 'user' && (
                                                <div style={styles.senderHeader}>
                                                    <strong style={{ color: '#f4efe6' }}>{msg.senderName}</strong>
                                                    {msg.senderRole && <span style={styles.senderRole}>· {msg.senderRole}</span>}
                                                </div>
                                            )}
                                            {editingMessageId === msg.id && msg.role === 'user' ? (
                                                <div>
                                                    <textarea
                                                        value={editDraft}
                                                        onChange={(e) => setEditDraft(e.target.value)}
                                                        style={{
                                                            ...styles.chatInput,
                                                            width: 'min(520px, 68vw)',
                                                            minHeight: '72px',
                                                            resize: 'vertical',
                                                            marginBottom: '8px',
                                                        }}
                                                    />
                                                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => { setEditingMessageId(''); setEditDraft(''); }}
                                                            style={styles.editCancelBtn}
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => saveEditedMessage(msg)}
                                                            disabled={!editDraft.trim()}
                                                            style={styles.primaryBtn}
                                                        >
                                                            Save &amp; Send
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <TeamsFormattedMessage content={msg.content} />
                                            )}
                                            {msg.role === 'assistant' && loading && !msg.content && (
                                                <div style={styles.thinkingRow} aria-live="polite">Thinking…</div>
                                            )}
                                            {msg.role !== 'user' && msg.sources?.length > 0 && (
                                                <details style={{ marginTop: '8px', fontSize: '12px', color: 'var(--muted)' }}>
                                                    <summary style={{ cursor: 'pointer', userSelect: 'none' }}>
                                                        Sources ({msg.sources.length})
                                                        {msg.searchProvider ? ` · via ${msg.searchProvider}` : ''}
                                                    </summary>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                                                        {msg.sources.map((s, idx) => (
                                                            <a
                                                                key={s.url || idx}
                                                                href={s.url}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                style={{ color: 'var(--accent-warm, #c97a40)', textDecoration: 'underline' }}
                                                            >
                                                                {s.title || s.url}
                                                            </a>
                                                        ))}
                                                    </div>
                                                </details>
                                            )}
                                            <div className="msg-meta">
                                                {msg.model && <span>{msg.model} · </span>}
                                                <span>{formatTime(msg.createdAt)}</span>
                                            </div>
                                            </div>
                                            <div
                                                style={{
                                                    ...styles.messageActions,
                                                    justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                                    opacity: hoveredMessageId === msg.id || copiedMessageId === msg.id ? 1 : 0,
                                                    pointerEvents: hoveredMessageId === msg.id || copiedMessageId === msg.id ? 'auto' : 'none',
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyMessage(msg.id, msg.content)}
                                                    style={styles.messageActionBtn}
                                                    title={copiedMessageId === msg.id ? 'Copied' : msg.role === 'user' ? 'Copy prompt' : 'Copy'}
                                                    aria-label={copiedMessageId === msg.id ? 'Copied' : 'Copy'}
                                                >
                                                    <CopyIcon checked={copiedMessageId === msg.id} />
                                                </button>
                                                {msg.role === 'user' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setEditingMessageId(msg.id); setEditDraft(msg.content); }}
                                                        style={styles.messageActionBtn}
                                                        title="Edit"
                                                        aria-label="Edit"
                                                    >
                                                        <PencilIcon />
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => handlePinTeamMessage(msg.content)}
                                                    style={styles.messageActionBtn}
                                                    title="Pin to team memory"
                                                    aria-label="Pin to team memory"
                                                >
                                                    <PinIcon />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                                <div ref={bottomRef} />
                            </div>

                            {showHistory && !isMobile && (
                                <aside style={styles.historyDrawer} aria-label="Chat history">
                                    <div style={styles.historyHeader}>
                                        <span style={styles.historyTitle}>Threads</span>
                                    </div>
                                    <div style={styles.threadList}>
                                        {roomThreads.map((t) => {
                                            const isCurrent = t.id === activeThread?.id;
                                            return (
                                                <div
                                                    key={t.id}
                                                    onClick={() => handleSelectThread(t.id)}
                                                    style={{
                                                        ...styles.threadItem,
                                                        ...(isCurrent ? styles.threadItemActive : {}),
                                                    }}
                                                >
                                                    <div style={styles.threadMain}>
                                                        <div style={styles.threadTitle}>{t.title || 'Untitled'}</div>
                                                        <div style={styles.threadMeta}>
                                                            {t.messages.length} msg · {formatThreadDate(t.updatedAt)}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDeleteThread(t.id);
                                                        }}
                                                        style={styles.threadDeleteBtn}
                                                        title="Delete thread"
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

                        {isTeamRoom && pendingHandoff && !loading && (
                            <div style={styles.approvalBar}>
                                <div style={styles.approvalText}>
                                    <strong>{pendingHandoff.fromMember.name}</strong> finished. Hand off to:
                                    <select
                                        value={pendingHandoff.toMemberId}
                                        onChange={(e) =>
                                            setPendingHandoff((prev) => ({ ...prev, toMemberId: e.target.value }))
                                        }
                                        style={{ ...styles.controlSelect, marginLeft: '8px' }}
                                    >
                                        {activeMembers
                                            .filter((m) => m.id !== pendingHandoff.fromMember.id)
                                            .map((m) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.name} ({m.role})
                                                </option>
                                            ))}
                                    </select>
                                </div>
                                <div style={styles.approvalActions}>
                                    <button type="button" onClick={() => setPendingHandoff(null)} style={styles.backBtn}>
                                        Stop
                                    </button>
                                    <button type="button" onClick={handleApproveHandoff} style={styles.primaryBtn}>
                                        Approve & Send →
                                    </button>
                                </div>
                            </div>
                        )}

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

                        <form
                            onSubmit={isTeamRoom ? handleSendTeamMessage : handleSendMemberMessage}
                            style={styles.inputBar}
                        >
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
                                ref={chatInputRef}
                                rows={1}
                                value={chatInput}
                                onChange={(e) => setChatInput(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        e.currentTarget.form?.requestSubmit();
                                    }
                                }}
                                placeholder={
                                    isTeamRoom
                                        ? activeMembers.length === 0
                                            ? 'Add a member first...'
                                            : `Message ${activeTeam.name} team chat...`
                                        : `Message ${activeMember?.name}...`
                                }
                                style={{
                                    ...styles.chatInput,
                                    resize: 'none',
                                    minHeight: '44px',
                                    maxHeight: '140px',
                                    overflowY: 'auto',
                                    fontFamily: 'inherit',
                                    lineHeight: 1.4,
                                }}
                                disabled={loading || (isTeamRoom && activeMembers.length === 0)}
                            />
                            {loading ? (
                                <button type="button" onClick={handleStopResponse} style={styles.primaryBtn}>
                                    Stop
                                </button>
                            ) : (
                                <button
                                    type="submit"
                                    disabled={(!chatInput.trim() && attachments.length === 0) || (isTeamRoom && activeMembers.length === 0)}
                                    style={styles.primaryBtn}
                                >
                                    Send
                                </button>
                            )}
                        </form>
                    </div>
                </div>
            )}
            {showTeamMemory && activeTeam && (
                <PinnedMemoryModal
                    title={`${activeTeam.name} Team Memory`}
                    items={teamMemory}
                    onChange={setTeamMemory}
                    onClose={() => setShowTeamMemory(false)}
                />
            )}
        </section>
    );
}

const styles = {
    page: {
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
    },
    pageChatDesktop: {
        height: 'calc(100dvh - 48px)',
        maxHeight: 'calc(100dvh - 48px)',
        paddingBottom: '28px',
        overflow: 'hidden',
    },
    pageChatMobile: {
        height: 'calc(100dvh - 48px)',
        maxHeight: 'calc(100dvh - 48px)',
        paddingBottom: '12px',
        overflow: 'hidden',
    },
    header: {
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '12px 16px',
        marginBottom: '20px',
        maxWidth: '100%',
        minWidth: 0,
        flexShrink: 0,
    },
    headerMobile: { gap: '10px', marginBottom: '12px' },
    headerLeft: { flex: '1 1 240px', minWidth: 0, maxWidth: '100%' },
    eyebrowRow: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'nowrap',
        overflowX: 'auto',
        overflowY: 'hidden',
        WebkitOverflowScrolling: 'touch',
        overscrollBehaviorX: 'contain',
        scrollbarWidth: 'none',
        gap: '6px',
        marginBottom: '7px',
        maxWidth: '100%',
    },
    headerActions: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '10px',
        flexShrink: 1,
        maxWidth: '100%',
    },
    headerActionsMobile: { paddingTop: 0 },
    menuBtn: {
        padding: '2px 8px',
        borderRadius: '6px',
        border: '1px solid var(--line, rgba(232,224,210,0.14))',
        background: 'transparent',
        color: 'var(--text, #ede6d8)',
        cursor: 'pointer',
        marginRight: '4px',
        flexShrink: 0,
        outline: 'none',
    },
    backBtn: {
        height: '40px',
        padding: '0 14px',
        borderRadius: '9px',
        border: '1px solid var(--line, rgba(232,224,210,0.16))',
        background: 'var(--panel, #1e1915)',
        color: 'var(--text, #ede6d8)',
        fontSize: '13px',
        fontWeight: 600,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        outline: 'none',
    },
    secondaryBtn: {
        height: '40px',
        padding: '0 15px',
        borderRadius: '9px',
        border: '1px solid rgba(201, 122, 64, 0.45)',
        background: 'rgba(201, 122, 64, 0.14)',
        color: '#f4efe6',
        fontWeight: 700,
        fontSize: '13px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        outline: 'none',
    },
    crumbBtn: {
        background: 'none',
        border: 'none',
        padding: 0,
        fontSize: '11px',
        fontWeight: 700,
        textTransform: 'uppercase',
        letterSpacing: '1.4px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        flexShrink: 0,
        outline: 'none',
    },
    crumbSep: { color: 'var(--muted, #8c8070)', fontSize: '11px', flexShrink: 0 },
    title: { margin: 0, fontSize: '32px', lineHeight: 1.15, letterSpacing: '-0.02em', color: 'var(--text, #ede6d8)' },
    titleMobile: { fontSize: '26px' },
    subtitle: { margin: '6px 0 0', fontSize: '14px', color: 'var(--muted, #a39787)' },
    primaryBtn: {
        height: '40px',
        padding: '0 16px',
        borderRadius: '9px',
        border: '1px solid rgba(201, 122, 64, 0.45)',
        background: 'var(--accent-warm, #c97a40)',
        color: '#16120f',
        fontWeight: 700,
        fontSize: '13px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        outline: 'none',
    },
    formCard: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '18px',
        marginBottom: '20px',
        borderRadius: '14px',
        background: 'var(--panel, #1e1915)',
        border: '1px solid var(--line, rgba(232,224,210,0.14))',
    },
    memberModalBackdrop: {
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
    memberModalCard: {
        width: '100%',
        maxWidth: 560,
        borderRadius: '14px',
        background: 'var(--panel, #1e1915)',
        border: '1px solid var(--line, rgba(232,224,210,0.14))',
        boxShadow: '0 18px 48px rgba(0, 0, 0, 0.48)',
        overflow: 'hidden',
    },
    memberModalHeader: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '16px 18px',
        borderBottom: '1px solid var(--line, rgba(232,224,210,0.12))',
    },
    memberModalTitle: {
        margin: 0,
        fontSize: '18px',
        color: 'var(--text, #ede6d8)',
    },
    memberModalBody: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '18px',
    },
    memberModalActions: {
        display: 'flex',
        justifyContent: 'flex-end',
        gap: '8px',
        padding: '14px 18px',
        borderTop: '1px solid var(--line, rgba(232,224,210,0.12))',
    },
    splitRow: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' },
    input: {
        width: '100%',
        padding: '10px 12px',
        borderRadius: '9px',
        border: '1px solid var(--line, rgba(232,224,210,0.14))',
        background: '#14100d',
        color: 'var(--text, #ede6d8)',
        fontSize: '14px',
        boxSizing: 'border-box',
    },
    saveBtn: {
        alignSelf: 'flex-start',
        padding: '9px 18px',
        borderRadius: '9px',
        border: 'none',
        background: 'var(--accent, #6b8e67)',
        color: '#16120f',
        fontWeight: 700,
        fontSize: '13px',
        cursor: 'pointer',
        outline: 'none',
    },
    grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '14px' },
    card: {
        padding: '18px',
        borderRadius: '14px',
        background: 'var(--panel, #1e1915)',
        border: '1px solid var(--line, rgba(232,224,210,0.12))',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
    },
    memberCard: {
        padding: '18px',
        borderRadius: '14px',
        background: 'var(--panel, #1e1915)',
        border: '1px solid transparent',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        transition: 'border-color 0.16s ease, background 0.16s ease',
        outline: 'none',
    },
    memberCardActive: {
        border: '1px solid rgba(201, 122, 64, 0.65)',
        background: 'rgba(74, 46, 25, 0.8)',
    },

    cardTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' },
    cardTitle: { margin: 0, fontSize: '18px', color: 'var(--text, #ede6d8)' },
    roleText: { fontSize: '12px', color: 'var(--accent-warm, #c97a40)', marginTop: '3px' },
    cardDesc: { margin: 0, fontSize: '13px', lineHeight: 1.5, color: '#c7bcab', flex: 1 },
    metaRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '4px' },
    badge: { fontSize: '11px', padding: '4px 9px', borderRadius: '999px', background: 'rgba(232, 224, 210, 0.08)', color: '#ede6d8' },
    modelBadge: {
        fontSize: '11px',
        padding: '4px 9px',
        borderRadius: '999px',
        border: '1px solid rgba(201, 122, 64, 0.45)',
        background: 'rgba(201, 122, 64, 0.14)',
        color: '#f4efe6',
    },
    creativityBadge: {
        fontSize: '10px',
        color: 'var(--muted, #a39787)',
    },
    creativityControl: {
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
        padding: '10px 12px',
        borderRadius: '9px',
        border: '1px solid var(--line, rgba(232,224,210,0.12))',
        background: '#171310',
    },
    creativityHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '10px',
        color: 'var(--text, #ede6d8)',
        fontSize: '12px',
    },
    creativitySlider: {
        width: '100%',
        accentColor: 'var(--accent-warm, #c97a40)',
        cursor: 'pointer',
    },
    editMemberBtn: {
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid rgba(201, 122, 64, 0.45)',
        background: 'rgba(201, 122, 64, 0.14)',
        color: '#f4efe6',
        fontSize: '11px',
        cursor: 'pointer',
        outline: 'none',
    },
    chatQuickBtn: {
        padding: '4px 10px',
        borderRadius: '999px',
        border: '1px solid var(--line, rgba(232,224,210,0.2))',
        background: 'transparent',
        color: 'var(--text, #ede6d8)',
        fontSize: '11px',
        fontWeight: 600,
        cursor: 'pointer',
        outline: 'none',
    },
    deleteBtn: { background: 'transparent', border: 'none', color: 'var(--muted, #8c8070)', fontSize: '18px', lineHeight: 1, cursor: 'pointer', padding: '0 4px', outline: 'none' },
    emptyCard: {
        padding: '28px',
        borderRadius: '14px',
        border: '1px dashed var(--line, rgba(232,224,210,0.2))',
        color: 'var(--muted, #a39787)',
        fontSize: '14px',
        textAlign: 'center',
    },
    workspaceShell: {
        flex: 1,
        minHeight: 0,
        display: 'flex',
        borderRadius: '16px',
        background: 'var(--panel, #1e1915)',
        border: '1px solid var(--line, rgba(232,224,210,0.12))',
        overflow: 'hidden',
    },
    workspaceShellMobile: {
        flex: 1,
        minHeight: 0,
        flexDirection: 'column',
    },
    rosterPane: {
        width: '235px',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        background: '#171310',
        borderRight: '1px solid var(--line, rgba(232,224,210,0.12))',
        padding: '10px',
        gap: '8px',
    },
    rosterPaneMobile: {
        width: '100%',
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        borderRight: 'none',
        borderBottom: '1px solid var(--line, rgba(232,224,210,0.12))',
        padding: '8px 10px',
        gap: '6px',
        overflowX: 'auto',
        overflowY: 'hidden',
        WebkitOverflowScrolling: 'touch',
        overscrollBehaviorX: 'contain',
        scrollbarWidth: 'none',
    },
    pinnedTeamBtn: {
        width: '100%',
        textAlign: 'left',
        padding: '10px 12px',
        borderRadius: '10px',
        border: '1px solid transparent',
        background: 'transparent',
        color: '#c7bcab',
        cursor: 'pointer',
        flexShrink: 0,
        outline: 'none',
        boxShadow: 'none',
        transition: 'border-color 0.16s ease, background 0.16s ease, color 0.16s ease',
    },

    rosterLabel: {
        fontSize: '10px',
        fontWeight: 700,
        textTransform: 'uppercase',
        letterSpacing: '1.4px',
        color: 'var(--muted, #8c8070)',
        padding: '2px 4px 0',
    },
    rosterList: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' },
    rosterListMobile: {
        flex: 'none',
        flexDirection: 'row',
        overflowY: 'hidden',
        overflowX: 'auto',
        gap: '6px',
        WebkitOverflowScrolling: 'touch',
        overscrollBehaviorX: 'contain',
        scrollbarWidth: 'none',
    },
    rosterItem: {
        width: '100%',
        textAlign: 'left',
        padding: '9px 11px',
        borderRadius: '9px',
        border: '1px solid transparent',
        background: 'transparent',
        color: '#c7bcab',
        cursor: 'pointer',
        flexShrink: 0,
        outline: 'none',
        boxShadow: 'none',
        transition: 'border-color 0.16s ease, background 0.16s ease, color 0.16s ease',
    },
    rosterChipMobile: {
        width: 'auto',
        padding: '6px 11px',
        borderRadius: '999px',
        border: '1px solid transparent', 
        outline: 'none',
        boxShadow: 'none',
    },
    rosterItemActive: {
        border: '1px solid rgba(201, 122, 64, 0.65)',
        background: 'rgba(201, 122, 64, 0.22)',
        color: '#f4efe6',
        boxShadow: 'inset 0 0 0 1px rgba(201, 122, 64, 0.25)',
    },

    rosterName: { fontSize: '13px', fontWeight: 700, whiteSpace: 'nowrap' },
    rosterSub: { fontSize: '11px', color: 'var(--muted, #a39787)', marginTop: '2px', whiteSpace: 'nowrap' },
    rosterEmpty: { fontSize: '12px', color: 'var(--muted, #8c8070)', padding: '8px', whiteSpace: 'nowrap' },
    chatMain: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' },
    chatControlBar: {
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '10px',
        padding: '12px 16px',
        background: '#1a1512',
        borderBottom: '1px solid var(--line, rgba(232,224,210,0.12))',
        flexShrink: 0,
    },
    controlGroup: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' },
    controlLabel: { fontSize: '12px', color: 'var(--muted, #a39787)' },
    controlSelect: {
        padding: '5px 9px',
        borderRadius: '8px',
        border: '1px solid var(--line, rgba(232,224,210,0.16))',
        background: '#14100d',
        color: 'var(--text, #ede6d8)',
        fontSize: '12px',
    },
    toggleLabel: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#c7bcab', cursor: 'pointer' },
    clearBtn: {
        height: '30px',
        padding: '0 10px',
        borderRadius: '8px',
        border: '1px solid var(--line, rgba(232,224,210,0.14))',
        background: 'transparent',
        color: 'var(--muted, #a39787)',
        fontSize: '11px',
        cursor: 'pointer',
        outline: 'none',
    },
    historyToggleBtn: {
        height: '30px',
        padding: '0 11px',
        borderRadius: '8px',
        border: '1px solid var(--line, rgba(232,224,210,0.18))',
        background: 'rgba(232, 224, 210, 0.05)',
        color: '#ede6d8',
        fontSize: '12px',
        fontWeight: 600,
        cursor: 'pointer',
        outline: 'none',
    },
    historyToggleActive: { borderColor: 'rgba(201, 122, 64, 0.55)', background: 'rgba(201, 122, 64, 0.18)', color: '#f4efe6' },
    newThreadBtn: {
        height: '30px',
        padding: '0 11px',
        borderRadius: '8px',
        border: '1px solid rgba(201, 122, 64, 0.45)',
        background: 'rgba(201, 122, 64, 0.16)',
        color: '#f4efe6',
        fontSize: '12px',
        fontWeight: 600,
        cursor: 'pointer',
        outline: 'none',
    },
    chatBody: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'row', overflow: 'hidden' },
    historyDrawer: {
        width: '220px',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        background: '#171310',
        borderLeft: '1px solid var(--line, rgba(232,224,210,0.12))',
    },
    historyDrawerMobile: {
        position: 'fixed',
        left: '12px',
        right: '12px',
        bottom: 'calc(76px + env(safe-area-inset-bottom))',
        maxHeight: '42dvh',
        zIndex: 60,
        display: 'flex',
        flexDirection: 'column',
        borderRadius: '14px',
        background: '#171310',
        border: '1px solid rgba(201, 122, 64, 0.4)',
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.65)',
        overflow: 'hidden',
    },
    historyHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '10px 12px',
        borderBottom: '1px solid var(--line, rgba(232,224,210,0.1))',
    },
    historyTitle: { fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1.2px', color: 'var(--muted, #a39787)' },
    threadList: { flex: 1, overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' },
    threadListMobile: { overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' },
    threadItem: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', padding: '8px 10px', borderRadius: '9px', cursor: 'pointer', color: '#c7bcab', outline: 'none' },
    threadChipMobile: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        padding: '9px 12px',
        borderRadius: '10px',
        border: '1px solid rgba(232, 224, 210, 0.1)',
        background: '#1e1915',
        cursor: 'pointer',
        color: '#c7bcab',
        outline: 'none',
    },
    threadItemActive: { background: 'rgba(201, 122, 64, 0.18)', color: '#f4efe6' },
    threadMain: { minWidth: 0, flex: 1 },
    threadTitle: { fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
    threadMeta: { fontSize: '10px', color: 'var(--muted, #8c8070)', marginTop: '2px' },
    threadDeleteBtn: { background: 'transparent', border: 'none', color: 'var(--muted, #8c8070)', fontSize: '16px', lineHeight: 1, cursor: 'pointer', padding: '0 4px', outline: 'none' },
    messages: {
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        overscrollBehaviorY: 'contain',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
    },
    emptyChat: { margin: 'auto', maxWidth: '420px', textAlign: 'center', color: 'var(--muted, #a39787)', fontSize: '13px', lineHeight: 1.5 },
    bubble: { padding: '11px 14px', borderRadius: '14px', fontSize: '14px', lineHeight: 1.55, wordBreak: 'normal', overflowWrap: 'break-word' },
    userBubble: { alignSelf: 'flex-end', background: '#3a4d39', color: '#f4efe6', border: '1px solid rgba(107, 142, 103, 0.35)' },
    aiBubble: { alignSelf: 'flex-start', background: '#26201b', color: 'var(--text, #ede6d8)', border: '1px solid rgba(232, 224, 210, 0.08)' },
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
    senderHeader: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '12px', marginBottom: '5px' },
    senderRole: { color: 'var(--accent-warm, #c97a40)', fontSize: '11px' },
    approvalBar: {
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '10px',
        padding: '12px 16px',
        background: 'rgba(201, 122, 64, 0.12)',
        borderTop: '1px solid rgba(201, 122, 64, 0.35)',
        flexShrink: 0,
    },
    approvalText: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px', color: '#f4efe6' },
    approvalActions: { display: 'flex', gap: '8px' },
    inputBar: { display: 'flex', gap: '8px', padding: '12px', borderTop: '1px solid var(--line, rgba(232,224,210,0.12))', background: '#1a1512', flexShrink: 0 },
    attachmentsRow: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '6px',
        padding: '8px 12px',
        borderTop: '1px solid var(--line, rgba(232,224,210,0.12))',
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
        border: '1px solid var(--line, rgba(232,224,210,0.14))',
        background: 'transparent',
        color: 'var(--muted, #a39787)',
        display: 'grid',
        placeItems: 'center',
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
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        outline: 'none',
    },
    messageActions: {
        display: 'flex',
        gap: '2px',
        height: '32px',
        alignItems: 'center',
        marginTop: '2px',
        transition: 'opacity 0.16s ease',
    },
    editCancelBtn: {
        padding: '6px 10px',
        borderRadius: '8px',
        border: '1px solid rgba(232, 224, 210, 0.14)',
        background: 'transparent',
        color: 'var(--text, #ede6d8)',
        fontSize: '11px',
        cursor: 'pointer',
        outline: 'none',
    },
    chatInput: {
        flex: 1,
        minWidth: 0,
        padding: '11px 14px',
        borderRadius: '10px',
        border: '1px solid rgba(232, 224, 210, 0.14)',
        background: '#14100d',
        color: 'var(--text, #ede6d8)',
        fontSize: '15px',
        outline: 'none',
    },
};


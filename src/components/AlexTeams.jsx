import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';

const TEAMS_KEY = 'alexlife.teams.v1';
const TEAM_CHATS_KEY = 'alexlife.teams.chats.v1';
const MAX_AUTO_HOPS = 3; // Safety cap so Auto-Relay never loops infinitely

const INITIAL_DEPARTMENTS = [
  {
    id: 'dept-spatial',
    name: 'Spatial Department',
    description: 'Landscape & architectural design workflows',
    teams: [
      {
        id: 'team-landscape',
        name: 'Landscape',
        description: 'Planting palettes, site grading, microhabitats & tender drawings',
        members: [
          {
            id: 'mem-land-1',
            name: 'Planting Lead',
            role: 'Tropical & Biophilic Planting Member',
            model: 'gemini-3.5-flash-lite',
            systemPrompt:
              'You are a landscape architecture member focused on tropical planting palettes, drainage, microhabitats, and biophilic spatial frameworks.',
          },
        ],
      },
      {
        id: 'team-arch',
        name: 'Architecture',
        description: 'Massing, floor plans, sections & statutory compliance',
        members: [
          {
            id: 'mem-arch-1',
            name: 'Spatial Lead',
            role: 'Architectural Drafting & Compliance Member',
            model: 'gemini-3.5-flash-lite',
            systemPrompt:
              'You are an architectural design member focused on spatial layouts, section drawings, circulation, and clean minimalist documentation.',
          },
        ],
      },
    ],
  },
];

const MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'openrouter-free', label: 'OpenRouter Free' },
  { id: 'nemotron-3.5-super-vl', label: 'Nemotron 3.5 Super VL' },
];

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`}`;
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
            members: t.members ?? t.specialists ?? [],
          })),
        }));
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return INITIAL_DEPARTMENTS;
}

function loadChats() {
  try {
    const raw = localStorage.getItem(TEAM_CHATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore corrupted storage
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

function stripSpeakerPrefix(text, memberName) {
  if (!text) return '';
  let cleaned = text.trim();
  const escapedName = memberName ? memberName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  if (escapedName) {
    cleaned = cleaned.replace(new RegExp(`^\\[${escapedName}\\]\\s*:\\s*`, 'i'), '');
  }
  // Also trim leading screenplay-style turns if a model tries to speak for another member
  cleaned = cleaned.replace(/\n{1,2}\[[^\]]+\]\s*:\s*[\s\S]*$/, '').trim();
  return cleaned || text.trim();
}

export default function AlexTeams({ sidebarOpen = true, onOpenSidebar }) {
  const [departments, setDepartments] = useState(loadDepartments);
  const [chats, setChats] = useState(loadChats);
  const [activeDeptId, setActiveDeptId] = useState(null);
  const [activeTeamId, setActiveTeamId] = useState(null);

  // 'members' | 'team-chat' | 'member-chat'
  const [teamView, setTeamView] = useState('members');
  const [activeMemberId, setActiveMemberId] = useState(null);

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
  const [showMemberForm, setShowMemberForm] = useState(false);

  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [selectedStartMemberId, setSelectedStartMemberId] = useState('');
  const [autoRelay, setAutoRelay] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(TEAMS_KEY, JSON.stringify(departments));
    } catch {
      // ignore quota errors
    }
  }, [departments]);

  useEffect(() => {
    try {
      localStorage.setItem(TEAM_CHATS_KEY, JSON.stringify(chats));
    } catch {
      // ignore quota errors
    }
  }, [chats]);

  const activeDept = departments.find((d) => d.id === activeDeptId) ?? null;
  const activeTeam = activeDept?.teams?.find((t) => t.id === activeTeamId) ?? null;
  const activeMembers = activeTeam?.members || [];
  const activeMember = activeMembers.find((m) => m.id === activeMemberId) ?? null;

  // Separate chat threads:
  // - Team room: "team:<teamId>" (auto-created when team is created)
  // - 1-on-1 member room: "member:<memberId>" (auto-created when member is created)
  const currentChatKey =
    teamView === 'member-chat' && activeMember
      ? `member:${activeMember.id}`
      : activeTeam
      ? `team:${activeTeam.id}`
      : null;

  const activeMessages = currentChatKey
    ? chats[currentChatKey] || (teamView === 'team-chat' && activeTeam ? chats[activeTeam.id] || [] : [])
    : [];

  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedStartMemberId)) {
      setSelectedStartMemberId(activeMembers[0].id);
    }
  }, [activeTeamId, activeMembers.length]);

  useEffect(() => {
    if (teamView === 'team-chat' || teamView === 'member-chat') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeMessages.length, loading, pendingHandoff, teamView, activeMemberId]);

  // --- Department handlers ---
  function handleCreateDept(e) {
    e.preventDefault();
    const name = deptName.trim();
    if (!name) return;
    const next = {
      id: uid('dept'),
      name,
      description: deptDesc.trim() || 'Custom department',
      teams: [],
    };
    setDepartments((prev) => [...prev, next]);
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
      setActiveMemberId(null);
      setTeamView('members');
    }
  }

  // --- Team handlers (auto-creates team chat box) ---
  function handleCreateTeam(e) {
    e.preventDefault();
    const name = teamName.trim();
    if (!name || !activeDept) return;
    const newTeamId = uid('team');
    const nextTeam = {
      id: newTeamId,
      name,
      description: teamDesc.trim() || 'Focused team',
      members: [],
    };
    setDepartments((prev) =>
      prev.map((d) =>
        d.id === activeDept.id ? { ...d, teams: [...d.teams, nextTeam] } : d
      )
    );
    // Auto-create the shared Team Chat box immediately
    setChats((prev) => ({
      ...prev,
      [`team:${newTeamId}`]: prev[`team:${newTeamId}`] || [],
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
        d.id === activeDept.id
          ? { ...d, teams: d.teams.filter((t) => t.id !== teamId) }
          : d
      )
    );
    if (activeTeamId === teamId) {
      setActiveTeamId(null);
      setActiveMemberId(null);
      setTeamView('members');
    }
  }

  // --- Member handlers (auto-creates 1-on-1 chat box & auto-joins Team Chat) ---
  function handleCreateMember(e) {
    e.preventDefault();
    const name = memberName.trim();
    if (!name || !activeDept || !activeTeam) return;
    const newMemberId = uid('mem');
    const nextMember = {
      id: newMemberId,
      name,
      role: memberRole.trim() || 'AI Member',
      model: memberModel,
      systemPrompt: memberPrompt.trim(),
    };
    setDepartments((prev) =>
      prev.map((d) =>
        d.id !== activeDept.id
          ? d
          : {
              ...d,
              teams: d.teams.map((t) =>
                t.id !== activeTeam.id
                  ? t
                  : { ...t, members: [...(t.members || []), nextMember] }
              ),
            }
      )
    );
    // Auto-create the member's private 1-on-1 chat box
    setChats((prev) => ({
      ...prev,
      [`member:${newMemberId}`]: [],
    }));
    setMemberName('');
    setMemberRole('');
    setMemberPrompt('');
    setMemberModel(MODEL_OPTIONS[0].id);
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
    if (activeMemberId === memberId) {
      setActiveMemberId(null);
      setTeamView('members');
    }
  }

  function handleGoBack() {
    setPendingHandoff(null);
    if (teamView === 'member-chat') {
      setActiveMemberId(null);
      setTeamView('members');
    } else if (activeTeam) {
      setActiveTeamId(null);
      setShowMemberForm(false);
      setTeamView('members');
    } else if (activeDept) {
      setActiveDeptId(null);
      setShowTeamForm(false);
    }
  }

  // --- Shared Chat helpers ---
  function appendMessage(chatKey, msg) {
    if (!chatKey) return;
    setChats((prev) => ({
      ...prev,
      [chatKey]: [...(prev[chatKey] || []), msg],
    }));
  }

  function handleClearChat() {
    if (!currentChatKey) return;
    setPendingHandoff(null);
    setChats((prev) => ({ ...prev, [currentChatKey]: [] }));
  }

  function getNextMember(currentMemberId) {
    if (activeMembers.length < 2) return null;
    const idx = activeMembers.findIndex((m) => m.id === currentMemberId);
    if (idx === -1) return activeMembers[0];
    return activeMembers[(idx + 1) % activeMembers.length];
  }

    async function callMemberApi(member, promptText, history) {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) {
      throw new Error('Session expired. Please sign in again.');
    }

    const recentMessages = history.slice(-6).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.content,
    }));

    const speakerGuard = `You are ${member.name} (${member.role}). Reply strictly in your own voice as a single speaker. Never write [Name]: prefixes, dialogue tags, or responses on behalf of other team members.`;
    const combinedSystemPrompt = member.systemPrompt
      ? `${member.systemPrompt}\n\n${speakerGuard}`
      : speakerGuard;

    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        systemPrompt: combinedSystemPrompt,
        preferredModel: member.model || undefined,
        messages: [...recentMessages, { role: 'user', content: promptText }],
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Request failed.');
    }
    const rawReply = data.reply || 'No reply returned.';
    return {
      reply: stripSpeakerPrefix(rawReply, member.name),
      model: data.model || member.model || 'Auto Fallback',
    };
  }

  // --- 1-on-1 Member Chat ---
  async function handleSendMemberMessage(e) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || loading || !activeMember || !currentChatKey) return;

    const userMsg = {
      id: uid('msg'),
      role: 'user',
      senderName: 'You',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const historySnapshot = [...activeMessages, userMsg];
    setChatInput('');
    appendMessage(currentChatKey, userMsg);
    setLoading(true);

    try {
      const { reply, model } = await callMemberApi(activeMember, text, historySnapshot);
      appendMessage(currentChatKey, {
        id: uid('msg'),
        role: 'assistant',
        senderName: activeMember.name,
        senderRole: activeMember.role,
        memberId: activeMember.id,
        content: reply,
        model,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      appendMessage(currentChatKey, {
        id: uid('msg'),
        role: 'assistant',
        senderName: activeMember.name,
        senderRole: 'Error',
        content: `Error: ${err.message}`,
        model: 'Unavailable',
        createdAt: new Date().toISOString(),
      });
    } finally {
      setLoading(false);
    }
  }

  // --- Shared Team Chat with Chain Handoff ---
  async function runTeamMemberTurn(targetMember, promptText, hopsDone, historySnapshot) {
    if (!activeTeam || !targetMember) return;
    const teamChatKey = `team:${activeTeam.id}`;
    setLoading(true);
    setPendingHandoff(null);

    try {
      const { reply, model } = await callMemberApi(targetMember, promptText, historySnapshot);
      const aiMsg = {
        id: uid('msg'),
        role: 'assistant',
        senderName: targetMember.name,
        senderRole: targetMember.role,
        memberId: targetMember.id,
        content: reply,
        model,
        createdAt: new Date().toISOString(),
      };
      appendMessage(teamChatKey, aiMsg);

      const nextMember = getNextMember(targetMember.id);
      const updatedHistory = [...historySnapshot, aiMsg];
      const maxAllowedHops = Math.min(activeMembers.length - 1, MAX_AUTO_HOPS);

      if (!nextMember) return;

      const handoffPrompt = `Context from the previous team note:\n${reply}\n\nGive your perspective as ${nextMember.name} (${nextMember.role}) in one speaker voice.`;

      if (autoRelay && hopsDone < maxAllowedHops) {
        await runTeamMemberTurn(nextMember, handoffPrompt, hopsDone + 1, updatedHistory);
      } else if (!autoRelay) {
        setPendingHandoff({
          fromMember: targetMember,
          toMemberId: nextMember.id,
          promptText: handoffPrompt,
          hopsDone: hopsDone + 1,
        });
      }
    } catch (err) {
      appendMessage(teamChatKey, {
        id: uid('msg'),
        role: 'assistant',
        senderName: targetMember.name,
        senderRole: 'Error',
        content: `Error: ${err.message}`,
        model: 'Unavailable',
        createdAt: new Date().toISOString(),
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleSendTeamMessage(e) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || loading || !activeTeam || activeMembers.length === 0) return;

    const teamChatKey = `team:${activeTeam.id}`;
    const startMember =
      activeMembers.find((m) => m.id === selectedStartMemberId) || activeMembers[0];

    const userMsg = {
      id: uid('msg'),
      role: 'user',
      senderName: 'You',
      content: text,
      createdAt: new Date().toISOString(),
    };

    const historySnapshot = [...activeMessages, userMsg];
    setChatInput('');
    setPendingHandoff(null);
    appendMessage(teamChatKey, userMsg);

    await runTeamMemberTurn(startMember, text, 0, historySnapshot);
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
      activeMessages
    );
  }

  return (
    <section className="page" style={styles.page}>
      <header style={styles.header}>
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
                setActiveMemberId(null);
                setTeamView('members');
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
                    setActiveMemberId(null);
                    setTeamView('members');
                    setPendingHandoff(null);
                  }}
                  style={{
                    ...styles.crumbBtn,
                    color: !activeTeam ? 'var(--accent-warm, #c97a40)' : 'var(--muted, #a39787)',
                  }}
                >
                  {activeDept.name}
                </button>
              </>
            )}
            {activeTeam && (
              <>
                <span style={styles.crumbSep}>/</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveMemberId(null);
                    setTeamView('members');
                    setPendingHandoff(null);
                  }}
                  style={{
                    ...styles.crumbBtn,
                    color: teamView !== 'member-chat' ? 'var(--accent-warm, #c97a40)' : 'var(--muted, #a39787)',
                  }}
                >
                  {activeTeam.name}
                </button>
              </>
            )}
            {teamView === 'member-chat' && activeMember && (
              <>
                <span style={styles.crumbSep}>/</span>
                <span style={{ ...styles.crumbBtn, color: 'var(--accent-warm, #c97a40)' }}>
                  {activeMember.name}
                </span>
              </>
            )}
          </div>

          <h1 style={styles.title}>
            {teamView === 'member-chat' && activeMember
              ? activeMember.name
              : activeTeam
              ? activeTeam.name
              : activeDept
              ? activeDept.name
              : 'Departments'}
          </h1>
          <p style={styles.subtitle}>
            {teamView === 'member-chat' && activeMember
              ? `${activeMember.role} · Private 1-on-1 chat`
              : activeTeam
              ? activeTeam.description
              : activeDept
              ? activeDept.description
              : 'Organize AI teams by department, then configure members inside each team.'}
          </p>
        </div>

        <div style={styles.headerActions}>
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
          {activeTeam && (
            <>
              <div style={styles.segmented}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveMemberId(null);
                    setTeamView('members');
                    setPendingHandoff(null);
                  }}
                  style={{
                    ...styles.segBtn,
                    ...(teamView === 'members' ? styles.segBtnActive : {}),
                  }}
                >
                  Members ({activeMembers.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveMemberId(null);
                    setTeamView('team-chat');
                  }}
                  style={{
                    ...styles.segBtn,
                    ...(teamView === 'team-chat' ? styles.segBtnActive : {}),
                  }}
                >
                  Team Chat
                </button>
              </div>
              {teamView === 'members' && (
                <button
                  type="button"
                  onClick={() => setShowMemberForm((v) => !v)}
                  style={styles.primaryBtn}
                >
                  {showMemberForm ? 'Cancel' : '+ Add Member'}
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* LEVEL 1: DEPARTMENTS */}
      {!activeDept && (
        <>
          {showDeptForm && (
            <form onSubmit={handleCreateDept} style={styles.formCard}>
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
              <button type="submit" style={styles.saveBtn}>Save Department</button>
            </form>
          )}

          <div style={styles.grid}>
            {departments.map((dept) => {
              const totalMembers = dept.teams.reduce(
                (sum, t) => sum + ((t.members || []).length),
                0
              );
              return (
                <div
                  key={dept.id}
                  onClick={() => setActiveDeptId(dept.id)}
                  style={styles.card}
                >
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
            <form onSubmit={handleCreateTeam} style={styles.formCard}>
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
              <button type="submit" style={styles.saveBtn}>Save Team</button>
            </form>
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
                          setTeamView('team-chat');
                        }}
                        style={styles.chatQuickBtn}
                      >
                        Team Chat →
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
            <form onSubmit={handleCreateMember} style={styles.formCard}>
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
              <textarea
                placeholder="System prompt / instructions for this member..."
                value={memberPrompt}
                onChange={(e) => setMemberPrompt(e.target.value)}
                style={{ ...styles.input, minHeight: '96px', resize: 'vertical' }}
              />
              <button type="submit" style={styles.saveBtn}>Save Member</button>
            </form>
          )}

          {activeMembers.length === 0 ? (
            <div style={styles.emptyCard}>
              No members yet in <strong>{activeTeam.name}</strong>. Click <strong>+ Add Member</strong>—they will automatically get their own 1-on-1 chat and join the Team Chat.
            </div>
          ) : (
            <div style={styles.grid}>
              {activeMembers.map((member) => (
                <div key={member.id} style={{ ...styles.card, cursor: 'default' }}>
                  <div style={styles.cardTop}>
                    <div>
                      <h2 style={styles.cardTitle}>{member.name}</h2>
                      <div style={styles.roleText}>{member.role}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteMember(member.id)}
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
                    <button
                      type="button"
                      onClick={() => {
                        setActiveMemberId(member.id);
                        setTeamView('member-chat');
                        setPendingHandoff(null);
                      }}
                      style={styles.chatQuickBtn}
                    >
                      Chat 1-on-1 →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* LEVEL 3B: PRIVATE 1-ON-1 MEMBER CHAT */}
      {activeDept && activeTeam && teamView === 'member-chat' && activeMember && (
        <div style={styles.chatShell}>
          <div style={styles.chatControlBar}>
            <div style={styles.controlGroup}>
              <span style={styles.modelBadge}>
                {MODEL_OPTIONS.find((m) => m.id === activeMember.model)?.label || activeMember.model}
              </span>
              <span style={styles.controlLabel}>Direct chat with {activeMember.name}</span>
            </div>
            <div style={styles.controlGroup}>
              {activeMessages.length > 0 && (
                <button type="button" onClick={handleClearChat} style={styles.clearBtn}>
                  Clear Chat
                </button>
              )}
            </div>
          </div>

          <div style={styles.messages}>
            {activeMessages.length === 0 ? (
              <div style={styles.emptyChat}>
                Private 1-on-1 chat with <strong>{activeMember.name}</strong> ({activeMember.role}). Messages here stay separate from the shared Team Chat.
              </div>
            ) : (
              activeMessages.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    ...styles.bubble,
                    ...(msg.role === 'user' ? styles.userBubble : styles.aiBubble),
                  }}
                >
                  {msg.role !== 'user' && (
                    <div style={styles.senderHeader}>
                      <strong style={{ color: '#f4efe6' }}>{msg.senderName}</strong>
                      {msg.senderRole && <span style={styles.senderRole}>· {msg.senderRole}</span>}
                    </div>
                  )}
                  <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                  <div style={styles.msgMeta}>
                    {msg.model && <span>{msg.model} · </span>}
                    <span>{formatTime(msg.createdAt)}</span>
                  </div>
                </div>
              ))
            )}
            {loading && (
              <div style={{ ...styles.bubble, ...styles.aiBubble, opacity: 0.7 }}>
                {activeMember.name} is thinking…
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form onSubmit={handleSendMemberMessage} style={styles.inputBar}>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Message ${activeMember.name}...`}
              style={styles.chatInput}
              disabled={loading}
            />
            <button
              type="submit"
              disabled={loading || !chatInput.trim()}
              style={styles.primaryBtn}
            >
              Send
            </button>
          </form>
        </div>
      )}

      {/* LEVEL 3C: SHARED TEAM CHAT ROOM (AUTO-INCLUDES ALL MEMBERS) */}
      {activeDept && activeTeam && teamView === 'team-chat' && (
        <div style={styles.chatShell}>
          <div style={styles.chatControlBar}>
            <div style={styles.controlGroup}>
              <span style={styles.controlLabel}>In room:</span>
              {activeMembers.length === 0 ? (
                <span style={{ ...styles.controlLabel, color: '#e8a18e' }}>No members yet</span>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                  {activeMembers.map((m) => (
                    <span key={m.id} style={styles.badge}>
                      {m.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div style={styles.controlGroup}>
              <span style={styles.controlLabel}>Start with:</span>
              <select
                value={selectedStartMemberId}
                onChange={(e) => setSelectedStartMemberId(e.target.value)}
                style={styles.controlSelect}
                disabled={activeMembers.length === 0}
              >
                {activeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>

              <label
                style={styles.toggleLabel}
                title="When OFF, you must approve every handoff before the next member runs."
              >
                <input
                  type="checkbox"
                  checked={autoRelay}
                  onChange={(e) => setAutoRelay(e.target.checked)}
                  style={{ accentColor: '#c97a40', cursor: 'pointer' }}
                />
                <span>
                  Auto-Relay: <strong>{autoRelay ? `ON (max ${MAX_AUTO_HOPS} hops)` : 'OFF (Ask my approval)'}</strong>
                </span>
              </label>

              {activeMessages.length > 0 && (
                <button type="button" onClick={handleClearChat} style={styles.clearBtn}>
                  Clear Chat
                </button>
              )}
            </div>
          </div>

          <div style={styles.messages}>
            {activeMessages.length === 0 ? (
              <div style={styles.emptyChat}>
                {activeMembers.length === 0
                  ? 'Add members in the Members tab—they are automatically added to this Team Chat.'
                  : autoRelay
                  ? `Auto-Relay is ON. Your message goes to ${activeMembers.find((m) => m.id === selectedStartMemberId)?.name || 'the first member'}, then chains automatically.`
                  : 'Approval mode is ON (quota-safe). Send a message to start—you will approve before any member hands off to another.'}
              </div>
            ) : (
              activeMessages.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    ...styles.bubble,
                    ...(msg.role === 'user' ? styles.userBubble : styles.aiBubble),
                  }}
                >
                  {msg.role !== 'user' && (
                    <div style={styles.senderHeader}>
                      <strong style={{ color: '#f4efe6' }}>{msg.senderName}</strong>
                      {msg.senderRole && <span style={styles.senderRole}>· {msg.senderRole}</span>}
                    </div>
                  )}
                  <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                  <div style={styles.msgMeta}>
                    {msg.model && <span>{msg.model} · </span>}
                    <span>{formatTime(msg.createdAt)}</span>
                  </div>
                </div>
              ))
            )}
            {loading && (
              <div style={{ ...styles.bubble, ...styles.aiBubble, opacity: 0.7 }}>
                Thinking…
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {pendingHandoff && !loading && (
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
                <button
                  type="button"
                  onClick={() => setPendingHandoff(null)}
                  style={styles.backBtn}
                >
                  Stop
                </button>
                <button
                  type="button"
                  onClick={handleApproveHandoff}
                  style={styles.primaryBtn}
                >
                  Approve & Send →
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSendTeamMessage} style={styles.inputBar}>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={
                activeMembers.length === 0
                  ? 'Add a member first...'
                  : `Message ${activeTeam.name} team room...`
              }
              style={styles.chatInput}
              disabled={loading || activeMembers.length === 0}
            />
            <button
              type="submit"
              disabled={loading || !chatInput.trim() || activeMembers.length === 0}
              style={styles.primaryBtn}
            >
              Send
            </button>
          </form>
        </div>
      )}
    </section>
  );
}

const styles = {
  page: {
    width: '100%',
    boxSizing: 'border-box',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '16px',
    marginBottom: '28px',
    minHeight: '84px',
  },
  headerLeft: {
    minWidth: 0,
    flex: 1,
  },
  eyebrowRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginBottom: '7px',
    minHeight: '16px',
  },
  headerActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    flexShrink: 0,
    flexWrap: 'wrap',
  },
  menuBtn: {
    padding: '2px 8px',
    borderRadius: '6px',
    border: '1px solid var(--line, rgba(232,224,210,0.14))',
    background: 'transparent',
    color: 'var(--text, #ede6d8)',
    cursor: 'pointer',
    marginRight: '4px',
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
  },
  segmented: {
    display: 'inline-flex',
    padding: '3px',
    borderRadius: '10px',
    border: '1px solid var(--line, rgba(232,224,210,0.14))',
    background: 'var(--panel, #1e1915)',
    gap: '3px',
  },
  segBtn: {
    height: '32px',
    padding: '0 12px',
    borderRadius: '7px',
    border: 'none',
    background: 'transparent',
    color: 'var(--muted, #a39787)',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  segBtnActive: {
    background: 'rgba(201, 122, 64, 0.2)',
    color: '#f4efe6',
  },
  crumbBtn: {
    background: 'none',
    border: 'none',
    padding: 0,
    fontSize: '11px',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '1.8px',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  crumbSep: {
    color: 'var(--muted, #8c8070)',
    fontSize: '11px',
  },
  title: {
    margin: 0,
    fontSize: '32px',
    lineHeight: 1.2,
    letterSpacing: '-0.02em',
    color: 'var(--text, #ede6d8)',
  },
  subtitle: {
    margin: '6px 0 0',
    fontSize: '14px',
    color: 'var(--muted, #a39787)',
  },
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
  splitRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '10px',
  },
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
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
    gap: '14px',
  },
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
  cardTop: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '8px',
  },
  cardTitle: {
    margin: 0,
    fontSize: '18px',
    color: 'var(--text, #ede6d8)',
  },
  roleText: {
    fontSize: '12px',
    color: 'var(--accent-warm, #c97a40)',
    marginTop: '3px',
  },
  cardDesc: {
    margin: 0,
    fontSize: '13px',
    lineHeight: 1.5,
    color: '#c7bcab',
    flex: 1,
  },
  metaRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '6px',
    marginTop: '4px',
  },
  badge: {
    fontSize: '11px',
    padding: '4px 9px',
    borderRadius: '999px',
    background: 'rgba(232, 224, 210, 0.08)',
    color: '#ede6d8',
  },
  modelBadge: {
    fontSize: '11px',
    padding: '4px 9px',
    borderRadius: '999px',
    border: '1px solid rgba(201, 122, 64, 0.45)',
    background: 'rgba(201, 122, 64, 0.14)',
    color: '#f4efe6',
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
  },
  deleteBtn: {
    background: 'transparent',
    border: 'none',
    color: 'var(--muted, #8c8070)',
    fontSize: '18px',
    lineHeight: 1,
    cursor: 'pointer',
    padding: '0 4px',
  },
  emptyCard: {
    padding: '28px',
    borderRadius: '14px',
    border: '1px dashed var(--line, rgba(232,224,210,0.2))',
    color: 'var(--muted, #a39787)',
    fontSize: '14px',
    textAlign: 'center',
  },
  // Chat styles
  chatShell: {
    display: 'flex',
    flexDirection: 'column',
    height: 'calc(100vh - 210px)',
    minHeight: '460px',
    borderRadius: '16px',
    background: 'var(--panel, #1e1915)',
    border: '1px solid var(--line, rgba(232,224,210,0.12))',
    overflow: 'hidden',
  },
  chatControlBar: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
    padding: '12px 16px',
    background: '#1a1512',
    borderBottom: '1px solid var(--line, rgba(232,224,210,0.12))',
  },
  controlGroup: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
  },
  controlLabel: {
    fontSize: '12px',
    color: 'var(--muted, #a39787)',
  },
  controlSelect: {
    padding: '6px 10px',
    borderRadius: '8px',
    border: '1px solid var(--line, rgba(232,224,210,0.16))',
    background: '#14100d',
    color: 'var(--text, #ede6d8)',
    fontSize: '12px',
  },
  toggleLabel: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    fontSize: '12px',
    color: '#c7bcab',
    cursor: 'pointer',
  },
  clearBtn: {
    padding: '5px 10px',
    borderRadius: '8px',
    border: '1px solid var(--line, rgba(232,224,210,0.14))',
    background: 'transparent',
    color: 'var(--muted, #a39787)',
    fontSize: '11px',
    cursor: 'pointer',
  },
  messages: {
    flex: 1,
    overflowY: 'auto',
    padding: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  emptyChat: {
    margin: 'auto',
    maxWidth: '420px',
    textAlign: 'center',
    color: 'var(--muted, #a39787)',
    fontSize: '13px',
    lineHeight: 1.5,
  },
  bubble: {
    maxWidth: '78%',
    padding: '11px 14px',
    borderRadius: '14px',
    fontSize: '14px',
    lineHeight: 1.55,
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
    background: '#26201b',
    color: 'var(--text, #ede6d8)',
    border: '1px solid rgba(232, 224, 210, 0.08)',
  },
  senderHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '12px',
    marginBottom: '5px',
  },
  senderRole: {
    color: 'var(--accent-warm, #c97a40)',
    fontSize: '11px',
  },
  msgMeta: {
    marginTop: '6px',
    fontSize: '11px',
    color: 'var(--muted, #8c8070)',
  },
  approvalBar: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
    padding: '12px 16px',
    background: 'rgba(201, 122, 64, 0.12)',
    borderTop: '1px solid rgba(201, 122, 64, 0.35)',
  },
  approvalText: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    fontSize: '13px',
    color: '#f4efe6',
  },
  approvalActions: {
    display: 'flex',
    gap: '8px',
  },
  inputBar: {
    display: 'flex',
    gap: '8px',
    padding: '12px',
    borderTop: '1px solid var(--line, rgba(232,224,210,0.12))',
    background: '#1a1512',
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

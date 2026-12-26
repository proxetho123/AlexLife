import { useEffect, useState } from 'react';

const TEAMS_KEY = 'alexlife.teams.v1';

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
        specialists: [
          {
            id: 'spec-land-1',
            name: 'Planting Lead',
            role: 'Tropical & Biophilic Planting Specialist',
            model: 'gemini-3.5-flash-lite',
            systemPrompt:
              'You are a landscape architecture specialist focused on tropical planting palettes, drainage, microhabitats, and biophilic spatial frameworks.',
          },
        ],
      },
      {
        id: 'team-arch',
        name: 'Architecture',
        description: 'Massing, floor plans, sections & statutory compliance',
        specialists: [
          {
            id: 'spec-arch-1',
            name: 'Spatial Lead',
            role: 'Architectural Drafting & Compliance Specialist',
            model: 'gemini-3.5-flash-lite',
            systemPrompt:
              'You are an architectural design specialist focused on spatial layouts, section drawings, circulation, and clean minimalist documentation.',
          },
        ],
      },
    ],
  },
];

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`}`;
}

function loadDepartments() {
  try {
    const raw = localStorage.getItem(TEAMS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupted storage
  }
  return INITIAL_DEPARTMENTS;
}

const MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'openrouter-free', label: 'OpenRouter Free' },
  { id: 'nemotron-3.5-super-vl', label: 'Nemotron 3.5 Super VL' },
];

export default function AlexTeams({ sidebarOpen = true, onOpenSidebar }) {
  const [departments, setDepartments] = useState(loadDepartments);
  const [activeDeptId, setActiveDeptId] = useState(null);
  const [activeTeamId, setActiveTeamId] = useState(null);

  // Create forms
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [showDeptForm, setShowDeptForm] = useState(false);

  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [showTeamForm, setShowTeamForm] = useState(false);

  const [specName, setSpecName] = useState('');
  const [specRole, setSpecRole] = useState('');
  const [specModel, setSpecModel] = useState(MODEL_OPTIONS[0].id);
  const [specPrompt, setSpecPrompt] = useState('');
  const [showSpecForm, setShowSpecForm] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(TEAMS_KEY, JSON.stringify(departments));
    } catch {
      // ignore quota errors
    }
  }, [departments]);

  const activeDept = departments.find((d) => d.id === activeDeptId) ?? null;
  const activeTeam = activeDept?.teams?.find((t) => t.id === activeTeamId) ?? null;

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
    }
  }

  // --- Team handlers ---
  function handleCreateTeam(e) {
    e.preventDefault();
    const name = teamName.trim();
    if (!name || !activeDept) return;
    const nextTeam = {
      id: uid('team'),
      name,
      description: teamDesc.trim() || 'Specialized team',
      specialists: [],
    };
    setDepartments((prev) =>
      prev.map((d) =>
        d.id === activeDept.id ? { ...d, teams: [...d.teams, nextTeam] } : d
      )
    );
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
    if (activeTeamId === teamId) setActiveTeamId(null);
  }

  // --- Specialist handlers ---
  function handleCreateSpecialist(e) {
    e.preventDefault();
    const name = specName.trim();
    if (!name || !activeDept || !activeTeam) return;
    const nextSpec = {
      id: uid('spec'),
      name,
      role: specRole.trim() || 'AI Specialist',
      model: specModel,
      systemPrompt: specPrompt.trim(),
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
                  : { ...t, specialists: [...t.specialists, nextSpec] }
              ),
            }
      )
    );
    setSpecName('');
    setSpecRole('');
    setSpecPrompt('');
    setSpecModel(MODEL_OPTIONS[0].id);
    setShowSpecForm(false);
  }

  function handleDeleteSpecialist(specId) {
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
                  : { ...t, specialists: t.specialists.filter((s) => s.id !== specId) }
              ),
            }
      )
    );
  }

  return (
    <section className="page" style={styles.page}>
      <header style={styles.header}>
        <div>
          <div style={styles.breadcrumbRow}>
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
                  onClick={() => setActiveTeamId(null)}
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
                <span style={{ ...styles.crumbBtn, color: 'var(--accent-warm, #c97a40)' }}>
                  {activeTeam.name}
                </span>
              </>
            )}
          </div>
          <h1 style={styles.title}>
            {activeTeam ? activeTeam.name : activeDept ? activeDept.name : 'Departments'}
          </h1>
          <p style={styles.subtitle}>
            {activeTeam
              ? activeTeam.description
              : activeDept
              ? activeDept.description
              : 'Organize AI teams by department, then configure specialists inside each team.'}
          </p>
        </div>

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
          <button
            type="button"
            onClick={() => setShowSpecForm((v) => !v)}
            style={styles.primaryBtn}
          >
            {showSpecForm ? 'Cancel' : '+ Add Specialist'}
          </button>
        )}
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
              const totalSpecialists = dept.teams.reduce(
                (sum, t) => sum + (t.specialists?.length || 0),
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
                      {totalSpecialists} {totalSpecialists === 1 ? 'Specialist' : 'Specialists'}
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
              {activeDept.teams.map((team) => (
                <div
                  key={team.id}
                  onClick={() => setActiveTeamId(team.id)}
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
                      {team.specialists.length}{' '}
                      {team.specialists.length === 1 ? 'Specialist' : 'Specialists'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* LEVEL 3: SPECIALISTS */}
      {activeDept && activeTeam && (
        <>
          {showSpecForm && (
            <form onSubmit={handleCreateSpecialist} style={styles.formCard}>
              <div style={styles.splitRow}>
                <input
                  type="text"
                  placeholder="Specialist name (e.g. Julian)"
                  value={specName}
                  onChange={(e) => setSpecName(e.target.value)}
                  style={styles.input}
                  required
                />
                <input
                  type="text"
                  placeholder="Role title (e.g. Planting Lead)"
                  value={specRole}
                  onChange={(e) => setSpecRole(e.target.value)}
                  style={styles.input}
                />
              </div>
              <select
                value={specModel}
                onChange={(e) => setSpecModel(e.target.value)}
                style={styles.input}
              >
                {MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <textarea
                placeholder="System prompt / instructions for this specialist..."
                value={specPrompt}
                onChange={(e) => setSpecPrompt(e.target.value)}
                style={{ ...styles.input, minHeight: '96px', resize: 'vertical' }}
              />
              <button type="submit" style={styles.saveBtn}>Save Specialist</button>
            </form>
          )}

          {activeTeam.specialists.length === 0 ? (
            <div style={styles.emptyCard}>
              No specialists yet in <strong>{activeTeam.name}</strong>. Click <strong>+ Add Specialist</strong> to configure your first assistant.
            </div>
          ) : (
            <div style={styles.grid}>
              {activeTeam.specialists.map((spec) => (
                <div key={spec.id} style={{ ...styles.card, cursor: 'default' }}>
                  <div style={styles.cardTop}>
                    <div>
                      <h2 style={styles.cardTitle}>{spec.name}</h2>
                      <div style={styles.roleText}>{spec.role}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSpecialist(spec.id)}
                      style={styles.deleteBtn}
                      title="Delete specialist"
                    >
                      ×
                    </button>
                  </div>
                  <p style={styles.cardDesc}>
                    {spec.systemPrompt || 'No custom system prompt set yet.'}
                  </p>
                  <div style={styles.metaRow}>
                    <span style={styles.modelBadge}>
                      {MODEL_OPTIONS.find((m) => m.id === spec.model)?.label || spec.model}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

const styles = {
  page: {
    maxWidth: '1080px',
    margin: '0 auto',
  },
  header: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '14px',
    marginBottom: '24px',
  },
  breadcrumbRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '6px',
    marginBottom: '8px',
  },
  menuBtn: {
    padding: '3px 9px',
    borderRadius: '8px',
    border: '1px solid var(--line, rgba(232,224,210,0.14))',
    background: 'transparent',
    color: 'var(--text, #ede6d8)',
    cursor: 'pointer',
    marginRight: '4px',
  },
  crumbBtn: {
    background: 'none',
    border: 'none',
    padding: 0,
    fontSize: '12px',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    cursor: 'pointer',
  },
  crumbSep: {
    color: 'var(--muted, #8c8070)',
    fontSize: '12px',
  },
  title: {
    margin: 0,
    fontSize: '30px',
    color: 'var(--text, #ede6d8)',
  },
  subtitle: {
    margin: '6px 0 0',
    fontSize: '14px',
    color: 'var(--muted, #a39787)',
  },
  primaryBtn: {
    padding: '10px 16px',
    borderRadius: '10px',
    border: '1px solid rgba(201, 122, 64, 0.45)',
    background: 'var(--accent-warm, #c97a40)',
    color: '#16120f',
    fontWeight: 700,
    fontSize: '13px',
    cursor: 'pointer',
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
};

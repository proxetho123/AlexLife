export default function Settings({
  pushEnabled,
  pushPermission,
  isUpdatingPush,
  onEnablePush,
  onSendTestPing,
  onMutePush,
  onSignOut,
}) {
  const status = pushEnabled
    ? 'On'
    : pushPermission === 'denied'
      ? 'Blocked in browser settings'
      : 'Muted'

  const cardStyle = {
    border: '1px solid var(--line)',
    borderRadius: '14px',
    background: 'var(--panel)',
    padding: '18px',
  }

  const buttonStyle = {
    border: '1px solid var(--line)',
    borderRadius: '9px',
    background: 'rgba(232, 224, 210, 0.06)',
    color: 'var(--text)',
    minHeight: '38px',
    padding: '8px 12px',
    fontSize: '12px',
    fontWeight: 700,
    cursor: 'pointer',
  }

  return (
    <section className="page settings-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Preferences</p>
          <h1>Settings</h1>
        </div>
      </header>

      <div style={{ display: 'grid', gap: '14px', maxWidth: '720px' }}>
        <section style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', color: 'var(--text)' }}>Notifications &amp; Check-ins</h2>
              <p style={{ margin: '5px 0 0', color: 'var(--muted)', fontSize: '12px' }}>
                Status: <strong style={{ color: pushEnabled ? 'var(--accent-warm, #c97a40)' : 'var(--muted)' }}>{status}</strong>
              </p>
            </div>
          </div>

          {pushEnabled ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '16px' }}>
              <button type="button" style={buttonStyle} onClick={onSendTestPing} disabled={isUpdatingPush}>Send Test Ping</button>
              <button type="button" style={{ ...buttonStyle, color: 'var(--muted)' }} onClick={onMutePush} disabled={isUpdatingPush}>
                {isUpdatingPush ? 'Muting...' : 'Mute Check-ins'}
              </button>
            </div>
          ) : (
            <div style={{ marginTop: '16px' }}>
              <button
                type="button"
                style={{ ...buttonStyle, borderColor: 'rgba(201, 122, 64, 0.38)', color: 'var(--accent-warm, #c97a40)' }}
                onClick={onEnablePush}
                disabled={pushPermission === 'denied' || isUpdatingPush}
              >
                {isUpdatingPush ? 'Enabling...' : 'Enable Check-ins'}
              </button>
              <p style={{ margin: '10px 0 0', color: 'var(--muted)', fontSize: '12px', lineHeight: 1.5 }}>
                {pushPermission === 'denied'
                  ? 'Notifications are blocked. Allow notifications in Safari or iOS Settings.'
                  : "When prompted, click 'Allow' to enable Alex check-ins."}
              </p>
            </div>
          )}
        </section>

        <section style={cardStyle}>
          <h2 style={{ margin: 0, fontSize: '16px', color: 'var(--text)' }}>Account</h2>
          <button
            type="button"
            style={{ ...buttonStyle, marginTop: '14px' }}
            onClick={onSignOut}
          >
            Sign Out
          </button>
        </section>

        <section style={{ ...cardStyle, opacity: 0.72 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '16px', color: 'var(--text)' }}>Coming Soon</h2>
            <span style={{ color: 'var(--accent-warm, #c97a40)', fontSize: '11px', fontWeight: 700 }}>Preview</span>
          </div>
          <p style={{ margin: '10px 0 0', color: 'var(--muted)', fontSize: '12px' }}>
            Quiet Hours, Default AI Model, and more preferences.
          </p>
        </section>
      </div>
    </section>
  )
}

import { useState } from 'react';
import { supabase } from '../supabaseClient';

export default function Login() {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage('');
    setLoading(true);

    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) setMessage(error.message);
      } else {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) {
          setMessage(error.message);
        } else {
          setMessage('Account created—check your email to confirm.');
        }
      }
    } catch (err) {
      setMessage(err?.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.page}>
      <div style={styles.outerFrame}>
        <div style={styles.innerFrame}>
          <div style={styles.brandMark}>A</div>
          <h1 style={styles.title}>ALEXLIFE</h1>
          <p style={styles.subtitle}>
            {mode === 'signin' ? 'PERSONAL WORKSPACE' : 'CREATE ACCOUNT'}
          </p>

          <form onSubmit={handleSubmit} style={styles.form}>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="EMAIL"
              style={styles.input}
              required
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="PASSWORD"
              style={styles.input}
              required
            />

            {message && <div style={styles.message}>{message}</div>}

            <button type="submit" disabled={loading} style={styles.button}>
              {loading
                ? 'PLEASE WAIT…'
                : mode === 'signin'
                ? 'ENTER'
                : 'SIGN UP'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
              setMessage('');
            }}
            style={styles.switchBtn}
          >
            {mode === 'signin'
              ? 'NEED AN ACCOUNT? SIGN UP'
              : 'ALREADY HAVE AN ACCOUNT? SIGN IN'}
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100svh',
    width: '100%',
    display: 'grid',
    placeItems: 'center',
    padding: '24px',
    backgroundColor: '#b9734f',
    backgroundImage:
      "linear-gradient(rgba(185, 115, 79, 0.22), rgba(185, 115, 79, 0.22)), url('/login-bg.jpg')",
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    fontFamily: '"Gill Sans MT", "Gill Sans", "Gill Sans Nova", Optima, sans-serif',
  },
  outerFrame: {
    width: 'min(440px, 100%)',
    background: '#f8e4d4',
    padding: '6px',
    border: '2px solid rgba(255, 248, 240, 0.9)',
    boxShadow: '0 20px 60px rgba(42, 24, 15, 0.28)',
  },
  innerFrame: {
    border: '1px solid rgba(185, 115, 79, 0.45)',
    padding: '40px 36px 34px',
    textAlign: 'center',
    background: '#f8e4d4',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
  },
  brandMark: {
    width: '34px',
    height: '34px',
    display: 'grid',
    placeItems: 'center',
    background: '#b9734f',
    color: '#f8e4d4',
    fontSize: '15px',
    fontWeight: 700,
    marginBottom: '14px',
  },
  title: {
    margin: 0,
    fontSize: '28px',
    fontWeight: 700,
    letterSpacing: '0.24em',
    color: '#b9734f',
  },
  subtitle: {
    margin: '8px 0 28px',
    fontSize: '11px',
    letterSpacing: '0.22em',
    color: '#a86544',
  },
  form: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  input: {
    width: '100%',
    padding: '12px 10px',
    background: 'transparent',
    border: 'none',
    borderBottom: '1px solid rgba(185, 115, 79, 0.45)',
    borderRadius: 0,
    color: '#6e3f27',
    fontSize: '13px',
    letterSpacing: '0.14em',
    textAlign: 'center',
    outline: 'none',
    fontFamily: 'inherit',
  },
  message: {
    fontSize: '12px',
    color: '#8f301e',
    background: 'rgba(185, 115, 79, 0.14)',
    padding: '8px 10px',
  },
  button: {
    marginTop: '10px',
    padding: '13px 20px',
    background: '#b9734f',
    color: '#f8e4d4',
    border: 'none',
    borderRadius: 0,
    fontSize: '12px',
    fontWeight: 600,
    letterSpacing: '0.24em',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  switchBtn: {
    marginTop: '18px',
    background: 'transparent',
    border: 'none',
    color: '#a86544',
    fontSize: '10px',
    letterSpacing: '0.16em',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
};

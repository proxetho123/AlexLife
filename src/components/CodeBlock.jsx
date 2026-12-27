import { useState } from 'react';

const EXT_MAP = {
    js: 'js',
    jsx: 'jsx',
    javascript: 'js',
    ts: 'ts',
    tsx: 'tsx',
    css: 'css',
    html: 'html',
    json: 'json',
    py: 'py',
    python: 'py',
    bash: 'sh',
    sh: 'sh',
    sql: 'sql',
};

export default function CodeBlock({ language = 'code', code = '' }) {
    const [copied, setCopied] = useState(false);
    const label = (language || 'code').trim().toUpperCase();

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(code);
        } catch {
            const ta = document.createElement('textarea');
            ta.value = code;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    function handleDownload() {
        const ext = EXT_MAP[language.toLowerCase()] || 'txt';
        const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `snippet.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
    }

    return (
        <div style={s.card}>
            <div style={s.header}>
                <span style={s.lang}>{label}</span>
                <div style={s.actions}>
                    <button type="button" onClick={handleDownload} style={s.btn} title="Download">
                        ↓
                    </button>
                    <button type="button" onClick={handleCopy} style={s.btn} title={copied ? 'Copied' : 'Copy'}>
                        {copied ? '✓' : '⧉'}
                    </button>
                </div>
            </div>
            <pre style={s.pre}>
                <code>{code}</code>
            </pre>
        </div>
    );
}

const s = {
    card: {
        background: '#111111',
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 14,
        overflow: 'hidden',
        margin: '8px 0',
    },
    header: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '8px 14px',
        borderBottom: '1px solid rgba(255,255,255,0.06)',
    },
    lang: {
        fontSize: 12,
        fontWeight: 600,
        color: '#e5e5e5',
        letterSpacing: '0.03em',
    },
    actions: { display: 'flex', gap: 6 },
    btn: {
        width: 26,
        height: 26,
        borderRadius: 999,
        border: 'none',
        background: 'transparent',
        color: '#cfcfcf',
        cursor: 'pointer',
        fontSize: 14,
    },
    pre: {
        margin: 0,
        padding: '12px 14px',
        overflowX: 'auto',
        fontSize: 13,
        lineHeight: 1.5,
        color: '#e6edf3',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    },
};

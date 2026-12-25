import { createClient } from '@supabase/supabase-js';

const MESSAGES = [
  {
    title: 'AlexLife Check-in',
    body: 'What is your #1 priority right now?',
  },
  {
    title: 'Quick Check-in',
    body: 'How is your energy holding up? Time to log a quick update.',
  },
  {
    title: 'Daily Progress',
    body: 'Any small wins to log today?',
  },
  {
    title: 'Focus Check',
    body: 'Still working on what matters most, or time to reset?',
  },
  {
    title: 'End-of-Day Reflection',
    body: 'Tap to wrap up your tasks and clear your head for tomorrow.',
  },
];

export default async function handler(req, res) {
  try {
    if (
      process.env.CRON_SECRET &&
      req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`
    ) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const publicKey = process.env.VITE_VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({
        error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Vercel env vars.',
      });
    }
    if (!publicKey || !privateKey) {
      return res.status(500).json({
        error: 'Missing VITE_VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY in Vercel env vars.',
      });
    }

    // Dynamic import works cleanly with ESM web-push on Vercel
    const webpushModule = await import('web-push');
    const webpush = webpushModule.default || webpushModule;

    const supabase = createClient(supabaseUrl, supabaseKey);

    webpush.setVapidDetails('mailto:calvin.nntp@gmail.com', publicKey, privateKey);

    // Pick a daily message using Singapore time (UTC+8), no back-to-back repeats
    const sgtDay = Math.floor((Date.now() + 8 * 60 * 60 * 1000) / (1000 * 60 * 60 * 24));
    const index = (sgtDay * 7) % MESSAGES.length;
    const msg = MESSAGES[index];

    const payload = JSON.stringify({
      title: req.body?.title || msg.title,
      body: req.body?.body || msg.body,
      url: req.body?.url || '/',
    });

    // Fetch all subscribed devices from Supabase
    const { data: rows, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, subscription');

    if (error) {
      return res.status(500).json({ error: `Supabase error: ${error.message}` });
    }

    if (!rows || rows.length === 0) {
      return res.status(200).json({ ok: true, sent: 0, message: 'No devices subscribed yet.' });
    }

    let sent = 0;
    let removed = 0;

    await Promise.all(
      rows.map(async (row) => {
        try {
          await webpush.sendNotification(row.subscription, payload);
          sent += 1;
        } catch (err) {
          // 404 or 410 means the user uninstalled/unsubscribed — clean it up automatically
          if (err.statusCode === 404 || err.statusCode === 410) {
            await supabase.from('push_subscriptions').delete().eq('endpoint', row.endpoint);
            removed += 1;
          }
        }
      })
    );

    return res.status(200).json({ ok: true, total: rows.length, sent, removed });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
}

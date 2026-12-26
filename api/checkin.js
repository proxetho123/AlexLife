import { createClient } from '@supabase/supabase-js';

const MESSAGES = [
  {
    title: 'Good Morning',
    body: 'What is your #1 priority today?',
  },
  {
    title: 'AlexLife Check-in',
    body: 'Pick the one task that would make today a win.',
  },
  {
    title: 'Morning Kickoff',
    body: 'Quick check: water, stretch, and set your top 3 for today.',
  },
  {
    title: 'Fresh Start',
    body: 'What is the first small step you can knock out right now?',
  },
  {
    title: 'Energy Check',
    body: 'How are you feeling this morning? Log a quick check-in.',
  },
  {
    title: 'Focus for Today',
    body: 'What matters most today? Lock it in before the noise starts.',
  },
  {
    title: 'Plan Your Day',
    body: 'Take 60 seconds to review your tasks and clear your head.',
  },
  {
    title: 'First Win',
    body: 'Which quick task can you finish early to build momentum?',
  },
  {
    title: 'Daily Intention',
    body: 'How do you want to show up today?',
  },
  {
    title: 'Morning Check-in',
    body: 'Anything on your mind before you dive into the day?',
  },
  {
    title: 'Protect Your Time',
    body: 'Block out your best focus hour before checking messages.',
  },
  {
    title: 'Simple Goal',
    body: 'No need to do everything. What is the must-do today?',
  },
  {
    title: 'Wake-Up Reset',
    body: 'New day, clean slate. Tap to log your morning plan.',
  },
  {
    title: 'Momentum Start',
    body: 'Start with the hardest thing first, or build up with an easy win?',
  },
  {
    title: 'Today’s Anchor',
    body: 'If you only finish one thing today, what should it be?',
  },
];

export default async function handler(req, res) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || req.headers.authorization !== `Bearer ${cronSecret}`) {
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
    const index = Math.floor(Math.random() * MESSAGES.length);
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

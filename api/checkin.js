import * as webpush from 'web-push';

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
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  webpush.setVapidDetails(
    'mailto:calvin.nntp@gmail.com',
    process.env.VITE_VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );

  const subscription = req.body?.endpoint
    ? req.body
    : req.body?.subscription
      ? req.body.subscription
      : process.env.PUSH_SUBSCRIPTION
        ? JSON.parse(process.env.PUSH_SUBSCRIPTION)
        : null;

  if (!subscription) {
    return res.status(400).json({ error: 'No push subscription configured yet.' });
  }

  const randomMsg = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];

  const payload = JSON.stringify({
    title: req.body?.title || randomMsg.title,
    body: req.body?.body || randomMsg.body,
    url: req.body?.url || '/',
  });

  try {
    await webpush.sendNotification(subscription, payload);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

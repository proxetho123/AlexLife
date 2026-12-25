import * as webpush from 'web-push';

export default async function handler(req, res) {
  // Optional: protect endpoint with a secret header
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  webpush.setVapidDetails(
    'mailto:calvin.nntp@gmail.com',
    process.env.VITE_VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );

  // Replace this with a lookup from your Supabase table once wired up
  const subscription = process.env.PUSH_SUBSCRIPTION
    ? JSON.parse(process.env.PUSH_SUBSCRIPTION)
    : null;

  if (!subscription) {
    return res.status(400).json({ error: 'No push subscription configured yet.' });
  }

  const payload = JSON.stringify({
    title: 'AlexLife Check-in',
    body: 'How is your day going? Tap to log your progress.',
    url: '/',
  });

  try {
    await webpush.sendNotification(subscription, payload);
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
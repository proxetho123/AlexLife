import { createClient } from '@supabase/supabase-js';

function getBearerToken(req) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) return null;
  return authorization.slice('Bearer '.length).trim() || null;
}

export default async function handler(req, res) {
  try {
    const token = getBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Missing Bearer access token' });
    }

    const supabaseUrl =
      process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseAuthKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY;

    if (!supabaseUrl) {
      return res.status(500).json({ error: 'Missing SUPABASE_URL' });
    }
    if (!supabaseAuthKey) {
      return res.status(500).json({
        error: 'Missing SUPABASE_SERVICE_ROLE_KEY or VITE_SUPABASE_ANON_KEY',
      });
    }
    if (!supabaseServiceRoleKey) {
      return res.status(500).json({
        error: 'Missing SUPABASE_SERVICE_ROLE_KEY',
      });
    }

    let supabaseHost = '';
    try {
      supabaseHost = new URL(supabaseUrl).host;
    } catch {
      return res.status(500).json({
        error: 'Invalid Supabase URL',
      });
    }

    const supabaseAuth = createClient(supabaseUrl, supabaseAuthKey);
    const { data: { user }, error: authError } =
      await supabaseAuth.auth.getUser(token);
    if (authError || !user) {
      return res.status(401).json({
        error: `${authError?.message || 'Invalid or expired Supabase access token'} (Supabase host: ${supabaseHost})`,
        supabaseHost,
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const subscription = req.body?.subscription || req.body;
    if (!subscription?.endpoint) {
      return res.status(400).json({ error: 'Missing push subscription endpoint' });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);
    const { error } = await supabase
      .from('push_subscriptions')
      .upsert(
        {
          user_id: user.id,
          endpoint: subscription.endpoint,
          subscription,
        },
        { onConflict: 'endpoint' }
      );

    if (error) {
      return res.status(500).json({
        error: `Supabase push_subscriptions upsert failed: ${error.message}`,
      });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'Unexpected /api/subscribe server error',
    });
  }
}

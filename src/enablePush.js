import { supabase } from './supabaseClient';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function enablePushNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Push notifications are not supported on this device/browser.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission denied.');
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  const publicVapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!publicVapidKey) {
    throw new Error('Missing VITE_VAPID_PUBLIC_KEY in environment variables.');
  }

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicVapidKey),
  });

  // Auto-save this device's subscription to Supabase
  let { data: { session }, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError || !session?.access_token) {
    const refreshed = await supabase.auth.refreshSession();
    session = refreshed.data?.session ?? null;
    sessionError = refreshed.error ?? sessionError;
  }

  if (sessionError) {
    throw new Error(`Could not read Supabase session: ${sessionError.message}`);
  }
  if (!session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  const res = await fetch('/api/subscribe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ subscription }),
  });

  let serverMessage = '';
  try {
    const data = await res.clone().json();
    serverMessage = data?.error || data?.message || '';
  } catch {
    serverMessage = await res.text();
  }

  if (!res.ok) {
    throw new Error(
      serverMessage
        ? `Subscription failed (${res.status}): ${serverMessage}`
        : `Subscription failed (${res.status})`
    );
  }

  return subscription;
}

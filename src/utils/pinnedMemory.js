export function loadPinnedMemory(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item) => item && typeof item.text === 'string')
      : [];
  } catch {
    return [];
  }
}

export function savePinnedMemory(key, items) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore localStorage quota/privacy failures.
  }
}

export function createPinnedMemory(text) {
  return {
    id: crypto.randomUUID?.() ?? `memory-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text: text.trim(),
    enabled: true,
  };
}

export function buildPinnedContext(items) {
  const activeItems = (items || []).filter((item) => item.enabled && item.text?.trim());
  if (activeItems.length === 0) return '';
  return `PINNED CONTEXT:\n${activeItems.map((item) => `- ${item.text.trim()}`).join('\n')}`;
}

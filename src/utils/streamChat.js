export function createSseReader(onDelta, onDone) {
  return async (response) => {
    if (!response.body) return null;
    if (!response.ok) return null;

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream')) return null;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += '';
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          try {
            const event = JSON.parse(payload);
            if (event.type === 'delta' && typeof event.text === 'string') {
              onDelta(event.text);
            } else if (event.type === 'done') {
              onDone?.(event);
            }
          } catch {
            // Ignore malformed SSE frames.
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    return true;
  };
}

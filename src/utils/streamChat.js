export function createSseReader(onDelta, onDone) {
  return async (response) => {
    if (!response.ok) return { streamed: false, sawDelta: false, sawDone: false };
    if (!response.body) return { streamed: false, sawDelta: false, sawDone: false };

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream')) {
      return { streamed: false, sawDelta: false, sawDone: false };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let sawDelta = false;
    let sawDone = false;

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
              sawDelta = true;
              onDelta(event.text);
            } else if (event.type === 'done') {
              sawDone = true;
              onDone?.(event);
            }
          } catch {
            // Ignore malformed SSE frames.
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    return { streamed: true, sawDelta, sawDone };
  };
}

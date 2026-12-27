export const ATTACHMENT_MAX_TEXT = 25000;

export function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
    reader.readAsText(file);
  });
}

export async function extractPdfText(file) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const parts = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => item.str).join(' '));
  }

  const fullText = parts.join('\n\n');
  if (fullText.length <= ATTACHMENT_MAX_TEXT) {
    return { text: fullText, notice: '' };
  }
  return {
    text: fullText.slice(0, ATTACHMENT_MAX_TEXT),
    notice: `PDF text truncated to ${ATTACHMENT_MAX_TEXT.toLocaleString()} characters.`,
  };
}

export function resizeImageFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1280 / image.naturalWidth);
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not prepare image.'));
        return;
      }
      context.drawImage(image, 0, 0, width, height);
      const mimeType = 'image/jpeg';
      resolve({
        mimeType,
        dataUrl: canvas.toDataURL(mimeType, 0.78),
      });
      URL.revokeObjectURL(objectUrl);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read image.'));
    };
    image.src = objectUrl;
  });
}

export function buildAttachmentContext(attachments) {
  const textAttachments = attachments.filter((item) => item.kind === 'text');
  if (textAttachments.length === 0) return '';
  return [
    'ATTACHED FILE CONTEXT:',
    ...textAttachments.map((item) =>
      `\n--- ${item.name} ---\n${item.text}${item.notice ? `\n[Notice: ${item.notice}]` : ''}`
    ),
  ].join('\n');
}

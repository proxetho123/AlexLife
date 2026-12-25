// api/chat.js

// Ordered list: tries top to bottom. If one fails or runs out of quota, it moves to the next.
const MODEL_CHAIN = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'openai-compat',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    keyEnv: 'GEMINI_API_KEY',
  },
  {
    id: 'google/gemini-2.0-flash-exp:free',
    label: 'OpenRouter (Gemini Free)',
    provider: 'openai-compat',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    keyEnv: 'OPENROUTER_API_KEY',
  },
  {
    id: 'meta/llama-3.1-8b-instruct:free',
    label: 'OpenRouter (Llama Free)',
    provider: 'openai-compat',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    keyEnv: 'OPENROUTER_API_KEY',
  },
  {
    id: 'nvidia/llama-3.1-nemotron-70b-instruct',
    label: 'NVIDIA Nemotron',
    provider: 'openai-compat',
    url: 'https://integrate.api.nvidia.com/v1/chat/completions',
    keyEnv: 'NVIDIA_API_KEY',
  },
];

const SYSTEM_PROMPT = {
  role: 'system',
  content:
    'You are Alex, the built-in personal assistant inside AlexLife. Keep answers clear, concise, and helpful for daily planning, tasks, notes, and quick check-ins.',
};

export default async function handler(req, res) {
  if (req.method === 'GET') {
    // Lets the UI display your configured fallback list
    return res.status(200).json({
      models: MODEL_CHAIN.map((m) => ({
        id: m.id,
        label: m.label,
        configured: Boolean(process.env[m.keyEnv]),
      })),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  const errors = [];

  for (const model of MODEL_CHAIN) {
    const apiKey = process.env[model.keyEnv];
    if (!apiKey) {
      errors.push(`${model.label}: missing ${model.keyEnv}`);
      continue;
    }

    try {
      const response = await fetch(model.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: model.id,
          messages: [SYSTEM_PROMPT, ...messages],
          temperature: 0.7,
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        errors.push(`${model.label} (${response.status}): ${errText.slice(0, 120)}`);
        continue; // Automatically switch to the next AI in the list
      }

      const data = await response.json();
      const reply = data?.choices?.[0]?.message?.content;

      if (!reply) {
        errors.push(`${model.label}: empty response`);
        continue;
      }

      return res.status(200).json({
        reply,
        modelUsed: model.label,
        modelId: model.id,
        switchedFrom: errors.length > 0 ? errors : null,
      });
    } catch (err) {
      errors.push(`${model.label}: ${err.message}`);
      continue;
    }
  }

  return res.status(502).json({
    error: 'All AI models in the fallback list failed or ran out of quota.',
    details: errors,
  });
}

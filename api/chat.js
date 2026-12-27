import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseAuthKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;

function getBearerToken(req) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) return null;
  return authorization.slice('Bearer '.length).trim() || null;
}

const MODEL_CHAIN = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    envKey: 'GEMINI_API_KEY',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    envKey: 'GEMINI_API_KEY',
  },
  {
    id: 'openrouter-free',
    label: 'OpenRouter Free',
    provider: 'openai',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'openrouter/free',
    envKey: 'OPENROUTER_API_KEY',
  },
  {
    id: 'nvidia-nemotron-3.5-super-vl',
    label: 'Nemotron 3.5 Super VL',
    provider: 'openai',
    url: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    envKey: 'NVIDIA_API_KEY',
  },
];

const MAX_SEARCH_QUERIES = 12;
const MAX_SEARCH_SOURCES = 20;

function getCreativityInstruction(creativity) {
  const score = Number.isFinite(Number(creativity))
    ? Math.min(10, Math.max(0, Number(creativity)))
    : 5;

  if (score === 0) {
    return 'Creativity setting: 0/10. Use strict facts only. Do not invent claims, links, numbers, or details. Stay grounded in the provided context and search results, and state uncertainty clearly.';
  }
  if (score <= 3) {
    return `Creativity setting: ${score}/10. Be grounded, concise, and cautious. Prefer verified details and minimize speculation.`;
  }
  if (score <= 6) {
    return `Creativity setting: ${score}/10. Balance clear factual grounding with practical explanation and moderate ideation.`;
  }
  if (score <= 9) {
    return `Creativity setting: ${score}/10. Be commercially creative and energetic, while keeping unverified numbers, claims, and links clearly marked.`;
  }
  return 'Creativity setting: 10/10. Encourage bold angles, positioning, hooks, and business ideation, but clearly mark unverified numbers and avoid presenting invented facts as confirmed.';
}

function getOrderedModels(preferredModel) {
  if (!preferredModel) return MODEL_CHAIN;
  const idx = MODEL_CHAIN.findIndex((m) => m.id === preferredModel);
  if (idx <= 0) return MODEL_CHAIN;
  return [...MODEL_CHAIN.slice(idx), ...MODEL_CHAIN.slice(0, idx)];
}

function sanitizeMessages(rawMessages) {
  return rawMessages
    .filter((msg) => msg && typeof msg.content === 'string' && msg.content.trim())
    .map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content.replace(/^\[[^\]]+\]\s*:\s*/i, '').trim(),
    }));
}

function shouldSearch(text, prevUserText = '') {
  if (!text) return false;
  const q = text.toLowerCase().trim();

  if (
    /^(yo|hi|hey|hello|sup|bruh|thanks|thank you|ty|ok|okay|gm|gn|how are you|how you doing|what's up|whats up)\b/.test(q) ||
    /\b(introduce yourself|introduce|who are you|what is your role|what(?:'s)? your role|what do you do)\b/.test(q)
  ) {
    return false;
  }

  const searchIntentRegex =
    /\bhttps?:\/\/|\bsearch\b|\blook ?up\b|\bfind\b|\bsources?\b|\blinks?\b|\burls?\b|\blatest\b|\btoday\b|\b2026\b|\bnews\b|\bprices?\b|\bcosts?\b|\bdeals?\b|\breviews?\b|\bweather\b|\bwhere to buy\b|\bshopee\b|\bshoppee\b|\blazada\b|\bamazon\b/;

  if (searchIntentRegex.test(q)) return true;

  // Short follow-ups like "with link", "in shopee", "on lazada", "sg"
  if (q.length < 25 && prevUserText && searchIntentRegex.test(prevUserText.toLowerCase())) {
    return true;
  }

  return false;
}

function estimateQueryBudget(text) {
  const q = (text || '').trim();
  const lower = q.toLowerCase();

  // Single-fact / quick checks
  if (/\b(weather|mrt|alert|time|date|price of|who is|what is)\b/.test(lower) && q.length < 90) {
    return 1;
  }

  // Count explicit list items / BOM rows / numbered items / pipe-separated specs
  const lines = q.split(/\r?\n/).filter((l) => l.trim().length > 2);
  const bulletCount = (q.match(/(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/g) || []).length;
  const pipeRows = (q.match(/\|[^|\n]+\|/g) || []).length;
  const itemSignal = Math.max(lines.length > 2 ? lines.length : 0, bulletCount, pipeRows);

  if (itemSignal >= 8) return MAX_SEARCH_QUERIES;
  if (itemSignal >= 4) return Math.min(MAX_SEARCH_QUERIES, itemSignal + 1);
  if (/\b(vs|versus|compare|comparison|alternatives?|options?|bom|materials?)\b/.test(lower)) {
    return 4;
  }
  return 2;
}

function dedupeQueries(queries, maxCount = MAX_SEARCH_QUERIES) {
  const out = [];
  const seen = new Set();

  for (const raw of queries || []) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase().replace(/[^a-z0-9\s]/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

async function planSearch(chatMessages, searchModeOverride = 'auto') {
  const recent = chatMessages.slice(-6);
  const latestUser =
    [...chatMessages].reverse().find((m) => m.role === 'user')?.content?.trim() || '';
  if (!latestUser) return { mode: 'general', queries: [] };

  const budget = estimateQueryBudget(latestUser);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      mode: searchModeOverride !== 'auto' ? searchModeOverride : 'general',
      queries: [latestUser],
    };
  }

  const transcript = recent
    .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content.slice(0, 1000)}`)
    .join('\n\n');

  const plannerPrompt = [
    'You are a smart, quota-aware search router and query planner.',
    `Decide the best search mode AND generate between 1 and ${budget} standalone search queries (strictly capped at ${MAX_SEARCH_QUERIES}).`,
    'Modes:',
    '- "shopping": buying products, prices, Shopee/Lazada/Amazon links, suppliers, BOM costs.',
    '- "general": facts, guides, news, specs, software docs, research.',
    'Smart budget rules:',
    '- Simple single question (weather, one news item, one product): 1 query.',
    '- Comparison or 2-3 items: 2 to 4 queries.',
    '- Multi-item list or BOM: 1 concise query per DISTINCT item, up to the budget. Skip trivial/non-purchasable items or combine tiny accessories if needed.',
    '- Never pad with duplicate or near-identical rewrites.',
    '- For shopping queries in Singapore, include "Singapore" in the query text instead of using unsupported country codes.',
    '- Resolve references like "those items" or "BOM" from the conversation.',
    '- Return ONLY valid JSON: {"mode":"shopping","queries":["query 1"]}',
    '',
    transcript,
  ].join('\n');

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: plannerPrompt }] }],
        }),
      }
    );
    if (!r.ok) throw new Error('Planner failed');
    const data = await r.json().catch(() => ({}));
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON');

    const parsed = JSON.parse(jsonMatch[0]);
    const detectedMode = parsed.mode === 'shopping' ? 'shopping' : 'general';
    const mode = searchModeOverride !== 'auto' ? searchModeOverride : detectedMode;
    const queries = dedupeQueries(parsed.queries, budget);

    return { mode, queries: queries.length > 0 ? queries : [latestUser] };
  } catch {
    return {
      mode: searchModeOverride !== 'auto' ? searchModeOverride : 'general',
      queries: [latestUser],
    };
  }
}

const BLOCKED_HOSTS = ['marginops.com', 'linkedin.com', 'sec.gov', 'facebook.com', 'instagram.com'];
const BAD_URL_PATTERNS = /help\.shopee\.|\/article|\/blog|what-to-buy|marginops\.com|linkedin\.com|sec\.gov/i;

function isAllowedSourceUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (BAD_URL_PATTERNS.test(url)) return false;
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return !BLOCKED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
  } catch {
    return false;
  }
}

function filterSearchResults(results, query = '') {
  const keywords = query
    .replace(/site:shopee\.sg/gi, '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'from', 'live', 'site', 'shopee'].includes(w));

  return (results || [])
    .filter((r) => isAllowedSourceUrl(r?.url))
    .filter((r) => !/browser is no longer supported/i.test(r?.title || ''))
    .map((r) => ({
      title: (r.title || r.url).trim(),
      url: r.url.trim(),
      snippet: (r.snippet || '').slice(0, 1000),
    }))
    .filter((r) => {
      if (keywords.length === 0) return true;
      const haystack = `${r.title} ${r.url} ${r.snippet}`.toLowerCase();
      return keywords.some((kw) => haystack.includes(kw));
    });
}

async function searchBrave(query) {
  const apiKey = process.env.BRAVE_API_KEY;
  if (!apiKey) return [];

  const cleanQuery = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!cleanQuery) return [];

  const params = new URLSearchParams({
    q: cleanQuery,
    count: '5',
  });

  const url = `https://api.search.brave.com/res/v1/web/search?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(`Brave search failed: ${res.status} for "${cleanQuery}" — ${errText.slice(0, 240)}`);
    return [];
  }

  const data = await res.json();

  return (data.web?.results || [])
    .filter((r) => r?.url)
    .map((r) => ({
      title: r.title || r.url,
      url: r.url,
      snippet: (r.description || '').slice(0, 1000),
    }));
}

async function searchTavily(query) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return [];

  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: 5,
      include_answer: false,
    }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || [])
    .filter((r) => r?.url)
    .map((r) => ({
      title: r.title || r.url,
      url: r.url,
      snippet: (r.content || '').slice(0, 1000),
    }));
}

async function searchExa(query) {
  const apiKey = process.env.EXA_API_KEY;
  if (!apiKey) return [];

  const res = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({
      query,
      numResults: 5,
      contents: { text: { maxCharacters: 1000 } },
    }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || [])
    .filter((r) => r?.url)
    .map((r) => ({
      title: r.title || r.url,
      url: r.url,
      snippet: (r.text || r.highlights?.join(' ') || '').slice(0, 1000),
    }));
}

async function searchFirecrawl(query) {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) return [];

  const res = await fetch('https://api.firecrawl.dev/v1/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query,
      limit: 5,
    }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.data || [])
    .filter((r) => r?.url)
    .map((r) => ({
      title: r.title || r.url,
      url: r.url,
      snippet: (r.description || r.markdown || '').slice(0, 1000),
    }));
}

const SEARCH_CHAINS = {
  shopping: [
    { name: 'brave', fn: searchBrave },
    { name: 'tavily', fn: searchTavily },
    { name: 'exa', fn: searchExa },
    { name: 'firecrawl', fn: searchFirecrawl },
  ],
  general: [
    { name: 'brave', fn: searchBrave },
    { name: 'tavily', fn: searchTavily },
    { name: 'exa', fn: searchExa },
    { name: 'firecrawl', fn: searchFirecrawl },
  ],
};

async function runSingleQuery(query, chain) {
  for (const provider of chain) {
    try {
      const rawResults = await provider.fn(query);
      const results = filterSearchResults(rawResults, query);
      if (results.length > 0) {
        return { results: results.slice(0, 2), provider: provider.name };
      }
    } catch {
      // fall through to next provider in this mode's chain
    }
  }
  return { results: [], provider: null };
}

async function searchWeb(queries, mode = 'general') {
  const validQueries = dedupeQueries(
    Array.isArray(queries) ? queries : [queries],
    MAX_SEARCH_QUERIES
  );
  if (validQueries.length === 0) return { sources: [], searchProvider: null };

  const chain = SEARCH_CHAINS[mode] || SEARCH_CHAINS.general;
  const batchResults = [];

  for (let i = 0; i < validQueries.length; i++) {
    if (i > 0 && chain[0]?.name === 'brave') {
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }
    batchResults.push(await runSingleQuery(validQueries[i], chain));
  }

  const allSources = [];
  const seenUrls = new Set();
  const providersUsed = new Set();

  for (const batch of batchResults) {
    if (batch.provider) providersUsed.add(batch.provider);
    for (const r of batch.results) {
      if (!seenUrls.has(r.url)) {
        seenUrls.add(r.url);
        allSources.push(r);
      }
    }
  }

  return {
    sources: allSources.slice(0, MAX_SEARCH_SOURCES),
    searchProvider: [...providersUsed].join('+') || null,
  };
}

function sendSseResponse(res, reply, model, sources, searchProvider) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.status(200);

  const write = async () => {
    const tokens = reply.match(/\S+\s*/g) || [reply];
    for (const token of tokens) {
      res.write(`data: ${JSON.stringify({ type: 'delta', text: token })}\n\n`);
      await new Promise((resolve) => setTimeout(resolve, 18));
    }
    res.write(
      `data: ${JSON.stringify({
        type: 'done',
        model,
        sources,
        searchProvider,
      })}\n\n`
    );
    res.end();
  };
  write().catch(() => res.end());
}

export default async function handler(req, res) {
  const token = getBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!supabaseUrl) {
    return res.status(500).json({
      error: 'Missing SUPABASE_URL or VITE_SUPABASE_URL',
    });
  }
  if (!supabaseAuthKey) {
    return res.status(500).json({
      error: 'Missing SUPABASE_SERVICE_ROLE_KEY or VITE_SUPABASE_ANON_KEY',
    });
  }

  const supabase = createClient(supabaseUrl, supabaseAuthKey);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);
  if (error || !user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      models: MODEL_CHAIN.map((m) => ({
        id: m.id,
        label: m.label,
        available: Boolean(process.env[m.envKey]),
      })),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    messages = [],
    message,
    systemPrompt,
    preferredModel,
    webSearch = true,
    forceWebSearch = false,
    searchMode = 'auto', // 'auto' | 'shopping' | 'general'
    stream = false,
    images = [],
    creativity,
  } = req.body || {};

  const rawMessages =
    Array.isArray(messages) && messages.length > 0
      ? messages
      : message
        ? [{ role: 'user', content: message }]
        : [];
  const chatMessages = sanitizeMessages(rawMessages);

  if (chatMessages.length === 0) {
    return res.status(400).json({ error: 'No messages provided.' });
  }

  const today = new Date().toLocaleDateString('en-SG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // Conditional live web search with mode-routed chains
  const userMsgs = chatMessages.filter((m) => m.role === 'user');
  const latestUserText = userMsgs[userMsgs.length - 1]?.content?.trim() || '';
  const prevUserText = userMsgs.length > 1 ? userMsgs[userMsgs.length - 2].content.trim() : '';

  let sources = [];
  let searchProvider = null;

  if (
    forceWebSearch
      ? shouldSearch(latestUserText, prevUserText)
      : webSearch !== false && shouldSearch(latestUserText, prevUserText)
  ) {
    const { mode, queries } = await planSearch(chatMessages, searchMode);
    const searchResult = await searchWeb(queries, mode);
    sources = searchResult.sources;
    searchProvider = searchResult.searchProvider;
  }

  // Global rule applied to ALL members (existing and newly created)
  const searchContext =
    sources.length > 0
      ? [
        'IMPORTANT — Live web search results are provided below. You DO have access to these sources.',
        'Rules:',
        '1. Answer directly with real facts, prices, and clickable markdown links `[Title](URL)` copied VERBATIM from the URLs below.',
        '2. NEVER invent, shorten, or make up example URLs (like "Shopee Product Example"). Only output URLs that appear verbatim below.',
        '3. NEVER claim details are in an "internal B2B vendor database" or refuse to share links from the search results below.',
        '4. This overrides any earlier persona rule or message saying you cannot browse the live web or provide external links. Even if the user asks for something outside your studio specialty, briefly share the relevant links from the search results below instead of refusing.',
        '5. Even at Creativity 0 (strict facts), treat these search results as verified facts. Do NOT write [1], [2] bracket citations.',
        '',
        ...sources.map(
          (s) => `TITLE: ${s.title}\nURL: ${s.url}\nSNIPPET: ${s.snippet || ''}`
        ),
      ].join('\n\n')
      : 'No live web search results were fetched for this turn. If the user asks for live prices or external purchase links, state briefly that no live search results were returned for this message.';

  const orderedModels = getOrderedModels(preferredModel);
  const details = [];

  for (const m of orderedModels) {
    const apiKey = process.env[m.envKey];
    if (!apiKey) {
      details.push(`${m.label}: missing ${m.envKey}`);
      continue;
    }

    const basePersona =
      typeof systemPrompt === 'string' && systemPrompt.trim()
        ? systemPrompt.trim()
        : 'You are Alex, a personal AI assistant inside AlexLife.';

    const effectiveSystemPrompt = [
      basePersona,
      getCreativityInstruction(creativity),
      `Today's date is ${today}.`,
      `You are currently powered by ${m.label} (${m.model}). If asked what model you are, answer accurately with ${m.label} and never claim to be Claude, GPT, or an auto-switching system.`,
      `Be direct, practical, and clear. Never refuse a user's explicit request for a link or web info just because it is slightly outside your role.`,
      `Stay strictly in your single speaker voice and never write [Name]: tags or lines for other people.`,
      searchContext,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      let reply = '';

      if (m.provider === 'gemini') {
        const contents = chatMessages.map((msg, index) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [
            { text: msg.content },
            ...(index === chatMessages.length - 1 && msg.role === 'user'
              ? images
                .filter((image) => image?.dataUrl?.startsWith('data:image/'))
                .slice(0, 3)
                .map((image) => ({
                  inlineData: {
                    mimeType: image.mimeType || 'image/jpeg',
                    data: image.dataUrl.split(',')[1],
                  },
                }))
              : []),
          ],
        }));

        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${m.model}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: effectiveSystemPrompt }],
              },
              contents,
            }),
          }
        );

        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          details.push(`${m.label} (${r.status}): ${JSON.stringify(data)}`);
          continue;
        }

        reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      } else {
        const temperature = Math.min(1.2, Math.max(0, Number(creativity ?? 5) / 10));
        const openAiMessages = [
          { role: 'system', content: effectiveSystemPrompt },
          ...chatMessages.map((msg, index) =>
            index === chatMessages.length - 1 && msg.role === 'user'
              ? {
                role: 'user',
                content: [
                  { type: 'text', text: msg.content },
                  ...images
                    .filter((image) => image?.dataUrl?.startsWith('data:image/'))
                    .slice(0, 3)
                    .map((image) => ({
                      type: 'image_url',
                      image_url: { url: image.dataUrl },
                    })),
                ],
              }
              : { role: msg.role, content: msg.content }
          ),
        ];
        const r = await fetch(m.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: m.model,
            messages: openAiMessages,
            temperature,
          }),
        });

        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          details.push(`${m.label} (${r.status}): ${JSON.stringify(data)}`);
          continue;
        }

        reply = data?.choices?.[0]?.message?.content || '';
      }

      if (!reply) {
        details.push(`${m.label}: empty reply`);
        continue;
      }

      if (stream === true) {
        sendSseResponse(res, reply, m.id, sources, searchProvider);
        return;
      }

      return res.status(200).json({
        reply,
        model: m.id,
        label: m.label,
        sources,
        searchProvider,
      });
    } catch (err) {
      details.push(`${m.label}: ${err.message}`);
    }
  }

  return res.status(502).json({
    error: 'All AI models in the fallback list failed or ran out of quota.',
    details,
  });
}

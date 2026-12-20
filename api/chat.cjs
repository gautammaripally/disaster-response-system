const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;
const requestsByClient = new Map();

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 24_000) throw new Error('Request is too large.');
  }
  return JSON.parse(raw || '{}');
}

module.exports = async function geminiChat(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST to send a message.' });

  const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!apiKey) return send(res, 503, { error: 'Gemini is not configured yet. Add GEMINI_API_KEY to the server environment and restart the app.' });

  const client = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const window = requestsByClient.get(client);
  if (window && now - window.startedAt < WINDOW_MS && window.count >= MAX_REQUESTS_PER_WINDOW) {
    res.setHeader('Retry-After', '60');
    return send(res, 429, { error: 'Too many messages. Please wait a minute and try again.' });
  }
  requestsByClient.set(client, !window || now - window.startedAt >= WINDOW_MS ? { startedAt: now, count: 1 } : { ...window, count: window.count + 1 });

  try {
    const body = await readBody(req);
    if (!Array.isArray(body.messages) || body.messages.length === 0) return send(res, 400, { error: 'Send a message to get started.' });

    const routes = Array.isArray(body.routes) ? body.routes.slice(0, 100).map((route) => ({ title: String(route.title || '').slice(0, 120), path: String(route.path || '').slice(0, 180), description: String(route.description || '').slice(0, 400) })) : [];
    const topics = Array.isArray(body.learningTopics) ? body.learningTopics.slice(0, 60).map((topic) => ({ title: String(topic.title || '').slice(0, 120), path: String(topic.path || '').slice(0, 180), description: String(topic.description || '').slice(0, 400) })) : [];
    const pages = routes.map(({ title, path, description }) => `- ${title} (${path}): ${description}`).join('\n');
    const lessons = topics.map(({ title, path, description }) => `- ${title} (${path}): ${description}`).join('\n');
    const allowedPaths = [...new Set(routes.map((route) => route.path).filter((path) => path.startsWith('/') && !path.startsWith('//')))];
    const navigateOptions = ['NONE', ...allowedPaths];
    const conversation = body.messages.slice(-20).map((item) => ({
      role: item.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(item.text || '').slice(0, 4_000) }]
    }));

    const systemPrompt = `You are Disaster Guide, a friendly conversational Gemini assistant embedded in a disaster preparedness education website. Speak naturally and answer general questions too. When a question is about this website, use the supplied page and lesson guide as your source; do not invent site features, live data, or account state. Explain what pages contain and how to use them. If the user explicitly asks you to open, go to, show, navigate to, or take them to a page, set navigateTo to that exact allowed path. Otherwise use NONE. Never claim to have performed a website action you did not perform. For an active emergency, advise contacting local emergency services and following local authorities.\nCurrent page: ${String(body.currentPath || '/').slice(0, 180)}\nSite pages:\n${pages}\nLearning lessons:\n${lessons}`;

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: conversation,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 800,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              reply: { type: 'STRING' },
              navigateTo: { type: 'STRING', enum: navigateOptions }
            },
            required: ['reply', 'navigateTo']
          }
        }
      }),
      signal: AbortSignal.timeout(30_000)
    });
    const result = await response.json();
    if (!response.ok) {
      const detail = result.error?.message || 'Gemini could not answer right now.';
      console.error('Gemini API request failed:', response.status, detail);
      return send(res, response.status === 429 ? 429 : 502, { error: response.status === 429 ? 'Gemini is busy right now. Please try again shortly.' : 'Gemini could not answer. Check the API key and model access, then try again.' });
    }

    const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
    if (!text) return send(res, 502, { error: 'Gemini returned an empty response. Please try again.' });
    const parsed = JSON.parse(text);
    return send(res, 200, {
      reply: String(parsed.reply || '').slice(0, 5_000),
      navigateTo: allowedPaths.includes(parsed.navigateTo) ? parsed.navigateTo : null
    });
  } catch (error) {
    if (error instanceof SyntaxError) return send(res, 400, { error: 'The message could not be read. Please try again.' });
    if (error.name === 'TimeoutError') return send(res, 504, { error: 'Gemini took too long to respond. Please try again.' });
    console.error('Gemini chat error:', error);
    return send(res, 500, { error: error.message === 'Request is too large.' ? error.message : 'Something went wrong while contacting Gemini. Please try again.' });
  }
};

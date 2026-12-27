import { AI_CONFIG } from './ai-config.js';
import { uid } from './types';

// Default AI settings. Endpoint and model remain blank until copied from the
// running local inference server; different Android runtimes use different ports.
export const DEFAULT_AI_SETTINGS = {
  id: 'ai',
  provider: 'local',
  apiMode: AI_CONFIG.local.apiMode,
  endpointUrl: AI_CONFIG.local.endpointUrl,
  model: AI_CONFIG.local.model,
  authToken: '',
  onlineEndpointUrl: AI_CONFIG.online.endpointUrl,
  onlineModel: AI_CONFIG.online.model,
  onlineApiKey: '',
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
};

function providerSettings(settings) {
  const provider = settings.provider || 'local';
  return {
    provider,
    apiMode: provider === 'local' ? (settings.apiMode || 'openai') : provider === 'gemini' ? 'gemini' : 'openai',
    endpointUrl: provider === 'local' ? settings.endpointUrl || AI_CONFIG.local.endpointUrl : settings.onlineEndpointUrl || AI_CONFIG.online.endpointUrl,
    model: provider === 'local' ? settings.model || AI_CONFIG.local.model : provider === 'gemini' ? settings.geminiModel || 'gemini-3.5-flash-lite' : settings.onlineModel || AI_CONFIG.online.model,
    token: provider === 'local' ? settings.authToken : provider === 'gemini' ? settings.geminiApiKey : settings.onlineApiKey,
  };
}

function cleanEndpoint(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function apiRoot(active) {
  const root = cleanEndpoint(active.endpointUrl);
  if (!root) return '';
  if (active.apiMode === 'ollama') return root.replace(/\/v1$/i, '');
  return /\/v1$/i.test(root) ? root : `${root}/v1`;
}

function requestHeaders(token) {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function connectionError(error) {
  if (error?.name === 'AbortError') return new Error('The AI server did not respond in time. Check that the model is loaded and the local server is running.');
  if (error instanceof TypeError) return new Error('The browser could not reach the AI server. Check the copied address, Wi-Fi, server status and CORS / Local Network permission.');
  return error instanceof Error ? error : new Error('Could not connect to the AI server.');
}

export async function testAIConnection(settings) {
  const active = providerSettings(settings);
  if (active.provider === 'gemini') {
    if (!active.token) throw new Error('Enter your Gemini API key from Google AI Studio.');
    try {
      const response = await fetchWithTimeout('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', { headers: { 'x-goog-api-key': active.token } }, 20000);
      if (!response.ok) throw new Error(`Gemini API returned HTTP ${response.status}.`);
      const data = await response.json();
      const models = (data.models || []).filter((model) => (model.supportedGenerationMethods || []).includes('generateContent')).map((model) => String(model.name || '').replace(/^models\//, ''));
      return models.length ? models.join(', ') : 'Connected; Google did not return a text-generation model list.';
    } catch (error) { throw connectionError(error); }
  }
  const root = apiRoot(active);
  if (!root) {
    throw new Error('Copy the API base URL from the selected AI runtime settings first.');
  }
  try {
    const path = active.apiMode === 'ollama' ? '/api/tags' : '/models';
    const response = await fetchWithTimeout(`${root}${path}`, { headers: requestHeaders(active.token) }, 15000);
    if (!response.ok) throw new Error(`AI server returned HTTP ${response.status}.`);
    const data = await response.json();
    const models = active.apiMode === 'ollama'
      ? (Array.isArray(data.models) ? data.models.map((item) => item.name).filter(Boolean) : [])
      : (Array.isArray(data.data) ? data.data.map((item) => item.id).filter(Boolean) : []);
    return models.length ? models.join(', ') : 'Connected; model list was not returned.';
  } catch (error) {
    throw connectionError(error);
  }
}

export async function testQwenConnection(settings) {
  return testAIConnection(settings);
}

export async function requestAIJSON(settings, prompt) {
  const active = providerSettings(settings);
  const root = apiRoot(active);
  if (active.provider === 'gemini' && (!active.token || !active.model)) throw new Error('Configure your Gemini API key and model first.');
  if (active.provider !== 'gemini' && (!root || !active.model)) throw new Error('Configure the API base URL and exact model ID first.');
  let response;
  try {
    if (active.provider === 'gemini') {
      response = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(active.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': active.token },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `You are a careful MBBS and NEET-PG medical study assistant. Use only supplied source text when requested. Return valid JSON only, with no markdown fences.\n\n${prompt}` }] }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json', maxOutputTokens: 8192 },
        }),
      }, 300000);
    } else if (active.apiMode === 'ollama') {
      response = await fetchWithTimeout(`${root}/api/chat`, {
        method: 'POST',
        headers: requestHeaders(active.token),
        body: JSON.stringify({
          model: active.model,
          stream: false,
          format: 'json',
          options: { temperature: 0.2 },
          messages: [
            { role: 'system', content: 'You are a careful MBBS and NEET-PG medical study assistant. Use only supplied source text when requested. Return valid JSON only, with no markdown fences.' },
            { role: 'user', content: prompt },
          ],
        }),
      }, 300000);
    } else {
      response = await fetchWithTimeout(`${root}/chat/completions`, {
        method: 'POST',
        headers: requestHeaders(active.token),
        body: JSON.stringify({
          model: active.model,
          temperature: 0.2,
          max_tokens: 2500,
          stream: false,
          messages: [
            { role: 'system', content: 'You are a careful MBBS and NEET-PG medical study assistant. Use only supplied source text when requested. Return valid JSON only, with no markdown fences.' },
            { role: 'user', content: prompt },
          ],
        }),
      }, 300000);
    }
  } catch (error) {
    throw connectionError(error);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`AI server returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 240)}` : ''}.`);
  }
  const data = await response.json();
  const content = active.provider === 'gemini'
    ? data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('')
    : active.apiMode === 'ollama'
      ? data.message?.content
      : data.choices?.[0]?.message?.content;
  if (!content) throw new Error('The AI returned no message content. Check the selected model and API mode.');
  const raw = String(content).trim();
  let cleaned = '';
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];

    if (start === -1) {
      if (char === '{') {
        start = i;
        depth = 1;
      }
      continue;
    }

    if (inString) {
      if (escaped) escaped = false;
      else if (char.charCodeAt(0) === 92) escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) {
        cleaned = raw.slice(start, i + 1);
        break;
      }
    }
  }

  try {
    if (!cleaned) throw new Error('No JSON object found');
    JSON.parse(cleaned);
  } catch {
    throw new Error('The AI did not return a complete valid JSON object. Try fewer questions or another instruction-following model.');
  }
  return cleaned;
}

export function selectRelevantPages(document, query) {
  const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2);
  const ranked = document.pages
    .map((page) => ({ page, score: tokens.reduce((score, token) => score + (page.text.toLowerCase().includes(token) ? 1 : 0), 0) }))
    .sort((a, b) => b.score - a.score || a.page.pageNumber - b.page.pageNumber);
  const chosen = ranked.filter((entry) => entry.score > 0).slice(0, 8);
  return (chosen.length ? chosen : ranked.slice(0, 8)).map((entry) => entry.page);
}

function sourceBlock(document, pages) {
  return pages.map((page) => `SOURCE DOCUMENT: ${document.name}\nSOURCE PAGE: ${page.pageNumber}\n${page.text}`).join('\n\n');
}

// Keep each request under a conservative character budget for mobile memory
// and context limits. Very long individual pages are split without losing page IDs.
export function chunkSourcePages(pages, maxChars = 10000) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const page of pages) {
    const text = String(page.text || '');
    for (let offset = 0; offset < text.length; offset += maxChars) {
      const part = text.slice(offset, offset + maxChars);
      if (size + part.length > maxChars && current.length) {
        chunks.push(current);
        current = [];
        size = 0;
      }
      current.push({ pageNumber: page.pageNumber, text: part });
      size += part.length;
    }
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function distributeCount(total, chunks, index) {
  const base = Math.floor(total / chunks);
  const remainder = total % chunks;
  return base + (index < remainder ? 1 : 0);
}

export async function generateMCQs(settings, document, pages, count, clinicalCase, sourceOnly = true, generation = {}) {
  const chunks = chunkSourcePages(pages);
  const output = [];
  for (let index = 0; index < chunks.length; index++) {
    const chunkCount = distributeCount(count, chunks.length, index);
    if (!chunkCount) continue;
    const chunkPages = chunks[index];
    const allowedPages = new Set(chunkPages.map((page) => page.pageNumber));
    const sourceRule = sourceOnly ? 'Use only facts explicitly supported by the supplied source.' : 'Use the supplied source as the main reference. Clearly label any additional standard medical context as additional context in the explanation.';
    const difficulty = generation.difficulty || 'mixed';
    const examStyle = generation.examStyle || 'NEET-PG';
    const prompt = `Generate exactly ${chunkCount} ${examStyle} multiple-choice questions from the supplied source text. Target difficulty: ${difficulty}.${clinicalCase ? ' Include clinical case vignettes where appropriate.' : ''}
Return exactly {"items":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"...","optionExplanations":["...","...","...","..."],"difficulty":"easy|moderate|difficult","sourcePage":1}]}.
Use four options and one correct answer. ${sourceRule} sourcePage must be one of: ${[...allowedPages].join(', ')}.

${sourceBlock(document, chunkPages)}`;
    const parsed = JSON.parse(await requestAIJSON(settings, prompt));
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    for (const item of items) {
      const sourcePage = Number(item.sourcePage);
      const options = Array.isArray(item.options) ? item.options.map(String).slice(0, 4) : [];
      if (!item.question || options.length !== 4 || !Number.isInteger(Number(item.correctIndex)) || Number(item.correctIndex) < 0 || Number(item.correctIndex) > 3) continue;
      output.push({
        id: uid(),
        question: String(item.question),
        options,
        correctIndex: Number(item.correctIndex),
        explanation: String(item.explanation ?? ''),
        optionExplanations: Array.isArray(item.optionExplanations) ? item.optionExplanations.map(String).slice(0, 4) : [],
        difficulty: item.difficulty === 'easy' || item.difficulty === 'difficult' ? item.difficulty : 'moderate',
        sourceDocumentId: document.id,
        sourceDocumentName: document.name,
        sourcePage: allowedPages.has(sourcePage) ? sourcePage : chunkPages[0]?.pageNumber ?? null,
        sourceOnly,
        attemptCount: 0,
        correctCount: 0,
        createdAt: Date.now(),
      });
    }
  }
  if (output.length !== count) throw new Error(`Qwen produced ${output.length} valid MCQs; ${count} were requested. Try a smaller count or shorter source selection.`);
  return output;
}

export async function generateAssistantResponse(settings, document, pages, kind, prompt, sourceOnly = true) {
  const instruction = {
    summary: 'Summarise the supplied notes in high-yield NEET-PG format.',
    explanation: 'Explain the requested medical topic for an MBBS student using the supplied source only.',
    clinical: 'Create a clinical case question with answer and reasoning, using only the supplied source.',
    viva: 'Create concise viva questions and answers from the supplied notes.',
  }[kind];
  const chunks = chunkSourcePages(pages);
  const parts = [];
  for (let index = 0; index < chunks.length; index++) {
    const sourceRule = sourceOnly ? 'Do not use facts not supported by the source.' : 'Separate source-supported facts from any additional standard medical context under clearly labelled headings.';
    const response = JSON.parse(await requestAIJSON(settings, `${instruction}\nUser request: ${prompt}\nReturn exactly {"answer":"..."}. Identify the source pages used in the answer. ${sourceRule} This is part ${index + 1} of ${chunks.length}.\n\n${sourceBlock(document, chunks[index])}`));
    parts.push(String(response.answer ?? ''));
  }
  return {
    id: uid(),
    kind,
    prompt,
    answer: parts.join('\n\n'),
    sourceDocumentId: document.id,
    sourceDocumentName: document.name,
    sourcePages: [...new Set(pages.map((page) => page.pageNumber))],
    sourceOnly,
    createdAt: Date.now(),
  };
}

export async function generateFlashcards(settings, document, pages, count, sourceOnly = true) {
  const chunks = chunkSourcePages(pages);
  const output = [];
  for (let index = 0; index < chunks.length; index++) {
    const chunkCount = distributeCount(count, chunks.length, index);
    if (!chunkCount) continue;
    const chunkPages = chunks[index];
    const allowedPages = new Set(chunkPages.map((page) => page.pageNumber));
    const sourceRule = sourceOnly ? 'Do not introduce facts absent from the supplied source.' : 'If you add standard medical context, clearly identify it in the explanation.';
    const prompt = `Generate exactly ${chunkCount} high-yield NEET-PG Anki flashcards from the source below. Return exactly {"items":[{"front":"...","back":"...","explanation":"...","sourcePage":1}]}. Front must be a recall question. Back must be concise but complete.  ${sourceRule} sourcePage must be one of: ${[...allowedPages].join(', ')}.\n\n${sourceBlock(document, chunkPages)}`;
    const parsed = JSON.parse(await requestAIJSON(settings, prompt));
    for (const item of (Array.isArray(parsed.items) ? parsed.items : [])) {
      if (!item.front || !item.back) continue;
      const sourcePage = Number(item.sourcePage);
      output.push({
        id: uid(),
        front: String(item.front),
        back: String(item.back),
        explanation: String(item.explanation ?? ''),
        sourceDocumentId: document.id,
        sourceDocumentName: document.name,
        sourcePage: allowedPages.has(sourcePage) ? sourcePage : chunkPages[0]?.pageNumber ?? null,
        sourceOnly,
        createdAt: Date.now(),
      });
    }
  }
  if (output.length !== count) throw new Error(`Qwen produced ${output.length} valid flashcards; ${count} were requested.`);
  return output;
}

// General-topic generation is available when no source is selected. These records
// are explicitly marked as non-source-based so they are not confused with notes.
export async function generateGeneralMCQs(settings, topic, count, clinicalCase = true) {
  const prompt = `Generate exactly ${count} high-quality NEET-PG multiple-choice questions on: ${topic}.
${clinicalCase ? 'Use clinical case vignettes where clinically appropriate.' : ''}
Use four options and exactly one correct answer. Include a concise but useful explanation and, where possible, option explanations. Avoid ambiguous stems. Return exactly {"items":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"...","optionExplanations":["...","...","...","..."],"difficulty":"easy|moderate|difficult"}]}.
Use established medical knowledge; do not invent guideline dates or drug doses. The output is educational and must be checked against current references.`;
  const parsed = JSON.parse(await requestAIJSON(settings, prompt));
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const output = items.filter((item) => item.question && Array.isArray(item.options) && item.options.length >= 4 && Number.isInteger(Number(item.correctIndex)) && Number(item.correctIndex) >= 0 && Number(item.correctIndex) <= 3).slice(0, count).map((item) => ({
    id: uid(), question: String(item.question), options: item.options.map(String).slice(0, 4),
    correctIndex: Number(item.correctIndex), explanation: String(item.explanation ?? ''),
    optionExplanations: Array.isArray(item.optionExplanations) ? item.optionExplanations.map(String).slice(0, 4) : [],
    difficulty: item.difficulty === 'easy' || item.difficulty === 'difficult' ? item.difficulty : 'moderate',
    sourceDocumentId: '', sourceDocumentName: 'General AI generation · verify against references',
    sourcePage: null, sourceOnly: false, attemptCount: 0, correctCount: 0, createdAt: Date.now(),
  }));
  if (output.length !== count) throw new Error(`Qwen produced ${output.length} valid MCQs; ${count} were requested.`);
  return output;
}

export async function generateGeneralFlashcards(settings, topic, count) {
  const prompt = `Generate exactly ${count} concise high-yield NEET-PG Anki flashcards on: ${topic}. Each front must ask one recall question; each back must answer accurately and concisely. Return exactly {"items":[{"front":"...","back":"...","explanation":"..."}]}. Use established medical knowledge; do not invent guideline dates or doses. These are general AI cards, not extracted from a supplied source.`;
  const parsed = JSON.parse(await requestAIJSON(settings, prompt));
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const output = items.filter((item) => item.front && item.back).slice(0, count).map((item) => ({
    id: uid(), front: String(item.front), back: String(item.back), explanation: String(item.explanation ?? ''),
    sourceDocumentId: '', sourceDocumentName: 'General AI generation · verify against references', sourcePage: null,
    sourceOnly: false, reviewStage: -1, nextReviewAt: null, reviewCount: 0, createdAt: Date.now(),
  }));
  if (output.length !== count) throw new Error(`Qwen produced ${output.length} valid flashcards; ${count} were requested.`);
  return output;
}

export async function generateGeneralResponse(settings, kind, prompt) {
  const instruction = {
    summary: 'Write a concise, high-yield medical study summary.',
    explanation: 'Explain the requested medical concept clearly for an MBBS student, including mechanism and clinical significance.',
    clinical: 'Create a clinical case-based question with answer and reasoning.',
    viva: 'Create concise MBBS viva questions with answers.',
  }[kind];
  const parsed = JSON.parse(await requestAIJSON(settings, `${instruction}\nTopic/request: ${prompt}\nReturn exactly {"answer":"..."}. Organize the answer clearly. Distinguish established facts from uncertainty. Avoid claiming that this answer replaces current textbooks or guidelines.`));
  if (!parsed.answer) throw new Error('Qwen returned an empty study response.');
  return {
    id: uid(), kind, prompt, answer: String(parsed.answer), sourceDocumentId: '',
    sourceDocumentName: 'General AI response · verify against standard references',
    sourcePages: [], sourceOnly: false, createdAt: Date.now(),
  };
}

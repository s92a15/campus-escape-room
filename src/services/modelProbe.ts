import * as z from 'zod/v4/mini';
import type { HostAiSettings } from '../types/domain';

export const endpoints = [
  { name: 'OpenAI', url: 'https://api.openai.com/v1' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'Groq', url: 'https://api.groq.com/openai/v1' },
];
const geminiBase = 'https://generativelanguage.googleapis.com/v1beta';
type Config = Pick<HostAiSettings, 'provider' | 'apiBaseUrl' | 'apiKey'>;
const catalog = z.object({ data: z.array(z.object({ id: z.string() })), has_more: z.optional(z.boolean()), last_id: z.optional(z.nullable(z.string())) });
const geminiCatalog = z.object({ models: z.array(z.object({
  name: z.string(), supportedGenerationMethods: z.optional(z.array(z.string())),
})), nextPageToken: z.optional(z.string()) });
const reply = z.string().check(z.trim(), z.minLength(1));
const chat = z.object({ choices: z.array(z.object({ message: z.object({ content: reply }) })).check(z.minLength(1)) });
const generated = z.object({ candidates: z.array(z.object({ content: z.object({ parts: z.array(z.object({ text: reply })).check(z.minLength(1)) }) })).check(z.minLength(1)) });

class ProbeError extends Error {}

export function providerBase(config: Config) {
  if (config.provider === 'gemini') return geminiBase;
  const input = config.apiBaseUrl.trim().replace(/\/+$/, '');
  let url: URL;
  try { url = new URL(input); } catch { throw new ProbeError('請填寫完整的 HTTPS Base URL。'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new ProbeError('請填寫 HTTPS Base URL，不要在網址中加入帳密或查詢參數。');
  }
  return url.href.replace(/\/+$/, '');
}

function httpError(status: number) {
  if (status === 401) return '金鑰無效或已過期，請確認是否屬於這個供應商。';
  if (status === 403) return '這把金鑰沒有使用權限，請確認模型或帳戶限制。';
  if (status === 404) return '找不到服務或模型，請確認 Base URL 和模型名稱。';
  if (status === 429 || status === 402) return '請求太頻繁或額度不足，請確認餘額並稍後再試。';
  if (status === 400 || status === 422) return '請檢查金鑰和模型，並確認模型支援文字對話。';
  return '供應商暫時無法回應，請稍後重試。';
}

async function request(config: Config, path: string, signal: AbortSignal, body?: object): Promise<unknown> {
  const key = config.apiKey.trim();
  if (!key) throw new ProbeError('請先輸入 API 金鑰。');
  const base = providerBase(config);
  const headers: Record<string, string> = config.provider === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` };
  if (body) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, 12000);
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    const response = await fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: controller.signal,
      redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new ProbeError(`HTTP ${response.status} · ${httpError(response.status)}`);
    return await response.json();
  } catch (error) {
    if (error instanceof ProbeError) throw error;
    if (controller.signal.aborted) throw new ProbeError('連線逾時，請確認網路後再試。');
    if (error instanceof SyntaxError) throw new ProbeError('回應不是 JSON，請確認 API 網址。');
    throw new ProbeError('無法連線。請確認網路與網址，或請供應商允許此網站跨網域存取（CORS）。');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export async function fetchModels(config: Config, signal: AbortSignal) {
  const names = new Set<string>();
  const cursors = new Set<string>();
  let query = '';
  do {
    const data = await request(config, `/models${query}`, signal);
    if (config.provider === 'gemini') {
      const response = geminiCatalog.safeParse(data);
      if (!response.success) throw new ProbeError('無法辨識 Gemini 模型清單。');
      for (const model of response.data.models) {
        if (!model.supportedGenerationMethods || model.supportedGenerationMethods.includes('generateContent')) names.add(model.name.replace(/^models\//, '').trim());
      }
      query = response.data.nextPageToken ? `?pageToken=${encodeURIComponent(response.data.nextPageToken)}` : '';
    } else {
      const response = catalog.safeParse(data);
      if (!response.success) throw new ProbeError('模型清單格式不符，請確認供應商支援 OpenAI 相容介面。');
      for (const model of response.data.data) names.add(model.id.trim());
      query = response.data.has_more && response.data.last_id ? `?after=${encodeURIComponent(response.data.last_id)}` : '';
    }
    if (cursors.has(query) || cursors.size >= 50) throw new ProbeError('模型清單分頁異常，請手動輸入模型。');
    cursors.add(query);
  } while (query);
  const list = [...names].filter(name => name && !name.includes(config.apiKey.trim())).sort();
  if (!list.length) throw new ProbeError('目前沒有可選的模型，請確認金鑰權限。');
  return list;
}

export async function testModel(config: Config, model: string, signal: AbortSignal) {
  const text = 'Reply OK';
  const result = config.provider === 'gemini'
    ? generated.safeParse(await request(config, `/models/${encodeURIComponent(model)}:generateContent`, signal, {
        contents: [{ parts: [{ text }] }], generationConfig: { maxOutputTokens: 16 },
      }))
    : chat.safeParse(await request(config, '/chat/completions', signal, {
        model, messages: [{ role: 'user', content: text }],
        ...(providerBase(config) === endpoints[0].url ? { max_completion_tokens: 16 } : { max_tokens: 16 }),
      }));
  if (!result.success) throw new ProbeError('已連上服務，但沒有收到文字對話回應，請改選其他模型。');
}

export function probeMessage(error: unknown) {
  return error instanceof ProbeError ? error.message : '無法完成連線測試，請確認設定後再試。';
}

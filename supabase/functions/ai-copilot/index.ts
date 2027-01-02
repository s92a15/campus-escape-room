// Supabase Edge Function: ai-copilot
// 統一抽象 LLMProviderAdapter（支援 Google Gemini API 與 OpenAI 相容端點），
// 並支援平台統一 Key + 配額管制與主持人自帶 Key（BYOK）。

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { hasPropInputs, incompleteProp, invalidResponse, repairInstruction, reviewSuggestions } from './contract.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function failure(status: number, error: string, message: string) {
  return Response.json({ error, message }, { status, headers: corsHeaders });
}

interface LlmRequest {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  apiKey: string;
  apiBaseUrl?: string;
}

interface LlmProviderAdapter {
  generate(req: LlmRequest): Promise<string>;
}

const geminiAdapter: LlmProviderAdapter = {
  async generate({ systemPrompt, userPrompt, model, apiKey }) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-2.5-flash')}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini 請求失敗（HTTP ${res.status}）。`);
    const data = await res.json().catch(() => null);
    return data?.candidates?.[0]?.content?.parts?.[0]?.text;
  },
};

const openAiCompatibleAdapter: LlmProviderAdapter = {
  async generate({ systemPrompt, userPrompt, model, apiKey, apiBaseUrl }) {
    const base = (apiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI 相容服務請求失敗（HTTP ${res.status}）。`);
    const data = await res.json().catch(() => null);
    return data?.choices?.[0]?.message?.content;
  },
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: userData, error: authErr } = await supabase.auth.getUser();
    if (authErr || !userData.user) {
      return failure(401, 'UNAUTHORIZED', '請先登入主持人帳號。');
    }

    const body = await req.json();
    const { action, field, systemPrompt, userPrompt, useReviewModel } = body;
    if (field === 'propPrompt' && !hasPropInputs(userPrompt)) {
      return failure(400, 'INCOMPLETE_PROP_INPUT', incompleteProp);
    }

    const { data: profile, error: profileError } = await supabase
      .from('host_profiles')
      .select('is_approved, daily_ai_quota')
      .eq('id', userData.user.id)
      .maybeSingle();
    if (profileError) return failure(500, 'PROFILE_UNAVAILABLE', '暫時無法讀取主持人資料，請稍後重試。');

    if (!profile?.is_approved) {
      return failure(403, 'NOT_APPROVED', '主持人帳號尚未核准。');
    }

    const { data: settings, error: settingsError } = await supabase
      .from('host_ai_settings')
      .select('*')
      .eq('host_id', userData.user.id)
      .maybeSingle();
    if (settingsError) throw new Error('無法讀取 AI 設定。');

    const useByok = Boolean(settings?.use_byok && settings?.api_key_encrypted);
    let provider: 'gemini' | 'openai_compatible' = 'gemini';
    let apiKey = '';
    let apiBaseUrl = '';
    let model = '';

    let canRetry = true;
    if (useByok) {
      provider = settings.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini';
      apiKey = settings.api_key_encrypted;
      apiBaseUrl = settings.api_base_url || '';
      model = useReviewModel ? settings.review_model : settings.model;
    } else {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const { count, error: quotaError } = await supabase
        .from('ai_usage_logs')
        .select('id', { count: 'exact', head: true })
        .eq('host_id', userData.user.id)
        .eq('source', 'platform')
        .gte('created_at', startOfDay.toISOString());
      if (quotaError || count === null) throw new Error('無法確認 AI 使用配額。');

      canRetry = count + 1 < (profile.daily_ai_quota ?? 120);
      if (count >= (profile.daily_ai_quota ?? 120)) {
        return failure(429, 'QUOTA_EXCEEDED', '今日平台 AI 配額已達上限，請切換為 BYOK 或複製提示詞使用。');
      }

      provider = (Deno.env.get('PLATFORM_AI_PROVIDER') as 'gemini' | 'openai_compatible') || 'gemini';
      apiKey = Deno.env.get('PLATFORM_AI_API_KEY') ?? '';
      apiBaseUrl = Deno.env.get('PLATFORM_AI_BASE_URL') ?? '';
      model = useReviewModel
        ? Deno.env.get('PLATFORM_AI_REVIEW_MODEL') ?? 'gemini-2.5-pro'
        : Deno.env.get('PLATFORM_AI_MODEL') ?? 'gemini-2.5-flash';
    }

    if (!apiKey) {
      return failure(503, 'NO_API_KEY', '尚未設定平台或個人 AI API Key，請使用複製提示詞模式。');
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );
    const adapter = provider === 'openai_compatible' ? openAiCompatibleAdapter : geminiAdapter;
    const attempt = async (instruction: string) => {
      const content = await adapter.generate({ systemPrompt: instruction, userPrompt, model, apiKey, apiBaseUrl });
      const rawText = typeof content === 'string' ? content : '';
      const { error: logError } = await admin.from('ai_usage_logs').insert({
        host_id: userData.user.id,
        source: useByok ? 'byok' : 'platform',
        provider,
        action_type: String(action || 'field_assist'),
        token_estimate: Math.ceil((String(userPrompt).length + rawText.length) / 3),
      });
      if (logError) throw new Error('AI 已執行，但使用紀錄寫入失敗。');
      return reviewSuggestions(rawText, field, systemPrompt, userPrompt);
    };
    let review = await attempt(systemPrompt);
    if (review.error && canRetry) {
      review = await attempt(`${systemPrompt}\n${repairInstruction(field, review.error, userPrompt)}`);
    }
    const result = review.value;
    if (!result) return failure(502, 'INVALID_AI_RESPONSE', `${invalidResponse}${canRetry ? '已重試一次。' : '額度不足，無法重試。'}${review.error}`);
    return Response.json({
      ...result, providerLabel: provider === 'openai_compatible' ? 'OpenAI 相容服務' : 'Gemini',
      fallbackPrompt: userPrompt, isFallbackCopyOnly: false,
    }, { headers: corsHeaders });
  } catch (err) {
    return failure(500, 'AI_ERROR', err instanceof Error && !(err instanceof TypeError) ? err.message : 'AI 服務暫時無法使用，請稍後再試。');
  }
});

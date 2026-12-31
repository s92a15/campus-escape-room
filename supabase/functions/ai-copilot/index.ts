// Supabase Edge Function: ai-copilot
// 統一抽象 LLMProviderAdapter（支援 Google Gemini API 與 OpenAI 相容端點），
// 並支援平台統一 Key + 配額管制與主持人自帶 Key（BYOK）。

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model || 'gemini-2.5-flash'}:generateContent?key=${apiKey}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}`);
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  },
};

const openAiCompatibleAdapter: LlmProviderAdapter = {
  async generate({ systemPrompt, userPrompt, model, apiKey, apiBaseUrl }) {
    const base = (apiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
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
    if (!res.ok) throw new Error(`OpenAI-compatible API HTTP ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content ?? '{}';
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
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const { action, systemPrompt, userPrompt, useReviewModel } = body;

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const { data: profile } = await admin
      .from('host_profiles')
      .select('is_approved, daily_ai_quota')
      .eq('id', userData.user.id)
      .single();

    if (!profile?.is_approved) {
      return new Response(JSON.stringify({ error: 'Host account not approved' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: settings } = await admin
      .from('host_ai_settings')
      .select('*')
      .eq('host_id', userData.user.id)
      .maybeSingle();

    const useByok = Boolean(settings?.use_byok && settings?.api_key_encrypted);
    let provider: 'gemini' | 'openai_compatible' = 'gemini';
    let apiKey = '';
    let apiBaseUrl = '';
    let model = '';

    if (useByok) {
      provider = settings.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini';
      apiKey = settings.api_key_encrypted;
      apiBaseUrl = settings.api_base_url || '';
      model = useReviewModel ? settings.review_model : settings.model;
    } else {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const { count } = await admin
        .from('ai_usage_logs')
        .select('id', { count: 'exact', head: true })
        .eq('host_id', userData.user.id)
        .eq('source', 'platform')
        .gte('created_at', startOfDay.toISOString());

      if ((count ?? 0) >= (profile.daily_ai_quota ?? 120)) {
        return new Response(
          JSON.stringify({ error: 'QUOTA_EXCEEDED', message: '今日平台 AI 配額已達上限，請切換為 BYOK 或複製提示詞使用。' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      provider = (Deno.env.get('PLATFORM_AI_PROVIDER') as 'gemini' | 'openai_compatible') || 'gemini';
      apiKey = Deno.env.get('PLATFORM_AI_API_KEY') ?? '';
      apiBaseUrl = Deno.env.get('PLATFORM_AI_BASE_URL') ?? '';
      model = useReviewModel
        ? Deno.env.get('PLATFORM_AI_REVIEW_MODEL') ?? 'gemini-2.5-pro'
        : Deno.env.get('PLATFORM_AI_MODEL') ?? 'gemini-2.5-flash';
    }

    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'NO_API_KEY', message: '尚未設定平台或個人 AI API Key，請使用複製提示詞模式。' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adapter = provider === 'openai_compatible' ? openAiCompatibleAdapter : geminiAdapter;
    const rawText = await adapter.generate({ systemPrompt, userPrompt, model, apiKey, apiBaseUrl });

    await admin.from('ai_usage_logs').insert({
      host_id: userData.user.id,
      source: useByok ? 'byok' : 'platform',
      provider,
      action_type: String(action || 'field_assist'),
      token_estimate: Math.ceil((String(userPrompt).length + rawText.length) / 3),
    });

    return new Response(rawText, {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Unknown error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

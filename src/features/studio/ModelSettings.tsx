import { useEffect, useRef, useState } from 'react';
import { ListRestart, Radio } from 'lucide-react';
import { endpoints, fetchModels, probeMessage, testModel } from '../../services/modelProbe';
import type { HostAiSettings } from '../../types/domain';

type Props = { settings: HostAiSettings; change: (next: HostAiSettings) => void };

export function ModelSettings({ settings, change }: Props) {
  const [models, setModels] = useState<string[]>([]);
  const [notice, setNotice] = useState({ kind: 'idle', text: '' });
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const busy = notice.kind === 'working';
  const preset = endpoints.find(item => item.url === settings.apiBaseUrl);
  const edit = (fields: Partial<HostAiSettings>, reset = false) => {
    current.current?.abort();
    setNotice({ kind: 'idle', text: '' });
    if (reset) setModels([]);
    change({ ...settings, ...fields });
  };
  async function probe(model?: string) {
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    setNotice({ kind: 'working', text: model ? '正在測試模型…' : '正在抓取模型…' });
    try {
      if (model) {
        await testModel(settings, model, request.signal);
        if (!request.signal.aborted) setNotice({ kind: 'ok', text: '連線成功，金鑰及所選模型可用。' });
      } else {
        const names = await fetchModels(settings, request.signal);
        if (request.signal.aborted) return;
        setModels(names);
        setNotice({ kind: 'ok', text: `取得 ${names.length} 個模型。選取後會自動測試。` });
      }
    } catch (error) {
      if (!request.signal.aborted) setNotice({ kind: 'error', text: probeMessage(error) });
    }
  }
  const switchBase = (apiBaseUrl: string) => edit({ apiBaseUrl, apiKey: '', model: '', reviewModel: '' }, true);
  return <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-3 min-w-0 text-sm">
    <label>供應商
      <select className="field-input" value={settings.provider === 'gemini' ? 'gemini' : preset?.url ?? 'custom'}
        onChange={event => {
          const value = event.target.value;
          edit({ provider: value === 'gemini' ? 'gemini' : 'openai_compatible', apiBaseUrl: value === 'custom' || value === 'gemini' ? '' : value,
            apiKey: '', model: '', reviewModel: '' }, true);
        }}>
        <option value="gemini">Gemini</option>
        {endpoints.map(item => <option value={item.url} key={item.name}>{item.name}</option>)}
        <option value="custom">其他 OpenAI 相容服務</option>
      </select>
    </label>
    {settings.provider === 'openai_compatible' && <label>API Base URL
      <input type="url" className="field-input font-mono-code" value={settings.apiBaseUrl} placeholder="https://…/v1" onChange={event => switchBase(event.target.value)} />
    </label>}
    <label>API 金鑰
      <input type="password" autoComplete="off" className="field-input font-mono-code" placeholder="填入您的金鑰" value={settings.apiKey} onChange={event => edit({ apiKey: event.target.value }, true)} />
    </label>
    <p className="text-xs text-[var(--ink-muted)]">金鑰只會送往你指定的服務進行測試。更換網址會清除金鑰。測試會使用少量額度。</p>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className="btn-outline" disabled={busy} onClick={() => probe()}><ListRestart size={16}/>抓取模型</button>
      <button type="button" className="btn-outline" disabled={busy || !settings.model.trim()} onClick={() => probe(settings.model.trim())}><Radio size={16}/>測試連線</button>
    </div>
    {!!models.length && <label>可選模型（套用至輔助及審查）
      <select className="field-input" value="" onChange={event => {
        const model = event.target.value;
        if (!model) return;
        edit({ model, reviewModel: model });
        void probe(model);
      }}>
        <option value="" disabled>從清單選擇模型</option>
        {models.map(model => <option key={model}>{model}</option>)}
      </select>
    </label>}
    {notice.text && <p role="status" className={notice.kind === 'error' ? 'text-[var(--danger)]' : 'text-[var(--success)]'}>{notice.text}</p>}
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label>欄位輔助模型<input className="field-input font-mono-code" value={settings.model} onChange={event => edit({ model: event.target.value })}/></label>
      <label>品質審查模型<input className="field-input font-mono-code" value={settings.reviewModel} onChange={event => edit({ reviewModel: event.target.value })}/></label>
    </div>
  </div>;
}

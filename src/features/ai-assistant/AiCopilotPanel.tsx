import { useState } from 'react';
import { CircleAlert, CircleCheck, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';
import type { PublishIssue } from '../../lib/blueprint';
import { backend } from '../../services/backend';
import { buildPropImagePrompt, printableLayers } from '../../lib/gameLogic';
import type {
  AiQaIssue,
  AiQaReport,
  AspectRatioOption,
  GameBlueprint,
  PropAsset,
  PropPlan,
  StageBlueprint,
} from '../../types/domain';
import { showError } from '../../lib/useAction';
import { CopyPrompt } from './CopyPrompt';

interface PropWorkshopProps {
  blueprint: GameBlueprint;
  stage: StageBlueprint;
  plan: PropPlan;
  onUpdateProps: (update: (props: PropAsset[]) => PropAsset[]) => void;
}

export function PropWorkshop({ blueprint, stage, plan, onUpdateProps }: PropWorkshopProps) {
  const [promptFormat, setPromptFormat] = useState<'natural' | 'tagged'>('natural');

  const stageProps = blueprint.props.filter((p) => p.stageId === stage.id);

  const handlePlanProps = async () => {
    const suggested = await backend.planStageProps(blueprint, stage, plan);
    onUpdateProps(props => [...props, ...suggested]);
  };

  const updateOneProp = (id: string, patch: Partial<PropAsset>) => {
    onUpdateProps(props =>
      props.map((p) => {
        if (p.id !== id || p.stageId !== stage.id) return p;
        const merged = { ...p, ...patch };
        const rebuilt = buildPropImagePrompt(merged, blueprint, promptFormat);
        return { ...merged, ...rebuilt };
      })
    );
  };

  return (
    <div className="flex flex-col gap-3 copilot-body">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">道具工坊（{stageProps.length}）</h3>
        <button type="button" className="btn-primary text-xs min-h-[36px] px-3" onClick={() => handlePlanProps().catch(showError)}>
          <Sparkles size={14} />
          AI 規劃新道具
        </button>
      </div>

      {stageProps.length === 0 ? (
        <div className="surface-muted p-4 text-sm text-[var(--ink-muted)] text-center">
          本關尚無道具
        </div>
      ) : (
        stageProps.map((prop) => {
          const { promptEn } = buildPropImagePrompt(prop, blueprint, promptFormat);
          const layers = printableLayers(prop);
          return (
            <details key={prop.id} className="prop-sheet">
              <summary className="cursor-pointer font-bold text-sm">
                  {prop.title}
                  <span className="block text-xs text-[var(--ink-muted)]">
                    {prop.usageType === 'PRINTABLE_POSTER'
                      ? '現場 A4 列印道具'
                      : prop.usageType === 'BADGE'
                      ? '關卡專屬徽章'
                      : '題目線上附圖'}
                    {' · '}
                    {prop.status === 'UPLOADED' ? '素材就緒' : '待上傳成品'}
                  </span>
              </summary>
              <div className="flex flex-col gap-3 mt-3">

              <div className="flex flex-col gap-1">
                <span className="text-xs text-[var(--ink-muted)]">防中文亂碼生圖模式</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateOneProp(prop.id, { textOverlayMode: 'NO_TEXT' })}
                    className={`min-h-[34px] text-xs rounded-[var(--radius-sm)] border cursor-pointer ${
                      prop.textOverlayMode === 'NO_TEXT'
                        ? 'bg-[var(--secondary)] text-[var(--secondary-ink)] border-[var(--secondary)] font-semibold'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    純視覺線索無字
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOneProp(prop.id, { textOverlayMode: 'BLANK_ZONE_OVERLAY' })}
                    className={`min-h-[34px] text-xs rounded-[var(--radius-sm)] border cursor-pointer ${
                      prop.textOverlayMode === 'BLANK_ZONE_OVERLAY'
                        ? 'bg-[var(--secondary)] text-[var(--secondary-ink)] border-[var(--secondary)] font-semibold'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    留白底圖＋疊字
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {(['3:4', '4:3', '1:1', '16:9'] as AspectRatioOption[]).map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => updateOneProp(prop.id, { aspectRatio: ar })}
                    className={`px-2.5 py-1 text-xs rounded-[var(--radius-sm)] border cursor-pointer ${
                      prop.aspectRatio === ar
                        ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    {ar}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="prompt-format text-xs text-[var(--ink-muted)]">
                  <span>提示詞格式</span>
                  <div className="paired-actions">
                    <button
                      type="button"
                      className={`cursor-pointer ${promptFormat === 'natural' ? 'font-bold text-[var(--primary)]' : ''}`}
                      onClick={() => setPromptFormat('natural')}
                    >
                      通用自然語言
                    </button>
                    <button
                      type="button"
                      className={`cursor-pointer ${promptFormat === 'tagged' ? 'font-bold text-[var(--primary)]' : ''}`}
                      onClick={() => setPromptFormat('tagged')}
                    >
                      參數標籤
                    </button>
                  </div>
                </div>
                <CopyPrompt label="生圖提示詞" text={promptEn}/>
                {layers && <div className="question-prompts">
                  <CopyPrompt label="工坊底圖提示詞" text={layers.base}/>
                  <CopyPrompt label="工坊干擾層提示詞" text={layers.distractors}/>
                </div>}
              </div>

              <div className="text-xs text-[var(--ink-muted)] bg-[var(--surface-muted)] p-2.5 rounded-[var(--radius-sm)]">
                <p className="font-semibold text-[var(--ink)] mb-1">{layers ? '製作說明' : '中文對照'}</p>
                <p className="whitespace-pre-line">{prop.promptZh}</p>
                {layers && <p>{prop.printNote}</p>}
              </div>

              </div>
            </details>
          );
        })
      )}
    </div>
  );
}

interface AiCopilotPanelProps {
  blueprint: GameBlueprint;
  preflight: PublishIssue[];
  onJump: (issue: PublishIssue | AiQaIssue) => void;
  onPublish: () => void;
  qaError: string;
  qaReport: AiQaReport | null;
  qaLoading: boolean;
  onRunQa: () => void;
}

export function AiCopilotPanel({
  blueprint, preflight, onJump, onPublish, qaError, qaReport, qaLoading, onRunQa,
}: AiCopilotPanelProps) {
  const warnings = qaReport?.issues.filter(issue => issue.severity === 'warning') ?? [];
  const counts = (required: number, suggested: number) => [
    required && `必改 ${required} 項`, suggested && `建議 ${suggested} 項`,
  ].filter(Boolean).join(' · ') || '完成';

  return (
    <aside className="copilot-body flex flex-col gap-3" aria-label="AI 助手">
      <button type="button" className="btn-primary text-sm" disabled={qaLoading} onClick={onRunQa}>
        <ShieldCheck size={16} />
        {qaLoading ? '正在檢查…' : '執行全劇本完整度檢查'}
      </button>
      <strong role="status">全劇本 · {counts(preflight.length, warnings.length)}</strong>
      <div className="qa-list">
        {[null, ...blueprint.stages].map(item => {
          const missing = preflight.filter(issue => issue.stage?.id === item?.id);
          const suggestions = warnings.filter(issue => issue.stageId === (item?.id ?? null));
          const Status = missing.length ? CircleAlert : suggestions.length ? TriangleAlert : CircleCheck;
          return <div className="qa-row" key={item?.id ?? 'script'}>
            <strong><Status size={17} aria-hidden="true" />{item ? `第 ${item.orderIndex + 1} 關` : '劇本設定'} · {counts(missing.length, suggestions.length)}</strong>
            <div className="flex flex-wrap gap-x-1">
              {missing.map(issue => <button type="button" key={issue.message} aria-label={issue.message} title={issue.message}
                onClick={() => onJump(issue)}>{issue.field}</button>)}
              {suggestions.map(issue => <button type="button" key={issue.id} title={issue.detail}
                aria-label={`${item ? `第 ${item.orderIndex + 1} 關` : '劇本'} · ${issue.title}`} onClick={() => onJump(issue)}>
                {issue.category === 'hints' ? '補提示' : issue.category === 'preflight' ? '道具' : issue.category === 'pacing' ? '限時' : issue.title}
              </button>)}
            </div>
          </div>;
        })}
      </div>
      {!preflight.length && <button type="button" className="btn-outline" onClick={onPublish}>回劇本庫發布</button>}
      {qaError && <p role="alert">{qaError}</p>}
      {qaReport && <p className="text-sm text-[var(--ink-muted)]">預估 {qaReport.estimatedMinutes} 分鐘，不含移動與排隊。</p>}
    </aside>
  );
}

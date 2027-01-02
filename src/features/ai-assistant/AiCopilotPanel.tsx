import { CircleAlert, CircleCheck, Plus, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { PublishIssue } from '../../lib/blueprint';
import { buildPropImagePrompt } from '../../lib/gameLogic';
import { printableProp } from '../../services/questionProps';
import type {
  AiQaIssue,
  AiQaReport,
  GameBlueprint,
  PropAsset,
  StageBlueprint,
} from '../../types/domain';
import { CopyPrompt } from './CopyPrompt';

interface PropWorkshopProps {
  blueprint: GameBlueprint;
  stage: StageBlueprint;
  prompt: string;
  preview: boolean;
  onPrompt: (prompt: string) => void;
  onUpdateProps: (update: (props: PropAsset[]) => PropAsset[]) => void;
}

export function PropWorkshop({ blueprint, stage, prompt, preview, onPrompt, onUpdateProps }: PropWorkshopProps) {
  const stageProps = blueprint.props.filter(prop => prop.stageId === stage.id);

  function addPoster() {
    const poster = printableProp(blueprint, stage, prompt);
    onUpdateProps(props => [...props, poster]);
  }

  function updateOneProp(id: string, patch: Partial<PropAsset>) {
    onUpdateProps(props => props.map(prop => prop.id === id && prop.stageId === stage.id ? { ...prop, ...patch } : prop));
  }

  return (
    <div className="flex flex-col gap-3 copilot-body">
      {stageProps.some(prop => prop.isDesign) && <>
        <p className="question-note">{preview && '目前顯示本機範本。'}複製整段提示詞貼給生圖 AI，產出一張完整附件。核對線索與數量後，在下方上傳成品。</p>
        <CopyPrompt label="道具附件提示詞" text={prompt} onChange={onPrompt}/>
      </>}
      <div className="question-row">
        <strong>本關道具（{stageProps.length}）</strong>
        <button type="button" className="question-action" onClick={addPoster}>
          <Plus size={16} aria-hidden="true"/>新增列印道具
        </button>
      </div>

      {stageProps.length === 0 ? (
        <div className="surface-muted p-4 text-sm text-[var(--ink-muted)] text-center">
          本關尚無道具
        </div>
      ) : (
        stageProps.map(prop => (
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

              {!prop.isDesign && <label>道具提示詞 · {prop.title}
                <textarea className="field-input" rows={4} value={prop.promptZh}
                  onChange={event => updateOneProp(prop.id, { promptZh: event.target.value })}/>
                {prop.promptEn && <textarea className="field-input" rows={3} aria-label={`英文提示詞 · ${prop.title}`} value={prop.promptEn}
                  onChange={event => updateOneProp(prop.id, { promptEn: event.target.value })}/>}
              </label>}

              <div className="flex flex-col gap-1">
                <span className="text-xs text-[var(--ink-muted)]">文字顯示方式</span>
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
                    依提示詞製圖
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
                {(['3:4', '4:3', '1:1', '16:9'] as const).map((ar) => (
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

              {prop.printNote && <p className="question-note">{prop.printNote}</p>}
              {prop.usageType === 'PRINTABLE_POSTER' && !prop.promptEn && prop.promptZh && buildPropImagePrompt(prop) !== prompt &&
                <button type="button" className="question-action self-start" onClick={() => onPrompt(buildPropImagePrompt(prop))}>
                  載入這份道具的提示詞
                </button>}
              </div>
            </details>
        ))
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

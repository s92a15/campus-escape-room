import { useState } from 'react';
import { Check, CircleAlert, CircleCheck, ClipboardCopy, ShieldCheck, Sparkles, TriangleAlert, Upload, Wand2 } from 'lucide-react';
import type { PublishIssue } from '../../lib/blueprint';
import { backend } from '../../services/backend';
import { buildPropImagePrompt } from '../../lib/gameLogic';
import type {
  AiFieldAssistResult,
  AiQaIssue,
  AiQaReport,
  AspectRatioOption,
  GameBlueprint,
  PropAsset,
  StageBlueprint,
} from '../../types/domain';
import { showError } from '../../lib/useAction';

interface AiCopilotPanelProps {
  blueprint: GameBlueprint;
  stage: StageBlueprint;
  activeTab: 'assist' | 'props' | 'qa';
  onTabChange: (tab: 'assist' | 'props' | 'qa') => void;
  assistResult: AiFieldAssistResult | null;
  assistLoading: boolean;
  assistError: string;
  onAssist: (field: 'routeRiddle' | 'questionContent' | 'puzzleHints' | 'acceptedAnswers') => void;
  preflight: PublishIssue[];
  onJump: (issue: PublishIssue | AiQaIssue) => void;
  onPublish: () => void;
  onRetry: () => void;
  qaError: string;
  onApplyText: (text: string) => void;
  onApplyHints: (hints: NonNullable<AiFieldAssistResult['hintsDraft']>) => void;
  onApplyAnswers: (answers: string[]) => void;
  onUpdateProps: (update: (props: PropAsset[]) => PropAsset[]) => void;
  qaReport: AiQaReport | null;
  qaLoading: boolean;
  onRunQa: () => void;
}

export function AiCopilotPanel({
  blueprint,
  stage,
  activeTab,
  onTabChange,
  assistResult,
  assistLoading,
  assistError,
  onAssist,
  preflight,
  onJump,
  onPublish,
  onRetry,
  qaError,
  onApplyText,
  onApplyHints,
  onApplyAnswers,
  onUpdateProps,
  qaReport,
  qaLoading,
  onRunQa,
}: AiCopilotPanelProps) {
  const [promptFormat, setPromptFormat] = useState<'natural' | 'tagged'>('natural');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const stageProps = blueprint.props.filter((p) => p.stageId === stage.id);
  const hints = assistResult?.hintsDraft;
  const warnings = qaReport?.issues.filter(issue => issue.severity === 'warning') ?? [];
  const counts = (required: number, suggested: number) => [
    required && `必改 ${required} 項`, suggested && `建議 ${suggested} 項`,
  ].filter(Boolean).join(' · ') || '完成';

  const handlePlanProps = async () => {
    const suggested = await backend.planStageProps(blueprint, stage);
    onUpdateProps(props => [...props, ...suggested]);
  };

  const updateOneProp = (id: string, patch: Partial<PropAsset>) => {
    onUpdateProps(props =>
      props.map((p) => {
        if (p.id !== id) return p;
        const merged = { ...p, ...patch };
        const rebuilt = buildPropImagePrompt(merged, blueprint, promptFormat);
        return { ...merged, ...rebuilt };
      })
    );
  };

  const handleCopyPrompt = async (prop: PropAsset) => {
    const { promptEn } = buildPropImagePrompt(prop, blueprint, promptFormat);
    await navigator.clipboard.writeText(promptEn);
    setCopiedId(prop.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleUploadPropImage = async (propId: string, file: File) => {
    const url = await backend.uploadMediaFile(file, 'props');
    updateOneProp(propId, { fileUrl: url, status: 'UPLOADED' });
  };

  return (
    <aside className="copilot" aria-label="AI 助手">
      <div className="copilot-tabs" role="group" aria-label="AI 工具">
        {[
          { id: 'assist' as const, label: '欄位助手', icon: Sparkles },
          { id: 'props' as const, label: '道具工坊', icon: Wand2 },
          { id: 'qa' as const, label: '完整度檢查', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => onTabChange(tab.id)}
              className={`min-h-[48px] px-2 flex items-center justify-center gap-1.5 text-sm font-medium border-b-2 cursor-pointer ${
                active
                  ? 'border-[var(--primary)] text-[var(--primary)] font-bold'
                  : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'qa' && preflight.length > 0
                ? <span className="qa-count" aria-label={`必改 ${preflight.length} 項`}>{preflight.length}</span>
                : <Icon size={15} />}
            </button>
          );
        })}
      </div>

      <div className="copilot-body">
        {activeTab === 'assist' && (
          <div className="flex flex-col gap-3">
            {!assistLoading && !assistError && !assistResult && <div className="grid grid-cols-2 gap-2">
              <p className="col-span-2">選擇欄位產生草稿，確認後再套用。</p>
              <button type="button" className="btn-outline" onClick={() => onAssist('routeRiddle')}>產生地點謎語</button>
              <button type="button" className="btn-outline" onClick={() => onAssist('questionContent')}>產生題目</button>
              <button type="button" className="btn-outline" onClick={() => onAssist('puzzleHints')}>產生提示</button>
              {stage.questionType === 'PASSWORD' && <button type="button" className="btn-outline" onClick={() => onAssist('acceptedAnswers')}>補全答案</button>}
            </div>}
            {assistLoading && <p className="text-sm font-medium text-[var(--primary)]">AI 生成草稿中...</p>}
            {assistError && <div role="alert" className="grid gap-2 text-sm">
              <strong>未能產生建議：{assistError}</strong>
              <button className="btn-outline" onClick={onRetry}>重試 AI 輔助</button>
            </div>}
            {assistResult && (
              <div className="flex flex-col gap-3">
                <span className="text-xs text-[var(--ink-muted)]">{assistResult.providerLabel}</span>
                {hints ? <ol aria-label="即將加入的解題提示" className="grid gap-3">
                  {hints.map((hint, index) => (
                    <li key={index} className="grid gap-1 border-b border-[var(--border)] pb-3">
                      <strong>{hint.title || `提示 ${stage.puzzleHints.length + index + 1}`}</strong>
                      <p className="whitespace-pre-wrap">{hint.content}</p>
                      <p className="text-sm text-[var(--ink-muted)] tabular-nums">抵達後等待 {hint.unlockDelaySec} 秒 · 開啟扣 {hint.penaltyPoints} 分</p>
                    </li>
                  ))}
                </ol> : assistResult.suggestions.map((text, idx) => (
                  <div key={idx} className="surface-muted p-3 flex flex-col gap-2 border border-[var(--border)]">
                    <p className="text-sm whitespace-pre-wrap">{text}</p>
                    <div className="flex gap-2 justify-end">
                      {!assistResult.answersDraft && (
                        <button type="button" className="btn-primary text-xs min-h-[34px] px-3" onClick={() => onApplyText(text)}>
                          套用此版本
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {assistResult.answersDraft && (
                  <button
                    type="button"
                    className="btn-primary text-sm"
                    onClick={() => onApplyAnswers(assistResult.answersDraft!)}
                  >
                    一鍵補進可接受答案
                  </button>
                )}
                {hints && (
                  <button
                    type="button"
                    className="btn-primary text-sm"
                    onClick={() => onApplyHints(hints)}
                  >
                    加入提示，保留手寫內容
                  </button>
                )}
                <button
                  type="button"
                  className="btn-outline text-sm"
                  onClick={() => navigator.clipboard.writeText(assistResult.fallbackPrompt)}
                >
                  <ClipboardCopy size={15} />
                  複製完整提示詞
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'props' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">本關道具卡（{stageProps.length}）</span>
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
                return (
                  <div key={prop.id} className="prop-sheet flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm">{prop.title}</p>
                        <p className="text-xs text-[var(--ink-muted)]">
                          {prop.usageType === 'PRINTABLE_POSTER'
                            ? '現場 A4 列印張貼'
                            : prop.usageType === 'BADGE'
                            ? '關卡專屬徽章'
                            : '題目線上附圖'}
                          {' · '}
                          {prop.status === 'UPLOADED' ? '素材就緒' : '待上傳成品'}
                        </p>
                      </div>
                    </div>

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
                        <span>英文生圖提示詞</span>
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
                      <pre className="text-xs font-mono-code whitespace-pre-wrap break-words bg-[var(--surface-muted)] p-2.5 rounded-[var(--radius-sm)] border border-[var(--border)]">
                        {promptEn}
                      </pre>
                      <button type="button" className="btn-primary text-sm min-h-[40px]" onClick={() => handleCopyPrompt(prop)}>
                        {copiedId === prop.id ? <Check size={16} /> : <ClipboardCopy size={16} />}
                        {copiedId === prop.id ? '已複製提示詞！' : '複製生圖提示詞'}
                      </button>
                    </div>

                    <div className="text-xs text-[var(--ink-muted)] bg-[var(--surface-muted)] p-2.5 rounded-[var(--radius-sm)]">
                      <p className="font-semibold text-[var(--ink)] mb-1">中文對照</p>
                      <p>{prop.promptZh}</p>
                    </div>

                    <label className="flex flex-col items-center justify-center gap-1 border-2 border-dashed border-[var(--border-strong)] rounded-[var(--radius-sm)] p-3 text-center cursor-pointer hover:bg-[var(--surface-muted)]">
                      <Upload size={18} className="text-[var(--ink-muted)]" />
                      <span className="text-xs font-medium">
                        {prop.fileUrl ? '更換成品圖片' : '上傳成品圖片'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadPropImage(prop.id, f).catch(showError);
                        }}
                      />
                    </label>
                    {prop.fileUrl && (
                      <img src={prop.fileUrl} alt={prop.title} className="w-full max-h-[160px] object-contain rounded-[var(--radius-sm)] border border-[var(--border)]" />
                    )}
                  </div>
                );
              })
            )}

          </div>
        )}

        {activeTab === 'qa' && (
          <div className="flex flex-col gap-3">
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
          </div>
        )}
      </div>
    </aside>
  );
}

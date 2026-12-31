import { useState } from 'react';
import { Check, ClipboardCopy, ShieldCheck, Sparkles, Upload, Wand2 } from 'lucide-react';
import { backend } from '../../services/backend';
import { buildPropImagePrompt } from '../../lib/gameLogic';
import type {
  AiFieldAssistResult,
  AiQaReport,
  AspectRatioOption,
  GameBlueprint,
  PropAsset,
  StageBlueprint,
} from '../../types/domain';
import { SwitchControl } from '../../components/ui/SwitchControl';
import { showError } from '../../lib/useAction';

interface AiCopilotPanelProps {
  blueprint: GameBlueprint;
  stage: StageBlueprint;
  activeTab: 'assist' | 'props' | 'qa';
  onTabChange: (tab: 'assist' | 'props' | 'qa') => void;
  assistResult: AiFieldAssistResult | null;
  assistLoading: boolean;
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
  const [directImageToggle, setDirectImageToggle] = useState(false);

  const stageProps = blueprint.props.filter((p) => p.stageId === stage.id);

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
    <aside className="flex flex-col h-full border-l border-[var(--border)] bg-[var(--surface)]">
      <div className="grid grid-cols-3 border-b border-[var(--border)]">
        {[
          { id: 'assist' as const, label: '欄位助手', icon: Sparkles },
          { id: 'props' as const, label: '道具 Prompt', icon: Wand2 },
          { id: 'qa' as const, label: '品質審查', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`min-h-[48px] px-2 flex items-center justify-center gap-1.5 text-sm font-medium border-b-2 cursor-pointer ${
                active
                  ? 'border-[var(--primary)] text-[var(--primary)] font-bold'
                  : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <Icon size={15} />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {activeTab === 'assist' && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-[var(--ink-muted)]">
              點擊中央任何欄位旁的「AI 輔助」按鈕，系統會自動帶入全劇本背景與風格，產生候選草稿供預覽套用（不會直接覆蓋原文）。
            </p>
            {assistLoading && <p className="text-sm font-medium text-[var(--primary)]">AI 生成草稿中...</p>}
            {assistResult && (
              <div className="flex flex-col gap-3">
                <span className="text-xs text-[var(--ink-muted)]">{assistResult.providerLabel}</span>
                {assistResult.suggestions.map((text, idx) => (
                  <div key={idx} className="surface-muted p-3 flex flex-col gap-2 border border-[var(--border)]">
                    <p className="text-sm whitespace-pre-wrap">{text}</p>
                    <div className="flex gap-2 justify-end">
                      {!assistResult.hintsDraft && !assistResult.answersDraft && (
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
                {assistResult.hintsDraft && (
                  <button
                    type="button"
                    className="btn-primary text-sm"
                    onClick={() => onApplyHints(assistResult.hintsDraft!)}
                  >
                    套用三段漸進提示
                  </button>
                )}
                <button
                  type="button"
                  className="btn-outline text-sm"
                  onClick={() => navigator.clipboard.writeText(assistResult.fallbackPrompt)}
                >
                  <ClipboardCopy size={15} />
                  複製完整提示詞去外部 AI 使用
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
                本關尚未建立實體海報或線索圖。點上方按鈕由 AI 自動規劃並產出生圖 Prompt。
              </div>
            ) : (
              stageProps.map((prop) => {
                const { promptEn } = buildPropImagePrompt(prop, blueprint, promptFormat);
                return (
                  <div key={prop.id} className="surface-panel p-3.5 flex flex-col gap-3">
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

                    <div className="flex items-center gap-1.5 flex-wrap">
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
                      <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                        <span>英文生圖提示詞</span>
                        <div className="flex gap-2">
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
                        {prop.fileUrl ? '重新上傳成品圖片' : '拖拉或點選上傳外部生圖成品'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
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

            <div className="border-t border-[var(--border)] pt-3">
              <SwitchControl
                checked={directImageToggle}
                onChange={setDirectImageToggle}
                label="直連生圖 API（預留擴充開關）"
              />
              {directImageToggle && (
                <p className="text-xs text-[var(--ink-muted)] mt-1">
                  架構已預留 `ImageProviderAdapter` 介面，待後端接通生圖金鑰即可原地產圖入庫。
                </p>
              )}
            </div>
          </div>
        )}

        {activeTab === 'qa' && (
          <div className="flex flex-col gap-3">
            <button type="button" className="btn-primary text-sm" disabled={qaLoading} onClick={onRunQa}>
              <ShieldCheck size={16} />
              {qaLoading ? '模擬試玩審查中...' : '執行 AI 全劇本品質審查'}
            </button>
            {qaReport && (
              <>
                <div className="surface-muted p-3 text-sm border border-[var(--border)]">
                  <p className="font-bold">{qaReport.summary}</p>
                  <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                    預估總時長約 {qaReport.estimatedMinutes} 分鐘 · {qaReport.providerLabel}
                  </p>
                </div>
                {qaReport.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`p-3 rounded-[var(--radius-sm)] border text-sm ${
                      issue.severity === 'error'
                        ? 'bg-[var(--danger-bg)] border-[var(--danger)]'
                        : issue.severity === 'warning'
                        ? 'bg-[var(--warning-bg)] border-[var(--warning)]'
                        : 'bg-[var(--success-bg)] border-[var(--success)]'
                    }`}
                  >
                    <p className="font-bold">
                      [{issue.severity === 'error' ? '必改' : issue.severity === 'warning' ? '建議' : '通過'}] {issue.stageTitle} · {issue.title}
                    </p>
                    <p className="text-xs mt-1">{issue.detail}</p>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Link2, Plus, Printer, Save, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react';
import { backend } from '../../services/backend';
import { errorMessage, showError, useAction } from '../../lib/useAction';
import { applyTheme, THEME_LIST, THEMES } from '../../themes/themes';
import { computeAnswerSlotCount, generateArrivalToken, generateId } from '../../lib/gameLogic';
import type {
  AiFieldAssistRequest,
  AiFieldAssistResult,
  AiQaReport,
  ArrivalMode,
  GameBlueprint,
  MediaAttachment,
  QuestionType,
  StageBlueprint,
  ThemeId,
} from '../../types/domain';
import { SwitchControl } from '../../components/ui/SwitchControl';

const AiCopilotPanel = lazy(() => import('../ai-assistant/AiCopilotPanel').then(module => ({ default: module.AiCopilotPanel })));

export function reconcileSave(current: GameBlueprint | null, submitted: GameBlueprint, saved: GameBlueprint) {
  if (!current || current.id !== submitted.id || current.updatedAt !== submitted.updatedAt) return current;
  return current === submitted ? saved : { ...current, updatedAt: saved.updatedAt };
}

export function BlueprintEditorPage() {
  const { blueprintId } = useParams();
  const navigate = useNavigate();
  const [bp, setBp] = useState<GameBlueprint | null>(null);
  const [selectedStageId, setSelectedStageId] = useState<string>('');
  const [newAnswerText, setNewAnswerText] = useState('');
  const [newChoiceText, setNewChoiceText] = useState('');
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [error, setError] = useState('');
  const [lastSaved, setLastSaved] = useState<GameBlueprint | null>(null);
  const { pending: saving, run: save } = useAction(failure => setError(errorMessage(failure)));

  const [aiTab, setAiTab] = useState<'assist' | 'props' | 'qa'>('props');
  const [assistResult, setAssistResult] = useState<AiFieldAssistResult | null>(null);
  const [assistField, setAssistField] = useState<AiFieldAssistRequest['field'] | null>(null);
  const [assistLoading, setAssistLoading] = useState(false);
  const [qaReport, setQaReport] = useState<AiQaReport | null>(null);
  const [qaLoading, setQaLoading] = useState(false);

  useEffect(() => {
    if (!blueprintId) return;
    let active = true;
    setBp(null);
    setError('');
    backend.getBlueprint(blueprintId).then((loaded) => {
      if (!active) return;
      if (!loaded) {
        navigate('/host/dashboard');
        return;
      }
      setBp(loaded);
      applyTheme(loaded.themeId);
      if (loaded.stages[0]) setSelectedStageId(loaded.stages[0].id);
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [blueprintId, navigate]);

  if (!bp) {
    return <div className="min-h-dvh flex items-center justify-center text-[var(--ink-muted)]">{error || '載入劇本中...'}</div>;
  }

  const activeStage = bp.stages.find((s) => s.id === selectedStageId) ?? bp.stages[0];
  const slotInfo = activeStage ? computeAnswerSlotCount(activeStage.acceptedAnswers, activeStage.answerSlotCountOverride) : null;

  const updateStage = (patch: Partial<StageBlueprint>) => {
    if (!activeStage) return;
    setBp({
      ...bp,
      stages: bp.stages.map((s) => (s.id === activeStage.id ? { ...s, ...patch } : s)),
    });
  };

  const handleSave = () => save(async () => {
    setError('');
    setLastSaved(null);
    const saved = await backend.saveBlueprint(bp);
    setBp(current => reconcileSave(current, bp, saved));
    setLastSaved(saved);
  });

  const handleThemeChange = (themeId: ThemeId) => {
    applyTheme(themeId);
    setBp({ ...bp, themeId, styleAnchor: THEMES[themeId].styleAnchor });
  };

  const triggerFieldAssist = async (field: AiFieldAssistRequest['field']) => {
    setAiTab('assist');
    setAssistField(field);
    setAssistLoading(true);
    setAssistResult(null);
    await backend.runFieldAssist({ field, blueprint: bp, stage: activeStage })
      .then(setAssistResult).catch(showError).finally(() => setAssistLoading(false));
  };

  const handleRunQa = async () => {
    setAiTab('qa');
    setQaLoading(true);
    setQaReport(null);
    await backend.runBlueprintQa(bp).then(setQaReport).catch(showError).finally(() => setQaLoading(false));
  };

  const handleAddStage = () => {
    const newStage: StageBlueprint = {
      id: generateId('st'),
      blueprintId: bp.id,
      orderIndex: bp.stages.length,
      isFinalStage: false,
      title: `新關卡 ${bp.stages.length + 1}`,
      locationNote: '',
      badgeConfig: { label: '探索徽章', iconName: 'Star', color: THEMES[bp.themeId].previewPrimary },
      routeRiddle: '',
      routeHints: [],
      arrivalMode: 'QR_CODE',
      arrivalToken: generateArrivalToken(),
      arrivalCode: '',
      arrivalInputMode: 'BOXED',
      questionContent: '',
      mediaAttachments: [],
      questionType: 'PASSWORD',
      choices: [],
      acceptedAnswers: [],
      matchOptions: { ignoreCase: true, ignoreWhitespace: true, normalizeFullWidth: true, ignorePunctuation: true },
      answerInputMode: 'BOXED',
      answerSlotCountOverride: null,
      puzzleHints: [],
      baseScore: bp.scoringConfig.defaultBaseScore,
      firstBloodBonus: bp.scoringConfig.defaultFirstBloodBonus,
      explanation: '',
      storyFragment: '',
    };
    setBp({ ...bp, stages: [...bp.stages, newStage] });
    setSelectedStageId(newStage.id);
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]">
        {error && <p role="alert" className="p-3 text-[var(--danger)]">儲存失敗：{error}</p>}
        <div className="px-4 h-16 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <button type="button" className="btn-outline min-h-[38px] px-2.5" onClick={() => navigate('/host/dashboard')}>
              <ArrowLeft size={16} />
            </button>
            <input
              type="text"
              aria-label="劇本標題"
              className="font-display font-bold text-base sm:text-lg bg-transparent border-b border-transparent focus:border-[var(--primary)] px-1 min-w-[140px]"
              value={bp.title}
              onChange={(e) => setBp({ ...bp, title: e.target.value })}
            />
            {lastSaved?.id === bp.id && <span role="status" className="text-xs font-medium">{lastSaved === bp ? '已儲存' : '尚有未儲存的變更'}</span>}
          </div>

          <div className="hidden xl:flex items-center gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)]">
            {THEME_LIST.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleThemeChange(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                  bp.themeId === t.id
                    ? 'bg-[var(--primary)] text-[var(--primary-ink)] font-bold'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button type="button" className="btn-outline text-sm min-h-[38px]" onClick={handleRunQa}>
              <ShieldCheck size={15} />
              <span className="hidden sm:inline">AI 品質審查</span>
            </button>
            <button type="button" className="btn-outline text-sm min-h-[38px]" onClick={() => navigate(`/host/print/${bp.id}`)}>
              <Printer size={15} />
              <span className="hidden sm:inline">A4 列印包</span>
            </button>
            <button type="button" className="btn-primary text-sm min-h-[38px]" disabled={saving} onClick={handleSave}>
              <Save size={15} />
              {saving ? '儲存中' : '儲存劇本'}
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)_360px]">
        {/* 左欄：關卡清單 */}
        <aside className="border-r border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between px-1 mb-1">
            <h2 className="text-sm font-bold">關卡清單（共 {bp.stages.length} 關）</h2>
          </div>
          <div className="flex flex-col gap-1.5">
            {bp.stages.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedStageId(s.id)}
                className={`px-3 py-2.5 rounded-[var(--radius-sm)] text-left text-sm border cursor-pointer ${
                  s.id === activeStage?.id
                    ? 'bg-[var(--warning-bg)] border-[var(--primary)] font-bold'
                    : 'bg-[var(--surface)] border-transparent hover:bg-[var(--surface-muted)]'
                }`}
              >
                <span className="text-xs text-[var(--ink-muted)] block">
                  {s.isFinalStage ? '最終壓軸關' : `第 ${idx + 1} 關`}
                </span>
                <span className="truncate block">{s.title}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn-outline text-sm mt-2" onClick={handleAddStage}>
            <Plus size={16} />
            新增關卡
          </button>

          <div className="xl:hidden mt-4 pt-4 border-t border-[var(--border)]">
            <label className="text-xs text-[var(--ink-muted)] block mb-1.5">主題皮膚</label>
            <select
              className="field-input text-sm"
              value={bp.themeId}
              onChange={(e) => handleThemeChange(e.target.value as ThemeId)}
            >
              {THEME_LIST.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </aside>

        {/* 中欄：關卡表單編輯 */}
        <main className="p-5 sm:p-6 overflow-y-auto flex flex-col gap-6">
          {activeStage && (
            <>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
                <div className="flex-1 min-w-0">
                  <label className="text-xs text-[var(--ink-muted)]">目前編輯關卡名稱</label>
                  <input
                    type="text"
                    className="field-input font-bold text-lg mt-1"
                    value={activeStage.title}
                    onChange={(e) => updateStage({ title: e.target.value })}
                  />
                </div>
                {bp.stages.length > 1 && (
                  <button
                    type="button"
                    aria-label="刪除本關"
                    className="btn-outline text-[var(--danger)] mt-5"
                    onClick={() => {
                      const next = bp.stages.filter((s) => s.id !== activeStage.id);
                      setBp({ ...bp, stages: next, props: bp.props.filter(prop => prop.stageId !== activeStage.id) });
                      setSelectedStageId(next[0]?.id ?? '');
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-semibold">張貼地點備註（僅主持人與列印包可見）</label>
                <input
                  type="text"
                  className="field-input"
                  value={activeStage.locationNote}
                  placeholder="例如：舊圖書館二樓西側紅磚迴廊公告欄"
                  onChange={(e) => updateStage({ locationNote: e.target.value })}
                />
              </div>

              <div className="surface-muted p-3.5 rounded-[var(--radius-sm)] border border-[var(--border)] flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-[var(--ink-muted)]">過關徽章稱號</label>
                    <input
                      type="text"
                      className="field-input min-h-[38px] text-sm"
                      value={activeStage.badgeConfig.label}
                      onChange={(e) =>
                        updateStage({ badgeConfig: { ...activeStage.badgeConfig, label: e.target.value } })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-[var(--ink-muted)]">基礎得分</label>
                    <input
                      type="number"
                      min={0}
                      className="field-input min-h-[38px] text-sm tabular-nums"
                      value={activeStage.baseScore}
                      onChange={(e) => updateStage({ baseScore: Number(e.target.value) || 0 })}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-[var(--ink-muted)]">首殺加分</label>
                    <input
                      type="number"
                      min={0}
                      className="field-input min-h-[38px] text-sm tabular-nums"
                      value={activeStage.firstBloodBonus}
                      onChange={(e) => updateStage({ firstBloodBonus: Number(e.target.value) || 0 })}
                    />
                  </div>
                </div>
                <SwitchControl
                  checked={activeStage.isFinalStage}
                  onChange={(checked) => updateStage({ isFinalStage: checked })}
                  label="設為最終壓軸關（需集滿其他所有一般關卡徽章才解鎖）"
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-semibold">前往目的地謎語</label>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('routeRiddle')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 輔助
                  </button>
                </div>
                <textarea
                  rows={3}
                  className="field-input"
                  value={activeStage.routeRiddle}
                  onChange={(e) => updateStage({ routeRiddle: e.target.value })}
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">到達驗證方式</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'QR_CODE', label: '掃描現場 QR' },
                      { id: 'LOCATION_CODE', label: '輸入地點暗號' },
                      { id: 'SELF_CONFIRM', label: '點擊已到達' },
                    ] as { id: ArrivalMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateStage({ arrivalMode: mode.id })}
                      className={`min-h-[42px] px-3 text-sm rounded-[var(--radius-sm)] border cursor-pointer ${
                        activeStage.arrivalMode === mode.id
                          ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)] font-bold'
                          : 'bg-[var(--surface)] border-[var(--border-strong)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                {activeStage.arrivalMode === 'LOCATION_CODE' && (
                  <div className="flex gap-2 items-center mt-1">
                    <input
                      type="text"
                      className="field-input font-mono-code"
                      placeholder="輸入現場實體暗號，例如 LEAF"
                      value={activeStage.arrivalCode}
                      onChange={(e) => updateStage({ arrivalCode: e.target.value })}
                    />
                    <button type="button" className="btn-outline text-xs shrink-0" onClick={() => triggerFieldAssist('locationCode')}>
                      AI 建議
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-semibold">解謎題目內容</label>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('questionContent')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 輔助
                  </button>
                </div>
                <textarea
                  rows={4}
                  className="field-input"
                  value={activeStage.questionContent}
                  onChange={(e) => updateStage({ questionContent: e.target.value })}
                />
                <div className="surface-muted p-3 rounded-[var(--radius-sm)] border border-[var(--border)] flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink-muted)]">
                      圖片／音檔／PDF／外部連結附件（{activeStage.mediaAttachments.length}）
                    </span>
                    <label className="btn-outline text-xs min-h-[34px] px-2.5 cursor-pointer">
                      <Upload size={14} />
                      上傳檔案
                      <input
                        type="file"
                        accept="image/*,audio/*,application/pdf"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          e.target.value = '';
                          const url = await backend.uploadMediaFile(file, 'clues').catch(showError);
                          if (!url) return;
                          const type: MediaAttachment['type'] = file.type.startsWith('audio/')
                            ? 'audio'
                            : file.type === 'application/pdf'
                            ? 'pdf'
                            : 'image';
                          const attachment = { id: generateId('att'), type, title: file.name, url };
                          setBp(current => current && ({
                            ...current, stages: current.stages.map(stage => stage.id === activeStage.id
                              ? { ...stage, mediaAttachments: [...stage.mediaAttachments, attachment] } : stage),
                          }));
                        }}
                      />
                    </label>
                  </div>
                  {activeStage.mediaAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {att.type === 'image' && (
                          <img src={att.url} alt={att.title} className="w-9 h-9 object-cover rounded-[4px] border border-[var(--border)] shrink-0" />
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[var(--ink-muted)] shrink-0">
                          {att.type.toUpperCase()}
                        </span>
                        <span className="truncate font-medium">{att.title}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`移除附件 ${att.title}`}
                        className="text-[var(--danger)] cursor-pointer shrink-0 p-1"
                        onClick={() =>
                          updateStage({
                            mediaAttachments: activeStage.mediaAttachments.filter((item) => item.id !== att.id),
                          })
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      className="field-input flex-1 min-w-[120px] min-h-[34px] text-xs"
                      placeholder="連結名稱（例：校史館導覽影片）"
                      value={newLinkTitle}
                      onChange={(e) => setNewLinkTitle(e.target.value)}
                    />
                    <input
                      type="url"
                      className="field-input flex-1 min-w-[160px] min-h-[34px] text-xs font-mono-code"
                      placeholder="https://..."
                      value={newLinkUrl}
                      onChange={(e) => setNewLinkUrl(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-outline text-xs min-h-[34px] px-2.5 shrink-0"
                      onClick={() => {
                        if (!newLinkUrl.trim()) return;
                        updateStage({
                          mediaAttachments: [
                            ...activeStage.mediaAttachments,
                            {
                              id: generateId('att'),
                              type: 'link',
                              title: newLinkTitle.trim() || newLinkUrl.trim(),
                              url: newLinkUrl.trim(),
                            },
                          ],
                        });
                        setNewLinkTitle('');
                        setNewLinkUrl('');
                      }}
                    >
                      <Link2 size={13} />
                      新增連結
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">題型、可接受答案與字數方格</span>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('acceptedAnswers')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 補全答案
                  </button>
                </div>
                <select
                  className="field-input"
                  value={activeStage.questionType}
                  onChange={(e) => updateStage({ questionType: e.target.value as QuestionType })}
                >
                  <option value="PASSWORD">文字／數字密碼題</option>
                  <option value="SINGLE_CHOICE">單選題</option>
                  <option value="MULTI_CHOICE">多選題</option>
                </select>

                {(activeStage.questionType === 'SINGLE_CHOICE' || activeStage.questionType === 'MULTI_CHOICE') && (
                  <div className="surface-muted p-3 rounded-[var(--radius-sm)] border border-[var(--border)] flex flex-col gap-2">
                    <span className="text-xs font-semibold text-[var(--ink-muted)]">選擇題選項（點選標記為正確答案）</span>
                    {activeStage.choices.map((choice, idx) => {
                      const isCorrect = activeStage.acceptedAnswers.includes(choice);
                      return (
                        <div key={`${choice}-${idx}`} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (activeStage.questionType === 'SINGLE_CHOICE') {
                                updateStage({ acceptedAnswers: [choice] });
                              } else {
                                updateStage({
                                  acceptedAnswers: isCorrect
                                    ? activeStage.acceptedAnswers.filter((a) => a !== choice)
                                    : [...activeStage.acceptedAnswers, choice],
                                });
                              }
                            }}
                            className={`flex-1 min-h-[38px] px-3 text-sm rounded-[var(--radius-sm)] border text-left cursor-pointer ${
                              isCorrect
                                ? 'bg-[var(--success-bg)] border-[var(--success)] text-[var(--success)] font-semibold'
                                : 'bg-[var(--surface)] border-[var(--border-strong)]'
                            }`}
                          >
                            {choice} {isCorrect ? '（正解）' : ''}
                          </button>
                          <button
                            type="button"
                            aria-label={`刪除選項 ${choice}`}
                            className="text-[var(--danger)] p-1.5 cursor-pointer"
                            onClick={() =>
                              updateStage({
                                choices: activeStage.choices.filter((_, i) => i !== idx),
                                acceptedAnswers: activeStage.acceptedAnswers.filter((a) => a !== choice),
                              })
                            }
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      );
                    })}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        className="field-input min-h-[36px] text-sm"
                        placeholder="輸入新選項文字"
                        value={newChoiceText}
                        onChange={(e) => setNewChoiceText(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-outline text-xs min-h-[36px] shrink-0"
                        onClick={() => {
                          if (!newChoiceText.trim()) return;
                          updateStage({ choices: [...activeStage.choices, newChoiceText.trim()] });
                          setNewChoiceText('');
                        }}
                      >
                        新增選項
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {activeStage.acceptedAnswers.map((ans, idx) => (
                    <span
                      key={`${ans}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-sm)] bg-[var(--success-bg)] text-[var(--success)] text-sm font-medium"
                    >
                      {ans}
                      <button
                        type="button"
                        aria-label={`移除答案 ${ans}`}
                        className="cursor-pointer font-bold"
                        onClick={() =>
                          updateStage({
                            acceptedAnswers: activeStage.acceptedAnswers.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    className="field-input"
                    placeholder="輸入可接受答案後按新增"
                    value={newAnswerText}
                    onChange={(e) => setNewAnswerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newAnswerText.trim()) {
                        e.preventDefault();
                        updateStage({ acceptedAnswers: [...activeStage.acceptedAnswers, newAnswerText.trim()] });
                        setNewAnswerText('');
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-outline shrink-0"
                    onClick={() => {
                      if (!newAnswerText.trim()) return;
                      updateStage({ acceptedAnswers: [...activeStage.acceptedAnswers, newAnswerText.trim()] });
                      setNewAnswerText('');
                    }}
                  >
                    新增
                  </button>
                </div>

                {activeStage.questionType === 'PASSWORD' && slotInfo && (
                  <div className="surface-muted p-3 rounded-[var(--radius-sm)] border border-[var(--border)] flex flex-col gap-2 text-sm">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={activeStage.answerInputMode === 'BOXED'}
                          onChange={() => updateStage({ answerInputMode: 'BOXED' })}
                        />
                        字數方格提示（目前 {slotInfo.slotCount} 格）
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={activeStage.answerInputMode === 'TEXT'}
                          onChange={() => updateStage({ answerInputMode: 'TEXT' })}
                        />
                        一般文字輸入框
                      </label>
                    </div>
                    {activeStage.answerInputMode === 'BOXED' && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[var(--ink-muted)]">手動覆寫格數（留空則依第一組答案字數）：</span>
                        <input
                          type="number"
                          min={1}
                          max={24}
                          className="field-input w-20 min-h-[34px] text-sm"
                          value={activeStage.answerSlotCountOverride ?? ''}
                          onChange={(e) =>
                            updateStage({
                              answerSlotCountOverride: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                        />
                      </div>
                    )}
                    {slotInfo.hasLengthMismatch && activeStage.answerInputMode === 'BOXED' && (
                      <p className="text-xs text-[var(--warning)]">
                        提示：多組答案長度不同（顯示 {slotInfo.slotCount} 格、最長 {slotInfo.maxAcceptedLength} 字），玩家端將自動允許延伸輸入不阻擋答對。
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-4 text-sm">
                  {(
                    [
                      { key: 'ignoreCase', label: '忽略大小寫' },
                      { key: 'ignoreWhitespace', label: '忽略空白' },
                      { key: 'normalizeFullWidth', label: '全半形一致' },
                      { key: 'ignorePunctuation', label: '忽略標點' },
                    ] as const
                  ).map((opt) => (
                    <label key={opt.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeStage.matchOptions[opt.key]}
                        onChange={(e) =>
                          updateStage({
                            matchOptions: { ...activeStage.matchOptions, [opt.key]: e.target.checked },
                          })
                        }
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">漸進式提示</span>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('puzzleHints')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 切分三段提示
                  </button>
                </div>
                {activeStage.puzzleHints.map((h, idx) => (
                  <div key={h.id} className="surface-muted p-3 rounded-[var(--radius-sm)] flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        className="field-input flex-1 min-h-[36px] text-sm"
                        value={h.title}
                        onChange={(e) =>
                          updateStage({
                            puzzleHints: activeStage.puzzleHints.map((item, i) =>
                              i === idx ? { ...item, title: e.target.value } : item
                            ),
                          })
                        }
                      />
                      <span className="text-xs text-[var(--ink-muted)]">等待(秒)</span>
                      <input
                        type="number"
                        className="field-input w-20 min-h-[36px] text-sm"
                        value={h.unlockDelaySec}
                        onChange={(e) =>
                          updateStage({
                            puzzleHints: activeStage.puzzleHints.map((item, i) =>
                              i === idx ? { ...item, unlockDelaySec: Number(e.target.value) || 0 } : item
                            ),
                          })
                        }
                      />
                      <span className="text-xs text-[var(--ink-muted)]">扣分</span>
                      <input
                        type="number"
                        className="field-input w-20 min-h-[36px] text-sm"
                        value={h.penaltyPoints}
                        onChange={(e) =>
                          updateStage({
                            puzzleHints: activeStage.puzzleHints.map((item, i) =>
                              i === idx ? { ...item, penaltyPoints: Number(e.target.value) || 0 } : item
                            ),
                          })
                        }
                      />
                    </div>
                    <textarea
                      rows={2}
                      className="field-input text-sm"
                      value={h.content}
                      onChange={(e) =>
                        updateStage({
                          puzzleHints: activeStage.puzzleHints.map((item, i) =>
                            i === idx ? { ...item, content: e.target.value } : item
                          ),
                        })
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-semibold">過關解析（答對後顯示）</label>
                  <textarea
                    rows={2}
                    className="field-input text-sm"
                    value={activeStage.explanation}
                    onChange={(e) => updateStage({ explanation: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-semibold">通關劇情碎片（串聯背景故事）</label>
                  <textarea
                    rows={2}
                    className="field-input text-sm"
                    value={activeStage.storyFragment}
                    onChange={(e) => updateStage({ storyFragment: e.target.value })}
                  />
                </div>
              </div>
            </>
          )}
        </main>

        {/* 右欄：AI 助手與道具 Prompt 工坊 */}
        {activeStage && (
          <Suspense fallback={<aside role="status" className="p-5">載入 AI 助手中…</aside>}>
          <AiCopilotPanel
            blueprint={bp}
            stage={activeStage}
            activeTab={aiTab}
            onTabChange={setAiTab}
            assistResult={assistResult}
            assistLoading={assistLoading}
            onApplyText={(text) => {
              if (assistField === 'routeRiddle') updateStage({ routeRiddle: text });
              else if (assistField === 'questionContent') updateStage({ questionContent: text });
              else if (assistField === 'locationCode') updateStage({ arrivalCode: text });
            }}
            onApplyHints={(hints) =>
              updateStage({
                puzzleHints: hints.map((h, i) => ({ id: generateId('h'), orderIndex: i, ...h })),
              })
            }
            onApplyAnswers={(answers) =>
              updateStage({
                acceptedAnswers: Array.from(new Set([...activeStage.acceptedAnswers, ...answers])),
              })
            }
            onUpdateProps={update => setBp(current => current && current.id === bp.id
              ? { ...current, props: update(current.props) } : current)}
            qaReport={qaReport}
            qaLoading={qaLoading}
            onRunQa={handleRunQa}
          />
          </Suspense>
        )}
      </div>
    </div>
  );
}

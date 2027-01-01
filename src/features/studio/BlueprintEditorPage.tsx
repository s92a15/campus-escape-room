import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Flag, Link2, Map, Plus, Printer, Save, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react';
import { backend } from '../../services/backend';
import { errorMessage, showError, useAction } from '../../lib/useAction';
import { applyTheme, themeArt, THEME_LIST, THEMES } from '../../themes/themes';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { computeAnswerSlotCount, generateCode, generateId } from '../../lib/gameLogic';
import { blankStage, publishIssues, stageLabel } from '../../lib/blueprint';
import { useStudioDraft } from './useStudioDraft';
import { HintEditor } from './HintEditor';
import { HostSession } from '../auth/HostSession';
import { ModalDialog } from '../../components/ui/ModalDialog';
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
import '../../styles/host.css';

const AiCopilotPanel = lazy(() => import('../ai-assistant/AiCopilotPanel').then(module => ({ default: module.AiCopilotPanel })));

export { reconcileSave } from './useStudioDraft';

export function BlueprintEditorPage() {
  const { blueprintId } = useParams();
  return blueprintId ? <HostSession><LoadEditor key={blueprintId} id={blueprintId} /></HostSession> : null;
}

function LoadEditor({ id }: { id: string }) {
  const navigate = useNavigate();
  const [initial, setInitial] = useState<GameBlueprint>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    backend.getBlueprint(id).then(loaded => {
      if (!active) return;
      if (!loaded) navigate('/host/dashboard', { replace: true });
      else setInitial(loaded);
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [id, navigate]);
  return initial ? <Editor initial={initial} /> : <div className="min-h-dvh grid place-items-center">{error || '載入劇本中…'}</div>;
}

type Removal = { kind: 'stage'; stage: StageBlueprint; props: { index: number; prop: GameBlueprint['props'][number] }[] }
  | { kind: 'answer'; stageId: string; answer: string; index: number };

function ordered(stages: StageBlueprint[]) {
  return {
    stages: stages.map((stage, orderIndex) => ({ ...stage, orderIndex })),
    hasFinalStage: stages.some(stage => stage.isFinalStage),
  };
}

function Editor({ initial }: { initial: GameBlueprint }) {
  const navigate = useNavigate();
  const { bp, setBp, dirty, saving, save, error, dialogs, draftError } = useStudioDraft(initial);
  const [selectedStageId, setSelectedStageId] = useState(initial.stages[0]?.id);
  const [removal, setRemoval] = useState<Removal>();
  const [undo, setUndo] = useState<Removal>();
  const [newAnswerText, setNewAnswerText] = useState('');
  const [newChoiceText, setNewChoiceText] = useState('');
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [aiTab, setAiTab] = useState<'assist' | 'props' | 'qa'>('props');
  const [assistResult, setAssistResult] = useState<AiFieldAssistResult | null>(null);
  const [assistField, setAssistField] = useState<AiFieldAssistRequest['field']>();
  const [assistError, setAssistError] = useState('');
  const [assistLoading, setAssistLoading] = useState(false);
  const requestNumber = useRef(0);
  const [qaReport, setQaReport] = useState<AiQaReport | null>(null);
  const [qaError, setQaError] = useState('');
  const { pending: qaLoading, run: runQa } = useAction(failure => setQaError(errorMessage(failure)));
  const stageForm = useRef<HTMLElement>(null);
  const assistant = useRef<HTMLDivElement>(null);
  const stageIndex = useRef<HTMLHeadingElement>(null);
  const activeStage = bp.stages.find(stage => stage.id === selectedStageId) ?? bp.stages[0];
  const slotInfo = activeStage ? computeAnswerSlotCount(activeStage.acceptedAnswers, activeStage.answerSlotCountOverride) : null;
  const issues = publishIssues(bp);

  useEffect(() => { applyTheme(bp.themeId); }, [bp.themeId]);
  useEffect(() => { setQaReport(null); }, [bp]);

  const reveal = (section: HTMLElement | null) => {
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
  };

  const selectStage = (id: string) => {
    if (id !== activeStage?.id) {
      requestNumber.current++;
      setAssistLoading(false);
      setAssistResult(null);
      setAssistError('');
      setNewChoiceText('');
      setNewAnswerText('');
      setNewLinkTitle('');
      setNewLinkUrl('');
    }
    setSelectedStageId(id);
    reveal(stageForm.current);
  };

  const updateStage = (patch: Partial<StageBlueprint>) => {
    setBp(current => ({ ...current, stages: current.stages.map(stage => stage.id === activeStage.id ? { ...stage, ...patch } : stage) }));
  };

  const confirmRemoval = () => {
    if (!removal) return;
    if (removal.kind === 'stage') {
      const stages = bp.stages.filter(stage => stage.id !== removal.stage.id);
      setBp({ ...bp, ...ordered(stages), props: bp.props.filter(prop => prop.stageId !== removal.stage.id) });
      selectStage(stages[Math.min(removal.stage.orderIndex, stages.length - 1)].id);
    } else {
      updateStage({ acceptedAnswers: activeStage.acceptedAnswers.filter((_, index) => index !== removal.index) });
    }
    setUndo(removal);
    setRemoval(undefined);
  };

  const restoreRemoval = () => {
    if (!undo) return;
    if (undo.kind === 'stage') {
      const stages = [...bp.stages];
      const restored = undo.stage.isFinalStage && bp.hasFinalStage ? { ...undo.stage, isFinalStage: false } : undo.stage;
      stages.splice(undo.stage.orderIndex, 0, restored);
      const props = [...bp.props];
      for (const { index, prop } of undo.props) props.splice(index, 0, prop);
      setBp({ ...bp, ...ordered(stages), props });
      selectStage(undo.stage.id);
    } else {
      setBp({ ...bp, stages: bp.stages.map(stage => {
        if (stage.id !== undo.stageId || stage.acceptedAnswers.includes(undo.answer)) return stage;
        const answers = [...stage.acceptedAnswers];
        answers.splice(undo.index, 0, undo.answer);
        return { ...stage, acceptedAnswers: answers };
      }) });
      selectStage(undo.stageId);
    }
    setUndo(undefined);
  };

  const handleThemeChange = (themeId: ThemeId) => {
    setBp({ ...bp, themeId, styleAnchor: THEMES[themeId].styleAnchor });
  };

  const triggerFieldAssist = async (field: AiFieldAssistRequest['field']) => {
    setAiTab('assist');
    reveal(assistant.current);
    if (assistLoading) return;
    const request = ++requestNumber.current;
    setAssistField(field);
    setAssistLoading(true);
    setAssistError('');
    setAssistResult(null);
    try {
      const result = await backend.runFieldAssist({ field, blueprint: bp, stage: activeStage });
      if (request === requestNumber.current) setAssistResult(result);
    } catch (failure) {
      if (request === requestNumber.current) setAssistError(errorMessage(failure));
    } finally {
      if (request === requestNumber.current) setAssistLoading(false);
    }
  };

  const handleRunQa = () => runQa(async () => {
    setAiTab('qa');
    reveal(assistant.current);
    setQaError('');
    setQaReport(null);
    setQaReport(await backend.runBlueprintQa(bp));
  });

  const handleAddStage = () => {
    const newStage = blankStage(bp);
    setBp({ ...bp, stages: [...bp.stages, newStage] });
    selectStage(newStage.id);
  };

  return (
    <div className="workshop min-h-dvh">
      {dialogs}
      {removal && <ModalDialog open lightDismiss={false} onClose={() => setRemoval(undefined)}
        title={removal.kind === 'stage' ? `刪除「${stageLabel(removal.stage)}」？` : `移除答案「${removal.answer}」？`}>
        <p className="mb-4">{removal.kind === 'stage' ? '本關題目、提示與相關道具將一併移除。' : '移除後玩家不能再使用這個答案。'}可在下次移除或離開前復原。</p>
        <div className="paired-actions">
          <button className="btn-outline" onClick={() => setRemoval(undefined)}>取消</button>
          <button className="btn-danger" onClick={confirmRemoval}>{removal.kind === 'stage' ? '確認刪除' : '確認移除'}</button>
        </div>
      </ModalDialog>}
      <header className="field-bar workshop-bar">
        <div className="workshop-caption">
          <h1 className="font-display font-bold text-xl">劇本工坊</h1>
          <span className="truncate">{bp.title || '未命名劇本'}</span>
        </div>
        <div className="workshop-tools">
            <button type="button" className="btn-outline" onClick={() => navigate('/host/dashboard')}>
              <ArrowLeft size={16} />返回
            </button>
            <button type="button" className="btn-outline" disabled={qaLoading} onClick={handleRunQa} aria-label="完整度檢查">
              <ShieldCheck size={16} />檢查
            </button>
            <button type="button" className="btn-outline" onClick={() => navigate(`/host/print/${bp.id}`)} aria-label="A4 列印包">
              <Printer size={16} />列印
            </button>
            <button type="button" className="btn-primary" disabled={saving || !dirty} onClick={save} aria-label="儲存劇本">
              <Save size={16} />{saving ? '儲存中' : '儲存'}
            </button>
        </div>
        <span role="status" className="text-sm font-medium">
          {dirty ? `尚未儲存${draftError ? '' : ' · 本機已備份'} · 上次儲存` : '已儲存'} {new Date(bp.updatedAt).toLocaleTimeString('zh-TW', { hour12: false })}
        </span>
        {undo && <div className="undo-strip" role="status">
          <span className="truncate">已移除「{undo.kind === 'stage' ? stageLabel(undo.stage) : undo.answer}」</span>
          <button className="btn-outline" onClick={restoreRemoval}>復原</button>
          <button aria-label="關閉復原提示" onClick={() => setUndo(undefined)}>關閉</button>
        </div>}
        {error && <p role="alert" className="text-[var(--danger)]">儲存失敗：{error}</p>}
      </header>

      <div className="workbench">
        <aside className="stage-index surface-panel" aria-label="劇本與關卡">
          <h2 className="field-heading"><BookOpen />劇本設定</h2>
          <ol className="studio-checklist">
            <li>填寫標題、簡介與限時</li>
            <li>逐關設定抵達方式、題目和答案</li>
            <li>檢查完整度，儲存後列印道具</li>
            <li>回劇本庫「發布並建立房間」</li>
          </ol>
          <details className="text-sm">
            <summary>{issues.length ? `發布前待完成 ${issues.length} 項` : '欄位已齊全，可儲存並返回發布'}</summary>
            {issues.map(issue => <p key={issue.stage?.id ?? issue.message} className="mb-2">{issue.message}</p>)}
          </details>
          <label className="grid gap-1 text-sm font-semibold">劇本標題
            <input
              type="text"
              className="field-input font-bold"
              placeholder="例如：消失的校鐘"
              value={bp.title}
              onChange={(e) => setBp({ ...bp, title: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">劇本簡介
            <textarea className="field-input" rows={3} placeholder="簡述故事背景與玩家任務" value={bp.description}
              onChange={event => setBp({ ...bp, description: event.target.value })} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">遊戲限時（5–240 分鐘）
            <input className="field-input" type="number" min={5} max={240} value={bp.timeLimitSec / 60 || ''}
              onChange={event => setBp({ ...bp, timeLimitSec: Number(event.target.value) * 60 })} />
          </label>
          <fieldset className="min-w-0">
            <legend className="text-sm font-semibold mb-2">主題皮膚（玩家看到的配色與插畫）</legend>
            <div className="grid grid-cols-2 gap-2">
            {THEME_LIST.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={bp.themeId === t.id}
                onClick={() => handleThemeChange(t.id)}
                className={`px-1 py-1.5 text-sm font-medium border rounded-[var(--radius-sm)] cursor-pointer ${
                  bp.themeId === t.id
                    ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)] font-bold'
                    : 'text-[var(--ink-muted)] border-[var(--border)]'
                }`}
              >
                {t.name}
              </button>
            ))}
            </div>
            <figure className="skin-proof surface-panel" key={bp.themeId} aria-live="polite">
              <img src={themeArt[bp.themeId]} alt=""/>
              <figcaption>
                {activeStage && <BadgeEmblem badge={activeStage.badgeConfig} themeId={bp.themeId} size="sm" unlocked/>}
                <span><small>{THEMES[bp.themeId].name} · 玩家預覽</small><strong>{activeStage?.title || bp.title}</strong></span>
              </figcaption>
              <span className="preview-label">預覽 · 不可操作</span>
            </figure>
          </fieldset>
          <h2 ref={stageIndex} tabIndex={-1} className="field-heading border-t border-dashed border-[var(--border-strong)] pt-4"><Map />關卡清單 · {bp.stages.length} 關</h2>
          <div className="stage-directory">
            {bp.stages.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-current={s.id === activeStage?.id ? 'step' : undefined}
                onClick={() => selectStage(s.id)}
                className={`px-3 py-2.5 rounded-[var(--radius-sm)] text-left text-sm border cursor-pointer ${
                  s.id === activeStage?.id
                    ? 'bg-[var(--warning-bg)] border-[var(--primary)] font-bold'
                    : 'bg-[var(--surface-muted)] border-[var(--border-strong)] hover:bg-[var(--surface-raised)]'
                }`}
              >
                <span className="text-xs text-[var(--ink-muted)] block">
                  {s.isFinalStage ? '最終壓軸關' : `第 ${idx + 1} 關`}
                </span>
                <span className="block">{stageLabel(s)}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn-outline text-sm mt-2" onClick={handleAddStage}>
            <Plus size={16} />
            新增關卡
          </button>

        </aside>

        {/* 中欄：關卡表單編輯 */}
        <main className="stage-editor surface-panel flex flex-col gap-5" ref={stageForm} tabIndex={-1}>
          <h2 className="field-heading"><Flag />關卡編輯</h2>
          <div className="workshop-jumps paired-actions">
            <button type="button" className="btn-outline" onClick={() => reveal(stageIndex.current)}><Map size={16} />關卡清單</button>
            {activeStage && <button type="button" className="btn-outline" onClick={() => reveal(assistant.current)}><Sparkles size={16} />AI 助手</button>}
          </div>
          {activeStage && (
            <>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
                <div className="flex-1 min-w-0">
                  <label htmlFor="stage-title" className="text-sm font-semibold">目前編輯關卡名稱</label>
                  <input
                    id="stage-title"
                    placeholder="例如：走廊的腳印"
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
                    onClick={() => setRemoval({
                      kind: 'stage', stage: activeStage,
                      props: bp.props.flatMap((prop, index) => prop.stageId === activeStage.id ? [{ index, prop }] : []),
                    })}
                  >
                    <Trash2 size={16} />刪除本關
                  </button>
                )}
              </div>

              <div className="final-setting">
                <SwitchControl checked={activeStage.isFinalStage}
                  disabled={!activeStage.isFinalStage && bp.stages.length < 2}
                  onChange={checked => setBp({ ...bp, ...ordered(bp.stages.map(stage => ({
                    ...stage, isFinalStage: stage.id === activeStage.id && checked,
                  }))) })}
                  label={activeStage.isFinalStage ? '最終關 · 集滿其他徽章才解鎖' : '設為最終關'} />
                <p>集滿一般關卡徽章才可挑戰。{bp.stages.length < 2 ? '請先新增其他關卡。' : '每個劇本限一關，開啟後會取代原最終關。'}</p>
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
                    <label className="text-xs text-[var(--ink-muted)]">首隊過關加分</label>
                    <input
                      type="number"
                      min={0}
                      className="field-input min-h-[38px] text-sm tabular-nums"
                      value={activeStage.firstBloodBonus}
                      onChange={(e) => updateStage({ firstBloodBonus: Number(e.target.value) || 0 })}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="route-riddle" className="text-sm font-semibold">前往目的地謎語</label>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('routeRiddle')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 輔助
                  </button>
                </div>
                <textarea
                  rows={3}
                  className="field-input"
                  value={activeStage.routeRiddle}
                  id="route-riddle"
                  placeholder="用線索引導玩家前往下一個地點"
                  onChange={(e) => updateStage({ routeRiddle: e.target.value })}
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">到達驗證方式</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'QR_CODE', label: '掃描現場 QR', note: '掃描快速，需列印張貼並開啟相機。' },
                      { id: 'LOCATION_CODE', label: '輸入地點暗號', note: '不需相機，但暗號可能被轉傳。' },
                      { id: 'SELF_CONFIRM', label: '點擊已到達', note: '誠實制，不需佈置，也不驗證位置。' },
                    ] satisfies { id: ArrivalMode; label: string; note: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={activeStage.arrivalMode === mode.id}
                      onClick={() => updateStage({ arrivalMode: mode.id,
                        arrivalCode: mode.id === 'LOCATION_CODE' && (!activeStage.arrivalCode.trim() || activeStage.arrivalCode.trim().toUpperCase() === 'CODE')
                          ? generateCode() : activeStage.arrivalCode })}
                      className={`p-3 text-left text-sm rounded-[var(--radius-sm)] border cursor-pointer ${
                        activeStage.arrivalMode === mode.id
                          ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)] font-bold'
                          : 'bg-[var(--surface)] border-[var(--border-strong)]'
                      }`}
                    >
                      <strong className="block mb-1">{mode.label}</strong>{mode.note}
                    </button>
                  ))}
                </div>
                {activeStage.arrivalMode === 'QR_CODE' && <p className="text-sm">儲存後到列印包，將本關 QR 張貼在目的地，並先用手機試掃。
                  <Link className="print-link" to={`/host/print/${bp.id}`}>查看 A4 列印指引與 QR</Link>
                </p>}
                {activeStage.arrivalMode === 'LOCATION_CODE' && (
                  <div className="flex flex-wrap gap-2 items-center mt-1">
                    <input
                      type="text"
                      className="field-input font-mono-code"
                      placeholder="輸入現場實體暗號，例如 LEAF"
                      value={activeStage.arrivalCode}
                      aria-label="地點暗號"
                      onChange={(e) => updateStage({ arrivalCode: e.target.value })}
                    />
                    <button type="button" className="btn-outline text-sm" onClick={() => updateStage({ arrivalCode: generateCode() })}>隨機產生暗號</button>
                    <button type="button" className="btn-outline text-xs shrink-0" onClick={() => triggerFieldAssist('locationCode')}>
                      AI 建議
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="question-content" className="text-sm font-semibold">解謎題目內容</label>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('questionContent')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 輔助
                  </button>
                </div>
                <textarea
                  rows={4}
                  className="field-input"
                  value={activeStage.questionContent}
                  id="question-content"
                  placeholder="玩家抵達後要解開的題目"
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
                        className="sr-only"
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
                          setBp(current => ({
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
                        <Trash2 size={14} />移除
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
                            <Trash2 size={14} />刪除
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
                        onClick={() => setRemoval({ kind: 'answer', stageId: activeStage.id, answer: ans, index: idx })}
                      >
                        移除
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    className="field-input"
                    placeholder="輸入可接受答案後按新增"
                    aria-label="新增可接受答案"
                    value={newAnswerText}
                    onChange={(e) => setNewAnswerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && newAnswerText.trim()) {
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
                          name="answer-input-mode"
                          checked={activeStage.answerInputMode === 'BOXED'}
                          onChange={() => updateStage({ answerInputMode: 'BOXED' })}
                        />
                        字數方格提示（{slotInfo.slotCount ? '目前 ' : '尚無答案，'}{slotInfo.slotCount} 格）
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="answer-input-mode"
                          checked={activeStage.answerInputMode === 'TEXT'}
                          onChange={() => updateStage({ answerInputMode: 'TEXT' })}
                        />
                        一般文字輸入框
                      </label>
                    </div>
                    {activeStage.answerInputMode === 'BOXED' && (
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-[var(--ink-muted)]">玩家看到的輸入格數，留空依第一個答案字數（不計空白）：</span>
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

                <p className="text-sm">{activeStage.questionType === 'MULTI_CHOICE' ? '多選須選齊所有正解，順序不限。' : '符合任一可接受答案即過關。'}先去除頭尾空白，再按勾選規則比對；忽略空白包含字間空格，忽略標點也會略過符號。</p>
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
                <HintEditor key={activeStage.id} hints={activeStage.puzzleHints} onChange={puzzleHints => updateStage({ puzzleHints })} />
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
                  <label className="text-sm font-semibold">劇情碎片（過關後讀到的一小段故事）</label>
                  <textarea
                    rows={2}
                    className="field-input text-sm"
                    value={activeStage.storyFragment}
                    onChange={(e) => updateStage({ storyFragment: e.target.value })}
                  />
                </div>
              </div>
              <button type="button" className="btn-primary stage-save" disabled={saving || !dirty} onClick={save}>
                <Save size={16}/>{saving ? '儲存中' : '儲存劇本'}
              </button>
            </>
          )}
        </main>

        {/* 右欄：AI 助手與道具 Prompt 工坊 */}
        {activeStage && (
          <div className="assistant-dock surface-panel" ref={assistant} tabIndex={-1}>
          <button type="button" className="btn-outline workshop-jumps" onClick={() => reveal(stageForm.current)}><ArrowLeft size={16} />返回關卡編輯</button>
          <Suspense fallback={<aside role="status" className="p-5">載入 AI 助手中…</aside>}>
          <AiCopilotPanel
            blueprint={bp}
            stage={activeStage}
            activeTab={aiTab}
            onTabChange={setAiTab}
            assistResult={assistResult}
            assistLoading={assistLoading}
            assistError={assistError}
            onRetry={() => assistField && triggerFieldAssist(assistField)}
            qaError={qaError}
            onApplyText={(text) => {
              if (assistField === 'routeRiddle') updateStage({ routeRiddle: text });
              else if (assistField === 'questionContent') updateStage({ questionContent: text });
              else if (assistField === 'locationCode') updateStage({ arrivalCode: text });
            }}
            onApplyHints={hints => {
              const existing = activeStage.puzzleHints;
              updateStage({ puzzleHints: [...existing, ...hints.map((hint, index) => ({
                id: generateId('h'), orderIndex: existing.length + index, ...hint,
              }))] });
              setAssistResult(null);
            }}
            onApplyAnswers={(answers) =>
              updateStage({
                acceptedAnswers: Array.from(new Set([...activeStage.acceptedAnswers, ...answers])),
              })
            }
            onUpdateProps={update => setBp(current => current.stages.some(stage => stage.id === activeStage.id)
              ? { ...current, props: update(current.props) } : current)}
            qaReport={qaReport}
            qaLoading={qaLoading}
            onRunQa={handleRunQa}
          />
          </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

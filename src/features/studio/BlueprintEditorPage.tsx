import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Link2, Map, Plus, Printer, Save, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react';
import { backend } from '../../services/backend';
import { errorMessage, showError, useAction } from '../../lib/useAction';
import { applyTheme, themeArt, THEME_LIST, THEMES } from '../../themes/themes';
import { BadgeEmblem } from '../../components/ui/BadgeEmblem';
import { Reading, ReadingProvider, ReadingTitle, ZhuyinButton } from '../../components/ui/Reading';
import { computeAnswerSlotCount, generateCode, generateId } from '../../lib/gameLogic';
import { blankStage, draftKey, publishIssues, stageLabel, type PublishIssue } from '../../lib/blueprint';
import { readDraft } from './studioDraft';
import { savedTime } from './studioTime';
import { useStudioDraft } from './useStudioDraft';
import { HintEditor } from './HintEditor';
import { HostSession } from '../auth/HostSession';
import { HostLoading } from '../../components/ui/HostLoading';
import { ModalDialog } from '../../components/ui/ModalDialog';
import type {
  AiFieldAssistRequest,
  AiFieldAssistResult,
  AiQaIssue,
  AiQaReport,
  ArrivalMode,
  GameBlueprint,
  MediaAttachment,
  StageBlueprint,
  ThemeId,
} from '../../types/domain';
import { SwitchControl } from '../../components/ui/SwitchControl';
import '../../styles/host.css';

const AiCopilotPanel = lazy(() => import('../ai-assistant/AiCopilotPanel').then(module => ({ default: module.AiCopilotPanel })));
const sections = ['劇本', '關卡', '抵達', '題目', '答案', '提示', '過關', 'AI 助手'] as const;
const arrivalInstructions = {
  QR_CODE: '抵達後掃描 QR Code', LOCATION_CODE: '抵達後輸入地點暗號', SELF_CONFIRM: '抵達後自行確認',
} satisfies Record<ArrivalMode, string>;
type Section = typeof sections[number];
type StageInputs = Partial<Record<'answer' | 'choice' | 'linkTitle' | 'linkUrl', string>>;
type AiTab = 'assist' | 'props' | 'qa';

const targets = {
  標題: '#script-title', 簡介: '#script-description', 限時: '#script-limit', 新增關卡: '.stage-index button',
  名稱: '#stage-title', 謎語: '#route-riddle', 題目: '#question-content', 暗號: '[aria-label="地點暗號"]',
  QR: '.editor-fields [aria-pressed="true"]', 選項: '[aria-label="新選項文字"]', 提示: '.hint-row:not([hidden]) textarea',
  答案: '[aria-label="新增可接受答案"], [aria-label^="正確答案："]',
} satisfies Record<PublishIssue['field'], string>;

export { reconcileSave } from './useStudioDraft';

export function BlueprintEditorPage() {
  const { blueprintId } = useParams();
  const [params] = useSearchParams();
  const branch = params.get('draft');
  return blueprintId ? <HostSession page="studio"><LoadEditor key={`${blueprintId}:${branch}`} id={blueprintId} branch={branch} /></HostSession> : null;
}

function LoadEditor({ id, branch }: { id: string; branch: string | null }) {
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<{ initial: GameBlueprint; missing: boolean; storageKey: string }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    backend.getBlueprint(id).then(async saved => {
      const ownerId = saved?.ownerId ?? (await backend.getHostAccount())?.id;
      if (!active) return;
      if (!ownerId) return navigate('/host', { replace: true });
      const identity = { id, ownerId };
      const storageKey = draftKey(identity) + (branch ? `:${branch}` : '');
      const initial = saved ?? readDraft(identity, storageKey)?.draft;
      if (!initial) navigate('/host/dashboard', { replace: true });
      else setLoaded({ initial, missing: !saved, storageKey });
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [id, branch, navigate]);
  if (error) return <div role="alert" className="min-h-dvh grid place-items-center">{error}</div>;
  return loaded ? <Editor {...loaded} /> : <HostLoading page="studio"/>;
}

type Removal = { kind: 'stage'; stage: StageBlueprint; props: { index: number; prop: GameBlueprint['props'][number] }[] }
  | { kind: 'answer'; stageId: string; answer: string; index: number };

function ordered(stages: StageBlueprint[]) {
  return {
    stages: stages.map((stage, orderIndex) => ({ ...stage, orderIndex })),
    hasFinalStage: stages.some(stage => stage.isFinalStage),
  };
}

function Editor({ initial, missing, storageKey }: { initial: GameBlueprint; missing: boolean; storageKey: string }) {
  const navigate = useNavigate();
  const position: unknown = useLocation().state;
  const returning = position && typeof position === 'object' && 'stageId' in position && 'section' in position
    && initial.stages.some(stage => stage.id === position.stageId) ? position : null;
  const [inputs, setInputs] = useState<Record<string, StageInputs>>({});
  const unfinished = Object.keys(inputs).filter(id => Object.values(inputs[id]).some(value => value.trim()));
  const { bp, setBp, dirty, saving, save, error, dialogs, draftError, notice, unadded } = useStudioDraft(initial, missing, storageKey, unfinished);
  const [selectedStageId, setSelectedStageId] = useState(typeof returning?.stageId === 'string' ? returning.stageId : initial.stages[0]?.id);
  const [removal, setRemoval] = useState<Removal>();
  const [undo, setUndo] = useState<Removal>();
  const [aiTab, setAiTab] = useState<AiTab>(() => {
    try {
      const saved = sessionStorage.getItem('studio:ai-tab');
      return saved === 'props' || saved === 'qa' ? saved : 'assist';
    } catch { return 'assist'; }
  });
  const jumpTarget = useRef<string>('');
  const [assistResult, setAssistResult] = useState<AiFieldAssistResult | null>(null);
  const [assistField, setAssistField] = useState<AiFieldAssistRequest['field']>();
  const [assistError, setAssistError] = useState('');
  const [assistLoading, setAssistLoading] = useState(false);
  const requestNumber = useRef(0);
  const [qaResult, setQaResult] = useState<{ source: GameBlueprint; report: AiQaReport }>();
  const [qaError, setQaError] = useState('');
  const { pending: qaLoading, run: runQa } = useAction(failure => setQaError(errorMessage(failure)));
  const [section, setSection] = useState<Section>(() => sections.find(item => item === returning?.section)
    ?? (initial.title.trim() ? '關卡' : '劇本'));
  const [hintIndex, setHintIndex] = useState<number>();
  const activeStage = bp.stages.find(stage => stage.id === selectedStageId) ?? bp.stages[0];
  const printPosition = { stageId: activeStage?.id, section };
  const { answer: newAnswerText = '', choice: newChoiceText = '', linkTitle: newLinkTitle = '', linkUrl: newLinkUrl = '' } = inputs[activeStage?.id] ?? {};
  const updateInputs = (patch: StageInputs) => setInputs(current => ({
    ...current, [activeStage.id]: { ...current[activeStage.id], ...patch },
  }));
  const singleChoice = activeStage?.questionType === 'SINGLE_CHOICE';
  const hints = activeStage?.puzzleHints ?? [];
  const selectedHint = hintIndex !== undefined && hints[hintIndex] ? hintIndex
    : Math.max(0, hints.findIndex(hint => !hint.content.trim() && !hint.imageUrl));
  const previewHint = hints[selectedHint];
  const choiceAnswers = activeStage?.acceptedAnswers.filter(answer => activeStage.choices.includes(answer)) ?? [];
  const slotInfo = activeStage ? computeAnswerSlotCount(activeStage.acceptedAnswers, activeStage.answerSlotCountOverride) : null;
  const issues = publishIssues(bp);
  const incomplete = new Set<Section>(issues.map(issue => issue.section));
  const optional: Partial<Record<Section, boolean>> = {
    提示: bp.stages.every(stage => stage.puzzleHints.length > 0),
    過關: bp.stages.every(stage => stage.explanation.trim() || stage.storyFragment.trim()),
  };

  useEffect(() => { applyTheme(bp.themeId); }, [bp.themeId]);
  useEffect(() => {
    try { sessionStorage.setItem('studio:ai-tab', aiTab); } catch {}
  }, [aiTab]);
  useEffect(() => {
    if (!jumpTarget.current) return;
    const field = document.querySelector?.<HTMLElement>(jumpTarget.current)
      ?? (jumpTarget.current === targets.答案 ? document.querySelector?.<HTMLElement>(targets.選項) : null);
    jumpTarget.current = '';
    field?.focus();
    field?.scrollIntoView({ block: 'nearest' });
  }, [activeStage?.id, section, aiTab]);

  const selectStage = (id: string, next: Section = '關卡') => {
    if (id !== activeStage?.id) {
      requestNumber.current++;
      setAssistLoading(false);
      setAssistResult(null);
      setAssistError('');
    }
    setSelectedStageId(id);
    setHintIndex(undefined);
    setSection(next);
  };
  const switchStage = (id: string) => selectStage(id, section === '劇本' ? '關卡' : section);

  const updateStage = (patch: Partial<StageBlueprint>) => {
    setBp(current => ({ ...current, stages: current.stages.map(stage => stage.id === activeStage.id ? { ...stage, ...patch } : stage) }));
  };

  const jumpToIssue = (issue: PublishIssue | AiQaIssue) => {
    if ('field' in issue) {
      jumpTarget.current = targets[issue.field];
      if (issue.stage) selectStage(issue.stage.id, issue.section);
      else setSection('劇本');
    } else if (!issue.stageId) {
      jumpTarget.current = targets.限時;
      setSection('劇本');
    } else if (issue.category === 'preflight') {
      selectStage(issue.stageId, 'AI 助手');
      setAiTab('props');
    } else {
      const field = issue.category === 'hints' ? '提示' : issue.category === 'routing' ? '謎語' : '答案';
      jumpTarget.current = targets[field];
      selectStage(issue.stageId, field === '謎語' ? '抵達' : field);
    }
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
      selectStage(undo.stageId, '答案');
    }
    setUndo(undefined);
  };

  const handleThemeChange = (themeId: ThemeId) => {
    setBp({ ...bp, themeId, styleAnchor: THEMES[themeId].styleAnchor });
  };

  const triggerFieldAssist = async (field: AiFieldAssistRequest['field']) => {
    setAiTab('assist');
    setSection('AI 助手');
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
    setSection('AI 助手');
    setQaError('');
    setQaResult(undefined);
    setQaResult({ source: bp, report: await backend.runBlueprintQa(bp) });
  });

  const handleAddStage = () => {
    const newStage = blankStage(bp);
    setBp({ ...bp, ...ordered([...bp.stages, newStage]) });
    selectStage(newStage.id);
  };

  return (
    <div className="workshop">
      {dialogs}
      {removal && <ModalDialog open lightDismiss={false} onClose={() => setRemoval(undefined)}
        title={removal.kind === 'stage' ? `刪除「${stageLabel(removal.stage)}」？` : `移除答案「${removal.answer}」？`}>
        <p className="mb-4">{removal.kind === 'stage' && '題目、提示和道具一併刪除。'}下次移除或離開前可復原。</p>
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
              {issues.length ? <span className="qa-count" title={`必改 ${issues.length} 項`}>{issues.length}</span> : <ShieldCheck size={16} />}檢查
            </button>
            <button type="button" className="btn-outline" onClick={() => navigate(`/host/print/${bp.id}`, { state: printPosition })} aria-label="A4 列印包">
              <Printer size={16} />列印
            </button>
            <button type="button" className="btn-primary" disabled={saving || !dirty} onClick={save} aria-label="儲存劇本">
              <Save size={16} />{saving ? '儲存中' : '儲存'}
            </button>
            <FullscreenButton compact />
        </div>
        <span role="status" className="text-sm font-medium">
          {unadded || (dirty ? `尚未儲存${draftError ? '' : ' · 本機已備份'}` : `已儲存 ${savedTime.format(new Date(bp.updatedAt))}`)}
        </span>
        {undo && <div className="undo-strip" role="status">
          <span className="truncate">已移除「{undo.kind === 'stage' ? stageLabel(undo.stage) : undo.answer}」</span>
          <button className="btn-outline" onClick={restoreRemoval}>復原</button>
          <button aria-label="關閉復原提示" onClick={() => setUndo(undefined)}>關閉</button>
        </div>}
        {error && <p role="alert" className="text-[var(--danger)]">儲存失敗：{error}</p>}
      </header>

      <div className="workbench">
        <aside className="stage-index" aria-label="關卡清單">
          <h2 className="field-heading"><Map />共 {bp.stages.length} 關</h2>
          <select className="field-input" aria-label="切換關卡" value={activeStage?.id} onChange={event => switchStage(event.target.value)}>
            {bp.stages.map(stage => <option key={stage.id} value={stage.id}>{stage.orderIndex + 1} · {stageLabel(stage)}</option>)}
          </select>
          <button type="button" className="btn-outline text-sm" onClick={handleAddStage}><Plus size={16}/>新增關卡</button>
          <div className="stage-directory">
            {bp.stages.map(stage => <button type="button" key={stage.id}
              aria-current={stage.id === activeStage?.id ? 'step' : undefined} onClick={() => switchStage(stage.id)}>
              <span>{stage.isFinalStage ? '最終關' : `第 ${stage.orderIndex + 1} 關`}</span>
              {stageLabel(stage)}
            </button>)}
          </div>
        </aside>
        <main className="stage-editor surface-panel">
          <nav className="editor-tabs" aria-label="編輯項目">
            {sections.map((item, index) => {
              const assistant = item === 'AI 助手';
              const disabled = !activeStage && item !== '劇本';
              const missing = incomplete.has(item);
              const ready = !assistant && !disabled && !missing && optional[item] !== false;
              const description = missing ? '劇本尚有項目待補齊' : optional[item] === false ? '選填，尚有關卡未設定' : '全劇本已符合此步驟的發布條件';
              return <button type="button" key={item} aria-pressed={section === item} disabled={disabled}
                aria-description={assistant || disabled ? undefined : `步驟 ${index + 1}，${description}`}
                onClick={() => setSection(item)}>
                {assistant ? <Sparkles size={18} aria-hidden="true"/> :
                  <span aria-hidden="true" className="step-number" data-step={index + 1} data-optional={!missing && optional[item] === false}>
                    {ready && <Check size={12} strokeWidth={3}/>}
                  </span>}
                {item}
              </button>;
            })}
          </nav>
          <section className="editor-fields" aria-label={section} key={`${activeStage?.id}:${section}`}>
          {section === '劇本' && <>
          <label className="grid gap-1 text-sm font-semibold">劇本標題
            <input
              id="script-title"
              type="text"
              className="field-input font-bold"
              placeholder="例如：消失的校鐘"
              value={bp.title}
              onChange={(e) => setBp({ ...bp, title: e.target.value })}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">劇本簡介
            <textarea id="script-description" className="field-input" rows={2} placeholder="故事背景與玩家任務" value={bp.description}
              onChange={event => setBp({ ...bp, description: event.target.value })} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">遊戲限時（5–240 分鐘）
            <input id="script-limit" className="field-input" type="number" min={5} max={240} value={bp.timeLimitSec / 60 || ''}
              onChange={event => setBp({ ...bp, timeLimitSec: Number(event.target.value) * 60 })} />
          </label>
          <fieldset className="min-w-0">
            <legend className="text-sm font-semibold mb-2">遊戲主題</legend>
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
          </fieldset>
          </>}
          {activeStage && section === '關卡' && (
            <>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
                <div className="flex-1 min-w-0">
                  <label htmlFor="stage-title" className="text-sm font-semibold">關卡名稱</label>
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
                  label={activeStage.isFinalStage ? '最終關 · 集滿其他徽章才解鎖'
                    : bp.stages.length < 2 ? '設為最終關（至少兩關）' : bp.hasFinalStage ? '取代原最終關' : '設為最終關'} />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="stage-place" className="text-sm font-semibold">地點備註</label>
                <input
                  id="stage-place"
                  type="text"
                  className="field-input"
                  value={activeStage.locationNote}
                  placeholder="例如：舊圖書館二樓西側紅磚迴廊公告欄"
                  onChange={(e) => updateStage({ locationNote: e.target.value })}
                />
              </div>

              <div className="stage-points grid gap-2">
                  <label>徽章稱號
                    <input
                      type="text"
                      className="field-input"
                      value={activeStage.badgeConfig.label}
                      onChange={(e) =>
                        updateStage({ badgeConfig: { ...activeStage.badgeConfig, label: e.target.value } })
                      }
                    />
                  </label>
                  <label>基礎分
                    <input
                      type="number"
                      min={0}
                      className="field-input tabular-nums"
                      value={activeStage.baseScore}
                      onChange={(e) => updateStage({ baseScore: Number(e.target.value) || 0 })}
                    />
                  </label>
                  <label>首通加分
                    <input
                      type="number"
                      min={0}
                      className="field-input tabular-nums"
                      value={activeStage.firstBloodBonus}
                      onChange={(e) => updateStage({ firstBloodBonus: Number(e.target.value) || 0 })}
                    />
                  </label>
              </div>

            </>
          )}
          {activeStage && section === '抵達' && <>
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
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'QR_CODE', label: '掃描現場 QR' },
                      { id: 'LOCATION_CODE', label: '輸入地點暗號' },
                      { id: 'SELF_CONFIRM', label: '自行確認' },
                    ] satisfies { id: ArrivalMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={activeStage.arrivalMode === mode.id}
                      onClick={() => updateStage({ arrivalMode: mode.id,
                        arrivalCode: mode.id === 'LOCATION_CODE' && (!activeStage.arrivalCode.trim() || activeStage.arrivalCode.trim().toUpperCase() === 'CODE')
                          ? generateCode() : activeStage.arrivalCode })}
                      className={`p-1 text-sm rounded-[var(--radius-sm)] border cursor-pointer ${
                        activeStage.arrivalMode === mode.id
                          ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)] font-bold'
                          : 'bg-[var(--surface)] border-[var(--border-strong)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                {activeStage.arrivalMode === 'QR_CODE' && <Link className="print-link" to={`/host/print/${bp.id}`} state={printPosition}>列印關卡 QR Code</Link>}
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

          </>}
          {activeStage && section === '題目' && <div className="flex flex-col gap-2">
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
                      線索附件（{activeStage.mediaAttachments.length}）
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
                      onChange={event => updateInputs({ linkTitle: event.target.value })}
                    />
                    <input
                      type="url"
                      className="field-input flex-1 min-w-[160px] min-h-[34px] text-xs font-mono-code"
                      placeholder="https://..."
                      value={newLinkUrl}
                      onChange={event => updateInputs({ linkUrl: event.target.value })}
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
                        updateInputs({ linkTitle: '', linkUrl: '' });
                      }}
                    >
                      <Link2 size={13} />
                      新增連結
                    </button>
                  </div>
                </div>
              </div>}

          {activeStage && section === '答案' && <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">題型與正解</span>
                  {activeStage.questionType === 'PASSWORD' && <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('acceptedAnswers')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 補全答案
                  </button>}
                </div>
                <select
                  aria-label="題型"
                  className="field-input"
                  value={activeStage.questionType}
                  onChange={event => {
                    const questionType = event.target.value;
                    if (questionType === 'PASSWORD' || questionType === 'SINGLE_CHOICE' || questionType === 'MULTI_CHOICE') {
                      updateStage({ questionType });
                    }
                  }}
                >
                  <option value="PASSWORD">文字／數字密碼題</option>
                  <option value="SINGLE_CHOICE">單選題</option>
                  <option value="MULTI_CHOICE">多選題</option>
                </select>

                {(activeStage.questionType === 'SINGLE_CHOICE' || activeStage.questionType === 'MULTI_CHOICE') && (
                  <div className="surface-muted p-3 rounded-[var(--radius-sm)] border border-[var(--border)] flex flex-col gap-2">
                    {singleChoice && activeStage.acceptedAnswers.length > 1 && <p role="alert" className="entry-error">單選只能有一個正解，請重選。</p>}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        className="field-input text-sm"
                        aria-label="新選項文字"
                        placeholder="新選項文字"
                        value={newChoiceText}
                        onChange={event => updateInputs({ choice: event.target.value })}
                      />
                      <button
                        type="button"
                        className="btn-outline text-sm shrink-0"
                        disabled={!newChoiceText.trim() || activeStage.choices.includes(newChoiceText.trim())}
                        onClick={() => {
                          updateStage({ choices: [...activeStage.choices, newChoiceText.trim()] });
                          updateInputs({ choice: '' });
                        }}
                      >
                        新增選項
                      </button>
                    </div>
                    {activeStage.choices.includes(newChoiceText.trim()) && <p role="alert">這個選項已存在。</p>}
                    {activeStage.choices.map((choice, idx) => {
                      const isCorrect = choiceAnswers.includes(choice) && (!singleChoice || activeStage.acceptedAnswers.length === 1);
                      return (
                        <div key={`${choice}-${idx}`} className="flex flex-wrap items-center gap-2 border-b border-[var(--border)]">
                          <span className="min-w-0 flex-[1_1_5rem]">{choice}</span>
                          <label className={`inline-flex items-center gap-2 cursor-pointer text-sm ${isCorrect ? 'font-bold text-[var(--success)]' : ''}`}>
                            <input
                              type={singleChoice ? 'radio' : 'checkbox'}
                              name="correct-choice"
                              aria-label={`正確答案：${choice}`}
                              checked={isCorrect}
                              onChange={() => updateStage({
                                acceptedAnswers: singleChoice ? [choice]
                                  : isCorrect ? choiceAnswers.filter(answer => answer !== choice)
                                  : [...choiceAnswers, choice],
                              })}
                            />
                            正確答案
                          </label>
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
                  </div>
                )}

                {activeStage.questionType === 'PASSWORD' && <div className="flex flex-wrap gap-2">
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
                </div>}

                {activeStage.questionType === 'PASSWORD' && <div className="flex gap-2">
                  <input
                    type="text"
                    className="field-input"
                    placeholder="正確答案"
                    aria-label="新增可接受答案"
                    value={newAnswerText}
                    onChange={event => updateInputs({ answer: event.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && newAnswerText.trim()) {
                        e.preventDefault();
                        updateStage({ acceptedAnswers: [...activeStage.acceptedAnswers, newAnswerText.trim()] });
                        updateInputs({ answer: '' });
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-outline shrink-0"
                    disabled={!newAnswerText.trim()}
                    onClick={() => {
                      if (!newAnswerText.trim()) return;
                      updateStage({ acceptedAnswers: [...activeStage.acceptedAnswers, newAnswerText.trim()] });
                      updateInputs({ answer: '' });
                    }}
                  >
                    新增答案
                  </button>
                </div>}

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
                        <label htmlFor="answer-slots" className="text-sm text-[var(--ink-muted)]">格數（預設依首個答案）</label>
                        <input
                          id="answer-slots"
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
                        顯示 {slotInfo.slotCount} 格，可輸入到 {slotInfo.maxAcceptedLength} 字。
                      </p>
                    )}
                  </div>
                )}

                <details><summary>答案比對規則</summary>
                <div className="flex flex-wrap gap-4 text-sm">
                  {(
                    [
                      { key: 'ignoreCase', label: '忽略大小寫' },
                      { key: 'ignoreWhitespace', label: '忽略字間空白' },
                      { key: 'normalizeFullWidth', label: '全半形一致' },
                      { key: 'ignorePunctuation', label: '忽略標點與符號' },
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
                </details>
              </div>}

          {activeStage && section === '提示' && <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">漸進式提示</span>
                  <button type="button" className="btn-outline text-xs min-h-[34px] px-2.5" onClick={() => triggerFieldAssist('puzzleHints')}>
                    <Sparkles size={14} className="text-[var(--primary)]" />
                    AI 切分三段提示
                  </button>
                </div>
                <HintEditor hints={hints} selected={selectedHint} onSelect={setHintIndex}
                  onChange={puzzleHints => updateStage({ puzzleHints })} />
              </div>}

          {activeStage && section === '過關' && <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stage-explanation" className="text-sm font-semibold">解答解析</label>
                  <textarea
                    id="stage-explanation"
                    rows={2}
                    className="field-input text-sm"
                    value={activeStage.explanation}
                    onChange={(e) => updateStage({ explanation: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="stage-story" className="text-sm font-semibold">過關故事</label>
                  <textarea
                    id="stage-story"
                    rows={2}
                    className="field-input text-sm"
                    value={activeStage.storyFragment}
                    onChange={(e) => updateStage({ storyFragment: e.target.value })}
                  />
                </div>
              </div>}
          {activeStage && section === 'AI 助手' && <>
          <Suspense fallback={<aside role="status" className="p-5">正在載入 AI 助手…</aside>}>
          <AiCopilotPanel
            blueprint={bp}
            stage={activeStage}
            activeTab={aiTab}
            onTabChange={setAiTab}
            assistResult={assistResult?.answersDraft && activeStage.questionType !== 'PASSWORD' ? null : assistResult}
            assistLoading={assistLoading}
            assistError={assistError}
            onAssist={triggerFieldAssist}
            onRetry={() => assistField && triggerFieldAssist(assistField)}
            preflight={issues}
            onJump={jumpToIssue}
            onPublish={() => navigate('/host/dashboard')}
            qaError={qaError}
            onApplyText={(text) => {
              if (assistField === 'routeRiddle') updateStage({ routeRiddle: text });
              else if (assistField === 'questionContent') updateStage({ questionContent: text });
              else if (assistField === 'locationCode') updateStage({ arrivalCode: text });
              setSection(assistField === 'questionContent' ? '題目' : '抵達');
            }}
            onApplyHints={hints => {
              const existing = activeStage.puzzleHints;
              setHintIndex(existing.length);
              updateStage({ puzzleHints: [...existing, ...hints.map((hint, index) => ({
                id: generateId('h'), orderIndex: existing.length + index, ...hint,
              }))] });
              setAssistResult(null);
              setSection('提示');
            }}
            onApplyAnswers={(answers) => {
              updateStage({
                acceptedAnswers: Array.from(new Set([...activeStage.acceptedAnswers, ...answers])),
              });
              setSection('答案');
            }}
            onUpdateProps={update => setBp(current => current.stages.some(stage => stage.id === activeStage.id)
              ? { ...current, props: update(current.props) } : current)}
            qaReport={qaResult?.source === bp ? qaResult.report : null}
            qaLoading={qaLoading}
            onRunQa={handleRunQa}
          />
          </Suspense>
          </>}
          </section>
        </main>
        <figure className="skin-proof surface-panel" aria-label="玩家預覽">
          {notice && <p className="studio-toast" role="status">{notice}</p>}
          <img src={themeArt[bp.themeId]} alt=""/>
          <ReadingProvider preview>
            <figcaption>
              <span><small>玩家預覽 · {THEMES[bp.themeId].name}</small>
                <strong><ReadingTitle>{section === '劇本' ? bp.title || '未命名劇本' : activeStage ? stageLabel(activeStage) : ''}</ReadingTitle></strong>
              </span>
              <ZhuyinButton compact/>
            </figcaption>
            <div className="preview-content" key={`${activeStage?.id}:${section}:${section === '提示' ? selectedHint : ''}`}>
              {section === '劇本' ? <>
                <p><Reading>{bp.description.trim() || '填寫劇本簡介後，這裡會顯示冒險故事。'}</Reading></p>
                <p><Reading>共 {bp.stages.length} 關 · 限時 {Math.round(bp.timeLimitSec / 60)} 分鐘</Reading></p>
              </> : activeStage && <>
                {(section === '關卡' || section === '抵達') && <>
                  <h3><Reading>目的地謎語</Reading></h3>
                  <p><Reading>{activeStage.routeRiddle.trim() || '尚未填寫目的地謎語'}</Reading></p>
                  <p><Reading>{arrivalInstructions[activeStage.arrivalMode]}</Reading></p>
                </>}
                {section === '提示' && (previewHint ? <p>
                  <Reading>{previewHint.title.trim() || `提示 ${selectedHint + 1}`} · {previewHint.penaltyPoints ? `扣 ${previewHint.penaltyPoints} 分` : '免費'}</Reading>
                  <br/><Reading>{previewHint.content}</Reading>
                </p> : <p><Reading>本關沒有提示</Reading></p>)}
                {section === '過關' && <><h3><Reading>挑戰成功</Reading></h3><p><Reading>{activeStage.storyFragment}</Reading></p><p><Reading>{activeStage.explanation}</Reading></p></>}
                {['關卡', '題目', '答案', 'AI 助手'].includes(section) && <>
                  <h3><Reading>解謎挑戰</Reading></h3>
                  <p><Reading>{activeStage.questionContent.trim() || '尚未填寫題目'}</Reading></p>
                  {activeStage.questionType === 'PASSWORD'
                    ? <p><Reading>{activeStage.answerInputMode === 'BOXED' && slotInfo?.slotCount ? `輸入答案 · ${slotInfo.slotCount} 格` : '輸入答案'}</Reading></p>
                    : activeStage.choices.map(choice => <p className="preview-option" key={choice}><Reading>{choice}</Reading></p>)}
                </>}
              </>}
            </div>
            <div className="preview-reward">
              {section === '劇本' ? <>
                <strong><Reading>探險徽章</Reading></strong>
                <div className="preview-badges">{bp.stages.map(stage =>
                  <BadgeEmblem key={stage.id} badge={stage.badgeConfig} themeId={bp.themeId} size="sm" unlocked/>
                )}</div>
              </> : activeStage && <>
                <BadgeEmblem badge={activeStage.badgeConfig} themeId={bp.themeId} size="lg" unlocked/>
                <strong><Reading>{activeStage.badgeConfig.label}</Reading></strong>
                <span><Reading>過關 {activeStage.baseScore} 分 · 首通 +{activeStage.firstBloodBonus}</Reading></span>
              </>}
            </div>
          </ReadingProvider>
        </figure>
      </div>
    </div>
  );
}

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  CalendarDays,
  Copy,
  Download,
  Ellipsis,
  LogOut,
  MonitorPlay,
  Play,
  Plus,
  Printer,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { backend } from '../../services/backend';
import { providerBase } from '../../services/modelProbe';
import { errorMessage, useAction } from '../../lib/useAction';
import { importBlueprintJson, prepareNewBlueprint } from '../../services/importBlueprint';
import { applyTheme, THEMES } from '../../themes/themes';
import { createSeedBlueprint } from '../../data/seedBlueprint';
import { downloadTextFile, presetTeamError } from '../../lib/gameLogic';
import { blankBlueprint, blueprintDescription, publishIssues } from '../../lib/blueprint';
import type { GameBlueprint, HostAccount, HostAiSettings, PlayMode, RoomSession, TeamRule } from '../../types/domain';
import { HostSession } from '../auth/HostSession';
import { HostLoading } from '../../components/ui/HostLoading';
import { ModelSettings } from './ModelSettings';
import { defaultAiPrompts } from '../../services/aiPrompts';
import { HostRegistrationSwitch } from './HostRegistrationSwitch';
import { extraDrafts, readDraft, sameContent } from './studioDraft';
import { displayTime } from './studioTime';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { SwitchControl } from '../../components/ui/SwitchControl';
import { LibraryBar } from '../../components/ui/LibraryBar';
import '../../styles/host.css';

interface Library {
  owner: HostAccount;
  blueprints: GameBlueprint[];
  rooms: RoomSession[];
}

type LocalDraft = NonNullable<ReturnType<typeof readDraft>>;
type DeleteTarget =
  | { kind: 'draft'; copy: LocalDraft }
  | { kind: 'blueprint'; saved: GameBlueprint; copy: LocalDraft | null };

let lastLibrary: Library | null = null;

const archiveKey = (blueprint: GameBlueprint) => `studio:archived:${blueprint.ownerId}:${blueprint.id}`;
const staleDraft = (timestamp: number) => Date.now() - timestamp >= 30 * 86400000;
const staleNotice = '草稿已滿 30 天，內容可能過期，請確認是否保留。';

function libraryCard(saved: GameBlueprint) {
  let record;
  let archived = false;
  try {
    archived = localStorage.getItem(archiveKey(saved)) === '1';
    record = readDraft(saved);
  } catch {}
  const preview = record && !sameContent(record.draft, saved) ? record.draft : saved;
  const issues = preview === saved ? publishIssues(saved) : [];
  const draft = preview !== saved || issues.length > 0;
  const blocker = issues.find(issue => issue.finding?.field === 'acceptedAnswers') ?? issues.find(issue => issue.finding);
  const stale = draft && staleDraft(preview !== saved && record ? record.backedUpAt : Date.parse(saved.updatedAt));
  return { saved, preview, archived, draft, stale, blocker, copy: record ?? null };
}

function libraryTitle(blueprint: GameBlueprint) {
  return blueprint.title.trim() || `未命名劇本 · ${blueprint.id.slice(-4).toUpperCase()}`;
}

function libraryCodes(cards: ReturnType<typeof libraryCard>[]) {
  const names = new Map<string, Set<string>>();
  for (const { saved, preview } of cards) {
    for (const blueprint of [saved, preview]) {
      const title = libraryTitle(blueprint);
      const ids = names.get(title) ?? new Set<string>();
      ids.add(blueprint.id);
      names.set(title, ids);
    }
  }
  const codes = new Map<string, string>();
  for (const ids of names.values()) {
    if (ids.size < 2) continue;
    const members = [...ids];
    let length = 4;
    while (new Set(members.map(id => id.slice(-length))).size < ids.size) length++;
    for (const id of members) codes.set(id, id.slice(-Math.max(length, codes.get(id)?.length ?? 0)));
  }
  return codes;
}

function DraftNotice({ ownerId, drafts, onDelete }: {
  ownerId: string;
  drafts: ReturnType<typeof extraDrafts>;
  onDelete: (copy: LocalDraft) => void;
}) {
  const navigate = useNavigate();
  const key = `studio:dismissed-drafts:${ownerId}`;
  const version = JSON.stringify(drafts.map(item => [item.key, item.backedUpAt]).sort());
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(key); } catch { return null; }
  });
  if (dismissed === version) return <button className="entry-link self-start" onClick={() => setDismissed(null)}>查看本機草稿（{drafts.length}）</button>;
  return <aside className="draft-notice" aria-label="本機草稿提醒">
    <button type="button" className="float-right grid place-items-center" aria-label="關閉草稿提醒" onClick={() => {
      setDismissed(version);
      try { localStorage.setItem(key, version); } catch {}
    }}><X size={18}/></button>
    {drafts.map(copy => <div className="flex flex-wrap items-center gap-2" key={copy.key}>
      <strong>{libraryTitle(copy.draft)} · 共 {copy.draft.stages.length} 關 · 備份 {displayTime.format(copy.backedUpAt)}</strong>
      {staleDraft(copy.backedUpAt) && <span>{staleNotice}</span>}
      <button className="entry-link" onClick={() => navigate(`/host/studio/${copy.draft.id}${copy.branch ? `?draft=${encodeURIComponent(copy.branch)}` : ''}`)}>還原本機草稿</button>
      <button className="entry-link draft-delete" onClick={() => onDelete(copy)}><Trash2 size={15}/>刪除本機草稿</button>
    </div>)}
  </aside>;
}

function buildFreshSeedBlueprint(ownerId: string) {
  return prepareNewBlueprint(createSeedBlueprint(ownerId), ownerId);
}

export function HostDashboardPage() {
  return <HostSession page="dashboard"><Dashboard /></HostSession>;
}

function Dashboard() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const showRooms = params.get('view') === 'rooms';
  const { pending, run } = useAction();
  const [library, setLibrary] = useState<Library | null>(null);
  const recoverable = useMemo(() => library ? extraDrafts(library.owner.id, library.blueprints) : [], [library]);
  const cards = useMemo(() => library?.blueprints.map(libraryCard) ?? [], [library]);
  const codes = useMemo(() => libraryCodes(cards), [cards]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [openMenu, setOpenMenu] = useState<HTMLDetailsElement | null>(null);
  const [filter, setFilter] = useState('active');
  const [sort, setSort] = useState('updatedAt');
  const [deletion, setDeletion] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const { pending: deleting, run: remove } = useAction(failure => setDeleteError(errorMessage(failure)));
  const [publishError, setPublishError] = useState('');
  const { pending: publishing, run: publish } = useAction(failure => setPublishError(errorMessage(failure)));
  const [seeding, setSeeding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createRoomBp, setCreateRoomBp] = useState<GameBlueprint | null>(null);
  const [playMode, setPlayMode] = useState<PlayMode>('TEAM');
  const [teamRule, setTeamRule] = useState<TeamRule>('PRESET_SELECT');
  const [presetTeamsText, setPresetTeamsText] = useState('微風小隊\n星辰小隊\n松林探險隊\n鐘樓守護者');
  const presetNames = presetTeamsText.split(/[\r\n\u0085\u2028\u2029]+/).map(name => name.trim()).filter(Boolean);
  const hasPresetTeams = playMode === 'TEAM' && teamRule === 'PRESET_SELECT';
  const teamError = hasPresetTeams ? presetTeamError(presetNames) : '';
  const [allowSplitTeam, setAllowSplitTeam] = useState(true);
  const [allowLateJoin, setAllowLateJoin] = useState(true);
  const [timeLimitMin, setTimeLimitMin] = useState(60);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiSettings, setAiSettings] = useState<HostAiSettings | null>(null);
  const closeAi = () => {
    setAiOpen(false);
    setAiSettings(null);
  };

  const reload = () => {
    setLoading(true);
    setLoadError('');
    setRevision(value => value + 1);
  };

  useLayoutEffect(() => {
    if (!openMenu) return;
    const panel = openMenu.querySelector(':scope > div');
    const reveal = () => panel?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const closeOutside = (event: PointerEvent) => {
      if (!event.composedPath().includes(openMenu)) openMenu.open = false;
    };
    reveal();
    window.addEventListener('resize', reveal);
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      window.removeEventListener('resize', reveal);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [openMenu]);

  useEffect(() => {
    applyTheme('campus');
    let active = true;
    async function load() {
      setLibrary(null);
      const account = backend.getHostAccount().then(host => {
        if (!active) return null;
        if (!host?.isApproved) {
          lastLibrary = null;
          navigate('/host', { replace: true });
          return null;
        }
        if (lastLibrary && (lastLibrary.owner.id !== host.id || lastLibrary.owner.email !== host.email)) lastLibrary = null;
        setLibrary(lastLibrary);
        return host;
      });
      const [host, [scripts, sessions]] = await Promise.all([account, Promise.allSettled([backend.listBlueprints(), backend.listRooms()])]);
      if (!active || !host) return;
      const blueprints = scripts.status === 'fulfilled' ? scripts.value : lastLibrary?.blueprints;
      const rooms = sessions.status === 'fulfilled' ? sessions.value : lastLibrary?.rooms;
      const errors = [scripts, sessions].flatMap(result => result.status === 'rejected' ? [errorMessage(result.reason)] : []);
      if (!blueprints || !rooms) throw new Error(errors.join('；'));
      setLoadError(errors.join('；'));
      const seedFlagKey = `campus_escape_seeded_${host.id}`;
      if (!lastLibrary && !blueprints.length && !localStorage.getItem(seedFlagKey)) {
        const seeded = await backend.saveBlueprint(buildFreshSeedBlueprint(host.id), 'insert');
        localStorage.setItem(seedFlagKey, '1');
        if (!active) return;
        blueprints.push(seeded);
      }
      lastLibrary = { owner: host, blueprints, rooms };
      setLibrary(lastLibrary);
      setLoading(false);
    }
    load().catch(error => {
      if (!active) return;
      setLoading(false);
      setLoadError(errorMessage(error));
    });
    return () => { active = false; };
  }, [navigate, revision]);

  useEffect(() => {
    if (!aiOpen) return;
    let active = true;
    backend.getAiSettings().then(settings => {
      if (active) setAiSettings(settings);
    }).catch(error => {
      if (active) {
        setAiOpen(false);
        alert(errorMessage(error));
      }
    });
    return () => { active = false; };
  }, [aiOpen]);

  if (creating) return <HostLoading page="studio"/>;
  if (loading) return <HostLoading page="dashboard" updating={!!library}/>;

  const notice = loadError && (
    <div role="alert" className="flex flex-wrap items-center justify-center gap-3">
      <p>後台載入失敗：{loadError}{library && ' 未能更新的部分顯示上次的資料。'}</p>
      <button type="button" className="btn-outline" onClick={reload}>重新載入</button>
    </div>
  );
  if (!library) return <main className="p-6">{notice}</main>;
  const { owner: { id: ownerId }, blueprints, rooms } = library;
  const subtitle = (blueprint: GameBlueprint) => <>
    <time dateTime={blueprint.createdAt}>建立 {displayTime.format(new Date(blueprint.createdAt))}</time> · 共 {blueprint.stages.length} 關
    {codes.has(blueprint.id) && ` · #${codes.get(blueprint.id)}`}
  </>;
  const updateScripts = (next: GameBlueprint[]) => {
    if (lastLibrary?.owner.id !== ownerId || lastLibrary.owner.email !== library.owner.email) return;
    lastLibrary = { ...library, blueprints: next };
    setLibrary(lastLibrary);
    reload();
  };
  const search = query.trim().toLocaleLowerCase();
  const visible = cards.filter(({ archived, draft }) => {
    if (filter === 'archived') return archived;
    return !archived && (filter === 'active' || (filter === 'draft' ? draft : !draft));
  }).filter(({ saved, preview }) => [preview, saved].some(blueprint =>
    `${libraryTitle(blueprint)} ${blueprintDescription(blueprint)}`.toLocaleLowerCase().includes(search)))
    .sort((first, second) => {
      if (sort === 'title') return libraryTitle(first.preview).localeCompare(libraryTitle(second.preview), 'zh-TW');
      const date = sort === 'createdAt' ? 'createdAt' : 'updatedAt';
      return Date.parse(second.saved[date]) - Date.parse(first.saved[date]);
    });

  const requestDeletion = (target: DeleteTarget) => {
    document.activeElement?.closest('.journal-menu')?.querySelector('summary')?.focus();
    setDeleteError('');
    setDeletion(target);
  };

  const deleteSelected = async (target: DeleteTarget) => {
    setDeleteError('');
    const { copy } = target;
    if (target.kind === 'draft') {
      if (localStorage.getItem(target.copy.key) !== target.copy.raw) {
        setLibrary({ ...library });
        throw new Error('本機草稿已更新，請取消後重新確認。');
      }
      localStorage.removeItem(target.copy.key);
      setLibrary({ ...library });
    } else {
      await backend.deleteBlueprint(target.saved.id);
      updateScripts(blueprints.filter(script => script.id !== target.saved.id));
      if (copy && localStorage.getItem(copy.key) === copy.raw) localStorage.removeItem(copy.key);
      localStorage.removeItem(archiveKey(target.saved));
    }
    setDeletion(null);
  };

  const handleImportDemoBlueprint = async () => {
    setSeeding(true);
    try {
      const created = await backend.saveBlueprint(buildFreshSeedBlueprint(ownerId), 'insert');
      updateScripts([created, ...blueprints]);
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateBlueprint = async () => {
    setCreating(true);
    try {
      const created = await backend.saveBlueprint(blankBlueprint(ownerId), 'insert');
      await navigate(`/host/studio/${created.id}`);
    } catch (error) {
      setCreating(false);
      throw error;
    }
  };

  const handleImportJson = async (file: File) => {
    try {
      const imported = await importBlueprintJson(await file.text(), ownerId, backend);
      updateScripts([imported, ...blueprints]);
    } catch (error) {
      alert(error instanceof SyntaxError ? 'JSON 格式錯誤，無法匯入劇本。' :
        error instanceof Error ? error.message : '匯入失敗，請確認劇本格式與連線狀態。');
    }
  };

  const handleCreateRoom = async () => {
    if (!createRoomBp) return;
    setPublishError('');
    if (!Number.isInteger(timeLimitMin) || timeLimitMin < 5 || timeLimitMin > 240) throw new Error('請輸入 5 至 240 分鐘的整數。');
    const room = await backend.createRoom({
      blueprintId: createRoomBp.id,
      playMode,
      teamRule,
      presetTeamNames: hasPresetTeams ? presetNames : undefined,
      allowSplitTeam,
      allowLateJoin,
      timeLimitSec: timeLimitMin * 60,
    });
    setCreateRoomBp(null);
    navigate(`/host/room/${room.id}`);
  };

  return (
    <div className="host-library min-h-dvh flex flex-col">
      <LibraryBar>
        <button type="button" className="btn-outline text-sm" onClick={() => setAiOpen(true)}>
          <Settings size={16} />AI 與金鑰設定
        </button>
        <button type="button" className="btn-outline text-sm" disabled={pending} onClick={() => run(async () => {
          await backend.signOutHost();
          lastLibrary = null;
        })}>
          <LogOut size={16} />登出
        </button>
      </LibraryBar>

      {notice && <div className="px-4 pt-4 text-center text-sm">{notice}</div>}
      <main className="library-main">
        <div className="flex flex-wrap items-center justify-between gap-x-6">
          <nav aria-label="主持人工作區" className="auth-modes library-modes">
            <button type="button" aria-pressed={!showRooms} onClick={() => setParams({}, { replace: true })}><BookOpen size={18}/>劇本庫</button>
            <button type="button" aria-pressed={showRooms} onClick={() => setParams({ view: 'rooms' }, { replace: true })}><CalendarDays size={18}/>活動場次（{rooms.length}）</button>
          </nav>
          {library.owner.isAdmin && backend.hostRegistration && <HostRegistrationSwitch service={backend.hostRegistration} />}
        </div>
        {!showRooms ? <section className="flex flex-col gap-4">
          <div className="library-intro">
            <div>
              <h1 className="field-heading">我的劇本</h1>
            </div>
            <div className="library-tools">
              <button type="button" className="btn-outline text-sm" disabled={seeding || pending} onClick={() => run(handleImportDemoBlueprint)}>
                <BookOpen size={16} />
                {seeding ? '正在匯入…' : '匯入範例劇本'}
              </button>
              <label className="btn-outline text-sm cursor-pointer">
                <Upload size={16} />
                匯入 JSON
                <input
                  type="file"
                  accept="application/json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) run(() => handleImportJson(file));
                  }}
                />
              </label>
              <button type="button" className="btn-primary text-sm" disabled={pending} onClick={() => run(handleCreateBlueprint)}>
                <Plus size={16} />
                新增劇本
              </button>
            </div>
          </div>

          {recoverable.length > 0 && <DraftNotice key={ownerId} ownerId={ownerId} drafts={recoverable} onDelete={copy => requestDeletion({ kind: 'draft', copy })}/>}
          {blueprints.length > 0 && <div className="library-filters">
            <input type="search" className="field-input" aria-label="搜尋劇本" placeholder="搜尋標題或簡介" value={query} onChange={event => setQuery(event.target.value)} />
            <select className="field-input" aria-label="劇本篩選" value={filter} onChange={event => setFilter(event.target.value)}>
              <option value="active">未封存</option>
              <option value="draft">草稿</option>
              <option value="ready">可發布</option>
              <option value="archived">已封存（本機）</option>
            </select>
            <select className="field-input" aria-label="劇本排序" value={sort} onChange={event => setSort(event.target.value)}>
              <option value="updatedAt">最近修改</option>
              <option value="createdAt">最近建立</option>
              <option value="title">依標題</option>
            </select>
          </div>}
          {!loadError && !blueprints.length && !recoverable.length && <p className="empty-note">劇本庫還是空的。</p>}
          {!loadError && blueprints.length > 0 && !visible.length && (filter === 'active' && !search && cards.every(card => card.archived)
            ? <p role="status">所有劇本都已在本機封存。<button className="btn-outline" onClick={() => setFilter('archived')}>查看已封存劇本</button></p>
            : <p role="status">找不到符合的劇本。<button className="btn-outline" onClick={() => { setQuery(''); setFilter('active'); }}>重設篩選</button></p>)}
          <div className="journal-shelf">
            {visible.map(({ saved, preview: bp, archived, draft, stale, blocker, copy }) => {
              const theme = THEMES[bp.themeId];
              const localDraft = bp !== saved;
              const description = blueprintDescription(bp);
              const published = rooms.some(room => room.blueprintId === bp.id && room.blueprintSnapshot.updatedAt === bp.updatedAt);
              const edit = () => navigate(`/host/studio/${bp.id}`);
              const toggleArchive = () => run(async () => {
                if (archived) localStorage.removeItem(archiveKey(saved));
                else localStorage.setItem(archiveKey(saved), '1');
                setLibrary({ ...library });
              });
              return (
                <article key={bp.id} className="journal surface-panel p-5 flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="journal-status">{archived && '已封存 · '}{localDraft ? '本機草稿待還原' : draft ? '草稿' : published ? '已發布' : '可發布'}</span>
                      <h2 className="font-bold text-xl">{libraryTitle(bp)}</h2>
                      <p className="journal-subtitle">{subtitle(bp)}</p>
                    </div>
                    <span
                      className="journal-bookmark"
                      style={{ backgroundColor: theme.previewPrimary }}
                      title={theme.name}
                    />
                  </div>
                  <div className="journal-dates">
                    <span>{theme.name} · 限時 {Math.round(bp.timeLimitSec / 60)} 分鐘</span>
                    <time dateTime={saved.updatedAt}>{localDraft ? '上次儲存' : '修改'} {displayTime.format(new Date(saved.updatedAt))}</time>
                  </div>
                  {stale && <p className="text-sm text-[var(--warning)]">{staleNotice}</p>}
                  {description && <p className="text-sm text-[var(--ink-muted)] line-clamp-2">{description}</p>}
                  {!archived && blocker && <div className="grid gap-1">
                    <button type="button" className="btn-outline" disabled aria-describedby={`blocked-${bp.id}`}>發布並建立房間</button>
                    <p id={`blocked-${bp.id}`} className="text-sm text-[var(--danger)]">無法發布：{blocker.message}</p>
                  </div>}
                  <div className="journal-tools mt-auto">
                    {archived ? <button className="btn-primary" onClick={toggleArchive}><ArchiveRestore size={16}/>取消封存</button>
                    : draft ? <button className="btn-primary" onClick={edit}><BookOpen size={16}/>{localDraft ? '還原本機草稿' : '繼續編輯'}</button> :
                    <button
                      type="button"
                      className="btn-primary text-sm"
                      onClick={() => {
                        setCreateRoomBp(bp);
                        setPublishError('');
                        setTimeLimitMin(Math.round(bp.timeLimitSec / 60));
                      }}
                    >
                      <Play size={15} />
                      發布並建立房間
                    </button>}
                    <details className="journal-menu" name="journal-actions" onToggle={event => {
                      const menu = event.currentTarget;
                      setOpenMenu(current => menu.open ? menu : current === menu ? null : current);
                    }} onKeyDown={event => {
                      if (event.key !== 'Escape') return;
                      event.currentTarget.open = false;
                      event.currentTarget.querySelector('summary')?.focus();
                    }} onBlur={event => {
                      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                    }}>
                    <summary className="btn-outline" title="更多操作"><Ellipsis size={20} aria-hidden="true"/><span className="sr-only">更多操作</span></summary>
                    <div>
                    {(!draft || archived) && <button type="button" className="btn-outline" onClick={edit}>
                      <BookOpen size={15}/>{localDraft ? '還原本機草稿' : '編輯'}
                    </button>}
                    {!draft && <button type="button" className="btn-outline text-sm" aria-label="列印道具包" onClick={() => navigate(`/host/print/${bp.id}`)}>
                      <Printer size={15} />列印
                    </button>}
                    <button
                      type="button"
                      className="btn-outline text-sm"
                      aria-label={localDraft ? '複製已儲存的劇本' : '複製劇本'}
                      disabled={pending}
                      onClick={() => run(async () => {
                        const duplicate = await backend.duplicateBlueprint(bp.id);
                        updateScripts([duplicate, ...blueprints]);
                      })}
                    >
                      <Copy size={15} />{localDraft ? '複製已存版' : '複製'}
                    </button>
                    <button
                      type="button"
                      className="btn-outline text-sm"
                      aria-label="匯出 JSON"
                      onClick={() => downloadTextFile(`${libraryTitle(bp)}.json`, JSON.stringify(bp, null, 2), 'application/json')}
                    >
                      <Download size={15} />{localDraft ? '匯出草稿' : '匯出'}
                    </button>
                    {!archived && <button type="button" className="btn-outline" onClick={toggleArchive}><Archive size={15}/>封存</button>}
                    {localDraft && copy && <button type="button" className="btn-outline draft-delete" disabled={pending} onClick={() => requestDeletion({ kind: 'draft', copy })}>
                      <Trash2 size={15}/>刪除本機草稿
                    </button>}
                    <button
                      type="button"
                      className="btn-outline draft-delete"
                      aria-label="刪除劇本"
                      disabled={pending}
                      onClick={() => requestDeletion({ kind: 'blueprint', saved, copy })}
                    >
                      <Trash2 size={15} />刪除劇本
                    </button>
                    {!archived && <p className="col-span-full text-sm text-[var(--ink-muted)]">封存只在此瀏覽器隱藏劇本，可從「已封存（本機）」取消封存。</p>}
                    </div>
                    </details>
                  </div>
                </article>
              );
            })}
          </div>
        </section> : <section className="flex flex-col gap-4">
          <h1 className="field-heading">房間與戰績</h1>
          {!rooms.length ? !loadError && <div className="empty-note grid gap-3">還沒有場次。
            <button className="btn-primary" onClick={() => setParams({}, { replace: true })}>選劇本開房</button>
          </div> :
          <div className="matrix-table-wrapper" tabIndex={0} role="region" aria-label="活動場次清單">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th>場次劇本</th>
                  <th>房間代碼</th>
                  <th>賽制</th>
                  <th>狀態</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rooms.map((rm) => (
                  <tr key={rm.id}>
                    <th>{rm.blueprintSnapshot.title}</th>
                    <td data-label="房間代碼" className="font-mono-code font-bold">{rm.roomCode}</td>
                    <td data-label="賽制">{rm.playMode === 'TEAM' ? '分組團隊賽' : '個人競速賽'}</td>
                    <td data-label="狀態">
                      <span className="text-sm px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--surface-muted)]">
                        {rm.status === 'WAITING'
                          ? '候場中'
                          : rm.status === 'PLAYING'
                          ? '進行中'
                          : rm.status === 'PAUSED'
                          ? '已暫停'
                          : '已結束'}
                      </span>
                    </td>
                    <td data-label="操作">
                      <div className="paired-actions">
                        <button type="button" className="btn-primary text-sm" onClick={() => navigate(`/host/room/${rm.id}`)}>
                          {rm.status === 'ENDED' || rm.status === 'ARCHIVED' ? '查看戰績' : '進入控場台'}
                        </button>
                        <button
                          type="button"
                          className="btn-outline text-sm"
                          onClick={() => navigate(`/projector/${rm.roomCode}`)}
                        >
                          <MonitorPlay size={15} />
                          大螢幕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </section>}
      </main>

      <ModalDialog open={!!deletion} busy={deleting} onClose={() => setDeletion(null)} title={deletion?.kind === 'draft' ? '刪除本機草稿？' : '刪除劇本？'}>
        {deletion && <div className="grid gap-4">
          {deletion.kind === 'draft'
            ? <p>只會刪除此瀏覽器中的草稿「{libraryTitle(deletion.copy.draft)}」，不影響已儲存的劇本或其他草稿。</p>
            : <p>將刪除劇本「{libraryTitle(deletion.saved)}」{deletion.copy && <>及本機草稿「{libraryTitle(deletion.copy.draft)}」</>}。已建立的場次不受影響。</p>}
          <p>{deletion.kind === 'draft' ? `備份 ${displayTime.format(deletion.copy.backedUpAt)}` : subtitle(deletion.saved)}</p>
          <strong>刪除後無法復原。</strong>
          {deleteError && <p role="alert" className="studio-alert">{deleteError}</p>}
          <div className="paired-actions">
            <button type="button" className="btn-outline" disabled={deleting} onClick={() => setDeletion(null)}>取消</button>
            <button type="button" className="btn-danger" disabled={deleting} onClick={() => remove(() => deleteSelected(deletion))}>{deleting ? '刪除中…' : '確認刪除'}</button>
          </div>
        </div>}
      </ModalDialog>

      {/* 建立房間彈窗 */}
      <ModalDialog open={Boolean(createRoomBp)} busy={publishing} onClose={() => setCreateRoomBp(null)} title={`發布並建立房間：${createRoomBp?.title ?? ''}`}>
        <fieldset className="min-w-0 flex flex-col gap-4" disabled={publishing}>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap justify-between gap-x-2 text-sm text-[var(--ink-muted)]">
              <span className="font-medium">賽制選擇</span>
              {createRoomBp && <span>{subtitle(createRoomBp)}</span>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['TEAM', 'SOLO'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlayMode(m)}
                  aria-pressed={playMode === m}
                  className={`min-h-[44px] rounded-[var(--radius-sm)] border font-medium cursor-pointer ${
                    playMode === m
                      ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)]'
                      : 'bg-[var(--surface)] border-[var(--border-strong)]'
                  }`}
                >
                  {m === 'TEAM' ? '分組團隊賽' : '個人競速賽'}
                </button>
              ))}
            </div>
          </div>

          {playMode === 'TEAM' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="team-rule" className="text-sm font-medium text-[var(--ink-muted)]">分組規則</label>
                <select id="team-rule" className="field-input" value={teamRule} onChange={(e) => setTeamRule(e.target.value as TeamRule)}>
                  <option value="PRESET_SELECT">主持人建隊，玩家選隊</option>
                  <option value="PLAYER_CREATE">玩家建隊或選隊</option>
                  <option value="HOST_RANDOM">主持人隨機分組</option>
                </select>
              </div>
              {teamRule === 'PRESET_SELECT' && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="team-list" className="text-sm font-medium text-[var(--ink-muted)]">隊名（每行一隊）</label>
                  <textarea
                    id="team-list"
                    rows={2}
                    aria-describedby="team-preview"
                    aria-invalid={!!teamError}
                    className="field-input"
                    value={presetTeamsText}
                    onChange={(e) => setPresetTeamsText(e.target.value)}
                  />
                  <div id="team-preview" data-warning={!!teamError || presetNames.length === 1}>
                    <span role="status">{presetNames.length} 隊{teamError ? ` · ${teamError}` : presetNames.length === 1 && ' · 多隊請換行'}</span>
                    <ul aria-label="預設隊伍">{presetNames.map((name, index) => <li key={index}>{name}</li>)}</ul>
                  </div>
                </div>
              )}
              <SwitchControl checked={allowSplitTeam} onChange={setAllowSplitTeam} label="允許隊員分頭闖關" />
            </>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="time-limit-min" className="text-sm font-medium text-[var(--ink-muted)]">
              本場限時（分鐘）
            </label>
            <input
              id="time-limit-min"
              type="number"
              min={5}
              max={240}
              className="field-input"
              value={timeLimitMin || ''}
              onChange={(e) => setTimeLimitMin(Number(e.target.value))}
            />
          </div>

          <SwitchControl checked={allowLateJoin} onChange={setAllowLateJoin} label="開賽後仍可加入" />
          {createRoomBp?.props.some(prop => prop.usageType !== 'BADGE' && !prop.fileUrl) &&
            <p role="status" className="question-note">部分道具尚未上傳成品。開房前請確認已按提示詞備妥實物或列印圖片。</p>}
          <p className="text-sm">發布後，修改劇本不影響本場。</p>

          {publishing && <div role="status">正在發布劇本並建立房間…<progress className="w-full" aria-label="建立房間中" /></div>}
          {publishError && <p role="alert" className="text-[var(--danger)]">無法建立房間：{publishError}</p>}
          <div className="publish-actions grid gap-2 pt-2 border-t border-[var(--border)]">
            <button type="button" className="btn-outline" disabled={publishing} onClick={() => setCreateRoomBp(null)}>
              取消
            </button>
            <button type="button" className="btn-primary" disabled={publishing || !!teamError} onClick={() => publish(handleCreateRoom)}>
              {publishing ? '建立中…' : '發布並建立房間'}
            </button>
          </div>
        </fieldset>
      </ModalDialog>

      {/* AI 與金鑰雙軌設定 */}
      <ModalDialog open={aiOpen} onClose={closeAi} title="AI 與金鑰設定">
        {aiOpen && !aiSettings && <p role="status">正在載入 AI 設定…</p>}
        {aiSettings && (
          <div className="flex flex-col gap-4">
            <div className="surface-muted p-3.5 text-sm border border-[var(--border)]">
              <p className="font-semibold">平台額度</p>
              <p className="text-[var(--ink-muted)] mt-0.5 tabular-nums">
                今日 {aiSettings.platformQuotaUsed} / {aiSettings.platformQuotaLimit} 次 · 用完可複製提示詞
              </p>
            </div>

            <SwitchControl
              checked={aiSettings.useByok}
              onChange={(v) => setAiSettings({ ...aiSettings, useByok: v })}
              label="使用自己的 AI 金鑰（自付費用）"
            />

            {aiOpen && aiSettings.useByok && <ModelSettings settings={aiSettings} change={setAiSettings}/>}

            <fieldset className="min-w-0 flex flex-col gap-3" disabled={pending}>
              <legend className="font-semibold mb-1">題目與道具提示詞</legend>
              <p className="question-note">儲存後套用至之後的 AI 生成。系統會自動帶入關卡資料和回傳格式，留白則使用預設值。</p>
              {([
                ['questionDraftPrompt', '產生題目草稿的提示詞'],
                ['propDesignPrompt', '設計道具提示詞的指令'],
              ] as const).map(([field, label]) => <div key={field}>
                <div className="question-row">
                  <label htmlFor={field} className="font-semibold text-sm">{label}</label>
                  <button type="button" className="question-action" aria-label={`還原${label}預設值`}
                    onClick={() => setAiSettings({ ...aiSettings, [field]: defaultAiPrompts[field] })}>還原預設</button>
                </div>
                <textarea className="field-input resize-y" id={field} rows={5} value={aiSettings[field]}
                  onChange={event => setAiSettings({ ...aiSettings, [field]: event.target.value })}/>
              </div>)}
            </fieldset>

            <div className="settings-actions flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button type="button" className="btn-outline" onClick={closeAi}>
                關閉
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={pending}
                onClick={() => run(async () => {
                  await backend.saveAiSettings({
                    ...aiSettings, apiKey: aiSettings.apiKey.trim(), model: aiSettings.model.trim(), reviewModel: aiSettings.reviewModel.trim(),
                    apiBaseUrl: aiSettings.useByok && aiSettings.provider === 'openai_compatible' ? providerBase(aiSettings) : aiSettings.apiBaseUrl,
                  });
                  closeAi();
                })}
              >
                儲存設定
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}

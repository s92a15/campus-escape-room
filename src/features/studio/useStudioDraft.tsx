import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router-dom';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { draftKey } from '../../lib/blueprint';
import { downloadTextFile, generateId } from '../../lib/gameLogic';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend } from '../../services/backend';
import type { GameBlueprint } from '../../types/domain';
import { DraftComparison } from './DraftComparison';
import { mergeBlueprint, readDraft, sameContent } from './studioDraft';

export function reconcileSave(current: GameBlueprint, submitted: GameBlueprint, saved: GameBlueprint) {
  if (current.id !== submitted.id || current.updatedAt !== submitted.updatedAt) return current;
  return current === submitted ? saved : { ...current, updatedAt: saved.updatedAt };
}

type SaveResult = { saved: GameBlueprint } | { latest: GameBlueprint | null };

async function saveVersion(submitted: GameBlueprint, base: GameBlueprint | null, retry = true): Promise<SaveResult> {
  try {
    return { saved: await backend.saveBlueprint(submitted, base ? 'update' : 'insert') };
  } catch (failure) {
    const stale = /版本衝突|劇本已更新或已刪除/.test(errorMessage(failure));
    const latest = await backend.getBlueprint(submitted.id).catch(() => {
      if (stale) throw new Error('暫時無法取得劇本庫版本，請稍後再儲存以比對內容。');
      throw failure;
    });
    if (latest && latest.ownerId !== submitted.ownerId) throw failure;
    if (latest && sameContent(latest, submitted)) return { saved: latest };
    if (latest?.updatedAt === base?.updatedAt && !stale) throw failure;
    if (retry && latest && base && sameContent(latest, base)) {
      return saveVersion({ ...submitted, updatedAt: latest.updatedAt }, latest, false);
    }
    return { latest };
  }
}

export function useStudioDraft(initial: GameBlueprint, missing: boolean, storageKey: string, unfinished: string[]) {
  const navigate = useNavigate();
  const [bp, setBp] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [record, setRecord] = useState(() => {
    try { return readDraft(initial, storageKey); } catch { return undefined; }
  });
  const recovery = useMemo(() => !missing && record && sameContent(record.draft, initial) ? null : record,
    [initial, missing, record]);
  const [conflict, setConflict] = useState<{ latest: GameBlueprint | null } | null>(() => {
    if (missing) return { latest: null };
    if (recovery && recovery.draft.updatedAt !== initial.updatedAt && !(recovery.base && sameContent(recovery.base, initial))) {
      return { latest: initial };
    }
    return null;
  });
  const [draftError, setDraftError] = useState(recovery === undefined ? '無法讀取本機草稿，請手動儲存。' : '');
  const [branched, setBranched] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const { pending: saving, run } = useAction(failure => setError(errorMessage(failure)));
  const current = useRef(bp);
  const previous = useRef(record?.raw ?? null);
  const key = useRef(storageKey);
  const serialized = useMemo(() => JSON.stringify(bp), [bp]);
  const savedContent = useMemo(() => JSON.stringify(baseline), [baseline]);
  const dirty = serialized !== savedContent;
  const pendingStage = bp.stages.findIndex(stage => unfinished.includes(stage.id));
  const unadded = pendingStage < 0 ? '' : `第 ${pendingStage + 1} 關有尚未加入的內容`;
  const needsConfirmation = dirty || saving || !!unadded;
  const leaving = useRef(false);
  const blocker = useBlocker(() => !leaving.current && needsConfirmation);
  const blocked = blocker.state === 'blocked';

  function store(value: string | null) {
    try {
      const existing = localStorage.getItem(key.current);
      if (existing !== previous.current && existing !== null && existing !== value) {
        if (value === null) return true;
        key.current = `${draftKey(initial)}:${generateId('branch')}`;
      }
      if (value === null) localStorage.removeItem(key.current);
      else if (value !== existing) {
        try { localStorage.setItem(key.current, value); }
        catch {
          value = recovery ? JSON.stringify(recovery.draft) : serialized;
          localStorage.setItem(key.current, value);
        }
      }
      previous.current = value;
      setBranched(value !== null && key.current !== storageKey);
      setDraftError('');
      return true;
    } catch {
      setDraftError('無法更新本機草稿，請手動儲存或匯出備份。');
      return false;
    }
  }

  const preserve = () => store(recovery?.raw ?? `{"draft":${serialized},"base":${savedContent},"backedUpAt":${Date.now()}}`);

  useLayoutEffect(() => {
    current.current = bp;
    if (leaving.current || recovery) return;
    if (!dirty) {
      if (previous.current !== null) store(null);
      return;
    }
    preserve();
    const protectDraft = (event: StorageEvent) => {
      if (!leaving.current && event.key === key.current && event.newValue !== previous.current) preserve();
    };
    window.addEventListener('storage', protectDraft);
    return () => window.removeEventListener('storage', protectDraft);
  }, [bp, dirty, recovery, serialized, savedContent, conflict]);

  useEffect(() => {
    if (!needsConfirmation) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [needsConfirmation]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!blocked) leaving.current = false;
    else if (!needsConfirmation) blocker.proceed();
  }, [blocked, needsConfirmation]);

  const save = () => run(async () => {
    setError('');
    setNotice('');
    const inserting = conflict?.latest === null;
    const submitted = recovery?.draft ?? bp;
    const result = await saveVersion(submitted, inserting ? null : baseline);
    if ('latest' in result) {
      setConflict(result);
      return;
    }
    const { saved } = result;
    setRecord(null);
    setConflict(null);
    setBp(latest => inserting ? saved : reconcileSave(latest, submitted, saved));
    setBaseline(saved);
    setNotice(current.current === bp ? '劇本已儲存' : '已儲存先前版本，還有新變更');
  });

  const backup = (source: GameBlueprint) => downloadTextFile(`${source.title || '未命名'}-草稿.json`, JSON.stringify(source), 'application/json');
  const draft = recovery?.draft;
  const local = draft ?? bp;
  const cancel = () => { if (blocked) blocker.reset(); };
  const returnToLibrary = () => {
    leaving.current = true;
    cancel();
    navigate('/host/dashboard', { replace: true });
  };
  const leaveWithDraft = () => {
    if (preserve()) returnToLibrary();
  };
  function resolve(choice: 'local' | 'merge' | 'discard') {
    const latest = conflict?.latest;
    if (!latest) {
      store(null);
      returnToLibrary();
      return;
    }
    const next = choice === 'discard' ? latest : choice === 'merge'
      ? mergeBlueprint(recovery ? recovery.base : baseline, local, latest)
      : { ...local, updatedAt: latest.updatedAt };
    cancel();
    setRecord(null);
    setConflict(null);
    setError('');
    setBaseline(latest);
    setBp(next);
  }
  const dialogs = <>
    {branched && !draftError && <p role="status" className="text-center">其他分頁也在編輯，本頁已另存一份本機草稿，可從劇本庫還原。</p>}
    {draftError && <div role="alert" className="studio-alert">{draftError}
      <button className="btn-outline" onClick={() => backup(local)}>匯出備份</button>
    </div>}
    {conflict && <ModalDialog open wide busy={saving} onClose={() => {
      if (recovery) leaveWithDraft();
      else { cancel(); setConflict(null); }
    }} lightDismiss={false} title={conflict.latest ? '版本衝突：劇本庫有新版' : '找不到已儲存的劇本'}>
      <div className="grid gap-3">
        <DraftComparison local={local} latest={conflict.latest} />
        {error && <p role="alert">{error}</p>}
        {draftError && <p role="alert">{draftError}</p>}
        {conflict.latest ? <>
          <p>{recovery && !recovery.base ? '舊草稿以本機為主，合併新版新增的關卡與道具。' : '雙方都改過的欄位以本機為主。'}確認後再儲存。</p>
          <div className="paired-actions">
            <button className="btn-primary" onClick={() => resolve('merge')}>合併變更</button>
            <button className="btn-outline" onClick={() => resolve('local')}>保留本機</button>
          </div>
        </> : <button className="btn-primary" disabled={saving} onClick={save}>還原並另存</button>}
        <div className="flex flex-wrap gap-2">
          <button className="btn-outline" onClick={() => backup(local)}>匯出草稿</button>
          <button className="btn-outline" disabled={saving || !!draftError} onClick={leaveWithDraft}>保留草稿並返回</button>
          <button className="btn-outline" disabled={saving} onClick={() => {
            if (confirm('確定放棄本機草稿？未儲存的變更將無法復原。')) resolve('discard');
          }}>放棄本機草稿</button>
        </div>
      </div>
    </ModalDialog>}
    {draft && !conflict && <ModalDialog open onClose={leaveWithDraft} lightDismiss={false} title="找到未儲存的本機草稿">
      <div className="grid gap-3">
        <p>「{draft.title || '未命名劇本'}」共 {draft.stages.length} 關。還原不會覆蓋已儲存版本。</p>
        <button className="btn-primary" onClick={() => { setBp({ ...draft, updatedAt: initial.updatedAt }); setRecord(null); }}>還原草稿</button>
        <button className="btn-outline" onClick={() => backup(draft)}>匯出草稿</button>
        <button className="btn-outline" onClick={leaveWithDraft}>保留草稿並返回</button>
        <button className="btn-outline" onClick={() => { store(null); setRecord(null); }}>捨棄本機草稿</button>
      </div>
    </ModalDialog>}
    {blocked && !conflict && <ModalDialog open onClose={cancel} lightDismiss={false} title="尚有未儲存的變更">
      <div className="grid gap-3">
        {unadded && <p>{unadded}。請取消並先加入或清空，直接離開會捨棄這些輸入。</p>}
        {dirty && <p>不儲存會捨棄「{bp.title || '未命名劇本'}」的本機草稿。</p>}
        {error && <p role="alert">儲存失敗：{error}</p>}
        {!unadded && <button className="btn-primary" disabled={saving} onClick={save}>{saving ? '儲存中…' : '儲存並離開'}</button>}
        <button className="btn-outline" disabled={saving} onClick={() => {
          leaving.current = true;
          store(null);
          blocker.proceed();
        }}>不儲存</button>
        <button className="btn-outline" onClick={cancel}>取消</button>
      </div>
    </ModalDialog>}
  </>;
  return { bp, setBp, dirty, saving, save, error, dialogs, draftError, notice, unadded };
}

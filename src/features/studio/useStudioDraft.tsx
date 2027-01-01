import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router-dom';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { parseBlueprint } from '../../lib/contracts';
import { draftKey } from '../../lib/blueprint';
import { downloadTextFile } from '../../lib/gameLogic';
import { errorMessage, useAction } from '../../lib/useAction';
import { backend } from '../../services/backend';
import type { GameBlueprint } from '../../types/domain';

export function reconcileSave(current: GameBlueprint, submitted: GameBlueprint, saved: GameBlueprint) {
  if (current.id !== submitted.id || current.updatedAt !== submitted.updatedAt) return current;
  return current === submitted ? saved : { ...current, updatedAt: saved.updatedAt };
}

function readDraft(initial: GameBlueprint) {
  try {
    const raw = localStorage.getItem(draftKey(initial));
    if (!raw) return null;
    const draft = parseBlueprint(JSON.parse(raw));
    if (draft.id !== initial.id || draft.ownerId !== initial.ownerId) throw new Error();
    return { raw, draft };
  } catch {
    return { raw: null, draft: null };
  }
}

export function useStudioDraft(initial: GameBlueprint) {
  const navigate = useNavigate();
  const [bp, setBp] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [recovery, setRecovery] = useState(() => readDraft(initial));
  const [draftError, setDraftError] = useState(recovery && !recovery.draft ? '無法讀取本機草稿，請手動儲存。' : '');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const { pending: saving, run } = useAction(failure => setError(errorMessage(failure)));
  const current = useRef(bp);
  const previous = useRef(recovery?.raw ?? null);
  const key = draftKey(initial);
  const serialized = useMemo(() => JSON.stringify(bp), [bp]);
  const savedContent = useMemo(() => JSON.stringify(baseline), [baseline]);
  const dirty = serialized !== savedContent;
  const blocker = useBlocker(dirty || saving);
  const blocked = blocker.state === 'blocked';
  const leaving = useRef(false);

  function store(value: string | null) {
    try {
      if (localStorage.getItem(key) !== previous.current) {
        setDraftError('其他分頁已更動草稿，本頁暫停自動儲存。請先匯出備份。');
        return;
      }
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      previous.current = value;
      setDraftError('');
    } catch {
      setDraftError('無法更新本機草稿，請手動儲存或匯出備份。');
    }
  }

  useLayoutEffect(() => {
    current.current = bp;
    if (recovery || leaving.current) return;
    if (dirty) store(serialized);
    else if (previous.current !== null) store(null);
  }, [bp, dirty, recovery, serialized]);

  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!blocked) leaving.current = false;
    else if (!dirty && !saving) blocker.proceed();
  }, [blocked, dirty, saving]);

  const save = () => run(async () => {
    setError('');
    setNotice('');
    const saved = await backend.saveBlueprint(bp);
    setBp(latest => reconcileSave(latest, bp, saved));
    setBaseline(saved);
    setNotice(current.current === bp ? '劇本已儲存' : '已儲存先前版本，還有新變更');
  });

  const backup = (source: GameBlueprint) => downloadTextFile(`${source.title || '未命名'}-草稿.json`, JSON.stringify(source), 'application/json');
  const draft = recovery?.draft;
  const conflict = draft && draft.updatedAt !== initial.updatedAt;
  const cancel = () => { if (blocked) blocker.reset(); };
  const dialogs = <>
    {notice && <p className="studio-toast" role="status">{notice}</p>}
    {draftError && <div role="alert" className="studio-alert">{draftError}
      <button className="btn-outline" onClick={() => backup(bp)}>匯出備份</button>
    </div>}
    {draft && <ModalDialog open onClose={() => navigate('/host/dashboard', { replace: true })} lightDismiss={false} title="找到未儲存的本機草稿">
      <div className="grid gap-3">
        <p>「{draft.title || '未命名劇本'}」共 {draft.stages.length} 關。{conflict
          ? '已儲存版本有更新，請先匯出草稿，再從劇本庫匯入為副本，以免覆蓋新內容。'
          : '還原後仍需按儲存，才會更新劇本庫。'}</p>
        {!conflict && <button className="btn-primary" onClick={() => { setBp(draft); setRecovery(null); }}>還原草稿</button>}
        <button className="btn-outline" onClick={() => backup(draft)}>匯出草稿</button>
        <button className="btn-outline" onClick={() => navigate('/host/dashboard', { replace: true })}>保留草稿並返回</button>
        <button className="btn-outline" onClick={() => { store(null); setRecovery(null); }}>捨棄本機草稿</button>
      </div>
    </ModalDialog>}
    {blocked && <ModalDialog open onClose={cancel} lightDismiss={false} title="尚有未儲存的變更">
      <div className="grid gap-3">
        <p>要先儲存「{bp.title || '未命名劇本'}」嗎？選擇不儲存會一併捨棄本機草稿。</p>
        {error && <p role="alert">儲存失敗：{error}</p>}
        <button className="btn-primary" disabled={saving} onClick={save}>{saving ? '儲存中…' : '儲存並離開'}</button>
        <button className="btn-outline" disabled={saving} onClick={() => {
          leaving.current = true;
          store(null);
          blocker.proceed();
        }}>不儲存</button>
        <button className="btn-outline" onClick={cancel}>取消</button>
      </div>
    </ModalDialog>}
  </>;
  return { bp, setBp, dirty, saving, save, error, dialogs, draftError };
}

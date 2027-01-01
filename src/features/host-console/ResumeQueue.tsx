import { useEffect, useState } from 'react';
import { UserRoundCheck } from 'lucide-react';
import { backend } from '../../services/backend';
import { useAction } from '../../lib/useAction';
import type { ResumeEntry } from '../../types/domain';

export function ResumeQueue({ roomId }: { roomId: string }) {
  const [entries, setEntries] = useState<ResumeEntry[]>([]);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const { pending, run } = useAction();

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const requests = await backend.listResumeRequests(roomId);
        if (!active) return;
        setEntries(requests);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
      if (active) timer = setTimeout(read, 3000);
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [roomId, revision]);

  const decide = (id: string, approve: boolean) => run(async () => {
    try {
      await backend.decideResume(roomId, id, approve);
      setEntries(current => current.filter(entry => entry.id !== id));
    } finally {
      setRevision(value => value + 1);
    }
  });

  if (!entries.length && !failed) return null;
  return <section className="resume-queue" aria-live="polite">
    {failed && <p role="alert">暫時收不到接續申請，正在重試。</p>}
    {!!entries.length && <>
      <h2><UserRoundCheck size={20}/>待核准接續申請（{entries.length}）</h2>
      <p>先確認本人正在等候。核准後，原裝置會離線。</p>
      {entries.map(entry => <div key={entry.id}>
        <strong>{entry.displayName}</strong>
        <button type="button" disabled={pending} className="btn-outline" onClick={() => decide(entry.id, false)}>拒絕</button>
        <button type="button" disabled={pending} className="btn-primary" onClick={() => decide(entry.id, true)}>核准</button>
      </div>)}
    </>}
  </section>;
}

import { ArrowLeft, BookOpen } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Reading, ZhuyinButton } from '../../components/ui/Reading';

export function PlayerManualButton() {
  const navigate = useNavigate();
  return <button type="button" className="entry-link" onClick={() => navigate('/manual', { state: { fromEntry: true } })}>
    <BookOpen size={18}/><Reading>玩家操作手冊</Reading>
  </button>;
}

export function PlayerManualPage() {
  const navigate = useNavigate();
  const location = useLocation();
  return <main className="atlas-page px-4 py-6">
    <div className="max-w-2xl mx-auto">
      <header className="flex justify-between items-center gap-3 mb-5">
        <button type="button" className="btn-outline" onClick={() => location.state?.fromEntry ? navigate(-1) : navigate('/', { replace: true })}>
          <ArrowLeft size={18}/><Reading>返回</Reading>
        </button>
        <ZhuyinButton />
      </header>
      <article className="player-manual surface-panel px-4 py-8">
        <h1 className="ornament-title"><Reading>玩家操作手冊</Reading></h1>
        <p className="mt-6 text-center"><Reading>手冊內容準備中。</Reading></p>
      </article>
    </div>
  </main>;
}

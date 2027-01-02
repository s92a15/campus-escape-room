import { BookOpen } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Reading } from '../../components/ui/Reading';

export function PlayerManualButton() {
  const navigate = useNavigate();
  return <button type="button" className="entry-link" onClick={() => navigate('/manual', { state: { fromEntry: true } })}>
    <BookOpen size={18}/><Reading>玩家操作手冊</Reading>
  </button>;
}

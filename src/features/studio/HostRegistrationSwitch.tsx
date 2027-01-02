import { useEffect, useState } from 'react';
import { SwitchControl } from '../../components/ui/SwitchControl';
import type { HostRegistration } from '../../types/domain';

type Setting = 'loading' | 'hidden' | 'readError' | 'writeError' | { open: boolean; saving: boolean };

export function HostRegistrationSwitch({ service }: { service: HostRegistration }) {
  const [setting, setSetting] = useState<Setting>('loading');

  useEffect(() => {
    if (setting !== 'loading') return;
    let active = true;
    service.getStatus().then(({ open, canManage }) => {
      if (active) setSetting(canManage ? { open, saving: false } : 'hidden');
    }).catch(() => {
      if (active) setSetting('readError');
    });
    return () => { active = false; };
  }, [service, setting]);

  if (setting === 'loading' || setting === 'hidden') return null;
  if (setting === 'readError' || setting === 'writeError') {
    return <div className="flex flex-wrap items-center gap-2 text-sm">
      <span role="alert">{setting === 'readError' ? '無法讀取教師註冊設定。' : '無法更新教師註冊設定。'}</span>
      <button type="button" className="btn-outline" onClick={() => setSetting('loading')}>重新查詢</button>
    </div>;
  }

  return <div className="mt-3 flex items-center gap-3">
    <SwitchControl label="開放教師註冊" checked={setting.open} disabled={setting.saving} onChange={async open => {
      setSetting({ ...setting, saving: true });
      try {
        const saved = await service.setOpen(open);
        setSetting({ open: saved, saving: false });
      } catch {
        setSetting('writeError');
      }
    }} />
    <span role="status" className="text-sm">{setting.saving ? '儲存中…' : setting.open ? '已開放' : '已關閉'}</span>
  </div>;
}

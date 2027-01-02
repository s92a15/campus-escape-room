import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Award, ClipboardCheck, MapPin, Printer } from 'lucide-react';
import { backend } from '../../services/backend';
import { applyTheme, themeArt } from '../../themes/themes';
import type { GameBlueprint } from '../../types/domain';
import { QrCodeCanvas } from '../../components/ui/QrCodeCanvas';
import { WindRose } from '../../components/ui/Adventure';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { HostLoading } from '../../components/ui/HostLoading';
import { buildPropImagePrompt } from '../../lib/gameLogic';
import '../../styles/host.css';

export function PrintableKitPage() {
  const { blueprintId } = useParams();
  const navigate = useNavigate();
  const position: unknown = useLocation().state;
  const [bp, setBp] = useState<GameBlueprint | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!blueprintId) return;
    backend.getBlueprint(blueprintId).then((loaded) => {
      if (loaded) {
        setBp(loaded);
        applyTheme(loaded.themeId);
      } else setError('找不到劇本。');
    }).catch(() => setError('載入列印包失敗，請稍後再試。'));
  }, [blueprintId]);

  if (!bp) {
    return error ? <div role="alert" className="min-h-dvh grid place-items-center">{error}</div> : <HostLoading page="print"/>;
  }

  const baseUrl = `${window.location.origin}${window.location.pathname}`;

  return (
    <div className="print-kit min-h-dvh">
      <header className="no-print field-bar kit-bar">
          <strong className="font-display">A4 現場道具列印包：{bp.title}</strong>
          <button type="button" className="btn-outline text-sm" onClick={() => navigate(`/host/studio/${bp.id}`, { state: position })}>
            <ArrowLeft size={16} />
            返回編輯器
          </button>
        <button type="button" className="btn-primary text-sm" onClick={() => window.print()}>
          <Printer size={16} />
          列印 / 存成 PDF
        </button>
        <FullscreenButton compact />
      </header>

      <main className="print-container max-w-[820px] mx-auto px-4 py-6">
        <p className="no-print mb-4">A4 直式 · 原始比例 · 保留 QR 白邊</p>
        {/* 第 1 頁：各關卡到達驗證 QR */}
        {bp.stages.map((stage, idx) => stage.arrivalMode !== 'SELF_CONFIRM' && (
          <section key={stage.id} className="print-sheet station-sheet flex flex-col items-center justify-between text-center gap-6">
            <div className="station-heading">
              {bp.themeId === 'campus' ? <WindRose /> : <img className="station-art" src={themeArt[bp.themeId]} alt=""/>}
              <p className="text-sm font-medium text-[var(--ink-muted)]">{bp.title}</p>
              <h1 className="text-3xl font-bold mt-2">
                {stage.isFinalStage ? '最終壓軸關' : `第 ${idx + 1} 關`} · {stage.title}
              </h1>
            </div>

            {stage.arrivalMode === 'QR_CODE' ? (
              <div className="flex flex-col items-center gap-4">
                <div className="station-qr bg-white border-2 border-[var(--border-strong)] rounded-[var(--radius-md)]">
                  <QrCodeCanvas value={stage.arrivalToken} size={520} />
                </div>
                <p className="text-lg font-bold">用遊戲掃碼看題目</p>
                <p className="text-sm font-mono-code text-[var(--ink-muted)]">驗證代碼：{stage.arrivalToken}</p>
              </div>
            ) : (
              <div className="station-code border-2 border-[var(--border-strong)] rounded-[var(--radius-md)] bg-[var(--surface-muted)]">
                <p className="text-lg mb-3">現場地點暗號</p>
                <p className="text-5xl font-bold font-mono-code tracking-widest">{stage.arrivalCode}</p>
              </div>
            )}

            <footer className="w-full pt-4 border-t border-[var(--border)] text-left">
              <span><MapPin size={18} aria-hidden="true"/>張貼位置備註：{stage.locationNote || '未填寫'}</span>
              <span><Award size={18} aria-hidden="true"/>徽章：{stage.badgeConfig.label}</span>
            </footer>
          </section>
        ))}

        <PropSheets blueprint={bp}/>

        <section className="print-sheet setup-checklist flex flex-col gap-5" data-dense={bp.stages.length > 6}>
          <div>
            <h1 className="field-heading"><ClipboardCheck />場地張貼檢核表</h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              劇本：{bp.title} · 遊戲網址：{baseUrl}
            </p>
          </div>
          <div className="checklist-items">
            {bp.stages.map((s, i) => (
              <div key={s.id} className="flex items-start gap-3 border-b border-[var(--border)]">
                <span className="inline-block w-5 h-5 border-2 border-[var(--ink)] rounded-[2px] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    {s.isFinalStage ? '最終壓軸' : `第 ${i + 1} 關`} {s.title}（{s.arrivalMode === 'QR_CODE' ? '試掃 QR' : s.arrivalMode === 'LOCATION_CODE' ? '核對暗號' : '自行確認'}）
                  </p>
                  <p className="text-[var(--ink-muted)]">地點：{s.locationNote || '未填寫'}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export function PropSheets({ blueprint }: { blueprint: GameBlueprint }) {
  return <>{blueprint.stages.map((stage, index) => {
    const props = blueprint.props.filter(prop => prop.stageId === stage.id && prop.usageType !== 'BADGE');
    if (!props.length) return null;
    const heading = `第 ${index + 1} 關 · ${stage.title}`;
    return <div className="prop-pages" key={stage.id}>
      <section className="print-sheet prop-instructions">
        <h2 className="field-heading">{heading} · 教師佈置用，請勿張貼</h2>
        <p>地點：{stage.locationNote || '未填寫'}</p>
        {props.map(prop => <div key={prop.id} className="mt-5 whitespace-pre-wrap">
          <h3 className="font-bold">{prop.title} · {prop.fileUrl ? '已附成品' : '尚未上傳成品'}</h3>
          <p>道具提示詞：{prop.promptZh ? buildPropImagePrompt(prop) : prop.promptEn || '未填寫'}</p>
          {prop.printNote && <p>佈置指引：{prop.printNote}</p>}
        </div>)}
      </section>
      {props.filter(prop => prop.fileUrl || prop.overlayText || prop.overlayTitle).map(prop => (
          <section
            key={prop.id}
            className={`print-sheet flex flex-col items-center justify-between gap-4 ${
              prop.aspectRatio === '4:3' || prop.aspectRatio === '16:9' ? 'is-landscape' : ''
            }`}
          >
            <div className="w-full flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <span>{heading} · 現場列印道具</span>
              <span>{prop.aspectRatio}</span>
            </div>
            <div className="relative w-full flex-1 flex items-center justify-center border border-[var(--border)] bg-[var(--surface-muted)] overflow-hidden p-4">
              {prop.fileUrl ? (
                <img src={prop.fileUrl} alt={prop.title} className="max-w-full max-h-[650px] object-contain" />
              ) : (
                <p className="text-sm text-[var(--ink-muted)]">尚未上傳底圖</p>
              )}
              {prop.textOverlayMode === 'BLANK_ZONE_OVERLAY' && (prop.overlayTitle || prop.overlayText) && (
                <div className="absolute inset-x-10 bottom-10 bg-white/95 text-[#172B2E] border-2 border-[#172B2E] p-5 text-left rounded-[4px]">
                  {prop.overlayTitle && <h2 className="text-xl font-bold mb-2">{prop.overlayTitle}</h2>}
                  {prop.overlayText && <p className="text-base leading-relaxed whitespace-pre-wrap">{prop.overlayText}</p>}
                </div>
              )}
            </div>
          </section>
        ))}

    </div>;
  })}</>;
}

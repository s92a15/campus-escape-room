import { useSearchParams } from 'react-router-dom';
import { LibraryBar } from './LibraryBar';
import '../../styles/host-frame.css';
import './host-loading.css';

const pages = {
  login: '正在確認登入狀態…',
  dashboard: '正在載入劇本庫與活動場次…',
  studio: '正在載入劇本編輯器…',
  room: '正在載入控場台…',
  print: '正在載入列印包…',
  projector: '正在載入投影看板…',
};

export type HostPage = keyof typeof pages;

function Bars({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => <div className="loading-bar" key={index}/>);
}

function Rows({ count, columns }: { count: number; columns: number }) {
  return Array.from({ length: count }, (_, index) => <div className="loading-row" key={index}><Bars count={columns}/></div>);
}

function DashboardLoading() {
  const [params] = useSearchParams();
  return <>
    <LibraryBar><Bars count={2}/></LibraryBar>
    <div className="library-main">
      <div className="auth-modes library-modes"><Bars count={2}/></div>
      <div className="flex flex-col gap-4">
        {params.get('view') === 'rooms' ? <>
          <div className="loading-heading loading-bar"/>
          <div className="loading-rooms loading-table"><Rows count={5} columns={5}/></div>
        </> : <>
          <div className="library-intro">
            <div className="loading-heading loading-bar"/>
            <div className="library-tools"><Bars count={3}/></div>
          </div>
          <div className="library-filters"><Bars count={3}/></div>
          <div className="journal-shelf">
            {[1, 2, 3].map(index => <div className="loading-panel" key={index}><Bars count={4}/></div>)}
          </div>
        </>}
      </div>
    </div>
  </>;
}

function StudioLoading() {
  return <>
    <div className="field-bar workshop-bar"><Bars count={2}/></div>
    <div className="workbench">
      <div className="loading-directory"><Bars count={4}/></div>
      <div className="surface-panel">
        <div className="editor-tabs"><Bars count={8}/></div>
        <div className="loading-fields"><Bars count={4}/></div>
      </div>
      <div className="loading-panel loading-preview"><Bars count={3}/></div>
    </div>
  </>;
}

function DeskLoading() {
  return <>
    <div className="field-bar">
      <div className="max-w-[1600px] mx-auto px-4 py-3 flex flex-col gap-3">
        <div className="desk-title"><Bars count={3}/></div>
        <div className="desk-actions"><Bars count={4}/></div>
      </div>
    </div>
    <div className="desk-workspace grid grid-cols-1">
      <div className="desk-stats grid grid-cols-4"><Bars count={4}/></div>
      <div className="loading-progress">
        <div className="loading-filters"><div className="loading-heading loading-bar"/><Bars count={3}/></div>
        <div className="loading-table"><Rows count={4} columns={7}/></div>
        <div className="loading-invite"><div className="loading-qr loading-bar"/><div><Bars count={2}/></div></div>
      </div>
      <div className="loading-rescue surface-panel">
        <div className="loading-heading loading-bar"/>
        <div className="loading-bar"/>
        <Rows count={3} columns={3}/>
        <div className="paired-actions"><Bars count={2}/></div>
      </div>
    </div>
    <div className="loading-clock paired-actions"><Bars count={2}/></div>
  </>;
}

export function HostLoading({ page, updating = false }: { page: HostPage; updating?: boolean }) {
  const frame = page === 'dashboard' ? <DashboardLoading/> : page === 'studio' ? <StudioLoading/> : page === 'room' ? <DeskLoading/> : null;
  return <main className="host-loading" data-page={page} aria-busy="true">
    <p role="status" className={frame ? 'sr-only' : undefined}>{updating ? '正在更新劇本與活動場次…' : pages[page]}</p>
    <div className="loading-layout" aria-hidden="true" inert>
      {frame ?? <div className="loading-panel"><Bars count={3}/></div>}
    </div>
  </main>;
}

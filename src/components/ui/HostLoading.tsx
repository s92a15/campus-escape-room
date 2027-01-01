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

export function HostLoading({ page, updating = false }: { page: HostPage; updating?: boolean }) {
  return <main className="host-loading" data-page={page} aria-busy="true">
    <p role="status">{updating ? '正在更新劇本與活動場次…' : pages[page]}</p>
    <div className="loading-layout" aria-hidden="true">
      <div/><div/><div/>
    </div>
  </main>;
}

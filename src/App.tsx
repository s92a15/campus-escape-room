import { lazy, Suspense, type ReactNode } from 'react';
import { createHashRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider } from 'react-router-dom';
import { JoinPage } from './features/player/JoinPage';
import { Reading, ReadingProvider } from './components/ui/Reading';
import { HostLoading, type HostPage } from './components/ui/HostLoading';

const PlayerManualPage = lazy(() => import('./features/player/PlayerManual').then(module => ({ default: module.PlayerManualPage })));
const PlayPage = lazy(() => import('./features/player/PlayPage').then(module => ({ default: module.PlayPage })));
const HostLoginPage = lazy(() => import('./features/auth/HostLoginPage').then(module => ({ default: module.HostLoginPage })));
const HostDashboardPage = lazy(() => import('./features/studio/HostDashboardPage').then(module => ({ default: module.HostDashboardPage })));
const BlueprintEditorPage = lazy(() => import('./features/studio/BlueprintEditorPage').then(module => ({ default: module.BlueprintEditorPage })));
const PrintableKitPage = lazy(() => import('./features/printable-kit/PrintableKitPage').then(module => ({ default: module.PrintableKitPage })));
const HostConsolePage = lazy(() => import('./features/host-console/HostConsolePage').then(module => ({ default: module.HostConsolePage })));
const ProjectorPage = lazy(() => import('./features/projector/ProjectorPage').then(module => ({ default: module.ProjectorPage })));

function hostPage(page: HostPage, content: ReactNode) {
  return <Suspense key={page} fallback={<HostLoading page={page}/>}>{content}</Suspense>;
}

const routes = createRoutesFromElements(
      <>
        <Route element={<ReadingProvider>
          <Suspense fallback={<div role="status" className="min-h-dvh grid place-items-center"><Reading>正在載入冒險進度…</Reading></div>}>
            <Outlet />
          </Suspense>
        </ReadingProvider>}>
          <Route path="/" element={<JoinPage />} />
          <Route path="/manual" element={<PlayerManualPage />} />
          <Route path="/play" element={<PlayPage />} />
        </Route>
        <Route path="/host" element={hostPage('login', <HostLoginPage />)} />
        <Route path="/host/dashboard" element={hostPage('dashboard', <HostDashboardPage />)} />
        <Route path="/host/studio/:blueprintId" element={hostPage('studio', <BlueprintEditorPage />)} />
        <Route path="/host/print/:blueprintId" element={hostPage('print', <PrintableKitPage />)} />
        <Route path="/host/room/:roomId" element={hostPage('room', <HostConsolePage />)} />
        <Route path="/projector/:roomCode" element={hostPage('projector', <ProjectorPage />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </>
);

export function createApp() {
  const router = createHashRouter(routes);
  return <RouterProvider router={router} />;
}

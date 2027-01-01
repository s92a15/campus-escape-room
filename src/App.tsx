import { lazy, Suspense } from 'react';
import { createHashRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider } from 'react-router-dom';
import { JoinPage } from './features/player/JoinPage';
import { Reading, ReadingProvider } from './components/ui/Reading';

const PlayPage = lazy(() => import('./features/player/PlayPage').then(module => ({ default: module.PlayPage })));
const HostLoginPage = lazy(() => import('./features/auth/HostLoginPage').then(module => ({ default: module.HostLoginPage })));
const HostDashboardPage = lazy(() => import('./features/studio/HostDashboardPage').then(module => ({ default: module.HostDashboardPage })));
const BlueprintEditorPage = lazy(() => import('./features/studio/BlueprintEditorPage').then(module => ({ default: module.BlueprintEditorPage })));
const PrintableKitPage = lazy(() => import('./features/printable-kit/PrintableKitPage').then(module => ({ default: module.PrintableKitPage })));
const HostConsolePage = lazy(() => import('./features/host-console/HostConsolePage').then(module => ({ default: module.HostConsolePage })));
const ProjectorPage = lazy(() => import('./features/projector/ProjectorPage').then(module => ({ default: module.ProjectorPage })));

const routes = createRoutesFromElements(
      <>
        <Route element={<ReadingProvider>
          <Suspense fallback={<div role="status" className="min-h-dvh grid place-items-center"><Reading>載入中…</Reading></div>}>
            <Outlet />
          </Suspense>
        </ReadingProvider>}>
          <Route path="/" element={<JoinPage />} />
          <Route path="/play" element={<PlayPage />} />
        </Route>
        <Route path="/host" element={<HostLoginPage />} />
        <Route path="/host/dashboard" element={<HostDashboardPage />} />
        <Route path="/host/studio/:blueprintId" element={<BlueprintEditorPage />} />
        <Route path="/host/print/:blueprintId" element={<PrintableKitPage />} />
        <Route path="/host/room/:roomId" element={<HostConsolePage />} />
        <Route path="/projector/:roomCode" element={<ProjectorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </>
);

export function createApp() {
  const router = createHashRouter(routes);
  return (
    <Suspense fallback={<div role="status" className="min-h-dvh grid place-items-center">載入中…</div>}>
      <RouterProvider router={router} />
    </Suspense>
  );
}

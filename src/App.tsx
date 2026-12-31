import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { JoinPage } from './features/player/JoinPage';
import { PlayPage } from './features/player/PlayPage';
import { HostLoginPage } from './features/auth/HostLoginPage';
import { HostDashboardPage } from './features/studio/HostDashboardPage';
import { BlueprintEditorPage } from './features/studio/BlueprintEditorPage';
import { PrintableKitPage } from './features/printable-kit/PrintableKitPage';
import { HostConsolePage } from './features/host-console/HostConsolePage';
import { ProjectorPage } from './features/projector/ProjectorPage';

export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<JoinPage />} />
        <Route path="/play" element={<PlayPage />} />
        <Route path="/host" element={<HostLoginPage />} />
        <Route path="/host/dashboard" element={<HostDashboardPage />} />
        <Route path="/host/studio/:blueprintId" element={<BlueprintEditorPage />} />
        <Route path="/host/print/:blueprintId" element={<PrintableKitPage />} />
        <Route path="/host/room/:roomId" element={<HostConsolePage />} />
        <Route path="/projector/:roomCode" element={<ProjectorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}

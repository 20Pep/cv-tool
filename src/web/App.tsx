import { Route, Routes } from 'react-router';
import { ConnectionGate } from './components/ConnectionGate';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { NewApplicationPage } from './pages/NewApplicationPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OffersPage } from './pages/OffersPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { TrackerPage } from './pages/TrackerPage';

export function App() {
  return (
    <ConnectionGate>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="perfil" element={<ProfilePage />} />
          <Route path="ofertas" element={<OffersPage />} />
          <Route path="postulaciones/nueva" element={<NewApplicationPage />} />
          <Route path="tracker" element={<TrackerPage />} />
          <Route path="ajustes" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ConnectionGate>
  );
}

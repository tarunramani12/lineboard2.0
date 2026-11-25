import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { AuthProvider } from './lib/auth'
import { MAX_AGE, persistOptions } from './lib/offline'
import { Forgot, Join, Projects, RequireAuth, Reset, Settings, SignIn, SignUp } from './pages/Account'
import ProjectLayout from './components/ProjectLayout'
import Overview from './pages/Overview'
import Script from './pages/Script'
import ImportScript from './pages/ImportScript'
import Shots from './pages/Shots'
import Bible from './pages/Bible'
import Breakdown from './pages/Breakdown'
import CastCrew from './pages/CastCrew'
import Locations from './pages/Locations'
import MoodBoard from './pages/MoodBoard'
import Files from './pages/Files'
import SchedulePage from './pages/Schedule'
import { EquipmentPage } from './pages/Items'
import PropsPage from './pages/Props'
import MakeupHair from './pages/MakeupHair'
import Continuity from './pages/Continuity'
import CameraPage from './pages/Camera'
import LightingPage from './pages/Lighting'
import CallSheetsPage from './pages/CallSheets'
import TeamAccess from './pages/TeamAccess'
import { ExportSettings, SectionPage } from './pages/Sections'
import { Privacy, Terms } from './pages/Legal'
import Usage from './pages/Usage'

// gcTime matches the longest a saved offline copy is kept (lib/offline.ts), so a restored read is not thrown away at once.
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true, gcTime: MAX_AGE } } })

export default function App() {
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/signin" element={<SignIn />} />
            <Route path="/signup" element={<SignUp />} />
            <Route path="/forgot" element={<Forgot />} />
            <Route path="/reset" element={<Reset />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/" element={<RequireAuth><Projects /></RequireAuth>} />
            <Route path="/join" element={<RequireAuth><Join /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
            <Route path="/usage" element={<RequireAuth><Usage /></RequireAuth>} />
            <Route path="/p/:pid" element={<RequireAuth><ProjectLayout /></RequireAuth>}>
              <Route index element={<Overview />} />
              <Route path="script" element={<Script />} />
              <Route path="script/import" element={<ImportScript />} />
              <Route path="scenes" element={<Navigate to="../script" replace />} />
              <Route path="shots" element={<Shots />} />
              <Route path="shots/:sub" element={<Shots />} />
              <Route path="storyboard" element={<Navigate to="../shots/storyboard" replace />} />   {/* the storyboard is part of Shots now */}
              <Route path="bible" element={<Bible />} />
              <Route path="breakdown" element={<Breakdown />} />
              <Route path="cast" element={<CastCrew />} />
              <Route path="cast/:sub" element={<CastCrew />} />
              <Route path="locations" element={<Locations />} />
              <Route path="moodboard" element={<MoodBoard />} />
              <Route path="files" element={<Files />} />
              <Route path="schedule" element={<SchedulePage />} />
              <Route path="props" element={<PropsPage />} />
              <Route path="equipment" element={<EquipmentPage />} />
              <Route path="makeup-hair" element={<MakeupHair />} />
              <Route path="continuity" element={<Continuity />} />
              <Route path="camera" element={<CameraPage />} />
              <Route path="camera/:sub" element={<CameraPage />} />
              <Route path="lighting" element={<LightingPage />} />
              <Route path="lighting/:sub" element={<LightingPage />} />
              <Route path="callsheets" element={<CallSheetsPage />} />
              <Route path="team" element={<TeamAccess />} />
              <Route path="export" element={<ExportSettings />} />
              <Route path=":section" element={<SectionPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </PersistQueryClientProvider>
  )
}

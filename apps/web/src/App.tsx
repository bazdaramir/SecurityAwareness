import type { ReactElement } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth, type Permission } from "./api/auth";
import { firstAllowedPath, Layout } from "./components/Layout";
import { Loading } from "./components/ui";
import { AuditPage, CampaignsPage, PeoplePage, ProgramSettingsPage } from "./features/admin/AdminPages";
import { ExecutivePage, LeadershipPage, TeamPage } from "./features/leadership/LeadershipPages";
import { RiskMapPage } from "./features/leadership/RiskMapPage";
import { HomePage } from "./features/learner/HomePage";
import { DebriefPage, PracticePage, TrainingPage } from "./features/learner/PracticePages";
import { HistoryPage, LibraryPage, ProfilePage } from "./features/learner/ProfilePages";
import { LoginPage } from "./features/LoginPage";
import { BehaviorIntelligencePage, ScenarioIntelligencePage } from "./features/program/IntelligencePages";
import { ProgramPage } from "./features/program/ProgramPage";
import { ScenarioDetailPage, ScenarioEffectivenessPage } from "./features/program/ScenarioPages";
import { StudioEditorPage, StudioListPage } from "./features/studio/StudioPages";

function Guard({ permission, children }: { permission: Permission; children: ReactElement }) {
  const { can } = useAuth();
  return can(permission) ? children : <Navigate to={firstAllowedPath(can)} replace />;
}

export function App() {
  const { me, loading, can } = useAuth();
  if (loading) return <Loading label="Starting…" />;
  if (!me) return <LoginPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={can("practice:self") ? <HomePage /> : <Navigate to={firstAllowedPath(can)} replace />} />
        <Route path="/practice/:sessionId" element={<Guard permission="practice:self"><PracticePage /></Guard>} />
        <Route path="/practice/:sessionId/debrief" element={<Guard permission="practice:self"><DebriefPage /></Guard>} />
        <Route path="/training/:moduleId" element={<Guard permission="practice:self"><TrainingPage /></Guard>} />
        <Route path="/profile" element={<Guard permission="practice:self"><ProfilePage /></Guard>} />
        <Route path="/history" element={<Guard permission="practice:self"><HistoryPage /></Guard>} />
        <Route path="/library" element={<Guard permission="practice:self"><LibraryPage /></Guard>} />
        <Route path="/team" element={<Guard permission="reports:team"><TeamPage /></Guard>} />
        <Route path="/program" element={<Guard permission="reports:program"><ProgramPage /></Guard>} />
        <Route path="/program/behavior" element={<Guard permission="reports:program"><BehaviorIntelligencePage /></Guard>} />
        <Route path="/program/scenarios" element={<Guard permission="reports:program"><ScenarioEffectivenessPage /></Guard>} />
        <Route path="/program/scenario-intelligence" element={<Guard permission="reports:program"><ScenarioIntelligencePage /></Guard>} />
        <Route path="/program/scenarios/:versionId" element={<Guard permission="reports:program"><ScenarioDetailPage /></Guard>} />
        <Route path="/program/campaigns" element={<Guard permission="campaigns:manage"><CampaignsPage /></Guard>} />
        <Route path="/program/people" element={<Guard permission="users:manage"><PeoplePage /></Guard>} />
        <Route path="/program/settings" element={<Guard permission="program:manage"><ProgramSettingsPage /></Guard>} />
        <Route path="/leadership" element={<Guard permission="reports:leadership"><LeadershipPage /></Guard>} />
        <Route path="/leadership/risk-map" element={<Guard permission="reports:leadership"><RiskMapPage /></Guard>} />
        <Route path="/executive" element={<Guard permission="reports:executive"><ExecutivePage /></Guard>} />
        <Route path="/studio" element={<Guard permission="authoring:view"><StudioListPage /></Guard>} />
        <Route path="/studio/:scenarioId" element={<Guard permission="authoring:view"><StudioEditorPage /></Guard>} />
        <Route path="/audit" element={<Guard permission="audit:view"><AuditPage /></Guard>} />
        <Route path="*" element={<Navigate to={firstAllowedPath(can)} replace />} />
      </Route>
    </Routes>
  );
}

import { lazy, type ReactNode } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { Layout } from "./components/Layout";
import { OrganizationRoute } from "./components/OrganizationRoute";
import { UnsavedChangesProvider } from "./lib/unsaved-changes";
import { Loading, Notice } from "./components/ui";
import { Explore } from "./pages/Explore";
import { AdminLayout } from "./components/AdminLayout";
const AdminOverview = lazy(() =>
  import("./pages/AdminOverview").then((m) => ({ default: m.AdminOverview })),
);
const AdminUsers = lazy(() =>
  import("./pages/AdminDirectories").then((m) => ({ default: m.AdminUsers })),
);
const AdminEvents = lazy(() =>
  import("./pages/AdminDirectories").then((m) => ({ default: m.AdminEvents })),
);
const AdminAuditPage = lazy(() =>
  import("./pages/AdminDirectories").then((m) => ({
    default: m.AdminAuditPage,
  })),
);
const AdminRequestsPage = lazy(() =>
  import("./pages/AdminDirectories").then((m) => ({
    default: m.AdminRequestsPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import("./pages/AdminSettings").then((m) => ({
    default: m.AdminSettingsPage,
  })),
);
const AdminDiagnosticsPage = lazy(() =>
  import("./pages/AdminSettings").then((m) => ({
    default: m.AdminDiagnosticsPage,
  })),
);
const EventDetail = lazy(() =>
  import("./pages/EventDetail").then((m) => ({ default: m.EventDetail })),
);
const Login = lazy(() =>
  import("./pages/Login").then((m) => ({ default: m.Login })),
);
const NewPassword = lazy(() =>
  import("./pages/Login").then((m) => ({ default: m.NewPassword })),
);
const Registration = lazy(() =>
  import("./pages/Registration").then((m) => ({ default: m.Registration })),
);
const PublicAccountSignup = lazy(() =>
  import("./pages/PublicAccountSignup").then((m) => ({
    default: m.PublicAccountSignup,
  })),
);
const RegistrationAccountInvite = lazy(() =>
  import("./pages/RegistrationAccountInvite").then((m) => ({
    default: m.RegistrationAccountInvite,
  })),
);
const DecisionResponse = lazy(() =>
  import("./pages/DecisionResponse").then((m) => ({
    default: m.DecisionResponse,
  })),
);
const ShortDecisionResponse = lazy(() =>
  import("./pages/DecisionResponse").then((m) => ({
    default: m.ShortDecisionResponse,
  })),
);
const GuardianAuthorization = lazy(() =>
  import("./pages/GuardianAuthorization").then((m) => ({
    default: m.GuardianAuthorization,
  })),
);
const Profile = lazy(() =>
  import("./pages/Profile").then((m) => ({ default: m.Profile })),
);
const AdminMembers = lazy(() =>
  import("./pages/Organization").then((m) => ({ default: m.AdminMembers })),
);
const Invitation = lazy(() =>
  import("./pages/Organization").then((m) => ({ default: m.Invitation })),
);
const Members = lazy(() =>
  import("./pages/Organization").then((m) => ({ default: m.Members })),
);
const OrganizationFunctions = lazy(() =>
  import("./pages/OrganizationFunctions").then((m) => ({
    default: m.OrganizationFunctions,
  })),
);
const AccessManagement = lazy(() =>
  import("./pages/AccessManagement").then((m) => ({
    default: m.AccessManagement,
  })),
);
const ParticipantImports = lazy(() =>
  import("./pages/ParticipantImports").then((m) => ({
    default: m.ParticipantImports,
  })),
);
const OrganizationDashboard = lazy(() =>
  import("./pages/Organization").then((m) => ({
    default: m.OrganizationDashboard,
  })),
);
const OrganizationLayout = lazy(() =>
  import("./pages/Organization").then((m) => ({
    default: m.OrganizationLayout,
  })),
);
const OrganizationPicker = lazy(() =>
  import("./pages/Organization").then((m) => ({
    default: m.OrganizationPicker,
  })),
);
const PlatformAdmin = lazy(() =>
  import("./pages/Organization").then((m) => ({ default: m.PlatformAdmin })),
);
const PlatformAchievementsAdmin = lazy(() =>
  import("./pages/PlatformAchievementsAdmin").then((m) => ({
    default: m.PlatformAchievementsAdmin,
  })),
);
const ManageEvents = lazy(() =>
  import("./pages/ManageEvents").then((m) => ({ default: m.ManageEvents })),
);
const VolunteerFormSetup = lazy(() =>
  import("./pages/VolunteerFormSetup").then((m) => ({
    default: m.VolunteerFormSetup,
  })),
);
const CamperFormSetup = lazy(() =>
  import("./pages/VolunteerFormSetup").then((m) => ({
    default: m.CamperFormSetup,
  })),
);
const ReviewRegistrations = lazy(() =>
  import("./pages/ReviewRegistrations").then((m) => ({
    default: m.ReviewRegistrations,
  })),
);
const VolunteerRegistrationsWithoutEmail = lazy(() =>
  import("./pages/VolunteerRegistrationsWithoutEmail").then((m) => ({
    default: m.VolunteerRegistrationsWithoutEmail,
  })),
);
const RegistrationInvitations = lazy(() =>
  import("./pages/RegistrationInvitations").then((m) => ({
    default: m.RegistrationInvitations,
  })),
);
const EventMessages = lazy(() =>
  import("./pages/EventMessages").then((m) => ({ default: m.EventMessages })),
);
const Meetings = lazy(() =>
  import("./pages/Meetings").then((m) => ({ default: m.Meetings })),
);
const MeetingDetail = lazy(() =>
  import("./pages/MeetingDetail").then((m) => ({ default: m.MeetingDetail })),
);
const EventAttendance = lazy(() =>
  import("./pages/EventAttendance").then((m) => ({
    default: m.EventAttendance,
  })),
);
const OrganizationMedals = lazy(() =>
  import("./pages/EventMedals").then((m) => ({
    default: m.OrganizationMedals,
  })),
);
const AdminMedals = lazy(() =>
  import("./pages/EventMedals").then((m) => ({ default: m.AdminMedals })),
);
const Health = lazy(() =>
  import("./pages/Health").then((m) => ({ default: m.Health })),
);
function Protected({
  children,
  admin = false,
}: {
  children: ReactNode;
  admin?: boolean;
}) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.loading) return <Loading />;
  if (!auth.session)
    return (
      <Navigate
        replace
        to={`/entrar?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`}
      />
    );
  if (auth.access?.passwordChangeRequired)
    return (
      <Navigate
        replace
        to={`/nova-senha?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`}
      />
    );
  if (auth.error)
    return (
      <div className="narrow-shell">
        <Notice>{auth.error}</Notice>
        <button className="button outline" onClick={() => void auth.refresh()}>
          Tentar novamente
        </button>
      </div>
    );
  if (admin && !auth.access?.account.platformAdmin)
    return (
      <div className="narrow-shell">
        <Notice>Acesso restrito ao administrador da plataforma.</Notice>
      </div>
    );
  return children;
}
export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <UnsavedChangesProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Explore />} />
              <Route path="eventos" element={<Explore />} />
              <Route path="eventos/:id" element={<EventDetail />} />
              <Route path="inscricao/:campaignId" element={<Registration />} />
              <Route path="cadastro" element={<PublicAccountSignup />} />
              <Route
                path="cadastro/inscricao/:invitationId"
                element={<RegistrationAccountInvite />}
              />
              <Route
                path="completar-inscricao/:invitationId"
                element={<Registration />}
              />
              <Route path="resposta/:noticeId" element={<DecisionResponse />} />
              <Route path="r" element={<ShortDecisionResponse />} />
              <Route
                path="autorizacao/:authorizationId"
                element={<GuardianAuthorization />}
              />
              <Route path="entrar" element={<Login />} />
              <Route path="nova-senha" element={<NewPassword />} />
              <Route path="convite/:token" element={<Invitation />} />
              <Route
                path="meu-perfil"
                element={
                  <Protected>
                    <Profile />
                  </Protected>
                }
              />
              <Route
                path="admin"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminOverview />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/organizacoes"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <PlatformAdmin />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/usuarios"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminUsers />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/eventos"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminEvents />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/auditoria"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminAuditPage />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/solicitacoes"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminRequestsPage />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/configuracoes"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminSettingsPage />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/diagnostico"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminDiagnosticsPage />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/acessos"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AccessManagement />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/conquistas"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <PlatformAchievementsAdmin />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="admin/medalhas"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <AdminMedals />
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="acessos"
                element={
                  <Protected>
                    <AccessManagement />
                  </Protected>
                }
              />
              <Route
                path="organizacao/:organizationId/acessos"
                element={
                  <Protected>
                    <OrganizationRoute>
                      <AccessManagement />
                    </OrganizationRoute>
                  </Protected>
                }
              />
              <Route
                path="admin/organizacoes/:organizationId/membros"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <OrganizationRoute>
                        <AdminMembers />
                      </OrganizationRoute>
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="organizacao"
                element={
                  <Protected>
                    <OrganizationPicker />
                  </Protected>
                }
              />
              <Route
                path="admin/organizacoes/:organizationId/funcoes"
                element={
                  <Protected admin>
                    <AdminLayout>
                      <OrganizationRoute>
                        <div className="narrow-shell">
                          <OrganizationFunctions />
                        </div>
                      </OrganizationRoute>
                    </AdminLayout>
                  </Protected>
                }
              />
              <Route
                path="organizacao/:organizationId"
                element={
                  <Protected>
                    <OrganizationRoute>
                      <OrganizationLayout />
                    </OrganizationRoute>
                  </Protected>
                }
              >
                <Route index element={<OrganizationDashboard />} />
                <Route path="eventos" element={<ManageEvents />} />
                <Route
                  path="eventos/:eventId/ficha-servos"
                  element={<VolunteerFormSetup />}
                />
                <Route
                  path="eventos/:eventId/ficha-campistas"
                  element={<CamperFormSetup />}
                />
                <Route path="inscricoes" element={<ReviewRegistrations />} />
                <Route
                  path="inscricoes/sem-email"
                  element={<VolunteerRegistrationsWithoutEmail />}
                />
                <Route
                  path="inscricoes-avulsas"
                  element={<RegistrationInvitations />}
                />
                <Route path="mensagens" element={<EventMessages />} />
                <Route
                  path="medalhas"
                  element={
                    <Protected admin>
                      <OrganizationMedals />
                    </Protected>
                  }
                />
                <Route path="reunioes" element={<Meetings />} />
                <Route path="reunioes/:meetingId" element={<MeetingDetail />} />
                <Route
                  path="presencas"
                  element={
                    <Protected admin>
                      <EventAttendance />
                    </Protected>
                  }
                />
                <Route path="membros" element={<Members />} />
                <Route path="funcoes" element={<OrganizationFunctions />} />
                <Route
                  path="cadastros-anteriores"
                  element={<ParticipantImports />}
                />
                <Route path="saude" element={<Health />} />
              </Route>
              <Route
                path="*"
                element={
                  <div className="narrow-shell">
                    <Notice>Esta página não foi encontrada.</Notice>
                    <a className="button outline" href="/">
                      Voltar para os eventos
                    </a>
                  </div>
                }
              />
            </Route>
          </Routes>
        </UnsavedChangesProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}

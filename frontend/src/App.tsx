import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAccess, RequireAuth, useAuth } from "./auth";
import { Layout } from "./components/Layout";
import { BatteriesPage } from "./pages/BatteriesPage";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { BatteryDetailPage } from "./pages/BatteryDetailPage";
import { BatteryFormPage } from "./pages/BatteryFormPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InspectionPage } from "./pages/InspectionPage";
import { InspectionDetailPage } from "./pages/InspectionDetailPage";
import { InspectionsPage } from "./pages/InspectionsPage";
import { LoginPage } from "./pages/LoginPage";
import { MonitoringPage } from "./pages/MonitoringPage";
import { EnergyOverviewPage } from "./energy/pages/EnergyOverviewPage";
import { EnergyAnalyticsPage } from "./energy/pages/EnergyAnalyticsPage";
import { EnergyDevicesPage } from "./energy/pages/EnergyDevicesPage";
import { InverterDetailPage } from "./energy/pages/InverterDetailPage";
import { EnergyConfigurationPage } from "./energy/pages/EnergyConfigurationPage";
import { EnergyEventsPage } from "./energy/pages/EnergyEventsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { UsersPage } from "./pages/UsersPage";
import { WarrantyPage } from "./pages/WarrantyPage";

export default function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/change-password" element={<RequireAuth><ChangePasswordPage /></RequireAuth>} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="/batteries" element={<BatteriesPage />} />
        <Route path="/batteries/new" element={<BatteryFormPage />} />
        <Route path="/batteries/:id" element={<BatteryDetailPage />} />
        <Route path="/batteries/:id/edit" element={<BatteryFormPage />} />
        <Route path="/batteries/:id/inspections/new" element={<InspectionPage />} />
        <Route path="/inspections" element={<InspectionsPage />} />
        <Route path="/inspections/:id" element={<InspectionDetailPage />} />
        <Route path="/warranty" element={<WarrantyPage />} />
        <Route path="/monitoring" element={<MonitoringPage />} />
        <Route path="/energy" element={<EnergyOverviewPage />} />
        <Route path="/energy/analytics" element={<EnergyAnalyticsPage />} />
        <Route path="/energy/devices" element={<EnergyDevicesPage />} />
        <Route path="/energy/devices/:id" element={<InverterDetailPage />} />
        <Route path="/energy/configuration" element={<EnergyConfigurationPage />} />
        <Route path="/energy/events" element={<EnergyEventsPage />} />
        <Route path="/users" element={<RequireAccess><UsersPage /></RequireAccess>} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

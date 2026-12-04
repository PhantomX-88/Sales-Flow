import { DashboardRoute } from "@/components/dashboard/dashboard";

export default function SettingsPage() {
  return <DashboardRoute initialView="settings" initialSettingsTab="email" />;
}

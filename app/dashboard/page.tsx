import { DashboardRoute } from "@/components/dashboard/dashboard";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; tab?: string }>;
}) {
  const params = await searchParams;
  return (
    <DashboardRoute
      initialView={params.view === "settings" ? "settings" : undefined}
      initialSettingsTab={params.tab === "email" ? "email" : undefined}
    />
  );
}

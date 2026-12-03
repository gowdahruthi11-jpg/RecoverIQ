import { DashboardSkeleton } from "@/components/ui/loading-skeleton";

export default function GlobalLoading() {
  return (
    <div className="min-h-screen bg-[#070B14] p-6 sm:p-8">
      <div className="mx-auto max-w-7xl">
        <DashboardSkeleton />
      </div>
    </div>
  );
}

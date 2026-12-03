import Link from "next/link";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#070B14] p-6">
      <div className="w-full max-w-md">
        <EmptyState
          icon={Compass}
          badgeLabel="404 • Route Not Found"
          title="Workspace route does not exist"
          description="The requested RecoverIQ route could not be located. Return to the Command Center to navigate active domain modules."
          action={
            <Link href="/dashboard">
              <Button variant="primary" size="sm">
                Go to Command Center
              </Button>
            </Link>
          }
        />
      </div>
    </div>
  );
}

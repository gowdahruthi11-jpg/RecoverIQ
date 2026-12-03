"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";

export function LogoutButton({
  variant = "outline",
  size = "sm",
  label = "Sign Out",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
      setIsLoggingOut(false);
    }
  }

  return (
    <Button
      variant={variant}
      size={size}
      isLoading={isLoggingOut}
      onClick={() => void handleLogout()}
      className={className}
    >
      {!isLoggingOut && <LogOut className="h-3.5 w-3.5" />}
      <span>{label}</span>
    </Button>
  );
}

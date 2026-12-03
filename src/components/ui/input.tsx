import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  rightElement?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, hint, error, rightElement, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-medium text-slate-300"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          <input
            id={inputId}
            ref={ref}
            aria-invalid={error ? "true" : undefined}
            className={cn(
              "h-10 w-full rounded-lg border bg-[#070B14]/90 px-3.5 text-sm text-white placeholder:text-slate-500 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:border-blue-500 disabled:cursor-not-allowed disabled:opacity-50",
              rightElement && "pr-10",
              error
                ? "border-rose-500/70 focus:ring-rose-500/50 focus:border-rose-500"
                : "border-slate-800 hover:border-slate-700",
              className
            )}
            {...props}
          />
          {rightElement && (
            <div className="absolute right-2.5 flex items-center">
              {rightElement}
            </div>
          )}
        </div>
        {error ? (
          <p className="text-xs text-rose-400" role="alert">
            {error}
          </p>
        ) : hint ? (
          <p className="text-xs text-slate-500">{hint}</p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = "Input";

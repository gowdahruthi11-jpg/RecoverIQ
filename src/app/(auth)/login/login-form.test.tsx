import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LoginForm } from "./login-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

describe("LoginForm UI", () => {
  it("renders email, password, show/hide toggle, remember session, and forgot password", () => {
    render(<LoginForm supabaseConfigured={true} />);

    expect(screen.getByLabelText(/work email/i)).toBeInTheDocument();
    const passwordInput = screen.getByLabelText(/^password$/i);
    expect(passwordInput).toHaveAttribute("type", "password");

    const toggleButton = screen.getByRole("button", { name: /show password/i });
    fireEvent.click(toggleButton);
    expect(passwordInput).toHaveAttribute("type", "text");

    expect(
      screen.getByRole("checkbox", { name: /remember session/i })
    ).toBeChecked();
    expect(
      screen.getByRole("link", { name: /forgot password\?/i })
    ).toHaveAttribute("href", "/forgot-password");
  });

  it("shows validation errors when submitting empty form", () => {
    render(<LoginForm supabaseConfigured={true} />);
    fireEvent.click(
      screen.getByRole("button", { name: /sign in to control plane/i })
    );
    expect(screen.getByText(/work email is required/i)).toBeInTheDocument();
    expect(
      screen.getByText(/password must be at least 8 characters/i)
    ).toBeInTheDocument();
  });
});

import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ErrorBoundary } from "../ErrorBoundary";

function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error(
      "Boom! Component exploded during render"
    );
  }
  return <div>Everything is fine</div>;
}

describe("ErrorBoundary", () => {
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("renders children normally when no error occurs", () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>
    );
    expect(screen.getByText("Everything is fine")).toBeInTheDocument();
  });

  it("catches error and displays neobrutalist fallback UI", () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /show error details/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("reveals and hides diagnostic details only when requested", () => {
    render(<ErrorBoundary><Bomb shouldThrow /></ErrorBoundary>);
    expect(screen.queryByText(/Boom! Component exploded/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /show error details/i }));
    expect(screen.getByText(/Boom! Component exploded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /hide error details/i }));
    expect(screen.queryByText(/Boom! Component exploded/)).not.toBeInTheDocument();
  });
});

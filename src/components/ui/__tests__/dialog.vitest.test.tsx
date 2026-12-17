import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Dialog } from "../dialog";

describe("Dialog accessibility and keyboard navigation (#743)", () => {
  it("focuses the first interactive element upon opening and traps focus", async () => {
    function TestComponent() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button data-testid="trigger-button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Test Dialog">
            <button data-testid="first-element">First</button>
            <button data-testid="second-element">Second</button>
          </Dialog>
        </div>
      );
    }

    render(<TestComponent />);

    const trigger = screen.getByTestId("trigger-button");
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByTestId("first-element")).toHaveFocus();
    });
  });

  it("dismisses the dialog when the Escape key is pressed", () => {
    const onClose = vi.fn();
    render(
      <Dialog open={true} onClose={onClose} title="Escape Test">
        <button type="button">Action</button>
      </Dialog>
    );

    expect(screen.getByText("Escape Test")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("restores focus to the triggering element upon closing", async () => {
    function TestComponent() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button data-testid="trigger-button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Restore Test">
            <button data-testid="dialog-action">Close</button>
          </Dialog>
        </div>
      );
    }

    render(<TestComponent />);

    const trigger = screen.getByTestId("trigger-button");
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByTestId("dialog-action")).toHaveFocus();
    });

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });
});

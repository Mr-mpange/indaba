import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createSourcing, createPurchaseOrder } = vi.hoisted(() => ({ createSourcing: vi.fn(), createPurchaseOrder: vi.fn() }));
vi.mock("@/lib/mtc-api", () => ({ mtcDataApi: { createSourcing, createPurchaseOrder } }));

import { RequestDialog } from "@/components/mtc/shared";

describe("RequestDialog submission recovery", () => {
  beforeEach(() => { createSourcing.mockReset(); createPurchaseOrder.mockReset(); });

  it("generates a purchase order reference when the form opens", () => {
    render(<RequestDialog open onClose={vi.fn()} page="procurement" />);
    expect((screen.getByLabelText("Purchase order reference") as HTMLInputElement).value).toMatch(
      /^PO-\d{4}-[A-F0-9]{8}$/i,
    );
    expect(screen.getByText("Generated automatically. You can edit it if needed.")).toBeInTheDocument();
  });

  it("keeps entered values after a failed save and allows one successful retry", async () => {
    createSourcing
      .mockRejectedValueOnce(new Error("Service unavailable"))
      .mockResolvedValueOnce({ id: "req-1" });
    render(<RequestDialog open onClose={vi.fn()} page="sourcing" />);

    fireEvent.change(screen.getByLabelText("Product or service"), {
      target: { value: "Solar panels" },
    });
    fireEvent.change(screen.getByLabelText("Customer or company"), {
      target: { value: "Test company" },
    });
    fireEvent.change(screen.getByLabelText("Required quantity"), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText("Product specifications"), {
      target: { value: "550W panels, delivered to Dar es Salaam" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Review request/ }));

    fireEvent.click(await screen.findByRole("button", { name: /Submit request/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Product or service")).toHaveValue("Solar panels");
    fireEvent.click(screen.getByRole("button", { name: /Review request/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Submit request/ }));

    await waitFor(() =>
      expect(screen.getByText("Request submitted successfully")).toBeInTheDocument(),
    );
    expect(createSourcing).toHaveBeenCalledTimes(2);
  });
});

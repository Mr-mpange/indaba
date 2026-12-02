import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const { createExchange, exchanges } = vi.hoisted(() => ({ createExchange: vi.fn(), exchanges: vi.fn() }));
vi.mock("@/lib/mtc-api", () => ({ mtcDataApi: { createExchange, exchanges } }));
vi.mock("@/components/mtc/workspace", () => ({
  Workspace: ({ action, children }: { action?: ReactNode; children: ReactNode }) => <main>{action}{children}</main>,
}));

import { ExchangeWorkspace } from "@/components/mtc/finance";

describe("RMB exchange request action", () => {
  beforeEach(() => {
    createExchange.mockReset();
    exchanges.mockReset().mockResolvedValue({ requests: [], total: 0 });
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ base: "USD", quote: "CNY", date: "2026-12-01", rate: 7.1 }),
    }));
  });

  it("saves the displayed converter quote through the exchange endpoint", async () => {
    createExchange.mockResolvedValue({ id: "exchange-1" });
    render(<ExchangeWorkspace />);

    fireEvent.click(await screen.findByRole("button", { name: "Request exchange" }));
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));

    await waitFor(() => expect(createExchange).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(exchanges).toHaveBeenCalledTimes(2));
    expect(createExchange).toHaveBeenCalledWith(expect.objectContaining({
      fromCurrency: "USD",
      toCurrency: "CNY",
      sourceAmountMinor: "100000",
      indicativeRate: "7.1",
      feeMinor: "0",
    }));
    expect(await screen.findByText("Exchange request saved")).toBeInTheDocument();
  });

  it("keeps the quote available and allows retry after a backend error", async () => {
    createExchange.mockRejectedValueOnce(new Error("Service unavailable")).mockResolvedValueOnce({ id: "exchange-2" });
    render(<ExchangeWorkspace />);

    fireEvent.click(await screen.findByRole("button", { name: "Request exchange" }));
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Save request" }));

    await waitFor(() => expect(createExchange).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Exchange request saved")).toBeInTheDocument();
  });
});

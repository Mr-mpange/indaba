import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const { securityEvents, auditEvents } = vi.hoisted(() => ({ securityEvents: vi.fn(), auditEvents: vi.fn() }));
vi.mock("@/lib/mtc-api", () => ({ mtcDataApi: { securityEvents, auditEvents } }));
vi.mock("@/components/mtc/workspace", () => ({
  Workspace: ({ action, children }: { action?: ReactNode; children: ReactNode }) => <main>{action}{children}</main>,
}));

import { SecurityWorkspace } from "@/components/mtc/administration";

describe("Security & Audit workspace", () => {
  beforeEach(() => {
    securityEvents.mockReset().mockResolvedValue({ events: [{ id: "sec-1", eventType: "login.failed", severity: "WARN", actorId: "user-1", createdAt: "2026-12-02T08:00:00Z", metadata: { attempts: 3 } }], total: 1 });
    auditEvents.mockReset().mockResolvedValue({ events: [{ id: "audit-1", action: "shipment.created", resourceType: "Shipment", resourceId: "ship-1", actor: { name: "Nia", email: "nia@example.com" }, createdAt: "2026-12-02T08:10:00Z", metadata: { reference: "SHP-1" } }], total: 1 });
  });

  it("renders paginated security event responses and switches to the audit trail", async () => {
    render(<SecurityWorkspace />);
    expect(await screen.findByText("login.failed")).toBeInTheDocument();
    expect(screen.getByText("user-1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Audit trail/ }));
    expect(await screen.findByText("shipment.created")).toBeInTheDocument();
    expect(screen.getByText("Nia")).toBeInTheDocument();
    await waitFor(() => expect(securityEvents).toHaveBeenCalledWith("?page=1&pageSize=50"));
    expect(auditEvents).toHaveBeenCalledWith("?page=1&pageSize=50");
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const { members, roles, createRole } = vi.hoisted(() => ({ members: vi.fn(), roles: vi.fn(), createRole: vi.fn() }));
vi.mock("@/lib/mtc-api", () => ({ mtcDataApi: { members, roles, createRole } }));
vi.mock("@/components/mtc/workspace", () => ({
  Workspace: ({ action, children }: { action?: ReactNode; children: ReactNode }) => <main>{action}{children}</main>,
}));

import { UsersWorkspace } from "@/components/mtc/administration";

const standardRoles = ["Operations Manager", "Procurement Officer", "Finance Officer", "Logistics Officer", "Customer", "Supplier", "Warehouse Partner"];

describe("organisation role management", () => {
  beforeEach(() => {
    members.mockReset().mockResolvedValue({ members: [], total: 0 });
    createRole.mockReset().mockImplementation(async ({ name, permissions }) => ({ id: name, name, permissions }));
    const owner = { id: "admin", name: "Business Administrator", permissions: ["*"] };
    roles.mockReset()
      .mockResolvedValueOnce([owner])
      .mockResolvedValue([owner, ...standardRoles.map((name, index) => ({ id: `role-${index}`, name, permissions: ["organisation.view"] }))]);
  });

  it("provisions the recommended roles and lets an admin assign one to a new user", async () => {
    render(<UsersWorkspace />);
    expect(await screen.findByText("Operations Manager")).toBeInTheDocument();
    for (const name of standardRoles) expect(createRole).toHaveBeenCalledWith(expect.objectContaining({ name, permissions: expect.any(Array) }));

    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    expect(await screen.findByRole("option", { name: "Procurement Officer" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Business Administrator" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create role" })).not.toBeInTheDocument();
  });
});

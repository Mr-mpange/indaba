import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const { members, roles, createRole } = vi.hoisted(() => ({ members: vi.fn(), roles: vi.fn(), createRole: vi.fn() }));
vi.mock("@/lib/mtc-api", () => ({ mtcDataApi: { members, roles, createRole } }));
vi.mock("@/components/mtc/workspace", () => ({
  Workspace: ({ action, children }: { action?: ReactNode; children: ReactNode }) => <main>{action}{children}</main>,
}));

import { UsersWorkspace } from "@/components/mtc/administration";

const standardRoles = ["Operator", "Warehouse & Logistics Staff", "Customer"];

describe("organisation role management", () => {
  beforeEach(() => {
    members.mockReset().mockResolvedValue({ members: [], total: 0 });
    createRole.mockReset().mockImplementation(async ({ name, permissions }) => ({ id: name, name, permissions }));
    const owner = { id: "admin", name: "Super Admin", permissions: ["*"] };
    roles.mockReset()
      .mockResolvedValueOnce([owner])
      .mockResolvedValue([owner, ...standardRoles.map((name, index) => ({ id: `role-${index}`, name, permissions: ["organisation.view"] }))]);
  });

  it("provisions the recommended roles and lets an admin assign one to a new user", async () => {
    render(<UsersWorkspace />);
    expect(await screen.findByText("Operator")).toBeInTheDocument();
    for (const name of standardRoles) expect(createRole).toHaveBeenCalledWith(expect.objectContaining({ name, permissions: expect.any(Array) }));

    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    expect(await screen.findByRole("option", { name: "Warehouse & Logistics Staff" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Super Admin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create role" })).not.toBeInTheDocument();
  });
});

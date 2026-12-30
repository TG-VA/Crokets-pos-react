import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("./supabaseClient", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

import { supabase } from "./supabaseClient";
import { authorizeAdminAction } from "./adminAuthorizationService";

const request = {
  username: "admin",
  password: "secreto",
  action: "register_pos_device",
  targetId: "device-uuid",
  branchId: "branch-1",
};

describe("authorizeAdminAction", () => {
  beforeEach(() => {
    supabase.functions.invoke.mockReset();
  });

  it("propaga el dispositivo registrado que devuelve la edge function", async () => {
    const device = { id: "branch-1", name: "Centro", code: "C01" };
    supabase.functions.invoke.mockResolvedValue({
      data: { ok: true, authorizedBy: "user-1", device },
      error: null,
    });

    const result = await authorizeAdminAction(request);

    expect(supabase.functions.invoke).toHaveBeenCalledWith(
      "authorize-admin-action",
      { body: request }
    );
    expect(result.ok).toBe(true);
    expect(result.device).toEqual(device);
  });

  it("devuelve device null cuando la respuesta no lo incluye", async () => {
    supabase.functions.invoke.mockResolvedValue({
      data: { ok: true, authorizedBy: "user-1" },
      error: null,
    });

    const result = await authorizeAdminAction(request);

    expect(result.ok).toBe(true);
    expect(result.device).toBeNull();
  });
});

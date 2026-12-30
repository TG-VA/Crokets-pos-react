import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

const migrationsDir = join(process.cwd(), "supabase/migrations");
const migrationFile = readdirSync(migrationsDir).find((name) =>
  name.endsWith("_register_pos_device_service_role_only.sql")
);
const migration = readFileSync(join(migrationsDir, migrationFile), "utf8")
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");
const edgeSource = readFileSync(
  join(process.cwd(), "supabase/functions/authorize-admin-action/index.ts"),
  "utf8"
);

describe("register_pos_device solo se ejecuta con service role", () => {
  it("revoca execute a public, anon y authenticated", () => {
    expect(migration).toMatch(
      /revoke execute on function public\.register_pos_device\(text, uuid, uuid\) from public, anon, authenticated;/
    );
  });

  it("solo otorga execute a service_role", () => {
    const grants = migration.match(/grant execute[^;]*;/g) || [];
    expect(grants).toEqual([
      "grant execute on function public.register_pos_device(text, uuid, uuid) to service_role;",
    ]);
  });

  it("la edge function registra el dispositivo con el id del admin validado", () => {
    expect(edgeSource).toMatch(
      /supabaseAdmin\.rpc\(\s*"register_pos_device",\s*\{\s*p_device_code: deviceCode,\s*p_branch_id: branchId,\s*p_admin_id: adminUser\.id,/
    );
  });

  it("la edge function registra despues de validar la contrasena", () => {
    expect(edgeSource.indexOf("signInWithPassword")).toBeLessThan(
      edgeSource.indexOf('"register_pos_device"')
    );
  });

  it("la edge function registra despues de comprobar que el usuario autenticado es el admin", () => {
    expect(
      edgeSource.indexOf("signInData.user.id !== adminUser.id")
    ).toBeLessThan(edgeSource.indexOf('action === "register_pos_device"'));
  });

  it("la edge function rechaza el registro sin exito o sin sucursal", () => {
    expect(edgeSource).toContain(
      "if (deviceError || !device?.success || !device?.branch?.id) {"
    );
  });
});

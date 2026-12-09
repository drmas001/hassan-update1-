// staff-admin — the only place staff accounts are created.
//
// Actions (POST, JSON body):
//   { action: "bootstrap", setup_code, employee_code, name, password }
//       Creates the first Admin. Works once, only while no staff exist and
//       only with the one-time setup code.
//   { action: "create_user", employee_code, name, role, password }   (Admin)
//   { action: "reset_password", user_id, password }                  (Admin)
//
// The function is deployed with verify_jwt = false because "bootstrap" runs
// before anyone can sign in; every other action verifies the caller's
// session token and Admin role below.
import { createClient } from "npm:@supabase/supabase-js@2";

// Must match AUTH_EMAIL_DOMAIN in src/lib/auth.tsx.
const EMAIL_DOMAIN = "staff.icu-endorsement.local";
const CODE_RE = /^[A-Za-z0-9._-]{3,32}$/;
const ROLES = ["Doctor", "Nurse", "Admin"];
const MIN_PASSWORD_LENGTH = 10;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function validateStaffInput(
  employeeCode: unknown,
  name: unknown,
  role: unknown,
  password: unknown,
): string | null {
  if (typeof employeeCode !== "string" || !CODE_RE.test(employeeCode.trim())) {
    return "Employee code must be 3-32 letters, digits, dots, dashes or underscores";
  }
  if (typeof name !== "string" || name.trim().length === 0 || name.length > 200) {
    return "Name is required";
  }
  if (typeof role !== "string" || !ROLES.includes(role)) {
    return "Role must be Doctor, Nurse or Admin";
  }
  return validatePassword(password);
}

function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH || password.length > 72) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // deno-lint-ignore no-explicit-any
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const action = body?.action;

  // Creates the Auth user and the staff profile together; removes the Auth
  // user again if the profile cannot be written.
  async function createStaff(
    employeeCode: string,
    name: string,
    role: string,
    password: string,
    mustChangePassword: boolean,
  ): Promise<Response> {
    const code = employeeCode.trim();
    const email = `${code.toLowerCase()}@${EMAIL_DOMAIN}`;

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { employee_code: code },
    });
    if (createError || !created?.user) {
      const duplicate = /already|registered|exists/i.test(createError?.message ?? "");
      return json(
        { error: duplicate ? "Employee code already exists" : "Could not create the account" },
        duplicate ? 409 : 400,
      );
    }

    const { error: profileError } = await admin.from("users").insert({
      id: created.user.id,
      employee_code: code,
      name: name.trim(),
      role,
      must_change_password: mustChangePassword,
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      const duplicate = profileError.code === "23505";
      return json(
        { error: duplicate ? "Employee code already exists" : "Could not create the staff profile" },
        duplicate ? 409 : 400,
      );
    }
    return json({ id: created.user.id });
  }

  // ---- First-run setup --------------------------------------------------
  if (action === "bootstrap") {
    const invalid = validateStaffInput(body.employee_code, body.name, "Admin", body.password);
    if (invalid) return json({ error: invalid }, 400);
    if (typeof body.setup_code !== "string" || body.setup_code.length < 16) {
      return json({ error: "Setup code is not valid" }, 403);
    }

    const { data: open, error: openError } = await admin.rpc("setup_is_open", {
      p_code: body.setup_code,
    });
    if (openError || open !== true) {
      return json({ error: "Setup code is not valid or setup is already complete" }, 403);
    }

    const response = await createStaff(body.employee_code, body.name, "Admin", body.password, false);
    if (response.ok) await admin.rpc("setup_complete");
    return response;
  }

  // ---- Admin-only actions -----------------------------------------------
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not signed in" }, 401);

  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller?.user) return json({ error: "Not signed in" }, 401);

  const { data: me } = await admin
    .from("users")
    .select("role, is_active")
    .eq("id", caller.user.id)
    .maybeSingle();
  if (!me || !me.is_active || me.role !== "Admin") {
    return json({ error: "Only an Admin can manage staff accounts" }, 403);
  }

  if (action === "create_user") {
    const invalid = validateStaffInput(body.employee_code, body.name, body.role, body.password);
    if (invalid) return json({ error: invalid }, 400);
    return await createStaff(body.employee_code, body.name, body.role, body.password, true);
  }

  if (action === "reset_password") {
    const invalid = validatePassword(body.password);
    if (invalid) return json({ error: invalid }, 400);
    if (typeof body.user_id !== "string") return json({ error: "user_id is required" }, 400);

    const { data: target } = await admin
      .from("users")
      .select("id")
      .eq("id", body.user_id)
      .maybeSingle();
    if (!target) return json({ error: "Staff member not found" }, 404);

    const { error: updateError } = await admin.auth.admin.updateUserById(body.user_id, {
      password: body.password,
    });
    if (updateError) return json({ error: "Could not reset the password" }, 400);

    await admin.from("users").update({ must_change_password: true }).eq("id", body.user_id);
    return json({ id: body.user_id });
  }

  return json({ error: "Unknown action" }, 400);
});

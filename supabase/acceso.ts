import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const MAESTRO = "Operaciones ATG";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

async function hash(clave: string, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256);
  return `${salt}:${hex(new Uint8Array(bits))}`;
}

async function crear(nombre: string, username: string, rol: string, clave: string) {
  const email = `${crypto.randomUUID()}@atg.invalid`;
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  const res = await db.from("perfiles").insert({ id: data.user.id, nombre, username, rol, clave: await hash(clave) });
  if (res.error) {
    await db.auth.admin.deleteUser(data.user.id);
    throw new Error(res.error.code === "23505" ? "Ese username ya existe." : res.error.message);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    if (b.accion === "entrar") {
      const username = String(b.username).trim(), clave = String(b.clave);
      const { count } = await db.from("perfiles").select("*", { count: "exact", head: true });
      const inicial = Deno.env.get("MAESTRO_CLAVE");
      if (count === 0 && inicial && username === MAESTRO && clave === inicial) {
        await crear(MAESTRO, MAESTRO, "maestro", clave);
      }
      const { data } = await db.rpc("intento", { u: username });
      const p = data?.[0];
      if (!p || (await hash(clave, p.clave.split(":")[0])) !== p.clave) {
        return reply({ error: "Datos incorrectos o usuario bloqueado 15 minutos." }, 401);
      }
      await db.from("perfiles").update({ fallos: 0, bloqueado_hasta: null }).eq("id", p.id);
      const { data: u } = await db.auth.admin.getUserById(p.id);
      const { data: link, error } = await db.auth.admin.generateLink({ type: "magiclink", email: u.user!.email! });
      if (error) throw error;
      return reply({ token: link.properties.hashed_token });
    }

    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    const { data: auth } = await db.auth.getUser(jwt);
    const { data: yo } = await db.from("perfiles").select("id,rol").eq("id", auth.user?.id ?? null).maybeSingle();
    if (!yo) return reply({ error: "Sesión no válida." }, 401);
    if (b.accion === "yo") return reply(yo);
    if (yo.rol !== "maestro") return reply({ error: "Sin permiso." }, 403);

    if ((b.accion === "crear" || b.accion === "clave") && String(b.clave).length < 4) {
      return reply({ error: "La contraseña necesita al menos 4 caracteres." }, 400);
    }
    if (b.accion === "crear") await crear(b.nombre.trim(), b.username.trim(), b.rol, String(b.clave));
    if (b.accion === "clave") {
      await db.from("perfiles").update({ clave: await hash(String(b.clave)), fallos: 0, bloqueado_hasta: null }).eq("id", b.id);
    }
    if (b.accion === "editar") {
      const nombre = String(b.nombre).trim();
      let username = String(b.username).trim();
      const { data: p } = await db.from("perfiles").select("username").eq("id", b.id).single();
      if (p?.username === MAESTRO) username = MAESTRO;
      if (!nombre || !username) return reply({ error: "Complete los datos." }, 400);
      const res = await db.from("perfiles").update({ nombre, username }).eq("id", b.id);
      if (res.error) return reply({ error: res.error.code === "23505" ? "Ese username ya existe." : res.error.message }, 400);
    }
    if (b.accion === "borrar") {
      const { data: p } = await db.from("perfiles").select("username").eq("id", b.id).single();
      if (b.id === yo.id || p?.username === MAESTRO) return reply({ error: "No se puede eliminar." }, 400);
      await db.auth.admin.deleteUser(b.id);
    }
    const { data: usuarios } = await db.from("perfiles").select("id,nombre,username,rol").order("nombre");
    return reply({ usuarios });
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "Error" }, 400);
  }
});

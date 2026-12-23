create table public.perfiles (
  id uuid primary key references auth.users on delete cascade,
  nombre text not null, username text not null,
  rol text not null check (rol in ('maestro','usuario')),
  clave text not null, fallos int not null default 0, bloqueado_hasta timestamptz
);
create unique index on public.perfiles (lower(username));
create table public.vehiculos (
  id bigint generated always as identity primary key,
  nombre text not null, tipo text not null, placa text not null unique,
  portada text not null, papeles text not null
);
alter table public.perfiles enable row level security;   -- sin políticas: solo la función la lee
alter table public.vehiculos enable row level security;

create function public.mi_rol() returns text language sql security definer set search_path = '' as
$$ select rol from public.perfiles where id = auth.uid() $$;

-- cuenta el intento ANTES de revisar la clave; no devuelve nada si está bloqueado
create function public.intento(u text) returns setof public.perfiles
language sql security definer set search_path = '' as $$
  update public.perfiles set
    fallos = case when bloqueado_hasta < now() then 1 else fallos + 1 end,
    bloqueado_hasta = case when (case when bloqueado_hasta < now() then 1 else fallos + 1 end) >= 5
      then now() + interval '15 minutes' end
  where lower(username) = lower(u) and (bloqueado_hasta is null or bloqueado_hasta < now())
  returning *;
$$;
revoke execute on function public.intento(text) from public, anon, authenticated;
grant execute on function public.intento(text) to service_role;
grant all on public.perfiles, public.vehiculos to service_role;
grant select, insert, update, delete on public.vehiculos to authenticated;

create policy ver on public.vehiculos for select to authenticated using (public.mi_rol() is not null);
create policy admin on public.vehiculos for all to authenticated
  using (public.mi_rol() = 'maestro') with check (public.mi_rol() = 'maestro');

insert into storage.buckets (id, name, public) values ('vehiculos', 'vehiculos', false);
create policy ver_fotos on storage.objects for select to authenticated
  using (bucket_id = 'vehiculos' and public.mi_rol() is not null);
create policy admin_fotos on storage.objects for all to authenticated
  using (bucket_id = 'vehiculos' and public.mi_rol() = 'maestro')
  with check (bucket_id = 'vehiculos' and public.mi_rol() = 'maestro');

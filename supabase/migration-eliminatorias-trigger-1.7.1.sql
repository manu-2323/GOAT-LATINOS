-- =====================================================================
-- 1.7.1 — Trigger de jugadores por partido compatible con eliminatorias
--
-- Problema real: el módulo de Eliminatorias guarda todos los cruces en el
-- primer grupo del torneo (Grupo A) porque el bracket es único del torneo.
-- La ronda previa mezcla grupos (A3 vs B6, A4 vs B5, ...). El trigger
-- trg_validar_jugadores_partido exigía que local y visitante pertenecieran
-- a grupo_jugadores del grupo del partido, por lo que rechazaba esos cruces
-- con "El jugador visitante no pertenece al grupo del partido." y también
-- habría rechazado cualquier edición posterior de sus marcadores.
--
-- Regla nueva, sin debilitar la fase regular:
--   * jornada <= total_jornadas: se mantiene la validación estricta por
--     grupo (local y visitante deben estar en el grupo del partido).
--   * jornada > total_jornadas (eliminatorias 23+ y partidos extra 31+):
--     los cruces pueden mezclar grupos; se exige que ambos jugadores
--     pertenezcan al mismo torneo (torneo_participantes), que es la fuente
--     canónica de pertenencia por torneo.
--
-- Se conserva SECURITY DEFINER y search_path vacío del despliegue real.
-- Esta migración solo redefine la función del trigger; no toca datos.
-- =====================================================================

create or replace function public.fn_validar_jugadores_partido()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_torneo_id       uuid;
  v_total_jornadas  int;
begin
  -- Obtener el torneo del grupo del partido
  select g.torneo_id
    into v_torneo_id
  from public.grupos g
  where g.id = new.grupo_id;

  -- Verificar que torneo_id del partido coincide con el del grupo
  if new.torneo_id is distinct from v_torneo_id then
    raise exception 'El partido pertenece a un torneo distinto al del grupo.';
  end if;

  -- Total de jornadas de fase regular del torneo (22 por defecto)
  select coalesce(t.total_jornadas, 22)
    into v_total_jornadas
  from public.torneos t
  where t.id = new.torneo_id;

  if coalesce(new.jornada, 0) <= coalesce(v_total_jornadas, 22) then
    -- FASE REGULAR: local y visitante deben pertenecer al grupo del partido.
    if not exists (
      select 1
      from public.grupo_jugadores gj
      where gj.grupo_id   = new.grupo_id
        and gj.jugador_id = new.local_id
    ) then
      raise exception 'El jugador local no pertenece al grupo del partido.';
    end if;

    if not exists (
      select 1
      from public.grupo_jugadores gj
      where gj.grupo_id   = new.grupo_id
        and gj.jugador_id = new.visitante_id
    ) then
      raise exception 'El jugador visitante no pertenece al grupo del partido.';
    end if;
  else
    -- ELIMINATORIAS Y PARTIDOS EXTRA: el cruce puede mezclar grupos.
    -- Se valida pertenencia al torneo, no al grupo "cajón" del bracket.
    if not exists (
      select 1
      from public.torneo_participantes tp
      where tp.torneo_id   = new.torneo_id
        and tp.jugador_id  = new.local_id
    ) then
      raise exception 'El jugador local no pertenece al torneo del partido.';
    end if;

    if not exists (
      select 1
      from public.torneo_participantes tp
      where tp.torneo_id   = new.torneo_id
        and tp.jugador_id  = new.visitante_id
    ) then
      raise exception 'El jugador visitante no pertenece al torneo del partido.';
    end if;
  end if;

  -- Verificar que local y visitante no son el mismo jugador
  if new.local_id = new.visitante_id then
    raise exception 'El jugador local y visitante no pueden ser el mismo.';
  end if;

  return new;
end;
$function$;


-- Expulsión administrativa (torneo-scoped, idempotente, transaccional)
-- Convierte TODOS los partidos del jugador en el torneo a derrota administrativa 0-1 (1-0 rival),
-- recalcula clasificaciones afectadas y registra auditoría/traza.

ALTER TABLE public.torneo_participantes
  DROP CONSTRAINT IF EXISTS tp_resolucion_valida;
ALTER TABLE public.torneo_participantes
  ADD CONSTRAINT tp_resolucion_valida
  CHECK ((resolucion = ANY (ARRAY['ninguna'::text, 'reemplazo'::text, 'jornada_libre'::text, 'expulsion_administrativa'::text])));

CREATE OR REPLACE FUNCTION public.gl_expulsar_jugador_torneo(
  p_torneo_id uuid,
  p_jugador_id uuid,
  p_motivo text,
  p_solicitud_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_admin_jugador_id uuid;
  v_estado_participante text;
  v_grupo_participante uuid;
  v_ya_resultado jsonb;
  v_partido record;
  v_resueltos integer := 0;
  v_ya_resueltos integer := 0;
  v_grupos uuid[] := '{}'::uuid[];
  v_grupo_recalc uuid;
  v_recalculo json;
  v_resultado jsonb;
  v_estado_nuevo text;
  v_goles_local integer;
  v_goles_visitante integer;
  v_motivo text;
  v_solicitud uuid;
  v_motivo_res text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada';
  END IF;
  IF NOT public.gl_es_admin() THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_torneo_id IS NULL OR p_jugador_id IS NULL THEN
    RAISE EXCEPTION 'Torneo y jugador son obligatorios';
  END IF;
  v_motivo := NULLIF(btrim(COALESCE(p_motivo, '')), '');
  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'El motivo de la expulsión administrativa es obligatorio';
  END IF;
  v_solicitud := COALESCE(p_solicitud_id, gen_random_uuid());
  v_motivo_res := 'Expulsión administrativa: ' || v_motivo;

  -- Cerrojo de torneo para serializar con cierres/bajas.
  PERFORM 1 FROM public.torneos t WHERE t.id = p_torneo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Torneo no válido';
  END IF;

  SELECT id INTO v_admin_jugador_id
  FROM public.jugadores
  WHERE user_id = auth.uid() AND rol = 'admin'
  LIMIT 1;
  IF v_admin_jugador_id IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  -- Debe pertenecer al torneo (participante) o al menos existir en jugadores.
  PERFORM 1 FROM public.jugadores j WHERE j.id = p_jugador_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jugador no encontrado';
  END IF;

  -- Cerrojo/lectura de participación (si existe).
  SELECT tp.estado, tp.grupo_id, tp.resultado
    INTO v_estado_participante, v_grupo_participante, v_ya_resultado
  FROM public.torneo_participantes tp
  WHERE tp.torneo_id = p_torneo_id AND tp.jugador_id = p_jugador_id
  FOR UPDATE;

  -- Idempotencia: si ya se aplicó expulsión administrativa con resultado definitivo.
  IF v_estado_participante = 'retirado'
     AND v_ya_resultado IS NOT NULL
     AND COALESCE(v_ya_resultado->>'tipo', '') = 'expulsion_administrativa'
     AND COALESCE((v_ya_resultado->>'ok')::boolean, false) = true THEN
    RETURN v_ya_resultado || jsonb_build_object('ya_aplicado', true);
  END IF;

  -- Resolver grupo de referencia si falta.
  IF v_grupo_participante IS NULL THEN
    SELECT gj.grupo_id INTO v_grupo_participante
    FROM public.grupo_jugadores gj
    JOIN public.grupos g ON g.id = gj.grupo_id
    WHERE gj.jugador_id = p_jugador_id AND g.torneo_id = p_torneo_id
    LIMIT 1;
  END IF;
  IF v_grupo_participante IS NULL THEN
    SELECT p.grupo_id INTO v_grupo_participante
    FROM public.partidos p
    WHERE p.torneo_id = p_torneo_id
      AND (p.local_id = p_jugador_id OR p.visitante_id = p_jugador_id)
      AND p.grupo_id IS NOT NULL
    ORDER BY p.jornada, p.id
    LIMIT 1;
  END IF;

  -- Sincronización con cierre de jornada: mismo orden de bloqueo (partidos -> jornadas).
  LOCK TABLE public.partidos IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.jornadas IN SHARE ROW EXCLUSIVE MODE;

  -- Recorrer TODOS los partidos del jugador en el torneo (cualquier estado/jornada).
  FOR v_partido IN
    SELECT id, grupo_id, jornada, local_id, visitante_id,
           estado, goles_local, goles_visitante, captura_url
    FROM public.partidos
    WHERE torneo_id = p_torneo_id
      AND (local_id = p_jugador_id OR visitante_id = p_jugador_id)
    ORDER BY grupo_id NULLS LAST, jornada, id
    FOR UPDATE
  LOOP
    IF v_partido.local_id = p_jugador_id THEN
      v_estado_nuevo := 'expulsion_visitante'; -- rival (visitante) gana 1-0
      v_goles_local := 0;
      v_goles_visitante := 1;
    ELSE
      v_estado_nuevo := 'expulsion_local'; -- rival (local) gana 1-0
      v_goles_local := 1;
      v_goles_visitante := 0;
    END IF;

    IF v_partido.grupo_id IS NOT NULL AND NOT (v_partido.grupo_id = ANY(v_grupos)) THEN
      v_grupos := array_append(v_grupos, v_partido.grupo_id);
    END IF;

    -- Idempotencia por partido: si ya está exactamente en el estado objetivo, no tocar.
    IF v_partido.estado = v_estado_nuevo
       AND COALESCE(v_partido.goles_local, -1) = v_goles_local
       AND COALESCE(v_partido.goles_visitante, -1) = v_goles_visitante THEN
      v_ya_resueltos := v_ya_resueltos + 1;
      CONTINUE;
    END IF;

    INSERT INTO public.partidos_historial (
      partido_id, torneo_id, registrado_por,
      goles_local_ant, goles_visita_ant, estado_ant, captura_url_ant,
      goles_local_nuevo, goles_visita_nuevo, estado_nuevo, captura_url_nuevo,
      motivo
    ) VALUES (
      v_partido.id, p_torneo_id, v_admin_jugador_id,
      v_partido.goles_local, v_partido.goles_visitante, v_partido.estado, v_partido.captura_url,
      v_goles_local, v_goles_visitante, v_estado_nuevo, v_partido.captura_url,
      v_motivo_res
    );

    UPDATE public.partidos
    SET estado = v_estado_nuevo,
        goles_local = v_goles_local,
        goles_visitante = v_goles_visitante,
        -- No hay goles/stats individuales reales en derrota administrativa.
        tiros_local = NULL,
        tiros_puerta_local = NULL,
        posesion_local = NULL,
        pase_local = NULL,
        tiros_visitante = NULL,
        tiros_puerta_visitante = NULL,
        posesion_visitante = NULL,
        pase_visitante = NULL,
        captura_url = captura_url,
        ingresado_por = COALESCE(ingresado_por, v_admin_jugador_id),
        motivo_resolucion = v_motivo_res,
        participante_retirado_id = p_jugador_id,
        resuelto_por = auth.uid(),
        resuelto_en = now(),
        solicitud_id = v_solicitud,
        updated_at = now()
    WHERE id = v_partido.id;

    v_resueltos := v_resueltos + 1;
  END LOOP;

  IF v_grupo_participante IS NOT NULL AND NOT (v_grupo_participante = ANY(v_grupos)) THEN
    v_grupos := array_append(v_grupos, v_grupo_participante);
  END IF;

  -- Upsert/actualización de participación (torneo-scoped, no borra cuenta global).
  IF FOUND THEN
    -- ya existe fila (v_estado_participante fue seteado)
    NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.torneo_participantes tp
    WHERE tp.torneo_id = p_torneo_id AND tp.jugador_id = p_jugador_id
  ) THEN
    UPDATE public.torneo_participantes
    SET estado = 'retirado',
        retirado_en = COALESCE(retirado_en, now()),
        motivo = v_motivo,
        resolucion = 'expulsion_administrativa',
        registrado_por = auth.uid(),
        solicitud_id = v_solicitud,
        grupo_id = COALESCE(grupo_id, v_grupo_participante)
    WHERE torneo_id = p_torneo_id AND jugador_id = p_jugador_id;
  ELSE
    INSERT INTO public.torneo_participantes (
      torneo_id, jugador_id, grupo_id, estado, inscrito_en,
      retirado_en, motivo, resolucion, registrado_por, solicitud_id
    ) VALUES (
      p_torneo_id, p_jugador_id, v_grupo_participante, 'retirado', now(),
      now(), v_motivo, 'expulsion_administrativa', auth.uid(), v_solicitud
    );
  END IF;

  -- Recalcular clasificación de todos los grupos afectados.
  FOREACH v_grupo_recalc IN ARRAY v_grupos LOOP
    v_recalculo := public.recalcular_clasificacion_interno(p_torneo_id, v_grupo_recalc);
    IF COALESCE(v_recalculo->>'ok', 'false') <> 'true' THEN
      RAISE EXCEPTION 'No se pudo recalcular la clasificación del grupo %: %',
        v_grupo_recalc, COALESCE(v_recalculo->>'error', 'error desconocido');
    END IF;
  END LOOP;

  v_resultado := jsonb_build_object(
    'ok', true,
    'tipo', 'expulsion_administrativa',
    'ya_aplicado', false,
    'torneo_id', p_torneo_id,
    'jugador_id', p_jugador_id,
    'grupo_id', v_grupo_participante,
    'partidos_afectados', v_resueltos,
    'partidos_ya_en_estado_objetivo', v_ya_resueltos,
    'grupos_recalculados', to_jsonb(v_grupos),
    'solicitud_id', v_solicitud,
    'motivo', v_motivo
  );

  UPDATE public.torneo_participantes
  SET resultado = v_resultado
  WHERE torneo_id = p_torneo_id AND jugador_id = p_jugador_id;

  -- Marcar jugador como expulsado (consistente con flujo de sanción; no borra cuenta global).
  UPDATE public.jugadores
  SET activo = false, rol = 'expulsado', suspendido = true
  WHERE id = p_jugador_id
    AND COALESCE(rol, '') <> 'admin';

  -- Registrar sanción administrativa (idempotente por torneo+jugador+tipo+motivo).
  IF NOT EXISTS (
    SELECT 1 FROM public.sanciones s
    WHERE s.torneo_id = p_torneo_id
      AND s.jugador_id = p_jugador_id
      AND s.tipo = 'expulsion'
      AND COALESCE(s.motivo,'') = v_motivo_res
  ) THEN
    INSERT INTO public.sanciones (jugador_id, torneo_id, tipo, puntos_descuento, partidos_suspension, motivo, aplicada_por)
    VALUES (p_jugador_id, p_torneo_id, 'expulsion', 0, 0, v_motivo_res, v_admin_jugador_id);
  END IF;

  PERFORM public.gl_registrar_auditoria(
    p_torneo_id,
    v_grupo_participante,
    'expulsion_administrativa',
    'participante',
    p_jugador_id,
    auth.uid(),
    v_resultado || jsonb_build_object(
      'accion', 'expulsion_administrativa',
      'estado_participante', 'retirado',
      'fecha', now()
    )
  );

  RETURN v_resultado;

EXCEPTION WHEN OTHERS THEN
  -- En funciones SECURITY DEFINER con EXCEPTION se hace rollback del bloque; devolver error claro.
  RETURN jsonb_build_object(
    'ok', false,
    'mensaje', 'No se pudo aplicar la expulsión administrativa: ' || SQLERRM,
    'solicitud_id', v_solicitud
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.gl_expulsar_jugador_torneo(uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gl_expulsar_jugador_torneo(uuid, uuid, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.gl_expulsar_jugador_torneo(uuid, uuid, text, uuid) TO authenticated;

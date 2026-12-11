-- ===========================================================================
-- GOATS LATINOS - Pendiente + cierre seguro (opción A)
-- ===========================================================================
-- PROPOSITO
-- 1) Permitir corregir/guardar un partido como 'pendiente' (0-0, sin efecto deportivo).
-- 2) Evitar cierres accidentales: gl_cerrar_jornada_interno NO convierte pendientes
--    en doble_ausencia; si quedan pendientes, devuelve error y no cierra.
-- 3) Mantener compatibilidad con wrappers endurecidos (misma firma).
--
-- NOTA: aplicar en Supabase SQL Editor (transaccional por sentencia/función).
--       No borra datos; no toca resultados válidos.
-- ===========================================================================

CREATE OR REPLACE FUNCTION public.gl_guardar_resultado_interno(
  p_partido_id uuid,
  p_torneo_id uuid,
  p_goles_local integer,
  p_goles_visitante integer,
  p_estado text,
  p_captura_url text,
  p_ingresado_por uuid,
  p_motivo text,
  p_stats jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_rol             TEXT;
  v_ingresado_jugador_id UUID;
  v_partido         RECORD;
  v_jornada_estado  TEXT;
  v_es_correccion   BOOLEAN := FALSE;
  v_anterior        TEXT;
  v_estados_validos TEXT[] := ARRAY['jugado','pendiente','walkover_local','walkover_visitante','doble_ausencia'];
  v_goles_local     INT := p_goles_local;
  v_goles_visitante INT := p_goles_visitante;
  v_estado          TEXT := p_estado;
  v_captura_url     TEXT := p_captura_url;

  -- Stats extraidas del JSONB
  v_tiros_l    INT; v_tiros_pl   INT;
  v_pos_l      INT; v_pase_l     INT;
  v_tiros_v    INT; v_tiros_pv   INT;
  v_pos_v      INT; v_pase_v     INT;
BEGIN
  -- 1. Verificar admin
  SELECT id, rol INTO v_ingresado_jugador_id, v_rol
  FROM public.jugadores
  WHERE user_id = p_ingresado_por AND activo = TRUE
  LIMIT 1;
  IF v_rol IS NULL OR v_rol != 'admin' THEN
    RETURN json_build_object('ok', false, 'error', 'No tenes permisos de administrador.');
  END IF;

  -- 2. Validar estado
  IF v_estado IS NULL OR NOT (v_estado = ANY(v_estados_validos)) THEN
    RETURN json_build_object('ok', false, 'error', 'Estado de partido invalido: ' || COALESCE(v_estado, 'null'));
  END IF;

  -- 3. Leer partido y verificar pertenencia al torneo
  SELECT p.*, j.estado AS jornada_estado
    INTO v_partido
  FROM public.partidos p
  LEFT JOIN public.jornadas j
    ON j.torneo_id = p.torneo_id
   AND j.grupo_id  = p.grupo_id
   AND j.numero    = p.jornada
  WHERE p.id        = p_partido_id
    AND p.torneo_id = p_torneo_id;

  IF v_partido.id IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Partido no encontrado en este torneo.');
  END IF;

  -- 4. Bloquear si jornada esta cerrada
  IF v_partido.jornada_estado = 'cerrada' THEN
    RETURN json_build_object('ok', false, 'error', 'La jornada esta cerrada. No se pueden cargar resultados.');
  END IF;

  -- 5. Detectar si es ingreso inicial o correccion
  IF v_partido.estado != 'pendiente' THEN
    v_es_correccion := TRUE;
    v_anterior := v_partido.goles_local::TEXT || '-' || v_partido.goles_visitante::TEXT;
  END IF;

  -- 6. Bloquear duplicado en ingreso inicial / exigir motivo en correccion
  IF v_es_correccion AND (p_motivo IS NULL OR btrim(p_motivo) = '') THEN
    RETURN json_build_object(
      'ok', false,
      'error', 'Este partido ya tiene resultado. Para corregirlo indica un motivo.'
    );
  END IF;

  -- 6b. No permitir "guardar" como pendiente un partido que ya estaba pendiente.
  IF NOT v_es_correccion AND v_estado = 'pendiente' THEN
    RETURN json_build_object('ok', false, 'error', 'El partido ya esta pendiente. Selecciona un resultado valido para registrarlo.');
  END IF;

  -- 7. Validar que local y visitante pertenecen al grupo
  IF NOT EXISTS (
    SELECT 1 FROM public.grupo_jugadores
    WHERE grupo_id = v_partido.grupo_id AND jugador_id = v_partido.local_id
  ) THEN
    RETURN json_build_object('ok', false, 'error', 'El jugador local no pertenece al grupo del partido.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.grupo_jugadores
    WHERE grupo_id = v_partido.grupo_id AND jugador_id = v_partido.visitante_id
  ) THEN
    RETURN json_build_object('ok', false, 'error', 'El jugador visitante no pertenece al grupo del partido.');
  END IF;

  -- 8. Normalizar / validar goles segun estado
  IF v_estado = 'walkover_local' THEN
    v_goles_local := 3; v_goles_visitante := 0;
  ELSIF v_estado = 'walkover_visitante' THEN
    v_goles_local := 0; v_goles_visitante := 3;
  ELSIF v_estado = 'doble_ausencia' OR v_estado = 'pendiente' THEN
    v_goles_local := 0; v_goles_visitante := 0;
  END IF;

  IF v_goles_local < 0 OR v_goles_local > 99 OR v_goles_visitante < 0 OR v_goles_visitante > 99 THEN
    RETURN json_build_object('ok', false, 'error', 'Los goles deben estar entre 0 y 99.');
  END IF;

  -- 9. Extraer y validar estadisticas del JSONB (solo jugado; pendiente limpia)
  v_tiros_l  := (p_stats->>'tiros_local')::INT;
  v_tiros_pl := (p_stats->>'tiros_puerta_local')::INT;
  v_pos_l    := (p_stats->>'posesion_local')::INT;
  v_pase_l   := (p_stats->>'pase_local')::INT;
  v_tiros_v  := (p_stats->>'tiros_visitante')::INT;
  v_tiros_pv := (p_stats->>'tiros_puerta_visitante')::INT;
  v_pos_v    := (p_stats->>'posesion_visitante')::INT;
  v_pase_v   := (p_stats->>'pase_visitante')::INT;

  IF v_estado <> 'jugado' THEN
    v_tiros_l := NULL; v_tiros_pl := NULL; v_pos_l := NULL; v_pase_l := NULL;
    v_tiros_v := NULL; v_tiros_pv := NULL; v_pos_v := NULL; v_pase_v := NULL;
  END IF;

  IF v_tiros_l  IS NOT NULL AND v_tiros_l  < 0 THEN RETURN json_build_object('ok',false,'error','Tiros local no puede ser negativo.'); END IF;
  IF v_tiros_v  IS NOT NULL AND v_tiros_v  < 0 THEN RETURN json_build_object('ok',false,'error','Tiros visitante no puede ser negativo.'); END IF;
  IF v_tiros_pl IS NOT NULL AND v_tiros_pl < 0 THEN RETURN json_build_object('ok',false,'error','Tiros a puerta local no puede ser negativo.'); END IF;
  IF v_tiros_pv IS NOT NULL AND v_tiros_pv < 0 THEN RETURN json_build_object('ok',false,'error','Tiros a puerta visitante no puede ser negativo.'); END IF;
  IF v_tiros_l  IS NOT NULL AND v_tiros_pl IS NOT NULL AND v_tiros_pl > v_tiros_l  THEN RETURN json_build_object('ok',false,'error','Tiros a puerta local no puede superar los tiros totales.'); END IF;
  IF v_tiros_v  IS NOT NULL AND v_tiros_pv IS NOT NULL AND v_tiros_pv > v_tiros_v  THEN RETURN json_build_object('ok',false,'error','Tiros a puerta visitante no puede superar los tiros totales.'); END IF;
  IF v_pos_l IS NOT NULL AND (v_pos_l < 0 OR v_pos_l > 100) THEN RETURN json_build_object('ok',false,'error','Posesion local debe estar entre 0 y 100.'); END IF;
  IF v_pos_v IS NOT NULL AND (v_pos_v < 0 OR v_pos_v > 100) THEN RETURN json_build_object('ok',false,'error','Posesion visitante debe estar entre 0 y 100.'); END IF;
  IF v_pos_l IS NOT NULL AND v_pos_v IS NOT NULL AND v_pos_l + v_pos_v != 100 THEN RETURN json_build_object('ok',false,'error','La posesion de ambos equipos debe sumar 100.'); END IF;

  -- 10. Registrar historial antes de modificar
  INSERT INTO public.partidos_historial (
    partido_id, torneo_id, registrado_por,
    goles_local_ant, goles_visita_ant, estado_ant, captura_url_ant,
    goles_local_nuevo, goles_visita_nuevo, estado_nuevo, captura_url_nuevo,
    motivo
  ) VALUES (
    p_partido_id, p_torneo_id, v_ingresado_jugador_id,
    v_partido.goles_local, v_partido.goles_visitante, v_partido.estado, v_partido.captura_url,
    v_goles_local, v_goles_visitante, v_estado, COALESCE(v_captura_url, v_partido.captura_url),
    p_motivo
  );

  -- 11. Actualizar el partido
  UPDATE public.partidos SET
    goles_local          = v_goles_local,
    goles_visitante      = v_goles_visitante,
    estado               = v_estado,
    captura_url          = COALESCE(v_captura_url, captura_url),
    ingresado_por        = CASE WHEN v_es_correccion THEN ingresado_por ELSE v_ingresado_jugador_id END,
    tiros_local          = v_tiros_l,
    tiros_puerta_local   = v_tiros_pl,
    posesion_local       = v_pos_l,
    pase_local           = v_pase_l,
    tiros_visitante      = v_tiros_v,
    tiros_puerta_visitante = v_tiros_pv,
    posesion_visitante   = v_pos_v,
    pase_visitante       = v_pase_v,
    updated_at           = NOW()
  WHERE id = p_partido_id;

  -- 12. Recalcular clasificacion del grupo
  PERFORM public.recalcular_clasificacion(p_torneo_id, v_partido.grupo_id);

  RETURN json_build_object(
    'ok',            true,
    'es_correccion', v_es_correccion,
    'anterior',      v_anterior
  );

EXCEPTION WHEN OTHERS THEN
  RETURN json_build_object('ok', false, 'error', SQLERRM);
END;
$function$;


CREATE OR REPLACE FUNCTION public.gl_cerrar_jornada_interno(
  p_torneo_id    UUID,
  p_grupo_id     UUID,
  p_jornada      INT,
  p_resoluciones JSONB,     -- [{partido_id, estado}]  estado: walkover_local|walkover_visitante|doble_ausencia
  p_cerrado_por  UUID
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_rol                  TEXT;
  v_cerrado_por_jugador_id UUID;
  v_jornada_id           UUID;
  v_jornada_estado       TEXT;
  v_es_ultima            BOOLEAN;
  v_partidos_abiertos    INT;
  v_pendientes           INT;
  v_res                  JSONB;
  v_partido_id           UUID;
  v_estado_nuevo         TEXT;
  v_partido              RECORD;
  v_goles_local          INT;
  v_goles_visitante      INT;
  v_puntos_local         INT;
  v_puntos_visitante     INT;
  v_ganador_id           UUID;
  v_perdedor_id          UUID;
  v_ganador_puntos       INT;
  v_perdedor_puntos      INT;
  v_jugador_row          RECORD;
  v_partidos_resueltos   INT := 0;
  v_estados_validos      TEXT[] := ARRAY['walkover_local','walkover_visitante','doble_ausencia'];
BEGIN
  -- 1. Verificar admin
  SELECT id, rol INTO v_cerrado_por_jugador_id, v_rol
  FROM public.jugadores
  WHERE user_id = p_cerrado_por AND activo = TRUE
  LIMIT 1;
  IF v_rol IS NULL OR v_rol != 'admin' THEN
    RETURN json_build_object('ok', false, 'error', 'No tienes permisos de administrador.');
  END IF;

  -- 2. Leer estado de la jornada
  SELECT id, estado
    INTO v_jornada_id, v_jornada_estado
  FROM public.jornadas
  WHERE torneo_id = p_torneo_id
    AND grupo_id  = p_grupo_id
    AND numero    = p_jornada;

  IF v_jornada_estado = 'cerrada' THEN
    RETURN json_build_object('ok', false, 'error', 'La jornada ya esta cerrada.');
  END IF;

  -- 3. Validar que las jornadas anteriores esten cerradas
  IF EXISTS (
    SELECT 1 FROM public.jornadas j
    WHERE j.torneo_id = p_torneo_id
      AND j.grupo_id  = p_grupo_id
      AND j.numero    < p_jornada
      AND j.estado   != 'cerrada'
  ) THEN
    RETURN json_build_object('ok', false, 'error',
      'Hay jornadas anteriores sin cerrar. Cierra las jornadas en orden.');
  END IF;

  -- 4. OPCION A: bloquear cierre si quedan partidos pendientes.
  --    No se convierten automaticamente a doble ausencia.
  SELECT COUNT(*) INTO v_pendientes
  FROM public.partidos
  WHERE torneo_id = p_torneo_id
    AND grupo_id  = p_grupo_id
    AND jornada   = p_jornada
    AND estado    = 'pendiente';

  IF v_pendientes > 0 THEN
    RETURN json_build_object(
      'ok', false,
      'error', 'No se puede cerrar la jornada: hay ' || v_pendientes || ' partido(s) pendiente(s). Resuelvelos o marcalos explicitamente antes de cerrar.',
      'pendientes', v_pendientes
    );
  END IF;

  -- 5. Aplicar resoluciones explicitas para partidos pendientes (si las hubiera)
  IF p_resoluciones IS NOT NULL AND jsonb_array_length(p_resoluciones) > 0 THEN
    FOR v_res IN SELECT * FROM jsonb_array_elements(p_resoluciones)
    LOOP
      v_partido_id   := (v_res->>'partido_id')::UUID;
      v_estado_nuevo := v_res->>'estado';

      IF v_estado_nuevo IS NULL OR NOT (v_estado_nuevo = ANY(v_estados_validos)) THEN
        RETURN json_build_object(
          'ok', false,
          'error', 'Estado invalido "' || COALESCE(v_estado_nuevo,'null') || '" para partido ' || v_partido_id::TEXT
        );
      END IF;

      SELECT id, local_id, visitante_id, estado
        INTO v_partido
      FROM public.partidos
      WHERE id        = v_partido_id
        AND torneo_id = p_torneo_id
        AND grupo_id  = p_grupo_id
        AND jornada   = p_jornada
        AND estado    = 'pendiente';

      IF v_partido.id IS NULL THEN
        RETURN json_build_object(
          'ok', false,
          'error', 'Partido ' || v_partido_id::TEXT || ' no es pendiente o no pertenece a esta jornada.'
        );
      END IF;

      IF v_estado_nuevo = 'walkover_local' THEN
        v_goles_local := 3; v_goles_visitante := 0;
      ELSIF v_estado_nuevo = 'walkover_visitante' THEN
        v_goles_local := 0; v_goles_visitante := 3;
      ELSE
        v_goles_local := 0; v_goles_visitante := 0;
      END IF;

      UPDATE public.partidos
      SET estado          = v_estado_nuevo,
          goles_local     = v_goles_local,
          goles_visitante = v_goles_visitante,
          ingresado_por   = COALESCE(ingresado_por, v_cerrado_por_jugador_id),
          updated_at      = NOW()
      WHERE id = v_partido_id;

      INSERT INTO public.partidos_historial (
        partido_id, torneo_id, registrado_por,
        goles_local_ant, goles_visita_ant, estado_ant, captura_url_ant,
        goles_local_nuevo, goles_visita_nuevo, estado_nuevo, captura_url_nuevo,
        motivo
      ) VALUES (
        v_partido_id, p_torneo_id, v_cerrado_por_jugador_id,
        0, 0, 'pendiente', NULL,
        v_goles_local, v_goles_visitante, v_estado_nuevo, NULL,
        'Resolucion automatica al cerrar jornada ' || p_jornada
      );

      v_partidos_resueltos := v_partidos_resueltos + 1;
    END LOOP;
  END IF;

  -- 6. Registrar jornada_faltas por cada jugador afectado
  FOR v_jugador_row IN
    SELECT jg.jugador_id, p.id AS partido_id, p.local_id, p.visitante_id, p.estado
    FROM public.grupo_jugadores jg
    JOIN public.partidos p
      ON p.torneo_id = p_torneo_id
     AND p.grupo_id  = p_grupo_id
     AND p.jornada   = p_jornada
     AND (p.local_id = jg.jugador_id OR p.visitante_id = jg.jugador_id)
    WHERE jg.grupo_id = p_grupo_id
      AND p.estado IN ('walkover_local','walkover_visitante','doble_ausencia','jugado')
  LOOP
    IF v_jugador_row.estado = 'doble_ausencia' THEN
      v_ganador_id := NULL; v_perdedor_id := NULL;
      v_ganador_puntos := 0; v_perdedor_puntos := 0;
    ELSIF v_jugador_row.estado = 'walkover_local' THEN
      v_ganador_id := v_jugador_row.local_id;  v_perdedor_id := v_jugador_row.visitante_id;
      v_ganador_puntos := 3; v_perdedor_puntos := 0;
    ELSIF v_jugador_row.estado = 'walkover_visitante' THEN
      v_ganador_id := v_jugador_row.visitante_id; v_perdedor_id := v_jugador_row.local_id;
      v_ganador_puntos := 3; v_perdedor_puntos := 0;
    ELSE
      CONTINUE;
    END IF;

    INSERT INTO public.jornada_faltas (
      torneo_id, grupo_id, jornada, jugador_id,
      partido_id, tipo_falta, puntos_aplicados, ganador_id
    ) VALUES (
      p_torneo_id, p_grupo_id, p_jornada, v_jugador_row.jugador_id,
      v_jugador_row.partido_id,
      CASE
        WHEN v_jugador_row.estado = 'doble_ausencia' THEN 'doble_ausencia'
        WHEN v_jugador_row.estado IN ('walkover_local','walkover_visitante')
             AND v_jugador_row.jugador_id = v_perdedor_id THEN 'walkover_perdedor'
        WHEN v_jugador_row.estado IN ('walkover_local','walkover_visitante')
             AND v_jugador_row.jugador_id = v_ganador_id THEN 'walkover_ganador'
        ELSE 'sin_falta'
      END,
      CASE
        WHEN v_jugador_row.estado = 'doble_ausencia' THEN 0
        WHEN v_jugador_row.jugador_id = v_ganador_id  THEN v_ganador_puntos
        WHEN v_jugador_row.jugador_id = v_perdedor_id THEN v_perdedor_puntos
        ELSE 0
      END,
      v_ganador_id
    )
    ON CONFLICT (torneo_id, grupo_id, jornada, jugador_id) DO NOTHING;
  END LOOP;

  -- 7. Cerrar la jornada
  SELECT id INTO v_jornada_id
  FROM public.jornadas
  WHERE torneo_id = p_torneo_id AND grupo_id = p_grupo_id AND numero = p_jornada;

  IF v_jornada_id IS NOT NULL THEN
    UPDATE public.jornadas
    SET estado = 'cerrada'
    WHERE id = v_jornada_id;
  ELSE
    INSERT INTO jornadas (torneo_id, grupo_id, numero, estado, fecha)
    VALUES (p_torneo_id, p_grupo_id, p_jornada, 'cerrada', CURRENT_DATE)
    ON CONFLICT (torneo_id, grupo_id, numero) DO UPDATE
      SET estado = 'cerrada';
  END IF;

  -- 8. Auditoria
  PERFORM public.gl_registrar_auditoria(
    p_torneo_id,
    p_grupo_id,
    'jornada_cerrada',
    'jornada',
    v_jornada_id,
    p_cerrado_por,
    json_build_object(
      'jornada',             p_jornada,
      'grupo_id',            p_grupo_id,
      'partidos_resueltos',  v_partidos_resueltos
    )
  );

  -- 9. Recalcular clasificacion del grupo
  PERFORM recalcular_clasificacion(p_torneo_id, p_grupo_id);

  RETURN json_build_object(
    'ok',                  true,
    'jornada',             p_jornada,
    'partidos_resueltos',  v_partidos_resueltos
  );

EXCEPTION
  WHEN undefined_table THEN
    RETURN json_build_object('ok', false, 'error',
      'Tablas requeridas no encontradas. Ejecuta las migraciones pendientes.');
  WHEN OTHERS THEN
    RETURN json_build_object('ok', false, 'error', SQLERRM);
END;
$function$;

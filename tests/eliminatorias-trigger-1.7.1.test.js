/* =====================================================================
   1.7.1 — Trigger de validación de jugadores por partido.
   Verifica que la migración mantiene la protección de fase regular y
   habilita los cruces entre grupos en eliminatorias sin tocar datos.
   ===================================================================== */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const raiz = process.cwd();
const sql = readFileSync(
  resolve(raiz, 'supabase/migration-eliminatorias-trigger-1.7.1.sql'), 'utf8');

describe('1.7.1 — trigger de eliminatorias', () => {
  it('redefine la función del trigger conservando SECURITY DEFINER y search_path vacío', () => {
    expect(sql).toContain('create or replace function public.fn_validar_jugadores_partido()');
    expect(sql.toLowerCase()).toContain('security definer');
    expect(sql.toLowerCase()).toContain("set search_path to ''");
  });

  it('mantiene la validación estricta por grupo en fase regular', () => {
    expect(sql).toContain('new.jornada');
    expect(sql).toContain('total_jornadas');
    expect(sql).toContain('gj.grupo_id   = new.grupo_id');
    expect(sql).toContain('El jugador local no pertenece al grupo del partido.');
    expect(sql).toContain('El jugador visitante no pertenece al grupo del partido.');
  });

  it('permite cruces entre grupos en eliminatorias validando el torneo', () => {
    expect(sql).toContain('public.torneo_participantes');
    expect(sql).toContain('tp.torneo_id   = new.torneo_id');
    expect(sql).toContain('El jugador local no pertenece al torneo del partido.');
    expect(sql).toContain('El jugador visitante no pertenece al torneo del partido.');
  });

  it('sigue rechazando el mismo jugador como local y visitante', () => {
    expect(sql).toContain('new.local_id = new.visitante_id');
    expect(sql).toContain('no pueden ser el mismo');
  });

  it('es una migración solo de función: no modifica datos', () => {
    expect(sql).not.toMatch(/\binsert\s+into\b/i);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    expect(sql).not.toMatch(/\bupdate\s+public\./i);
  });
});

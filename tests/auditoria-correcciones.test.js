import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const raiz = process.cwd();
const leer = archivo => readFileSync(resolve(raiz, archivo), 'utf8');
const codigoResultados = leer('js/modulos/resultados.js');
const codigoSupabase = leer('js/core/supabase.js');
const codigoUI = leer('js/core/ui-estados.js');
const codigoApp = leer('js/app.js');
const codigoAdmin = leer('js/modulos/admin.js');
const codigoTabla = leer('js/modulos/tabla.js');
const codigoCSS = leer('css/estilos.css');
const codigoPNG = leer('js/modulos/exportar-png.js');

function crearModulo(gl, sb) {
  const Modulos = {};
  const crear = new Function(
    'CONFIG', 'ESTADOS_PARTIDO', 'Modulos', 'GL', 'Auth', 'icono', 'esc', 'iniciarIconos', 'sb',
    codigoResultados + '\nreturn Modulos.resultados;'
  );
  const CONFIG = new Function(leer('js/core/config.js') + '\nreturn CONFIG;')();
  const ESTADOS_PARTIDO = new Function(leer('js/core/config.js') + '\nreturn ESTADOS_PARTIDO;')();
  return crear(CONFIG, ESTADOS_PARTIDO, Modulos, gl,
    { usuario: { id: 'u-admin' }, cargarPerfil: vi.fn(async () => {}) },
    () => '', valor => String(valor === null || valor === undefined ? '' : valor), () => {}, sb);
}

describe('Auditoría de causa raíz — permisos, IA, navegación y presentación', () => {
  it('conserva la caché de administrador en refrescos de token y revalida antes de guardar', async () => {
    expect(codigoSupabase).toContain('const conservarPerfil = !!Auth.usuario && Auth.jugador &&');
    expect(codigoSupabase).toContain("(evento === 'TOKEN_REFRESHED' || evento === 'USER_UPDATED')");
    expect(codigoResultados).toContain('async function verificarPermisoAdmin()');
    expect(codigoResultados).toContain('if (await GL.asegurarAdmin()) return true;');
    expect(codigoResultados).toContain("if (!(await verificarPermisoAdmin()))");
    expect(codigoResultados).toContain("sb.rpc('gl_guardar_resultado'");
    expect(codigoResultados).toContain('Solo el administrador puede registrar o corregir resultados.');

    const gl = { ...window.GL, esAdmin: () => false, asegurarAdmin: vi.fn(async () => false) };
    const Mod = crearModulo(gl, { rpc: vi.fn(), auth: { getUser: vi.fn() } });
    expect(await Mod.verificarPermisoAdmin()).toBe(false);
    expect(gl.asegurarAdmin).toHaveBeenCalledTimes(1);
  });

  it('la IA nunca guarda por sí sola: valida, permite editar y exige confirmación', () => {
    expect(codigoResultados).toContain('function normalizarDatosIA(data)');
    expect(codigoResultados).toContain('GL.notificar(\'Datos detectados. Revísalos y confírmalos antes de guardar.\', \'exito\');');
    expect(codigoResultados).toContain('const opcionesEstado = opcionesGuardables(p, datos ? null : (forma.estado || null));');
    expect(codigoResultados).toContain('id="analizar-ia-correccion"');
    expect(codigoResultados).toContain('TIEMPO_ESPERA_IA_MS');
    expect(codigoResultados).toContain('controlador.abort()');

    const Mod = crearModulo(window.GL, {});
    const datos = {
      goles_local: '2', goles_visitante: '1', tiros_local: 8, tiros_puerta_local: 4,
      posesion_local: 55, pase_local: 80, tiros_visitante: 5, tiros_puerta_visitante: 2,
      posesion_visitante: 45, pase_visitante: 70
    };
    expect(Mod.normalizarDatosIA(datos)).toMatchObject({ goles_local: 2, goles_visitante: 1, posesion_local: 55 });
    expect(() => Mod.normalizarDatosIA({ ...datos, goles_local: -1 })).toThrow(/incompletos/);
    expect(() => Mod.normalizarDatosIA({ ...datos, pase_local: 'abc' })).toThrow(/incompletos/);
  });

  it('libera aria-busy al terminar el análisis y usa el mismo texto en carga y notificación', () => {
    expect(codigoUI).toContain("analizar: 'Analizando captura...'");
    expect(codigoResultados).toContain("titulo: 'Analizando captura...'");
    expect(codigoResultados).toContain("GL.notificar('Analizando captura...', 'info', 'loader-circle');");
    expect(codigoResultados).toContain('if (typeof GL.finEstado === \'function\') GL.finEstado(panel);');
    expect(codigoUI).toContain('function finEstado(contenedor)');
    const contenedor = document.createElement('div');
    contenedor.setAttribute('aria-busy', 'true');
    document.body.appendChild(contenedor);
    window.GL.finEstado(contenedor);
    expect(contenedor.hasAttribute('aria-busy')).toBe(false);
  });

  it('restaura la última ruta válida sin borrar hashes de navegación', () => {
    expect(codigoSupabase).toContain('const hashSeguro = esAuth ? \'\' : hash;');
    expect(codigoSupabase).toContain('url.pathname + url.search + hashSeguro');
    expect(codigoApp).toContain('let _rutaInicial = null;');
    expect(codigoApp).toContain('function resolverRutaInicial(id)');
    expect(codigoApp).toContain('function fijarHashRuta(id)');
    expect(codigoApp).toContain('if (!_arranqueCompleto) return;');
    expect(codigoApp).toContain('const destino = resolverRutaInicial(_rutaInicial);');
    expect(codigoApp).not.toContain('await mostrar(destino || (location.hash ? rutaActual() : rutaPorDefecto()));');
  });

  it('unifica la configuración de jornadas sin duplicar el generador', () => {
    expect(codigoAdmin).toContain('function htmlResumenJornadas()');
    expect(codigoAdmin).toContain('function htmlJornadasSetup()');
    expect(codigoAdmin).toContain('id="config-jornadas"');
    expect(codigoAdmin).toContain('data-tab-ir="jornadas"');
    expect(codigoAdmin).toContain('data-tab-ir="config"');
    expect(codigoAdmin).not.toContain('pasoHTML(3, \'Jornadas\'');
    expect(codigoAdmin).toContain("id=\"nt-generar-fixture\"");
    expect(codigoAdmin).toContain("id=\"nt-guardar-jornada\"");
    expect(codigoAdmin).toContain('data-editar-jornada=');
    expect(codigoAdmin).toContain('data-abrir-jornada=');
    expect(codigoAdmin).toContain('data-cerrar-jornada=');
  });

  it('muestra la leyenda con jerarquía global y muestras de colores coherentes', () => {
    expect(codigoTabla).toContain('aria-label="Leyenda de colores de la tabla"');
    expect(codigoTabla).toContain('class="leyenda-muestra clasifica"');
    expect(codigoTabla).toContain('class="leyenda-muestra media"');
    expect(codigoTabla).toContain('class="leyenda-muestra descenso"');
    expect(codigoCSS).toContain('.leyenda-muestra.clasifica{background:var(--gl-success)}');
    expect(codigoCSS).toContain('.leyenda-muestra.descenso{background:var(--gl-brand)}');
    expect(codigoCSS.lastIndexOf('.tabla-leyenda{'))
      .toBeGreaterThan(codigoCSS.lastIndexOf('@media (max-width:780px){'));
  });

  it('compone las tarjetas de Partidos de hoy en una sola fila estable', () => {
    expect(codigoPNG).toContain('.exp-partido-card{');
    expect(codigoPNG).toContain('grid-template-columns:minmax(0,1fr) auto minmax(0,1fr)');
    expect(codigoPNG).toContain('exp-partido-eje');
    expect(codigoPNG).toContain('class="exp-partido-marcador ');
    expect(codigoPNG).toContain('class="exp-partido-estado ');
    expect(codigoPNG).not.toContain('.exp-partido-fila');
    expect(codigoPNG).not.toContain('flex-direction:row-reverse');
    expect(codigoPNG).toContain('font-variant-numeric:tabular-nums');
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const raiz = process.cwd();
const leer = ruta => readFileSync(resolve(raiz, ruta), 'utf8');
const codigoEST = leer('js/core/estadisticas.js');
const codigoStats = leer('js/modulos/stats-jornada.js');
const codigoExportar = leer('js/modulos/exportar-png.js');
const codigoConfig = leer('js/core/config.js');
const CONFIG = new Function(codigoConfig + '\nreturn CONFIG;')();

const JUGADORES = [
  { id: 'j1', nombre_usuario: 'Jugador Uno', pais: 'NI' },
  { id: 'j2', nombre_usuario: 'Jugador Dos', pais: 'AR' },
  { id: 'j3', nombre_usuario: 'Jugador Tres', pais: 'MX' },
  { id: 'j4', nombre_usuario: 'Jugador Cuatro & <marcado>', pais: 'NI' }
];

function partido(id, grupoId, jornada, localId, visitanteId, estado, gf, gc, extra = {}) {
  return Object.assign({
    id, torneo_id: 't1', grupo_id: grupoId, jornada,
    local_id: localId, visitante_id: visitanteId, estado,
    goles_local: gf, goles_visitante: gc,
    created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z'
  }, extra);
}

const HISTORIAL = [
  partido('p1', 'gA', 1, 'j1', 'j2', 'jugado', 3, 1),
  partido('p1-duplicado', 'gA', 1, 'j1', 'j2', 'jugado', 9, 0),
  partido('p2', 'gA', 2, 'j1', 'j3', 'jugado', 2, 0),
  partido('p3', 'gA', 3, 'j2', 'j3', 'jugado', 0, 0),
  partido('p4', 'gA', 4, 'j1', 'j2', 'walkover_local', 0, 0),
  partido('p5', 'gA', 5, 'j2', 'j3', 'jugado', 4, 0),
  partido('p6', 'gA', 6, 'j1', 'j3', 'pendiente', 0, 0),
  partido('p7', 'gA', 7, 'j1', 'j3', 'anulado', 9, 0),
  partido('p8', 'gA', 8, 'j1', 'j3', 'jugado', 5, 0, { anulado: true }),
  partido('p9', 'gA', 9, 'j1', 'j3', 'jornada_libre', 3, 0),
  partido('p10', 'gB', 10, 'j1', 'j2', 'jugado', 9, 0)
];

const EMPATES = [
  partido('e1', 'gA', 1, 'j1', 'j2', 'jugado', 1, 1),
  partido('e2', 'gA', 2, 'j3', 'j4', 'jugado', 1, 1)
];

const OPCIONES = {
  torneoId: 't1', grupoId: 'gA', nombreGrupo: 'Grupo A',
  jugadores: JUGADORES, totalJornadas: 22
};

let reservas;

beforeEach(() => {
  window.eval(codigoEST);
  reservas = {
    nombreJugador: window.GL.nombreJugador,
    signo: window.GL.signo,
    paisJugador: window.GL.paisJugador
  };
  window.GL.nombreJugador = id => (JUGADORES.find(j => j.id === id) || {}).nombre_usuario || id;
  window.GL.signo = n => (Number(n) > 0 ? '+' + Number(n) : String(Number(n) || 0));
  window.GL.paisJugador = id => (JUGADORES.find(j => j.id === id) || {}).pais || '';
});

afterEach(() => {
  Object.entries(reservas).forEach(([k, v]) => { window.GL[k] = v; });
});

describe('Podios acumulados por grupo', () => {
  it('acumula todas las jornadas válidas, sin duplicados ni datos de otros grupos', () => {
    const podios = window.EST.calcularPodiosAcumulados(HISTORIAL, OPCIONES);
    expect(podios.partidos).toBe(5);
    expect(podios.jornadas).toEqual([1, 2, 3, 4, 5]);
    expect(podios.nombreGrupo).toBe('Grupo A');
    expect(podios.grupoId).toBe('gA');

    const goles = podios.categorias.find(c => c.id === 'goles');
    expect(goles.titulo).toBe('Goles reales acumulados');
    expect(goles.filas.find(f => f.id === 'j1').gf).toBe(5);
    expect(goles.filas.find(f => f.id === 'j2').gf).toBe(5);
    /* Quien no marcó no entra en el podio, pero sigue en el detalle global. */
    expect(podios.jugadores.find(f => f.id === 'j3').gf).toBe(0);
    /* El walkover reglamentario (3-0) no se convierte en goles reales. */
    expect(goles.filas.find(f => f.id === 'j1').puntosReglamentarios).toBeGreaterThan(0);
  });

  it('calcula vallas y diferencia reales y usa desempates deterministas', () => {
    const podios = window.EST.calcularPodiosAcumulados(HISTORIAL, OPCIONES);
    const vallas = podios.categorias.find(c => c.id === 'vallas');
    /* j2 tiene dos 0 reales; j1 y j3 uno cada uno. La resolución por
       walkover no suma valla invicta. El empate se rompe por goles reales. */
    expect(vallas.filas.map(f => [f.id, f.vallas])).toEqual([
      ['j2', 2], ['j1', 1], ['j3', 1]
    ]);

    const dif = podios.categorias.find(c => c.id === 'diferencia');
    expect(dif.filas.map(f => [f.id, f.dif])).toEqual([
      ['j1', 4], ['j2', 2]
    ]);
    expect(podios.jugadores.find(f => f.id === 'j3').dif).toBe(-6);

    /* Los empatados en goles comparten posición y se ordenan por diferencia. */
    const goles = podios.categorias.find(c => c.id === 'goles');
    expect(goles.filas.every(f => f.posicion === 1)).toBe(true);
    expect(goles.filas.every(f => f.compartida)).toBe(true);
    expect(goles.filas.map(f => f.id)).toEqual(['j1', 'j2']);

    const menosGoles = podios.categorias.find(c => c.id === 'menos_goles');
    expect(menosGoles.titulo).toBe('Menos goles recibidos acumulados');
    expect(menosGoles.filas.map(f => [f.id, f.gc])).toEqual([
      ['j1', 1], ['j2', 3], ['j3', 6]
    ]);
    expect(podios.categorias.some(c => c.id === 'destacado')).toBe(false);
  });

  it('incluye la portería en 0 en el podio de menos goles recibidos y excluye a quien no jugó', () => {
    const sinGolesRecibidos = [partido('s1', 'gA', 1, 'j2', 'j3', 'jugado', 0, 0)];
    const podios = window.EST.calcularPodiosAcumulados(sinGolesRecibidos, OPCIONES);
    const categoria = podios.categorias.find(c => c.id === 'menos_goles');

    expect(categoria.filas.map(f => [f.id, f.gc])).toEqual([['j2', 0], ['j3', 0]]);
    expect(categoria.filas.every(f => f.posicion === 1 && f.compartida)).toBe(true);
    expect(categoria.filas.some(f => f.id === 'j1' || f.id === 'j4')).toBe(false);
  });

  it('muestra todos los empatados aunque superen los tres primeros lugares', () => {
    const podios = window.EST.calcularPodiosAcumulados(EMPATES, OPCIONES);
    const goles = podios.categorias.find(c => c.id === 'goles');
    expect(goles.filas).toHaveLength(4);
    expect(goles.filas.every(f => f.posicion === 1 && f.compartida)).toBe(true);
  });

  it('recalcular tras una corrección reemplaza el resultado sin duplicar', () => {
    const corregidos = HISTORIAL.map(p => p.id === 'p1'
      ? Object.assign({}, p, { goles_local: 5 }) : p);
    const podios = window.EST.calcularPodiosAcumulados(corregidos, OPCIONES);
    expect(podios.partidos).toBe(5);
    const goles = podios.categorias.find(c => c.id === 'goles');
    expect(goles.filas.find(f => f.id === 'j1').gf).toBe(7);
    expect(new Set(goles.filas.map(f => f.id)).size).toBe(goles.filas.length);
  });

  it('respeta el rango de jornadas del torneo', () => {
    const podios = window.EST.calcularPodiosAcumulados(HISTORIAL,
      Object.assign({}, OPCIONES, { totalJornadas: 3 }));
    expect(podios.jornadas).toEqual([1, 2, 3]);
    expect(podios.partidos).toBe(3);
  });
});

describe('Vista y exportación de podios', () => {
  function cargarStats() {
    const Modulos = {};
    const GL = Object.assign({}, window.GL, {
      vacio: (titulo, ico, accion, detalle) => '<div class="ea-vacio">' + titulo + '</div>',
      iniciales: () => '', letraGrupo: () => 'A', signo: window.GL.signo
    });
    const escapar = v => String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return new Function(
      'CONFIG', 'Modulos', 'GL', 'EST', 'icono', 'esc', 'iniciarIconos',
      codigoStats + '\nreturn Modulos["stats-jornada"];'
    )(CONFIG, Modulos, GL, window.EST, () => '', escapar, () => {});
  }

  function cargarExport() {
    const Modulos = {};
    const escapar = v => String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return new Function(
      'Modulos', 'GL', 'CONFIG', 'esc', 'iniciarIconos', 'console',
      codigoExportar + '\nreturn Modulos["exportar-png"];'
    )(Modulos, window.GL, CONFIG, escapar, () => {}, console);
  }

  it('muestra el bloque acumulado diferenciado del informe de jornada', () => {
    const Mod = cargarStats();
    const html = Mod._interno.htmlPodios(
      window.EST.calcularPodiosAcumulados(HISTORIAL, OPCIONES), 'A'
    );
    expect(html).toContain('PODIOS ACUMULADOS — GRUPO A');
    expect(html).toContain('Acumulado hasta J5');
    expect(html).toContain('distinto del informe de jornada');
    expect(html).toContain('Menos goles recibidos acumulados');
    expect(html).not.toContain('Jugador destacado acumulado');
    const escapado = Mod._interno.htmlPodios(
      window.EST.calcularPodiosAcumulados(EMPATES, OPCIONES), 'A'
    );
    expect(escapado).toContain('Jugador Cuatro &amp; &lt;marcado&gt;');
    expect(escapado).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('resalta en dorado ambos reconocimientos y etiqueta al jugador como MVP', () => {
    const Mod = cargarStats();
    const informe = window.EST.calcularInformeJornada([HISTORIAL[0]], {
      grupoId: 'gA', jornada: 1, jugadores: JUGADORES, estadoJornada: 'cerrada'
    });
    const html = Mod._interno.htmlDestacados(informe, 'A');

    expect(html).toContain('ea-partido-destacado');
    expect(html).toContain('ea-jugador-destacado');
    expect(html).toContain('class="ea-mvp"');
    expect(html).toContain('>MVP<');
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);

    const css = leer('css/estadisticas-avanzadas.css');
    expect(css).toContain('.ea-partido-destacado,');
    expect(css).toContain('#E8C36A');
  });

  it('conserva todas las secciones del informe PNG y añade los podios sin controles', () => {
    const mod = cargarExport();
    const informe = window.EST.calcularInformeJornada([HISTORIAL[0]], {
      grupoId: 'gA', jornada: 1, jugadores: JUGADORES, estadoJornada: 'cerrada'
    });
    informe.podios = window.EST.calcularPodiosAcumulados(EMPATES, OPCIONES);
    const html = mod._htmlInforme(informe, { letraGrupo: 'A', torneoNombre: 'Liga' });

    expect(html).toContain('width:1080px;height:1350px');
    expect(html).toContain('Indicadores de la jornada');
    expect(html).toContain('PODIOS ACUMULADOS — GRUPO A');
    expect(html).toContain('PARTIDO DESTACADO');
    expect(html).toContain('JUGADOR DESTACADO');
    expect(html).toContain('>MVP<');
    expect(html).toContain('Menos goles recibidos acumulados');
    expect(html).toContain('#E8C36A');
    expect(html).toContain('Detalle por jugador');
    expect(html).toContain('GOATS LATINOS');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<select');
    expect(html).toContain('Jugador Cuatro &amp; &lt;marcado&gt;');
  });
});

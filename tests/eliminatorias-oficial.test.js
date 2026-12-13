/* =====================================================================
   ELIMINATORIAS — Cuadro oficial, ida/vuelta, desempates y exportación.
   Carga los módulos en un sandbox con GL/CONFIG simulados. No usa red
   ni Supabase: sólo verifica la lógica y el HTML generado.
   ===================================================================== */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const raiz = process.cwd();
const leer = archivo => readFileSync(resolve(raiz, archivo), 'utf8');
const codigoElim = leer('js/modulos/eliminatorias.js');
const codigoExport = leer('js/modulos/exportar-png.js');

const GRUPOS = [
  { id: 'g-a', nombre: 'Grupo A' },
  { id: 'g-b', nombre: 'Grupo B' }
];

const JUGADORES = {
  'a1': { nombre: 'JOAQUIN.11SB', pais: 'pe' },
  'a2': { nombre: 'GØAT', pais: 'ar' },
  'a3': { nombre: 'MANUEL', pais: 'ni' },
  'a4': { nombre: 'CAICEDO', pais: 'co' },
  'a5': { nombre: 'URIELANTUNA', pais: 'mx' },
  'a6': { nombre: 'ESCORPIONCR7', pais: 'cr' },
  'b1': { nombre: 'THIAGOSAUCE', pais: 'br' },
  'b2': { nombre: 'ツƇНЄЯY', pais: 'cl' },
  'b3': { nombre: 'RIBERA504', pais: 'hn' },
  'b4': { nombre: 'SHANDERTUTIGRE', pais: 'gt' },
  'b5': { nombre: 'EBER502', pais: 'sv' },
  'b6': { nombre: 'XXINEFLEXXX', pais: 'ec' }
};

const TABLA_A = [
  { jugador_id: 'a1', grupo_id: 'g-a', pts: 46, dif: 19, gf: 52 },
  { jugador_id: 'a2', grupo_id: 'g-a', pts: 45, dif: 20, gf: 37 },
  { jugador_id: 'a3', grupo_id: 'g-a', pts: 44, dif: 19, gf: 47 },
  { jugador_id: 'a4', grupo_id: 'g-a', pts: 40, dif: 12, gf: 42 },
  { jugador_id: 'a5', grupo_id: 'g-a', pts: 39, dif: 8, gf: 40 },
  { jugador_id: 'a6', grupo_id: 'g-a', pts: 35, dif: 2, gf: 29 }
];

const TABLA_B = [
  { jugador_id: 'b1', grupo_id: 'g-b', pts: 54, dif: 35, gf: 54 },
  { jugador_id: 'b2', grupo_id: 'g-b', pts: 44, dif: 20, gf: 43 },
  { jugador_id: 'b3', grupo_id: 'g-b', pts: 40, dif: 4, gf: 28 },
  { jugador_id: 'b4', grupo_id: 'g-b', pts: 39, dif: 12, gf: 41 },
  { jugador_id: 'b5', grupo_id: 'g-b', pts: 36, dif: 7, gf: 33 },
  { jugador_id: 'b6', grupo_id: 'g-b', pts: 35, dif: 12, gf: 46 }
];

const MIEMBROS = [
  ...TABLA_A.map(f => ({ jugador_id: f.jugador_id, grupo_id: 'g-a' })),
  ...TABLA_B.map(f => ({ jugador_id: f.jugador_id, grupo_id: 'g-b' }))
];

function esc(t) {
  return String(t === null || t === undefined ? '' : t).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function icono(nombre) { return '<i data-lucide="' + esc(nombre) + '"></i>'; }

function crearGL() {
  const ctx = {
    torneo: { id: 't1', total_jornadas: 22 },
    grupos: GRUPOS.map(g => ({ ...g })),
    miembros: MIEMBROS.map(m => ({ ...m })),
    jugadores: Object.keys(JUGADORES).map(id => ({
      id, nombre_usuario: JUGADORES[id].nombre, pais: JUGADORES[id].pais, activo: true
    })),
    clasificacion: TABLA_A.concat(TABLA_B).map(f => ({ ...f })),
    sanciones: []
  };

  const ordenar = arr => arr.slice().sort((a, b) =>
    (b.pts || 0) - (a.pts || 0) || (b.dif || 0) - (a.dif || 0) || (b.gf || 0) - (a.gf || 0));

  const GL = {
    ctx,
    torneo: () => ctx.torneo,
    torneoId: () => ctx.torneo.id,
    grupos: () => ctx.grupos.map(g => ({ ...g })),
    grupo: id => ctx.grupos.find(g => g.id === id) || null,
    letraGrupo: g => String((g && g.nombre) || '').slice(-1).toUpperCase(),
    grupoDeJugador: id => {
      const m = ctx.miembros.find(x => x.jugador_id === id);
      return m ? GL.grupo(m.grupo_id) : null;
    },
    clasificacion: gid => ordenar(gid
      ? ctx.clasificacion.filter(c => c.grupo_id === gid)
      : ctx.clasificacion),
    posicion: (id, gid) => {
      const tabla = GL.clasificacion(gid || (GL.grupoDeJugador(id) || {}).id);
      const i = tabla.findIndex(c => c.jugador_id === id);
      return i < 0 ? null : i + 1;
    },
    nombreJugador: id => (JUGADORES[id] ? JUGADORES[id].nombre : 'Por definir'),
    paisJugador: id => (JUGADORES[id] ? JUGADORES[id].pais : ''),
    banderaUrl: pais => (pais ? 'https://flagcdn.com/w40/' + pais + '.png' : ''),
    resultado: p => {
      const gf = Number(p && p.goles_local) || 0;
      const gc = Number(p && p.goles_visitante) || 0;
      const pendiente = !p || p.estado === 'pendiente';
      return { gf, gc, pendiente, texto: pendiente ? '—' : gf + ' - ' + gc };
    },
    esAdmin: () => false
  };
  return GL;
}

function cargarEliminatorias(GLen) {
  const Modulos = {};
  const crear = new Function(
    'GL', 'CONFIG', 'Modulos', 'sb', 'window', 'document', 'esc', 'icono',
    'iniciarIconos', 'ESTADOS_PARTIDO', 'requestAnimationFrame', 'setTimeout',
    'ResizeObserver', 'console',
    codigoElim + '\nreturn Modulos.eliminatorias;'
  );
  return crear(
    GLen,
    { JORNADA_PLAYOFF_INICIO: 23, JORNADA_PLAYOFF_FIN: 30 },
    Modulos,
    { from: () => { throw new Error('sb no disponible en pruebas'); } },
    globalThis.window,
    globalThis.document,
    esc,
    icono,
    () => {},
    { pendiente: { label: 'Pendiente' }, jugado: { label: 'Jugado' } },
    cb => cb(),
    (fn) => fn(),
    function () { this.observe = () => {}; this.disconnect = () => {}; },
    console
  );
}

function cargarExport(GLen) {
  const Modulos = {};
  const crear = new Function(
    'GL', 'Modulos', 'document', 'window', 'esc', 'icono', 'iniciarIconos',
    'console', 'setTimeout', 'requestAnimationFrame', 'html2canvas',
    codigoExport + '\nreturn Modulos["exportar-png"];'
  );
  return crear(GLen, Modulos, globalThis.document, globalThis.window,
    esc, icono, () => {}, console, (fn) => fn(), cb => cb(), undefined);
}

let secuencia = 0;
function fila(jornada, local, visitante, gl, gv, extra) {
  secuencia += 1;
  return {
    id: 'p' + secuencia,
    torneo_id: 't1',
    grupo_id: 'g-a',
    jornada,
    local_id: local,
    visitante_id: visitante,
    goles_local: gl,
    goles_visitante: gv,
    estado: 'jugado',
    es_extra: !!extra
  };
}

/* Resuelve un cruce a favor del primer jugador (a) sin depender del orden
   local/visitante guardado: ida a 2-0, vuelta b 0-1. */
function resolverPar(partidos, base, a, b, marcadorA, marcadorB) {
  const globalA = marcadorA === undefined ? 3 : marcadorA;
  const globalB = marcadorB === undefined ? 0 : marcadorB;
  partidos.push(fila(base, a, b, globalA, globalB));
  partidos.push(fila(base + 1, b, a, globalB, globalA));
}

function preparar() {
  secuencia = 0;
  const GL = crearGL();
  const Mod = cargarEliminatorias(GL);
  Mod.partidos = [];
  Mod.seeds = Mod._test.calcularSeeds();
  return { GL, Mod };
}

describe('Eliminatorias · distribución oficial', () => {
  it('calcula exactamente los seis clasificados de cada grupo', () => {
    const { Mod } = preparar();
    expect(Mod.seeds.A).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
    expect(Mod.seeds.B).toEqual(['b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
  });

  it('arma el Play-In en el orden oficial P1..P4', () => {
    const { Mod } = preparar();
    const m = Mod._test.construirModelo();
    expect(m.playin.map(t => [t.a.id, t.b.id])).toEqual([
      ['b3', 'a6'], // P1: 3.º B vs 6.º A → RIBERA504 / ESCORPIONCR7
      ['a3', 'b6'], // P2: 3.º A vs 6.º B → MANUEL / XXINEFLEXXX
      ['b4', 'a5'], // P3: 4.º B vs 5.º A → SHANDERTUTIGRE / URIELANTUNA
      ['a4', 'b5']  // P4: 4.º A vs 5.º B → CAICEDO / EBER502
    ]);
  });

  it('ubica a los clasificados directos en Cuartos y deja slots dinámicos', () => {
    const { Mod } = preparar();
    const m = Mod._test.construirModelo();
    expect(m.cuartos.map(t => t.a.id)).toEqual(['a1', 'b2', 'b1', 'a2']);
    expect(m.cuartos.map(t => t.b.pendiente)).toEqual([true, true, true, true]);
    expect(m.cuartos[0].b.nombre).toBe('Ganador Partida 3');
    expect(m.cuartos[1].b.nombre).toBe('Ganador Partida 2');
    expect(m.cuartos[2].b.nombre).toBe('Ganador Partida 4');
    expect(m.cuartos[3].b.nombre).toBe('Ganador Partida 1');
    expect(m.semis.map(t => [t.a.nombre, t.b.nombre])).toEqual([
      ['Ganador Cuartos 1', 'Ganador Cuartos 2'],
      ['Ganador Cuartos 3', 'Ganador Cuartos 4']
    ]);
    expect(m.final[0].a.nombre).toBe('Ganador Semifinal 1');
    expect(m.final[0].b.nombre).toBe('Ganador Semifinal 2');
    expect(m.campeon).toBeNull();
    expect(m.tercero).toBeNull();
    expect(m.estado).toBe('Sin generar');
  });

  it('dibuja las etiquetas solicitadas y nunca corona antes de tiempo', () => {
    const { Mod } = preparar();
    const m = Mod._test.construirModelo();
    const html = Mod._test.htmlBracket(m);
    expect(html).toContain('DIRECTO A CUARTOS');
    expect(html).toContain('CLASIFICADO —');
    expect(html).toContain('1.º Grupo A');
    expect(html).toContain('Ganador Partida 3');
    expect(html).toContain('Ganador Semifinal 1');
    expect(html).toContain('GRAN FINAL');
    expect(html).toContain('data-round="final"');
    expect(html).toContain('br-card-final');
    expect(html).toContain('Por definir');
    expect(html).toContain('flagcdn.com');
    expect(html).not.toContain('Título confirmado');
  });
});

describe('Eliminatorias · resolución deportiva', () => {
  const ida = (a, b, ga, gb) => fila(23, a, b, ga, gb);
  const vuelta = (a, b, ga, gb) => fila(24, b, a, gb, ga);

  it('suma el global por identidad aunque la ida esté guardada al revés', () => {
    const { Mod } = preparar();
    // P1 real en base: ESCORPIONCR7 (local) 1-1 RIBERA504 (visita).
    const idaRev = fila(23, 'a6', 'b3', 1, 1);
    const vueltaNormal = fila(24, 'b3', 'a6', 0, 0);
    const r = Mod._test.calcularResultadoCruce('b3', 'a6', idaRev, vueltaNormal, null);
    expect(r.globalA).toBe(1);
    expect(r.globalB).toBe(1);
    expect(r.golesVisitaA).toBe(1); // RIBERA marcó de visita en la ida
    expect(r.golesVisitaB).toBe(0);
    expect(r.ganador).toBe('b3');
    expect(r.estadoCruce).toBe('resuelto_visita');
    expect(r.textoIda).toBe('1 - 1');
    expect(r.textoGlobal).toBe('1 - 1');
  });

  it('resuelve por global sin recurrir a la visita', () => {
    const { Mod } = preparar();
    const r = Mod._test.calcularResultadoCruce('b4', 'a5',
      ida('b4', 'a5', 2, 0), vuelta('b4', 'a5', 0, 1), null);
    expect(r.globalA).toBe(2);
    expect(r.globalB).toBe(1);
    expect(r.ganador).toBe('b4');
    expect(r.estadoCruce).toBe('resuelto');
  });

  it('exige partido extra cuando empatan global y goles de visita', () => {
    const { Mod } = preparar();
    const r = Mod._test.calcularResultadoCruce('b4', 'a5',
      ida('b4', 'a5', 1, 0), vuelta('b4', 'a5', 0, 1), null);
    expect(r.ganador).toBeNull();
    expect(r.necesitaExtra).toBe(true);
    expect(r.estadoCruce).toBe('necesita_extra');
  });

  it('el extra independiente define al ganador sin tocar ida ni vuelta', () => {
    const { Mod } = preparar();
    const i = ida('b4', 'a5', 1, 0);
    const v = vuelta('b4', 'a5', 0, 1);
    const extra = fila(41, 'b4', 'a5', 2, 1, true);
    const r = Mod._test.calcularResultadoCruce('b4', 'a5', i, v, extra);
    expect(r.ganador).toBe('b4');
    expect(r.estadoCruce).toBe('resuelto_extra');
    expect(r.extraA).toBe(2);
    expect(r.extraB).toBe(1);
    expect(r.textoIda).toBe('1 - 0');
    expect(r.textoVuelta).toBe('0 - 1');
    expect(i.goles_local).toBe(1);
    expect(v.goles_local).toBe(1);
    expect(v.goles_visitante).toBe(0);
  });

  it('si el extra también empata avanza el local (mejor clasificado)', () => {
    const { Mod } = preparar();
    const r = Mod._test.calcularResultadoCruce('b4', 'a5',
      ida('b4', 'a5', 1, 0), vuelta('b4', 'a5', 0, 1), fila(41, 'a5', 'b4', 1, 1, true));
    expect(r.ganador).toBe('a5');
    expect(r.estadoCruce).toBe('resuelto_extra');
  });

  it('un extra pendiente bloquea la clasificación', () => {
    const { Mod } = preparar();
    const extra = fila(41, 'b4', 'a5', 0, 0, true);
    extra.estado = 'pendiente';
    const r = Mod._test.calcularResultadoCruce('b4', 'a5',
      ida('b4', 'a5', 1, 0), vuelta('b4', 'a5', 0, 1), extra);
    expect(r.ganador).toBeNull();
    expect(r.estadoCruce).toBe('necesita_extra');
  });
});

describe('Eliminatorias · progresión oficial', () => {
  it('cruza Cuartos según Q1 A1/P3, Q2 B2/P2, Q3 B1/P4, Q4 A2/P1', () => {
    const { Mod } = preparar();
    const partidos = [];
    resolverPar(partidos, 23, 'b3', 'a6');
    resolverPar(partidos, 23, 'a3', 'b6');
    resolverPar(partidos, 23, 'b4', 'a5');
    resolverPar(partidos, 23, 'a4', 'b5');
    Mod.partidos = partidos;

    const m = Mod._test.construirModelo();
    expect(m.playin.every(t => t.ganador)).toBe(true);
    expect(m.estado).toBe('Cuartos');

    const plan = Mod._test.planificarSiguiente(m, Mod.seeds);
    expect(plan.fase).toBe('cuartos');
    expect(plan.cruces).toEqual([
      ['a1', 'b4'],
      ['b2', 'a3'],
      ['b1', 'a4'],
      ['a2', 'b3']
    ]);

    const filas = Mod._test.construirFilas('cuartos', plan.cruces, 'g-a', 't1');
    expect(filas).toHaveLength(8);
    expect(filas.filter(f => f.jornada === 25)).toHaveLength(4);
    expect(filas.filter(f => f.jornada === 26)).toHaveLength(4);
  });

  it('bloquea Cuartos si un Play-In todavía necesita extra', () => {
    const { Mod } = preparar();
    const partidos = [];
    resolverPar(partidos, 23, 'b3', 'a6');
    resolverPar(partidos, 23, 'a3', 'b6');
    resolverPar(partidos, 23, 'b4', 'a5');
    // P4 empatado: 1-0 y 0-1 → global y visita iguales, sin extra.
    partidos.push(fila(23, 'a4', 'b5', 1, 0));
    partidos.push(fila(24, 'b5', 'a4', 1, 0));
    Mod.partidos = partidos;

    const m = Mod._test.construirModelo();
    expect(m.playin[3].estadoCruce).toBe('necesita_extra');
    const plan = Mod._test.planificarSiguiente(m, Mod.seeds);
    expect(plan.error).toMatch(/Play-In/);
  });

  it('avanza Semifinales, Final y campeón sólo con resultados definitivos', () => {
    const { Mod } = preparar();
    const partidos = [];

    // Play-In
    resolverPar(partidos, 23, 'b3', 'a6');
    resolverPar(partidos, 23, 'a3', 'b6');
    resolverPar(partidos, 23, 'b4', 'a5');
    resolverPar(partidos, 23, 'a4', 'b5');

    // Cuartos oficiales
    resolverPar(partidos, 25, 'a1', 'b4');
    resolverPar(partidos, 25, 'b2', 'a3');
    resolverPar(partidos, 25, 'b1', 'a4');
    resolverPar(partidos, 25, 'a2', 'b3');

    Mod.partidos = partidos;
    let m = Mod._test.construirModelo();
    expect(m.estado).toBe('Semifinales');
    expect(m.cuartos.map(t => t.ganador)).toEqual(['a1', 'b2', 'b1', 'a2']);

    let plan = Mod._test.planificarSiguiente(m, Mod.seeds);
    expect(plan.fase).toBe('semis');
    expect(plan.cruces).toEqual([['a1', 'b2'], ['b1', 'a2']]);

    // Semifinales
    resolverPar(partidos, 27, 'a1', 'b2');
    resolverPar(partidos, 27, 'b1', 'a2');
    Mod.partidos = partidos;
    m = Mod._test.construirModelo();
    expect(m.estado).toBe('Final en curso');

    plan = Mod._test.planificarSiguiente(m, Mod.seeds);
    expect(plan.fase).toBe('final');
    expect(plan.cruces).toEqual([['a1', 'b1']]);

    // Gran Final
    resolverPar(partidos, 29, 'a1', 'b1');
    Mod.partidos = partidos;
    m = Mod._test.construirModelo();
    expect(m.final[0].ganador).toBe('a1');
    expect(m.campeon).toBe('a1');
    expect(m.estado).toBe('Completa');
    // Tercer lugar automático: a2 (45 pts) supera a b2 (44 pts).
    expect(m.tercero).toBe('a2');

    const html = Mod._test.htmlBracket(m);
    expect(html).toContain('Título confirmado');
    expect(html).toContain('JOAQUIN.11SB');
  });

  it('no permite regenerar una ronda ya existente', () => {
    const { Mod } = preparar();
    const partidos = [];
    resolverPar(partidos, 23, 'b3', 'a6');
    resolverPar(partidos, 23, 'a3', 'b6');
    resolverPar(partidos, 23, 'b4', 'a5');
    resolverPar(partidos, 23, 'a4', 'b5');
    Mod.partidos = partidos;
    let m = Mod._test.construirModelo();
    let plan = Mod._test.planificarSiguiente(m, Mod.seeds);
    const filas = Mod._test.construirFilas('cuartos', plan.cruces, 'g-a', 't1');
    Mod.partidos = partidos.concat(filas.map(f => ({ ...f, estado: 'pendiente' })));
    m = Mod._test.construirModelo();
    plan = Mod._test.planificarSiguiente(m, Mod.seeds);
    expect(plan.error).toMatch(/Completá todos los resultados de Cuartos/);
  });

  it('usa jornadas de extra fuera de las rondas oficiales (31+)', () => {
    const { Mod } = preparar();
    expect(Mod._test.jornadaExtraPara('previa', 0)).toBe(31);
    expect(Mod._test.jornadaExtraPara('previa', 3)).toBe(34);
    expect(Mod._test.jornadaExtraPara('cuartos', 1)).toBe(42);
    expect(Mod._test.jornadaExtraPara('semis', 0)).toBe(51);
    expect(Mod._test.jornadaExtraPara('final', 0)).toBe(61);
  });
});

describe('Eliminatorias · exportación PNG dedicada', () => {
  function modeloCompleto(Mod) {
    const partidos = [];
    resolverPar(partidos, 23, 'b3', 'a6');
    resolverPar(partidos, 23, 'a3', 'b6');
    resolverPar(partidos, 23, 'b4', 'a5');
    resolverPar(partidos, 23, 'a4', 'b5');
    resolverPar(partidos, 25, 'a1', 'b4');
    resolverPar(partidos, 25, 'b2', 'a3');
    resolverPar(partidos, 25, 'b1', 'a4');
    resolverPar(partidos, 25, 'a2', 'b3');
    resolverPar(partidos, 27, 'a1', 'b2');
    resolverPar(partidos, 27, 'b1', 'a2');
    resolverPar(partidos, 29, 'a1', 'b1');
    Mod.partidos = partidos;
    return Mod._test.construirModelo();
  }

  it('genera la lámina 1280×720 con cabecera, columnas, trofeo y pie', () => {
    const { GL, Mod } = preparar();
    const exporter = cargarExport(GL);
    const modelo = modeloCompleto(Mod);
    const html = exporter._htmlEliminatorias(modelo, { fecha: '12/12/2026 20:00' });

    expect(html).toContain('GOATS LATINOS <span>2026</span>');
    expect(html).toContain('CAMINO AL CAMPEONATO');
    expect(html).toContain('ELIMINATORIAS OFICIALES');
    expect(html).toContain('PLAY-IN');
    expect(html).toContain('CUARTOS');
    expect(html).toContain('SEMIFINALES');
    expect(html).toContain('GRAN FINAL');
    expect(html).toContain('CRITERIOS');
    expect(html).toContain('Gol de visita como desempate');
    expect(html).toContain('Partido extra independiente en casa del mejor clasificado');
    expect(html).toContain('Tercer lugar automático por rendimiento estadístico');
    expect(html).toContain('12/12/2026 20:00');
    expect(html).toContain('GOATS LATINOS · Cuadro oficial');
    expect(html).toContain('width:1280px;height:720px');
    expect(html).toContain('M8 21h8'); // trofeo SVG inline
    expect(html).not.toContain('data-lucide'); // Lucide no corre en html2canvas
    expect(html).toContain('JOAQUIN.11SB');
    expect(html).toContain('ツƇНЄЯY');
    expect(html).toContain('Título confirmado');
    expect((html.match(/class="ex-card /g) || []).length).toBe(11);
    expect((html.match(/class="ex-col-head/g) || []).length).toBe(4);
    expect((html.match(/flagcdn\.com/g) || []).length).toBe(22);
  });

  it('refleja un cuadro pendiente sin inventar campeón', () => {
    const { GL, Mod } = preparar();
    const exporter = cargarExport(GL);
    const modelo = Mod._test.construirModelo();
    const html = exporter._htmlEliminatorias(modelo, { fecha: '01/01/2026 10:00' });
    expect(html).toContain('PENDIENTE');
    expect(html).toContain('Por definir');
    expect(html).toContain('Ganador Partida 3');
    expect(html).toContain('Se define en la Gran Final');
    expect(html).not.toContain('Título confirmado');
  });
});

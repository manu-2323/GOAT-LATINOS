import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const raiz = process.cwd();
const leer = ruta => readFileSync(resolve(raiz, ruta), 'utf8');
const codigoInicio = leer('js/modulos/inicio.js');
const codigoConfig = leer('js/core/config.js');
const CONFIG = new Function(codigoConfig + '\nreturn CONFIG;')();

const GL = window.GL;
const Auth = window.Auth;
const reservas = {
  consultar: GL.consultar,
  esAdmin: GL.esAdmin,
  ctx: GL.ctx,
  usuario: Auth.usuario,
  jugador: Auth.jugador,
  EST: window.EST
};

function respuesta(tabla, valorNuevo) {
  const base = {
    torneos: [{ id: 't1', nombre: 'Liga', total_jornadas: 22 }],
    grupos: [{ id: 'gA', nombre: 'Grupo A' }],
    jugadores: [{ id: 'j1', nombre_usuario: 'MANU', torneo_id: 't1', user_id: 'u-manu' }],
    participantes_publicos: [],
    torneo_participantes: [{ torneo_id: 't1', jugador_id: 'j1', estado: 'activo' }],
    grupo_jugadores: [{ grupo_id: 'gA', jugador_id: 'j1' }],
    jornadas: [],
    clasificacion: [],
    sanciones: []
  };
  const datos = valorNuevo && tabla === 'torneos'
    ? [{ id: 't1', nombre: valorNuevo, total_jornadas: 22 }]
    : (base[tabla] || []);
  return { data: datos, error: null };
}

beforeEach(() => {
  Auth.usuario = { id: 'u-manu' };
  Auth.jugador = null;
  GL.esAdmin = () => true;
  GL.invalidar();
});

afterEach(() => {
  vi.restoreAllMocks();
  GL.consultar = reservas.consultar;
  GL.esAdmin = reservas.esAdmin;
  GL.ctx = reservas.ctx;
  Auth.usuario = reservas.usuario;
  Auth.jugador = reservas.jugador;
  window.EST = reservas.EST;
  GL.invalidar();
});

describe('Carga de contexto sin duplicados ni respuestas obsoletas', () => {
  it('una sola lectura de participantes y una sola tanda de consultas concurrentes', async () => {
    GL.consultar = vi.fn(async tabla => respuesta(tabla));
    const primera = GL.cargarContexto(false);
    const segunda = GL.cargarContexto(false);
    await Promise.all([primera, segunda]);

    const consultadas = GL.consultar.mock.calls.map(c => c[0]);
    expect(consultadas).toHaveLength(8);
    expect(consultadas.filter(t => t === 'participantes_publicos')).toHaveLength(0);
    expect(consultadas.filter(t => t === 'torneo_participantes')).toHaveLength(1);
    expect(GL.ctx.torneo.nombre).toBe('Liga');
  });

  it('la caché reciente evita volver a consultar al navegar', async () => {
    GL.consultar = vi.fn(async tabla => respuesta(tabla));
    await GL.cargarContexto(false);
    await GL.cargarContexto(false);
    expect(GL.consultar).toHaveBeenCalledTimes(8);
  });

  it('una respuesta vieja no sobrescribe al contexto más reciente', async () => {
    let resolving = [];
    let llamada = 0;
    GL.consultar = vi.fn(tabla => {
      llamada++;
      if (llamada <= 8) {
        return new Promise(res => {
          resolving.push(() => res(respuesta(tabla, 'Vieja')));
        });
      }
      return Promise.resolve(respuesta(tabla, 'Nueva'));
    });

    const vieja = GL.cargarContexto(true);
    const nueva = GL.cargarContexto(true);
    await nueva;
    expect(GL.ctx.torneo.nombre).toBe('Nueva');

    resolving.forEach(resolver => resolver());
    await vieja;
    expect(GL.ctx.torneo.nombre).toBe('Nueva');
    expect(GL.consultar).toHaveBeenCalledTimes(16);

    /* La promesa vigente sigue siendo la nueva: no se reinicia la caché. */
    await GL.cargarContexto(false);
    expect(GL.consultar).toHaveBeenCalledTimes(16);
  });

  it('invalidar permite una carga fresca y limpia el estado en vuelo', async () => {
    GL.consultar = vi.fn(async tabla => respuesta(tabla));
    await GL.cargarContexto(false);
    GL.invalidar();
    expect(GL._ctxPromise).toBeNull();
    expect(GL._ctxEnVuelo).toBe(false);
    await GL.cargarContexto(false);
    expect(GL.consultar).toHaveBeenCalledTimes(16);
  });
});

const JUGADORES = [
  { id: 'j-manu', nombre_usuario: 'MANU ADMIN', pais: 'NI', user_id: 'u-manu' },
  { id: 'j-rival1', nombre_usuario: 'RIVAL UNO', pais: 'AR', user_id: 'u-rival1' },
  { id: 'j-rival2', nombre_usuario: 'RIVAL DOS', pais: 'MX', user_id: 'u-rival2' }
];

function crearInicio(auth) {
  const GLmock = {
    ctx: {
      torneo: { id: 't1', nombre: 'Liga', temporada: '2026' },
      jugadores: JUGADORES,
      jugadoresGlobales: JUGADORES,
      grupos: [{ id: 'gA', nombre: 'Grupo A' }],
      miembros: JUGADORES.map(j => ({ jugador_id: j.id, grupo_id: 'gA' })),
      jornadas: [
        { numero: 1, grupo_id: 'gA', torneo_id: 't1', estado: 'cerrada', fecha: '2026-01-01' },
        { numero: 2, grupo_id: 'gA', torneo_id: 't1', estado: 'programada', fecha: '2027-01-01' },
        { numero: 3, grupo_id: 'gA', torneo_id: 't1', estado: 'programada', fecha: '2027-02-01' }
      ],
      clasificacion: []
    },
    skeleton: () => '', error: () => '', vacio: (t) => '<div>' + t + '</div>',
    badge: () => '', fechaLarga: () => '', avatarHTML: () => '', banderaHTML: () => '',
    nombrePais: () => '', linkWhatsapp: () => '', tel: null,
    esAdmin: () => true,
    asegurarAdmin: vi.fn(async () => true),
    cargarContexto: vi.fn(async () => {}),
    torneo: () => ({ id: 't1', nombre: 'Liga', temporada: '2026' }),
    partidos: vi.fn(async () => [
      { id: 'p1', jornada: 3, local_id: 'j-manu', visitante_id: 'j-rival1', estado: 'pendiente', goles_local: 0, goles_visitante: 0 },
      { id: 'p2', jornada: 1, local_id: 'j-rival2', visitante_id: 'j-manu', estado: 'jugado', goles_local: 2, goles_visitante: 1 },
      { id: 'p3', jornada: 2, local_id: 'j-rival1', visitante_id: 'j-rival2', estado: 'pendiente', goles_local: 0, goles_visitante: 0 }
    ]),
    jugador: id => JUGADORES.find(j => j.id === id) || null,
    jugadores: () => JUGADORES,
    grupoDeJugador: () => ({ id: 'gA', nombre: 'Grupo A' }),
    grupo: () => ({ id: 'gA', nombre: 'Grupo A' }),
    letraGrupo: () => 'A', signo: n => String(n),
    nombreJugador: id => (JUGADORES.find(j => j.id === id) || {}).nombre_usuario || id,
    resultado: p => ({
      gf: Number(p.goles_local) || 0, gc: Number(p.goles_visitante) || 0,
      pendiente: p.estado === 'pendiente', texto: '—'
    }),
    partesEnZona: () => ({ day: 1, month: 2, year: 2027, hour: 12, minute: 0 }),
    clasificacion: () => [], jugadoresSinGrupo: () => [],
    grupoInicial: () => ({ id: 'gA', nombre: 'Grupo A' })
  };
  const Mod = new Function(
    'CONFIG', 'Modulos', 'GL', 'Auth', 'icono', 'esc', 'iniciarIconos',
    codigoInicio + '\nreturn Modulos.inicio;'
  )(CONFIG, {}, GLmock, auth, () => '', v => String(v === null || v === undefined ? '' : v), () => {});
  return { Mod, GLmock };
}

describe('Partidos personales del administrador que también juega', () => {
  it('resuelve al jugador por id estable y muestra próximo y último partido suyos', async () => {
    window.EST = null;
    const { Mod } = crearInicio({ usuario: { id: 'u-manu' }, jugador: null });
    const el = document.createElement('div');
    await Mod.render(el);
    const html = el.innerHTML;

    expect(html).toContain('Mis partidos');
    expect(html).toContain('ini-mis-partidos');
    const bloque = html.slice(html.indexOf('ini-mis-partidos'), html.indexOf('</section>', html.indexOf('ini-mis-partidos')));
    expect(bloque).toContain('Jornada 3');
    expect(bloque).toContain('Jornada 1');
    expect(bloque).not.toContain('Jornada 2');
    expect(bloque).toContain('RIVAL UNO');
    expect(bloque).toContain('RIVAL DOS');
    expect(bloque).toContain('MANU ADMIN');
  });

  it('no vincula por nombre visible: sin coincidencia de user_id no muestra tarjetas', async () => {
    window.EST = null;
    const { Mod } = crearInicio({ usuario: { id: 'u-sin-perfil' }, jugador: { id: 'j-manu', user_id: 'otro' } });
    const el = document.createElement('div');
    await Mod.render(el);
    const html = el.innerHTML;

    expect(html).toContain('no tiene un jugador vinculado');
    expect(html).not.toContain('ini-partido');
    expect(html).not.toMatch(/MANU ADMIN · (LOCAL|VISITANTE)/);
  });

  it('no fuerza otra carga de contexto cuando el router ya la hizo', async () => {
    window.EST = null;
    const { Mod, GLmock } = crearInicio({ usuario: { id: 'u-manu' }, jugador: null });
    const el = document.createElement('div');
    await Mod.render(el);
    expect(GLmock.cargarContexto).not.toHaveBeenCalled();
    expect(GLmock.partidos).toHaveBeenCalledTimes(1);
  });
});

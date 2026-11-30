import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Pruebas AISLADAS: localStorage de jsdom y sb.rpc simulado. No se escribe
   en Supabase ni se tocan jornadas, participantes ni resultados reales. */
const raiz = process.cwd();
const leer = ruta => readFileSync(resolve(raiz, ruta), 'utf8');
const codigoAdmin = leer('js/modulos/admin.js');
const codigoConfig = leer('js/core/config.js');

const JUGADORES = [
  { id: 'j1', nombre_usuario: 'LOCAL PRUEBA', pais: 'NI', user_id: 'u-local' },
  { id: 'j2', nombre_usuario: 'VISITANTE PRUEBA', pais: 'AR', user_id: 'u-visita' }
];

function crearAdmin(rpc) {
  const Modulos = {};
  const GL = {
    ctx: { torneo: { id: 't1' }, jugadores: JUGADORES },
    torneo: () => ({ id: 't1', nombre: 'Liga', total_jornadas: 22 }),
    torneoId: () => 't1',
    jugadores: () => JUGADORES,
    jugador: id => JUGADORES.find(j => j.id === id) || null,
    letraGrupo: () => 'A',
    grupoDeJugador: () => ({ id: 'g1', nombre: 'Grupo A' }),
    banderaHTML: () => '',
    notificar: vi.fn(),
    mensaje: e => (e && e.message) || String(e || ''),
    invalidar: vi.fn(),
    cargarContexto: vi.fn(async () => {}),
    partidos: vi.fn(async () => []),
    grupos: () => [{ id: 'g1', nombre: 'Grupo A' }]
  };
  const CONFIG = new Function(codigoConfig + '\nreturn CONFIG;')();
  const sb = { rpc: rpc || vi.fn(async () => ({ data: { ok: true, mensaje: 'Jornada guardada' }, error: null })) };
  const Mod = new Function(
    'CONFIG', 'Modulos', 'GL', 'Auth', 'icono', 'esc', 'iniciarIconos', 'sb',
    codigoAdmin + '\nreturn Modulos.admin;'
  )(CONFIG, Modulos, GL, { usuario: { id: 'admin-1' } },
    () => '', v => String(v === null || v === undefined ? '' : v), () => {}, sb);
  Mod.render = vi.fn();
  return { Mod, GL, sb };
}

function contenedor() {
  const cont = document.createElement('div');
  cont.innerHTML =
    '<input id="nt-manual-numero" value="2">' +
    '<input id="nt-manual-fecha" value="29/11/2026">' +
    '<select id="nt-manual-grupo"><option value="g1" selected>Grupo A</option></select>' +
    '<p id="nt-borrador-estado"></p>' +
    '<button type="button" id="nt-guardar-jornada">Guardar jornada</button>' +
    '<div id="nt-partidos"></div>';
  document.body.appendChild(cont);
  return cont;
}

function agregarFila(cont, local, visitante) {
  const fila = document.createElement('div');
  fila.setAttribute('data-fila-partido', '');
  fila.innerHTML = '<input type="hidden" data-local value="' + local + '">' +
    '<input type="hidden" data-visita value="' + visitante + '">';
  cont.querySelector('#nt-partidos').appendChild(fila);
  return fila;
}

let Mod;

beforeEach(() => {
  window.localStorage.clear();
  document.body.innerHTML = '';
  Mod = crearAdmin().Mod;
});

afterEach(() => {
  Mod._pruebas.borradorJornada.limpiar(document.createElement('div'));
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  window.localStorage.clear();
});

describe('Borradores del formulario manual de jornadas', () => {
  it('captura sólo campos del formulario, con claves local/visitante y sin credenciales', () => {
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    const datos = Mod._pruebas.borradorJornada.capturar(cont);

    expect(datos).toEqual({
      numero: '2', fecha: '29/11/2026', grupo: 'g1',
      partidos: [{ local: 'j1', visitante: 'j2' }]
    });
    expect(JSON.stringify(datos)).not.toMatch(/token|password|email|user_id|service_role/i);
  });

  it('guarda de forma diferida con indicador Guardando… → Guardado', async () => {
    vi.useFakeTimers();
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    const api = Mod._pruebas.borradorJornada;

    api.programar(cont);
    expect(cont.querySelector('#nt-borrador-estado').textContent).toBe('Guardando…');
    expect(window.localStorage.length).toBe(0);

    await vi.advanceTimersByTimeAsync(220);
    const clave = api.clave();
    expect(window.localStorage.getItem(clave)).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(clave)).datos.partidos)
      .toEqual([{ local: 'j1', visitante: 'j2' }]);
    expect(cont.querySelector('#nt-borrador-estado').textContent).toBe('Guardado');
    expect(cont.querySelector('#nt-borrador-estado').dataset.estado).toBe('guardado');
  });

  it('restaura número, fecha, grupo y partidos en un formulario recién renderizado', async () => {
    const original = contenedor();
    agregarFila(original, 'j1', 'j2');
    await Mod._pruebas.borradorJornada.guardar(original);

    const nuevo = contenedor();
    nuevo.querySelector('#nt-manual-numero').value = '9';
    nuevo.querySelector('#nt-manual-fecha').value = '01/01/2027';
    expect(Mod._pruebas.borradorJornada.restaurar(nuevo)).toBe(true);

    expect(nuevo.querySelector('#nt-manual-numero').value).toBe('2');
    expect(nuevo.querySelector('#nt-manual-fecha').value).toBe('29/11/2026');
    expect(nuevo.querySelector('#nt-manual-grupo').value).toBe('g1');
    const fila = nuevo.querySelector('[data-fila-partido]');
    expect(fila.querySelector('[data-local]').value).toBe('j1');
    expect(fila.querySelector('[data-visita]').value).toBe('j2');
  });

  it('la delegación sigue activa aunque se repinten las filas', async () => {
    vi.useFakeTimers();
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    Mod._pruebas.borradorJornada.enlazar(cont);
    expect(cont._borradorEnlazado).toBe(true);

    /* Restaurar repinta #nt-partidos; el listener está en el contenedor. */
    await Mod._pruebas.borradorJornada.guardar(cont);
    const fila = cont.querySelector('[data-fila-partido]');
    fila.querySelector('[data-visita]').value = 'j1';
    fila.querySelector('[data-visita]').dispatchEvent(new Event('change', { bubbles: true }));
    expect(cont.querySelector('#nt-borrador-estado').textContent).toBe('Guardando…');
    await vi.advanceTimersByTimeAsync(220);
    expect(JSON.parse(window.localStorage.getItem(Mod._pruebas.borradorJornada.clave())).datos.partidos[0].visitante).toBe('j1');
  });

  it('informa si el almacenamiento falla y conserva el último borrador válido', async () => {
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    await Mod._pruebas.borradorJornada.guardar(cont);
    const clave = Mod._pruebas.borradorJornada.clave();

    cont.querySelector('#nt-manual-numero').value = '3';
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Almacenamiento lleno');
    });
    expect(await Mod._pruebas.borradorJornada.guardar(cont)).toBe(false);
    expect(cont.querySelector('#nt-borrador-estado').textContent).toBe('No se pudo guardar');
    expect(cont.querySelector('#nt-borrador-estado').dataset.estado).toBe('error');
    expect(JSON.parse(window.localStorage.getItem(clave)).datos.numero).toBe('2');
  });

  it('descarta el borrador sólo después de que el servidor confirma la jornada', async () => {
    const rpc = vi.fn(async () => ({ data: { ok: true, mensaje: 'Jornada 2 guardada' }, error: null }));
    const instancia = crearAdmin(rpc);
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    await instancia.Mod._pruebas.borradorJornada.guardar(cont);

    await instancia.Mod._pruebas.borradorJornada.guardarJornadaManual(cont, document.createElement('div'));

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1]).toMatchObject({
      p_torneo_id: 't1', p_grupo_id: 'g1', p_numero: 2, p_fecha: '2026-11-29',
      p_partidos: [{ local_id: 'j1', visitante_id: 'j2' }]
    });
    expect(window.localStorage.getItem(instancia.Mod._pruebas.borradorJornada.clave())).toBeNull();
    expect(instancia.GL.notificar).toHaveBeenCalledWith('Jornada 2 guardada', 'exito');
  });

  it('si la RPC falla conserva el borrador para no perder la carga', async () => {
    const rpc = vi.fn(async () => ({
      data: null, error: { message: 'La jornada ya está cargada' }
    }));
    const instancia = crearAdmin(rpc);
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    await instancia.Mod._pruebas.borradorJornada.guardar(cont);
    const clave = instancia.Mod._pruebas.borradorJornada.clave();

    await instancia.Mod._pruebas.borradorJornada.guardarJornadaManual(cont, document.createElement('div'));

    expect(window.localStorage.getItem(clave)).toBeTruthy();
    expect(instancia.GL.notificar).toHaveBeenCalledWith('La jornada ya está cargada', 'error');
    expect(cont.querySelector('#nt-guardar-jornada').disabled).toBe(false);
    expect(cont.querySelector('#nt-guardar-jornada').textContent).toBe('Guardar jornada');
  });

  it('un doble clic no envía dos veces la misma jornada', async () => {
    let resolver;
    const rpc = vi.fn(() => new Promise(r => { resolver = r; }));
    const instancia = crearAdmin(rpc);
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    const api = instancia.Mod._pruebas.borradorJornada;

    const primera = api.guardarJornadaManual(cont, document.createElement('div'));
    const segunda = api.guardarJornadaManual(cont, document.createElement('div'));
    expect(rpc).toHaveBeenCalledTimes(1);
    resolver({ data: { ok: true, mensaje: 'Jornada 2 guardada' }, error: null });
    await Promise.all([primera, segunda]);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('avisa al salir con cambios sin guardar y deja de avisar cuando ya están guardados', async () => {
    vi.useFakeTimers();
    const cont = contenedor();
    agregarFila(cont, 'j1', 'j2');
    const api = Mod._pruebas.borradorJornada;

    api.programar(cont);
    const pendiente = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(pendiente);
    expect(pendiente.defaultPrevented).toBe(true);

    await vi.advanceTimersByTimeAsync(220);
    const guardado = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(guardado);
    expect(guardado.defaultPrevented).toBe(false);
  });
});

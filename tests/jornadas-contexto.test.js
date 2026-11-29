import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/* Pruebas aisladas de los cambios de contexto de jornadas. No escriben en
   Supabase: el fan-out se simula con un cliente mock. */
const raiz = process.cwd();
const leer = archivo => readFileSync(resolve(raiz, archivo), 'utf8');
const codigoAdmin = leer('js/modulos/admin.js');
const codigoCalendario = leer('js/modulos/calendario.js');
const codigoInicio = leer('js/modulos/inicio.js');
const codigoMensajes = leer('js/modulos/mensajes.js');
const codigoNotificaciones = leer('js/modulos/notificaciones.js');

function funcionFecha() {
  const inicio = codigoAdmin.indexOf('function fechaDDMMYYYYaISO(valor)');
  const fin = codigoAdmin.indexOf('// Normaliza la respuesta', inicio);
  const fragmento = codigoAdmin.slice(inicio, fin);
  return new Function(fragmento + '\nreturn fechaDDMMYYYYaISO;')();
}

const inicioSelector = codigoAdmin.indexOf('function normalizarPicker(valor)');
const finSelector = codigoAdmin.indexOf('function jornadasGuardadasHTML()', inicioSelector);
const codigoSelector = codigoAdmin.slice(inicioSelector, finSelector);

function crearSelector() {
  const inicio = inicioSelector;
  const fin = codigoAdmin.indexOf('function jornadasGuardadasHTML()', inicio);
  const fragmento = codigoAdmin.slice(inicio, fin);
  const GL = {
    jugadores: () => [
      { id: 'j1', nombre_usuario: 'JOAQUÍN', pais: 'AR' },
      { id: 'j2', nombre_usuario: 'MANUEL', pais: 'NI' }
    ],
    jugador: id => ({ j1: { id: 'j1', nombre_usuario: 'JOAQUÍN', pais: 'AR' }, j2: { id: 'j2', nombre_usuario: 'MANUEL', pais: 'NI' } })[id],
    grupoDeJugador: id => ({ id: 'g1', nombre: 'Grupo A', letra: 'A' }),
    banderaHTML: pais => '<span data-pais="' + pais + '"></span>',
    letraGrupo: g => g.letra
  };
  const crear = new Function('GL', 'icono', 'esc', 'document',
    fragmento + '\nreturn { normalizarPicker, pickerJugadorHTML, renderPickerOpciones, abrirPicker, cerrarPickers, seleccionarPicker, enlazarPickersFila };');
  return { ...crear(GL, () => '', v => String(v == null ? '' : v), document), GL };
}

describe('Jornadas en contexto — carga manual', () => {
  it('convierte DD/MM/YYYY e YYYY-MM-DD a ISO sin desplazar el día', () => {
    const convertir = funcionFecha();
    expect(convertir('23/11/2026')).toBe('2026-11-23');
    expect(convertir('2026-11-23')).toBe('2026-11-23');
    expect(convertir('31/02/2026')).toBeNull();
    expect(convertir('2026-02-30')).toBeNull();
    expect(convertir('no-fecha')).toBeNull();
  });

  it('usa un selector con búsqueda, sin teléfonos ni desplegables antiguos', () => {
    expect(codigoAdmin).toContain('type="date" id="nt-manual-fecha"');
    expect(codigoAdmin).not.toMatch(/<select class="input" data-local/);
    expect(codigoAdmin).not.toContain('opcionesJugadoresGrupo');
    expect(codigoSelector).not.toContain('telefonoLegible');
    expect(codigoAdmin).toContain('data-picker-buscar');
    expect(codigoAdmin).toContain('data-picker-limpiar');
    expect(codigoAdmin).toContain('Sin coincidencias');
    expect(codigoAdmin).toContain('Un jugador no puede aparecer dos veces en la misma jornada.');
    expect(codigoAdmin).toContain('Todos los jugadores deben pertenecer al grupo elegido.');
  });

  it('filtra, selecciona, limpia y cierra el selector con teclado y click fuera', () => {
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    const sel = crearSelector();
    const cont = document.createElement('div');
    cont.innerHTML = sel.pickerJugadorHTML('local', 'Local', 'g1', '');
    document.body.appendChild(cont);
    const picker = cont.querySelector('[data-picker]');
    sel.enlazarPickersFila(cont);

    const control = picker.querySelector('[data-picker-control]');
    control.click();
    expect(picker.classList.contains('abierto')).toBe(true);

    const buscar = picker.querySelector('[data-picker-buscar]');
    buscar.value = 'joaquin';
    buscar.dispatchEvent(new Event('input', { bubbles: true }));
    let opciones = picker.querySelectorAll('[data-picker-id]');
    expect(opciones).toHaveLength(1);
    expect(opciones[0].dataset.pickerId).toBe('j1');
    expect(picker.textContent).not.toContain('telefono');

    buscar.value = 'zzz';
    buscar.dispatchEvent(new Event('input', { bubbles: true }));
    expect(picker.querySelector('[data-picker-opciones]').textContent).toContain('Sin coincidencias');

    buscar.value = 'manuel';
    buscar.dispatchEvent(new Event('input', { bubbles: true }));
    buscar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(picker.querySelector('input[type=hidden]').value).toBe('j2');
    expect(picker.classList.contains('abierto')).toBe(false);
    expect(picker.querySelector('[data-picker-limpiar]')).not.toBeNull();

    control.click();
    picker.querySelector('[data-picker-limpiar]').click();
    expect(picker.querySelector('input[type=hidden]').value).toBe('');

    control.click();
    document.body.click();
    expect(picker.classList.contains('abierto')).toBe(false);

    cont.remove();
    Element.prototype.scrollIntoView = original;
  });
});

describe('Jornadas en contexto — próximo partido y mensajes', () => {
  it('no toma una jornada abierta de otro grupo ni una jornada cerrada', () => {
    expect(codigoInicio).toContain('jornadaDe(p, grupoId, torneoId)');
    expect(codigoInicio).toContain("j.estado === 'programada' || j.estado === 'abierta'");
    expect(codigoInicio).toContain('vencidos.length');
    expect(codigoMensajes).toContain('delGrupo.find(j => j.estado === \'abierta\')');
  });

  it('separa el mensaje del participante del detalle administrativo', () => {
    expect(codigoMensajes).not.toContain('PUNTOS EN DISPUTA: #18');
    expect(codigoMensajes).not.toContain('HORARIOS CONVERTIDOS POR JUGADOR:');
    expect(codigoMensajes).toContain('function detalleApertura(ctx)');
    expect(codigoMensajes).toContain('id="m8-detalle-admin"');
    expect(codigoMensajes).toContain('Corregí estos puntos en Administración, Jornadas o Perfil');
  });

  it('oculta el detalle de pendientes a quien no es administrador', () => {
    expect(codigoCalendario).toContain('htmlProximos(d) + (d.admin ? htmlPendientes(d) : \'\')');
  });
});

describe('Jornadas en contexto — notificaciones reales', () => {
  const codigoGL = leer('js/core/gl.js');
  const inicio = codigoGL.indexOf('  /* La apertura es un hecho del grupo y del torneo, no global');
  const fin = codigoGL.indexOf('  esAdmin() {', inicio);
  const fragmento = codigoGL.slice(inicio, fin);

  /* El setup.js declara sb y Auth como constantes léxicas: inyectar los mocks
     como parámetros evita cualquier llamada real a Supabase. */
  function crearHelpers({ historial = {}, jugadorId = 'j1', jornadas = [], esAdmin = true } = {}) {
    const insertados = [];
    let actual = null;
    let modo = 'select';
    const cadena = {
      select() { modo = 'select'; return cadena; },
      eq(columna, valor) { if (columna === 'jugador_id') actual = valor; return cadena; },
      insert(filas) { modo = 'insert'; insertados.push(...filas); return Promise.resolve({ error: null }); },
      then(resolve, reject) {
        const fuente = modo === 'insert'
          ? { error: null }
          : { data: historial[actual] || [], error: null };
        return Promise.resolve(fuente).then(resolve, reject);
      }
    };
    const sb = { from: vi.fn(() => cadena) };
    const Auth = { jugador: { id: jugadorId } };
    const GL = {
      ctx: {
        torneo: { id: 't1', total_jornadas: 22 },
        miembros: [
          { jugador_id: 'j1', grupo_id: 'g1' },
          { jugador_id: 'j2', grupo_id: 'g1' },
          { jugador_id: 'j3', grupo_id: 'g2' }
        ],
        jornadas
      },
      esAdmin: () => esAdmin,
      grupo: () => ({ id: 'g1', nombre: 'Grupo A', letra: 'A' }),
      letraGrupo: () => 'A',
      torneo: () => ({ id: 't1', total_jornadas: 22 }),
      torneoId: () => 't1',
      grupoDeJugador: id => ({ id: id === 'j1' ? 'g1' : 'g2' })
    };
    const CONFIG = { JORNADAS_FASE_REGULAR: 22 };
    const crear = new Function('GL', 'CONFIG', 'sb', 'Auth',
      'return {\n' + fragmento + '\n};');
    return { ...crear(GL, CONFIG, sb, Auth), insertados, sb };
  }

  it('escribe una notificación por jugador del grupo y respeta la ya existente', async () => {
    const { notificarAperturaJornada, insertados, sb } = crearHelpers({
      historial: {
        j1: [{ titulo: 'Jornada 2 abierta', cuerpo: 'Tu jornada 2 se encuentra abierta.' }]
      }
    });
    const resultado = await notificarAperturaJornada({ torneo_id: 't1', grupo_id: 'g1', numero: 2 });
    expect(resultado).toEqual({ creadas: 1, destinatarios: 2 });
    expect(insertados).toHaveLength(1);
    expect(insertados[0].jugador_id).toBe('j2');
    expect(insertados[0].tipo).toBe('jornada_abierta');
    expect(insertados[0].link_hash).toBe('fixture');
    expect(insertados.some(f => f.jugador_id === 'j3')).toBe(false);
    expect(sb.from).toHaveBeenCalledWith('notificaciones');
  });

  it('no escribe nada si quien abre no es administrador', async () => {
    const { notificarAperturaJornada, insertados, sb } = crearHelpers({ esAdmin: false });
    await notificarAperturaJornada({ torneo_id: 't1', grupo_id: 'g1', numero: 2 });
    expect(insertados).toHaveLength(0);
    expect(sb.from).not.toHaveBeenCalled();
  });

  it('devuelve la jornada abierta del grupo del jugador, no la global', () => {
    const { jornadaAbiertaDelGrupo } = crearHelpers({
      jornadas: [
        { numero: 2, grupo_id: 'g2', torneo_id: 't1', estado: 'abierta' },
        { numero: 3, grupo_id: 'g1', torneo_id: 't1', estado: 'abierta' }
      ]
    });
    expect(jornadaAbiertaDelGrupo().numero).toBe(3);
    expect(jornadaAbiertaDelGrupo('g2').numero).toBe(2);
  });

  it('la generación local usa el grupo y no sintetiza la apertura al recargar', () => {
    expect(codigoNotificaciones).toContain('typeof GL.notificarAperturaJornada !== \'function\'');
    expect(codigoNotificaciones).toContain('GL.jornadaAbiertaDelGrupo()');
  });
});

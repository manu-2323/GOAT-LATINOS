/* =====================================================================
   MÓDULO 4 — Estadísticas avanzadas por grupo y jornada
   Cálculo 100% derivado: GL + EST son la única fuente. No escribe datos.
   La exportación usa una composición propia, no una captura del dashboard.
   ===================================================================== */
(function () {
  const Mod = {
    titulo: 'Estadísticas',
    grupoId: null,
    jornada: null,
    vista: 'jornada',
    _ultimoInforme: null,
    _ultimoNombre: null,
    _ultimoTexto: '',

    async render(el) {
      el.innerHTML = GL.skeleton(8);
      try {
        await GL.cargarContexto(true);
        const grupos = GL.grupos();
        if (!GL.torneo()) {
          el.innerHTML = GL.vacio('No hay torneo activo todavía.', 'trophy', null);
          iniciarIconos();
          return;
        }
        if (!grupos.length) {
          el.innerHTML = GL.vacio('No hay grupos configurados.', 'users-round', null);
          iniciarIconos();
          return;
        }
        if (!Mod.grupoId || !grupos.some(g => g.id === Mod.grupoId)) {
          const inicial = typeof GL.grupoInicial === 'function' ? GL.grupoInicial() : grupos[0];
          Mod.grupoId = (inicial && inicial.id) || grupos[0].id;
        }

        const torneo = GL.torneo();
        const total = Number(torneo.total_jornadas) || CONFIG.JORNADAS_FASE_REGULAR || 22;
        const jornadasGrupo = (GL.ctx.jornadas || []).filter(j => j.grupo_id === Mod.grupoId &&
          Number(j.numero) <= total);
        const cerradas = jornadasGrupo.filter(j => j.estado === 'cerrada')
          .map(j => Number(j.numero)).filter(Number.isFinite);
        const abierta = jornadasGrupo.find(j => j.estado === 'abierta');
        const ultimaCerrada = cerradas.length ? Math.max.apply(null, cerradas) : null;
        const jornadaValida = Number.isFinite(Number(Mod.jornada)) && Number(Mod.jornada) >= 1 &&
          Number(Mod.jornada) <= total;
        if (!jornadaValida) Mod.jornada = ultimaCerrada ||
          (abierta ? Number(abierta.numero) : null) || 1;
        Mod.jornada = Number(Mod.jornada);

        const partidos = await GL.partidos({ torneo_id: torneo.id });
        const filaJornada = jornadasGrupo.find(j => Number(j.numero) === Mod.jornada) || null;
        const opciones = {
          torneoId: torneo.id,
          grupoId: Mod.grupoId,
          jornada: Mod.jornada,
          jugadores: GL.jugadores(Mod.grupoId),
          jornadas: jornadasGrupo,
          totalJornadas: total,
          estadoJornada: filaJornada ? filaJornada.estado : 'sin_programar'
        };
        const informe = EST.calcularInformeJornada(partidos, opciones);
        const podios = EST.calcularPodiosAcumulados(partidos, Object.assign({}, opciones, {
          nombreGrupo: (GL.grupo(Mod.grupoId) || {}).nombre || null
        }));
        informe.podios = podios;
        const acumulado = EST.calcularResumenAcumulado(partidos, Object.assign({}, opciones, { jornada: null }));
        const proyeccion = EST.calcularProyeccionEliminatorias(partidos, {
          torneoId: torneo.id,
          grupos,
          jornadas: GL.ctx.jornadas || [],
          totalJornadas: total
        });
        const historial = EST.calcularHistorialJornadas(partidos, opciones);
        const tabla = EST.posicionesCompartidas((GL.clasificacion(Mod.grupoId) || []).map(c =>
          Object.assign({}, c, { nombre_usuario: c.nombre_usuario || GL.nombreJugador(c.jugador_id) })));

        informe.grupoLetra = GL.letraGrupo(GL.grupo(Mod.grupoId));
        informe.grupo = GL.grupo(Mod.grupoId);
        informe.torneoNombre = torneo.nombre || CONFIG.NOMBRE_LIGA;
        Mod._ultimoInforme = informe;
        Mod._ultimoNombre = nombreArchivo(torneo, GL.grupo(Mod.grupoId), Mod.jornada);
        Mod._ultimoTexto = Mod.vista === 'acumulado'
          ? textoAcumulado(informe, acumulado, tabla)
          : Mod.vista === 'proyeccion'
            ? textoProyeccion(proyeccion, torneo)
            : textoJornada(informe, tabla);

        el.innerHTML = htmlPagina({
          torneo,
          grupos,
          total,
          informe,
          acumulado,
          proyeccion,
          historial,
          tabla,
          grupo: GL.grupo(Mod.grupoId),
          ultimaCerrada,
          vista: Mod.vista
        });

        el.querySelectorAll('[data-grupo]').forEach(boton => boton.addEventListener('click', () => {
          Mod.grupoId = boton.dataset.grupo;
          Mod.jornada = null;
          Mod.render(el);
        }));
        el.querySelectorAll('[data-jornada]').forEach(boton => boton.addEventListener('click', () => {
          Mod.jornada = Number(boton.dataset.jornada);
          Mod.vista = 'jornada';
          Mod.render(el);
        }));
        el.querySelectorAll('[data-vista]').forEach(boton => boton.addEventListener('click', () => {
          Mod.vista = boton.dataset.vista;
          Mod.render(el);
        }));
        const botonExportar = el.querySelector('[data-export]');
        if (botonExportar) botonExportar.addEventListener('click', () =>
          GL.exportarInformeEstadisticas(Mod._ultimoInforme, Mod._ultimoNombre));
        enlazarCopias(el);
      } catch (e) {
        console.error(e);
        el.innerHTML = GL.error(GL.mensaje(e, 'cargar', 'las estadísticas'), null,
          'las estadísticas de jornada');
      }
      iniciarIconos();
    }
  };

  /* ---------- Nombre de archivo estable y legible ---------- */
  function nombreArchivo(torneo, grupo, jornada) {
    const letra = GL.letraGrupo(grupo);
    const base = 'GOAT-LATINOS_Estadisticas_Grupo-' + letra + '_Jornada-' + jornada;
    return base.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  }

  function copiarTexto(texto, boton) {
    const original = boton ? boton.innerHTML : '';
    const ok = () => { if (boton) { boton.innerHTML = icono('check', 14) + 'Copiado'; setTimeout(() => { boton.innerHTML = original; iniciarIconos(); }, 1200); } GL.notificar('Texto copiado.', 'exito', 'copy'); };
    const fallo = () => GL.notificar('No se pudo copiar el texto.', 'error');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(ok).catch(fallo);
    } else {
      const ta = document.createElement('textarea'); ta.value = texto; ta.style.position='fixed'; ta.style.opacity='0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ok(); } catch(e) { fallo(); } ta.remove();
    }
  }

  function enlazarCopias(el) {
    el.querySelectorAll('[data-copiar-seccion]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.copiarSeccion;
      const area = el.querySelector('[data-texto-seccion="' + id + '"]');
      const nota = el.querySelector('[data-nota-seccion="' + id + '"]');
      const base = area ? area.value : '';
      const extra = nota && nota.value.trim() ? ('\n\n*Nota:* ' + nota.value.trim()) : '';
      copiarTexto(base + extra, b);
    }));
  }

  function linea(k, v) { return '*' + k + ':* ' + v; }
  function fmtPct(n) { return Number.isFinite(Number(n)) ? (Math.round(Number(n) * 10) / 10) + '%' : '0%'; }
  function fmtNum(n, dec) { const x = Number(n); return Number.isFinite(x) ? x.toFixed(dec == null ? 1 : dec).replace(/\.0$/, '') : '0'; }

  function textoJornada(informe, tabla) {
    const r = informe.resumen || {};
    const letra = informe.grupoLetra || 'A';
    const partido = informe.partidoDestacado;
    const jugador = informe.jugadorDestacado;
    const lider = (tabla || [])[0];
    const lineas = [
      ' *INFORME DE JORNADA - GOATS LATINOS*',
      linea('Grupo', letra),
      linea('Jornada', informe.jornada),
      linea('Estado', (informe.estadoJornada || 'sin datos').replace('_', ' ')),
      '',
      linea('Partidos válidos', r.partidos || 0),
      linea('Partidos jugados (reales)', r.partidosReales || 0),
      linea('Resoluciones administrativas', r.partidosAdministrativos || 0),
      linea('Pendientes (no computan)', r.pendientes || 0),
      linea('Goles reales', r.golesReales || 0),
      linea('Goles reglamentarios', r.golesReglamentarios || 0),
      linea('Porterías en 0', r.vallas || 0)
    ];
    if (lider) lineas.push(linea('Líder actual (tabla)', (lider.nombre_usuario || GL.nombreJugador(lider.jugador_id)) + ' (' + numero(lider.pts) + ' pts, DG ' + GL.signo(lider.dif) + ')'));
    lineas.push('');
    lineas.push('*Partido destacado*');
    lineas.push(partido ? ('• ' + partido.local + ' ' + partido.marcador + ' ' + partido.visitante + ' (' + partido.goles + ' goles reales)') : '• Sin partido destacado (sin partidos jugados reales).');
    lineas.push('*Jugador destacado*');
    lineas.push(jugador ? ('• ' + jugador.nombre + ' — ' + jugador.gf + ' goles, ' + jugador.vallas + ' vallas (MVP)') : '• Sin jugador destacado.');
    lineas.push('');
    lineas.push('_Datos calculados desde resultados reales/registrados. Pendientes no cuentan._');
    return lineas.join('\n');
  }

  function textoAcumulado(informe, acumulado, tabla) {
    const t = acumulado.totales || {};
    const lider = (tabla || [])[0];
    const lineas = [
      ' *ESTADÍSTICAS ACUMULADAS - GOATS LATINOS*',
      linea('Grupo', informe.grupoLetra || 'A'),
      linea('Corte', (informe.podios && informe.podios.jornadas && informe.podios.jornadas.length) ? ('hasta J' + informe.podios.jornadas[informe.podios.jornadas.length - 1]) : 'sin jornadas cerradas'),
      '',
      linea('Partidos registrados', t.partidos || 0),
      linea('Partidos reales jugados', t.partidosReales || 0),
      linea('Goles reales', t.golesReales || 0),
      linea('Promedio goles por equipo/partido real', fmtNum(t.promedioGolesPorPartidoReal, 2)),
      linea('Pendientes (excluidos)', t.pendientes || 0)
    ];
    if (lider) lineas.push(linea('Líder tabla', (lider.nombre_usuario || GL.nombreJugador(lider.jugador_id)) + ' — ' + numero(lider.pts) + ' pts, DG ' + GL.signo(lider.dif)));
    if (acumulado.mejorEfectividad) lineas.push(linea('Mejor efectividad', acumulado.mejorEfectividad.nombre + ' (' + acumulado.mejorEfectividad.efectividad + '%)'));
    if (acumulado.mejorAtaque) lineas.push(linea('Mejor ataque real', acumulado.mejorAtaque.nombre + ' (' + numero(acumulado.mejorAtaque.gf) + ' GF)'));
    if (acumulado.menosVencida) lineas.push(linea('Menos vencida (reglamentario)', acumulado.menosVencida.nombre + ' (' + numero(acumulado.menosVencida.gcReglamentario) + ' GC)'));
    if (acumulado.mejorRacha) lineas.push(linea('Mejor racha de victorias', acumulado.mejorRacha.nombre + ' (' + numero(acumulado.mejorRacha.mejorRacha) + ')'));
    if (acumulado.goleadas && acumulado.goleadas.length) {
      lineas.push('');
      lineas.push('*Goleadas destacadas*');
      acumulado.goleadas.slice(0,3).forEach(g => lineas.push('• J' + g.jornada + ': ' + g.local + ' ' + g.marcador + ' ' + g.visitante + ' (dif ' + g.diff + ')'));
    }
    lineas.push('');
    lineas.push('_Acumulado calculado desde datos reales. Pendientes/administrativos no suman como gol real jugado._');
    return lineas.join('\n');
  }

  function textoProyeccion(proyeccion, torneo) {
    const lineas = [
      ' *PROYECCIÓN DE ELIMINATORIAS - GOATS LATINOS*',
      linea('Torneo', (torneo && torneo.nombre) || 'GOATS LATINOS'),
      linea('Estado', proyeccion.faseRegularCompleta ? 'Clasificación matemática confirmada' : 'Proyección (no confirmada)'),
      ''
    ];
    (proyeccion.clasificados || []).forEach(g => {
      lineas.push('*Grupo ' + g.grupo + '*');
      g.top6.forEach((f, i) => lineas.push((i+1) + '. ' + (f.nombre || GL.nombreJugador(f.jugador_id)) + ' — ' + numero(f.pts) + ' pts (DG ' + GL.signo(f.dif) + ')'));
      if (!g.top6.length) lineas.push('• Sin datos suficientes.');
      lineas.push('');
    });
    lineas.push('*Cruces proyectados (si termina así)*');
    if (proyeccion.cruces && proyeccion.cruces.length) {
      proyeccion.cruces.forEach(c => lineas.push('• ' + c.fase + ': ' + c.localNombre + ' vs ' + c.visitanteNombre));
    } else {
      lineas.push('• Aún no hay suficientes clasificados para proyectar cruces.');
    }
    lineas.push('');
    lineas.push('*Reglas (resumen)*');
    (proyeccion.reglas || []).forEach(r => lineas.push('• ' + r));
    lineas.push('');
    lineas.push('_' + (proyeccion.nota || '') + '_');
    return lineas.join('\n');
  }

  /* ---------- Encabezado y selector ---------- */
  function htmlPagina(datos) {
    const { informe, grupo, grupos, total, tabla, historial, vista, acumulado, proyeccion } = datos;
    const letra = GL.letraGrupo(grupo);
    const estado = informe.estadoJornada || 'sin_programar';
    const etiquetaEstado = estado === 'cerrada' ? 'Cerrada'
      : estado === 'abierta' ? 'Abierta' : 'Sin programar';
    const claseEstado = estado === 'cerrada' ? 'green' : estado === 'abierta' ? 'gold' : 'neutral';

    const tabsVista = [
      ['jornada', 'Informe de jornada', 'file-text'],
      ['acumulado', 'Acumuladas', 'chart-column'],
      ['proyeccion', 'Proyeccion eliminatorias', 'git-branch']
    ].map(([id, label, ico]) =>
      '<button type="button" class="tab' + (vista === id ? ' activo' : '') + '" data-vista="' + id + '" aria-pressed="' + (vista === id) + '">' + icono(ico, 14) + label + '</button>'
    ).join('');

    const bloqueJornada = htmlResumen(informe, letra, tabla) +
      htmlTarjetas(informe) +
      htmlPodios(informe.podios, letra) +
      htmlDestacados(informe, letra) +
      htmlDetalle(informe, letra) +
      htmlTabla(tabla, letra) +
      htmlHistorial(historial, letra, datos.ultimaCerrada) +
      htmlTextoExportable('Informe de jornada (WhatsApp)', textoJornada(informe, tabla), 'jornada', 'Resumen listo para copiar. Puedes editar solo la nota explicativa antes de copiar.');

    const bloqueAcumulado = htmlAcumulado(informe, acumulado, tabla) +
      htmlPodios(informe.podios, letra) +
      htmlTextoExportable('Informe acumulado (WhatsApp)', textoAcumulado(informe, acumulado, tabla), 'acumulado', 'Texto acumulado basado en datos reales. La nota es editable.');

    const bloqueProyeccion = htmlProyeccion(proyeccion) +
      htmlTextoExportable('Proyeccion de eliminatorias (WhatsApp)', textoProyeccion(proyeccion, datos.torneo), 'proyeccion', 'Proyeccion informativa. La nota es editable; los datos no.');

    return '<div class="ea-pantalla">' +
      '<div class="seccion-head ea-cabecera">' +
        '<div class="seccion-titulo">' +
          '<h2>Centro de informes y estadisticas</h2>' +
          '<p>Grupo ' + esc(letra) + ' - Jornada ' + informe.jornada +
            ' - Datos reales calculados desde resultados, tabla y jornadas.</p>' +
        '</div>' +
        '<div class="seccion-acciones">' +
          (vista === 'jornada'
            ? '<button type="button" class="btn ea-boton-exportar" data-export>' + icono('image-down', 16) + 'EXPORTAR INFORME PNG</button>'
            : '<span class="muted" style="font-size:12px">La exportacion PNG conserva el informe de jornada.</span>') +
        '</div>' +
      '</div>' +

      '<div class="tabs ea-tabs" role="tablist" aria-label="Vistas">' + tabsVista + '</div>' +
      '<div class="tabs ea-tabs" role="tablist" aria-label="Grupos">' + grupos.map(g =>
        '<button type="button" class="tab' + (g.id === Mod.grupoId ? ' activo' : '') +
          '" data-grupo="' + esc(g.id) + '" aria-pressed="' + (g.id === Mod.grupoId) + '">' +
          'Grupo ' + esc(GL.letraGrupo(g)) + '</button>').join('') + '</div>' +

      (vista === 'jornada'
        ? '<div class="ea-barra-jornada">' +
            '<div class="ea-jornadas" role="group" aria-label="Jornadas">' +
              Array.from({ length: total }, (_, i) => i + 1).map(n =>
                '<button type="button" class="ea-jornada' + (n === Mod.jornada ? ' activo' : '') +
                  '" data-jornada="' + n + '" aria-pressed="' + (n === Mod.jornada) + '">J' + n + '</button>'
              ).join('') +
            '</div>' +
            GL.badge(etiquetaEstado, claseEstado, 'circle-dot') +
          '</div>'
        : '<div class="ea-barra-jornada"><span class="muted">Vista basada en datos reales actuales del grupo/torneo.</span>' + GL.badge(proyeccion && proyeccion.faseRegularCompleta ? 'Fase regular cerrada' : 'Proyeccion', proyeccion && proyeccion.faseRegularCompleta ? 'green' : 'gold', 'shield-check') + '</div>') +

      (vista === 'acumulado' ? bloqueAcumulado : vista === 'proyeccion' ? bloqueProyeccion : bloqueJornada) +
    '</div>';
  }

  function htmlTextoExportable(titulo, texto, id, ayuda) {
    return '<section class="ea-card ea-texto-exportable" aria-labelledby="ea-txt-' + esc(id) + '">' +
      '<div class="ea-card-cab"><h3 id="ea-txt-' + esc(id) + '">' + icono('copy', 17) + esc(titulo) + '</h3>' +
        '<button type="button" class="btn sec sm" data-copiar-seccion="' + esc(id) + '">' + icono('copy', 14) + 'Copiar texto</button></div>' +
      '<p class="ea-nota">' + esc(ayuda || '') + '</p>' +
      '<label class="ea-nota-editable"><span>Nota explicativa (editable, no afecta calculos)</span>' +
        '<textarea class="input ea-textarea" data-nota-seccion="' + esc(id) + '" rows="2">Datos calculados desde resultados reales registrados.</textarea></label>' +
      '<label class="ea-nota-editable"><span>Texto para compartir</span>' +
        '<textarea class="input ea-textarea" data-texto-seccion="' + esc(id) + '" rows="10" readonly>' + esc(texto) + '</textarea></label>' +
    '</section>';
  }

  function htmlAcumulado(informe, acumulado, tabla) {
    const a = acumulado || { totales: {}, jugadores: [], goleadas: [] };
    const t = a.totales || {};
    const lider = (tabla || [])[0] || null;
    const tarjetas = [
      ['hash', t.partidos || 0, 'Partidos registrados'],
      ['swords', t.partidosReales || 0, 'Partidos reales jugados'],
      ['goal', t.golesReales || 0, 'Goles reales'],
      ['clock', t.pendientes || 0, 'Pendientes excluidos']
    ];
    const filasTop = (a.jugadores || []).slice(0, 8);
    return '<section class="ea-card" aria-labelledby="ea-acum-titulo">' +
      '<div class="ea-card-cab"><h3 id="ea-acum-titulo">' + icono('chart-column', 17) + 'Estadisticas acumuladas — Grupo ' + esc(informe.grupoLetra) + '</h3>' +
        '<span>' + (lider ? 'Lider: ' + esc(lider.nombre_usuario || GL.nombreJugador(lider.jugador_id)) : 'Sin lider') + '</span></div>' +
      '<div class="ea-kpis">' + tarjetas.map(([ico, valor, etiqueta]) =>
        '<div class="ea-kpi"><span class="ea-kpi-ico">' + icono(ico, 17) + '</span><strong>' + esc(valor) + '</strong><small>' + esc(etiqueta) + '</small></div>').join('') + '</div>' +
      '<div class="ea-grid" style="margin-top:12px">' +
        cardLista('Mejor efectividad', 'percent', a.mejorEfectividad ? [a.mejorEfectividad.nombre + ' — ' + a.mejorEfectividad.efectividad + '% (' + a.mejorEfectividad.pg + 'G ' + a.mejorEfectividad.pe + 'E ' + a.mejorEfectividad.pp + 'P)'] : ['Sin datos.']) +
        cardLista('Mejor ataque real', 'flame', a.mejorAtaque ? [a.mejorAtaque.nombre + ' — ' + numero(a.mejorAtaque.gf) + ' goles reales'] : ['Sin datos.']) +
        cardLista('Menos vencida', 'shield', a.menosVencida ? [a.menosVencida.nombre + ' — ' + numero(a.menosVencida.gcReglamentario) + ' GC reglamentarios'] : ['Sin datos.']) +
        cardLista('Mejor racha', 'zap', a.mejorRacha ? [a.mejorRacha.nombre + ' — ' + numero(a.mejorRacha.mejorRacha) + ' victorias seguidas'] : ['Sin datos.']) +
      '</div>' +
      '<div class="ea-card" style="margin-top:12px"><div class="ea-card-cab"><h3>' + icono('trophy', 17) + 'Top acumulado (tabla real)</h3></div>' +
        (filasTop.length ? '<div class="ea-tabla-wrap"><table class="ea-tabla"><thead><tr><th>#</th><th class="izq">Jugador</th><th>PJ</th><th>PTS</th><th>DG</th><th>GF</th><th>GC</th><th>Efec.</th></tr></thead><tbody>' +
          filasTop.map((j, i) => '<tr><td>' + (i+1) + '</td><td class="izq">' + esc(j.nombre) + '</td><td>' + numero(j.pj) + '</td><td>' + numero(j.pts) + '</td><td>' + esc(GL.signo(j.difReglamentario)) + '</td><td>' + numero(j.gf) + '</td><td>' + numero(j.gcReglamentario) + '</td><td>' + numero(j.efectividad) + '%</td></tr>').join('') +
        '</tbody></table></div>' : GL.vacio('Sin datos acumulados.', 'bar-chart-3', null)) +
      '</div>' +
      '<div class="ea-card" style="margin-top:12px"><div class="ea-card-cab"><h3>' + icono('sparkles', 17) + 'Goleadas / partidos destacados acumulados</h3></div>' +
        ((a.goleadas && a.goleadas.length) ? '<ul class="ea-lista">' + a.goleadas.map(g => '<li class="ea-fila" style="grid-template-columns:48px minmax(0,1fr) auto"><span class="ea-puesto">J' + g.jornada + '</span><span class="ea-fila-nombre">' + esc(g.local + ' ' + g.marcador + ' ' + g.visitante) + '<small>Diferencia ' + g.diff + '</small></span><strong>' + g.diff + '</strong></li>').join('') + '</ul>' : '<p class="ea-vacio">Sin goleadas registradas.</p>') +
      '</div>' +
    '</section>';
  }

  function cardLista(titulo, ico, items) {
    return '<article class="ea-card ea-metrica"><div class="ea-card-cab"><h3>' + icono(ico, 17) + esc(titulo) + '</h3></div><ul class="ea-lista">' +
      (items || []).map(t => '<li class="ea-fila" style="grid-template-columns:1fr"><span class="ea-fila-nombre">' + esc(t) + '</span></li>').join('') + '</ul></article>';
  }

  function htmlProyeccion(proyeccion) {
    const p = proyeccion || { clasificados: [], cruces: [], reglas: [] };
    return '<section class="ea-card" aria-labelledby="ea-proy-titulo">' +
      '<div class="ea-card-cab"><h3 id="ea-proy-titulo">' + icono('git-branch', 17) + 'Proyeccion de eliminatorias</h3>' +
        GL.badge(p.faseRegularCompleta ? 'Clasificacion matematica confirmada' : 'Proyeccion basada en tabla actual', p.faseRegularCompleta ? 'green' : 'gold', p.faseRegularCompleta ? 'badge-check' : 'clock') + '</div>' +
      '<p class="ea-nota">' + esc(p.nota || '') + '</p>' +
      '<div class="ea-grid" style="margin-top:12px">' + (p.clasificados || []).map(g =>
        '<article class="ea-card ea-metrica"><div class="ea-card-cab"><h3>' + icono('users', 17) + 'Grupo ' + esc(g.grupo) + ' — Top 6</h3></div>' +
          (g.top6 && g.top6.length ? '<ul class="ea-lista">' + g.top6.map((f,i) => '<li class="ea-fila"><span class="ea-puesto">' + (i+1) + '</span><span class="ea-avatar">' + esc(GL.iniciales(f.nombre || GL.nombreJugador(f.jugador_id))) + '</span><span class="ea-fila-nombre">' + esc(f.nombre || GL.nombreJugador(f.jugador_id)) + '<small>PTS ' + numero(f.pts) + ' · DG ' + esc(GL.signo(f.dif)) + '</small></span><strong>' + numero(f.pts) + '</strong></li>').join('') + '</ul>' : '<p class="ea-vacio">Sin datos suficientes.</p>') +
        '</article>').join('') + '</div>' +
      '<div class="ea-card" style="margin-top:12px"><div class="ea-card-cab"><h3>' + icono('swords', 17) + 'Cruces proyectados</h3></div>' +
        ((p.cruces && p.cruces.length) ? '<ul class="ea-lista">' + p.cruces.map(c => '<li class="ea-fila" style="grid-template-columns:1fr auto"><span class="ea-fila-nombre">' + esc(c.fase) + '<small>' + esc(c.regla || '') + '</small></span><strong>' + esc(c.localNombre + ' vs ' + c.visitanteNombre) + '</strong></li>').join('') + '</ul>' : '<p class="ea-vacio">Aun no hay suficientes clasificados para proyectar cruces.</p>') +
      '</div>' +
      '<div class="ea-card" style="margin-top:12px"><div class="ea-card-cab"><h3>' + icono('scale', 17) + 'Reglas / formato</h3></div><ul class="ea-lista">' + (p.reglas || []).map(r => '<li class="ea-fila" style="grid-template-columns:1fr"><span class="ea-fila-nombre">' + esc(r) + '</span></li>').join('') + '</ul></div>' +
    '</section>';
  }

  function htmlResumen(informe, letra, tabla) {
    const r = informe.resumen;
    const lider = (tabla || [])[0] || null;
    const kpis = [
      ['circle-check', r.partidos, 'Partidos válidos'],
      ['goal', r.golesReales, 'Goles reales'],
      ['scale', r.golesReglamentarios, 'Goles reglamentarios'],
      ['shield', r.vallas, 'Vallas invictas'],
      ['file-clock', r.partidosAdministrativos, 'Resoluciones administrativas'],
      ['clock', r.pendientes, 'Pendientes excluidos']
    ];
    return '<section class="ea-card ea-resumen" aria-labelledby="ea-resumen-titulo">' +
      '<div class="ea-card-cab">' +
        '<h3 id="ea-resumen-titulo">' + icono('activity', 17) + 'Resumen · Grupo ' + esc(letra) +
          ' · J' + informe.jornada + '</h3>' +
        (lider ? '<span>DG tabla (líder): ' + esc(GL.signo(lider.dif)) + '</span>' : '') +
      '</div>' +
      '<div class="ea-kpis">' + kpis.map(([ico, valor, etiqueta]) =>
        '<div class="ea-kpi"><span class="ea-kpi-ico">' + icono(ico, 17) + '</span>' +
          '<strong>' + esc(valor) + '</strong><small>' + esc(etiqueta) + '</small></div>').join('') +
      '</div>' +
      '<p class="ea-nota">El DG mostrado se toma sin recalcular de la clasificación oficial. ' +
        'Orden: PTS → DG → GF. Goles reales y resoluciones administrativas se contabilizan por separado.</p>' +
    '</section>';
  }

  function htmlTarjetas(informe) {
    return '<section class="ea-grid" aria-label="Indicadores de la jornada">' +
      informe.tarjetas.map(tarjeta => {
        const filas = tarjeta.filas.length
          ? tarjeta.filas.map((j, i) =>
              '<li class="ea-fila">' +
                '<span class="ea-puesto">' + (i + 1) + '</span>' +
                '<span class="ea-avatar">' + esc(GL.iniciales(j.nombre)) + '</span>' +
                '<span class="ea-fila-nombre">' + esc(j.nombre) +
                  '<small>' + esc(detalleFila(tarjeta, j)) + '</small>' +
                '</span>' +
                '<strong>' + esc(valorFila(tarjeta, j)) + '</strong>' +
              '</li>').join('')
          : '<li class="ea-vacio">Sin datos registrados en esta jornada.</li>';
        return '<article class="ea-card ea-metrica">' +
          '<div class="ea-card-cab"><h3>' + icono(tarjeta.icono, 17) + esc(tarjeta.titulo) + '</h3></div>' +
          '<ul class="ea-lista">' + filas + '</ul>' +
          '<p class="ea-nota">' + esc(tarjeta.nota) + '</p>' +
        '</article>';
      }).join('') +
    '</section>';
  }

  function detalleFila(tarjeta, j) {
    if (tarjeta.id === 'pase') return j.paseN + ' PJ con dato';
    if (tarjeta.id === 'posesion') return j.posN + ' PJ con dato';
    if (tarjeta.id === 'goleadores') return j.pj + ' PJ · ' + j.promGoles + ' por partido';
    if (tarjeta.id === 'vallas') return j.pj + ' PJ reales';
    if (tarjeta.id === 'diferencia') return 'GF ' + j.gf + ' · GC ' + j.gc;
    return j.gf + ' goles · ' + j.vallas + ' vallas';
  }

  function valorFila(tarjeta, j) {
    const valor = numero(j[tarjeta.clave]);
    const textoValor = tarjeta.id === 'diferencia' ? GL.signo(valor) : String(valor);
    return textoValor + (tarjeta.sufijo || '');
  }

  /* Podios acumulados: se calculan con todas las jornadas válidas del grupo.
     El título distingue este bloque del informe de la jornada seleccionada. */
  function htmlPodios(podios, letra) {
    const nombre = (podios && podios.nombreGrupo) ? String(podios.nombreGrupo) : ('Grupo ' + letra);
    const rotulo = /^grupo\b/i.test(nombre) ? nombre.toUpperCase() : ('GRUPO ' + nombre.toUpperCase());
    const categorias = (podios && podios.categorias) || [];
    const ultima = podios && podios.jornadas && podios.jornadas.length
      ? podios.jornadas[podios.jornadas.length - 1] : null;
    return '<section class="ea-card ea-podios" aria-labelledby="ea-podios-titulo">' +
      '<div class="ea-card-cab"><h3 id="ea-podios-titulo">' + icono('crown', 17) +
        'PODIOS ACUMULADOS — ' + esc(rotulo) + '</h3>' +
        '<span>' + (ultima ? 'Acumulado hasta J' + ultima : 'Sin jornadas con resultado') +
          ' · distinto del informe de jornada</span></div>' +
      (categorias.length
        ? '<div class="ea-podios-grid">' + categorias.map(c =>
            '<article class="ea-podio"><h4>' + icono('award', 14) + esc(c.titulo) + '</h4>' +
            (c.filas.length
              ? '<ol class="ea-podio-lista">' + c.filas.map(j =>
                  '<li class="ea-podio-fila pos-' + j.posicion + '">' +
                    '<span class="ea-podio-puesto">' + j.posicion + (j.compartida ? '=' : '') + '</span>' +
                    '<span class="ea-podio-nombre">' + esc(j.nombre) +
                      '<small>' + esc(c.nota) + '</small></span>' +
                    '<strong>' + esc(valorPodio(c, j)) + '</strong>' +
                  '</li>').join('') + '</ol>'
              : '<p class="ea-vacio">Sin datos acumulados todavía.</p>') +
            '</article>').join('') + '</div>'
        : GL.vacio('No hay podios acumulados para este grupo.', 'trophy', null,
            'Los podios aparecen cuando se registran resultados reales.')) +
      '<p class="ea-nota">Los empates comparten puesto y se muestran todos, aunque superen los tres primeros lugares. ' +
        'Las resoluciones administrativas no generan goles reales ni vallas.</p>' +
    '</section>';
  }

  function valorPodio(categoria, jugador) {
    const valor = numero(jugador[categoria.clave]);
    const textoValor = categoria.id === 'diferencia' ? GL.signo(valor) : String(valor);
    return textoValor + (categoria.sufijo || '');
  }

  function htmlDestacados(informe, letra) {
    const partido = informe.partidoDestacado;
    const jugador = informe.jugadorDestacado;
    return '<section class="ea-destacados">' +
      '<article class="ea-card ea-partido-destacado">' +
        '<div class="ea-card-cab"><h3>' + icono('star', 17) + 'Partido destacado</h3></div>' +
        (partido
          ? '<div class="ea-marcadores">' +
              '<div class="ea-lado"><span class="ea-avatar grande">' +
                esc(GL.iniciales(partido.local)) + '</span><strong>' + esc(partido.local) + '</strong>' +
                '<small>' + esc(codigoPais(informe, partido.localId)) + '</small></div>' +
              '<div class="ea-marcador"><strong>' + esc(partido.marcador) + '</strong>' +
                '<span>' + partido.goles + ' goles reales · J' + partido.jornada + '</span></div>' +
              '<div class="ea-lado"><span class="ea-avatar grande">' +
                esc(GL.iniciales(partido.visitante)) + '</span><strong>' + esc(partido.visitante) + '</strong>' +
                '<small>' + esc(codigoPais(informe, partido.visitanteId)) + '</small></div>' +
            '</div>'
          : GL.vacio('No hay partidos jugados en esta jornada.', 'swords', null,
              'Las resoluciones administrativas no generan rendimiento real.')) +
      '</article>' +
      '<article class="ea-card ea-jugador-destacado">' +
        '<div class="ea-card-cab"><h3>' + icono('award', 17) + 'Jugador destacado' +
          '<span class="ea-mvp" aria-label="MVP de la jornada">MVP</span></h3></div>' +
        (jugador
          ? '<div class="ea-destacado-jugador">' +
              '<span class="ea-avatar enorme">' + esc(GL.iniciales(jugador.nombre)) + '</span>' +
              '<div><strong>' + esc(jugador.nombre) + '</strong>' +
                '<small>' + esc(codigoPais(informe, jugador.id)) + ' · Grupo ' + esc(letra) + '</small>' +
                '<p>' + jugador.gf + ' goles · ' + jugador.vallas + ' vallas · ' + jugador.score + ' pts</p>' +
              '</div>' +
            '</div>'
          : GL.vacio('Sin jugador destacado.', 'award', null,
              'Se elige con goles reales + vallas invictas.')) +
      '</article>' +
    '</section>';
  }

  function codigoPais(informe, id) {
    const j = informe.jugadores.find(x => x.id === id);
    return j && /^[A-Za-z]{2}$/.test(j.pais || '') ? j.pais.toUpperCase() : '';
  }

  function htmlDetalle(informe, letra) {
    const filas = informe.jugadores.slice().sort((a, b) =>
      b.score - a.score || b.gf - a.gf || a.nombre.localeCompare(b.nombre, 'es'));
    return '<section class="ea-card ea-detalle" aria-labelledby="ea-detalle-titulo">' +
      '<div class="ea-card-cab"><h3 id="ea-detalle-titulo">' + icono('list', 17) +
        'Detalle por jugador · Grupo ' + esc(letra) + '</h3>' +
        '<span>' + filas.length + ' jugador(es)</span></div>' +
      (filas.length
        ? '<div class="ea-tabla-wrap" tabindex="0" role="region" aria-label="Detalle por jugador">' +
            '<table class="ea-tabla"><thead><tr>' +
              '<th class="izq">Jugador</th><th>PJ</th><th>GF</th><th>GC</th><th>DG</th>' +
              '<th>Vallas</th><th>Pos %</th><th>Pase %</th>' +
            '</tr></thead><tbody>' + filas.map(j =>
              '<tr><td class="izq"><span class="ea-avatar">' + esc(GL.iniciales(j.nombre)) +
                '</span><span class="ea-nombre-largo">' + esc(j.nombre) + '</span></td>' +
                '<td>' + j.pj + '</td><td>' + j.gf + '</td><td>' + j.gc + '</td>' +
                '<td>' + esc(GL.signo(j.dif)) + '</td><td>' + j.vallas + '</td>' +
                '<td>' + (j.posN ? j.promPos + '%' : '—') + '</td>' +
                '<td>' + (j.paseN ? j.promPase + '%' : '—') + '</td></tr>').join('') +
            '</tbody></table></div>'
        : GL.vacio('Todavía no hay resultados en esta jornada.', 'bar-chart-2', null,
            'Cuando se cargue un resultado válido aparecerá el detalle.')) +
      '<p class="ea-nota">Pos % y Pase % usan su propio denominador: solo partidos con ese dato cargado.</p>' +
    '</section>';
  }

  function htmlTabla(tabla, letra) {
    return '<section class="ea-card ea-clasificacion" aria-labelledby="ea-clasificacion-titulo">' +
      '<div class="ea-card-cab"><h3 id="ea-clasificacion-titulo">' + icono('trophy', 17) +
        'Tabla de posiciones · Grupo ' + esc(letra) + '</h3></div>' +
      (tabla.length
        ? '<div class="ea-tabla-wrap" tabindex="0" role="region" aria-label="Clasificación acumulada">' +
            '<table class="ea-tabla"><thead><tr>' +
              '<th>#</th><th class="izq">Jugador</th><th>PJ</th><th>GF</th><th>GC</th><th>DG</th><th>PTS</th>' +
            '</tr></thead><tbody>' + tabla.map(f =>
              '<tr><td><strong>' + f.posicion + (f.compartida ? '=' : '') + '</strong></td>' +
                '<td class="izq"><span class="ea-nombre-largo">' + esc(f.nombre_usuario || GL.nombreJugador(f.jugador_id)) +
                  '</span></td>' +
                '<td>' + numero(f.pj) + '</td><td>' + numero(f.gf) + '</td><td>' + numero(f.gc) + '</td>' +
                '<td>' + esc(GL.signo(f.dif)) + '</td><td>' + numero(f.pts) + '</td></tr>').join('') +
            '</tbody></table></div>'
        : GL.vacio('La tabla todavía no tiene filas.', 'layout-list', null,
            'La clasificación se genera cuando se cargan resultados.')) +
      '<p class="ea-nota">Fuente oficial: clasificación acumulada. Orden: PTS → DG → GF. ' +
        'El signo “=” indica posición compartida por igualdad exacta en esos tres valores.</p>' +
    '</section>';
  }

  function htmlHistorial(historial, letra, ultimaCerrada) {
    const filas = historial.filter(h => h.estado === 'cerrada' || h.partidos > 0);
    return '<section class="ea-card ea-historial" aria-labelledby="ea-historial-titulo">' +
      '<div class="ea-card-cab"><h3 id="ea-historial-titulo">' + icono('history', 17) +
        'Histórico · Grupo ' + esc(letra) + '</h3>' +
        '<span>' + filas.length + ' jornada(s) con registro</span></div>' +
      (filas.length
        ? '<ul class="ea-historial-lista">' + filas.map(h =>
            '<li><button type="button" class="ea-historial-btn' + (h.numero === Mod.jornada ? ' activo' : '') +
              '" data-jornada="' + h.numero + '">' +
              '<strong>J' + h.numero + '</strong>' +
              '<span>' + esc(h.estado === 'cerrada' ? 'Cerrada' : h.estado) + '</span>' +
              '<span>' + h.partidos + ' partido(s)</span>' +
              '<span>' + h.golesReales + ' goles reales</span>' +
              '<span class="ea-nombre-largo">' + esc(h.destacado) + '</span>' +
            '</button></li>').join('') + '</ul>'
        : GL.vacio('Todavía no hay jornadas cerradas con resultados.', 'history', null,
            'El histórico se calcula desde cada jornada cerrada; no duplica registros al reprocesar.')) +
      (ultimaCerrada ? '<p class="ea-nota">Última jornada cerrada del grupo: J' + ultimaCerrada + '.</p>' : '') +
    '</section>';
  }

  function numero(valor) {
    const n = Number(valor);
    return Number.isFinite(n) ? n : 0;
  }

  /* Superficie de prueba: mismas funciones puras que usa la vista. */
  Mod._interno = {
    nombreArchivo, htmlPagina, htmlTarjetas, htmlResumen, htmlPodios,
    htmlHistorial, htmlDestacados, codigoPais, valorPodio
  };
  Modulos['stats-jornada'] = Mod;
})();

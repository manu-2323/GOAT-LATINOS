/* =====================================================================
   MÓDULO 8 — Eliminatorias (cuadro oficial, ida y vuelta)
   ---------------------------------------------------------------------
   El cuadro respeta la distribución oficial comunicada por el
   administrador al cerrar la jornada 22:

     Play-In / Octavos
       P1: 3.º Grupo B vs 6.º Grupo A
       P2: 3.º Grupo A vs 6.º Grupo B
       P3: 4.º Grupo B vs 5.º Grupo A
       P4: 4.º Grupo A vs 5.º Grupo B

     Cuartos
       Q1: 1.º Grupo A vs ganador P3
       Q2: 2.º Grupo B vs ganador P2
       Q3: 1.º Grupo B vs ganador P4
       Q4: 2.º Grupo A vs ganador P1

     Semifinales
       S1: ganador Q1 vs ganador Q2
       S2: ganador Q3 vs ganador Q4

     Gran final
       F1: ganador S1 vs ganador S2

   Los cruces se guardan en `partidos` con jornadas 23 a 30 y los
   partidos extra en 31+. El bracket vive en el primer grupo del torneo
   (Grupo A) porque es un cuadro único, pero los jugadores conservan su
   grupo y posición reales para mostrarlos.

   El módulo nunca modifica resultados de fase regular: solo lee la
   clasificación y escribe/actualiza partidos con jornada >= 23.
   ===================================================================== */
(function () {
  const BASE = {
    previa:  CONFIG.JORNADA_PLAYOFF_INICIO,      // 23-24
    cuartos: CONFIG.JORNADA_PLAYOFF_INICIO + 2,  // 25-26
    semis:   CONFIG.JORNADA_PLAYOFF_INICIO + 4,  // 27-28
    final:   CONFIG.JORNADA_PLAYOFF_INICIO + 6   // 29-30
  };

  const ORDEN = ['previa', 'cuartos', 'semis', 'final'];

  const FASES = [
    { key: 'previa',  titulo: 'Play-In',        subtitulo: 'Octavos · Ida y vuelta', numero: '01', corto: 'Play-In' },
    { key: 'cuartos', titulo: 'Cuartos',        subtitulo: 'Directos + ganadores',   numero: '02', corto: 'Cuartos' },
    { key: 'semis',   titulo: 'Semifinales',    subtitulo: 'El camino se acorta',    numero: '03', corto: 'Semifinales' },
    { key: 'final',   titulo: 'Gran Final',     subtitulo: 'Una sola historia',      numero: '04', corto: 'Final' }
  ];

  /* Distribución oficial. La identidad manda: los cruces se buscan por
     jugador, nunca por el orden en que fueron insertados en la base. */
  const OFICIAL_PLAYIN = [
    { id: 'P1', a: { g: 'B', pos: 3 }, b: { g: 'A', pos: 6 } },
    { id: 'P2', a: { g: 'A', pos: 3 }, b: { g: 'B', pos: 6 } },
    { id: 'P3', a: { g: 'B', pos: 4 }, b: { g: 'A', pos: 5 } },
    { id: 'P4', a: { g: 'A', pos: 4 }, b: { g: 'B', pos: 5 } }
  ];

  const OFICIAL_CUARTOS = [
    { id: 'Q1', direct: { g: 'A', pos: 1 }, from: 'P3' },
    { id: 'Q2', direct: { g: 'B', pos: 2 }, from: 'P2' },
    { id: 'Q3', direct: { g: 'B', pos: 1 }, from: 'P4' },
    { id: 'Q4', direct: { g: 'A', pos: 2 }, from: 'P1' }
  ];

  const OFICIAL_SEMIS = [
    { id: 'S1', from: ['Q1', 'Q2'] },
    { id: 'S2', from: ['Q3', 'Q4'] }
  ];

  const OFICIAL_FINAL = [{ id: 'F1', from: ['S1', 'S2'] }];

  // Los partidos extra van en una numeración propia (31 en adelante).
  // Antes se usaba base+2: la previa (23) ponía el extra en 25, donde ya
  // jugaban los cuartos, y semis en 29, donde ya jugaba la final.
  const JORNADA_EXTRA_BASE = CONFIG.JORNADA_PLAYOFF_FIN + 1;
  function jornadaExtraPara(fase, numero) {
    const bloque = Math.max(0, ORDEN.indexOf(fase)) * 10;
    return JORNADA_EXTRA_BASE + bloque + (Number(numero) || 0);
  }

  const ESTADOS_CRUCE = {
    pendiente:      { texto: 'Pendiente',            tono: 'neutral' },
    vuelta_jugada:  { texto: 'Vuelta jugada',        tono: 'gold' },
    ida_jugada:     { texto: 'Ida jugada',           tono: 'gold' },
    necesita_extra: { texto: 'Necesita extra',       tono: 'gold' },
    resuelto:       { texto: 'Resuelto',             tono: 'green' },
    resuelto_visita:{ texto: 'Resuelto · visita',    tono: 'green' },
    resuelto_extra: { texto: 'Resuelto · extra',     tono: 'green' }
  };

  // Guardia anti-doble-clic para generarSiguiente
  let _generando = false;
  let _resizeListener = null;
  let _resizeObserver = null;

  const Mod = {
    titulo: 'Eliminatorias',
    partidos: [],
    seeds: null,
    modelo: null,

    async render(el) {
      el.innerHTML = GL.skeleton(6);
      try {
        await GL.cargarContexto(true);
        if (!GL.torneo()) {
          el.innerHTML = GL.vacio(
            'No hay ningún torneo activo. El administrador debe crear uno desde Administración → Configuración.',
            'trophy', null);
          iniciarIconos(); return;
        }
        Mod.partidos = (await GL.partidos({ torneo_id: GL.torneoId() }))
          .filter(p => Number(p.jornada) >= BASE.previa);
        Mod.seeds = calcularSeeds();
        Mod.modelo = construirModelo();
        const estado = estadoGeneral(Mod.modelo);
        el.innerHTML =
          '<div class="seccion-head"><div class="seccion-titulo"><h2>Eliminatorias</h2>' +
            '<p>12 clasificados (6 por grupo) · Global ida y vuelta · Gol de visita como desempate · Partido extra si persiste el empate</p></div>' +
            '<div class="seccion-acciones">' +
              GL.badge(estado, estado === 'Completa' ? 'green' : 'gold', 'git-merge') +
              '<button type="button" class="btn sec" data-export>' + icono('image', 16) + 'Exportar PNG</button>' +
              (GL.esAdmin() ? '<button type="button" class="btn" data-gen>' + icono('sparkles', 16) + 'Generar ronda</button>' : '') +
            '</div></div>' +
          '<div id="bracket-panel" class="bracket-panel">' +
            htmlBracket(Mod.modelo) +
            '<p class="nota-pie mt">' +
              'Desempate 1: goles de visita · ' +
              'Desempate 2: partido extra en casa del mejor clasificado en fase regular · ' +
              '3er lugar: automático por rendimiento estadístico · ' +
              'Los marcadores de ida y vuelta nunca se modifican para simular desempate.' +
            '</p>' +
          '</div>';
        Mod._root = el;
        enlazarBracket(el);
        const gen = el.querySelector('[data-gen]');
        if (gen) gen.addEventListener('click', () => generarSiguiente(el));
        const exp = el.querySelector('[data-export]');
        if (exp) exp.addEventListener('click', () => exportarBracket(el));
        programarConectores(el);
      } catch (e) {
        console.error(e);
        el.innerHTML = GL.error(GL.mensaje(e, 'cargar', 'las eliminatorias'), null, 'las eliminatorias');
      }
      iniciarIconos();
    },

    destruir() {
      if (_resizeListener) { window.removeEventListener('resize', _resizeListener); _resizeListener = null; }
      if (_resizeObserver) { try { _resizeObserver.disconnect(); } catch (e) {} _resizeObserver = null; }
      Mod._root = null;
    }
  };

  /* ------------------------------------------------------------------ */
  /* UTILIDADES                                                          */
  /* ------------------------------------------------------------------ */
  function ordinal(n) {
    return n ? (Number(n) + '.º') : '';
  }

  function nombrePartida(id) {
    const m = String(id || '').match(/^P(\d+)$/);
    return m ? 'Partida ' + m[1] : 'Partida';
  }

  function nombreCuarto(id) {
    const m = String(id || '').match(/^Q(\d+)$/);
    return m ? 'Cuartos ' + m[1] : 'Cuartos';
  }

  function nombreSemi(id) {
    const m = String(id || '').match(/^S(\d+)$/);
    return m ? 'Semifinal ' + m[1] : 'Semifinal';
  }

  function esJugado(p) {
    return !!(p && p.estado && p.estado !== 'pendiente');
  }

  function clave(fase, numero) {
    return fase + '|' + numero;
  }

  function idsIguales(p, a, b) {
    return !!p && (
      (p.local_id === a && p.visitante_id === b) ||
      (p.local_id === b && p.visitante_id === a)
    );
  }

  function buscarPartidosPar(aId, bId, base) {
    if (!aId || !bId) return { ida: null, vuelta: null, extra: null };
    const ida = Mod.partidos.find(p => !p.es_extra && Number(p.jornada) === base && idsIguales(p, aId, bId)) || null;
    const vuelta = Mod.partidos.find(p => !p.es_extra && Number(p.jornada) === base + 1 && idsIguales(p, aId, bId)) || null;
    const extra = Mod.partidos.find(p => p.es_extra === true && idsIguales(p, aId, bId)) || null;
    return { ida, vuelta, extra };
  }

  function golesDeCara(p, id) {
    if (!p || !id || p.estado === 'pendiente') return null;
    if (p.local_id === id) return GL.resultado(p).gf;
    if (p.visitante_id === id) return GL.resultado(p).gc;
    return null;
  }

  function infoJugador(id, opciones) {
    const o = opciones || {};
    const g = GL.grupoDeJugador(id);
    const letra = g ? GL.letraGrupo(g) : '';
    const pos = g ? GL.posicion(id, g.id) : null;
    return {
      id,
      nombre: GL.nombreJugador(id),
      pais: GL.paisJugador(id),
      grupo: letra,
      pos,
      meta: pos ? ordinal(pos) + ' Grupo ' + letra : (letra ? 'Grupo ' + letra : ''),
      directo: !!o.directo,
      origen: o.origen || '',
      pendiente: false
    };
  }

  function slotPendiente(label, opciones) {
    const o = opciones || {};
    return {
      id: null,
      nombre: label,
      label,
      pais: '',
      grupo: '',
      pos: null,
      meta: o.meta || 'Pendiente de la ronda anterior',
      directo: false,
      origen: o.origen || '',
      pendiente: true
    };
  }

  function idSeed(seeds, def) {
    const lista = seeds && seeds[def.g] ? seeds[def.g] : [];
    return lista[def.pos - 1] || null;
  }

  /* ------------------------------------------------------------------ */
  /* RESOLUCIÓN DEPORTIVA                                                */
  /* ------------------------------------------------------------------ */
  /**
   * Resuelve un cruce por identidad de jugador. No asume que el local de
   * la ida sea «a»: la base puede guardar la ida con el orden invertido.
   * @returns {object} campos de marcador, desempate y ganador.
   */
  function calcularResultadoCruce(aId, bId, ida, vuelta, extra) {
    const idaJugada = esJugado(ida);
    const vueltaJugada = esJugado(vuelta);
    const completo = idaJugada && vueltaJugada;

    const idaA = golesDeCara(ida, aId);
    const idaB = golesDeCara(ida, bId);
    const vueltaA = golesDeCara(vuelta, aId);
    const vueltaB = golesDeCara(vuelta, bId);

    const globalA = (idaA || 0) + (vueltaA || 0);
    const globalB = (idaB || 0) + (vueltaB || 0);

    const golesVisitaA =
      (idaJugada && ida.visitante_id === aId ? idaA : 0) +
      (vueltaJugada && vuelta.visitante_id === aId ? vueltaA : 0);
    const golesVisitaB =
      (idaJugada && ida.visitante_id === bId ? idaB : 0) +
      (vueltaJugada && vuelta.visitante_id === bId ? vueltaB : 0);

    const extraJugado = esJugado(extra);
    const extraA = extraJugado ? golesDeCara(extra, aId) : null;
    const extraB = extraJugado ? golesDeCara(extra, bId) : null;

    let ganador = null, nota = '', necesitaExtra = false, estadoCruce = 'pendiente';

    if (completo) {
      if (globalA > globalB) {
        ganador = aId; estadoCruce = 'resuelto';
      } else if (globalB > globalA) {
        ganador = bId; estadoCruce = 'resuelto';
      } else if (golesVisitaA > golesVisitaB) {
        ganador = aId; estadoCruce = 'resuelto_visita';
        nota = 'Avanza ' + GL.nombreJugador(aId) + ' por gol de visita';
      } else if (golesVisitaB > golesVisitaA) {
        ganador = bId; estadoCruce = 'resuelto_visita';
        nota = 'Avanza ' + GL.nombreJugador(bId) + ' por gol de visita';
      } else if (extraJugado) {
        if (extraA > extraB) {
          ganador = aId;
          nota = 'Partido extra ' + extraA + '-' + extraB + ' — avanza ' + GL.nombreJugador(aId);
        } else if (extraB > extraA) {
          ganador = bId;
          nota = 'Partido extra ' + extraA + '-' + extraB + ' — avanza ' + GL.nombreJugador(bId);
        } else {
          // Empate en el extra: gana el local (mejor clasificado en fase regular)
          ganador = extra.local_id;
          nota = 'Partido extra ' + extraA + '-' + extraB + ' — avanza ' +
            GL.nombreJugador(extra.local_id) + ' por mejor clasificación';
        }
        estadoCruce = 'resuelto_extra';
      } else {
        necesitaExtra = true;
        estadoCruce = 'necesita_extra';
        nota = 'Empate global y de goles de visita — se requiere partido extra';
      }
    } else if (idaJugada) {
      estadoCruce = 'ida_jugada';
    } else if (vueltaJugada) {
      estadoCruce = 'vuelta_jugada';
    }

    const parcial = idaJugada || vueltaJugada;
    return {
      idaJugada, vueltaJugada, completo,
      idaA, idaB, vueltaA, vueltaB,
      globalA, globalB,
      golesVisitaA, golesVisitaB,
      textoIda: idaJugada ? idaA + ' - ' + idaB : '—',
      textoVuelta: vueltaJugada ? vueltaA + ' - ' + vueltaB : '—',
      textoGlobal: parcial ? globalA + ' - ' + globalB : '—',
      parcial,
      extraA, extraB, extraJugado,
      necesitaExtra,
      ganador,
      nota,
      estadoCruce
    };
  }

  /* ------------------------------------------------------------------ */
  /* MODELO OFICIAL                                                      */
  /* ------------------------------------------------------------------ */
  function construirCruce(fase, numero, oficial, slotA, slotB, opciones) {
    const o = opciones || {};
    const base = BASE[fase];
    const aId = slotA && slotA.id ? slotA.id : null;
    const bId = slotB && slotB.id ? slotB.id : null;

    let { ida, vuelta, extra } = buscarPartidosPar(aId, bId, base);

    /* Compatibilidad segura: si una ronda posterior ya existe pero fue
       generada con otro orden, se conserva el registro real usando como
       ancla el clasificado directo (solo cuartos). Nunca se inventan
       participantes ni se reescribe la base. */
    if (!ida && fase !== 'previa' && aId) {
      const cand = Mod.partidos.find(p => !p.es_extra && Number(p.jornada) === base &&
        (p.local_id === aId || p.visitante_id === aId));
      if (cand) {
        ida = cand;
        const rivalId = cand.local_id === aId ? cand.visitante_id : cand.local_id;
        if (slotA && slotA.id === aId) slotB = infoJugador(rivalId);
        else slotA = infoJugador(rivalId);
        const otro = buscarPartidosPar(slotA.id, slotB.id, base);
        vuelta = otro.vuelta;
        extra = otro.extra;
      }
    }

    const res = calcularResultadoCruce(
      slotA && slotA.id ? slotA.id : null,
      slotB && slotB.id ? slotB.id : null,
      ida, vuelta, extra);

    return Object.assign({
      fase,
      numero,
      key: clave(fase, numero),
      oficial,
      etiqueta: fase === 'final' ? 'GRAN FINAL'
        : fase === 'semis' ? 'SEMIFINAL ' + (numero + 1)
        : fase === 'cuartos' ? 'CUARTOS ' + (numero + 1)
        : 'PARTIDA ' + (numero + 1),
      corto: fase === 'previa' ? 'P' + (numero + 1)
        : fase === 'cuartos' ? 'Q' + (numero + 1)
        : fase === 'semis' ? 'S' + (numero + 1) : 'F',
      a: slotA,
      b: slotB,
      ida,
      vuelta,
      extra,
      generado: !!(ida || vuelta),
      directo: !!o.directo,
      feeds: []
    }, res);
  }

  function calcularSeeds() {
    const grupos = GL.grupos();
    const out = {};
    grupos.forEach(g => {
      const ids = new Set((GL.ctx.miembros || [])
        .filter(m => m.grupo_id === g.id).map(m => m.jugador_id));
      out[GL.letraGrupo(g)] = GL.clasificacion(g.id)
        .filter(c => ids.has(c.jugador_id))
        .slice(0, 6)
        .map(c => c.jugador_id);
    });
    return out;
  }

  function construirModelo() {
    const seeds = Mod.seeds || calcularSeeds();
    const modelo = {
      seeds,
      playin: [],
      cuartos: [],
      semis: [],
      final: [],
      todos: [],
      campeon: null,
      tercero: null,
      estado: ''
    };

    const porOficial = {};

    OFICIAL_PLAYIN.forEach((def, i) => {
      const aId = idSeed(seeds, def.a);
      const bId = idSeed(seeds, def.b);
      const slotA = aId
        ? infoJugador(aId)
        : slotPendiente('Clasificado por definir', { meta: 'Revisá la tabla del grupo ' + def.a.g });
      const slotB = bId
        ? infoJugador(bId)
        : slotPendiente('Clasificado por definir', { meta: 'Revisá la tabla del grupo ' + def.b.g });
      const tie = construirCruce('previa', i, def.id, slotA, slotB);
      porOficial[def.id] = tie;
      modelo.playin.push(tie);
    });

    OFICIAL_CUARTOS.forEach((def, i) => {
      const directId = idSeed(seeds, def.direct);
      const origen = porOficial[def.from];
      const slotA = directId
        ? infoJugador(directId, { directo: true })
        : slotPendiente('Clasificado por definir', { meta: 'Revisá la tabla del grupo ' + def.direct.g });
      const slotB = origen && origen.ganador
        ? infoJugador(origen.ganador, { origen: 'Ganador ' + nombrePartida(def.from) })
        : slotPendiente('Ganador ' + nombrePartida(def.from), {
            meta: 'Pendiente de ' + nombrePartida(def.from),
            origen: def.from
          });
      const tie = construirCruce('cuartos', i, def.id, slotA, slotB, { directo: true });
      tie.directoDef = def.direct;
      tie.feeds = [porOficial[def.from].key];
      porOficial[def.id] = tie;
      modelo.cuartos.push(tie);
    });

    OFICIAL_SEMIS.forEach((def, i) => {
      const q1 = porOficial[def.from[0]];
      const q2 = porOficial[def.from[1]];
      const slotA = q1 && q1.ganador
        ? infoJugador(q1.ganador, { origen: 'Ganador ' + nombreCuarto(def.from[0]) })
        : slotPendiente('Ganador ' + nombreCuarto(def.from[0]), { meta: 'Pendiente de Cuartos' });
      const slotB = q2 && q2.ganador
        ? infoJugador(q2.ganador, { origen: 'Ganador ' + nombreCuarto(def.from[1]) })
        : slotPendiente('Ganador ' + nombreCuarto(def.from[1]), { meta: 'Pendiente de Cuartos' });
      const tie = construirCruce('semis', i, def.id, slotA, slotB);
      tie.feeds = [q1.key, q2.key];
      porOficial[def.id] = tie;
      modelo.semis.push(tie);
    });

    OFICIAL_FINAL.forEach((def, i) => {
      const s1 = porOficial[def.from[0]];
      const s2 = porOficial[def.from[1]];
      const slotA = s1 && s1.ganador
        ? infoJugador(s1.ganador, { origen: 'Ganador ' + nombreSemi(def.from[0]) })
        : slotPendiente('Ganador ' + nombreSemi(def.from[0]), { meta: 'Pendiente de Semifinales' });
      const slotB = s2 && s2.ganador
        ? infoJugador(s2.ganador, { origen: 'Ganador ' + nombreSemi(def.from[1]) })
        : slotPendiente('Ganador ' + nombreSemi(def.from[1]), { meta: 'Pendiente de Semifinales' });
      const tie = construirCruce('final', i, def.id, slotA, slotB);
      tie.feeds = [s1.key, s2.key];
      porOficial[def.id] = tie;
      modelo.final.push(tie);
    });

    modelo.todos = [].concat(modelo.playin, modelo.cuartos, modelo.semis, modelo.final);
    modelo.campeon = modelo.final[0] ? modelo.final[0].ganador : null;
    modelo.tercero = calcularTercero(modelo);
    modelo.estado = estadoGeneral(modelo);
    return modelo;
  }

  function estadoGeneral(m) {
    if (!m || !m.playin || !m.playin.some(t => t.ida || t.vuelta)) return 'Sin generar';
    if (m.final[0] && m.final[0].ganador) return 'Completa';
    if (m.semis.length && m.semis.every(t => t.ganador)) return 'Final en curso';
    if (m.cuartos.length && m.cuartos.every(t => t.ganador)) return 'Semifinales';
    if (m.playin.length && m.playin.every(t => t.ganador)) return 'Cuartos';
    return 'Play-In';
  }

  function calcularTercero(m) {
    const perdedores = m.semis.map(c => {
      if (!c.ganador || !c.a || !c.b || !c.a.id || !c.b.id) return null;
      return c.ganador === c.a.id ? c.b.id : c.a.id;
    }).filter(Boolean);
    if (perdedores.length < 2) return null;
    const pts = id => {
      const f = GL.clasificacion().find(x => x.jugador_id === id);
      return f ? (f.pts || 0) * 1000 + (f.dif || 0) * 10 + (f.gf || 0) : 0;
    };
    return perdedores.sort((a, b) => pts(b) - pts(a))[0];
  }

  /* Plan determinista de la siguiente ronda, según el cuadro oficial.
     Devuelve { fase, cruces } o { error } sin tocar la base. */
  function planificarSiguiente(modelo, seeds) {
    const hay = t => !!(t.ida || t.vuelta);
    if (!modelo.playin.some(hay)) {
      return {
        fase: 'previa',
        cruces: OFICIAL_PLAYIN.map(def => [idSeed(seeds, def.a), idSeed(seeds, def.b)])
      };
    }
    if (!modelo.playin.every(t => t.ganador)) {
      return { error: 'Completá todos los resultados del Play-In (incluidos los partidos extra) para generar Cuartos.' };
    }
    if (!modelo.cuartos.some(hay)) {
      return {
        fase: 'cuartos',
        cruces: OFICIAL_CUARTOS.map(def => [
          idSeed(seeds, def.direct),
          modelo.playin.find(t => t.oficial === def.from).ganador
        ])
      };
    }
    if (!modelo.cuartos.every(t => t.ganador)) {
      return { error: 'Completá todos los resultados de Cuartos (incluidos los partidos extra) para generar Semifinales.' };
    }
    if (!modelo.semis.some(hay)) {
      return {
        fase: 'semis',
        cruces: [
          [modelo.cuartos[0].ganador, modelo.cuartos[1].ganador],
          [modelo.cuartos[2].ganador, modelo.cuartos[3].ganador]
        ]
      };
    }
    if (!modelo.semis.every(t => t.ganador)) {
      return { error: 'Completá todos los resultados de Semifinales (incluidos los partidos extra) para generar la Gran Final.' };
    }
    if (!modelo.final.some(hay)) {
      return {
        fase: 'final',
        cruces: [[modelo.semis[0].ganador, modelo.semis[1].ganador]]
      };
    }
    return { error: 'El cuadro ya está completo. No hay más rondas para generar.' };
  }

  function construirFilas(fase, cruces, gid, torneoId) {
    const base = BASE[fase];
    const rows = [];
    cruces.forEach(([a, b]) => {
      if (!a || !b) return;
      rows.push({
        torneo_id: torneoId, grupo_id: gid, jornada: base,
        local_id: a, visitante_id: b,
        goles_local: 0, goles_visitante: 0, estado: 'pendiente'
      });
      rows.push({
        torneo_id: torneoId, grupo_id: gid, jornada: base + 1,
        local_id: b, visitante_id: a,
        goles_local: 0, goles_visitante: 0, estado: 'pendiente'
      });
    });
    return rows;
  }

  function partidosDe(base) {
    return Mod.partidos.filter(p => !p.es_extra &&
      (Number(p.jornada) === base || Number(p.jornada) === base + 1));
  }

  function existeRondaPosterior(fase) {
    const idx = ORDEN.indexOf(fase);
    for (let i = idx + 1; i < ORDEN.length; i++) {
      if (partidosDe(BASE[ORDEN[i]]).length) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* RENDER DEL BRACKET                                                  */
  /* ------------------------------------------------------------------ */
  function banderaImg(pais, nombre, clase) {
    const url = GL.banderaUrl(pais);
    if (!url) return '<span class="' + esc(clase || 'br-flag') + ' br-flag-ghost">?</span>';
    return '<img class="' + esc(clase || 'br-flag') + '" src="' + esc(url) +
      '" alt="' + esc(nombre) + '" loading="lazy">';
  }

  function metaSlot(slot) {
    if (!slot) return '';
    if (slot.directo) return 'CLASIFICADO — ' + slot.meta + ' · DIRECTO A CUARTOS';
    return slot.meta + (slot.origen ? ' · ' + slot.origen : '');
  }

  function htmlSlot(tie, slot, lado) {
    if (!slot) return '';
    if (slot.pendiente) {
      return '<div class="br-team br-team-pending">' +
        '<span class="br-flag br-flag-ghost">?</span>' +
        '<span class="br-team-info"><span class="br-team-name">' + esc(slot.nombre) + '</span>' +
          '<span class="br-team-meta">' + esc(slot.meta) + '</span></span>' +
        '<span class="br-team-score">—</span>' +
      '</div>';
    }
    const ganador = !!tie.ganador && tie.ganador === slot.id;
    const marcador = tie.parcial ? (lado === 'a' ? tie.globalA : tie.globalB) : '—';
    return '<div class="br-team' + (ganador ? ' ganador' : '') + '">' +
      banderaImg(slot.pais, slot.nombre, 'br-flag') +
      '<span class="br-team-info"><span class="br-team-name">' +
        '<span class="br-team-nm">' + esc(slot.nombre) + '</span>' +
        (ganador ? '<span class="br-qual">' + icono('check', 12) + 'Clasifica</span>' : '') +
      '</span><span class="br-team-meta">' + esc(metaSlot(slot)) + '</span>' +
      '</span>' +
      '<span class="br-team-score' + (tie.parcial && !tie.completo ? ' parcial' : '') +
        '" title="' + (tie.parcial && !tie.completo ? 'Global parcial' : 'Marcador global') + '">' +
        marcador + '</span>' +
    '</div>';
  }

  function htmlCruce(tie) {
    const estado = ESTADOS_CRUCE[tie.estadoCruce] || ESTADOS_CRUCE.pendiente;
    const bloqueado = existeRondaPosterior(tie.fase) ||
      (tie.extra && tie.extra.estado !== 'pendiente');
    const esFinal = tie.fase === 'final';

    let acciones = '';
    if (GL.esAdmin()) {
      if (tie.ida && tie.vuelta) {
        if (bloqueado) {
          acciones = '<button type="button" class="btn sm sec br-accion bloqueada" data-bloqueado="' + esc(tie.key) + '">' +
            icono('lock', 14) + 'Edición bloqueada</button>';
        } else {
          acciones = '<button type="button" class="btn sm sec br-accion" data-editar="' + esc(tie.key) + '">' +
            icono('pencil', 14) + 'Editar marcador</button>';
        }
      } else if (tie.fase !== 'previa') {
        acciones = '<span class="br-hint">Se genera al resolver la ronda anterior</span>';
      } else {
        acciones = '<span class="br-hint">Pendiente de generar</span>';
      }
    }

    let extraHtml = '';
    if (tie.extra && tie.extraJugado) {
      extraHtml = '<div class="br-extra resuelto">' + icono('zap', 14) +
        ' Extra independiente: ' + tie.extraA + '-' + tie.extraB + '</div>';
    } else if (tie.extra) {
      extraHtml = '<div class="br-extra pendiente">' + icono('zap', 14) +
        ' Partido extra pendiente de resultado</div>';
    } else if (tie.necesitaExtra && GL.esAdmin() && tie.a && tie.b && tie.a.id && tie.b.id) {
      extraHtml = '<button type="button" class="btn sm br-extra-btn" data-extra="' + esc(tie.key) + '">' +
        icono('plus-circle', 14) + 'Crear partido extra</button>';
    }

    const notaHtml = tie.nota
      ? '<div class="br-nota">' + esc(tie.nota) + '</div>' : '';

    return '<article class="br-card' + (esFinal ? ' br-card-final' : '') +
      (tie.ganador ? ' br-card-resuelto' : '') + '" data-tie="' + esc(tie.key) + '">' +
      '<header class="br-card-head">' +
        '<span class="br-card-kicker">' +
          (esFinal ? icono('trophy', 14) : '') + esc(tie.etiqueta) +
        '</span>' +
        '<span class="br-status br-status-' + estado.tono + '">' + esc(estado.texto) + '</span>' +
      '</header>' +
      htmlSlot(tie, tie.a, 'a') +
      htmlSlot(tie, tie.b, 'b') +
      '<div class="br-legs">' +
        '<div class="br-leg"><span>Ida</span><b>' + esc(tie.textoIda) + '</b></div>' +
        '<div class="br-leg"><span>Vuelta</span><b>' + esc(tie.textoVuelta) + '</b></div>' +
        '<div class="br-leg br-leg-global"><span>Global' +
          (tie.parcial && !tie.completo ? ' parcial' : '') + '</span><b>' + esc(tie.textoGlobal) + '</b></div>' +
      '</div>' +
      notaHtml + extraHtml +
      (acciones ? '<div class="br-acciones">' + acciones + '</div>' : '') +
    '</article>';
  }

  function htmlChampion(modelo) {
    const campeon = modelo.campeon;
    const tercero = modelo.tercero;
    return '<div class="br-podio">' +
      '<div class="br-campeon' + (campeon ? ' resuelto' : '') + '">' +
        '<span class="br-campeon-label">' + icono('trophy', 16) + 'Campeón</span>' +
        '<strong>' + esc(campeon ? GL.nombreJugador(campeon) : 'Por definir') + '</strong>' +
        '<span class="br-campeon-sub">' +
          (campeon ? 'Título confirmado' : 'Se define en la Gran Final') +
        '</span>' +
      '</div>' +
      '<div class="br-tercero"><span>Tercer lugar</span><b>' +
        esc(tercero ? GL.nombreJugador(tercero) : 'Por definir') + '</b></div>' +
    '</div>';
  }

  function htmlBracket(modelo) {
    const columnas = FASES.map(f => {
      const ties = modelo[f.key === 'previa' ? 'playin' : f.key] || [];
      return '<section class="br-round' + (f.key === 'final' ? ' br-round-final' : '') +
        '" data-round="' + f.key + '">' +
        '<header class="br-round-head">' +
          '<span class="br-round-num">' + esc(f.numero) + '</span>' +
          '<div><h3>' + esc(f.titulo) + '</h3><p>' + esc(f.subtitulo) + '</p></div>' +
        '</header>' +
        '<div class="br-round-body">' +
          ties.map(htmlCruce).join('') +
          (f.key === 'final' ? htmlChampion(modelo) : '') +
        '</div>' +
      '</section>';
    }).join('');

    return '<div class="br-wrap">' +
      '<div class="br-scroll">' +
        '<div class="br-canvas" id="br-canvas">' +
          '<svg class="br-links" id="br-links" aria-hidden="true"></svg>' +
          columnas +
        '</div>' +
      '</div>' +
      '<p class="br-leyenda">' + icono('git-merge', 14) +
        ' Las líneas muestran el camino real hacia la Gran Final. Los clasificados directos ya ocupan su lugar en Cuartos.</p>' +
    '</div>';
  }

  function dibujarConectores(root) {
    const canvas = root && root.querySelector ? root.querySelector('#br-canvas') : null;
    const svg = root && root.querySelector ? root.querySelector('#br-links') : null;
    if (!canvas || !svg) return;
    const modelo = Mod.modelo;
    if (!modelo) return;
    const w = canvas.offsetWidth, h = canvas.offsetHeight;
    if (!w || !h) return;
    const rectC = canvas.getBoundingClientRect();
    const cards = {};
    canvas.querySelectorAll('[data-tie]').forEach(c => { cards[c.dataset.tie] = c; });
    const piezas = [];
    modelo.todos.forEach(tie => {
      (tie.feeds || []).forEach(fk => {
        const src = cards[fk], dst = cards[tie.key];
        if (!src || !dst) return;
        const sr = src.getBoundingClientRect();
        const dr = dst.getBoundingClientRect();
        const x1 = sr.right - rectC.left;
        const y1 = sr.top + sr.height / 2 - rectC.top;
        const x2 = dr.left - rectC.left;
        const y2 = dr.top + dr.height / 2 - rectC.top;
        const mid = x1 + (x2 - x1) / 2;
        piezas.push('<path d="M' + x1 + ' ' + y1 + ' H' + mid + ' V' + y2 + ' H' + x2 + '"/>');
        piezas.push('<circle cx="' + x1 + '" cy="' + y1 + '" r="2.5"/>');
        piezas.push('<circle cx="' + x2 + '" cy="' + y2 + '" r="2.5"/>');
      });
    });
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.innerHTML = piezas.join('');
  }

  function programarConectores(root) {
    if (_resizeListener) { window.removeEventListener('resize', _resizeListener); _resizeListener = null; }
    if (_resizeObserver) { try { _resizeObserver.disconnect(); } catch (e) {} _resizeObserver = null; }
    const dibujar = () => dibujarConectores(root);
    _resizeListener = dibujar;
    window.addEventListener('resize', dibujar);
    const canvas = root.querySelector ? root.querySelector('#br-canvas') : null;
    if (canvas && typeof ResizeObserver !== 'undefined') {
      _resizeObserver = new ResizeObserver(dibujar);
      _resizeObserver.observe(canvas);
    }
    requestAnimationFrame(() => requestAnimationFrame(dibujar));
    setTimeout(dibujar, 250);
  }

  function buscarCruce(key) {
    return (Mod.modelo && Mod.modelo.todos || []).find(t => t.key === key) || null;
  }

  function enlazarBracket(root) {
    root.querySelectorAll('[data-editar]').forEach(b => b.addEventListener('click', () => {
      const tie = buscarCruce(b.dataset.editar);
      if (tie) modalEditarCruce(tie, root);
    }));
    root.querySelectorAll('[data-bloqueado]').forEach(b => b.addEventListener('click', () => {
      GL.abrirModal({
        titulo: 'Edición bloqueada',
        cuerpo: '<p class="modal-texto">Esta ronda ya tiene rondas posteriores generadas. ' +
          'Editar sus marcadores afectaría los cruces siguientes.</p>' +
          '<p class="modal-texto">Si necesitás corregir un error, eliminá manualmente las rondas posteriores en Supabase y luego regeneralas desde el sistema.</p>',
        acciones: '<button type="button" class="btn sec" data-cerrar>Entendido</button>'
      });
    }));
    root.querySelectorAll('[data-extra]').forEach(b => b.addEventListener('click', () => {
      const tie = buscarCruce(b.dataset.extra);
      if (tie) generarPartidoExtra(tie, root);
    }));
  }

  async function exportarBracket(root) {
    try {
      const partidos = (await GL.partidos({ torneo_id: GL.torneoId() }))
        .filter(p => Number(p.jornada) >= BASE.previa);
      Mod.partidos = partidos;
      Mod.seeds = calcularSeeds();
      const modelo = construirModelo();
      if (typeof GL.exportarEliminatorias !== 'function') {
        GL.notificar('La exportación de eliminatorias no está disponible.', 'error'); return;
      }
      await GL.exportarEliminatorias(modelo, 'GOATS_Eliminatorias');
    } catch (e) {
      GL.notificar(GL.mensaje(e, 'exportar', 'las eliminatorias'), 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* PARTIDO EXTRA                                                       */
  /* ------------------------------------------------------------------ */
  async function generarPartidoExtra(cruce, root) {
    if (!(await GL.asegurarAdmin(root))) return;
    if (!cruce || !cruce.a || !cruce.b || !cruce.a.id || !cruce.b.id) {
      GL.notificar('El cruce todavía no tiene ambos jugadores definidos.', 'advertencia'); return;
    }
    if (cruce.extra) { GL.notificar('Ya existe un partido extra para este cruce.', 'advertencia'); return; }
    if (!cruce.necesitaExtra) { GL.notificar('Este cruce no requiere partido extra.', 'advertencia'); return; }
    const gid = GL.grupos()[0] && GL.grupos()[0].id;
    if (!gid) { GL.notificar('No hay grupo disponible.', 'error'); return; }

    // El local del partido extra es el mejor clasificado en la fase regular.
    const pts = id => {
      const f = GL.clasificacion().find(x => x.jugador_id === id);
      return f ? (f.pts || 0) * 1000 + (f.dif || 0) * 10 + (f.gf || 0) : 0;
    };
    const localExtra = pts(cruce.a.id) >= pts(cruce.b.id) ? cruce.a.id : cruce.b.id;
    const visitanteExtra = localExtra === cruce.a.id ? cruce.b.id : cruce.a.id;
    const jornadaExtra = jornadaExtraPara(cruce.fase, cruce.numero);

    const { data: yaExiste } = await sb.from('partidos').select('id')
      .eq('torneo_id', GL.torneo().id).eq('jornada', jornadaExtra)
      .eq('local_id', localExtra).eq('visitante_id', visitanteExtra).eq('es_extra', true).limit(1);
    if (yaExiste && yaExiste.length) {
      GL.notificar('Ya existe un partido extra registrado para este cruce.', 'advertencia'); return;
    }

    const { error } = await sb.from('partidos').insert({
      torneo_id: GL.torneo().id, grupo_id: gid,
      jornada: jornadaExtra,
      local_id: localExtra, visitante_id: visitanteExtra,
      goles_local: 0, goles_visitante: 0,
      estado: 'pendiente',
      es_extra: true
    });
    if (error) { GL.notificar(GL.mensaje(error, 'guardar', 'las eliminatorias'), 'error'); return; }
    GL.notificar(
      'Partido extra creado. ' + GL.nombreJugador(localExtra) +
      ' juega de local (mejor clasificado en fase regular).', 'exito');
    Mod.render(root);
  }

  /* ------------------------------------------------------------------ */
  /* MODAL EDITAR CRUCE                                                  */
  /* ------------------------------------------------------------------ */
  function estadoAviso(p, nombre) {
    if (p && p.estado !== 'pendiente' && p.estado !== 'jugado') {
      return '<p class="modal-texto ec-aviso">' + icono('triangle-alert', 14) +
        ' El partido de ' + nombre + ' tiene estado "' +
        (ESTADOS_PARTIDO[p.estado] ? ESTADOS_PARTIDO[p.estado].label : p.estado) +
        '". Al guardar pasará a "Jugado" con el marcador que ingreses.</p>';
    }
    return '';
  }

  function modalEditarCruce(c, root) {
    if (!c) { GL.notificar('Cruce no encontrado.', 'error'); return; }
    if (!c.ida || !c.vuelta) { GL.notificar('Primero generá la ida y la vuelta de este cruce.', 'advertencia'); return; }
    if (existeRondaPosterior(c.fase)) {
      GL.notificar('No podés editar esta ronda: ya existen rondas posteriores generadas.', 'advertencia'); return;
    }
    if (c.extra && c.extra.estado !== 'pendiente') {
      GL.notificar('No podés editar ida/vuelta: el partido extra de este cruce ya tiene resultado registrado.', 'advertencia'); return;
    }

    const aId = c.a.id, bId = c.b.id;
    const idaLocal = c.ida.local_id, idaVisita = c.ida.visitante_id;
    const vueltaLocal = c.vuelta.local_id, vueltaVisita = c.vuelta.visitante_id;
    const n = id => esc(GL.nombreJugador(id));
    const ficha = slot => '<div class="ec-jugador">' +
      banderaImg(slot.pais, slot.nombre, 'ec-flag') +
      '<div><strong>' + esc(slot.nombre) + '</strong><span>' +
        esc(metaSlot(slot)) + '</span></div></div>';

    const marcadorLeg = (titulo, localId, visitaId, idLocal, idVisita, valorLocal, valorVisita) =>
      '<section class="ec-leg">' +
        '<header class="ec-leg-head"><span class="ec-leg-titulo">' + esc(titulo) + '</span>' +
          '<span class="ec-leg-sede">Local: ' + n(localId) + ' · Visita: ' + n(visitaId) + '</span>' +
        '</header>' +
        '<div class="ec-marcador">' +
          '<label class="ec-input"><span>' + n(localId) + ' <em>local</em></span>' +
            '<input class="input ec-num" type="number" inputmode="numeric" min="0" max="30" step="1" id="' + idLocal + '" value="' + valorLocal + '"></label>' +
          '<span class="ec-dash">–</span>' +
          '<label class="ec-input"><span>' + n(visitaId) + ' <em>visita</em></span>' +
            '<input class="input ec-num" type="number" inputmode="numeric" min="0" max="30" step="1" id="' + idVisita + '" value="' + valorVisita + '"></label>' +
        '</div>' +
      '</section>';

    GL.abrirModal({
      titulo: 'Editar resultado del cruce',
      ancho: 'lg',
      confirmarDescarto: true,
      cuerpo:
        '<div class="ec-resumen">' + ficha(c.a) +
          '<span class="ec-vs">VS</span>' + ficha(c.b) +
        '</div>' +
        '<div class="ec-info">' + icono('info', 14) +
          '<span>El global se calcula sumando <strong>ida + vuelta</strong>. ' +
          'Si el global empata, se aplican los <strong>goles de visita</strong>. ' +
          'Si persiste el empate, se juega un <strong>partido extra</strong> en casa del mejor clasificado. ' +
          'El extra nunca modifica los marcadores de ida ni vuelta.</span>' +
        '</div>' +
        estadoAviso(c.ida, 'ida') + estadoAviso(c.vuelta, 'vuelta') +
        marcadorLeg('Partido de ida', idaLocal, idaVisita, 'ec-i-local', 'ec-i-visita',
          c.ida.goles_local ?? 0, c.ida.goles_visitante ?? 0) +
        marcadorLeg('Partido de vuelta', vueltaLocal, vueltaVisita, 'ec-v-local', 'ec-v-visita',
          c.vuelta.goles_local ?? 0, c.vuelta.goles_visitante ?? 0) +
        '<div id="ec-preview" class="ec-preview" aria-live="polite"></div>' +
        '<div class="ec-criterios">' + icono('list-checks', 14) +
          '<span>Desempate: 1) global · 2) goles de visita · 3) partido extra en casa del mejor clasificado · ' +
          '4) si el extra empata, avanza el local por mejor posición regular.</span>' +
        '</div>',
      acciones:
        '<button type="button" class="btn sec" data-cerrar>Cancelar</button>' +
        '<button type="button" class="btn" id="ec-ok">Guardar resultado</button>',
      onAbrir(fondo, cerrar) {
        const preview = fondo.querySelector('#ec-preview');
        const sel = ['#ec-i-local', '#ec-i-visita', '#ec-v-local', '#ec-v-visita'];
        const inputs = sel.map(s => fondo.querySelector(s));

        const leer = el => {
          const raw = el ? String(el.value).trim() : '';
          if (!/^\d{1,2}$/.test(raw)) return null;
          const val = Number(raw);
          return val >= 0 && val <= 30 ? val : null;
        };
        const golesEn = (localId, visitaId, gl, gv, id) =>
          id === localId ? gl : (id === visitaId ? gv : 0);

        const actualizarPreview = () => {
          const [iaL, iaV, vaL, vaV] = inputs.map(leer);
          if ([iaL, iaV, vaL, vaV].some(v => v === null)) {
            preview.innerHTML = '<span class="ec-preview-vacio">Completá los cuatro marcadores para ver el global y el clasificado.</span>';
            return;
          }
          const gA = golesEn(idaLocal, idaVisita, iaL, iaV, aId) +
            golesEn(vueltaLocal, vueltaVisita, vaL, vaV, aId);
          const gB = golesEn(idaLocal, idaVisita, iaL, iaV, bId) +
            golesEn(vueltaLocal, vueltaVisita, vaL, vaV, bId);
          const awayA = (idaVisita === aId ? iaV : 0) + (vueltaVisita === aId ? vaV : 0);
          const awayB = (idaVisita === bId ? iaV : 0) + (vueltaVisita === bId ? vaV : 0);

          let veredicto, tono;
          if (gA > gB) { veredicto = 'Clasifica ' + GL.nombreJugador(aId); tono = 'verde'; }
          else if (gB > gA) { veredicto = 'Clasifica ' + GL.nombreJugador(bId); tono = 'verde'; }
          else if (awayA > awayB) { veredicto = 'Gol de visita: clasifica ' + GL.nombreJugador(aId); tono = 'verde'; }
          else if (awayB > awayA) { veredicto = 'Gol de visita: clasifica ' + GL.nombreJugador(bId); tono = 'verde'; }
          else { veredicto = 'Empate total: se necesitará partido extra'; tono = 'oro'; }

          preview.innerHTML =
            '<div class="ec-preview-global"><span>Global</span><b>' +
              esc(GL.nombreJugador(aId)) + ' ' + gA + ' – ' + gB + ' ' + esc(GL.nombreJugador(bId)) + '</b></div>' +
            '<div class="ec-preview-veredicto ' + tono + '">' + esc(veredicto) + '</div>' +
            '<div class="ec-preview-detalle">Goles de visita: ' + esc(GL.nombreJugador(aId)) + ' ' +
              awayA + ' · ' + esc(GL.nombreJugador(bId)) + ' ' + awayB + '</div>';
        };

        inputs.forEach(el => {
          if (!el) return;
          el.addEventListener('input', actualizarPreview);
          el.addEventListener('focus', () => el.select());
        });
        actualizarPreview();

        const ok = fondo.querySelector('#ec-ok');
        ok.addEventListener('click', async () => {
          const [iaL, iaV, vaL, vaV] = inputs.map(leer);
          if ([iaL, iaV, vaL, vaV].some(v => v === null)) {
            GL.notificar('Todos los marcadores deben ser números enteros entre 0 y 30.', 'advertencia');
            return;
          }
          ok.disabled = true;
          ok.textContent = 'Guardando…';

          const r1 = await sb.from('partidos')
            .update({ estado: 'jugado', goles_local: iaL, goles_visitante: iaV })
            .eq('id', c.ida.id);
          if (r1.error) {
            GL.notificar(GL.mensaje(r1.error, 'guardar', 'las eliminatorias'), 'error');
            ok.disabled = false; ok.textContent = 'Guardar resultado'; return;
          }
          const r2 = await sb.from('partidos')
            .update({ estado: 'jugado', goles_local: vaL, goles_visitante: vaV })
            .eq('id', c.vuelta.id);
          if (r2.error) {
            GL.notificar(GL.mensaje(r2.error, 'guardar', 'la vuelta') +
              ' La ida ya quedó guardada; comprobá el resultado manualmente.', 'error');
            ok.disabled = false; ok.textContent = 'Guardar resultado'; return;
          }

          cerrar();
          GL.notificar('Resultado del cruce actualizado correctamente.', 'exito');
          Mod.render(root);
        });
      }
    });
    iniciarIconos();
  }

  /* ------------------------------------------------------------------ */
  /* GENERAR SIGUIENTE RONDA                                             */
  /* ------------------------------------------------------------------ */
  async function generarSiguiente(root) {
    if (_generando) { GL.notificar('Ya se está generando una ronda. Esperá un momento.', 'advertencia'); return; }
    if (!(await GL.asegurarAdmin(root))) return;

    _generando = true;
    const btnGen = root.querySelector('[data-gen]');
    if (btnGen) btnGen.disabled = true;

    try {
      const gid = GL.grupos()[0] && GL.grupos()[0].id;
      if (!gid) { GL.notificar('No hay grupo para almacenar los cruces.', 'error'); return; }
      if (!Mod.seeds || !Mod.seeds.A || !Mod.seeds.B ||
          Mod.seeds.A.length < 6 || Mod.seeds.B.length < 6) {
        GL.notificar('Se necesitan exactamente 6 clasificados por grupo para armar el bracket.', 'error'); return;
      }

      const modelo = construirModelo();
      const plan = planificarSiguiente(modelo, Mod.seeds);
      if (plan.error) { GL.notificar(plan.error, 'advertencia'); return; }
      if (!plan.cruces || !plan.cruces.length || plan.cruces.some(par => !par[0] || !par[1])) {
        GL.notificar('Todavía no están definidos todos los jugadores de la ronda.', 'advertencia'); return;
      }

      const base = BASE[plan.fase];

      // Re-verificar en base de datos que la ronda aún no existe (concurrencia).
      const { data: yaExisten, error: errVerif } = await sb.from('partidos').select('id')
        .eq('torneo_id', GL.torneo().id).gte('jornada', base).lte('jornada', base + 1).limit(1);
      if (errVerif) {
        GL.notificar(GL.mensaje(errVerif, 'guardar', 'las eliminatorias'), 'error'); return;
      }
      if (yaExisten && yaExisten.length) {
        GL.notificar('Esta ronda ya fue generada. Revisá los partidos existentes antes de regenerar.', 'error'); return;
      }

      const rows = construirFilas(plan.fase, plan.cruces, gid, GL.torneo().id);
      if (rows.length !== plan.cruces.length * 2) {
        GL.notificar('Faltan jugadores para completar la ronda.', 'advertencia'); return;
      }

      const { error, data: insertados } = await sb.from('partidos').insert(rows).select('id');
      if (error) {
        GL.notificar(GL.mensaje(error, 'guardar', 'las eliminatorias'), 'error'); return;
      }
      if (!insertados || insertados.length !== rows.length) {
        GL.notificar(
          'La ronda se generó parcialmente (' + (insertados ? insertados.length : 0) +
          ' de ' + rows.length + ' partidos). Revisá la base de datos.', 'advertencia'); return;
      }

      GL.notificar(
        FASES.find(f => f.key === plan.fase).titulo + ' generada: ' +
        plan.cruces.length + ' cruces (' + insertados.length + ' partidos).', 'exito');
      Mod.render(root);
    } finally {
      _generando = false;
      if (btnGen) btnGen.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* EXPOSICIÓN PARA PRUEBAS Y REGISTRO                                  */
  /* ------------------------------------------------------------------ */
  Mod._test = {
    BASE, ORDEN, FASES,
    OFICIAL_PLAYIN, OFICIAL_CUARTOS, OFICIAL_SEMIS, OFICIAL_FINAL,
    clave, idSeed, nombrePartida, nombreCuarto, nombreSemi,
    calcularResultadoCruce, construirCruce, construirModelo, calcularSeeds,
    planificarSiguiente, construirFilas, estadoGeneral, calcularTercero,
    htmlBracket, htmlCruce, htmlSlot, jornadaExtraPara, buscarPartidosPar
  };

  Modulos.eliminatorias = Mod;
})();

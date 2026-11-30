/* =====================================================================
   GOATS LEAGUE MANAGER — Enrutador, arranque y servicios globales
   ===================================================================== */
let _tokenVista = 0;
let _rutaActual = 'tabla';
let _moduloActual = null;
let _firmaAuth = null;
let _rutaInicial = null;
let _arranqueCompleto = false;

/* FASE 3.12 (ampliación): la entrada de la app es el panel principal cuando
   hay sesión; la Tabla sigue siendo la puerta pública para invitados. */
function rutaPorDefecto() {
  return (typeof Auth !== 'undefined' && Auth && Auth.usuario) ? 'inicio' : 'tabla';
}

function idDeHash() {
  const id = String(location.hash || '').replace('#', '').split('/')[0];
  return typeof itemNav === 'function' && itemNav(id) ? id : null;
}

function rutaActual() {
  return idDeHash() || rutaPorDefecto();
}

/* Escribe la ruta sin disparar un segundo hashchange: la decisión se toma
   una sola vez durante el arranque o el cambio de sesión. */
function fijarHashRuta(id) {
  const deseado = '#' + id;
  if (location.hash === deseado) return;
  try {
    if (history.replaceState) {
      history.replaceState(history.state, '', location.pathname + location.search + deseado);
      return;
    }
  } catch (e) { /* entorno sin History API */ }
  location.hash = id;
}

/* Una ruta guardada sólo se restaura si existe y es accesible para la
   sesión real. No se deja que un enlace a Administración monte el módulo
   con una cuenta de jugador. */
function resolverRutaInicial(id) {
  const item = id && typeof itemNav === 'function' ? itemNav(id) : null;
  if (!item) return rutaPorDefecto();
  const nivel = item.nivel || 'publico';
  if (nivel === 'admin' && !(typeof GL !== 'undefined' && GL && GL.esAdmin())) {
    return rutaPorDefecto();
  }
  if (nivel !== 'publico' && !(typeof Auth !== 'undefined' && Auth && Auth.usuario)) {
    return 'tabla';
  }
  return item.id;
}

/* Firma mínima de la sesión. Un refresh de token NO cambia esta firma: la
   vista no debe destruirse mientras la persona está escribiendo. */
function firmaSesion() {
  const id = Auth.usuario ? Auth.usuario.id : null;
  const rol = Auth.jugador ? Auth.jugador.rol : null;
  return id + '|' + (rol || '');
}

/* Menú, chip de sesión y temporada también son parte de la navegación. */
function sincronizarChrome() {
  try {
    if (typeof dibujarMenu === 'function') dibujarMenu();
    if (typeof pintarSesion === 'function') pintarSesion();
    if (typeof pintarTemporada === 'function') pintarTemporada();
  } catch (e) { console.warn('[app] chrome', e); }
}

/* Reintento de la VISTA, no de toda la página. Los módulos ya usan este
   patrón localmente; ahora es una política central del router. */
async function reintentarVista() {
  GL.invalidar();
  try { await Promise.all([GL.cargarPaises(true), GL.cargarContexto(true)]); } catch (e) { console.warn(e); }
  await mostrar(_rutaActual);
}

function conectarReintento() {
  document.addEventListener('click', async e => {
    const boton = e.target && e.target.closest ? e.target.closest('[data-reintentar-vista]') : null;
    if (!boton) return;
    e.preventDefault();
    boton.disabled = true;
    try { await reintentarVista(); }
    finally { if (boton.isConnected) boton.disabled = false; }
  });
}

/* Acceso obligatorio: ninguna vista se renderiza sin una sesión válida. */
function exigirLogin(destino) {
  const ruta = destino || rutaActual();
  PantallaAuth.obligatorio = true;
  const vista = document.getElementById('vista');
  if (vista) vista.innerHTML = '';
  if (PantallaAuth.overlay) return;
  PantallaAuth.mostrar(async () => {
    try { await Promise.all([GL.cargarPaises(true), GL.cargarContexto(true)]); } catch (e) { console.warn(e); }
    dibujarMenu(); pintarSesion(); pintarTemporada();
    /* El destino pending se valida con la sesión ya iniciada; una cuenta de
       jugador no puede reclamar una ruta de administrador. */
    const final = resolverRutaInicial(destino || idDeHash());
    fijarHashRuta(final);
    await mostrar(final);
  });
}

async function mostrar(id) {
  if (PantallaAuth.obligatorio && !Auth.usuario) {
    exigirLogin(id);
    return;
  }
  const item = itemNav(id) || itemNav(rutaPorDefecto()) || itemNav('tabla');
  const archivo = item.modulo || item.id;
  const nivel = item.nivel || 'publico';
  const vista = document.getElementById('vista');
  if (!vista) return;

  /* Contrato de ciclo de vida: un módulo libera charts, canales Realtime y
     listeners globales antes de que otro ocupe el mismo contenedor. */
  if (_moduloActual && _moduloActual !== archivo) {
    const anterior = window.Modulos && window.Modulos[_moduloActual];
    if (anterior && typeof anterior.destruir === 'function') {
      try { await anterior.destruir(); } catch (e) { console.warn('[app] cleanup', e); }
    }
  }
  _moduloActual = archivo;

  const token = ++_tokenVista;
  _rutaActual = item.id;
  sincronizarChrome();

  document.getElementById('titulo-pagina').textContent = item.nombre;
  document.querySelectorAll('.nav-link,.nav-movil a').forEach(a => {
    const activo = a.dataset.id === item.id;
    a.classList.toggle('activo', activo);
    if (activo) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const masBtn = document.getElementById('btn-mas-nav');
  if (masBtn) {
    const activoEnMas = (masBtn.dataset.masIds || '').split(',').includes(item.id);
    masBtn.classList.toggle('activo', activoEnMas);
    if (activoEnMas) masBtn.setAttribute('aria-current', 'page');
    else masBtn.removeAttribute('aria-current');
  }
  if (window.innerWidth <= 1050) {
    document.getElementById('app').classList.remove('menu-abierto');
    const btnMenu = document.getElementById('btn-menu');
    if (btnMenu) btnMenu.setAttribute('aria-expanded', 'false');
  }

  if (nivel !== 'publico' && !Auth.usuario) {
    vista.innerHTML = GL.accesoDenegado(nivel);
    enlazarLogin(vista);
    iniciarIconos();
    return;
  }
  vista.innerHTML = GL.skeleton(6);
  iniciarIconos();
  try {
    /* El arranque, el login, el reintento y el cambio de sesión ya cargaron
       contexto fresco. Reutilizar esa promesa evita 8 consultas por cada
       navegación; si fue invalidado, la misma llamada vuelve a consultar. */
    await GL.cargarContexto(false);
    if (token !== _tokenVista) return;
    if (nivel === 'admin' && !(await GL.asegurarAdmin(vista))) {
      enlazarLogin(vista); iniciarIconos(); return;
    }
    const mod = await GL.modulo(archivo);
    if (token !== _tokenVista) return;
    if (!mod || typeof mod.render !== 'function') throw new Error('Módulo "' + archivo + '" no disponible.');
    if (item.tab && typeof mod.setTab === 'function') mod.setTab(item.tab);
    await mod.render(vista);
    // 1.2.0: las tablas con desplazamiento deben ser alcanzables por teclado.
    vista.querySelectorAll('.tabla-scroll, .tabla-wrap, .tabla-wrap-scroll').forEach(t => {
      if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '0');
    });
    if (token === _tokenVista) iniciarIconos();
  } catch (e) {
    console.error(e);
    if (token === _tokenVista) {
      vista.innerHTML = GL.error(GL.mensaje(e, 'cargar', item.nombre), null, item.nombre);
      enlazarLogin(vista);
      iniciarIconos();
    }
  } finally {
    /* Un skeleton deja aria-busy en el contenedor; si el módulo no lo limpia,
       el navegador seguiría bloqueando clics sobre un formulario ya visible. */
    if (token === _tokenVista && vista) vista.removeAttribute('aria-busy');
  }
}

function enlazarLogin(root) {
  root.querySelectorAll('[data-login]').forEach(b => b.addEventListener('click', () => {
    PantallaAuth.mostrar(() => { dibujarMenu(); pintarSesion(); mostrar(_rutaActual); });
  }));
}

/* No se activa Realtime global: sólo la bandeja de notificaciones tiene un
   canal, y sus eventos ya se deduplican. Para jornadas/partidos se prefiere
   invalidar al volver a la pestaña, sin repintar ni borrar formularios. */
function conectarVisibilidad() {
  let ultimaSalida = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { ultimaSalida = Date.now(); return; }
    if (Date.now() - ultimaSalida < 30000) return;
    ultimaSalida = Date.now();
    GL.invalidar();
  });
}

function conectarOffline() {
  const banner = document.getElementById('offline-banner');
  const pintar = () => {
    if (!banner) return;
    banner.classList.toggle('oculto', navigator.onLine !== false);
    iniciarIconos();
  };
  window.addEventListener('online', () => { pintar(); GL.notificar('Conexión restablecida', 'exito'); GL.invalidar(); mostrar(_rutaActual); });
  window.addEventListener('offline', () => { pintar(); GL.notificar('Sin conexión. Revisa tu red.', 'advertencia'); });
  pintar();
}

function conectarMenu() {
  const app = document.getElementById('app');
  const btn = document.getElementById('btn-menu');
  const fondo = document.getElementById('menu-fondo');
  if (btn) btn.addEventListener('click', () => {
    const abierto = app.classList.toggle('menu-abierto');
    btn.setAttribute('aria-expanded', abierto ? 'true' : 'false');
  });
  if (fondo) fondo.addEventListener('click', () => {
    app.classList.remove('menu-abierto');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
}

function conectarAccesibilidad() {
  const salto = document.querySelector('.skip-link');
  const vista = document.getElementById('vista');
  if (salto && vista) salto.addEventListener('click', e => {
    e.preventDefault();
    vista.focus();
  });
}

async function arrancar() {
  _arranqueCompleto = false;
  PantallaAuth.obligatorio = true;
  /* Se captura ANTES de Auth.iniciar(): supabase-js puede consumir el
     fragmento y limpiarCallbackUrl() también podía borrar el hash de ruta. */
  _rutaInicial = idDeHash();
  try {
    conectarOffline();
    conectarVisibilidad();
    conectarMenu();
    conectarAccesibilidad();
    conectarReintento();
    iniciarIconos();
    dibujarMenu();
    pintarSesion();

    /* Se lee ANTES de iniciar para que el aviso ya exista si el evento gl:auth
       pinta el acceso; la URL se limpia recién después de procesar el fragmento. */
    const avisoAuth = Auth.consumirCallback ? Auth.consumirCallback(undefined, false) : null;
    const esRecuperacion = !!(avisoAuth && avisoAuth.recuperacion);
    if (avisoAuth && avisoAuth.error && avisoAuth.mensaje) PantallaAuth.aviso = avisoAuth.mensaje;
    /* El enlace de recuperación abre su propia pantalla aunque Supabase ya haya
       iniciado la sesión temporal del callback. */
    if (esRecuperacion) PantallaAuth.modo = 'recuperar';
    try { await Auth.iniciar(); } catch (e) { console.warn(e); }
    _firmaAuth = firmaSesion();
    if (Auth.limpiarCallbackUrl) Auth.limpiarCallbackUrl();

    /* Restauramos la ruta guardada recién aquí, con la sesión ya resuelta.
       Nunca se sobrescribe con Inicio durante la carga. */
    const destino = resolverRutaInicial(_rutaInicial);
    fijarHashRuta(destino);
    if (avisoAuth && Auth.usuario && !esRecuperacion && avisoAuth.mensaje) {
      GL.notificar(avisoAuth.mensaje, avisoAuth.error ? 'advertencia' : 'exito',
        avisoAuth.error ? 'triangle-alert' : 'check-circle-2');
    }
    if (esRecuperacion || !Auth.usuario) {
      exigirLogin(destino);
      return;
    }
    try { await Promise.all([GL.cargarPaises(true), GL.cargarContexto(true)]); } catch (e) { console.warn(e); }
    dibujarMenu(); pintarSesion(); pintarTemporada();
    await mostrar(destino);
    if (Auth.usuario && GL.esAdmin() && window.OnboardingAdmin) {
      setTimeout(() => OnboardingAdmin.iniciar(false), 700);
    }
  } catch (e) {
    console.error('[app] arranque', e);
  } finally {
    _arranqueCompleto = true;
  }
}

window.addEventListener('hashchange', () => {
  const solicitada = idDeHash();
  const destino = resolverRutaInicial(solicitada);
  if (solicitada && destino !== solicitada) fijarHashRuta(destino);
  return mostrar(destino);
});
window.addEventListener('gl:auth', async e => {
  const firma = firmaSesion();
  const cambioDeSesion = firma !== _firmaAuth;
  const evento = String((e && e.detail && e.detail.evento) || '');
  _firmaAuth = firma;
  sincronizarChrome();
  /* onAuthStateChange también dispara durante arrancar(). Responder ahí
     provocaría un render competing con la restauración de la ruta. */
  if (!_arranqueCompleto) return;
  // Sin sesión no se consulta el contexto; un TOKEN_REFRESHED con la misma
  // identidad tampoco: sólo invalida la caché y conserva el DOM.
  const recargarSesion = cambioDeSesion || evento === 'SIGNED_IN' ||
    evento === 'SIGNED_OUT' || evento === 'PROFILE_UPDATED';
  if (recargarSesion) {
    try { if (Auth.usuario) await GL.cargarContexto(true); } catch (err) { console.warn(err); }
  }
  if (PantallaAuth.obligatorio && !Auth.usuario) {
    exigirLogin(_rutaActual);
    return;
  }
  /*Durante la recuperación la sesión temporal NO debe cerrar la pantalla
     donde se escribe la contraseña nueva.*/
  if (Auth.usuario && PantallaAuth.overlay && PantallaAuth.modo !== 'recuperar') PantallaAuth.ocultar(false);
  if (Auth.usuario && !location.hash) {
    _rutaActual = resolverRutaInicial(null);
    fijarHashRuta(_rutaActual);
  }

  /* Sólo un cambio real de sesión reemplaza el DOM. Un refresh de token
     conserva foco, filtros y formularios; su caché ya fue invalidada. */
  if (cambioDeSesion || evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'PROFILE_UPDATED') {
    await mostrar(_rutaActual);
  } else {
    GL.invalidar();
  }

  if (cambioDeSesion && Auth.usuario && !GL.esAdmin() && window.OnboardingTour) {
    setTimeout(() => OnboardingTour.iniciar(false), 600);
  }
  if (cambioDeSesion && Auth.usuario && GL.esAdmin() && window.OnboardingAdmin) {
    setTimeout(() => OnboardingAdmin.iniciar(false), 700);
  }
});
window.addEventListener('load', arrancar);

/* Depuración rápida desde la consola. */
window.GLManager = {
  ir: id => { location.hash = id; },
  recalcular: () => recalcularTodosLosGrupos(),
  contexto: () => GL.ctx,
  version: CONFIG.VERSION
};

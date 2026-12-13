/* =====================================================================
   MÓDULO 9 — Exportación a PNG
   Plantillas independientes: tabla, stats, perfil, eliminatorias.
   Vista previa antes de descargar. Dividido automático si canvas grande.
   ===================================================================== */
(function () {

  /* ── Cargar html2canvas bajo demanda (8 s por fuente + CDN alternativo) ── */
  const CDNS_H2C = [
    'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'
  ];
  let _promesaH2C = null;

  function cargarHtml2Canvas() {
    if (typeof html2canvas === 'function') return Promise.resolve();
    if (_promesaH2C) return _promesaH2C;
    _promesaH2C = (async () => {
      for (const src of CDNS_H2C) {
        try {
          await new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            const t = setTimeout(() => {
              s.remove();
              rej(new Error('La descarga tardó más de 8 segundos.'));
            }, 8000);
            s.onload = () => { clearTimeout(t); res(); };
            s.onerror = () => { clearTimeout(t); s.remove(); rej(new Error('No se pudo descargar la biblioteca.')); };
            document.head.appendChild(s);
          });
          if (typeof html2canvas === 'function') return;
        } catch (e) {
          console.warn('[exportar-png] CDN sin respuesta:', src, e.message);
        }
      }
      throw new Error('No se pudo cargar html2canvas. Revisá tu conexión e intentá de nuevo.');
    })().catch(e => { _promesaH2C = null; throw e; });
    return _promesaH2C;
  }

  function avisarError(e) {
    console.error('[exportar-png]', e);
    GL.notificar(GL.mensaje(e, 'png', 'la imagen'), 'error');
  }

  /* ── Esperar fuentes ── */
  async function esperarFuentes() {
    try { if (document.fonts) await document.fonts.ready; } catch (e) {}
  }

  /* ── Precarga de imágenes para evitar taint ── */
  async function precargarImagenes(nodo) {
    const imgs = Array.from(nodo.querySelectorAll('img'));
    await Promise.allSettled(imgs.map(img => new Promise(res => {
      if (img.complete) return res();
      img.onload = img.onerror = res;
    })));
  }

  /* ── Capturar nodo ya renderizado ── */
  async function capturar(nodo, escala, prepararClon) {
    const e = Math.min(escala || 2, 3);
    await precargarImagenes(nodo);
    const canvas = await html2canvas(nodo, {
      backgroundColor        : '#0a0e1a',
      scale                  : e,
      useCORS                : true,
      allowTaint             : false,
      logging                : false,
      width                  : nodo.offsetWidth,
      height                 : nodo.offsetHeight,
      windowWidth            : nodo.offsetWidth,
      windowHeight           : nodo.offsetHeight,
      x: 0, y: 0, scrollX: 0, scrollY: 0,
      foreignObjectRendering : false,
      imageTimeout           : 8000,
      onclone(doc, clon) { if (typeof prepararClon === 'function') prepararClon(doc, clon); }
    });
    if (!canvas || canvas.width < 10 || canvas.height < 10) {
      throw new Error('La imagen generada quedó vacía. Intentá de nuevo.');
    }
    // Límite de seguridad: > 16 384 px puede fallar en móvil/Safari
    const MAX = 16000;
    if (canvas.width > MAX || canvas.height > MAX) {
      const factor = Math.min(MAX / canvas.width, MAX / canvas.height);
      const c2 = document.createElement('canvas');
      c2.width  = Math.floor(canvas.width  * factor);
      c2.height = Math.floor(canvas.height * factor);
      c2.getContext('2d').drawImage(canvas, 0, 0, c2.width, c2.height);
      return c2;
    }
    return canvas;
  }

  /* ── Descargar canvas como PNG ── */
  function descargar(canvas, nombre) {
    const link = document.createElement('a');
    link.download = (nombre || 'GOATS_export') + '.png';
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /* ── Dividir canvas grande en partes ── */
  function dividirCanvas(canvas, maxAlto) {
    const partes = [];
    let y = 0;
    while (y < canvas.height) {
      const alto = Math.min(maxAlto, canvas.height - y);
      const c = document.createElement('canvas');
      c.width  = canvas.width;
      c.height = alto;
      c.getContext('2d').drawImage(canvas, 0, -y);
      partes.push(c);
      y += maxAlto;
    }
    return partes;
  }

  /* ── Vista previa antes de descargar ── */
  function mostrarVistaPreviaYDescargar(canvas, nombre) {
    return new Promise(res => {
      const fondo = document.createElement('div');
      fondo.className = 'exp-preview-fondo';
      fondo.innerHTML =
        '<div class="exp-preview-modal">' +
          '<div class="exp-preview-head">' +
            '<strong>Vista previa</strong>' +
            '<button type="button" class="btn-icon" id="exp-cerrar" aria-label="Cerrar">✕</button>' +
          '</div>' +
          '<div class="exp-preview-scroll">' +
            '<img class="exp-preview-img" alt="Vista previa de la exportación">' +
          '</div>' +
          '<div class="exp-preview-pie">' +
            '<span class="muted" style="font-size:12px">' + canvas.width + ' × ' + canvas.height + ' px</span>' +
            '<div style="display:flex;gap:8px">' +
              '<button type="button" class="btn sec" id="exp-cancelar">Cancelar</button>' +
              '<button type="button" class="btn" id="exp-descargar">⬇ Descargar PNG</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(fondo);
      iniciarIconos();

      const MAX_PREVIEW_H = 12000;
      fondo.querySelector('.exp-preview-img').src = canvas.toDataURL('image/png');

      let cerrado = false;
      const onEscape = e => { if (e.key === 'Escape') { e.preventDefault(); cerrar(); } };
      function cerrar(resultado) {
        if (cerrado) return;
        cerrado = true;
        document.removeEventListener('keydown', onEscape);
        fondo.remove();
        res(resultado);
      }
      document.addEventListener('keydown', onEscape);

      fondo.querySelector('#exp-cerrar').addEventListener('click', () => cerrar(false), { once: true });
      fondo.querySelector('#exp-cancelar').addEventListener('click', () => cerrar(false), { once: true });
      fondo.addEventListener('click', e => { if (e.target === fondo) cerrar(false); });

      fondo.querySelector('#exp-descargar').addEventListener('click', async () => {
        try {
          if (canvas.height > MAX_PREVIEW_H) {
            const partes = dividirCanvas(canvas, MAX_PREVIEW_H);
            // Descargas secuenciales con breve espera: evita que el navegador
            // bloquee varios clics simultáneos como descargas múltiples.
            for (let i = 0; i < partes.length; i++) {
              descargar(partes[i], nombre + '_parte' + (i + 1));
              if (i < partes.length - 1) await new Promise(r => setTimeout(r, 350));
            }
            GL.notificar('Exportado en ' + partes.length + ' partes por tamaño.', 'info');
          } else {
            descargar(canvas, nombre);
            GL.notificar('Imagen descargada.', 'exito', 'image');
          }
          cerrar(true);
        } catch (e) {
          avisarError(e);
          cerrar(false);
        }
      }, { once: true });
    });
  }

  /* ── Montar plantilla, capturar, mostrar preview y desmontar ── */
  async function capturarPlantilla(html, nombre, anchoFijo, escala) {
    await cargarHtml2Canvas();
    await esperarFuentes();

    const contenedor = document.createElement('div');
    contenedor.className = 'exp-contenedor';
    contenedor.dataset.expPlantilla = '1';
    if (anchoFijo) contenedor.style.width = anchoFijo + 'px';
    // Fuera de pantalla y transparente en la página real; html2canvas trabaja
    // sobre un clon, donde se fuerza visibility/opacity para que el PNG tenga
    // contenido (antes quedaba oculto por heredar visibility:hidden).
    contenedor.style.cssText +=
      ';position:fixed;left:-10000px;top:0;z-index:-1;visibility:visible;opacity:0;pointer-events:none';
    contenedor.innerHTML = html;
    document.body.appendChild(contenedor);

    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const prepararClon = (doc, clon) => {
      if (!clon) return;
      clon.style.setProperty('visibility', 'visible', 'important');
      clon.style.setProperty('opacity', '1', 'important');
      clon.style.setProperty('position', 'fixed', 'important');
      clon.style.setProperty('left', '0', 'important');
      clon.style.setProperty('top', '0', 'important');
      clon.style.setProperty('z-index', '99999', 'important');
    };

    try {
      const canvas = await capturar(contenedor, escala || 2, prepararClon);
      await mostrarVistaPreviaYDescargar(canvas, nombre);
    } finally {
      contenedor.remove();
    }
  }

  /* ================================================================
     CSS COMPARTIDO DE PLANTILLAS
     ================================================================ */
  const CSS_BASE = `
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;600;700&display=swap');
    .exp-contenedor *{box-sizing:border-box;margin:0;padding:0}
    .exp-contenedor{font-family:'Rajdhani',sans-serif;background:#0a0e1a;color:#fff;border-radius:0}
    .exp-header{background:linear-gradient(135deg,#f5c518 0%,#e67e22 100%);padding:20px 24px 16px;display:flex;align-items:center;justify-content:space-between}
    .exp-header-logo{font-size:28px;font-weight:700;color:#000;letter-spacing:1px;line-height:1}
    .exp-header-sub{font-size:12px;color:rgba(0,0,0,.65);font-weight:600;margin-top:3px;letter-spacing:.5px}
    .exp-header-grupo{font-size:36px;font-weight:700;color:#000;opacity:.18;letter-spacing:2px}
    .exp-info{background:#111827;padding:10px 24px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #1f2937}
    .exp-info-jornada{font-size:13px;font-weight:700;color:#f5c518;letter-spacing:.5px}
    .exp-info-fecha{font-size:11px;color:#9ca3af}
    .exp-leyenda{display:flex;gap:16px;padding:8px 24px;background:#0d1424;border-bottom:1px solid #1f2937;flex-wrap:wrap}
    .exp-leyenda-item{display:flex;align-items:center;gap:5px;font-size:11px;color:#9ca3af}
    .exp-leyenda-punto{width:10px;height:10px;border-radius:50%;flex-shrink:0}
    table.exp-tabla{width:100%;border-collapse:collapse;table-layout:auto}
    table.exp-tabla thead{background:#1a2235}
    table.exp-tabla thead th{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#9ca3af;padding:9px 8px;text-align:center;border-bottom:2px solid #f5c518;white-space:nowrap}
    table.exp-tabla thead th.izq{text-align:left;padding-left:12px}
    table.exp-tabla tbody tr{border-bottom:1px solid #131b2e}
    table.exp-tabla tbody tr:nth-child(even){background:#0d1424}
    table.exp-tabla tbody tr.exp-sep-row{background:transparent!important;border:none}
    .exp-sep-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#ff4757;text-align:right;padding:5px 12px 3px;border-top:1px solid rgba(255,71,87,.4);opacity:.85}
    table.exp-tabla tbody td{padding:8px;text-align:center;vertical-align:middle;font-size:14px;font-weight:600;white-space:nowrap}
    table.exp-tabla tbody td.izq{text-align:left;padding-left:12px}
    .exp-pos{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;font-size:12px;font-weight:700}
    .exp-clasifica{background:#00d4aa;color:#000}
    .exp-medio{background:#ff8c00;color:#000}
    .exp-descenso{background:#ff4757;color:#fff}
    .exp-verde{color:#00d4aa}
    .exp-rojo{color:#ff4757}
    .exp-pts{color:#f5c518;font-size:15px;font-weight:700}
    .exp-bandera{width:20px;height:auto;border-radius:2px;vertical-align:middle}
    .exp-bandera-txt{font-size:11px;color:#9ca3af}
    .exp-footer{padding:10px 24px;background:#080c15;display:flex;align-items:center;justify-content:space-between;border-top:1px solid #1f2937}
    .exp-footer-liga{font-size:11px;color:#4b5563;font-weight:600;letter-spacing:.5px}
    .exp-footer-nota{font-size:10px;color:#374151}
    .exp-zona-bar{display:inline-block;width:3px;height:22px;border-radius:2px;vertical-align:middle;margin-right:5px}
    .exp-zona-clasifica{background:#00d4aa}
    .exp-zona-medio{background:transparent}
    .exp-zona-descenso{background:#ff4757}
  </style>`;

  /* CSS específico para el PNG de «Partidos de hoy» (1.6).
     Cada tarjeta se lee en una sola línea: LOCAL — MARCADOR — VISITANTE. */
  const CSS_PARTIDOS = `
  <style>
    .exp-partidos-wrap{width:100%;background:#0a0e1a;color:#fff}
    .exp-partidos-lista{padding:14px 20px 10px;display:grid;gap:9px}
    .exp-partido-card{
      background:linear-gradient(135deg,#121b2e 0%,#0d1424 100%);
      border:1px solid #1f2b44;border-left:3px solid #f5c518;border-radius:10px;
      padding:9px 12px 8px
    }
    .exp-partido-eje{
      display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);
      align-items:center;gap:10px;min-height:42px
    }
    .exp-partido-equipo{
      display:flex;align-items:center;gap:7px;min-width:0;
      font-size:14px;font-weight:700;line-height:1.15
    }
    .exp-partido-equipo.local{justify-content:flex-end;text-align:right}
    .exp-partido-equipo.visitante{justify-content:flex-start;text-align:left}
    .exp-partido-nombre{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .exp-partido-equipo img{width:16px;height:auto;border-radius:2px;flex:none}
    .exp-partido-scio{font-size:11px;color:#64748b;letter-spacing:.6px;flex:none}
    .exp-partido-marcador{
      min-width:70px;max-width:88px;text-align:center;font-size:21px;font-weight:700;
      color:#f5c518;background:rgba(245,197,24,.09);
      border:1px solid rgba(245,197,24,.25);border-radius:8px;padding:5px 8px;
      font-variant-numeric:tabular-nums;white-space:nowrap
    }
    .exp-partido-marcador.jugado,.exp-partido-marcador.resuelto{color:#00d4aa;border-color:rgba(0,212,170,.3);background:rgba(0,212,170,.08)}
    .exp-partido-marcador.pendiente{color:#94a3b8;border-color:rgba(148,163,184,.25);background:rgba(148,163,184,.08)}
    .exp-partido-estado{
      display:flex;justify-content:center;align-items:center;gap:6px;
      margin-top:6px;padding-top:5px;border-top:1px solid #1f2b44;
      font-size:10px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;
      color:#9ca3af
    }
    .exp-partido-estado i{
      display:inline-block;width:5px;height:5px;border-radius:50%;
      background:#64748b;flex:none
    }
    .exp-partido-estado.jugado i,.exp-partido-estado.resuelto i{background:#00d4aa}
    .exp-partido-estado.pendiente i{background:#f5b301}
    .exp-partido-nota{padding:4px 20px 14px;font-size:10px;color:#6b7280;text-align:center}
  </style>`;

  /* ================================================================
     PLANTILLA: ELIMINATORIAS OFICIALES
     Lámina dedicada 1280×720 capturada a 2× (2560×1440). No es una
     captura de la interfaz: se dibuja desde el modelo real del cuadro.
     ================================================================ */
  const CSS_ELIMINATORIAS = `
  <style>
    .ex-elim,.ex-elim *{box-sizing:border-box;margin:0;padding:0}
    .ex-elim{width:1280px;height:720px;position:relative;overflow:hidden;background:#0B0D10;color:#F5F6F7;font-family:'Inter',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
    .ex-elim:before{content:'';position:absolute;inset:0;background:
      radial-gradient(900px 340px at 78% -10%,rgba(225,29,53,.18),transparent 62%),
      radial-gradient(700px 300px at 10% 110%,rgba(225,29,53,.10),transparent 65%),
      linear-gradient(180deg,#0B0D10 0%,#0d1014 55%,#0B0D10 100%);pointer-events:none}
    .ex-head{position:absolute;left:0;top:0;width:1280px;height:96px;display:flex;align-items:center;justify-content:space-between;padding:18px 40px 14px;border-bottom:1px solid rgba(255,255,255,.08);z-index:2}
    .ex-head:after{content:'';position:absolute;left:40px;bottom:-1px;width:250px;height:2px;background:linear-gradient(90deg,#E11D35,rgba(225,29,53,0))}
    .ex-brand{font-size:32px;font-weight:800;letter-spacing:-.02em;line-height:1}
    .ex-brand span{color:#FF6B7A}
    .ex-tagline{margin-top:8px;font-size:10px;font-weight:800;letter-spacing:.34em;color:#FF6B7A;text-transform:uppercase}
    .ex-title{margin-top:5px;font-size:18px;font-weight:700;letter-spacing:.02em;color:#F5F6F7}
    .ex-head-right{display:flex;align-items:center;gap:16px}
    .ex-trofeo-wrap{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 30%,rgba(245,197,24,.22),rgba(245,197,24,.04) 62%,transparent 72%);border:1px solid rgba(245,197,24,.28)}
    .ex-trofeo{color:#F5C518}
    .ex-head-meta{display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:8px;font-weight:700;letter-spacing:.12em;color:#7A828E}
    .ex-head-meta span:first-child{color:#F5F6F7}
    .ex-col-head{position:absolute;top:110px;width:260px;display:flex;align-items:center;gap:9px;z-index:2}
    .ex-col-num{width:24px;height:24px;border-radius:7px;display:grid;place-items:center;background:rgba(225,29,53,.14);border:1px solid rgba(225,29,53,.35);color:#FF6B7A;font-size:9px;font-weight:800}
    .ex-col-head b{display:block;font-size:11px;font-weight:800;letter-spacing:.12em}
    .ex-col-head span{display:block;font-size:7.5px;font-weight:600;letter-spacing:.1em;color:#7A828E;margin-top:2px}
    .ex-links{position:absolute;left:0;top:0;width:1280px;height:720px;z-index:0;pointer-events:none}
    .ex-links path{fill:none;stroke:rgba(225,29,53,.34);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
    .ex-card{position:absolute;width:260px;height:112px;padding:6px 8px;border-radius:10px;background:linear-gradient(180deg,#191d22 0%,#14171B 100%);border:1px solid #2E353D;box-shadow:0 6px 18px rgba(0,0,0,.28);z-index:1;overflow:hidden}
    .ex-card-final{height:120px;border-color:rgba(245,197,24,.5);box-shadow:0 0 0 1px rgba(245,197,24,.12),0 12px 30px rgba(0,0,0,.45);background:linear-gradient(180deg,#211d13 0%,#14171B 100%)}
    .ex-card-res{border-color:rgba(0,212,170,.45)}
    .ex-card-top{display:flex;align-items:center;justify-content:space-between;height:14px;margin-bottom:3px}
    .ex-kicker{display:inline-flex;align-items:center;gap:4px;font-size:7.5px;font-weight:800;letter-spacing:.12em;color:#9299A3}
    .ex-card-final .ex-kicker{color:#F5C518}
    .ex-status{font-size:6.5px;font-weight:800;letter-spacing:.08em;padding:2px 5px;border-radius:999px;text-transform:uppercase}
    .ex-status.pend{background:rgba(122,130,142,.14);color:#9299A3}
    .ex-status.gold{background:rgba(245,179,1,.14);color:#F5B301}
    .ex-status.green{background:rgba(0,212,170,.14);color:#00D4AA}
    .ex-team{display:flex;align-items:center;gap:6px;height:32px;padding:2px 4px;border-radius:6px}
    .ex-team.win{background:rgba(225,29,53,.13)}
    .ex-team.pend{opacity:.72}
    .ex-flag{width:16px;height:11px;object-fit:cover;border-radius:2px;flex:none}
    .ex-flag-none{display:grid;place-items:center;background:#20252B;color:#7A828E;font-size:8px;font-weight:800}
    .ex-team-txt{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
    .ex-name{font-size:10.5px;font-weight:700;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ex-direct{font-style:normal;font-size:6px;font-weight:800;letter-spacing:.06em;color:#FF6B7A;margin-left:4px;vertical-align:1px}
    .ex-sub{font-size:6.5px;font-weight:600;letter-spacing:.04em;color:#7A828E;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ex-score{font-size:13px;font-weight:800;color:#F5F6F7;font-variant-numeric:tabular-nums;min-width:14px;text-align:right}
    .ex-team.win .ex-score{color:#FF6B7A}
    .ex-meta{display:flex;align-items:center;justify-content:space-between;gap:4px;height:16px;margin-top:2px;padding-top:3px;border-top:1px solid rgba(255,255,255,.07);font-size:6.5px;font-weight:600;color:#7A828E}
    .ex-meta b{color:#F5C518;font-weight:800}
    .ex-champ{position:absolute;width:260px;height:78px;padding:9px 12px;border-radius:10px;background:linear-gradient(135deg,rgba(245,197,24,.10),rgba(20,23,27,.9));border:1px dashed rgba(245,197,24,.32);z-index:1}
    .ex-champ.res{border-style:solid;border-color:rgba(245,197,24,.55);background:linear-gradient(135deg,rgba(245,197,24,.16),rgba(20,23,27,.92))}
    .ex-champ-label{display:flex;align-items:center;gap:5px;font-size:7.5px;font-weight:800;letter-spacing:.14em;color:#F5C518;text-transform:uppercase}
    .ex-champ strong{display:block;margin-top:4px;font-size:15px;font-weight:800;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ex-champ-sub{display:block;margin-top:3px;font-size:7px;font-weight:600;color:#9299A3}
    .ex-third{display:block;margin-top:4px;font-size:7px;font-weight:700;color:#F5C518}
    .ex-foot{position:absolute;left:0;bottom:0;width:1280px;height:66px;display:flex;align-items:center;justify-content:space-between;gap:24px;padding:0 40px;background:rgba(8,10,13,.86);border-top:1px solid rgba(255,255,255,.08);z-index:2}
    .ex-foot-crit{font-size:8px;line-height:1.6;color:#9299A3;max-width:860px}
    .ex-foot-crit b{color:#F5F6F7;letter-spacing:.08em}
    .ex-foot-date{text-align:right;font-size:7.5px;line-height:1.6;color:#7A828E;white-space:nowrap}
  </style>`;

  function htmlPlantillaEliminatorias(modelo, opciones) {
    const m = modelo || {};
    const playin = m.playin || [];
    const cuartos = m.cuartos || [];
    const semis = m.semis || [];
    const final = m.final || [];
    const o = opciones || {};

    const PX = 32, QX = 347, SX = 662, FX = 977, ANCHO = 260;
    const PY = [158, 282, 406, 530];
    const QY = [158, 282, 406, 530];
    const SY = [220, 468];
    const FY = 336;
    const H = 112;
    const centro = (arr, i, alto) => arr[i] + (alto || H) / 2;

    /* SVG inline: html2canvas no ejecuta Lucide, así que el trofeo del PNG
       se dibuja con vectores propios para que nunca salga vacío. */
    const trofeo = (size, color) =>
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" ' +
        'stroke="' + (color || '#F5C518') + '" stroke-width="1.7" stroke-linecap="round" ' +
        'stroke-linejoin="round" style="flex:none">' +
        '<path d="M8 21h8"/><path d="M12 17v4"/>' +
        '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/>' +
        '<path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/>' +
      '</svg>';

    const bandera = slot => {
      const url = slot && slot.pais ? GL.banderaUrl(slot.pais) : '';
      return url
        ? '<img class="ex-flag" src="' + esc(url) + '" alt="' + esc(slot.nombre) + '">'
        : '<span class="ex-flag ex-flag-none">?</span>';
    };

    const estado = tie => {
      switch (tie && tie.estadoCruce) {
        case 'resuelto': return ['RESUELTO', 'green'];
        case 'resuelto_visita': return ['GOL DE VISITA', 'green'];
        case 'resuelto_extra': return ['RESUELTO · EXTRA', 'green'];
        case 'necesita_extra': return ['NECESITA EXTRA', 'gold'];
        case 'ida_jugada': return ['IDA JUGADA', 'gold'];
        case 'vuelta_jugada': return ['VUELTA JUGADA', 'gold'];
        default: return ['PENDIENTE', 'pend'];
      }
    };

    const slotHtml = (tie, slot, lado) => {
      if (!slot) return '';
      const win = !!tie.ganador && tie.ganador === slot.id;
      const score = tie.parcial ? (lado === 'a' ? tie.globalA : tie.globalB) : '—';
      const sub = slot.pendiente
        ? (slot.meta || 'Pendiente')
        : slot.directo
          ? 'CLASIFICADO — ' + slot.meta
          : slot.meta + (slot.origen ? ' · ' + slot.origen : '');
      return '<div class="ex-team' + (win ? ' win' : '') + (slot.pendiente ? ' pend' : '') + '">' +
        bandera(slot) +
        '<div class="ex-team-txt"><span class="ex-name">' + esc(slot.nombre) +
          (slot.directo ? '<i class="ex-direct">DIRECTO A CUARTOS</i>' : '') +
        '</span><span class="ex-sub">' + esc(sub) + '</span></div>' +
        '<span class="ex-score">' + score + '</span>' +
      '</div>';
    };

    const card = (tie, x, y) => {
      const [txt, tono] = estado(tie);
      const esFinal = tie.fase === 'final';
      return '<div class="ex-card' + (esFinal ? ' ex-card-final' : '') +
        (tie.ganador ? ' ex-card-res' : '') + '" style="left:' + x + 'px;top:' + y + 'px">' +
        '<div class="ex-card-top"><span class="ex-kicker">' +
          (esFinal ? trofeo(11) : '') + esc(tie.etiqueta) +
        '</span><span class="ex-status ' + tono + '">' + txt + '</span></div>' +
        slotHtml(tie, tie.a, 'a') + slotHtml(tie, tie.b, 'b') +
        '<div class="ex-meta"><span>Ida ' + esc(tie.textoIda) + '</span>' +
          '<span>Vuelta ' + esc(tie.textoVuelta) + '</span>' +
          '<b>Global ' + esc(tie.textoGlobal) + '</b></div>' +
      '</div>';
    };

    const linea = (x1, y1, x2, y2) => {
      const mid = x1 + (x2 - x1) / 2;
      return '<path d="M' + x1 + ' ' + y1 + ' H' + mid + ' V' + y2 + ' H' + x2 + '"/>';
    };

    const enlaces = [
      // Play-In -> Cuartos (la distribución oficial cruza las llaves)
      [PX + ANCHO, centro(PY, 0), QX, centro(QY, 3)], // P1 -> Q4
      [PX + ANCHO, centro(PY, 1), QX, centro(QY, 1)], // P2 -> Q2
      [PX + ANCHO, centro(PY, 2), QX, centro(QY, 0)], // P3 -> Q1
      [PX + ANCHO, centro(PY, 3), QX, centro(QY, 2)], // P4 -> Q3
      // Cuartos -> Semifinales
      [QX + ANCHO, centro(QY, 0), SX, centro(SY, 0)],
      [QX + ANCHO, centro(QY, 1), SX, centro(SY, 0)],
      [QX + ANCHO, centro(QY, 2), SX, centro(SY, 1)],
      [QX + ANCHO, centro(QY, 3), SX, centro(SY, 1)],
      // Semifinales -> Gran Final
      [SX + ANCHO, centro(SY, 0), FX, FY + 60],
      [SX + ANCHO, centro(SY, 1), FX, FY + 60]
    ];

    const cabeceras = [
      [PX, '01', 'PLAY-IN', 'OCTAVOS · IDA Y VUELTA'],
      [QX, '02', 'CUARTOS', 'DIRECTOS + GANADORES'],
      [SX, '03', 'SEMIFINALES', 'EL CAMINO SE ACORTA'],
      [FX, '04', 'GRAN FINAL', 'UNA SOLA HISTORIA']
    ].map(([x, num, titulo, sub]) =>
      '<div class="ex-col-head" style="left:' + x + 'px">' +
        '<span class="ex-col-num">' + num + '</span>' +
        '<div><b>' + titulo + '</b><span>' + sub + '</span></div>' +
      '</div>').join('');

    const tarjetas = []
      .concat(playin.map((t, i) => card(t, PX, PY[i])))
      .concat(cuartos.map((t, i) => card(t, QX, QY[i])))
      .concat(semis.map((t, i) => card(t, SX, SY[i])))
      .concat(final.map((t, i) => card(t, FX, FY)))
      .join('');

    const campeon = m.campeon;
    const tercero = m.tercero;
    const fecha = o.fecha || new Date().toLocaleString('es-ES', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    const campeonHtml = '<div class="ex-champ' + (campeon ? ' res' : '') +
      '" style="left:' + FX + 'px;top:470px">' +
      '<span class="ex-champ-label">' + trofeo(14) + 'Campeón</span>' +
      '<strong>' + esc(campeon ? GL.nombreJugador(campeon) : 'Por definir') + '</strong>' +
      '<span class="ex-champ-sub">' +
        (campeon ? 'Título confirmado' : 'Se define en la Gran Final') +
      '</span>' +
      '<span class="ex-third">Tercer lugar: ' +
        esc(tercero ? GL.nombreJugador(tercero) : 'Por definir') + '</span>' +
    '</div>';

    return CSS_ELIMINATORIAS +
      '<div class="ex-elim">' +
        '<header class="ex-head">' +
          '<div class="ex-head-left">' +
            '<div class="ex-brand">GOATS LATINOS <span>2026</span></div>' +
            '<div class="ex-tagline">CAMINO AL CAMPEONATO</div>' +
            '<div class="ex-title">ELIMINATORIAS OFICIALES</div>' +
          '</div>' +
          '<div class="ex-head-right">' +
            '<div class="ex-head-meta"><span>12 CLASIFICADOS</span><span>IDA Y VUELTA</span>' +
              '<span>GLOBAL · VISITA · EXTRA</span></div>' +
            '<div class="ex-trofeo-wrap">' + trofeo(46) + '</div>' +
          '</div>' +
        '</header>' +
        '<svg class="ex-links" viewBox="0 0 1280 720" xmlns="http://www.w3.org/2000/svg">' +
          enlaces.map(([x1, y1, x2, y2]) => linea(x1, y1, x2, y2)).join('') +
        '</svg>' +
        cabeceras + tarjetas + campeonHtml +
        '<footer class="ex-foot">' +
          '<div class="ex-foot-crit"><b>CRITERIOS</b> · Global = ida + vuelta · ' +
            'Gol de visita como desempate · Partido extra independiente en casa del mejor clasificado · ' +
            'Tercer lugar automático por rendimiento estadístico.</div>' +
          '<div class="ex-foot-date">Generado el ' + esc(fecha) +
            '<br>GOATS LATINOS · Cuadro oficial</div>' +
        '</footer>' +
      '</div>';
  }

  async function exportarEliminatorias(modelo, nombre) {
    try {
      GL.notificar('Preparando imagen…', 'info', 'loader-circle');
      await capturarPlantilla(
        htmlPlantillaEliminatorias(modelo),
        nombre || 'GOATS_Eliminatorias', 1280, 2);
    } catch (e) {
      avisarError(e);
    }
  }

  /* ================================================================
     PLANTILLA: TABLA DE POSICIONES
     Columnas correctas: #, Jugador, País, PJ, G, E, P, GF, GC, Dif, Pts
     ================================================================ */
  function htmlPlantillaTabla(grupoId, jornada) {
    const clasificacion  = GL.clasificacion(grupoId);
    const jugadoresGrupo = new Set((GL.ctx.miembros || []).filter(m => m.grupo_id === grupoId).map(m => m.jugador_id));
    const datos          = clasificacion.filter(f => jugadoresGrupo.has(f.jugador_id));
    const grupo          = GL.grupo(grupoId);
    const torneo         = GL.torneo();
    const letraGrupo     = GL.letraGrupo(grupo);
    const total          = datos.length;
    const fechaHoy       = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });

    const filas = datos.map((f, i) => {
      const pos    = i + 1;
      const j      = GL.jugador(f.jugador_id) || {};
      const clasePos    = pos <= 6 ? 'exp-clasifica' : pos > total - 3 ? 'exp-descenso' : 'exp-medio';
      const zonaBar     = pos <= 6 ? 'exp-zona-clasifica' : pos > total - 3 ? 'exp-zona-descenso' : 'exp-zona-medio';
      const separador   = pos === total - 2
        ? '<tr class="exp-sep-row"><td colspan="11"><div class="exp-sep-label">▼ Zona de descenso</div></td></tr>'
        : '';
      const urlBandera  = GL.banderaUrl ? GL.banderaUrl(j.pais) : null;
      const banderaImg  = urlBandera
        ? '<img src="' + urlBandera + '" alt="' + esc(j.pais || '') + '" class="exp-bandera" crossorigin="anonymous">'
        : '<span class="exp-bandera-txt">' + esc(j.pais || '—') + '</span>';
      const dif    = Number(f.dif) || 0;
      const difStr = dif > 0 ? '+' + dif : String(dif);
      const difCls = dif > 0 ? 'exp-verde' : dif < 0 ? 'exp-rojo' : '';
      return separador +
        '<tr>' +
          '<td><span class="exp-zona-bar ' + zonaBar + '"></span><span class="exp-pos ' + clasePos + '">' + pos + '</span></td>' +
          '<td class="izq" style="max-width:160px;overflow:hidden;text-overflow:ellipsis">' + esc(j.nombre_usuario || '—') + '</td>' +
          '<td>' + banderaImg + '</td>' +
          '<td>' + (f.pj || 0) + '</td>' +
          '<td class="exp-verde">' + (f.pg || 0) + '</td>' +
          '<td>' + (f.pe || 0) + '</td>' +
          '<td class="exp-rojo">' + (f.pp || 0) + '</td>' +
          '<td>' + (f.gf || 0) + '</td>' +
          '<td>' + (f.gc || 0) + '</td>' +
          '<td class="' + difCls + '">' + difStr + '</td>' +
          '<td class="exp-pts">' + (f.pts || 0) + '</td>' +
        '</tr>';
    }).join('');

    return CSS_BASE + `
<div class="exp-header">
  <div>
    <div class="exp-header-logo">GOATS LATINOS</div>
    <div class="exp-header-sub">${esc(torneo ? torneo.temporada || 'Temporada activa' : 'Liga')} · Grupo ${esc(letraGrupo)}</div>
  </div>
  <div class="exp-header-grupo">G${esc(letraGrupo)}</div>
</div>
<div class="exp-info">
  <span class="exp-info-jornada">Jornada ${esc(String(jornada ? jornada.numero : '—'))} / ${esc(String(torneo ? torneo.total_jornadas || 22 : 22))}</span>
  <span class="exp-info-fecha">${esc(fechaHoy)}</span>
</div>
<div class="exp-leyenda">
  <div class="exp-leyenda-item"><div class="exp-leyenda-punto" style="background:#00d4aa"></div>Clasifica (top 6)</div>
  <div class="exp-leyenda-item"><div class="exp-leyenda-punto" style="background:#ff8c00"></div>Zona media</div>
  <div class="exp-leyenda-item"><div class="exp-leyenda-punto" style="background:#ff4757"></div>Descenso</div>
</div>
<table class="exp-tabla">
  <thead><tr>
    <th>#</th><th class="izq">Jugador</th><th>País</th>
    <th title="Partidos jugados">PJ</th>
    <th class="exp-verde" title="Victorias">G</th>
    <th title="Empates">E</th>
    <th class="exp-rojo" title="Derrotas">P</th>
    <th title="Goles a favor">GF</th>
    <th title="Goles en contra">GC</th>
    <th title="Diferencia de gol">Dif</th>
    <th class="exp-pts" title="Puntos">Pts</th>
  </tr></thead>
  <tbody>${filas}</tbody>
</table>
<div class="exp-footer">
  <span class="exp-footer-liga">GOATS LATINOS LEAGUE MANAGER</span>
  <span class="exp-footer-nota">Clasifican 6 jugadores por grupo · ${esc(fechaHoy)}</span>
</div>`;
  }

  /* ================================================================
     PLANTILLA: ESTADÍSTICAS DE JORNADA
     ================================================================ */
  function htmlPlantillaStats(grupoId, jornadaNum) {
    const torneo  = GL.torneo();
    const grupo   = GL.grupo(grupoId);
    const fechaHoy = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
    // Usar datos ya calculados desde EST si existe, si no aproximar desde partidos
    const partidos = (GL.ctx.partidos || []).filter(p =>
      p.grupo_id === grupoId && p.jornada === jornadaNum && p.estado !== 'pendiente'
    );
    const stats = {};
    const asegurar = id => stats[id] || (stats[id] = { id, pj:0, gf:0, gc:0, vallas:0 });
    partidos.forEach(p => {
      const gr = GL.golesReales(p);
      if (gr.pendiente) return;
      const l = asegurar(p.local_id), v = asegurar(p.visitante_id);
      l.pj++; v.pj++;
      l.gf += gr.gf; l.gc += gr.gc;
      v.gf += gr.gc; v.gc += gr.gf;
      if (p.estado === 'jugado' && gr.gc === 0) l.vallas++;
      if (p.estado === 'jugado' && gr.gf === 0) v.vallas++;
    });
    const lista = Object.values(stats).sort((a, b) => (b.gf - a.gf) || (a.gc - b.gc));
    const filas = lista.map((s, i) => {
      const j   = GL.jugador(s.id) || {};
      const dif = s.gf - s.gc;
      return '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td class="izq">' + esc(j.nombre_usuario || '—') + '</td>' +
        '<td>' + s.pj + '</td>' +
        '<td class="exp-verde">' + s.gf + '</td>' +
        '<td class="exp-rojo">' + s.gc + '</td>' +
        '<td class="' + (dif > 0 ? 'exp-verde' : dif < 0 ? 'exp-rojo' : '') + '">' + (dif > 0 ? '+' : '') + dif + '</td>' +
        '<td class="exp-pts">' + s.vallas + '</td>' +
      '</tr>';
    }).join('');

    return CSS_BASE + `
<div class="exp-header">
  <div>
    <div class="exp-header-logo">GOATS LATINOS</div>
    <div class="exp-header-sub">Estadísticas · Grupo ${esc(GL.letraGrupo(grupo))} · Jornada ${esc(String(jornadaNum))}</div>
  </div>
  <div class="exp-header-grupo">J${esc(String(jornadaNum))}</div>
</div>
<div class="exp-info">
  <span class="exp-info-jornada">Estadísticas de la jornada ${esc(String(jornadaNum))}</span>
  <span class="exp-info-fecha">${esc(fechaHoy)}</span>
</div>
<table class="exp-tabla">
  <thead><tr>
    <th>#</th><th class="izq">Jugador</th><th>PJ</th>
    <th class="exp-verde">GF</th><th class="exp-rojo">GC</th>
    <th>Dif</th><th class="exp-pts" title="Vallas invictas">VI</th>
  </tr></thead>
  <tbody>${filas || '<tr><td colspan="7" style="color:#9ca3af;text-align:center;padding:16px">Sin datos para esta jornada</td></tr>'}</tbody>
</table>
<div class="exp-footer">
  <span class="exp-footer-liga">GOATS LATINOS LEAGUE MANAGER</span>
  <span class="exp-footer-nota">GF = Goles a favor · GC = Goles en contra · VI = Vallas invictas · ${esc(fechaHoy)}</span>
</div>`;
  }

  /* ================================================================
     PLANTILLA: PERFIL DE JUGADOR
     ================================================================ */
  function htmlPlantillaPerfil(jugadorId) {
    const j      = GL.jugador(jugadorId) || {};
    const torneo = GL.torneo();
    const fechaHoy = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
    const grupo  = GL.grupoDeJugador(jugadorId);
    const fila   = (GL.clasificacion(grupo && grupo.id) || []).find(f => f.jugador_id === jugadorId) || {};
    const dif    = Number(fila.dif) || 0;
    const stat   = (label, val, color) =>
      '<div style="text-align:center;padding:14px 10px;background:#111827;border-radius:8px;flex:1;min-width:80px">' +
        '<div style="font-size:28px;font-weight:700;color:' + (color || '#fff') + ';font-family:Rajdhani,sans-serif">' + val + '</div>' +
        '<div style="font-size:11px;color:#9ca3af;text-transform:uppercase;letter-spacing:.5px;margin-top:3px">' + label + '</div>' +
      '</div>';

    return CSS_BASE + `
<div class="exp-header">
  <div>
    <div class="exp-header-logo">GOATS LATINOS</div>
    <div class="exp-header-sub">Perfil · ${esc(j.nombre_usuario || 'Jugador')}</div>
  </div>
  <div style="display:flex;align-items:center;gap:10px">
    ${GL.banderaUrl && GL.banderaUrl(j.pais)
      ? '<img src="' + GL.banderaUrl(j.pais) + '" style="width:32px;border-radius:4px" crossorigin="anonymous">'
      : '<span style="font-size:22px;color:rgba(0,0,0,.3)">' + esc(j.pais || '') + '</span>'}
  </div>
</div>
<div style="padding:18px 24px;display:flex;gap:8px;flex-wrap:wrap;background:#0d1424;border-bottom:1px solid #1f2937">
  ${stat('PJ', fila.pj || 0, '#fff')}
  ${stat('Victorias', fila.pg || 0, '#00d4aa')}
  ${stat('Empates', fila.pe || 0, '#fff')}
  ${stat('Derrotas', fila.pp || 0, '#ff4757')}
  ${stat('GF', fila.gf || 0, '#00d4aa')}
  ${stat('GC', fila.gc || 0, '#ff4757')}
  ${stat('Dif', (dif > 0 ? '+' : '') + dif, dif >= 0 ? '#00d4aa' : '#ff4757')}
  ${stat('Pts', fila.pts || 0, '#f5c518')}
</div>
<div class="exp-footer">
  <span class="exp-footer-liga">GOATS LATINOS · ${esc(torneo ? torneo.temporada || '' : '')} · Grupo ${esc(grupo ? GL.letraGrupo(grupo) : '—')}</span>
  <span class="exp-footer-nota">${esc(fechaHoy)}</span>
</div>`;
  }

  /* ================================================================
     PLANTILLA: PARTIDOS DE HOY (1.6)
     Un PNG portrait por grupo, listo para compartir por WhatsApp.
     ================================================================ */
  async function htmlPlantillaPartidos(grupoId, jornadaNum) {
    const torneo = GL.torneo();
    const grupo = GL.grupo(grupoId);
    const letra = GL.letraGrupo(grupo);
    const jornadaActual = GL.jornadaActual();
    const numero = Number(jornadaNum || (jornadaActual && jornadaActual.numero)) || 1;
    const partidos = torneo
      ? await GL.partidos({ torneo_id: torneo.id, jornada: numero, grupo_id: grupoId })
      : [];
    const fechaHoy = new Date().toLocaleDateString('es-ES', {
      day: '2-digit', month: 'long', year: 'numeric'
    });

    const tarjetas = partidos.map(p => {
      const r = GL.resultado(p);
      const local = GL.jugador(p.local_id) || {};
      const visita = GL.jugador(p.visitante_id) || {};
      const bandera = j => {
        const url = GL.banderaUrl ? GL.banderaUrl(j.pais) : null;
        return url
          ? '<img src="' + esc(url) + '" alt="' + esc(j.pais || '') + '" crossorigin="anonymous">'
          : '<span class="exp-partido-scio">' + esc(j.pais || '—') + '</span>';
      };
      const lado = (j, id, esLocal) => {
        const nombre = esc(GL.nombreJugador(id));
        return '<div class="exp-partido-equipo ' + (esLocal ? 'local' : 'visitante') + '" title="' + nombre + '">' +
          (esLocal ? bandera(j) : '') +
          '<span class="exp-partido-nombre">' + nombre + '</span>' +
          (esLocal ? '' : bandera(j)) +
        '</div>';
      };
      const clase = r.pendiente ? 'pendiente' : 'resuelto';
      return '<div class="exp-partido-card">' +
        '<div class="exp-partido-eje">' +
          lado(local, p.local_id, true) +
          '<div class="exp-partido-marcador ' + clase + '">' + esc(r.texto) + '</div>' +
          lado(visita, p.visitante_id, false) +
        '</div>' +
        '<div class="exp-partido-estado ' + clase + '">' +
          '<i aria-hidden="true"></i>' +
          '<span>' + esc(r.estado && r.estado.label ? r.estado.label : '') + '</span>' +
        '</div>' +
      '</div>';
    }).join('');

    const lista = tarjetas ||
      '<p class="exp-partido-nota">Esta jornada todavía no tiene partidos programados para el grupo.</p>';

    return CSS_BASE + CSS_PARTIDOS + `
<div class="exp-header">
  <div>
    <div class="exp-header-logo">GOATS LATINOS</div>
    <div class="exp-header-sub">Partidos de hoy · ${esc(torneo ? torneo.temporada || 'Temporada activa' : 'Liga')}</div>
  </div>
  <div class="exp-header-grupo">G${esc(letra)}</div>
</div>
<div class="exp-info">
  <span class="exp-info-jornada">Jornada ${esc(String(numero))} / ${esc(String(torneo ? torneo.total_jornadas || 22 : 22))} · Grupo ${esc(letra)}</span>
  <span class="exp-info-fecha">${esc(fechaHoy)}</span>
</div>
<div class="exp-partidos-lista">${lista}</div>
<div class="exp-partido-nota">${esc(GL.notaHorarios ? GL.notaHorarios() : '')}</div>
<div class="exp-footer">
  <span class="exp-footer-liga">GOATS LATINOS · Grupo ${esc(letra)}</span>
  <span class="exp-footer-nota">Compartir por WhatsApp</span>
</div>`;
  }

  /* ================================================================
     PLANTILLA DEDICADA: INFORME AVANZADO POR GRUPO/JORNADA
     Composición propia, 1080 × 1350 (capturada a escala 2). No captura
     el dashboard: no incluye botones, selectores ni controles.
     ================================================================ */

  const CSS_INFORME = `
  <style>
    .ea-doc,.ea-doc *{box-sizing:border-box;margin:0;padding:0}
    .ea-doc{width:1080px;height:1350px;position:relative;overflow:hidden;
      background:#0B0D10;color:#F5F6F7;
      font-family:'Inter',system-ui,-apple-system,'Segoe UI',sans-serif}
    .ea-cab{height:176px;padding:30px 40px;background:linear-gradient(135deg,#E11D35 0%,#8B1023 100%)}
    .ea-marca{font-size:12px;font-weight:800;letter-spacing:.18em;color:rgba(255,255,255,.78)}
    .ea-titulo{margin-top:8px;font-size:38px;font-weight:800;line-height:1.05}
    .ea-sub{margin-top:8px;font-size:15px;color:rgba(255,255,255,.82)}
    .ea-estado{position:absolute;right:40px;top:34px;padding:7px 14px;border:1px solid rgba(255,255,255,.45);
      border-radius:999px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
    .ea-kpis{position:relative;z-index:2;display:grid;grid-template-columns:repeat(6,1fr);gap:10px;
      margin:-26px 40px 0}
    .ea-kpi{height:82px;padding:12px;border:1px solid #2E353D;border-radius:12px;background:#20252B}
    .ea-kpi strong{display:block;font-size:26px;line-height:1.1;font-weight:800;font-variant-numeric:tabular-nums}
    .ea-kpi small{display:block;margin-top:4px;font-size:10px;color:#9299A3;line-height:1.25}
    .ea-seccion{margin:18px 40px 0}
    .ea-seccion-titulo{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
    .ea-seccion-titulo strong{font-size:15px;font-weight:800;letter-spacing:.02em}
    .ea-seccion-titulo span{font-size:10px;color:#7A828E}
    .ea-tarjetas{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
    .ea-tarjeta{height:164px;padding:14px;border:1px solid #2E353D;border-radius:12px;background:#14171B}
    .ea-tarjeta h3{font-size:13px;font-weight:800;color:#FF6B7A;margin-bottom:10px}
    .ea-fila{display:grid;grid-template-columns:18px minmax(0,1fr) auto;gap:8px;align-items:center;
      padding:6px 0;border-top:1px solid #2E353D}
    .ea-fila:first-of-type{border-top:0}
    .ea-num{color:#FF6B7A;font-size:11px;font-weight:800;font-variant-numeric:tabular-nums}
    .ea-nombre{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ea-valor{font-size:16px;font-weight:800;font-variant-numeric:tabular-nums}
    .ea-sin{font-size:11px;color:#7A828E;padding:18px 0;text-align:center}
    .ea-destacados{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
    .ea-dest{height:140px;padding:14px;border:1px solid #E8C36A;border-radius:12px;
      background:#211E17;background:linear-gradient(155deg,rgba(232,195,106,.12),#211E17 70%)}
    .ea-dest h3{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;
      color:#E8C36A;margin-bottom:10px}
    .ea-mvp-badge{font-size:9px;font-weight:800;letter-spacing:.16em;color:#17191D;
      background:#E8C36A;border-radius:999px;padding:2px 7px}
    .ea-marcador{font-size:30px;font-weight:800;color:#E8C36A;font-variant-numeric:tabular-nums}
    .ea-duelo{font-size:13px;line-height:1.35;overflow-wrap:anywhere}
    .ea-nota-dest{font-size:10px;color:#9299A3;margin-top:6px}
    .ea-jugador{font-size:17px;font-weight:800;color:#E8C36A;overflow-wrap:anywhere}
    .ea-podios-seccion{margin:12px 40px 0}
    .ea-podios-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
    .ea-podio{min-height:112px;padding:10px;border:1px solid #2E353D;border-radius:10px;background:#14171B}
    .ea-podio h3{font-size:10px;font-weight:800;letter-spacing:.04em;color:#E8C36A;
      margin-bottom:7px;text-transform:uppercase}
    .ea-podio-fila{display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:6px;align-items:center;
      padding:3px 0;border-top:1px solid #2E353D}
    .ea-podio-fila:first-of-type{border-top:0}
    .ea-podio-puesto{font-size:10px;font-weight:800;color:#9299A3;font-variant-numeric:tabular-nums}
    .ea-podio-fila.pos-1 .ea-podio-puesto,.ea-podio-fila.pos-1 .ea-podio-valor{color:#E8C36A}
    .ea-podio-nombre{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ea-podio-valor{font-size:11px;font-weight:800;font-variant-numeric:tabular-nums}
    .ea-detalle{margin:12px 40px 0}
    .ea-tabla{width:100%;border-collapse:collapse;background:#14171B;border:1px solid #2E353D}
    .ea-tabla th,.ea-tabla td{padding:7px 9px;border-bottom:1px solid #2E353D;font-size:11px;text-align:center;
      font-variant-numeric:tabular-nums}
    .ea-tabla th{font-size:9px;letter-spacing:.06em;text-transform:uppercase;color:#9299A3;background:#20252B}
    .ea-tabla td:first-child{text-align:left;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ea-pie{position:absolute;left:40px;right:40px;bottom:22px;display:flex;justify-content:space-between;
      align-items:center;border-top:1px solid #2E353D;padding-top:10px;font-size:10px;color:#7A828E}
    .ea-pie strong{color:#F5F6F7;letter-spacing:.12em}
  </style>`;

  function textoPlano(valor) {
    return typeof esc === 'function' ? esc(valor) : String(valor === null || valor === undefined ? '' : valor);
  }

  function paisPlano(valor) {
    const codigo = String(valor || '');
    return /^[A-Za-z]{2}$/.test(codigo) ? codigo.toUpperCase() : 'Sin país registrado';
  }

  function numeroPlano(valor) {
    const n = Number(valor);
    return Number.isFinite(n) ? n : 0;
  }

  function valorTarjeta(tarjeta, jugador) {
    const n = numeroPlano(jugador[tarjeta.clave]);
    const conSigno = tarjeta.id === 'diferencia' && typeof GL.signo === 'function'
      ? GL.signo(n) : String(n);
    return conSigno + (tarjeta.sufijo || '');
  }

  function filasPlano(tarjeta) {
    if (!tarjeta.filas || !tarjeta.filas.length) {
      return '<div class="ea-sin">Sin datos registrados</div>';
    }
    return tarjeta.filas.slice(0, 3).map((j, i) =>
      '<div class="ea-fila"><span class="ea-num">' + (i + 1) + '</span>' +
        '<span class="ea-nombre">' + textoPlano(j.nombre) + '</span>' +
        '<strong class="ea-valor">' + textoPlano(valorTarjeta(tarjeta, j)) + '</strong></div>').join('');
  }

  function valorPodioPlano(categoria, jugador) {
    const n = numeroPlano(jugador[categoria.clave]);
    const conSigno = categoria.id === 'diferencia' && typeof GL.signo === 'function'
      ? GL.signo(n) : String(n);
    return conSigno + (categoria.sufijo || '');
  }

  function filasPodioPlano(categoria) {
    if (!categoria.filas || !categoria.filas.length) {
      return '<div class="ea-sin">Sin datos acumulados</div>';
    }
    return categoria.filas.map(j =>
      '<div class="ea-podio-fila pos-' + numeroPlano(j.posicion) + '">' +
        '<span class="ea-podio-puesto">' + textoPlano(j.posicion + (j.compartida ? '=' : '')) + '</span>' +
        '<span class="ea-podio-nombre">' + textoPlano(j.nombre) + '</span>' +
        '<strong class="ea-podio-valor">' + textoPlano(valorPodioPlano(categoria, j)) + '</strong>' +
      '</div>').join('');
  }

  function htmlPlantillaInformeEstadisticas(informe, opciones) {
    const d = informe || {};
    const o = opciones || {};
    const r = d.resumen || {};
    const letra = o.letraGrupo || (typeof GL.letraGrupo === 'function' && o.grupo
      ? GL.letraGrupo(o.grupo) : (o.grupo && o.grupo.nombre) || '—');
    const jornada = d.jornada === null || d.jornada === undefined ? '—' : d.jornada;
    const torneoNombre = o.torneoNombre || (typeof CONFIG !== 'undefined' && CONFIG.NOMBRE_LIGA) ||
      'GOATS LATINOS';
    const fecha = new Date().toLocaleDateString('es-ES', {
      day: '2-digit', month: 'long', year: 'numeric'
    });
    const estado = d.estadoJornada === 'cerrada' ? 'Jornada cerrada'
      : d.estadoJornada === 'abierta' ? 'Jornada abierta' : 'Sin programar';
    const kpis = [
      ['Partidos', r.partidos], ['Goles reales', r.golesReales],
      ['Goles regl.', r.golesReglamentarios], ['Vallas', r.vallas],
      ['Administrativos', r.partidosAdministrativos], ['Pendientes', r.pendientes]
    ];
    const partido = d.partidoDestacado;
    const jugador = d.jugadorDestacado;
    const detalle = (d.jugadores || []).slice().sort((a, b) =>
      numeroPlano(b.score) - numeroPlano(a.score) ||
      numeroPlano(b.gf) - numeroPlano(a.gf)).slice(0, 7);

    return CSS_INFORME +
      '<div class="ea-doc">' +
        '<header class="ea-cab">' +
          '<div class="ea-marca">' + textoPlano(torneoNombre).toUpperCase() + ' · LEAGUE MANAGER</div>' +
          '<div class="ea-titulo">Estadísticas · Grupo ' + textoPlano(letra) + '</div>' +
          '<div class="ea-sub">Jornada ' + textoPlano(jornada) +
            ' · Informe calculado desde resultados registrados</div>' +
          '<div class="ea-estado">' + textoPlano(estado) + '</div>' +
        '</header>' +
        '<section class="ea-kpis">' + kpis.map(([etiqueta, valor]) =>
          '<div class="ea-kpi"><strong>' + textoPlano(numeroPlano(valor)) + '</strong>' +
            '<small>' + textoPlano(etiqueta) + '</small></div>').join('') +
        '</section>' +
        '<section class="ea-seccion">' +
          '<div class="ea-seccion-titulo"><strong>Indicadores de la jornada</strong>' +
            '<span>Rendimiento real · resoluciones administrativas separadas</span></div>' +
          '<div class="ea-tarjetas">' + (d.tarjetas || []).map(t =>
            '<div class="ea-tarjeta"><h3>' + textoPlano(t.titulo) + '</h3>' +
              filasPlano(t) + '</div>').join('') + '</div>' +
        '</section>' +
        '<section class="ea-seccion ea-podios-seccion">' +
          '<div class="ea-seccion-titulo"><strong>PODIOS ACUMULADOS — GRUPO ' +
            textoPlano(letra) + '</strong>' +
            '<span>Acumulado de la temporada · distinto del informe de jornada</span></div>' +
          '<div class="ea-podios-grid">' +
            (((d.podios && d.podios.categorias) || []).length
              ? d.podios.categorias.map(c =>
                  '<div class="ea-podio"><h3>' + textoPlano(c.titulo) + '</h3>' +
                    filasPodioPlano(c) + '</div>').join('')
              : '<div class="ea-podio"><h3>Sin podios acumulados</h3>' +
                '<div class="ea-sin">Todavía no hay resultados reales del grupo.</div></div>') +
          '</div>' +
        '</section>' +
        '<section class="ea-seccion ea-destacados">' +
          '<div class="ea-dest"><h3>PARTIDO DESTACADO</h3>' +
            (partido
              ? '<div class="ea-marcador">' + textoPlano(partido.marcador) + '</div>' +
                '<div class="ea-duelo">' + textoPlano(partido.local) + ' vs ' +
                  textoPlano(partido.visitante) + '</div>' +
                '<div class="ea-nota-dest">' + partido.goles + ' goles reales · J' +
                  textoPlano(partido.jornada) + '</div>'
              : '<div class="ea-sin">Sin partidos jugados en la jornada.</div>') +
          '</div>' +
          '<div class="ea-dest"><h3>JUGADOR DESTACADO <span class="ea-mvp-badge">MVP</span></h3>' +
            (jugador
              ? '<div class="ea-jugador">' + textoPlano(jugador.nombre) + '</div>' +
                '<div class="ea-duelo">' + jugador.gf + ' goles · ' + jugador.vallas +
                  ' vallas · ' + jugador.score + ' pts</div>' +
                '<div class="ea-nota-dest">' + paisPlano(jugador.pais) +
                  ' · Grupo ' + textoPlano(letra) + '</div>'
              : '<div class="ea-sin">Sin jugador destacado.</div>') +
          '</div>' +
        '</section>' +
        '<section class="ea-detalle">' +
          '<div class="ea-seccion-titulo"><strong>Detalle por jugador</strong>' +
            '<span>Goles reales y porterías en 0</span></div>' +
          '<table class="ea-tabla"><thead><tr>' +
            '<th>Jugador</th><th>PJ</th><th>GF</th><th>GC</th><th>DG</th><th>Vallas</th>' +
          '</tr></thead><tbody>' + detalle.map(j =>
            '<tr><td>' + textoPlano(j.nombre) + '</td><td>' + j.pj + '</td><td>' + j.gf +
              '</td><td>' + j.gc + '</td><td>' +
              textoPlano(typeof GL.signo === 'function' ? GL.signo(j.dif) : j.dif) +
              '</td><td>' + j.vallas + '</td></tr>').join('') +
          '</tbody></table>' +
        '</section>' +
        '<footer class="ea-pie">' +
          '<span><strong>GOATS LATINOS</strong> · Grupo ' + textoPlano(letra) +
            ' · Jornada ' + textoPlano(jornada) + '</span>' +
          '<span>Generado ' + textoPlano(fecha) + ' · Sin datos de ejemplo</span>' +
        '</footer>' +
      '</div>';
  }

  function nombreSeguro(nombre) {
    return String(nombre || 'GOAT-LATINOS_Estadisticas')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function exportarInformeEstadisticas(informe, nombre) {
    GL.notificar('Preparando informe PNG…', 'info', 'loader-circle');
    try {
      await capturarPlantilla(
        htmlPlantillaInformeEstadisticas(informe, {
          letraGrupo: informe && informe.grupoLetra,
          grupo: informe && informe.grupo,
          torneoNombre: informe && informe.torneoNombre,
          jornada: informe && informe.jornada
        }),
        nombreSeguro(nombre || 'GOAT-LATINOS_Estadisticas'),
        1080,
        1
      );
    } catch (e) {
      avisarError(e);
    }
  }

  /* ================================================================
     API PÚBLICA
     ================================================================ */

  async function exportarTabla(grupoId, nombre) {
    const jornada = GL.jornadaActual();
    GL.notificar('Preparando imagen…', 'info', 'loader-circle');
    try {
      await capturarPlantilla(htmlPlantillaTabla(grupoId, jornada), nombre || 'GOATS_Tabla', 720);
    } catch (e) {
      avisarError(e);
    }
  }

  async function exportarStats(grupoId, jornadaNum, nombre) {
    GL.notificar('Preparando imagen…', 'info', 'loader-circle');
    try {
      await capturarPlantilla(htmlPlantillaStats(grupoId, jornadaNum), nombre || 'GOATS_Stats', 640);
    } catch (e) {
      avisarError(e);
    }
  }

  async function exportarPerfil(jugadorId, nombre) {
    GL.notificar('Preparando imagen…', 'info', 'loader-circle');
    try {
      await capturarPlantilla(htmlPlantillaPerfil(jugadorId), nombre || 'GOATS_Perfil', 560);
    } catch (e) {
      avisarError(e);
    }
  }

  async function exportarPartidosHoy(grupoId, nombre) {
    try {
      const plantilla = await htmlPlantillaPartidos(grupoId);
      GL.notificar('Preparando imagen…', 'info', 'loader-circle');
      await capturarPlantilla(plantilla, nombre || 'GOATS_Partidos', 720);
    } catch (e) {
      avisarError(e);
    }
  }

  /* Captura genérica de un elemento visible del DOM (stats visuales, brackets, etc.) */
  async function exportar(elementId, nombre) {
    const el = document.getElementById(elementId);
    if (!el) { GL.notificar('No se encontró el contenido a exportar.', 'error'); return; }
    GL.notificar('Preparando imagen…', 'info', 'loader-circle');
    const overflowPrev = el.style.overflow;
    const maxHPrev     = el.style.maxHeight;
    try {
      await cargarHtml2Canvas();
      await esperarFuentes();
      el.style.overflow  = 'visible';
      el.style.maxHeight = 'none';
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const canvas = await capturar(el, 2);
      await mostrarVistaPreviaYDescargar(canvas, nombre || 'GOATS_export');
    } catch (e) {
      avisarError(e);
    } finally {
      el.style.overflow  = overflowPrev;
      el.style.maxHeight = maxHPrev;
    }
  }

  Modulos['exportar-png'] = {
    titulo: 'Exportar PNG',
    exportar, exportarTabla, exportarStats, exportarPerfil, exportarPartidosHoy,
    exportarInformeEstadisticas, exportarEliminatorias,
    _htmlInforme: htmlPlantillaInformeEstadisticas,
    _htmlEliminatorias: htmlPlantillaEliminatorias,
    _nombreSeguro: nombreSeguro,
    _paisPlano: paisPlano,
    _filasPodioPlano: filasPodioPlano
  };
  GL.exportarPNG         = exportar;
  GL.exportarTabla       = exportarTabla;
  GL.exportarStats       = exportarStats;
  GL.exportarInformeEstadisticas = exportarInformeEstadisticas;
  GL.exportarPerfil      = exportarPerfil;
  GL.exportarPartidosHoy = exportarPartidosHoy;
  GL.exportarEliminatorias = exportarEliminatorias;
})();
/* ==========================================================================
   PodSync Web — Apple Fluid Motion Engine (WWDC 2018 / apple-design skill)
   - Interruptible 1D/2D Springs (dampingRatio + response)
   - 1:1 Pointer Tracking with setPointerCapture & velocity history
   - Apple exact momentum projection & rubber-banding
   - Full prefers-reduced-motion compliance
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- Apple Exact Math Utilities (apple-design §4, §6, §9) ---
  function project(initialVelocityPxPerSec, decelerationRate = 0.998) {
    return (initialVelocityPxPerSec / 1000) * decelerationRate / (1 - decelerationRate);
  }

  function rubberband(overshoot, dimension, constant = 0.55) {
    return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
  }

  class Spring1D {
    constructor({ value = 0, dampingRatio = 1.0, response = 0.35, onUpdate, onRest }) {
      this.value = value;
      this.target = value;
      this.velocity = 0;
      this.dampingRatio = dampingRatio;
      this.response = response;
      this.onUpdate = onUpdate;
      this.onRest = onRest;
      this.rafId = null;
      this.lastTime = 0;
    }

    setParams(dampingRatio, response) {
      this.dampingRatio = dampingRatio;
      this.response = response;
    }

    snap(value) {
      this.stop();
      this.value = value;
      this.target = value;
      this.velocity = 0;
      this.onUpdate?.(this.value);
    }

    animateTo(target, { velocity = null, dampingRatio = null, response = null } = {}) {
      this.target = target;
      if (velocity !== null) this.velocity = velocity;
      if (dampingRatio !== null) this.dampingRatio = dampingRatio;
      if (response !== null) this.response = response;

      if (prefersReducedMotion) {
        this.snap(target);
        this.onRest?.();
        return;
      }

      if (this.rafId === null) {
        this.lastTime = performance.now();
        this.rafId = requestAnimationFrame((now) => this.tick(now));
      }
    }

    stop() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    tick(now) {
      const dt = Math.min((now - this.lastTime) / 1000, 0.032);
      this.lastTime = now;

      // Convert Apple's (dampingRatio, response) -> physical stiffness & damping
      const omega = (2 * Math.PI) / Math.max(this.response, 0.05);
      const stiffness = omega * omega;
      const damping = 2 * this.dampingRatio * omega;

      const displacement = this.value - this.target;
      const acceleration = -stiffness * displacement - damping * this.velocity;

      this.velocity += acceleration * dt;
      this.value += this.velocity * dt;

      this.onUpdate?.(this.value);

      if (Math.abs(this.velocity) < 0.08 && Math.abs(this.value - this.target) < 0.08) {
        this.value = this.target;
        this.velocity = 0;
        this.onUpdate?.(this.value);
        this.rafId = null;
        this.onRest?.();
      } else {
        this.rafId = requestAnimationFrame((t) => this.tick(t));
      }
    }
  }

  // --- Sticky Nav Scroll State ---
  const nav = document.getElementById('mainNav');
  const onScroll = () => {
    nav?.classList.toggle('is-scrolled', window.scrollY > 12);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // --- Scroll Reveal ---
  const reveals = document.querySelectorAll('.reveal');
  if (!prefersReducedMotion && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  // --- Interactive Noise Control Segmented Bar (Critically Damped Interruptible Spring) ---
  const noiseControl = document.getElementById('noiseControl');
  const noiseThumb = document.getElementById('noiseThumb');
  const noiseBtns = Array.from(document.querySelectorAll('#noiseControl .noise-control__btn'));
  const noiseStatusText = document.getElementById('noiseStatusText');
  const noiseWaves = Array.from(document.querySelectorAll('#noiseWaves span'));

  let activeNoiseMode = 3; // ANC default
  const waveHeights = [
    [6, 8, 6, 8],     // Off
    [22, 16, 24, 18], // Transparency
    [14, 22, 12, 18], // Adaptive
    [8, 12, 8, 6]     // ANC
  ];

  const thumbSpring = new Spring1D({
    value: activeNoiseMode * 100,
    dampingRatio: 1.0,
    response: 0.3,
    onUpdate: (pct) => {
      if (noiseThumb) {
        noiseThumb.style.transform = `translate3d(${pct}%, 0, 0)`;
      }
    }
  });
  thumbSpring.snap(activeNoiseMode * 100);

  function setNoiseMode(mode) {
    activeNoiseMode = mode;
    noiseBtns.forEach((btn, idx) => btn.classList.toggle('is-active', idx === mode));
    thumbSpring.animateTo(mode * 100, { dampingRatio: 1.0, response: 0.28 });
    updateNoiseStatusCopy();
    const heights = waveHeights[mode];
    noiseWaves.forEach((bar, i) => {
      bar.style.height = `${heights[i]}px`;
      bar.style.backgroundColor = mode === 0 ? '#6e6e73' : mode === 1 ? '#30d158' : '#0a84ff';
    });
  }

  noiseBtns.forEach((btn) => {
    btn.addEventListener('pointerdown', () => {
      setNoiseMode(Number(btn.dataset.mode));
    });
  });

  // --- Live Animated Hero App Preview (auto-cycles Mode Control + Zero-Delay Ear Pause, interruptible by user!) ---
  const heroModeThumb = document.getElementById('heroModeThumb');
  const heroModeBtns = Array.from(document.querySelectorAll('[data-hmode]'));
  const heroEventPill = document.getElementById('heroEventPill');
  const heroEventIcon = document.getElementById('heroEventIcon');
  const heroEventText = document.getElementById('heroEventText');
  const heroPreviewGlow = document.getElementById('heroPreviewGlow');
  const heroEarLeft = document.getElementById('heroEarLeft');
  const heroEarRight = document.getElementById('heroEarRight');

  let heroMode = 3;
  let heroStepIdx = 0;
  let heroAutoTimer = null;

  const heroThumbSpring = new Spring1D({
    value: heroMode * 100,
    dampingRatio: 1.0,
    response: 0.3,
    onUpdate: (pct) => {
      if (heroModeThumb) {
        heroModeThumb.style.transform = `translate3d(${pct}%, 0, 0)`;
      }
    }
  });
  heroThumbSpring.snap(heroMode * 100);

  function setHeroMode(mode, { pillOverride = null, leftOut = false } = {}) {
    heroMode = mode;
    heroModeBtns.forEach((btn, idx) => btn.classList.toggle('is-active', idx === mode));
    heroThumbSpring.animateTo(mode * 100, { dampingRatio: 1.0, response: 0.28 });

    if (heroEarLeft) {
      heroEarLeft.textContent = leftOut ? copy[currentLang].ear_out : copy[currentLang].ear_in;
      heroEarLeft.classList.toggle('is-out', leftOut);
    }
    if (heroEarRight) {
      heroEarRight.textContent = copy[currentLang].ear_in;
      heroEarRight.classList.remove('is-out');
    }

    const glowColors = [
      'rgba(110, 110, 115, 0.16)',
      'rgba(48, 209, 88, 0.22)',
      'rgba(90, 200, 250, 0.24)',
      'rgba(10, 132, 255, 0.26)'
    ];
    if (heroPreviewGlow) {
      heroPreviewGlow.style.background = `radial-gradient(ellipse at center, ${glowColors[mode]} 0%, rgba(0, 0, 0, 0) 72%)`;
    }

    if (heroEventPill && heroEventIcon && heroEventText) {
      heroEventPill.classList.remove('is-pause', 'is-green');
      if (pillOverride === 'pause') {
        heroEventPill.classList.add('is-pause');
        heroEventIcon.textContent = '⏸';
        heroEventText.textContent = copy[currentLang].hero_ev_pause;
      } else if (pillOverride === 'resume') {
        heroEventPill.classList.add('is-green');
        heroEventIcon.textContent = '▶';
        heroEventText.textContent = copy[currentLang].hero_ev_resume;
      } else {
        const modeIcons = ['🔇', '🌿', '✨', '🎧'];
        if (mode === 1) heroEventPill.classList.add('is-green');
        heroEventIcon.textContent = modeIcons[mode];
        heroEventText.textContent = copy[currentLang].hero_mode_pills[mode];
      }
    }
  }

  const heroScript = [
    { mode: 3, pillOverride: null, leftOut: false },
    { mode: 1, pillOverride: null, leftOut: false },
    { mode: 2, pillOverride: null, leftOut: false },
    { mode: 3, pillOverride: 'pause', leftOut: true },
    { mode: 3, pillOverride: 'resume', leftOut: false }
  ];

  function startHeroAutoCycle() {
    if (prefersReducedMotion || heroAutoTimer) return;
    heroAutoTimer = setInterval(() => {
      heroStepIdx = (heroStepIdx + 1) % heroScript.length;
      const step = heroScript[heroStepIdx];
      setHeroMode(step.mode, step);
    }, 2400);
  }

  heroModeBtns.forEach((btn) => {
    btn.addEventListener('pointerdown', () => {
      if (heroAutoTimer) {
        clearInterval(heroAutoTimer);
        heroAutoTimer = null;
      }
      setHeroMode(Number(btn.dataset.hmode));
    });
  });

  // --- Interactive Zero-Delay Auto Play/Pause Demo ---
  const demoPodLeft = document.getElementById('demoPodLeft');
  const demoPodRight = document.getElementById('demoPodRight');
  const demoPodLeftState = document.getElementById('demoPodLeftState');
  const demoPodRightState = document.getElementById('demoPodRightState');
  const earPlayBadge = document.getElementById('earPlayBadge');
  const earPlayerStatus = document.getElementById('earPlayerStatus');
  const earEq = document.getElementById('earEq');

  let leftPodIn = true;
  let rightPodIn = true;
  let earAutoStep = 0;
  let earAutoTimer = null;

  const earAutoScript = [
    { left: true, right: true },
    { left: false, right: true },
    { left: true, right: true },
    { left: true, right: false }
  ];

  function startEarAutoCycle() {
    if (prefersReducedMotion || earAutoTimer) return;
    earAutoTimer = setInterval(() => {
      earAutoStep = (earAutoStep + 1) % earAutoScript.length;
      leftPodIn = earAutoScript[earAutoStep].left;
      rightPodIn = earAutoScript[earAutoStep].right;
      renderEarDemo();
    }, 2400);
  }

  function stopEarAutoCycle() {
    if (earAutoTimer) {
      clearInterval(earAutoTimer);
      earAutoTimer = null;
    }
  }

  function renderEarDemo() {
    const isPlaying = leftPodIn && rightPodIn;
    if (demoPodLeft) {
      demoPodLeft.classList.toggle('is-in', leftPodIn);
      demoPodLeft.setAttribute('aria-pressed', String(leftPodIn));
    }
    if (demoPodRight) {
      demoPodRight.classList.toggle('is-in', rightPodIn);
      demoPodRight.setAttribute('aria-pressed', String(rightPodIn));
    }
    if (demoPodLeftState) {
      demoPodLeftState.textContent = leftPodIn ? copy[currentLang].ear_in : copy[currentLang].ear_out;
    }
    if (demoPodRightState) {
      demoPodRightState.textContent = rightPodIn ? copy[currentLang].ear_in : copy[currentLang].ear_out;
    }
    if (earPlayBadge) {
      earPlayBadge.textContent = isPlaying ? '▶' : '⏸';
      earPlayBadge.classList.toggle('is-paused', !isPlaying);
    }
    if (earPlayerStatus) {
      earPlayerStatus.textContent = isPlaying ? copy[currentLang].ear_playing : copy[currentLang].ear_paused;
    }
    if (earEq) {
      earEq.classList.toggle('is-playing', isPlaying);
    }
  }

  demoPodLeft?.addEventListener('pointerdown', () => {
    stopEarAutoCycle();
    leftPodIn = !leftPodIn;
    renderEarDemo();
  });

  demoPodRight?.addEventListener('pointerdown', () => {
    stopEarAutoCycle();
    rightPodIn = !rightPodIn;
    renderEarDemo();
  });

  // --- Interactive 3D Head Tracking Stage (Independent X & Y Springs — apple-design §3) ---
  const spatialStage = document.getElementById('spatialStage');
  const spatialRings = document.getElementById('spatialRings');
  const telYaw = document.getElementById('telYaw');
  const telPitch = document.getElementById('telPitch');
  const telRoll = document.getElementById('telRoll');

  let curYaw = 0;
  let curPitch = 0;

  function renderSpatial() {
    const roll = curYaw * 0.22;
    if (spatialRings) {
      spatialRings.style.transform =
        `perspective(420px) rotateY(${curYaw.toFixed(1)}deg) rotateX(${(-curPitch).toFixed(1)}deg) rotateZ(${roll.toFixed(1)}deg)`;
    }
    if (telYaw) telYaw.textContent = `${curYaw >= 0 ? '+' : ''}${curYaw.toFixed(1)}°`;
    if (telPitch) telPitch.textContent = `${curPitch >= 0 ? '+' : ''}${curPitch.toFixed(1)}°`;
    if (telRoll) telRoll.textContent = `${roll >= 0 ? '+' : ''}${roll.toFixed(1)}°`;
  }

  const yawSpring = new Spring1D({
    value: 0,
    dampingRatio: 0.85,
    response: 0.35,
    onUpdate: (v) => {
      curYaw = v;
      renderSpatial();
    }
  });

  const pitchSpring = new Spring1D({
    value: 0,
    dampingRatio: 0.85,
    response: 0.35,
    onUpdate: (v) => {
      curPitch = v;
      renderSpatial();
    }
  });

  if (spatialStage) {
    const updateTargetFromPointer = (e) => {
      const rect = spatialStage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;  // -1..1
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;  // -1..1
      yawSpring.animateTo(Math.max(-42, Math.min(42, nx * 42)));
      pitchSpring.animateTo(Math.max(-24, Math.min(24, ny * 24)));
    };
    spatialStage.addEventListener('pointermove', updateTargetFromPointer);
    spatialStage.addEventListener('pointerdown', (e) => {
      spatialStage.setPointerCapture(e.pointerId);
      updateTargetFromPointer(e);
    });
    spatialStage.addEventListener('pointerleave', () => {
      yawSpring.animateTo(0, { dampingRatio: 0.8, response: 0.4 });
      pitchSpring.animateTo(0, { dampingRatio: 0.8, response: 0.4 });
    });
    spatialStage.addEventListener('pointerup', () => {
      yawSpring.animateTo(0, { dampingRatio: 0.8, response: 0.4 });
      pitchSpring.animateTo(0, { dampingRatio: 0.8, response: 0.4 });
    });
  }

  // --- Draggable Apple Case-Open Sheet (1:1 Drag, Rubber-Banding, Velocity Handoff, Momentum Projection) ---
  const scrim = document.getElementById('sheetScrim');
  const sheet = document.getElementById('appleSheet');
  const openSheetBtn = document.getElementById('openSheetBtn');
  const proDemoBtn = document.getElementById('proDemoBtn');
  const closeSheetBtn = document.getElementById('closeSheetBtn');
  const sheetActionBtn = document.getElementById('sheetActionBtn');

  const CLOSED_Y = 620;
  let isSheetOpen = false;
  let isDragging = false;
  let dragStartY = 0;
  let dragBaseY = 0;
  let pointerSamples = [];

  const sheetSpring = new Spring1D({
    value: CLOSED_Y,
    dampingRatio: 0.84,
    response: 0.34,
    onUpdate: (y) => {
      if (sheet) {
        sheet.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      }
      if (scrim) {
        const progress = Math.max(0, Math.min(1, 1 - y / CLOSED_Y));
        scrim.style.opacity = progress.toFixed(3);
      }
    },
    onRest: () => {
      if (!isSheetOpen && scrim) {
        scrim.classList.remove('is-open');
        scrim.setAttribute('aria-hidden', 'true');
      }
    }
  });
  sheetSpring.snap(CLOSED_Y);

  function openSheet() {
    isSheetOpen = true;
    if (scrim) {
      scrim.classList.add('is-open');
      scrim.setAttribute('aria-hidden', 'false');
    }
    sheetSpring.animateTo(0, { dampingRatio: 0.86, response: 0.34 });
  }

  function closeSheet(releaseVelocity = 0) {
    isSheetOpen = false;
    sheetSpring.animateTo(CLOSED_Y, {
      velocity: releaseVelocity,
      dampingRatio: 1.0,
      response: 0.3
    });
  }

  openSheetBtn?.addEventListener('click', openSheet);
  proDemoBtn?.addEventListener('click', openSheet);
  closeSheetBtn?.addEventListener('click', () => closeSheet());
  sheetActionBtn?.addEventListener('click', () => {
    closeSheet();
    document.getElementById('pricing')?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  });

  scrim?.addEventListener('pointerdown', (e) => {
    if (e.target === scrim) closeSheet();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isSheetOpen) closeSheet();
  });

  sheet?.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    isDragging = true;
    sheet.setPointerCapture(e.pointerId);
    sheetSpring.stop(); // Interrupt mid-flight seamlessly!
    dragStartY = e.clientY;
    dragBaseY = sheetSpring.value;
    pointerSamples = [{ y: e.clientY, t: performance.now() }];
  });

  sheet?.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const rawY = dragBaseY + (e.clientY - dragStartY);
    // Rubber-banding when pulling upward past 0 (apple-design §9)
    const displayY = rawY < 0 ? rubberband(rawY, 320, 0.5) : rawY;
    sheetSpring.snap(displayY);

    const now = performance.now();
    pointerSamples.push({ y: e.clientY, t: now });
    while (pointerSamples.length > 5) pointerSamples.shift();
  });

  function finishDrag() {
    if (!isDragging) return;
    isDragging = false;
    let velocityPxPerSec = 0;
    if (pointerSamples.length >= 2) {
      const first = pointerSamples[0];
      const last = pointerSamples[pointerSamples.length - 1];
      const dt = (last.t - first.t) / 1000;
      if (dt > 0.004) {
        velocityPxPerSec = (last.y - first.y) / dt;
      }
    }

    // Momentum projection (apple-design §6)
    const projectedY = sheetSpring.value + project(velocityPxPerSec, 0.992);
    if (projectedY > 150) {
      closeSheet(Math.max(velocityPxPerSec, 0));
    } else {
      isSheetOpen = true;
      sheetSpring.animateTo(0, {
        velocity: velocityPxPerSec,
        dampingRatio: 0.82,
        response: 0.34
      });
    }
  }

  sheet?.addEventListener('pointerup', finishDrag);
  sheet?.addEventListener('pointercancel', finishDrag);

  // --- Pricing Toggle & PT / EN Instant Localization ---
  const copy = {
    pt: {
      nav_demo: 'Demo ao vivo',
      nav_features: 'Recursos',
      nav_pricing: 'Preços',
      nav_privacy: 'Privacidade',
      nav_cta: 'Baixar',
      hero_pill_badge: 'Tecnologia Exclusiva',
      hero_pill: 'AirPods Pro 2, AirPods 4 & Max no Android',
      hero_title: 'Seus AirPods.<br />Finalmente completos no Android.',
      hero_sub: 'Controle de Modo e bateria exata grátis para sempre. No Pro Vitalício, ganhe Play/Pause instantâneo sem delay ao tirar o fone, Áudio Espacial, Gestos de Cabeça no WhatsApp e popup ao abrir o estojo.',
      hero_cta_play: 'Em breve na Google Play',
      hero_cta_popup: 'Testar popup do estojo',
      hero_live_conn: 'Conectado',
      hero_live_badge: 'AO VIVO',
      ear_in: 'No ouvido',
      ear_out: 'Fora do ouvido',
      ear_charging: 'Carregando',
      hero_ev_pause: 'Pausado • 0ms',
      hero_ev_resume: 'Retomado • 0ms',
      hero_mode_pills: ['Modo Desativado', 'Transparência', 'Áudio Adaptativo', 'ANC Ativo'],
      nc_title_short: 'Controle de Modo',
      side_left: 'Esquerdo',
      side_right: 'Direito',
      side_case: 'Estojo',
      demo_eyebrow: 'Demo ao vivo',
      demo_title: 'Sinta a fluidez antes de instalar.',
      demo_lead: 'Toque nos modos ou simule tirar um fone do ouvido abaixo. Resposta instantânea em 0ms, sem atrasos e com física real.',
      tag_free: 'Grátis para sempre',
      nc_title: 'Controle de Modo Nativo',
      ear_demo_title: 'Play e Pause Automático Sem Delay',
      ear_demo_desc: 'Tirou um fone do ouvido? A música pausa no mesmo milissegundo. Colocou de volta? Retoma instantaneamente no Spotify, Deezer ou YouTube.',
      ear_playing: 'Tocando agora • 0ms',
      ear_paused: 'Pausado automaticamente • 0ms',
      ear_player_sub: 'Spotify • Deezer • YouTube Music',
      ear_demo_hint: 'Toque em um fone para simular tirar ou colocar no ouvido',
      nc_desc: 'Alterne instantaneamente entre Desativado, Transparência, Áudio Adaptativo e Cancelamento Ativo de Ruído com nossa tecnologia exclusiva de conexão nativa.',
      nc_off: 'Desativado',
      nc_transp: 'Transparência',
      nc_adapt: 'Adaptativo',
      nc_anc: 'ANC',
      nc_status: [
        'Controle de Ruído desativado para máxima economia de bateria.',
        'Modo Transparência deixando o som ambiente passar naturalmente.',
        'Áudio Adaptativo equilibrando ANC e Transparência conforme o ambiente.',
        'Cancelamento Ativo bloqueando ruído externo em tempo real.'
      ],
      spatial_title: 'Áudio Espacial & Head Tracking',
      spatial_desc: 'Leitura real dos sensores de movimento dos AirPods para ancorar o som no espaço em apps como Spotify, Deezer e YouTube — além de gestos de cabeça em chamadas.',
      spatial_hint: 'Mova ou arraste aqui',
      feat_eyebrow: 'Tudo em um só lugar',
      feat_title: 'Tecnologia exclusiva para seus AirPods.',
      feat_lead: 'Sem gambiarras, sem root e sem anúncios. Comunicação direta de baixíssima latência pensada para parecer nativa no Android.',
      bento_popup_t: 'Popup instantâneo ao abrir o estojo',
      bento_popup_d: 'Abra a tampa dos AirPods em qualquer tela do Android e veja o cartão flutuante com a bateria exata do lado esquerdo, direito e estojo — arraste para baixo para dispensar com física real.',
      bento_notif_t: 'Notificação interativa estilizada',
      bento_notif_d: 'Veja a bateria de cada fone e do estojo e troque entre Off, Transparência, Adaptativo e ANC em 1 toque direto pela barra de notificações — sem nem abrir o app.',
      bento_bat_t: 'Bateria 1% exata',
      bento_bat_d: 'Leitura precisa de cada fone e do estojo, com indicador de carregamento e detecção de qual lado está no ouvido.',
      bento_ear_t: 'Play e Pause instantâneo (Zero Delay)',
      bento_ear_d: 'Tirou o fone do ouvido? A música pausa no mesmo milissegundo, sem nenhum atraso. Colocou de volta? O som retoma na hora.',
      bento_gest_t: 'Gestos de Cabeça',
      bento_gest_d: 'Acene com a cabeça para atender ou balance para recusar chamadas no WhatsApp e no Telefone sem tocar no celular.',
      bento_conv_t: 'Áudio Inteligente',
      bento_conv_d: 'Detecção de Conversa, Volume Personalizado, ANC em 1 Fone, Buscar AirPods e Teste de Encaixe das Pontas.',
      bento_lang_t: 'Pronto para o mundo em 8 idiomas',
      bento_lang_d: 'Interface e notificações traduzidas nativamente para os maiores mercados de usuários Apple & Android.',
      price_eyebrow: 'Sem mensalidade',
      price_title: 'Essencial grátis. Pro vitalício em pagamento único.',
      price_lead: 'Sem assinaturas recorrentes. Pague uma única vez pela Google Play e desbloqueie todos os recursos Pro para sempre.',
      free_name: 'PodSync Grátis',
      free_period: 'Para sempre • Sem anúncios',
      free_f1: 'Bateria exata (Esquerdo, Direito e Estojo)',
      free_f2: 'Cancelamento Ativo de Ruído (ANC)',
      free_f3: 'Modo Transparência, Adaptativo e Desativado',
      free_f4: 'Notificação estilizada com controles rápidos e renomear AirPods',
      free_cta: 'Entrar no acesso antecipado',
      pro_name: 'PodSync Pro',
      pro_badge: 'Vitalício',
      pro_period: 'pagamento único • Sem mensalidade',
      pro_f1: 'Tudo do plano Grátis',
      pro_f2: 'Play e Pause instantâneo ao tirar ou colocar o fone (zero delay)',
      pro_f3: 'Áudio Espacial + Head Tracking em qualquer app',
      pro_f4: 'Gestos de Cabeça para chamadas (WhatsApp e Telefone)',
      pro_f5: 'Popup flutuante ao abrir o estojo sobre qualquer tela',
      pro_f6: 'Detecção de Conversa, ANC em 1 Fone, Buscar & Teste de Encaixe',
      pro_cta: 'Ver experiência Pro ao vivo',
      footer_disclaimer: 'Projeto independente. Apple e AirPods são marcas registradas da Apple Inc.',
      footer_terms: 'Termos',
      footer_support: 'Suporte',
      sheet_cta: 'Ajustes',
      prices: { free: 'R$ 0', pro: 'R$ 59,90' }
    },
    en: {
      nav_demo: 'Live Demo',
      nav_features: 'Features',
      nav_pricing: 'Pricing',
      nav_privacy: 'Privacy',
      nav_cta: 'Download',
      hero_pill_badge: 'Exclusive Tech',
      hero_pill: 'AirPods Pro 2, AirPods 4 & Max on Android',
      hero_title: 'Your AirPods.<br />Finally complete on Android.',
      hero_sub: 'Mode Control and exact battery free forever. With Lifetime Pro, unlock zero-delay instant Play/Pause on ear removal, Spatial Audio, Head Gestures for calls, and instant case-open popups.',
      hero_cta_play: 'Coming soon on Google Play',
      hero_cta_popup: 'Try case-open popup',
      hero_live_conn: 'Connected',
      hero_live_badge: 'LIVE',
      ear_in: 'In ear',
      ear_out: 'Out of ear',
      ear_charging: 'Charging',
      hero_ev_pause: 'Paused • 0ms',
      hero_ev_resume: 'Resumed • 0ms',
      hero_mode_pills: ['Mode Off', 'Transparency', 'Adaptive Audio', 'ANC Active'],
      nc_title_short: 'Mode Control',
      side_left: 'Left',
      side_right: 'Right',
      side_case: 'Case',
      demo_eyebrow: 'Live Demo',
      demo_title: 'Feel the fluidity before you install.',
      demo_lead: 'Switch listening modes or tap an earbud below to feel instant 0ms auto pause and resume.',
      tag_free: 'Free forever',
      nc_title: 'Native Mode Control',
      ear_demo_title: 'Zero-Delay Auto Play & Pause',
      ear_demo_desc: 'Remove an earbud and playback pauses in the same millisecond. Put it back in and music resumes instantly on Spotify, Deezer, or YouTube.',
      ear_playing: 'Playing now • 0ms',
      ear_paused: 'Auto-paused instantly • 0ms',
      ear_player_sub: 'Spotify • Deezer • YouTube Music',
      ear_demo_hint: 'Tap either earbud to simulate removing or wearing it',
      nc_desc: 'Switch instantly between Off, Transparency, Adaptive Audio, and Active Noise Cancellation with our exclusive native connection technology.',
      nc_off: 'Off',
      nc_transp: 'Transparency',
      nc_adapt: 'Adaptive',
      nc_anc: 'ANC',
      nc_status: [
        'Noise Control turned off for maximum battery life.',
        'Transparency Mode letting ambient sound pass naturally.',
        'Adaptive Audio dynamically blending ANC and Transparency.',
        'Active Noise Cancellation blocking outside noise in real time.'
      ],
      spatial_title: 'Spatial Audio & Head Tracking',
      spatial_desc: 'Real motion-sensor streaming from your AirPods to anchor sound in space across Spotify, Deezer, and YouTube — plus head gestures for calls.',
      spatial_hint: 'Move or drag here',
      feat_eyebrow: 'Everything in one place',
      feat_title: 'Exclusive technology for your AirPods.',
      feat_lead: 'No root, no hacks, and zero ads. Direct low-latency communication crafted to feel truly native on Android.',
      bento_popup_t: 'Instant case-open popup over any screen',
      bento_popup_d: 'Flip open your AirPods case from any Android app and see exact Left, Right, and Case battery — drag down to dismiss with real spring physics.',
      bento_notif_t: 'Styled interactive notification',
      bento_notif_d: 'See Left, Right, and Case battery bars and switch between Off, Transparency, Adaptive, and ANC with one tap right from your notification shade.',
      bento_bat_t: '1% Exact Battery',
      bento_bat_d: 'Accurate reading for each earbud and the charging case, including charging bolts and in-ear detection.',
      bento_ear_t: 'Zero-Delay Instant Play & Pause',
      bento_ear_d: 'Remove an earbud and your music pauses instantaneously with zero lag. Put it back in and playback resumes immediately.',
      bento_gest_t: 'Head Gestures',
      bento_gest_d: 'Nod to answer or shake to decline incoming WhatsApp and phone calls completely hands-free.',
      bento_conv_t: 'Smart Audio Suite',
      bento_conv_d: 'Conversation Awareness, Personalized Volume, One-Bud ANC, Find My chime, and Ear Tip Fit Test.',
      bento_lang_t: 'Localized in 8 languages',
      bento_lang_d: 'Native UI and notifications crafted for the largest Apple & Android markets worldwide.',
      price_eyebrow: 'No subscriptions',
      price_title: 'Essentials free. Lifetime Pro with one payment.',
      price_lead: 'Zero recurring fees. Pay once through Google Play and unlock every Pro feature forever.',
      free_name: 'PodSync Free',
      free_period: 'Forever • Zero ads',
      free_f1: 'Exact battery levels (Left, Right & Case)',
      free_f2: 'Active Noise Cancellation (ANC)',
      free_f3: 'Transparency, Adaptive Audio & Off modes',
      free_f4: 'Styled notification controls, in-ear status & rename AirPods',
      free_cta: 'Join early access',
      pro_name: 'PodSync Pro',
      pro_badge: 'Lifetime',
      pro_period: 'one-time payment • No subscription',
      pro_f1: 'Everything in Free',
      pro_f2: 'Zero-delay instant Play & Pause when removing or wearing an earbud',
      pro_f3: 'Spatial Audio & Head Tracking in any app',
      pro_f4: 'Head Gestures for WhatsApp & phone calls',
      pro_f5: 'Floating case-open popup over any screen',
      pro_f6: 'Conversation Awareness, One-Bud ANC, Find My & Fit Test',
      pro_cta: 'Preview Pro experience live',
      footer_disclaimer: 'Independent project. Apple and AirPods are registered trademarks of Apple Inc.',
      footer_terms: 'Terms',
      footer_support: 'Support',
      sheet_cta: 'Settings',
      prices: { free: '$0', pro: '$14.99' }
    }
  };

  let currentLang = 'pt';

  const freePriceEl = document.getElementById('freePrice');
  const proPriceEl = document.getElementById('proPrice');

  function updateNoiseStatusCopy() {
    if (noiseStatusText) {
      noiseStatusText.textContent = copy[currentLang].nc_status[activeNoiseMode];
    }
  }

  function updatePricingDisplay() {
    const p = copy[currentLang].prices;
    if (freePriceEl) freePriceEl.textContent = p.free;
    if (proPriceEl) proPriceEl.textContent = p.pro;
  }

  function applyLanguage(lang) {
    currentLang = lang;
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
    document.querySelectorAll('.lang-switch__btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.lang === lang);
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      const value = copy[lang][key];
      if (typeof value === 'string') {
        if (value.includes('<br')) {
          el.innerHTML = value;
        } else {
          el.textContent = value;
        }
      }
    });
    updateNoiseStatusCopy();
    updatePricingDisplay();
    renderEarDemo();
  }

  document.querySelectorAll('.lang-switch__btn').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.dataset.lang));
  });

  const yearEl = document.getElementById('yearNow');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  applyLanguage('pt');
  setHeroMode(3);
  startHeroAutoCycle();
  startEarAutoCycle();
})();

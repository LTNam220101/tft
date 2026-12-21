import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ALL_PING_IDS,
  DEFAULT_WEB_PING_CONFIG,
  DIRECTION_LABELS,
  PET_ACTIONS,
  PING_CATALOG,
  TACTICIAN_CATALOG,
  type PetAction,
  type PingType,
  type TriggerModifier,
  type WebPingConfig,
} from './types';
import { WebPetCompanion3D } from './pet3d';

const STORAGE_KEY = 'tflext-hextech-overlay-v1';

interface HextechOverlayContextValue {
  config: WebPingConfig;
  updateConfig: (patch: Partial<WebPingConfig>) => void;
  resetConfig: () => void;
  triggerPetAction: (action: PetAction) => void;
  spawnTestPing: (pingId: PingType) => void;
  isModalOpen: boolean;
  setIsModalOpen: (open: boolean) => void;
}

const HextechOverlayContext = createContext<HextechOverlayContextValue | null>(null);

export function useHextechOverlay() {
  const ctx = useContext(HextechOverlayContext);
  if (!ctx) {
    throw new Error('useHextechOverlay must be used within HextechOverlayProvider');
  }
  return ctx;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function createWedgePath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, endDeg);
  const p3 = polarToCartesian(cx, cy, innerR, endDeg);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function HeaderHextechButton() {
  const { config, updateConfig, setIsModalOpen } = useHextechOverlay();
  const activePet = useMemo(
    () => TACTICIAN_CATALOG.find((t) => t.id === config.petId) || TACTICIAN_CATALOG[0],
    [config.petId]
  );

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setIsModalOpen(true)}
        className="group relative flex items-center gap-2 rounded-lg border border-amber-400/30 bg-gradient-to-b from-[#132235] to-[#0a131f] px-3 py-1.5 text-xs font-bold text-amber-200 shadow-md transition-all hover:border-amber-400/70 hover:text-white hover:shadow-amber-500/10"
        title="Cấu hình Ping & Linh Thú 3D (Giữ Alt + Chuột trái để Ping, Alt + Chuột phải để di chuyển Linh Thú)"
      >
        <span
          className={`h-2 w-2 rounded-full transition-all ${
            config.enabled || config.petEnabled
              ? 'bg-teal-400 shadow-[0_0_8px_#2dd4bf]'
              : 'bg-gray-500'
          }`}
        />
        <span className="tracking-wide text-amber-300">Ping &amp; Linh Thú</span>
        <span className="hidden sm:inline-block rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-300 border border-teal-400/25">
          {activePet.nameVi}
        </span>
      </button>

      <button
        type="button"
        onClick={() =>
          updateConfig({
            enabled: !config.enabled,
            petEnabled: !config.enabled,
          })
        }
        className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold transition-all ${
          config.enabled || config.petEnabled
            ? 'border-teal-500/40 bg-teal-500/15 text-teal-300 hover:bg-teal-500/25'
            : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
        }`}
        title={config.enabled ? 'Tắt nhanh Ping & Linh Thú' : 'Bật nhanh Ping & Linh Thú'}
      >
        {config.enabled || config.petEnabled ? 'ON' : 'OFF'}
      </button>
    </div>
  );
}

export function HextechOverlayProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<WebPingConfig>(DEFAULT_WEB_PING_CONFIG);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'pets' | 'wheel' | 'settings'>('pets');
  const [editingSlot, setEditingSlot] = useState<number>(0);

  const configRef = useRef<WebPingConfig>(config);
  configRef.current = config;

  // Refs for DOM elements in the overlay stage
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wheelWrapperRef = useRef<HTMLDivElement | null>(null);
  const wheelSlotsRef = useRef<HTMLDivElement | null>(null);
  const wheelCenterRef = useRef<HTMLDivElement | null>(null);
  const wheelCenterImgRef = useRef<HTMLImageElement | null>(null);
  const wheelLabelRef = useRef<HTMLDivElement | null>(null);
  const cursorLineRef = useRef<SVGLineElement | null>(null);
  const innerCircleRef = useRef<SVGCircleElement | null>(null);
  const wedgesGroupRef = useRef<SVGGElement | null>(null);

  const petWidgetRef = useRef<HTMLDivElement | null>(null);
  const petCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const petRef = useRef<WebPetCompanion3D | null>(null);

  // Audio cache
  const audioPoolRef = useRef<Map<string, HTMLAudioElement[]>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Load saved config from localStorage on client mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<WebPingConfig>;
        setConfig((prev) => ({
          ...prev,
          ...parsed,
          wheelSlots:
            Array.isArray(parsed.wheelSlots) && parsed.wheelSlots.length === 8
              ? parsed.wheelSlots
              : prev.wheelSlots,
        }));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const updateConfig = useCallback((patch: Partial<WebPingConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(DEFAULT_WEB_PING_CONFIG);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_WEB_PING_CONFIG));
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Sound helpers
  const playTickSound = useCallback(() => {
    const cfg = configRef.current;
    if (cfg.muted || !cfg.tickSound || cfg.volume <= 0) return;
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(1180, now + 0.032);

      const peak = (cfg.volume / 100) * 0.14;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    } catch {
      // Ignore audio errors
    }
  }, []);

  const playPingSound = useCallback((soundFile: string) => {
    const cfg = configRef.current;
    if (cfg.muted || cfg.volume <= 0) return;
    const url = `/lolping/sounds/${soundFile}`;
    let pool = audioPoolRef.current.get(url);
    if (!pool) {
      pool = [];
      audioPoolRef.current.set(url, pool);
    }
    let audio = pool.find((a) => a.paused || a.ended);
    if (!audio) {
      audio = new Audio(url);
      pool.push(audio);
    }
    audio.volume = Math.max(0, Math.min(1, cfg.volume / 100));
    audio.currentTime = 0;
    audio.play().catch(() => {});
  }, []);

  // Spawn TFT Move Indicator & command 3D Tactician
  const spawnTftMoveOrder = useCallback((x: number, y: number) => {
    const stage = stageRef.current;
    const cfg = configRef.current;
    if (!stage || !cfg.petEnabled) return;

    const fx = document.createElement('div');
    fx.className = 'hx-tft-move-fx';
    fx.style.left = `${x}px`;
    fx.style.top = `${y}px`;

    const ring = document.createElement('div');
    ring.className = 'hx-tft-move-ring';

    const arrow = document.createElement('div');
    arrow.className = 'hx-tft-move-arrow';

    fx.append(ring, arrow);
    stage.appendChild(fx);

    if (petRef.current) {
      petRef.current.moveTo(x, y, 'idle');
    }

    window.setTimeout(() => {
      fx.remove();
    }, 600);
  }, []);

  // Spawn Ping VFX + Audio + notify Tactician
  const spawnPingEffect = useCallback(
    (pingId: PingType, x: number, y: number) => {
      const stage = stageRef.current;
      if (!stage) return;

      const cfg = configRef.current;
      const def = PING_CATALOG[pingId] || PING_CATALOG.generic;
      const durationSec = Math.max(1.2, Math.min(6, cfg.pingDuration || 3.0));
      const sizePx = Math.max(64, Math.min(240, cfg.pingSize || 115));

      const fx = document.createElement('div');
      fx.className = `hx-ping-fx ${def.fxStyle ? `fx-${def.fxStyle}` : ''}`;
      fx.style.left = `${x}px`;
      fx.style.top = `${y}px`;
      fx.style.setProperty('--ping-size', `${sizePx}px`);
      fx.style.setProperty('--ping-duration', `${durationSec}s`);
      fx.style.setProperty('--ping-color', def.color);
      fx.style.setProperty('--ping-glow', def.glow);

      const aura = document.createElement('div');
      aura.className = 'hx-ping-ground-aura';

      const ring1 = document.createElement('div');
      ring1.className = 'hx-ping-ring r1';

      const ring2 = document.createElement('div');
      ring2.className = 'hx-ping-ring r2';

      const beam = document.createElement('div');
      beam.className = 'hx-ping-beam';

      // const sparks = document.createElement('img');
      // sparks.className = 'hx-ping-sparks';
      // sparks.src = '/lolping/textures/sparks.png';
      // sparks.alt = '';

      fx.append(aura, ring1, ring2, beam);

      if (def.fxStyle === 'allin' && def.fxSecondaryIcon) {
        const crossWrap = document.createElement('div');
        crossWrap.className = 'hx-ping-allin-cross';

        const bladeL = document.createElement('img');
        bladeL.className = 'hx-ping-allin-blade blade-left';
        bladeL.src = `/lolping/textures/${def.fxSecondaryIcon}`;
        bladeL.alt = '';

        const bladeR = document.createElement('img');
        bladeR.className = 'hx-ping-allin-blade blade-right';
        bladeR.src = `/lolping/textures/${def.fxSecondaryIcon}`;
        bladeR.alt = '';

        crossWrap.append(bladeL, bladeR);
        fx.appendChild(crossWrap);
      }

      const iconWrap = document.createElement('div');
      iconWrap.className = 'hx-ping-icon-wrap';

      const icon = document.createElement('img');
      icon.className = 'hx-ping-icon';
      icon.src = `/lolping/textures/${def.fxIcon}`;
      icon.alt = def.nameEn;

      iconWrap.appendChild(icon);
      fx.appendChild(iconWrap);

      if (def.fxStyle === 'omw') {
        const arrowWrap = document.createElement('div');
        arrowWrap.className = 'hx-ping-omw-arrow';
        arrowWrap.innerHTML = `
          <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M32 58L10 30H23V6H41V30H54L32 58Z" fill="#E2F6FF" stroke="#20B6FF" stroke-width="3" stroke-linejoin="round"/>
          </svg>
        `;
        fx.appendChild(arrowWrap);
      }

      stage.appendChild(fx);
      playPingSound(def.sound);

      if (cfg.petEnabled && petRef.current) {
        petRef.current.onPingSpawn(x, y, cfg.petFollowPing);
      }

      window.setTimeout(() => {
        fx.remove();
      }, durationSec * 1000 + 250);
    },
    [playPingSound]
  );

  // Initialize 3D Tactician companion on client mount
  useEffect(() => {
    if (!petWidgetRef.current || !petCanvasRef.current) return;

    const companion = new WebPetCompanion3D({
      container: petWidgetRef.current,
      canvas: petCanvasRef.current,
    });
    petRef.current = companion;

    return () => {
      companion.dispose();
      petRef.current = null;
    };
  }, []);

  // Sync config changes to 3D Tactician
  useEffect(() => {
    const companion = petRef.current;
    if (!companion) return;

    companion.setVisible(config.petEnabled);
    companion.setScale(config.petScale);
    companion.setRoam(config.petRoam);
    companion.setSoundParams(config.volume / 100, config.muted);
    if (config.petEnabled) {
      void companion.loadTactician(config.petId);
    }
  }, [
    config.petEnabled,
    config.petScale,
    config.petRoam,
    config.volume,
    config.muted,
    config.petId,
  ]);

  // Rebuild 8-direction Ping Wheel SVG & slots when config changes
  const wedgeElsRef = useRef<SVGPathElement[]>([]);
  const slotElsRef = useRef<HTMLDivElement[]>([]);

  useEffect(() => {
    const wedgesGroup = wedgesGroupRef.current;
    const wheelSlots = wheelSlotsRef.current;
    const wheelWrapper = wheelWrapperRef.current;
    const wheelCenterImg = wheelCenterImgRef.current;
    if (!wedgesGroup || !wheelSlots || !wheelWrapper || !wheelCenterImg) return;

    wheelWrapper.style.setProperty('--wheel-size', `${config.wheelSize}px`);

    wedgesGroup.innerHTML = '';
    wheelSlots.innerHTML = '';
    wedgeElsRef.current = [];
    slotElsRef.current = [];

    const cx = 200;
    const cy = 200;
    const innerR = 40;
    const outerR = 148;
    const iconRadiusPct = 29.5;

    for (let i = 0; i < 8; i++) {
      const centerAngle = -90 + i * 45;
      const startDeg = centerAngle - 22.5;
      const endDeg = centerAngle + 22.5;

      const pingId = config.wheelSlots[i] || 'generic';
      const def = PING_CATALOG[pingId] || PING_CATALOG.generic;

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', createWedgePath(cx, cy, innerR, outerR, startDeg, endDeg));
      path.setAttribute('class', 'hx-wheel-wedge');
      path.style.setProperty('--wedge-glow', def.glow);
      wedgesGroup.appendChild(path);
      wedgeElsRef.current.push(path);

      const rad = (centerAngle * Math.PI) / 180;
      const slot = document.createElement('div');
      slot.className = 'hx-wheel-slot';
      slot.style.left = `${50 + Math.cos(rad) * iconRadiusPct}%`;
      slot.style.top = `${50 + Math.sin(rad) * iconRadiusPct}%`;
      slot.style.setProperty('--slot-color', def.color);

      const img = document.createElement('img');
      img.src = `/lolping/textures/${def.wheelIcon}`;
      img.alt = def.nameEn;
      slot.appendChild(img);

      wheelSlots.appendChild(slot);
      slotElsRef.current.push(slot);
    }

    const centerDef = PING_CATALOG[config.centerPing] || PING_CATALOG.generic;
    wheelCenterImg.src = `/lolping/textures/${centerDef.wheelIcon}`;
  }, [config.wheelSize, config.wheelSlots, config.centerPing]);

  // Global Mouse & Keyboard Gesture Listeners
  useEffect(() => {
    let gestureActive = false;
    let wheelOpened = false;
    let originX = 0;
    let originY = 0;
    let currentX = 0;
    let currentY = 0;
    let selectedSlot: number = -1; // -1 = center

    const isTriggerPressed = (e: MouseEvent | KeyboardEvent, mod: TriggerModifier) => {
      if (mod === 'alt') return e.altKey;
      if (mod === 'ctrl') return e.ctrlKey || e.metaKey;
      if (mod === 'shift') return e.shiftKey;
      return e.altKey;
    };

    const isInteractiveInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target.isContentEditable
      );
    };

    const updateSelectionVisuals = () => {
      const cfg = configRef.current;
      const wedges = wedgeElsRef.current;
      const slots = slotElsRef.current;
      const innerCircle = innerCircleRef.current;
      const wheelCenter = wheelCenterRef.current;
      const wheelLabel = wheelLabelRef.current;

      for (let i = 0; i < wedges.length; i++) {
        const active = selectedSlot === i;
        wedges[i].classList.toggle('selected', active);
        slots[i]?.classList.toggle('selected', active);
      }

      const isCenter = selectedSlot === -1;
      innerCircle?.classList.toggle('center-selected', isCenter);
      wheelCenter?.classList.toggle('selected', isCenter);

      if (wheelLabel) {
        const pingId =
          selectedSlot >= 0 && selectedSlot < 8
            ? cfg.wheelSlots[selectedSlot]
            : cfg.centerPing;
        const def = PING_CATALOG[pingId] || PING_CATALOG.generic;
        wheelLabel.textContent = cfg.lang === 'vi' ? def.nameVi : def.nameEn;
        wheelLabel.style.borderColor = def.color;
      }
    };

    const openWheelAt = (x: number, y: number) => {
      const wheelWrapper = wheelWrapperRef.current;
      const cursorLine = cursorLineRef.current;
      if (!wheelWrapper || !cursorLine) return;

      wheelOpened = true;
      selectedSlot = -1;
      wheelWrapper.style.left = `${x}px`;
      wheelWrapper.style.top = `${y}px`;
      wheelWrapper.classList.add('active');
      cursorLine.classList.remove('visible');
      updateSelectionVisuals();
    };

    const closeWheel = () => {
      wheelOpened = false;
      selectedSlot = -1;
      wheelWrapperRef.current?.classList.remove('active');
      cursorLineRef.current?.classList.remove('visible');
    };

    const handleMouseDown = (e: MouseEvent) => {
      const cfg = configRef.current;
      if (isInteractiveInput(e.target)) return;

      if (!isTriggerPressed(e, cfg.triggerKey)) return;

      // Trigger + Right-Click -> Move 3D Tactician
      if (e.button === 2 && cfg.petEnabled) {
        e.preventDefault();
        e.stopPropagation();
        spawnTftMoveOrder(e.clientX, e.clientY);
        return;
      }

      // Trigger + Left-Click -> Start Ping Wheel Gesture
      if (e.button === 0 && cfg.enabled) {
        e.preventDefault();
        e.stopPropagation();
        gestureActive = true;
        wheelOpened = false;
        originX = e.clientX;
        originY = e.clientY;
        currentX = e.clientX;
        currentY = e.clientY;
        selectedSlot = -1;
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      const cfg = configRef.current;
      if (cfg.petEnabled && isTriggerPressed(e, cfg.triggerKey)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!gestureActive) return;

      const cfg = configRef.current;
      currentX = e.clientX;
      currentY = e.clientY;

      const dx = currentX - originX;
      const dy = currentY - originY;
      const dist = Math.hypot(dx, dy);

      if (!wheelOpened && dist >= cfg.dragThreshold) {
        openWheelAt(originX, originY);
      }

      if (!wheelOpened) return;

      const scaleFactor = 400 / cfg.wheelSize;
      const svgDx = dx * scaleFactor;
      const svgDy = dy * scaleFactor;
      const maxLineR = 136;
      const svgDist = Math.hypot(svgDx, svgDy);
      const clampedR = Math.min(svgDist, maxLineR);
      const rad = Math.atan2(dy, dx);

      const cursorLine = cursorLineRef.current;
      if (cursorLine) {
        cursorLine.setAttribute('x2', (200 + Math.cos(rad) * clampedR).toFixed(1));
        cursorLine.setAttribute('y2', (200 + Math.sin(rad) * clampedR).toFixed(1));
      }

      const innerDeadzone = Math.max(22, cfg.wheelSize * 0.09);
      let nextSlot = -1;

      if (dist >= innerDeadzone) {
        cursorLine?.classList.add('visible');
        const deg = (rad * 180) / Math.PI;
        const normalized = (deg + 90 + 360) % 360;
        nextSlot = Math.floor((normalized + 22.5) / 45) % 8;
      } else {
        cursorLine?.classList.remove('visible');
        nextSlot = -1;
      }

      if (nextSlot !== selectedSlot) {
        selectedSlot = nextSlot;
        updateSelectionVisuals();
        if (selectedSlot >= 0) {
          playTickSound();
        }
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!gestureActive || e.button !== 0) return;
      gestureActive = false;

      const cfg = configRef.current;
      if (wheelOpened) {
        const chosenPing =
          selectedSlot >= 0 && selectedSlot < 8
            ? cfg.wheelSlots[selectedSlot]
            : cfg.centerPing;
        closeWheel();
        spawnPingEffect(chosenPing, originX, originY);
      } else if (cfg.clickPing) {
        spawnPingEffect(cfg.centerPing, originX, originY);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isInteractiveInput(e.target)) return;

      if (e.key === 'Escape' && gestureActive) {
        gestureActive = false;
        closeWheel();
        return;
      }

      const cfg = configRef.current;
      if (cfg.petEnabled && cfg.petHotkeys && (e.ctrlKey || e.metaKey) && !e.altKey) {
        const map: Record<string, PetAction> = {
          '1': 'joke',
          '2': 'taunt',
          '3': 'dance',
          '4': 'laugh',
        };
        const act = map[e.key];
        if (act && petRef.current) {
          e.preventDefault();
          petRef.current.playAction(act);
        }
      }
    };

    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('mousemove', handleMouseMove, true);
    window.addEventListener('mouseup', handleMouseUp, true);
    window.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('mousemove', handleMouseMove, true);
      window.removeEventListener('mouseup', handleMouseUp, true);
      window.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [playTickSound, spawnPingEffect, spawnTftMoveOrder]);

  const triggerPetAction = useCallback(
    (action: PetAction) => {
      if (!configRef.current.petEnabled) {
        updateConfig({ petEnabled: true });
      }
      if (!petRef.current) return;
      if (action === 'run') {
        const rx = 140 + Math.random() * Math.max(240, window.innerWidth - 280);
        const ry = 140 + Math.random() * Math.max(240, window.innerHeight - 280);
        petRef.current.moveTo(rx, ry, 'celebrate');
      } else {
        petRef.current.playAction(action);
      }
    },
    [updateConfig]
  );

  const spawnTestPing = useCallback(
    (pingId: PingType) => {
      const cx = Math.round(window.innerWidth * (0.35 + Math.random() * 0.3));
      const cy = Math.round(window.innerHeight * (0.35 + Math.random() * 0.3));
      spawnPingEffect(pingId, cx, cy);
    },
    [spawnPingEffect]
  );

  const assignPingToEditingSlot = useCallback(
    (pingId: PingType) => {
      const nextSlots = [...config.wheelSlots];
      nextSlots[editingSlot] = pingId;
      updateConfig({ wheelSlots: nextSlots });
    },
    [config.wheelSlots, editingSlot, updateConfig]
  );

  const ctxValue = useMemo<HextechOverlayContextValue>(
    () => ({
      config,
      updateConfig,
      resetConfig,
      triggerPetAction,
      spawnTestPing,
      isModalOpen,
      setIsModalOpen,
    }),
    [config, updateConfig, resetConfig, triggerPetAction, spawnTestPing, isModalOpen]
  );

  const activePet = useMemo(
    () => TACTICIAN_CATALOG.find((t) => t.id === config.petId) || TACTICIAN_CATALOG[0],
    [config.petId]
  );

  return (
    <HextechOverlayContext.Provider value={ctxValue}>
      {children}

      {/* Fixed Overlay Stage for Ping VFX, 8-Direction Wheel & 3D Tactician */}
      <div className="hx-overlay-stage" ref={stageRef}>
        {/* 3D TFT Tactician Companion (Expanded 2.8x padded frame, no labels) */}
        <div className="hx-pet-widget" ref={petWidgetRef}>
          <div className="hx-pet-ground-ring" />
          <canvas className="hx-pet-canvas" ref={petCanvasRef} width={300} height={300} />
        </div>

        {/* 8-Direction Radial Ping Wheel */}
        <div className="hx-ping-wheel-wrapper" ref={wheelWrapperRef}>
          <div className="hx-wheel-backdrop" />
          <svg
            className="hx-wheel-svg-layer"
            viewBox="0 0 400 400"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle className="hx-wheel-ring-outer" cx="200" cy="200" r="150" />
            <g ref={wedgesGroupRef} />
            <circle
              className="hx-wheel-ring-inner"
              ref={innerCircleRef}
              cx="200"
              cy="200"
              r="38"
            />
            <line
              className="hx-wheel-cursor-line"
              ref={cursorLineRef}
              x1="200"
              y1="200"
              x2="200"
              y2="200"
            />
          </svg>
          <div className="hx-wheel-slots" ref={wheelSlotsRef} />
          <div className="hx-wheel-center" ref={wheelCenterRef}>
            <img ref={wheelCenterImgRef} src="/lolping/textures/pingwheel_basicpingrender.png" alt="" />
          </div>
          <div className="hx-wheel-label-badge" ref={wheelLabelRef}>
            Ping
          </div>
        </div>
      </div>

      {/* Hextech Settings & Customization Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
        >
          <div className="relative flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-400/40 bg-[#08111d] text-gray-100 shadow-[0_20px_70px_rgba(0,0,0,0.9)]">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-amber-400/20 bg-gradient-to-r from-[#0d1c2e] via-[#11243a] to-[#0d1c2e] px-6 py-4">
              <div>
                <h2 className="text-lg font-extrabold tracking-wider text-amber-300 uppercase">
                  Hextech Ping &amp; Linh Thú 3D ĐTCL
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Giữ <kbd className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300 font-bold uppercase">{config.triggerKey}</kbd> + <b>Chuột Trái &amp; Kéo</b> để mở bánh xe Ping 8 hướng • Giữ <kbd className="rounded bg-teal-500/20 px-1.5 py-0.5 text-teal-300 font-bold uppercase">{config.triggerKey}</kbd> + <b>Chuột Phải</b> để điều khiển Linh Thú chạy tới
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-gray-300 hover:border-amber-400/50 hover:text-white"
              >
                Đóng ✕
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center justify-between border-b border-white/10 bg-[#060d17] px-6 py-2.5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('pets')}
                  className={`rounded-lg px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all ${
                    activeTab === 'pets'
                      ? 'bg-amber-500 text-black shadow-sm'
                      : 'bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  🐣 Linh Thú 3D (12)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('wheel')}
                  className={`rounded-lg px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all ${
                    activeTab === 'wheel'
                      ? 'bg-amber-500 text-black shadow-sm'
                      : 'bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  🎯 Bánh Xe Ping (12)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className={`rounded-lg px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all ${
                    activeTab === 'settings'
                      ? 'bg-amber-500 text-black shadow-sm'
                      : 'bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  ⚙️ Cài Đặt &amp; Âm Thanh
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => updateConfig({ enabled: e.target.checked })}
                    className="accent-teal-400"
                  />
                  <span className="text-gray-300 font-semibold">Bật Ping</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.petEnabled}
                    onChange={(e) => updateConfig({ petEnabled: e.target.checked })}
                    className="accent-amber-400"
                  />
                  <span className="text-gray-300 font-semibold">Bật Linh Thú</span>
                </label>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {activeTab === 'pets' && (
                <>
                  {/* Action Theater Bar */}
                  <div className="rounded-xl border border-teal-500/30 bg-[#0b1929]/90 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <h3 className="text-sm font-bold text-teal-300 uppercase tracking-wider">
                          Biểu Cảm &amp; Hành Động — {activePet.nameVi} ({activePet.nameEn})
                        </h3>
                        <p className="text-xs text-gray-400">
                          Bấm trực tiếp để Linh Thú biểu diễn ngay trên trang web hoặc dùng phím tắt <kbd className="text-amber-300">Ctrl+1..4</kbd>
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                      {PET_ACTIONS.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => triggerPetAction(act.id)}
                          className="flex flex-col items-center justify-center rounded-lg border border-white/10 bg-[#0f2238] p-2.5 text-center transition-all hover:border-amber-400/60 hover:bg-[#16304d] active:scale-95"
                        >
                          <span className="text-xl">{act.icon}</span>
                          <span className="mt-1 text-xs font-bold text-amber-200">
                            {act.nameVi}
                          </span>
                          {act.hotkey && (
                            <span className="mt-0.5 rounded bg-black/40 px-1.5 py-0.2 text-[10px] text-teal-300">
                              {act.hotkey}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 12 Tacticians Grid */}
                  <div>
                    <h3 className="text-sm font-bold text-amber-300 uppercase tracking-wider mb-3">
                      Chọn Linh Thú Đồng Hành (12 Mô Hình 3D ĐTCL)
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {TACTICIAN_CATALOG.map((pet) => {
                        const selected = pet.id === config.petId;
                        return (
                          <button
                            key={pet.id}
                            type="button"
                            onClick={() => updateConfig({ petId: pet.id, petEnabled: true })}
                            className={`flex flex-col items-start justify-between rounded-xl border p-3.5 text-left transition-all ${
                              selected
                                ? 'border-amber-400 bg-gradient-to-br from-amber-500/20 to-teal-500/10 shadow-[0_0_20px_rgba(245,158,11,0.2)]'
                                : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span
                                className="rounded px-2 py-0.5 text-[10px] font-bold uppercase"
                                style={{
                                  backgroundColor: `${pet.accent}22`,
                                  color: pet.accent,
                                  border: `1px solid ${pet.accent}55`,
                                }}
                              >
                                {pet.category === 'chibi' ? 'Tướng Tí Nị' : 'Linh Thú'}
                              </span>
                              {selected && (
                                <span className="text-xs font-extrabold text-amber-400">
                                  ✓ ĐANG CHỌN
                                </span>
                              )}
                            </div>
                            <div className="mt-3">
                              <div className="text-sm font-extrabold text-white">
                                {pet.nameVi}
                              </div>
                              <div className="text-xs text-gray-400">{pet.nameEn}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pet Quick Settings */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <div>
                      <div className="flex justify-between text-xs font-bold mb-1.5">
                        <span className="text-gray-300">Kích thước Linh Thú</span>
                        <span className="text-amber-300">{config.petScale}px</span>
                      </div>
                      <input
                        type="range"
                        min={75}
                        max={175}
                        step={5}
                        value={config.petScale}
                        onChange={(e) => updateConfig({ petScale: Number(e.target.value) })}
                        className="w-full accent-amber-400"
                      />
                    </div>

                    <label className="flex items-center justify-between rounded-lg border border-white/10 bg-black/25 px-3.5 py-2.5 cursor-pointer">
                      <div>
                        <div className="text-xs font-bold text-gray-200">Chạy theo Ping</div>
                        <div className="text-[11px] text-gray-400">Linh thú chạy tới chỗ bạn Ping</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={config.petFollowPing}
                        onChange={(e) => updateConfig({ petFollowPing: e.target.checked })}
                        className="h-4 w-4 accent-teal-400"
                      />
                    </label>

                    <label className="flex items-center justify-between rounded-lg border border-white/10 bg-black/25 px-3.5 py-2.5 cursor-pointer">
                      <div>
                        <div className="text-xs font-bold text-gray-200">Tự động đi dạo</div>
                        <div className="text-[11px] text-gray-400">Tự chạy quanh màn hình khi rảnh</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={config.petRoam}
                        onChange={(e) => updateConfig({ petRoam: e.target.checked })}
                        className="h-4 w-4 accent-teal-400"
                      />
                    </label>
                  </div>
                </>
              )}

              {activeTab === 'wheel' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                  {/* Left: 8-Slot Wheel Editor */}
                  <div className="md:col-span-5 flex flex-col items-center rounded-xl border border-amber-400/25 bg-[#0b1828] p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 mb-1">
                      Bánh Xe 8 Hướng
                    </h3>
                    <p className="text-[11px] text-gray-400 mb-3 text-center">
                      Bấm chọn 1 ô hướng bên dưới rồi chọn loại Ping ở danh sách bên phải
                    </p>
                    <div className="grid grid-cols-2 gap-2 w-full">
                      {config.wheelSlots.map((pingId, idx) => {
                        const def = PING_CATALOG[pingId] || PING_CATALOG.generic;
                        const active = editingSlot === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setEditingSlot(idx)}
                            className={`flex items-center gap-2.5 rounded-lg border p-2 text-left transition-all ${
                              active
                                ? 'border-amber-400 bg-amber-500/20'
                                : 'border-white/10 bg-black/30 hover:border-white/25'
                            }`}
                          >
                            <img
                              src={`/lolping/textures/${def.wheelIcon}`}
                              alt={def.nameVi}
                              className="h-8 w-8 object-contain shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold text-amber-300/90">
                                {DIRECTION_LABELS.vi[idx]}
                              </div>
                              <div className="truncate text-xs font-bold text-white">
                                {def.nameVi}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: All 12 League Pings */}
                  <div className="md:col-span-7 space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-teal-300">
                      Kho 12 Loại Ping Liên Minh — Gán vào ô ({DIRECTION_LABELS.vi[editingSlot]})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {ALL_PING_IDS.map((pid) => {
                        const def = PING_CATALOG[pid];
                        const isAssigned = config.wheelSlots[editingSlot] === pid;
                        return (
                          <div
                            key={pid}
                            className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                              isAssigned
                                ? 'border-teal-400 bg-teal-500/15'
                                : 'border-white/10 bg-white/[0.03]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => assignPingToEditingSlot(pid)}
                              className="flex flex-1 items-center gap-2.5 text-left min-w-0"
                            >
                              <img
                                src={`/lolping/textures/${def.wheelIcon}`}
                                alt={def.nameVi}
                                className="h-9 w-9 object-contain shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold text-white">
                                  {def.nameVi}
                                </div>
                                <div className="truncate text-[11px] text-gray-400">
                                  {def.descVi}
                                </div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => spawnTestPing(pid)}
                              className="ml-2 shrink-0 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/30"
                            >
                              Thử Ping
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'settings' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <h3 className="text-sm font-bold text-amber-300 uppercase">
                      Phím Kích Hoạt &amp; Thao Tác
                    </h3>

                    <div>
                      <label className="block text-xs font-bold text-gray-300 mb-2">
                        Phím giữ để mở Ping Wheel &amp; Điều khiển Linh Thú
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['alt', 'ctrl', 'shift'] as TriggerModifier[]).map((mod) => (
                          <button
                            key={mod}
                            type="button"
                            onClick={() => updateConfig({ triggerKey: mod })}
                            className={`rounded-lg border py-2 text-xs font-extrabold uppercase transition-all ${
                              config.triggerKey === mod
                                ? 'border-amber-400 bg-amber-500 text-black'
                                : 'border-white/15 bg-black/30 text-gray-300 hover:border-white/30'
                            }`}
                          >
                            {mod.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs font-bold mb-1">
                        <span className="text-gray-300">Kích thước Bánh Xe Ping</span>
                        <span className="text-amber-300">{config.wheelSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={280}
                        max={480}
                        step={10}
                        value={config.wheelSize}
                        onChange={(e) => updateConfig({ wheelSize: Number(e.target.value) })}
                        className="w-full accent-amber-400"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs font-bold mb-1">
                        <span className="text-gray-300">Kích thước Hiệu Ứng Ping</span>
                        <span className="text-amber-300">{config.pingSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={75}
                        max={190}
                        step={5}
                        value={config.pingSize}
                        onChange={(e) => updateConfig({ pingSize: Number(e.target.value) })}
                        className="w-full accent-amber-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <h3 className="text-sm font-bold text-teal-300 uppercase">
                      Âm Thanh &amp; Khôi Phục
                    </h3>

                    <div>
                      <div className="flex justify-between text-xs font-bold mb-1">
                        <span className="text-gray-300">Âm lượng hiệu ứng Ping</span>
                        <span className="text-teal-300">{config.volume}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={config.volume}
                        onChange={(e) => updateConfig({ volume: Number(e.target.value) })}
                        className="w-full accent-teal-400"
                      />
                    </div>

                    <label className="flex items-center justify-between rounded-lg border border-white/10 bg-black/25 px-3.5 py-2.5 cursor-pointer">
                      <span className="text-xs font-bold text-gray-200">Tắt toàn bộ âm thanh (Mute)</span>
                      <input
                        type="checkbox"
                        checked={config.muted}
                        onChange={(e) => updateConfig({ muted: e.target.checked })}
                        className="h-4 w-4 accent-teal-400"
                      />
                    </label>

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={resetConfig}
                        className="w-full rounded-lg border border-red-500/40 bg-red-500/15 py-2 text-xs font-bold text-red-300 hover:bg-red-500/25"
                      >
                        Khôi Phục Cài Đặt Mặc Định
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </HextechOverlayContext.Provider>
  );
}

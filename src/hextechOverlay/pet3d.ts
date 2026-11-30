import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PetAction } from './types';
import { TACTICIAN_CATALOG } from './types';

export interface PetCompanionOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
}

const ACTION_SOUND_FREQ: Record<PetAction, number[]> = {
  idle: [520, 640],
  run: [440, 580],
  joke: [587, 740, 880],
  taunt: [330, 293, 440],
  dance: [523, 659, 784, 1046],
  laugh: [660, 880, 660, 990],
  celebrate: [523, 659, 784, 987, 1174],
};

export class WebPetCompanion3D {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private loader: GLTFLoader;
  private clock = new THREE.Clock();

  private modelGroup = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private activeClipAction: THREE.AnimationAction | null = null;
  private currentActionName: PetAction = 'idle';

  private currentPetId = '';
  private loadingToken = 0;

  // Screen position & movement
  private posX = 150;
  private posY = 500;
  private targetX: number | null = null;
  private targetY: number | null = null;
  private moveSpeed = 300; // px per second
  private targetYaw = 0;
  private currentYaw = 0;
  private onArriveAction: PetAction | null = null;

  // Roaming timer
  private roamEnabled = false;
  private roamTimer = 0;

  // Revert timer for non-looping or timed actions
  private actionRevertTimeout: number | null = null;
  private rafId: number | null = null;
  private disposed = false;

  // Audio feedback
  private audioCtx: AudioContext | null = null;
  private soundVolume = 0.65;
  private soundMuted = false;

  constructor(opts: PetCompanionOptions) {
    this.container = opts.container;
    this.canvas = opts.canvas;

    this.posX = Math.max(120, window.innerWidth - 160);
    this.posY = Math.max(120, window.innerHeight - 140);

    this.scene = new THREE.Scene();

    // Camera is zoomed out with generous framing so jump/celebrate/taunt
    // animations never clip the edges of the transparent canvas.
    this.camera = new THREE.PerspectiveCamera(28, 1, 1, 2500);
    this.camera.position.set(0, 180, 480);
    this.camera.lookAt(0, 36, 0);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);

    // Rich 3-point Hextech studio lighting
    const ambient = new THREE.AmbientLight(0xffffff, 1.55);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff4d8, 1.85);
    keyLight.position.set(160, 300, 250);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x0ac8b9, 1.15);
    rimLight.position.set(-180, 140, -180);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xc8aa6e, 0.75);
    fillLight.position.set(0, -100, 200);
    this.scene.add(fillLight);

    this.scene.add(this.modelGroup);
    this.loader = new GLTFLoader();

    this.updateContainerPosition();
    this.animate();
  }

  public setSoundParams(volume: number, muted: boolean): void {
    this.soundVolume = Math.max(0, Math.min(1, volume));
    this.soundMuted = muted;
  }

  public setVisible(visible: boolean): void {
    this.container.style.display = visible ? 'flex' : 'none';
  }

  public setScale(sizePx: number): void {
    // Expand the canvas 2.8x larger than the logical Tactician size so wide
    // wings, weapons, and high jumps have plenty of breathing room and never clip.
    const userScale = Math.max(70, Math.min(200, sizePx));
    const canvasPx = Math.round(userScale * 2.8);
    this.container.style.width = `${canvasPx}px`;
    this.container.style.height = `${canvasPx}px`;
    this.renderer.setSize(canvasPx, canvasPx, false);
    this.updateContainerPosition();
  }

  public setRoam(enabled: boolean): void {
    this.roamEnabled = enabled;
    if (enabled && this.roamTimer <= 0) {
      this.roamTimer = 4 + Math.random() * 5;
    }
  }

  public async loadTactician(petId: string): Promise<void> {
    const def = TACTICIAN_CATALOG.find((t) => t.id === petId) || TACTICIAN_CATALOG[0];
    if (this.currentPetId === def.id && this.clips.length > 0) return;

    this.currentPetId = def.id;
    const token = ++this.loadingToken;
    const url = `/lolping/pets/${def.model}`;

    return new Promise((resolve) => {
      this.loader.load(
        url,
        (gltf) => {
          if (this.disposed || token !== this.loadingToken) {
            resolve();
            return;
          }

          // Clear previous model
          while (this.modelGroup.children.length > 0) {
            const child = this.modelGroup.children[0];
            this.modelGroup.remove(child);
          }
          if (this.mixer) {
            this.mixer.stopAllAction();
            this.mixer = null;
          }

          const root = gltf.scene;

          // Fix material transparency/depth & vibrancy
          root.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                m.depthWrite = true;
                if ('roughness' in m) {
                  (m as THREE.MeshStandardMaterial).roughness = 0.65;
                  (m as THREE.MeshStandardMaterial).metalness = 0.1;
                }
              }
            }
          });

          // Normalize bounding box size so all Tacticians fit comfortably inside the expanded frame
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.x, size.y, size.z, 1);
          const targetSize = 68;
          const scale = targetSize / maxDim;

          root.scale.setScalar(scale);
          // Recompute box after scaling to plant feet on ground y=0
          const scaledBox = new THREE.Box3().setFromObject(root);
          const scaledCenter = new THREE.Vector3();
          scaledBox.getCenter(scaledCenter);
          root.position.x = -scaledCenter.x;
          root.position.z = -scaledCenter.z;
          root.position.y = -scaledBox.min.y;

          this.modelGroup.add(root);
          this.clips = gltf.animations || [];
          this.mixer = new THREE.AnimationMixer(root);

          this.playAction('celebrate');
          resolve();
        },
        undefined,
        (err) => {
          console.error('Failed to load Tactician GLB:', err);
          resolve();
        }
      );
    });
  }

  private findClipForAction(action: PetAction): THREE.AnimationClip | null {
    if (this.clips.length === 0) return null;

    const matchers: Record<PetAction, RegExp[]> = {
      idle: [/idle/i],
      run: [/run/i, /walk/i],
      joke: [/joke/i],
      taunt: [/taunt/i],
      dance: [/dance/i, /danceloop/i],
      laugh: [/laugh/i],
      celebrate: [/celebrate/i, /victory/i, /win/i, / greeting/i, /emote/i, /dance/i],
    };

    const patterns = matchers[action] || matchers.idle;
    for (const pat of patterns) {
      const found = this.clips.find((c) => pat.test(c.name));
      if (found) return found;
    }
    return this.clips[0];
  }

  public playAction(action: PetAction, opts?: { silent?: boolean }): void {
    if (!this.mixer || this.clips.length === 0) return;

    if (this.actionRevertTimeout !== null) {
      window.clearTimeout(this.actionRevertTimeout);
      this.actionRevertTimeout = null;
    }

    // If explicitly triggering a stationary emote, stop walking
    if (action !== 'run' && action !== 'idle') {
      this.targetX = null;
      this.targetY = null;
    }

    const clip = this.findClipForAction(action);
    if (!clip) return;

    const nextAction = this.mixer.clipAction(clip);
    nextAction.reset();

    if (action === 'idle' || action === 'run' || action === 'dance') {
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
    } else {
      nextAction.setLoop(THREE.LoopRepeat, 2);
      nextAction.clampWhenFinished = true;
    }

    if (this.activeClipAction && this.activeClipAction !== nextAction) {
      this.activeClipAction.fadeOut(0.18);
    }
    nextAction.fadeIn(0.18).play();
    this.activeClipAction = nextAction;
    this.currentActionName = action;

    if (action !== 'idle' && action !== 'run') {
      if (!opts?.silent) {
        this.playCuteSynth(action);
      }
      // Face camera for emotes
      this.targetYaw = 0;

      const revertMs = action === 'dance' ? 6500 : Math.max(2600, clip.duration * 1000 * 1.6);
      this.actionRevertTimeout = window.setTimeout(() => {
        if (this.currentActionName === action && this.targetX === null) {
          this.playAction('idle', { silent: true });
        }
      }, revertMs);
    }
  }

  public moveTo(screenX: number, screenY: number, arriveAction: PetAction = 'idle'): void {
    const pad = 70;
    this.targetX = Math.max(pad, Math.min(window.innerWidth - pad, screenX));
    this.targetY = Math.max(pad, Math.min(window.innerHeight - pad, screenY));
    this.onArriveAction = arriveAction;

    const dx = this.targetX - this.posX;
    const dy = this.targetY - this.posY;
    const dist = Math.hypot(dx, dy);

    if (dist < 14) {
      this.targetX = null;
      this.targetY = null;
      if (arriveAction !== 'idle') {
        this.playAction(arriveAction);
      }
      return;
    }

    // Calculate 3D yaw so the Tactician faces the movement direction
    // Camera is at +Z, X is right, Y screen is down (+Z in 3D ground plane)
    this.targetYaw = Math.atan2(dx, dy * 0.65 + 40);

    if (this.currentActionName !== 'run') {
      this.playAction('run', { silent: true });
    }
  }

  public onPingSpawn(x: number, y: number, followPing: boolean): void {
    if (followPing) {
      const angle = Math.random() * Math.PI * 2;
      const offsetDist = 52;
      const destX = x + Math.cos(angle) * offsetDist;
      const destY = y + Math.sin(angle) * offsetDist;
      this.moveTo(destX, destY, 'celebrate');
    } else {
      const dx = x - this.posX;
      this.targetYaw = Math.atan2(dx, 90);
      this.playAction('taunt', { silent: true });
    }
  }

  private playCuteSynth(action: PetAction): void {
    if (this.soundMuted || this.soundVolume <= 0.01) return;
    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      const notes = ACTION_SOUND_FREQ[action] || ACTION_SOUND_FREQ.idle;
      const now = this.audioCtx.currentTime;

      notes.forEach((freq, idx) => {
        if (!this.audioCtx) return;
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.type = 'triangle';
        const start = now + idx * 0.075;
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.08, start + 0.07);

        const peak = 0.08 * this.soundVolume;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(peak, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.085);

        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.start(start);
        osc.stop(start + 0.09);
      });
    } catch {
      // Ignore audio errors
    }
  }

  private updateContainerPosition(): void {
    this.container.style.left = `${Math.round(this.posX)}px`;
    this.container.style.top = `${Math.round(this.posY)}px`;
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.1);

    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Handle active movement toward target
    if (this.targetX !== null && this.targetY !== null) {
      const dx = this.targetX - this.posX;
      const dy = this.targetY - this.posY;
      const dist = Math.hypot(dx, dy);

      if (dist <= this.moveSpeed * dt) {
        this.posX = this.targetX;
        this.posY = this.targetY;
        this.targetX = null;
        this.targetY = null;
        this.updateContainerPosition();

        const nextAct = this.onArriveAction || 'idle';
        this.onArriveAction = null;
        this.playAction(nextAct, { silent: nextAct === 'idle' });
      } else {
        const step = this.moveSpeed * dt;
        this.posX += (dx / dist) * step;
        this.posY += (dy / dist) * step;
        this.updateContainerPosition();
      }
    } else if (this.roamEnabled && this.currentActionName === 'idle') {
      this.roamTimer -= dt;
      if (this.roamTimer <= 0) {
        this.roamTimer = 6 + Math.random() * 7;
        const margin = 120;
        const rx = margin + Math.random() * Math.max(200, window.innerWidth - margin * 2);
        const ry = margin + Math.random() * Math.max(200, window.innerHeight - margin * 2);
        const randomActions: PetAction[] = ['idle', 'idle', 'joke', 'dance', 'laugh'];
        const arrive = randomActions[Math.floor(Math.random() * randomActions.length)];
        this.moveTo(rx, ry, arrive);
      }
    }

    // Smooth yaw interpolation
    const diffYaw = this.targetYaw - this.currentYaw;
    this.currentYaw += diffYaw * Math.min(1, dt * 10);
    this.modelGroup.rotation.y = this.currentYaw;

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.actionRevertTimeout !== null) {
      window.clearTimeout(this.actionRevertTimeout);
      this.actionRevertTimeout = null;
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.renderer.dispose();
  }
}

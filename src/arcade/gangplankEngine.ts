import { ArcadeAudioEngine } from "./audio";
import { PixiHudOverlay, type PixiChampionBarData, type PixiKegBarData } from "./pixiOverlay";
import { GangplankThreeScene, type GPBulletState, type GPKegState } from "./threeGangplankScene";
import type {
    BotDifficulty,
    ControlMode,
    GameOverState,
    GangplankSyncState,
    HudSnapshot,
    KillBannerState,
    NetworkRole,
    RemoteInputAction,
    RemoteVfxEvent,
    RemoteVfxSfxName,
} from "./types";

interface InternalKeg extends GPKegState {
    maxHp: number;
    radius: number;
    decayInterval: number;
    decayTimer: number;
    detonateTimer: number;
    detonatorTeam: "blue" | "red" | null;
    chainDepth: number;
    isPhantomCombo: boolean;
}

interface InternalBullet extends GPBulletState {
    team: "blue" | "red";
    targetType: "keg" | "champ";
    targetId: number | string;
    tx: number;
    ty: number;
    speed: number;
    active: boolean;
}

class GPChampion {
    public id: string;
    public name: string;
    public team: "blue" | "red";
    public x: number;
    public y: number;
    public spawnX: number;
    public spawnY: number;
    public radius = 26;

    public maxHp = 1200;
    public hp = 1200;
    public lagHp = 1200;
    public hpRegen = 8;

    public baseSpeed = 240;
    public vx = 0;
    public vy = 0;
    public targetX: number;
    public targetY: number;
    public facingAngle: number;

    public qCd = 0;
    public qMaxCd = 3.6;
    public qRange = 335;

    public wCd = 0;
    public wMaxCd = 11.0;

    public kegs = 3;
    public maxKegs = 5;
    public kegRechargeTime = 4.5;
    public kegRechargeTimer = 0;
    public ePlaceCd = 0;
    public eRange = 540;

    public passiveReady = true;
    public passiveCd = 0;
    public passiveMaxCd = 10.0;
    public passiveSpeedTimer = 0;

    public ghostCd = 0;
    public ghostMaxCd = 18.0;
    public ghostTimer = 0;

    public flashCd = 0;
    public flashMaxCd = 20.0;

    public slowTimer = 0;
    public slowFactor = 0.4;

    public qCastAnim = 0;
    public meleeAnim = 0;
    public orangeAnim = 0;

    public bufferedAction: {
        type: "q_keg" | "q_champ" | "melee_keg" | "melee_champ";
        targetId: number | string;
    } | null = null;

    constructor(id: string, name: string, team: "blue" | "red", x: number, y: number) {
        this.id = id;
        this.name = name;
        this.team = team;
        this.x = x;
        this.y = y;
        this.spawnX = x;
        this.spawnY = y;
        this.targetX = x;
        this.targetY = y;
        this.facingAngle = team === "blue" ? 0 : Math.PI;
    }

    public get currentSpeed(): number {
        let spd = this.baseSpeed;
        if (this.passiveSpeedTimer > 0) spd *= 1.35;
        if (this.ghostTimer > 0) spd *= 1.45;
        if (this.slowTimer > 0) spd *= 1 - this.slowFactor;
        return spd;
    }

    public resetForRound() {
        this.x = this.spawnX;
        this.y = this.spawnY;
        this.targetX = this.spawnX;
        this.targetY = this.spawnY;
        this.vx = 0;
        this.vy = 0;
        this.hp = this.maxHp;
        this.lagHp = this.maxHp;
        this.qCd = 0;
        this.wCd = 0;
        this.kegs = 4;
        this.kegRechargeTimer = 0;
        this.ePlaceCd = 0;
        this.passiveReady = true;
        this.passiveCd = 0;
        this.passiveSpeedTimer = 0;
        this.ghostTimer = 0;
        this.slowTimer = 0;
        this.qCastAnim = 0;
        this.meleeAnim = 0;
        this.orangeAnim = 0;
        this.bufferedAction = null;
    }

    public grantTrialByFireSpeed() {
        this.passiveReady = true;
        this.passiveCd = 0;
        this.passiveSpeedTimer = 2.2;
    }

    public update(dt: number, isKeyboardMove: boolean, kbDir: { x: number; y: number }) {
        if (this.hp > 0 && this.hp < this.maxHp) {
            this.hp = Math.min(this.maxHp, this.hp + this.hpRegen * dt);
        }
        if (this.lagHp > this.hp) {
            this.lagHp = Math.max(this.hp, this.lagHp - 280 * dt);
        } else {
            this.lagHp = this.hp;
        }

        if (this.qCd > 0) this.qCd = Math.max(0, this.qCd - dt);
        if (this.wCd > 0) this.wCd = Math.max(0, this.wCd - dt);
        if (this.ePlaceCd > 0) this.ePlaceCd = Math.max(0, this.ePlaceCd - dt);
        if (this.ghostCd > 0) this.ghostCd = Math.max(0, this.ghostCd - dt);
        if (this.flashCd > 0) this.flashCd = Math.max(0, this.flashCd - dt);

        if (this.ghostTimer > 0) this.ghostTimer = Math.max(0, this.ghostTimer - dt);
        if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
        if (this.passiveSpeedTimer > 0) this.passiveSpeedTimer = Math.max(0, this.passiveSpeedTimer - dt);

        if (!this.passiveReady) {
            this.passiveCd -= dt;
            if (this.passiveCd <= 0) {
                this.passiveReady = true;
                this.passiveCd = 0;
            }
        }

        if (this.kegs < this.maxKegs) {
            this.kegRechargeTimer += dt;
            if (this.kegRechargeTimer >= this.kegRechargeTime) {
                this.kegRechargeTimer -= this.kegRechargeTime;
                this.kegs++;
            }
        } else {
            this.kegRechargeTimer = 0;
        }

        if (this.qCastAnim > 0) this.qCastAnim = Math.max(0, this.qCastAnim - dt);
        if (this.meleeAnim > 0) this.meleeAnim = Math.max(0, this.meleeAnim - dt);
        if (this.orangeAnim > 0) this.orangeAnim = Math.max(0, this.orangeAnim - dt);

        if (this.qCastAnim > 0.12 || this.meleeAnim > 0.12) {
            this.vx = 0;
            this.vy = 0;
            return;
        }

        const spd = this.currentSpeed;
        if (isKeyboardMove) {
            const len = Math.hypot(kbDir.x, kbDir.y);
            if (len > 0.01) {
                this.vx = (kbDir.x / len) * spd;
                this.vy = (kbDir.y / len) * spd;
                this.x += this.vx * dt;
                this.y += this.vy * dt;
                this.facingAngle = Math.atan2(this.vy, this.vx);
                this.bufferedAction = null;
            } else {
                this.vx = 0;
                this.vy = 0;
            }
        } else {
            const dx = this.targetX - this.x;
            const dy = this.targetY - this.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 4) {
                const step = Math.min(dist, spd * dt);
                this.vx = (dx / dist) * spd;
                this.vy = (dy / dist) * spd;
                this.x += (dx / dist) * step;
                this.y += (dy / dist) * step;
                this.facingAngle = Math.atan2(dy, dx);
            } else {
                this.vx = 0;
                this.vy = 0;
            }
        }

        // Clamp inside Bilgewater Bridge ellipse
        const cx = 530;
        const cy = 310;
        const rx = 445;
        const ry = 248;
        const ndx = (this.x - cx) / rx;
        const ndy = (this.y - cy) / ry;
        const nLen = Math.hypot(ndx, ndy);
        if (nLen > 1) {
            this.x = cx + (ndx / nLen) * rx;
            this.y = cy + (ndy / nLen) * ry;
        }
    }
}

export class GangplankArenaEngine {
    public readonly KEG_RADIUS = 128;
    public readonly KEG_CHAIN_DIST = 256;

    private threeScene: GangplankThreeScene;
    private pixiOverlay: PixiHudOverlay;
    private audio: ArcadeAudioEngine;
    private onHudUpdate: (snapshot: HudSnapshot) => void;

    public botDifficulty: BotDifficulty = "gold";
    public controlMode: ControlMode = "moba";
    public showKegPreview = true;

    // Multiplayer Networking
    public networkRole: NetworkRole = "local";
    public hasGuestPlayer = false;
    public onSendGuestInput?: (action: RemoteInputAction) => void;
    public onBroadcastSyncState?: (st: GangplankSyncState) => void;
    public onBroadcastVfx?: (vfx: RemoteVfxEvent) => void;

    private guestMouseX = 810;
    private guestMouseY = 310;
    private guestKeys: Record<string, boolean> = {};

    public getGuestMousePos() {
        return { x: this.guestMouseX, y: this.guestMouseY };
    }
    private syncSeq = 0;
    private syncTimer = 0;

    private player = new GPChampion("player", "Thuyền Trưởng Xanh", "blue", 250, 310);
    private bot = new GPChampion("bot", "Hải Tặc Đỏ (AI)", "red", 810, 310);

    private kegs: Array<InternalKeg> = [];
    private bullets: Array<InternalBullet> = [];
    private nextKegId = 1;
    private nextBulletId = 1;

    private blueScore = 0;
    private redScore = 0;
    private maxScore = 3;
    private matchTime = 0;
    private roundResetTimer = 0;
    private gameOverState: GameOverState | null = null;
    private killBannerState: KillBannerState | null = null;
    private killBannerTimer = 0;

    private stats = {
        barrelsPlaced: 0,
        barrelsDetonated: 0,
        chainCombos: 0,
        phantomCombos: 0,
        barrelsDefused: 0,
        damageDealt: 0,
    };

    private mouseX = 530;
    private mouseY = 310;
    private keys: Record<string, boolean> = {};
    private botMoveTimer = 0;
    private botComboCooldown = 0;

    private hudSyncTimer = 0;
    private rafId = 0;
    private lastTime = 0;
    private disposed = false;

    constructor(
        container: HTMLElement,
        audio: ArcadeAudioEngine,
        onHudUpdate: (snapshot: HudSnapshot) => void,
    ) {
        this.audio = audio;
        this.onHudUpdate = onHudUpdate;
        this.threeScene = new GangplankThreeScene(container);
        this.pixiOverlay = new PixiHudOverlay(container);

        this.emitHud();
        this.lastTime = performance.now();
        this.rafId = requestAnimationFrame((t) => this.loop(t));
    }

    public setMultiplayerRole(
        role: NetworkRole,
        hasGuest: boolean,
        hostName?: string,
        guestName?: string,
    ) {
        this.networkRole = role;
        this.hasGuestPlayer = hasGuest;
        if (hostName) this.player.name = hostName;
        if (guestName) {
            this.bot.name = guestName;
        } else if (!hasGuest && role === "host") {
            this.bot.name = "Hải Tặc Đỏ (AI)";
        }
        this.emitHud();
    }

    public resize(width: number, height: number) {
        this.threeScene.resize(width, height);
        this.pixiOverlay.resize(width, height);
    }

    public setBotDifficulty(diff: BotDifficulty) {
        this.botDifficulty = diff;
        if (diff === "dojo") {
            this.player.kegRechargeTime = 1.2;
            this.player.qMaxCd = 1.6;
        } else {
            this.player.kegRechargeTime = 4.5;
            this.player.qMaxCd = 3.6;
        }
        this.emitHud();
    }

    public setControlMode(mode: ControlMode) {
        this.controlMode = mode;
    }

    public setShowKegPreview(show: boolean) {
        this.showKegPreview = show;
    }

    public handleMouseMove(clientX: number, clientY: number) {
        const pt = this.threeScene.screenToWorld(clientX, clientY);
        this.mouseX = pt.x;
        this.mouseY = pt.y;

        if (this.networkRole === "guest") {
            this.onSendGuestInput?.({
                kind: "mousemove",
                wx: this.mouseX,
                wy: this.mouseY,
            });
        }
    }

    public handleMouseDown(button: number, clientX: number, clientY: number) {
        if (this.gameOverState || this.roundResetTimer > 0) return;
        const pt = this.threeScene.screenToWorld(clientX, clientY);
        this.mouseX = pt.x;
        this.mouseY = pt.y;

        if (this.networkRole === "guest") {
            this.onSendGuestInput?.({
                kind: "mousedown",
                button,
                wx: this.mouseX,
                wy: this.mouseY,
                controlMode: this.controlMode,
                smartcast: this.showKegPreview,
            });
            if (button === 2) {
                this.threeScene.showMoveMarker(this.mouseX, this.mouseY);
            }
            return;
        }

        if (this.networkRole === "spectator") return;

        // Local / Host controlling Blue Player
        if (button === 2) {
            const clickedKeg = this.findKegNear(this.mouseX, this.mouseY, 44);
            if (clickedKeg) {
                this.issueMeleeKegOrder(this.player, clickedKeg);
            } else if (Math.hypot(this.bot.x - this.mouseX, this.bot.y - this.mouseY) <= 44) {
                this.issueMeleeChampOrder(this.player, this.bot);
            } else {
                this.player.bufferedAction = null;
                this.player.targetX = this.mouseX;
                this.player.targetY = this.mouseY;
                this.threeScene.showMoveMarker(this.mouseX, this.mouseY);
            }
        } else if (button === 0) {
            const clickedKeg = this.findKegNear(this.mouseX, this.mouseY, 48);
            if (clickedKeg) {
                this.issueMeleeKegOrder(this.player, clickedKeg);
            }
        }
    }

    public handleKeyDown(keyLower: string) {
        this.keys[keyLower] = true;
        if (this.gameOverState || this.roundResetTimer > 0) return;

        if (this.networkRole === "guest") {
            this.onSendGuestInput?.({
                kind: "keydown",
                key: keyLower,
                wx: this.mouseX,
                wy: this.mouseY,
                controlMode: this.controlMode,
                smartcast: this.showKegPreview,
            });
            return;
        }

        if (this.networkRole === "spectator") return;

        // Local / Host controlling Blue Player
        if (keyLower === "e") {
            this.castPowderKegE(this.player, this.mouseX, this.mouseY);
        } else if (keyLower === "q") {
            this.castParrrleyQ(this.player, this.mouseX, this.mouseY);
        } else if (keyLower === "w") {
            this.castOrangeW(this.player);
        } else if (keyLower === "a") {
            this.castAttackMoveA(this.player, this.mouseX, this.mouseY);
        } else if (keyLower === "d") {
            this.castGhost(this.player);
        } else if (keyLower === "f") {
            this.castFlash(this.player, this.mouseX, this.mouseY);
        } else if (keyLower === "s") {
            this.player.targetX = this.player.x;
            this.player.targetY = this.player.y;
            this.player.bufferedAction = null;
        }
    }

    public handleKeyUp(keyLower: string) {
        this.keys[keyLower] = false;
        if (this.networkRole === "guest") {
            this.onSendGuestInput?.({
                kind: "keyup",
                key: keyLower,
            });
        }
    }

    public triggerSkillFromHud(slotKey: string) {
        if (this.gameOverState || this.roundResetTimer > 0) return;

        if (this.networkRole === "guest") {
            this.onSendGuestInput?.({
                kind: "skill_hud",
                slotKey,
                wx: this.mouseX,
                wy: this.mouseY,
                smartcast: this.showKegPreview,
            });
            return;
        }

        if (this.networkRole === "spectator") return;

        if (slotKey === "Q") this.castParrrleyQ(this.player, this.mouseX, this.mouseY);
        else if (slotKey === "W") this.castOrangeW(this.player);
        else if (slotKey === "E") this.castPowderKegE(this.player, this.mouseX, this.mouseY);
        else if (slotKey === "D") this.castGhost(this.player);
        else if (slotKey === "F") this.castFlash(this.player, this.mouseX, this.mouseY);
    }

    public applyRemoteGuestInput(action: RemoteInputAction) {
        if (this.networkRole !== "host") return;

        if (action.kind === "mousemove") {
            this.guestMouseX = action.wx;
            this.guestMouseY = action.wy;
        } else if (action.kind === "mousedown") {
            this.guestMouseX = action.wx;
            this.guestMouseY = action.wy;
            if (action.button === 2) {
                const clickedKeg = this.findKegNear(action.wx, action.wy, 44);
                if (clickedKeg) {
                    this.issueMeleeKegOrder(this.bot, clickedKeg);
                } else if (Math.hypot(this.player.x - action.wx, this.player.y - action.wy) <= 44) {
                    this.issueMeleeChampOrder(this.bot, this.player);
                } else {
                    this.bot.bufferedAction = null;
                    this.bot.targetX = action.wx;
                    this.bot.targetY = action.wy;
                    this.threeScene.showMoveMarker(action.wx, action.wy);
                }
            } else if (action.button === 0) {
                const clickedKeg = this.findKegNear(action.wx, action.wy, 48);
                if (clickedKeg) {
                    this.issueMeleeKegOrder(this.bot, clickedKeg);
                }
            }
        } else if (action.kind === "keydown") {
            this.guestKeys[action.key] = true;
            this.guestMouseX = action.wx;
            this.guestMouseY = action.wy;
            const k = action.key;
            if (k === "e") this.castPowderKegE(this.bot, action.wx, action.wy);
            else if (k === "q") this.castParrrleyQ(this.bot, action.wx, action.wy);
            else if (k === "w") this.castOrangeW(this.bot);
            else if (k === "a") this.castAttackMoveA(this.bot, action.wx, action.wy);
            else if (k === "d") this.castGhost(this.bot);
            else if (k === "f") this.castFlash(this.bot, action.wx, action.wy);
            else if (k === "s") {
                this.bot.targetX = this.bot.x;
                this.bot.targetY = this.bot.y;
                this.bot.bufferedAction = null;
            }
        } else if (action.kind === "keyup") {
            this.guestKeys[action.key] = false;
        } else if (action.kind === "skill_hud") {
            const k = action.slotKey;
            if (k === "Q") this.castParrrleyQ(this.bot, action.wx, action.wy);
            else if (k === "W") this.castOrangeW(this.bot);
            else if (k === "E") this.castPowderKegE(this.bot, action.wx, action.wy);
            else if (k === "D") this.castGhost(this.bot);
            else if (k === "F") this.castFlash(this.bot, action.wx, action.wy);
        }
    }

    public exportSyncState(): GangplankSyncState {
        return {
            mode: "gangplank",
            seq: ++this.syncSeq,
            matchTime: this.matchTime,
            roundResetTimer: this.roundResetTimer,
            blueScore: this.blueScore,
            redScore: this.redScore,
            maxScore: this.maxScore,
            killBanner: this.killBannerState,
            gameOver: this.gameOverState,
            player: {
                name: this.player.name,
                x: this.player.x,
                y: this.player.y,
                vx: this.player.vx,
                vy: this.player.vy,
                targetX: this.player.targetX,
                targetY: this.player.targetY,
                facingAngle: this.player.facingAngle,
                hp: this.player.hp,
                maxHp: this.player.maxHp,
                lagHp: this.player.lagHp,
                qCd: this.player.qCd,
                qMaxCd: this.player.qMaxCd,
                wCd: this.player.wCd,
                wMaxCd: this.player.wMaxCd,
                kegs: this.player.kegs,
                maxKegs: this.player.maxKegs,
                kegRechargeTime: this.player.kegRechargeTime,
                kegRechargeTimer: this.player.kegRechargeTimer,
                passiveReady: this.player.passiveReady,
                passiveCd: this.player.passiveCd,
                passiveSpeedTimer: this.player.passiveSpeedTimer,
                ghostCd: this.player.ghostCd,
                ghostMaxCd: this.player.ghostMaxCd,
                ghostTimer: this.player.ghostTimer,
                flashCd: this.player.flashCd,
                flashMaxCd: this.player.flashMaxCd,
                slowTimer: this.player.slowTimer,
                qCastAnim: this.player.qCastAnim,
                meleeAnim: this.player.meleeAnim,
                orangeAnim: this.player.orangeAnim,
            },
            bot: {
                name: this.bot.name,
                x: this.bot.x,
                y: this.bot.y,
                vx: this.bot.vx,
                vy: this.bot.vy,
                targetX: this.bot.targetX,
                targetY: this.bot.targetY,
                facingAngle: this.bot.facingAngle,
                hp: this.bot.hp,
                maxHp: this.bot.maxHp,
                lagHp: this.bot.lagHp,
                qCd: this.bot.qCd,
                qMaxCd: this.bot.qMaxCd,
                wCd: this.bot.wCd,
                wMaxCd: this.bot.wMaxCd,
                kegs: this.bot.kegs,
                maxKegs: this.bot.maxKegs,
                kegRechargeTime: this.bot.kegRechargeTime,
                kegRechargeTimer: this.bot.kegRechargeTimer,
                passiveReady: this.bot.passiveReady,
                passiveCd: this.bot.passiveCd,
                passiveSpeedTimer: this.bot.passiveSpeedTimer,
                ghostCd: this.bot.ghostCd,
                ghostMaxCd: this.bot.ghostMaxCd,
                ghostTimer: this.bot.ghostTimer,
                flashCd: this.bot.flashCd,
                flashMaxCd: this.bot.flashMaxCd,
                slowTimer: this.bot.slowTimer,
                qCastAnim: this.bot.qCastAnim,
                meleeAnim: this.bot.meleeAnim,
                orangeAnim: this.bot.orangeAnim,
            },
            kegs: this.kegs.map((k) => ({
                id: k.id,
                x: k.x,
                y: k.y,
                team: k.team,
                hp: k.hp,
                maxHp: k.maxHp,
                decayInterval: k.decayInterval,
                decayTimer: k.decayTimer,
                detonating: k.detonating,
            })),
            bullets: this.bullets.map((b) => ({
                id: b.id,
                team: b.team,
                x: b.x,
                y: b.y,
                tx: b.tx,
                ty: b.ty,
                active: b.active,
            })),
        };
    }

    public applyRemoteSyncState(st: GangplankSyncState) {
        if (this.networkRole === "host") return;

        this.matchTime = st.matchTime;
        this.roundResetTimer = st.roundResetTimer;
        this.blueScore = st.blueScore;
        this.redScore = st.redScore;
        this.maxScore = st.maxScore;
        this.killBannerState = st.killBanner;
        this.gameOverState = st.gameOver;

        // Player (Blue)
        Object.assign(this.player, st.player);
        // Bot (Red)
        Object.assign(this.bot, st.bot);

        // Kegs
        this.kegs = st.kegs.map((k) => ({
            ...k,
            radius: this.KEG_RADIUS,
            detonateTimer: 0.1,
            detonatorTeam: null,
            chainDepth: 0,
            isPhantomCombo: false,
        }));

        // Bullets
        this.bullets = st.bullets.map((b) => ({
            ...b,
            speed: 900,
            targetType: "champ",
            targetId: "champ",
        }));

        this.emitHud();
    }

    public applyRemoteVfx(vfx: RemoteVfxEvent) {
        if (vfx.kind === "burst") {
            this.pixiOverlay.spawnBurst(
                vfx.wx,
                vfx.wy,
                vfx.color,
                vfx.count,
                vfx.speed,
                vfx.size,
                vfx.life,
            );
        } else if (vfx.kind === "shockwave") {
            this.pixiOverlay.spawnShockwave(
                vfx.wx,
                vfx.wy,
                vfx.maxRadius,
                vfx.color,
                vfx.lineWidth,
                vfx.life,
            );
        } else if (vfx.kind === "float_text") {
            this.pixiOverlay.spawnFloatingText(
                vfx.wx,
                vfx.wy,
                vfx.text,
                vfx.color,
                vfx.size,
            );
        } else if (vfx.kind === "explosion3d") {
            this.threeScene.spawnExplosion3D(vfx.wx, vfx.wy);
        } else if (vfx.kind === "sfx") {
            if (vfx.sfx === "keg_place") this.audio.playKegPlace();
            else if (vfx.sfx === "keg_defuse") this.audio.playBarrelDefuse();
            else if (vfx.sfx === "keg_tick_2") this.audio.playKegTick(2);
            else if (vfx.sfx === "keg_tick_1") this.audio.playKegTick(1);
            else if (vfx.sfx === "parrrley") this.audio.playParrrleyShot();
            else if (vfx.sfx === "orange") this.audio.playEatOrange();
            else if (vfx.sfx === "ghost") this.audio.playGhost();
            else if (vfx.sfx === "flash") this.audio.playFlash();
            else if (vfx.sfx === "kill") this.audio.playKill();
            else if (vfx.sfx === "victory") this.audio.playVictory();
            else if (vfx.sfx === "defeat") this.audio.playDefeat();
            else if (vfx.sfx === "slash") this.audio.playCutlassSlash(false);
            else if (vfx.sfx === "slash_passive") this.audio.playCutlassSlash(true);
        }
    }

    private emitBurst(
        wx: number,
        wy: number,
        color: number,
        count: number,
        speed: number,
        size: number,
        life: number,
    ) {
        this.pixiOverlay.spawnBurst(wx, wy, color, count, speed, size, life);
        if (this.networkRole === "host") {
            this.onBroadcastVfx?.({
                kind: "burst",
                wx,
                wy,
                color,
                count,
                speed,
                size,
                life,
            });
        }
    }

    private emitShockwave(
        wx: number,
        wy: number,
        maxRadius: number,
        color: number,
        lineWidth: number,
        life: number,
    ) {
        this.pixiOverlay.spawnShockwave(wx, wy, maxRadius, color, lineWidth, life);
        if (this.networkRole === "host") {
            this.onBroadcastVfx?.({
                kind: "shockwave",
                wx,
                wy,
                maxRadius,
                color,
                lineWidth,
                life,
            });
        }
    }

    private emitFloatingText(
        wx: number,
        wy: number,
        text: string,
        color: number,
        size: number,
    ) {
        this.pixiOverlay.spawnFloatingText(wx, wy, text, color, size);
        if (this.networkRole === "host") {
            this.onBroadcastVfx?.({
                kind: "float_text",
                wx,
                wy,
                text,
                color,
                size,
            });
        }
    }

    private emitSfx(sfx: RemoteVfxSfxName) {
        if (this.networkRole === "host") {
            this.onBroadcastVfx?.({
                kind: "sfx",
                sfx,
            });
        }
    }

    private findKegNear(x: number, y: number, maxRadius = 60): InternalKeg | null {
        let best: InternalKeg | null = null;
        let bestDist = maxRadius;
        for (const k of this.kegs) {
            if (k.detonating) continue;
            const d = Math.hypot(k.x - x, k.y - y);
            if (d <= bestDist) {
                bestDist = d;
                best = k;
            }
        }
        return best;
    }

    private castPowderKegE(caster: GPChampion, tx: number, ty: number): InternalKeg | null {
        if (caster.kegs <= 0 || caster.ePlaceCd > 0) return null;

        const dx = tx - caster.x;
        const dy = ty - caster.y;
        const dist = Math.hypot(dx, dy);
        let px = tx;
        let py = ty;
        if (dist > caster.eRange) {
            px = caster.x + (dx / dist) * caster.eRange;
            py = caster.y + (dy / dist) * caster.eRange;
        }

        for (const k of this.kegs) {
            const d = Math.hypot(k.x - px, k.y - py);
            if (d < 28) {
                const ang = Math.atan2(py - k.y, px - k.x);
                px = k.x + Math.cos(ang) * 32;
                py = k.y + Math.sin(ang) * 32;
            }
        }

        caster.kegs--;
        caster.ePlaceCd = 0.22;
        if (caster.id === "player") this.stats.barrelsPlaced++;

        let isPhantom = false;
        for (const b of this.bullets) {
            if (b.active && b.team === caster.team && b.targetType === "keg") {
                const targetKeg = this.kegs.find((k) => k.id === b.targetId);
                if (targetKeg && Math.hypot(targetKeg.x - px, targetKeg.y - py) <= this.KEG_CHAIN_DIST) {
                    isPhantom = true;
                }
            }
        }
        for (const k of this.kegs) {
            if (
                k.detonating &&
                k.detonatorTeam === caster.team &&
                Math.hypot(k.x - px, k.y - py) <= this.KEG_CHAIN_DIST
            ) {
                isPhantom = true;
            }
        }

        const keg: InternalKeg = {
            id: this.nextKegId++,
            x: px,
            y: py,
            team: caster.team,
            hp: 3,
            maxHp: 3,
            radius: this.KEG_RADIUS,
            decayInterval: 0.55,
            decayTimer: 0,
            detonating: false,
            detonateTimer: 0,
            detonatorTeam: null,
            chainDepth: 0,
            isPhantomCombo: isPhantom,
        };
        this.kegs.push(keg);
        this.audio.playKegPlace();
        this.emitSfx("keg_place");
        this.emitBurst(px, py, 0xffca28, 12, 120, 3.5, 0.25);

        for (const other of this.kegs) {
            if (
                other.id !== keg.id &&
                other.detonating &&
                Math.hypot(other.x - keg.x, other.y - keg.y) <= this.KEG_CHAIN_DIST
            ) {
                keg.detonating = true;
                keg.detonateTimer = 0.24;
                keg.detonatorTeam = other.detonatorTeam;
                keg.chainDepth = other.chainDepth + 1;
            }
        }

        this.emitHud();
        return keg;
    }

    private castParrrleyQ(caster: GPChampion, tx: number, ty: number): boolean {
        if (caster.qCd > 0) return false;
        const enemy = caster.team === "blue" ? this.bot : this.player;
        const targetKeg = this.findKegNear(tx, ty, 78);

        if (targetKeg) {
            const dist = Math.hypot(targetKeg.x - caster.x, targetKeg.y - caster.y);
            if (dist <= caster.qRange) {
                this.executeParrrleyShot(caster, "keg", targetKeg.id, targetKeg.x, targetKeg.y);
            } else {
                caster.bufferedAction = { type: "q_keg", targetId: targetKeg.id };
                caster.targetX = targetKeg.x;
                caster.targetY = targetKeg.y;
            }
            return true;
        }

        const distEnemy = Math.hypot(enemy.x - tx, enemy.y - ty);
        if (distEnemy <= 125 || Math.hypot(enemy.x - caster.x, enemy.y - caster.y) <= caster.qRange + 40) {
            const dToEnemy = Math.hypot(enemy.x - caster.x, enemy.y - caster.y);
            if (dToEnemy <= caster.qRange) {
                this.executeParrrleyShot(caster, "champ", enemy.id, enemy.x, enemy.y);
            } else {
                caster.bufferedAction = { type: "q_champ", targetId: enemy.id };
                caster.targetX = enemy.x;
                caster.targetY = enemy.y;
            }
            return true;
        }
        return false;
    }

    private executeParrrleyShot(
        caster: GPChampion,
        targetType: "keg" | "champ",
        targetId: number | string,
        tx: number,
        ty: number,
    ) {
        caster.qCd = caster.qMaxCd;
        caster.qCastAnim = 0.24;
        caster.facingAngle = Math.atan2(ty - caster.y, tx - caster.x);
        caster.targetX = caster.x;
        caster.targetY = caster.y;
        caster.bufferedAction = null;

        this.bullets.push({
            id: this.nextBulletId++,
            team: caster.team,
            x: caster.x + Math.cos(caster.facingAngle) * 24,
            y: caster.y + Math.sin(caster.facingAngle) * 24,
            targetType,
            targetId,
            tx,
            ty,
            speed: 900,
            active: true,
        });

        this.audio.playParrrleyShot();
        this.emitSfx("parrrley");
        this.emitHud();
    }

    private castAttackMoveA(caster: GPChampion, tx: number, ty: number) {
        const keg = this.findKegNear(tx, ty, 95);
        if (keg) {
            this.issueMeleeKegOrder(caster, keg);
            return;
        }
        const enemy = caster.team === "blue" ? this.bot : this.player;
        this.issueMeleeChampOrder(caster, enemy);
    }

    private issueMeleeKegOrder(caster: GPChampion, keg: InternalKeg) {
        const dist = Math.hypot(keg.x - caster.x, keg.y - caster.y);
        if (dist <= 75) {
            this.executeMeleeHitKeg(caster, keg);
        } else {
            caster.bufferedAction = { type: "melee_keg", targetId: keg.id };
            caster.targetX = keg.x;
            caster.targetY = keg.y;
        }
    }

    private issueMeleeChampOrder(caster: GPChampion, enemy: GPChampion) {
        const dist = Math.hypot(enemy.x - caster.x, enemy.y - caster.y);
        if (dist <= 75) {
            this.executeMeleeHitChamp(caster, enemy);
        } else {
            caster.bufferedAction = { type: "melee_champ", targetId: enemy.id };
            caster.targetX = enemy.x;
            caster.targetY = enemy.y;
        }
    }

    private executeMeleeHitKeg(caster: GPChampion, keg: InternalKeg) {
        caster.meleeAnim = 0.24;
        caster.facingAngle = Math.atan2(keg.y - caster.y, keg.x - caster.x);
        caster.targetX = caster.x;
        caster.targetY = caster.y;
        caster.bufferedAction = null;
        this.audio.playCutlassSlash(false);
        this.emitSfx("slash");
        this.hitKeg(keg, caster, false);
    }

    private executeMeleeHitChamp(caster: GPChampion, enemy: GPChampion) {
        caster.meleeAnim = 0.25;
        caster.facingAngle = Math.atan2(enemy.y - caster.y, enemy.x - caster.x);
        caster.targetX = caster.x;
        caster.targetY = caster.y;
        caster.bufferedAction = null;

        const isPassive = caster.passiveReady;
        this.audio.playCutlassSlash(isPassive);
        this.emitSfx(isPassive ? "slash_passive" : "slash");

        let dmg = 95;
        if (isPassive) {
            dmg += 130;
            caster.passiveReady = false;
            caster.passiveCd = caster.passiveMaxCd;
            caster.passiveSpeedTimer = 2.0;
            this.emitFloatingText(enemy.x, enemy.y - 36, "🔥 THỬ LỬA! -225", 0xff9100, 17);
            this.emitBurst(enemy.x, enemy.y, 0xff6d00, 22, 220, 4.5, 0.4);
        } else {
            this.emitFloatingText(enemy.x, enemy.y - 28, `-${dmg}`, 0xffffff, 14);
        }
        this.applyDamage(caster, enemy, dmg);
    }

    private hitKeg(keg: InternalKeg, attacker: GPChampion, isParrrleyQ: boolean) {
        if (!this.kegs.includes(keg) || keg.detonating) return;

        if (keg.team !== attacker.team) {
            if (keg.hp === 1) {
                const idx = this.kegs.indexOf(keg);
                if (idx >= 0) this.kegs.splice(idx, 1);
                this.audio.playBarrelDefuse();
                this.emitSfx("keg_defuse");
                this.emitBurst(keg.x, keg.y, 0xcfd8dc, 18, 170, 4, 0.35);
                this.emitFloatingText(keg.x, keg.y - 22, "🛡️ PHÁ THÙNG! (+10G)", 0x00e5ff, 16);
                if (attacker.id === "player") this.stats.barrelsDefused++;
            } else {
                keg.hp = Math.max(1, keg.hp - 1);
                keg.decayTimer = 0;
                this.audio.playKegTick(keg.hp);
                this.emitSfx(keg.hp === 2 ? "keg_tick_2" : "keg_tick_1");
            }
            return;
        }

        if (keg.hp === 1) {
            keg.detonating = true;
            keg.detonateTimer = 0.01;
            keg.detonatorTeam = attacker.team;
            keg.chainDepth = 0;
            if (isParrrleyQ) {
                for (const other of this.kegs) {
                    if (other.id !== keg.id && Math.hypot(other.x - keg.x, other.y - keg.y) <= this.KEG_CHAIN_DIST) {
                        if (other.isPhantomCombo) keg.isPhantomCombo = true;
                    }
                }
            }
        } else {
            keg.hp = Math.max(1, keg.hp - 1);
            keg.decayTimer = 0;
            this.audio.playKegTick(keg.hp);
            this.emitSfx(keg.hp === 2 ? "keg_tick_2" : "keg_tick_1");
        }
    }

    private detonateKegNow(keg: InternalKeg, damagedChampsInChain: Set<string>) {
        const idx = this.kegs.indexOf(keg);
        if (idx >= 0) this.kegs.splice(idx, 1);

        const owner = keg.detonatorTeam === "blue" ? this.player : this.bot;
        const enemy = keg.detonatorTeam === "blue" ? this.bot : this.player;

        this.audio.playBarrelExplosion(keg.chainDepth);
        this.threeScene.spawnExplosion3D(keg.x, keg.y);
        if (this.networkRole === "host") {
            this.onBroadcastVfx?.({
                kind: "explosion3d",
                wx: keg.x,
                wy: keg.y,
                chainDepth: keg.chainDepth,
            });
        }

        this.emitShockwave(
            keg.x,
            keg.y,
            this.KEG_RADIUS,
            keg.detonatorTeam === "blue" ? 0xffab00 : 0xff5252,
            5,
            0.35,
        );
        this.emitBurst(keg.x, keg.y, 0xff9100, 26, 260, 5, 0.42);

        owner.grantTrialByFireSpeed();
        if (owner.id === "player") {
            this.stats.barrelsDetonated++;
            if (keg.chainDepth >= 1) this.stats.chainCombos++;
        }

        if (keg.isPhantomCombo && keg.chainDepth >= 1) {
            this.emitFloatingText(keg.x, keg.y - 46, "🔥 PHANTOM BARREL! (ONE-PART)", 0x00e676, 18);
            if (owner.id === "player") this.stats.phantomCombos++;
        } else if (keg.chainDepth >= 2) {
            this.emitFloatingText(keg.x, keg.y - 42, "💥 TRIPLE BARREL COMBO!", 0xffea00, 18);
        } else if (keg.chainDepth === 1) {
            this.emitFloatingText(keg.x, keg.y - 36, "🔥 NỔ DÂY CHUYỀN x2!", 0xffca28, 16);
        }

        const distEnemy = Math.hypot(enemy.x - keg.x, enemy.y - keg.y);
        if (distEnemy <= this.KEG_RADIUS + enemy.radius && !damagedChampsInChain.has(enemy.id)) {
            damagedChampsInChain.add(enemy.id);
            const bonusChainDmg = keg.chainDepth >= 1 ? 45 : 0;
            const totalDmg = 310 + bonusChainDmg;
            enemy.slowTimer = 2.0;
            enemy.slowFactor = 0.6;
            this.applyDamage(owner, enemy, totalDmg);
            this.emitFloatingText(enemy.x, enemy.y - 26, `💥 -${totalDmg}! (CHẬM 60%)`, 0xff3d00, 18);
            this.emitBurst(enemy.x, enemy.y, 0xff3d00, 24, 240, 5, 0.45);
        }

        for (const other of this.kegs) {
            if (!other.detonating) {
                const d = Math.hypot(other.x - keg.x, other.y - keg.y);
                if (d <= this.KEG_CHAIN_DIST) {
                    other.detonating = true;
                    other.detonateTimer = 0.25;
                    other.detonatorTeam = keg.detonatorTeam;
                    other.chainDepth = keg.chainDepth + 1;
                    if (keg.isPhantomCombo) other.isPhantomCombo = true;
                }
            }
        }
    }

    private castOrangeW(caster: GPChampion) {
        if (caster.wCd > 0) return;
        caster.wCd = caster.wMaxCd;
        caster.orangeAnim = 0.45;
        caster.slowTimer = 0;
        const missingHp = caster.maxHp - caster.hp;
        const heal = Math.round(150 + missingHp * 0.15);
        caster.hp = Math.min(caster.maxHp, caster.hp + heal);

        this.audio.playEatOrange();
        this.emitSfx("orange");
        this.emitBurst(caster.x, caster.y, 0x00e676, 18, 160, 4, 0.38);
        this.emitFloatingText(caster.x, caster.y - 32, `🍊 +${heal} HP (GIẢI CHẬM)`, 0x69f0ae, 15);
        this.emitHud();
    }

    private castGhost(caster: GPChampion) {
        if (caster.ghostCd > 0) return;
        caster.ghostCd = caster.ghostMaxCd;
        caster.ghostTimer = 3.5;
        this.audio.playGhost();
        this.emitSfx("ghost");
        this.emitShockwave(caster.x, caster.y, 55, 0x00e5ff, 3, 0.3);
        this.emitFloatingText(caster.x, caster.y - 28, "👻 TĂNG TỐC!", 0x80d8ff, 14);
        this.emitHud();
    }

    private castFlash(caster: GPChampion, tx: number, ty: number) {
        if (caster.flashCd > 0) return;
        caster.flashCd = caster.flashMaxCd;
        this.emitBurst(caster.x, caster.y, 0xffea00, 16, 180, 4, 0.3);

        const dx = tx - caster.x;
        const dy = ty - caster.y;
        const dist = Math.hypot(dx, dy) || 1;
        const flashDist = Math.min(dist, 210);
        caster.x += (dx / dist) * flashDist;
        caster.y += (dy / dist) * flashDist;
        caster.targetX = caster.x;
        caster.targetY = caster.y;

        this.audio.playFlash();
        this.emitSfx("flash");
        this.emitBurst(caster.x, caster.y, 0xffea00, 20, 210, 4.5, 0.35);
        this.emitFloatingText(caster.x, caster.y - 28, "⚡ TỐC BIẾN!", 0xffea00, 14);
        this.emitHud();
    }

    private applyDamage(attacker: GPChampion, victim: GPChampion, amount: number) {
        if (this.roundResetTimer > 0 || this.gameOverState) return;
        victim.hp = Math.max(0, victim.hp - amount);
        if (attacker.id === "player") {
            this.stats.damageDealt += amount;
        }
        if (victim.hp <= 0) {
            this.handleRoundKill(attacker, victim);
        }
    }

    private handleRoundKill(killer: GPChampion, victim: GPChampion) {
        if (killer.team === "blue") this.blueScore++;
        else this.redScore++;

        this.audio.playKill();
        this.emitSfx("kill");
        this.emitBurst(victim.x, victim.y, 0xffca28, 34, 280, 5.5, 0.55);

        const isFirstBlood = this.blueScore + this.redScore === 1;
        this.killBannerState = {
            visible: true,
            title: isFirstBlood
                ? "CHIẾN CÔNG ĐẦU!"
                : killer.team === "blue"
                  ? "HẠ GỤC HẢI TẶC!"
                  : "BỊ ĐỐI THỦ HẠ GỤC!",
            subtitle: `${killer.name} thống trị Cầu Đồ Tể (${this.blueScore} - ${this.redScore})`,
            emblem: "💥",
            color: killer.team,
        };
        this.killBannerTimer = 2.0;

        if (this.blueScore >= this.maxScore || this.redScore >= this.maxScore) {
            this.roundResetTimer = 1.6;
            setTimeout(() => this.finishMatch(), 1500);
        } else {
            this.roundResetTimer = 2.0;
        }
        this.emitHud();
    }

    private startNextRound() {
        this.roundResetTimer = 0;
        this.killBannerState = null;
        this.kegs.length = 0;
        this.bullets.length = 0;
        this.player.resetForRound();
        this.bot.resetForRound();
        if (this.botDifficulty === "dojo") {
            this.player.kegRechargeTime = 1.2;
            this.player.qMaxCd = 1.6;
        }
        this.emitHud();
    }

    private finishMatch() {
        const playerWon = this.blueScore >= this.maxScore;
        if (playerWon) {
            this.audio.playVictory();
            this.emitSfx("victory");
        } else {
            this.audio.playDefeat();
            this.emitSfx("defeat");
        }

        const mins = Math.floor(this.matchTime / 60);
        const secs = Math.floor(this.matchTime % 60);
        const grade =
            this.stats.phantomCombos >= 1 || this.stats.chainCombos >= 4
                ? "S+"
                : playerWon
                  ? "A+"
                  : "B";

        this.gameOverState = {
            visible: true,
            victory: playerWon,
            title: playerWon ? "🏴‍☠️ CHIẾN THẮNG!" : "💀 THẤT BẠI!",
            subtitle: playerWon
                ? "THUYỀN TRƯỞNG XANH THỐNG TRỊ BILGEWATER"
                : "HẢI TẶC ĐỎ ĐÃ CHIẾM CẦU ĐỒ TỂ",
            grade,
            durationFormatted: `${mins}p ${secs}s`,
            stats: [
                { label: "Tỉ số chung cuộc", value: `${this.blueScore} - ${this.redScore}` },
                { label: "Chuỗi Nổ Dây Chuyền", value: `${this.stats.chainCombos} chuỗi` },
                { label: "One-Part (Phantom Barrel)", value: `${this.stats.phantomCombos} lần` },
                { label: "Phá thùng đối thủ", value: `${this.stats.barrelsDefused} thùng` },
                { label: "Tổng sát thương gây ra", value: `${Math.round(this.stats.damageDealt)}` },
            ],
        };
        this.emitHud();
    }

    public resetMatch() {
        this.blueScore = 0;
        this.redScore = 0;
        this.matchTime = 0;
        this.gameOverState = null;
        this.killBannerState = null;
        this.stats = {
            barrelsPlaced: 0,
            barrelsDetonated: 0,
            chainCombos: 0,
            phantomCombos: 0,
            barrelsDefused: 0,
            damageDealt: 0,
        };
        this.pixiOverlay.clearAllVfx();
        this.startNextRound();
    }

    private updateBotAI(dt: number) {
        const bot = this.bot;
        const player = this.player;

        if (this.botDifficulty === "dojo") {
            bot.hp = Math.max(400, bot.hp);
            this.botMoveTimer -= dt;
            if (this.botMoveTimer <= 0) {
                this.botMoveTimer = 1.6;
                bot.targetX = 760 + (Math.random() - 0.5) * 140;
                bot.targetY = 310 + (Math.random() - 0.5) * 240;
            }
            if (bot.kegs >= 4 && bot.ePlaceCd <= 0) {
                this.castPowderKegE(bot, bot.x - 110, bot.y + (Math.random() - 0.5) * 90);
            }
            return;
        }

        if ((bot.slowTimer > 0 || bot.hp < bot.maxHp * 0.55) && bot.wCd <= 0) {
            this.castOrangeW(bot);
        }

        const defuseReaction =
            this.botDifficulty === "challenger" ? 0.92 : this.botDifficulty === "gold" ? 0.58 : 0.22;
        for (const k of this.kegs) {
            if (k.team === "blue" && k.hp === 1 && !k.detonating) {
                const d = Math.hypot(k.x - bot.x, k.y - bot.y);
                if (d <= bot.qRange && bot.qCd <= 0 && Math.random() < defuseReaction) {
                    this.executeParrrleyShot(bot, "keg", k.id, k.x, k.y);
                    return;
                }
                if (d <= 75 && Math.random() < defuseReaction) {
                    this.executeMeleeHitKeg(bot, k);
                    return;
                }
            }
        }

        this.botComboCooldown -= dt;
        const botReadyKeg = this.kegs.find(
            (k) =>
                k.team === "red" &&
                k.hp === 1 &&
                !k.detonating &&
                Math.hypot(k.x - bot.x, k.y - bot.y) <= bot.qRange,
        );

        if (botReadyKeg) {
            const dPlayerToKeg = Math.hypot(player.x - botReadyKeg.x, player.y - botReadyKeg.y);
            if (dPlayerToKeg <= this.KEG_RADIUS) {
                if (bot.qCd <= 0) {
                    this.executeParrrleyShot(bot, "keg", botReadyKeg.id, botReadyKeg.x, botReadyKeg.y);
                    return;
                }
            } else if (dPlayerToKeg <= this.KEG_CHAIN_DIST + this.KEG_RADIUS - 20 && bot.kegs >= 1 && bot.qCd <= 0) {
                const ang = Math.atan2(player.y - botReadyKeg.y, player.x - botReadyKeg.x);
                const chainDist = Math.min(dPlayerToKeg, this.KEG_CHAIN_DIST - 14);
                const k2x = botReadyKeg.x + Math.cos(ang) * chainDist;
                const k2y = botReadyKeg.y + Math.sin(ang) * chainDist;
                if (Math.hypot(k2x - bot.x, k2y - bot.y) <= bot.eRange) {
                    this.castPowderKegE(bot, k2x, k2y);
                    this.executeParrrleyShot(bot, "keg", botReadyKeg.id, botReadyKeg.x, botReadyKeg.y);
                    return;
                }
            }
        }

        if (this.botComboCooldown <= 0 && bot.kegs >= 2) {
            const hasNearbyRedKeg = this.kegs.some(
                (k) => k.team === "red" && Math.hypot(k.x - bot.x, k.y - bot.y) < 260,
            );
            if (!hasNearbyRedKeg) {
                const angToPlayer = Math.atan2(player.y - bot.y, player.x - bot.x);
                const kx = bot.x + Math.cos(angToPlayer) * 145;
                const ky = bot.y + Math.sin(angToPlayer) * 145;
                this.castPowderKegE(bot, kx, ky);
                this.botComboCooldown = this.botDifficulty === "challenger" ? 2.4 : 4.0;
            }
        }

        const dToPlayer = Math.hypot(player.x - bot.x, player.y - bot.y);
        if (dToPlayer <= bot.qRange && bot.qCd <= 0 && (bot.kegs === 0 || this.botDifficulty === "bronze")) {
            this.executeParrrleyShot(bot, "champ", player.id, player.x, player.y);
            return;
        }

        this.botMoveTimer -= dt;
        if (this.botMoveTimer <= 0) {
            this.botMoveTimer = 0.45;
            const idealDist = 310;
            const angFromPlayer = Math.atan2(bot.y - player.y, bot.x - player.x);
            const strafe = (Math.random() - 0.5) * 1.3;
            let tx = player.x + Math.cos(angFromPlayer + strafe) * idealDist;
            let ty = player.y + Math.sin(angFromPlayer + strafe) * idealDist;

            for (const k of this.kegs) {
                if (k.team === "blue" && Math.hypot(tx - k.x, ty - k.y) < this.KEG_RADIUS + 40) {
                    const escapeAng = Math.atan2(bot.y - k.y, bot.x - k.x);
                    tx = k.x + Math.cos(escapeAng) * (this.KEG_RADIUS + 85);
                    ty = k.y + Math.sin(escapeAng) * (this.KEG_RADIUS + 85);
                }
            }
            bot.targetX = Math.max(140, Math.min(940, tx));
            bot.targetY = Math.max(95, Math.min(525, ty));
        }
    }

    private processBufferedAction(champ: GPChampion) {
        if (!champ.bufferedAction) return;
        const act = champ.bufferedAction;

        if (act.type === "q_keg") {
            const keg = this.kegs.find((k) => k.id === act.targetId);
            if (!keg || keg.detonating) {
                champ.bufferedAction = null;
                return;
            }
            if (Math.hypot(keg.x - champ.x, keg.y - champ.y) <= champ.qRange && champ.qCd <= 0) {
                this.executeParrrleyShot(champ, "keg", keg.id, keg.x, keg.y);
            } else {
                champ.targetX = keg.x;
                champ.targetY = keg.y;
            }
        } else if (act.type === "q_champ") {
            const enemy = champ.team === "blue" ? this.bot : this.player;
            if (Math.hypot(enemy.x - champ.x, enemy.y - champ.y) <= champ.qRange && champ.qCd <= 0) {
                this.executeParrrleyShot(champ, "champ", enemy.id, enemy.x, enemy.y);
            } else {
                champ.targetX = enemy.x;
                champ.targetY = enemy.y;
            }
        } else if (act.type === "melee_keg") {
            const keg = this.kegs.find((k) => k.id === act.targetId);
            if (!keg || keg.detonating) {
                champ.bufferedAction = null;
                return;
            }
            if (Math.hypot(keg.x - champ.x, keg.y - champ.y) <= 75) {
                this.executeMeleeHitKeg(champ, keg);
            } else {
                champ.targetX = keg.x;
                champ.targetY = keg.y;
            }
        } else if (act.type === "melee_champ") {
            const enemy = champ.team === "blue" ? this.bot : this.player;
            if (Math.hypot(enemy.x - champ.x, enemy.y - champ.y) <= 75) {
                this.executeMeleeHitChamp(champ, enemy);
            } else {
                champ.targetX = enemy.x;
                champ.targetY = enemy.y;
            }
        }
    }

    private loop(timestamp: number) {
        if (this.disposed) return;
        const dt = Math.min(0.05, (timestamp - this.lastTime) / 1000);
        this.lastTime = timestamp;

        this.update(dt, timestamp / 1000);
        this.rafId = requestAnimationFrame((t) => this.loop(t));
    }

    private update(dt: number, elapsedSec: number) {
        if (this.killBannerTimer > 0) {
            this.killBannerTimer -= dt;
            if (this.killBannerTimer <= 0 && this.killBannerState) {
                this.killBannerState = null;
                this.emitHud();
            }
        }

        // Host and Local run the actual physics simulation
        if (this.networkRole !== "guest" && this.networkRole !== "spectator") {
            if (!this.gameOverState) {
                if (this.roundResetTimer > 0) {
                    this.roundResetTimer -= dt;
                    if (this.roundResetTimer <= 0 && this.blueScore < this.maxScore && this.redScore < this.maxScore) {
                        this.startNextRound();
                    }
                } else {
                    this.matchTime += dt;

                    const kbDir = { x: 0, y: 0 };
                    if (this.controlMode === "wasd") {
                        if (this.keys["w"] || this.keys["arrowup"]) kbDir.y -= 1;
                        if (this.keys["s"] || this.keys["arrowdown"]) kbDir.y += 1;
                        if (this.keys["a"] || this.keys["arrowleft"]) kbDir.x -= 1;
                        if (this.keys["d"] || this.keys["arrowright"]) kbDir.x += 1;
                    }

                    this.player.update(dt, this.controlMode === "wasd", kbDir);
                    this.processBufferedAction(this.player);

                    // Red Champ (Bot or Guest)
                    if (this.hasGuestPlayer) {
                        const guestKbDir = { x: 0, y: 0 };
                        if (this.guestKeys["w"] || this.guestKeys["arrowup"]) guestKbDir.y -= 1;
                        if (this.guestKeys["s"] || this.guestKeys["arrowdown"]) guestKbDir.y += 1;
                        if (this.guestKeys["a"] || this.guestKeys["arrowleft"]) guestKbDir.x -= 1;
                        if (this.guestKeys["d"] || this.guestKeys["arrowright"]) guestKbDir.x += 1;
                        this.bot.update(dt, false, guestKbDir);
                    } else {
                        this.updateBotAI(dt);
                        this.bot.update(dt, false, { x: 0, y: 0 });
                    }
                    this.processBufferedAction(this.bot);

                    // Update Powder Kegs
                    const damagedChampsInChain = new Set<string>();
                    for (let i = this.kegs.length - 1; i >= 0; i--) {
                        const k = this.kegs[i];
                        if (!k) continue;
                        if (k.detonating) {
                            k.detonateTimer -= dt;
                            if (k.detonateTimer <= 0) {
                                this.detonateKegNow(k, damagedChampsInChain);
                            }
                        } else if (k.hp > 1) {
                            k.decayTimer += dt;
                            if (k.decayTimer >= k.decayInterval) {
                                k.decayTimer -= k.decayInterval;
                                k.hp--;
                                this.audio.playKegTick(k.hp);
                                this.emitSfx(k.hp === 2 ? "keg_tick_2" : "keg_tick_1");
                            }
                        }
                    }

                    // Update Parrrley Bullets
                    for (let i = this.bullets.length - 1; i >= 0; i--) {
                        const b = this.bullets[i];
                        if (!b.active) {
                            this.bullets.splice(i, 1);
                            continue;
                        }
                        let tx = b.tx;
                        let ty = b.ty;
                        let targetKeg: InternalKeg | undefined;
                        const targetChamp = b.team === "blue" ? this.bot : this.player;

                        if (b.targetType === "keg") {
                            targetKeg = this.kegs.find((k) => k.id === b.targetId);
                            if (targetKeg) {
                                tx = targetKeg.x;
                                ty = targetKeg.y;
                            }
                        } else {
                            tx = targetChamp.x;
                            ty = targetChamp.y;
                        }

                        const dx = tx - b.x;
                        const dy = ty - b.y;
                        const dist = Math.hypot(dx, dy);
                        const step = b.speed * dt;

                        if (dist <= step + 10) {
                            b.active = false;
                            const attacker = b.team === "blue" ? this.player : this.bot;
                            if (b.targetType === "keg" && targetKeg) {
                                this.hitKeg(targetKeg, attacker, true);
                            } else if (b.targetType === "champ") {
                                const dmg = 165;
                                this.audio.playCutlassSlash(false);
                                this.emitSfx("slash");
                                this.applyDamage(attacker, targetChamp, dmg);
                                this.emitBurst(targetChamp.x, targetChamp.y, 0xffca28, 16, 180, 4, 0.3);
                                this.emitFloatingText(
                                    targetChamp.x,
                                    targetChamp.y - 28,
                                    `🔫 -${dmg}`,
                                    0xffea00,
                                    16,
                                );
                            }
                            this.bullets.splice(i, 1);
                        } else {
                            b.x += (dx / dist) * step;
                            b.y += (dy / dist) * step;
                        }
                    }
                }
            }

            // Host broadcasts state at ~30Hz
            if (this.networkRole === "host") {
                this.syncTimer += dt;
                if (this.syncTimer >= 0.033) {
                    this.syncTimer = 0;
                    this.onBroadcastSyncState?.(this.exportSyncState());
                }
            }
        }

        // Render Three.js 3D Scene
        this.threeScene.render(dt, elapsedSec, this.player, this.bot, this.kegs, this.bullets);

        // Prepare PixiJS 2D Overlay Data
        const worldToScreen = (wx: number, wy: number, wz = 0) => this.threeScene.worldToScreen(wx, wy, wz);

        const champBars: Array<PixiChampionBarData> = [this.player, this.bot].map((c) => {
            const badges: Array<{ text: string; color: number }> = [];
            if (c.passiveReady) badges.push({ text: "🔥 THỬ LỬA", color: 0xffab00 });
            if (c.slowTimer > 0) badges.push({ text: "❄️ LÀM CHẬM", color: 0x80d8ff });
            if (c.ghostTimer > 0) badges.push({ text: "👻 TĂNG TỐC", color: 0x69f0ae });
            return {
                id: c.id,
                name: c.name,
                team: c.team,
                hp: c.hp,
                maxHp: c.maxHp,
                lagHp: c.lagHp,
                screenPos: worldToScreen(c.x, c.y, 64),
                badges,
            };
        });

        const kegBars: Array<PixiKegBarData> = this.kegs.map((k) => ({
            id: k.id,
            team: k.team,
            hp: k.hp,
            maxHp: k.maxHp,
            decayProgress: k.decayTimer / k.decayInterval,
            detonating: k.detonating,
            screenPos: worldToScreen(k.x, k.y, 44),
            radiusEdgeScreenPos: worldToScreen(k.x + this.KEG_RADIUS, k.y, 2),
        }));

        const chainLinksScreen: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }> = [];
        const mouseScreen = worldToScreen(this.mouseX, this.mouseY, 2);
        const mouseRadiusEdgeScreen = worldToScreen(this.mouseX + this.KEG_RADIUS, this.mouseY, 2);
        for (const k of this.kegs) {
            if (!k.detonating && Math.hypot(k.x - this.mouseX, k.y - this.mouseY) <= this.KEG_CHAIN_DIST) {
                chainLinksScreen.push({
                    from: mouseScreen,
                    to: worldToScreen(k.x, k.y, 2),
                });
            }
        }

        this.pixiOverlay.renderFrame(dt, worldToScreen, champBars, kegBars, {
            mode: "gangplank",
            showKegPreview:
                this.showKegPreview &&
                !this.gameOverState &&
                this.networkRole !== "spectator",
            mouseScreen,
            mouseRadiusEdgeScreen,
            canChain: chainLinksScreen.length > 0,
            chainLinksScreen,
        });

        // Throttled React HUD state update (~15fps)
        this.hudSyncTimer += dt;
        if (this.hudSyncTimer >= 0.065) {
            this.hudSyncTimer = 0;
            this.emitHud();
        }
    }

    private emitHud() {
        // If guest, bottom HUD shows Red Champion (this.bot) stats
        const isGuest = this.networkRole === "guest";
        const hero = isGuest ? this.bot : this.player;

        const mins = String(Math.floor(this.matchTime / 60)).padStart(2, "0");
        const secs = String(Math.floor(this.matchTime % 60)).padStart(2, "0");

        const snapshot: HudSnapshot = {
            mode: "gangplank",
            champName: isGuest ? this.bot.name : "Gangplank",
            champTitle: isGuest ? "Hải Tặc Đỏ" : "Hiểm Họa Vùng Saltwater",
            champAvatarUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/champion/Gangplank.png",
            hp: Math.ceil(hero.hp),
            maxHp: hero.maxHp,
            lagHp: Math.ceil(hero.lagHp),
            hpRegenText: `+${hero.hpRegen}/s`,
            passiveReady: hero.passiveReady,
            blueChampLabel:
                this.networkRole === "host"
                    ? `${this.player.name} (BẠN - HOST)`
                    : this.networkRole === "guest"
                      ? `${this.player.name} (CHỦ PHÒNG)`
                      : `${this.player.name} (HOST)`,
            redChampLabel:
                this.networkRole === "guest"
                    ? `${this.bot.name} (BẠN - P2)`
                    : this.networkRole === "host"
                      ? `${this.bot.name} (P2)`
                      : this.bot.name,
            blueScore: this.blueScore,
            redScore: this.redScore,
            maxScore: this.maxScore,
            matchTimeFormatted: `${mins}:${secs}`,
            subbarLeft: hero.passiveReady
                ? "🔥 Nội Tại: Thử Lửa Sẵn Sàng"
                : `⏳ Hồi Thử Lửa: ${hero.passiveCd.toFixed(1)}s`,
            subbarRightLabel: "Thùng kích nổ",
            subbarRightValue: `${this.stats.barrelsDetonated}`,
            telemetry: [
                { label: "Thùng đã đặt", value: `${this.stats.barrelsPlaced}` },
                { label: "Chuỗi nổ liên hoàn", value: `${this.stats.chainCombos}` },
                { label: "Phantom Barrel", value: `${this.stats.phantomCombos}` },
                { label: "Phá thùng địch", value: `${this.stats.barrelsDefused}` },
                { label: "Sát thương", value: `${Math.round(this.stats.damageDealt)}` },
            ],
            skills: {
                passive: {
                    name: "Thử Lửa (Trial by Fire)",
                    iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/passive/Gangplank_Passive.png",
                    ready: hero.passiveReady,
                    tooltipTitle: "Thử Lửa — Trial by Fire [Nội Tại]",
                    tooltipDesc:
                        "Đòn chém cận chiến gây thêm 130 Sát thương chuẩn và tăng 35% Tốc chạy. Phá nổ Thùng Thuốc Súng sẽ lập tức hồi lại Nội Tại!",
                },
                primary: [
                    {
                        key: "Q",
                        name: "Đàm Phán",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/GangplankQWrapper.png",
                        fallbackEmoji: "🔫",
                        cdRemaining: hero.qCd,
                        cdMax: hero.qMaxCd,
                        ready: hero.qCd <= 0,
                        tooltipTitle: "Đàm Phán — Parrrley [Q]",
                        tooltipCost: `Tầm bắn: 335 • Hồi chiêu: ${hero.qMaxCd}s`,
                        tooltipDesc:
                            "Bắn súng lục hải tặc vào Thùng Thuốc Súng (1 máu) hoặc Tướng địch gần con trỏ chuột (165 sát thương).",
                        tooltipHighlight:
                            "★ Mẹo Phantom Barrel: Bấm Q vào thùng ở ngoài tầm bắn ➔ đặt nhanh E2 ngay khoảnh khắc đạn bay!",
                    },
                    {
                        key: "W",
                        name: "Bổ Sung Vitamin",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/GangplankW.png",
                        fallbackEmoji: "🍊",
                        cdRemaining: hero.wCd,
                        cdMax: hero.wMaxCd,
                        ready: hero.wCd <= 0,
                        tooltipTitle: "Bổ Sung Vitamin [W]",
                        tooltipCost: "Hồi chiêu: 11s",
                        tooltipDesc:
                            "Ăn Cam Đỏ Bilgewater giúp hóa giải Làm Chậm ngay lập tức và hồi lại 150 + 15% Máu đã mất.",
                    },
                    {
                        key: "E",
                        name: "Thùng Thuốc Súng",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/GangplankE.png",
                        fallbackEmoji: "🛢️",
                        cdRemaining: hero.kegs === 0 ? hero.kegRechargeTime - hero.kegRechargeTimer : 0,
                        cdMax: hero.kegRechargeTime,
                        ammo: hero.kegs,
                        maxAmmo: hero.maxKegs,
                        ready: hero.kegs > 0,
                        tooltipTitle: "Thùng Thuốc Súng — Powder Keg [E]",
                        tooltipCost: `Tích trữ tối đa: 5 Thùng • Sạc: ${hero.kegRechargeTime}s`,
                        tooltipDesc:
                            "Đặt Thùng Thuốc Súng tại chuột (máu tự rút 3 ➔ 2 ➔ 1 sau mỗi 0.55s). Khi còn 1 máu, bắn Q hoặc chém A để kích nổ chuỗi thùng gây 310+ Sát thương & làm chậm 60%!",
                        tooltipHighlight:
                            "★ Đối thủ có thể canh thùng xuống 1 máu để bắn/chém PHÁ THÙNG trước bạn!",
                    },
                ],
                summoners: [
                    {
                        key: "D",
                        name: "Tăng Tốc",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/SummonerHaste.png",
                        fallbackEmoji: "👻",
                        cdRemaining: hero.ghostCd,
                        cdMax: hero.ghostMaxCd,
                        ready: hero.ghostCd <= 0,
                        tooltipTitle: "Tăng Tốc [D]",
                        tooltipCost: "Hồi chiêu: 18s",
                        tooltipDesc: "Tăng 45% Tốc độ Di chuyển trong 3.5 giây.",
                    },
                    {
                        key: "F",
                        name: "Tốc Biến",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/SummonerFlash.png",
                        fallbackEmoji: "⚡",
                        cdRemaining: hero.flashCd,
                        cdMax: hero.flashMaxCd,
                        ready: hero.flashCd <= 0,
                        tooltipTitle: "Tốc Biến [F]",
                        tooltipCost: "Hồi chiêu: 20s",
                        tooltipDesc: "Dịch chuyển tức thời về phía con trỏ chuột.",
                    },
                ],
            },
            killBanner: this.killBannerState,
            gameOver: this.gameOverState,
        };

        this.onHudUpdate(snapshot);
    }

    public dispose() {
        this.disposed = true;
        cancelAnimationFrame(this.rafId);
        this.pixiOverlay.dispose();
        this.threeScene.dispose();
    }
}

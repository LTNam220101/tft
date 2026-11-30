import { ArcadeAudioEngine } from "./audio";
import { PixiHudOverlay, type PixiChampionBarData } from "./pixiOverlay";
import { MundoThreeScene, type MundoCleaverState } from "./threeMundoScene";
import type {
    BotDifficulty,
    ControlMode,
    GameOverState,
    HudSnapshot,
    KillBannerState,
    MundoSyncState,
    NetworkRole,
    RemoteInputAction,
    RemoteVfxEvent,
    RemoteVfxSfxName,
} from "./types";

interface InternalCleaver extends MundoCleaverState {
    vx: number;
    vy: number;
    speed: number;
    radius: number;
    traveled: number;
    maxDist: number;
}

class MundoChampion {
    public id: string;
    public name: string;
    public team: "blue" | "red";
    public x: number;
    public y: number;
    public spawnX: number;
    public spawnY: number;
    public radius = 26;

    public maxHp = 1350;
    public hp = 1350;
    public lagHp = 1350;
    public hpRegen = 15;

    public baseSpeed = 248;
    public vx = 0;
    public vy = 0;
    public targetX: number;
    public targetY: number;
    public facingAngle: number;

    public qCd = 0;
    public qMaxCd = 3.2;
    public qCost = 65;
    public qRange = 610;
    public throwAnimTimer = 0;

    public ghostCd = 0;
    public ghostMaxCd = 16.0;
    public ghostTimer = 0;

    public flashCd = 0;
    public flashMaxCd = 20.0;

    public slowTimer = 0;
    public slowFactor = 0.4;
    public riverBurnTick = 0;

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
        if (this.ghostTimer > 0) spd *= 1.45;
        if (this.slowTimer > 0) spd *= 1 - this.slowFactor;
        if (this.isAcrossRiver()) spd *= 0.72;
        return spd;
    }

    public isAcrossRiver(): boolean {
        return this.team === "blue" ? this.x > 542 : this.x < 518;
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
        this.throwAnimTimer = 0;
        this.ghostTimer = 0;
        this.slowTimer = 0;
        this.riverBurnTick = 0;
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
        if (this.ghostCd > 0) this.ghostCd = Math.max(0, this.ghostCd - dt);
        if (this.flashCd > 0) this.flashCd = Math.max(0, this.flashCd - dt);
        if (this.ghostTimer > 0) this.ghostTimer = Math.max(0, this.ghostTimer - dt);
        if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
        if (this.throwAnimTimer > 0) this.throwAnimTimer = Math.max(0, this.throwAnimTimer - dt);

        if (this.isAcrossRiver()) {
            this.hp = Math.max(1, this.hp - 85 * dt);
            this.riverBurnTick += dt;
        } else {
            this.riverBurnTick = 0;
        }

        const spd = this.currentSpeed;
        if (isKeyboardMove) {
            const len = Math.hypot(kbDir.x, kbDir.y);
            if (len > 0.01) {
                this.vx = (kbDir.x / len) * spd;
                this.vy = (kbDir.y / len) * spd;
                this.x += this.vx * dt;
                this.y += this.vy * dt;
                if (this.throwAnimTimer <= 0) {
                    this.facingAngle = Math.atan2(this.vy, this.vx);
                }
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
                if (this.throwAnimTimer <= 0) {
                    this.facingAngle = Math.atan2(dy, dx);
                }
            } else {
                this.vx = 0;
                this.vy = 0;
            }
        }

        // Clamp inside Baron Pit ellipse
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

export class MundoArenaEngine {
    private threeScene: MundoThreeScene;
    private pixiOverlay: PixiHudOverlay;
    private audio: ArcadeAudioEngine;
    private onHudUpdate: (snapshot: HudSnapshot) => void;

    public botDifficulty: BotDifficulty = "gold";
    public controlMode: ControlMode = "moba";
    public smartcast = true;
    private aimingQ = false;

    // Multiplayer Networking
    public networkRole: NetworkRole = "local";
    public hasGuestPlayer = false;
    public onSendGuestInput?: (action: RemoteInputAction) => void;
    public onBroadcastSyncState?: (st: MundoSyncState) => void;
    public onBroadcastVfx?: (vfx: RemoteVfxEvent) => void;

    private guestMouseX = 800;
    private guestMouseY = 310;
    private guestKeys: Record<string, boolean> = {};

    public getGuestMousePos() {
        return { x: this.guestMouseX, y: this.guestMouseY };
    }
    private syncSeq = 0;
    private syncTimer = 0;

    private player = new MundoChampion("player", "Dr. Mundo Xanh", "blue", 260, 310);
    private bot = new MundoChampion("bot", "Corporate Mundo (AI)", "red", 800, 310);

    private cleavers: Array<InternalCleaver> = [];
    private nextCleaverId = 1;

    private blueScore = 0;
    private redScore = 0;
    private maxScore = 3;
    private matchTime = 0;
    private roundResetTimer = 0;
    private gameOverState: GameOverState | null = null;
    private killBannerState: KillBannerState | null = null;
    private killBannerTimer = 0;

    private stats = {
        cleaversThrown: 0,
        cleaversHit: 0,
        cleaversDodged: 0,
        damageDealt: 0,
    };

    private mouseX = 530;
    private mouseY = 310;
    private keys: Record<string, boolean> = {};
    private botMoveTimer = 0;
    private botShootTimer = 0.5;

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
        this.threeScene = new MundoThreeScene(container);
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
            this.bot.name = "Corporate Mundo (AI)";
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
            this.player.qMaxCd = 1.4;
        } else {
            this.player.qMaxCd = 3.2;
        }
        this.emitHud();
    }

    public setControlMode(mode: ControlMode) {
        this.controlMode = mode;
    }

    public setSmartcast(enabled: boolean) {
        this.smartcast = enabled;
        if (enabled) this.aimingQ = false;
        this.emitHud();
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
            if (this.aimingQ && button === 0) {
                this.aimingQ = false;
            }
            this.onSendGuestInput?.({
                kind: "mousedown",
                button,
                wx: this.mouseX,
                wy: this.mouseY,
                controlMode: this.controlMode,
                smartcast: this.smartcast,
            });
            if (button === 2) {
                this.threeScene.showMoveMarker(this.mouseX, this.mouseY);
            }
            return;
        }

        if (this.networkRole === "spectator") return;

        // Local / Host controlling Blue Player
        if (button === 2) {
            this.aimingQ = false;
            if (this.controlMode === "moba") {
                this.player.targetX = this.mouseX;
                this.player.targetY = this.mouseY;
                this.threeScene.showMoveMarker(this.mouseX, this.mouseY);
            } else {
                this.castCleaverQ(this.player, this.mouseX, this.mouseY);
            }
        } else if (button === 0) {
            if (this.aimingQ) {
                this.aimingQ = false;
                this.castCleaverQ(this.player, this.mouseX, this.mouseY);
                return;
            }
            if (this.controlMode === "wasd") {
                this.castCleaverQ(this.player, this.mouseX, this.mouseY);
            } else {
                this.player.targetX = this.mouseX;
                this.player.targetY = this.mouseY;
                this.threeScene.showMoveMarker(this.mouseX, this.mouseY);
            }
        }
    }

    public handleKeyDown(keyLower: string) {
        this.keys[keyLower] = true;
        if (keyLower === "escape") {
            this.aimingQ = false;
            return;
        }
        if (this.gameOverState || this.roundResetTimer > 0) return;

        if (this.networkRole === "guest") {
            if ((keyLower === "q" || keyLower === " ") && !this.smartcast) {
                this.aimingQ = !this.aimingQ;
                this.emitHud();
            }
            this.onSendGuestInput?.({
                kind: "keydown",
                key: keyLower,
                wx: this.mouseX,
                wy: this.mouseY,
                controlMode: this.controlMode,
                smartcast: this.smartcast,
            });
            return;
        }

        if (this.networkRole === "spectator") return;

        // Local / Host controlling Blue Player
        if (keyLower === "q" || keyLower === " ") {
            if (this.smartcast) {
                this.castCleaverQ(this.player, this.mouseX, this.mouseY);
            } else if (this.player.qCd <= 0) {
                this.aimingQ = !this.aimingQ;
                this.emitHud();
            }
        } else if (keyLower === "d") {
            this.aimingQ = false;
            this.castGhost(this.player);
        } else if (keyLower === "f") {
            this.aimingQ = false;
            this.castFlash(this.player, this.mouseX, this.mouseY);
        } else if (keyLower === "s") {
            this.aimingQ = false;
            this.player.targetX = this.player.x;
            this.player.targetY = this.player.y;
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
            if (slotKey === "Q" && !this.smartcast) {
                this.aimingQ = !this.aimingQ;
                this.emitHud();
            }
            this.onSendGuestInput?.({
                kind: "skill_hud",
                slotKey,
                wx: this.mouseX,
                wy: this.mouseY,
                smartcast: this.smartcast,
            });
            return;
        }

        if (this.networkRole === "spectator") return;

        if (slotKey === "Q") {
            if (this.smartcast) {
                this.castCleaverQ(this.player, this.mouseX, this.mouseY);
            } else if (this.player.qCd <= 0) {
                this.aimingQ = !this.aimingQ;
                this.emitHud();
            }
        } else if (slotKey === "D") {
            this.castGhost(this.player);
        } else if (slotKey === "F") {
            this.castFlash(this.player, this.mouseX, this.mouseY);
        }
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
                if (action.controlMode === "moba") {
                    this.bot.targetX = action.wx;
                    this.bot.targetY = action.wy;
                    this.threeScene.showMoveMarker(action.wx, action.wy);
                } else {
                    this.castCleaverQ(this.bot, action.wx, action.wy);
                }
            } else if (action.button === 0) {
                if (action.controlMode === "wasd" || !action.smartcast) {
                    this.castCleaverQ(this.bot, action.wx, action.wy);
                } else {
                    this.bot.targetX = action.wx;
                    this.bot.targetY = action.wy;
                    this.threeScene.showMoveMarker(action.wx, action.wy);
                }
            }
        } else if (action.kind === "keydown") {
            this.guestKeys[action.key] = true;
            this.guestMouseX = action.wx;
            this.guestMouseY = action.wy;
            const k = action.key;
            if (k === "q" || k === " ") {
                this.castCleaverQ(this.bot, action.wx, action.wy);
            } else if (k === "d") {
                this.castGhost(this.bot);
            } else if (k === "f") {
                this.castFlash(this.bot, action.wx, action.wy);
            } else if (k === "s") {
                this.bot.targetX = this.bot.x;
                this.bot.targetY = this.bot.y;
            }
        } else if (action.kind === "keyup") {
            this.guestKeys[action.key] = false;
        } else if (action.kind === "skill_hud") {
            if (action.slotKey === "Q") {
                this.castCleaverQ(this.bot, action.wx, action.wy);
            } else if (action.slotKey === "D") {
                this.castGhost(this.bot);
            } else if (action.slotKey === "F") {
                this.castFlash(this.bot, action.wx, action.wy);
            }
        }
    }

    public exportSyncState(): MundoSyncState {
        return {
            mode: "mundo",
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
                throwAnimTimer: this.player.throwAnimTimer,
                ghostCd: this.player.ghostCd,
                ghostMaxCd: this.player.ghostMaxCd,
                ghostTimer: this.player.ghostTimer,
                flashCd: this.player.flashCd,
                flashMaxCd: this.player.flashMaxCd,
                slowTimer: this.player.slowTimer,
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
                throwAnimTimer: this.bot.throwAnimTimer,
                ghostCd: this.bot.ghostCd,
                ghostMaxCd: this.bot.ghostMaxCd,
                ghostTimer: this.bot.ghostTimer,
                flashCd: this.bot.flashCd,
                flashMaxCd: this.bot.flashMaxCd,
                slowTimer: this.bot.slowTimer,
            },
            cleavers: this.cleavers.map((c) => ({
                id: c.id,
                x: c.x,
                y: c.y,
                vx: c.vx,
                vy: c.vy,
                rotation: c.rotation,
                team: c.team,
                active: c.active,
            })),
        };
    }

    public applyRemoteSyncState(st: MundoSyncState) {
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

        // Cleavers
        this.cleavers = st.cleavers.map((c) => ({
            ...c,
            speed: 780,
            radius: 17,
            traveled: 0,
            maxDist: 610,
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
        } else if (vfx.kind === "sfx") {
            if (vfx.sfx === "throw") this.audio.playThrow();
            else if (vfx.sfx === "hit") this.audio.playHit();
            else if (vfx.sfx === "flash") this.audio.playFlash();
            else if (vfx.sfx === "ghost") this.audio.playGhost();
            else if (vfx.sfx === "kill") this.audio.playKill();
            else if (vfx.sfx === "victory") this.audio.playVictory();
            else if (vfx.sfx === "defeat") this.audio.playDefeat();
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

    private castCleaverQ(caster: MundoChampion, tx: number, ty: number) {
        if (caster.qCd > 0) return;
        const dx = tx - caster.x;
        const dy = ty - caster.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1) return;

        const ang = Math.atan2(dy, dx);
        caster.facingAngle = ang;
        caster.qCd = caster.qMaxCd;
        caster.throwAnimTimer = 0.25;
        caster.hp = Math.max(1, caster.hp - caster.qCost);

        const speed = 780;
        const spawnDist = caster.radius + 14;
        this.cleavers.push({
            id: this.nextCleaverId++,
            x: caster.x + Math.cos(ang) * spawnDist,
            y: caster.y + Math.sin(ang) * spawnDist,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            speed,
            radius: 17,
            rotation: 0,
            team: caster.team,
            traveled: 0,
            maxDist: caster.qRange,
            active: true,
        });

        if (caster.id === "player") {
            this.stats.cleaversThrown++;
        }
        this.audio.playThrow();
        this.emitSfx("throw");

        this.emitBurst(
            caster.x + Math.cos(ang) * 28,
            caster.y + Math.sin(ang) * 28,
            0x00e676,
            10,
            120,
            3.5,
            0.25,
        );
        this.emitHud();
    }

    private castGhost(caster: MundoChampion) {
        if (caster.ghostCd > 0) return;
        caster.ghostCd = caster.ghostMaxCd;
        caster.ghostTimer = 3.5;
        this.audio.playGhost();
        this.emitSfx("ghost");
        this.emitShockwave(caster.x, caster.y, 68, 0x00e5ff, 3, 0.35);
        this.emitFloatingText(caster.x, caster.y - 28, "👻 TỐC HÀNH!", 0x80d8ff, 14);
        this.emitHud();
    }

    private castFlash(caster: MundoChampion, tx: number, ty: number) {
        if (caster.flashCd > 0) return;
        caster.flashCd = caster.flashMaxCd;

        this.emitBurst(caster.x, caster.y, 0xffea00, 18, 190, 4, 0.32);
        this.emitShockwave(caster.x, caster.y, 58, 0xffea00, 3, 0.28);

        const dx = tx - caster.x;
        const dy = ty - caster.y;
        const dist = Math.hypot(dx, dy);
        const maxFlash = 195;
        const actual = Math.min(dist, maxFlash);
        const ang = dist > 1 ? Math.atan2(dy, dx) : caster.facingAngle;

        caster.x += Math.cos(ang) * actual;
        caster.y += Math.sin(ang) * actual;
        caster.targetX = caster.x;
        caster.targetY = caster.y;
        caster.facingAngle = ang;

        this.audio.playFlash();
        this.emitSfx("flash");
        this.emitBurst(caster.x, caster.y, 0xffea00, 20, 210, 4.5, 0.35);
        this.emitFloatingText(caster.x, caster.y - 28, "⚡ TỐC BIẾN!", 0xffea00, 14);
        this.emitHud();
    }

    private updateBotAI(dt: number) {
        const bot = this.bot;
        const player = this.player;

        if (this.botDifficulty === "dojo") {
            bot.hp = Math.max(400, bot.hp);
            this.botMoveTimer -= dt;
            if (this.botMoveTimer <= 0) {
                this.botMoveTimer = 1.4;
                bot.targetX = 760 + (Math.random() - 0.5) * 140;
                bot.targetY = 310 + (Math.random() - 0.5) * 240;
            }
            return;
        }

        const dodgeReaction =
            this.botDifficulty === "challenger" ? 0.95 : this.botDifficulty === "gold" ? 0.72 : 0.35;
        const leadFactor =
            this.botDifficulty === "challenger" ? 0.92 : this.botDifficulty === "gold" ? 0.65 : 0.25;
        const jitter =
            this.botDifficulty === "challenger" ? 10 : this.botDifficulty === "gold" ? 32 : 75;

        // Detect incoming player cleaver
        let urgentCleaver: InternalCleaver | null = null;
        let minImpactTime = 999;

        for (const c of this.cleavers) {
            if (!c.active || c.team === "red") continue;
            const rx = bot.x - c.x;
            const ry = bot.y - c.y;
            const cnx = c.vx / c.speed;
            const cny = c.vy / c.speed;
            const proj = rx * cnx + ry * cny;
            if (proj > 0 && proj < 420) {
                const perpDist = Math.abs(rx * -cny + ry * cnx);
                if (perpDist < bot.radius + c.radius + 26) {
                    const tImpact = proj / c.speed;
                    if (tImpact < minImpactTime) {
                        minImpactTime = tImpact;
                        urgentCleaver = c;
                    }
                }
            }
        }

        if (urgentCleaver && Math.random() < dodgeReaction) {
            const cnx = urgentCleaver.vx / urgentCleaver.speed;
            const cny = urgentCleaver.vy / urgentCleaver.speed;
            const perpX = -cny;
            const perpY = cnx;
            const side =
                (bot.x - urgentCleaver.x) * perpX + (bot.y - urgentCleaver.y) * perpY >= 0 ? 1 : -1;
            const dodgeX = Math.max(560, Math.min(930, bot.x + perpX * side * 135));
            const dodgeY = Math.max(95, Math.min(525, bot.y + perpY * side * 135));

            if (
                this.botDifficulty !== "bronze" &&
                minImpactTime < 0.18 &&
                bot.flashCd <= 0 &&
                bot.hp < bot.maxHp * 0.45
            ) {
                this.castFlash(bot, dodgeX, dodgeY);
            } else {
                bot.targetX = dodgeX;
                bot.targetY = dodgeY;
            }
        } else {
            this.botMoveTimer -= dt;
            if (this.botMoveTimer <= 0) {
                this.botMoveTimer = this.botDifficulty === "challenger" ? 0.28 : 0.48;
                bot.targetX = 610 + Math.random() * 290;
                bot.targetY = 110 + Math.random() * 400;
            }
        }

        this.botShootTimer -= dt;
        if (bot.qCd <= 0 && this.botShootTimer <= 0) {
            const dist = Math.hypot(player.x - bot.x, player.y - bot.y);
            const tTravel = dist / 780;
            const predX = player.x + player.vx * tTravel * leadFactor + (Math.random() - 0.5) * jitter;
            const predY = player.y + player.vy * tTravel * leadFactor + (Math.random() - 0.5) * jitter;
            this.castCleaverQ(bot, predX, predY);
            this.botShootTimer = this.botDifficulty === "challenger" ? 0.12 : 0.4;
        }
    }

    private handleRoundKill(killer: MundoChampion, victim: MundoChampion) {
        if (killer.team === "blue") this.blueScore++;
        else this.redScore++;

        this.audio.playKill();
        this.emitSfx("kill");
        this.emitBurst(victim.x, victim.y, 0x00e676, 34, 280, 5.5, 0.55);
        this.emitShockwave(victim.x, victim.y, 110, 0xffea00, 4, 0.42);

        const isFirstBlood = this.blueScore + this.redScore === 1;
        this.killBannerState = {
            visible: true,
            title: isFirstBlood
                ? "CHIẾN CÔNG ĐẦU!"
                : killer.team === "blue"
                  ? "MUNDO NÉM QUÁ CHUẨN!"
                  : "BỊ ĐỐI THỦ HẠ GỤC!",
            subtitle: `${killer.name} thống trị Hang Baron (${this.blueScore} - ${this.redScore})`,
            emblem: "🪓",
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
        this.cleavers.length = 0;
        this.aimingQ = false;
        this.player.resetForRound();
        this.bot.resetForRound();
        if (this.botDifficulty === "dojo") {
            this.player.qMaxCd = 1.4;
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

        const acc =
            this.stats.cleaversThrown > 0
                ? Math.round((this.stats.cleaversHit / this.stats.cleaversThrown) * 100)
                : 0;
        const mins = Math.floor(this.matchTime / 60);
        const secs = Math.floor(this.matchTime % 60);
        const grade = acc >= 55 && playerWon ? "S+" : playerWon ? "A+" : "B";

        this.gameOverState = {
            visible: true,
            victory: playerWon,
            title: playerWon ? "🪓 CHIẾN THẮNG!" : "💀 THẤT BẠI!",
            subtitle: playerWon
                ? "MUNDO ĐI TỚI NƠI HẮN THÍCH!"
                : "CORPORATE MUNDO ĐÃ THÂU TÓM HANG BARON",
            grade,
            durationFormatted: `${mins}p ${secs}s`,
            stats: [
                { label: "Tỉ số chung cuộc", value: `${this.blueScore} - ${this.redScore}` },
                {
                    label: "Độ chính xác Q",
                    value: `${acc}% (${this.stats.cleaversHit}/${this.stats.cleaversThrown})`,
                },
                { label: "Số dao né thành công", value: `${this.stats.cleaversDodged} dao` },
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
            cleaversThrown: 0,
            cleaversHit: 0,
            cleaversDodged: 0,
            damageDealt: 0,
        };
        this.pixiOverlay.clearAllVfx();
        this.startNextRound();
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
                    if (this.player.riverBurnTick >= 0.4) {
                        this.player.riverBurnTick = 0;
                        this.emitFloatingText(
                            this.player.x,
                            this.player.y - 32,
                            "🔥 VƯỢT SÔNG!",
                            0xff6d00,
                            14,
                        );
                    }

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

                    if (this.bot.riverBurnTick >= 0.4) {
                        this.bot.riverBurnTick = 0;
                        this.emitFloatingText(
                            this.bot.x,
                            this.bot.y - 32,
                            "🔥 VƯỢT SÔNG!",
                            0xff6d00,
                            14,
                        );
                    }

                    for (let i = this.cleavers.length - 1; i >= 0; i--) {
                        const c = this.cleavers[i];
                        if (!c.active) {
                            this.cleavers.splice(i, 1);
                            continue;
                        }

                        const stepX = c.vx * dt;
                        const stepY = c.vy * dt;
                        c.x += stepX;
                        c.y += stepY;
                        c.traveled += Math.hypot(stepX, stepY);
                        c.rotation += 18 * dt;

                        const target = c.team === "blue" ? this.bot : this.player;
                        const attacker = c.team === "blue" ? this.player : this.bot;

                        if (Math.hypot(c.x - target.x, c.y - target.y) <= c.radius + target.radius) {
                            c.active = false;
                            const dmg = Math.max(210, Math.round(target.hp * 0.26));
                            target.hp = Math.max(0, target.hp - dmg);
                            target.slowTimer = 1.8;

                            attacker.hp = Math.min(attacker.maxHp, attacker.hp + 115);
                            attacker.qCd = Math.max(0, attacker.qCd - 0.6);

                            if (attacker.id === "player") {
                                this.stats.cleaversHit++;
                                this.stats.damageDealt += dmg;
                            }

                            this.audio.playHit();
                            this.emitSfx("hit");
                            this.emitBurst(target.x, target.y, 0xff1744, 22, 230, 4.5, 0.38);
                            this.emitBurst(target.x, target.y, 0x00e676, 12, 160, 4, 0.32);
                            this.emitShockwave(target.x, target.y, 62, 0xff5252, 3.5, 0.3);
                            this.emitFloatingText(target.x, target.y - 30, `🪓 -${dmg}`, 0xff5252, 19);
                            this.emitFloatingText(
                                attacker.x,
                                attacker.y - 28,
                                "+115 HP",
                                0x69f0ae,
                                14,
                            );

                            this.cleavers.splice(i, 1);
                            if (target.hp <= 0) {
                                this.handleRoundKill(attacker, target);
                                break;
                            }
                            continue;
                        }

                        if (c.traveled >= c.maxDist) {
                            c.active = false;
                            if (c.team === "red" && Math.hypot(c.x - this.player.x, c.y - this.player.y) < 220) {
                                this.stats.cleaversDodged++;
                            }
                            this.emitBurst(c.x, c.y, 0x90a4ae, 7, 80, 3, 0.22);
                            this.cleavers.splice(i, 1);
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
        this.threeScene.render(dt, elapsedSec, this.player, this.bot, this.cleavers);

        // Prepare PixiJS 2D Overlay Data
        const worldToScreen = (wx: number, wy: number, wz = 0) => this.threeScene.worldToScreen(wx, wy, wz);

        const champBars: Array<PixiChampionBarData> = [this.player, this.bot].map((c) => {
            const badges: Array<{ text: string; color: number }> = [];
            if (c.slowTimer > 0) badges.push({ text: "❄️ LÀM CHẬM 40%", color: 0x80d8ff });
            if (c.ghostTimer > 0) badges.push({ text: "👻 TỐC HÀNH", color: 0x69f0ae });
            if (c.isAcrossRiver()) badges.push({ text: "🔥 VƯỢT SÔNG", color: 0xff6d00 });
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

        // Build Mundo Q skillshot corridor in 3D-projected screen space when aimingQ is active
        const isGuest = this.networkRole === "guest";
        const aimingChamp = isGuest ? this.bot : this.player;
        const showCorridor =
            !this.smartcast &&
            this.aimingQ &&
            !this.gameOverState &&
            this.networkRole !== "spectator";
        let aimGuide = { mode: "mundo" as const, showMundoCorridor: false };

        if (showCorridor) {
            const p = aimingChamp;
            const ang = Math.atan2(this.mouseY - p.y, this.mouseX - p.x);
            const perpX = -Math.sin(ang);
            const perpY = Math.cos(ang);
            const halfW = 19;
            const range = p.qRange;
            const endX = p.x + Math.cos(ang) * range;
            const endY = p.y + Math.sin(ang) * range;
            const tipBaseX = p.x + Math.cos(ang) * (range - 28);
            const tipBaseY = p.y + Math.sin(ang) * (range - 28);

            aimGuide = {
                mode: "mundo" as const,
                showMundoCorridor: true,
                casterScreen: worldToScreen(p.x, p.y, 6),
                endScreen: worldToScreen(endX, endY, 6),
                leftStartScreen: worldToScreen(p.x + perpX * halfW, p.y + perpY * halfW, 6),
                leftEndScreen: worldToScreen(tipBaseX + perpX * halfW, tipBaseY + perpY * halfW, 6),
                rightStartScreen: worldToScreen(p.x - perpX * halfW, p.y - perpY * halfW, 6),
                rightEndScreen: worldToScreen(tipBaseX - perpX * halfW, tipBaseY - perpY * halfW, 6),
                tipLeftScreen: worldToScreen(tipBaseX + perpX * (halfW + 10), tipBaseY + perpY * (halfW + 10), 6),
                tipRightScreen: worldToScreen(
                    tipBaseX - perpX * (halfW + 10),
                    tipBaseY - perpY * (halfW + 10),
                    6,
                ),
                targetLockedScreen: null,
            } as typeof aimGuide;
        }

        this.pixiOverlay.renderFrame(dt, worldToScreen, champBars, [], aimGuide);

        this.hudSyncTimer += dt;
        if (this.hudSyncTimer >= 0.065) {
            this.hudSyncTimer = 0;
            this.emitHud();
        }
    }

    private emitHud() {
        const isGuest = this.networkRole === "guest";
        const p = isGuest ? this.bot : this.player;

        const mins = String(Math.floor(this.matchTime / 60)).padStart(2, "0");
        const secs = String(Math.floor(this.matchTime % 60)).padStart(2, "0");
        const acc =
            this.stats.cleaversThrown > 0
                ? Math.round((this.stats.cleaversHit / this.stats.cleaversThrown) * 100)
                : 0;

        const snapshot: HudSnapshot = {
            mode: "mundo",
            champName: isGuest ? this.bot.name : "Dr. Mundo",
            champTitle: isGuest ? "Corporate Mundo" : "Cuồng Nhân Xứ Zaun",
            champAvatarUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/champion/DrMundo.png",
            hp: Math.ceil(p.hp),
            maxHp: p.maxHp,
            lagHp: Math.ceil(p.lagHp),
            hpRegenText: `+${p.hpRegen}/s`,
            passiveReady: true,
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
            subbarLeft: "🧪 Nội Tại: Đi Tới Nơi Hắn Thích",
            subbarRightLabel: "Độ chính xác Q",
            subbarRightValue: `${acc}%`,
            telemetry: [
                { label: "Chính xác Q", value: `${acc}%` },
                { label: "Trúng / Ném", value: `${this.stats.cleaversHit}/${this.stats.cleaversThrown}` },
                { label: "Dao đã né", value: `${this.stats.cleaversDodged}` },
                { label: "Sát thương", value: `${Math.round(this.stats.damageDealt)}` },
            ],
            skills: {
                passive: {
                    name: "Đi Tới Nơi Hắn Thích",
                    iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/passive/DrMundo_P.png",
                    ready: true,
                    tooltipTitle: "Đi Tới Nơi Hắn Thích [Nội Tại]",
                    tooltipDesc: "Hồi phục máu liên tục mỗi giây. Ném trúng Cưa Nhiễm Khuẩn được hồi lại 115 Máu.",
                },
                primary: [
                    {
                        key: "Q",
                        name: "Cưa Nhiễm Khuẩn",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/DrMundoQ.png",
                        fallbackEmoji: "🪓",
                        cdRemaining: p.qCd,
                        cdMax: p.qMaxCd,
                        costText: "65 HP",
                        ready: p.qCd <= 0,
                        active: this.aimingQ,
                        tooltipTitle: "Cưa Nhiễm Khuẩn — Infected Bonesaw [Q]",
                        tooltipCost: `Tiêu hao: 65 Máu • Hồi chiêu: ${p.qMaxCd}s`,
                        tooltipDesc:
                            "Phóng dao phay theo hướng chỉ định gây sát thương bằng 26% Máu hiện tại của mục tiêu (tối thiểu 210) và làm chậm 40%.",
                        tooltipHighlight: "★ Ném trúng tướng địch hồi lại 115 Máu và giảm hồi chiêu Q!",
                    },
                ],
                summoners: [
                    {
                        key: "D",
                        name: "Tốc Hành",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/SummonerHaste.png",
                        fallbackEmoji: "👻",
                        cdRemaining: p.ghostCd,
                        cdMax: p.ghostMaxCd,
                        ready: p.ghostCd <= 0,
                        tooltipTitle: "Tốc Hành [D]",
                        tooltipCost: "Hồi chiêu: 16s",
                        tooltipDesc: "Tăng 45% Tốc độ Di chuyển trong 3.5 giây.",
                    },
                    {
                        key: "F",
                        name: "Tốc Biến",
                        iconUrl: "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/spell/SummonerFlash.png",
                        fallbackEmoji: "⚡",
                        cdRemaining: p.flashCd,
                        cdMax: p.flashMaxCd,
                        ready: p.flashCd <= 0,
                        tooltipTitle: "Tốc Biến [F]",
                        tooltipCost: "Hồi chiêu: 20s",
                        tooltipDesc: "Dịch chuyển tức thời về phía con trỏ chuột để né dao hoặc truy sát.",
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

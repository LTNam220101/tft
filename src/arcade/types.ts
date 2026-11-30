export type ArcadeMode = "gangplank" | "mundo";
export type BotDifficulty = "dojo" | "bronze" | "gold" | "challenger";
export type ControlMode = "moba" | "wasd";
export type NetworkRole = "local" | "host" | "guest" | "spectator";

export interface RoomLobbyState {
    inRoom: boolean;
    roomId: string;
    role: NetworkRole;
    myName: string;
    hostName: string;
    guestName: string | null;
    spectatorCount: number;
    statusText: string;
    errorText: string | null;
    transportLabel: string;
}

export type RemoteInputAction =
    | {
          kind: "mousemove";
          wx: number;
          wy: number;
      }
    | {
          kind: "mousedown";
          button: number;
          wx: number;
          wy: number;
          controlMode: ControlMode;
          smartcast: boolean;
      }
    | {
          kind: "keydown";
          key: string;
          wx: number;
          wy: number;
          controlMode: ControlMode;
          smartcast: boolean;
      }
    | {
          kind: "keyup";
          key: string;
      }
    | {
          kind: "skill_hud";
          slotKey: string;
          wx: number;
          wy: number;
          smartcast: boolean;
      };

export type RemoteVfxSfxName =
    | "throw"
    | "hit"
    | "flash"
    | "ghost"
    | "kill"
    | "victory"
    | "defeat"
    | "parrrley"
    | "keg_place"
    | "keg_tick_2"
    | "keg_tick_1"
    | "keg_defuse"
    | "orange"
    | "slash"
    | "slash_passive";

export type RemoteVfxEvent =
    | {
          kind: "burst";
          wx: number;
          wy: number;
          color: number;
          count: number;
          speed: number;
          size: number;
          life: number;
      }
    | {
          kind: "shockwave";
          wx: number;
          wy: number;
          maxRadius: number;
          color: number;
          lineWidth: number;
          life: number;
      }
    | {
          kind: "float_text";
          wx: number;
          wy: number;
          text: string;
          color: number;
          size: number;
      }
    | {
          kind: "explosion3d";
          wx: number;
          wy: number;
          chainDepth: number;
      }
    | {
          kind: "sfx";
          sfx: RemoteVfxSfxName;
      };

export interface GangplankSyncState {
    mode: "gangplank";
    seq: number;
    matchTime: number;
    roundResetTimer: number;
    blueScore: number;
    redScore: number;
    maxScore: number;
    killBanner: KillBannerState | null;
    gameOver: GameOverState | null;
    player: {
        name: string;
        x: number;
        y: number;
        vx: number;
        vy: number;
        targetX: number;
        targetY: number;
        facingAngle: number;
        hp: number;
        maxHp: number;
        lagHp: number;
        qCd: number;
        qMaxCd: number;
        wCd: number;
        wMaxCd: number;
        kegs: number;
        maxKegs: number;
        kegRechargeTime: number;
        kegRechargeTimer: number;
        passiveReady: boolean;
        passiveCd: number;
        passiveSpeedTimer: number;
        ghostCd: number;
        ghostMaxCd: number;
        ghostTimer: number;
        flashCd: number;
        flashMaxCd: number;
        slowTimer: number;
        qCastAnim: number;
        meleeAnim: number;
        orangeAnim: number;
    };
    bot: {
        name: string;
        x: number;
        y: number;
        vx: number;
        vy: number;
        targetX: number;
        targetY: number;
        facingAngle: number;
        hp: number;
        maxHp: number;
        lagHp: number;
        qCd: number;
        qMaxCd: number;
        wCd: number;
        wMaxCd: number;
        kegs: number;
        maxKegs: number;
        kegRechargeTime: number;
        kegRechargeTimer: number;
        passiveReady: boolean;
        passiveCd: number;
        passiveSpeedTimer: number;
        ghostCd: number;
        ghostMaxCd: number;
        ghostTimer: number;
        flashCd: number;
        flashMaxCd: number;
        slowTimer: number;
        qCastAnim: number;
        meleeAnim: number;
        orangeAnim: number;
    };
    kegs: Array<{
        id: number;
        x: number;
        y: number;
        team: "blue" | "red";
        hp: number;
        maxHp: number;
        decayInterval: number;
        decayTimer: number;
        detonating: boolean;
    }>;
    bullets: Array<{
        id: number;
        team: "blue" | "red";
        x: number;
        y: number;
        tx: number;
        ty: number;
        active: boolean;
    }>;
}

export interface MundoSyncState {
    mode: "mundo";
    seq: number;
    matchTime: number;
    roundResetTimer: number;
    blueScore: number;
    redScore: number;
    maxScore: number;
    killBanner: KillBannerState | null;
    gameOver: GameOverState | null;
    player: {
        name: string;
        x: number;
        y: number;
        vx: number;
        vy: number;
        targetX: number;
        targetY: number;
        facingAngle: number;
        hp: number;
        maxHp: number;
        lagHp: number;
        qCd: number;
        qMaxCd: number;
        throwAnimTimer: number;
        ghostCd: number;
        ghostMaxCd: number;
        ghostTimer: number;
        flashCd: number;
        flashMaxCd: number;
        slowTimer: number;
    };
    bot: {
        name: string;
        x: number;
        y: number;
        vx: number;
        vy: number;
        targetX: number;
        targetY: number;
        facingAngle: number;
        hp: number;
        maxHp: number;
        lagHp: number;
        qCd: number;
        qMaxCd: number;
        throwAnimTimer: number;
        ghostCd: number;
        ghostMaxCd: number;
        ghostTimer: number;
        flashCd: number;
        flashMaxCd: number;
        slowTimer: number;
    };
    cleavers: Array<{
        id: number;
        x: number;
        y: number;
        vx: number;
        vy: number;
        rotation: number;
        team: "blue" | "red";
        active: boolean;
    }>;
}

export type ArcadeSyncState = GangplankSyncState | MundoSyncState;

export interface SkillSlotHud {
    key: string;
    name: string;
    iconUrl: string;
    fallbackEmoji: string;
    cdRemaining: number;
    cdMax: number;
    ammo?: number;
    maxAmmo?: number;
    costText?: string;
    ready: boolean;
    active?: boolean;
    tooltipTitle: string;
    tooltipCost: string;
    tooltipDesc: string;
    tooltipHighlight?: string;
}

export interface KillBannerState {
    visible: boolean;
    title: string;
    subtitle: string;
    emblem: string;
    color: "blue" | "red";
}

export interface GameOverState {
    visible: boolean;
    victory: boolean;
    title: string;
    subtitle: string;
    grade: string;
    durationFormatted: string;
    stats: Array<{ label: string; value: string }>;
}

export interface HudSnapshot {
    mode: ArcadeMode;
    champName: string;
    champTitle: string;
    champAvatarUrl: string;
    hp: number;
    maxHp: number;
    lagHp: number;
    hpRegenText: string;
    passiveReady: boolean;
    blueChampLabel?: string;
    redChampLabel?: string;
    blueScore: number;
    redScore: number;
    maxScore: number;
    matchTimeFormatted: string;
    subbarLeft: string;
    subbarRightLabel: string;
    subbarRightValue: string;
    telemetry: Array<{ label: string; value: string }>;
    skills: {
        passive: {
            name: string;
            iconUrl: string;
            ready: boolean;
            tooltipTitle: string;
            tooltipDesc: string;
        };
        primary: Array<SkillSlotHud>;
        summoners: Array<SkillSlotHud>;
    };
    killBanner: KillBannerState | null;
    gameOver: GameOverState | null;
}

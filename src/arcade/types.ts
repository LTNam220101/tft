export type ArcadeMode = "gangplank" | "mundo";
export type BotDifficulty = "dojo" | "bronze" | "gold" | "challenger";
export type ControlMode = "moba" | "wasd";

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

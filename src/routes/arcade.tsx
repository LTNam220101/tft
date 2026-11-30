import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArcadeAudioEngine } from "../arcade/audio";
import { GangplankArenaEngine } from "../arcade/gangplankEngine";
import { MundoArenaEngine } from "../arcade/mundoEngine";
import { ArcadeMultiplayerManager } from "../arcade/multiplayer";
import type {
    ArcadeMode,
    BotDifficulty,
    ControlMode,
    HudSnapshot,
    RoomLobbyState,
    SkillSlotHud,
} from "../arcade/types";

export const Route = createFileRoute("/arcade")({
    component: ArcadePage,
});

const LOL_GOLD = "#c8aa6e";

const INITIAL_HUD: HudSnapshot = {
    mode: "gangplank",
    champName: "Gangplank",
    champTitle: "Hiểm Họa Vùng Saltwater",
    champAvatarUrl:
        "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/champion/Gangplank.png",
    hp: 1200,
    maxHp: 1200,
    lagHp: 1200,
    hpRegenText: "+8/s",
    passiveReady: true,
    blueScore: 0,
    redScore: 0,
    maxScore: 3,
    matchTimeFormatted: "00:00",
    subbarLeft: "🔥 Nội Tại: Thử Lửa Sẵn Sàng",
    subbarRightLabel: "Thùng kích nổ",
    subbarRightValue: "0",
    telemetry: [
        { label: "Thùng đã đặt", value: "0" },
        { label: "Chuỗi nổ liên hoàn", value: "0" },
        { label: "Phantom Barrel", value: "0" },
        { label: "Phá thùng địch", value: "0" },
        { label: "Sát thương", value: "0" },
    ],
    skills: {
        passive: {
            name: "Thử Lửa",
            iconUrl:
                "https://ddragon.leagueoflegends.com/cdn/14.20.1/img/passive/Gangplank_Passive.png",
            ready: true,
            tooltipTitle: "Thử Lửa [Nội Tại]",
            tooltipDesc:
                "Đòn đánh cận chiến gây thêm sát thương chuẩn và tăng tốc độ di chuyển.",
        },
        primary: [],
        summoners: [],
    },
    killBanner: null,
    gameOver: null,
};

function SkillSlotButton({
    slot,
    size = "md",
    onClick,
    onHover,
}: {
    slot: SkillSlotHud;
    size?: "md" | "sm";
    onClick: () => void;
    onHover: (slot: SkillSlotHud | null) => void;
}) {
    const [imgErr, setImgErr] = useState(false);
    const onCd = slot.cdRemaining > 0.05;
    const cdPct =
        slot.cdMax > 0 ? Math.min(100, (slot.cdRemaining / slot.cdMax) * 100) : 0;
    const boxClass = size === "md" ? "h-12 w-12" : "h-10 w-10";

    return (
        <button
            type="button"
            onClick={onClick}
            onMouseEnter={() => onHover(slot)}
            onMouseLeave={() => onHover(null)}
            className={`group relative ${boxClass} flex items-center justify-center overflow-hidden rounded border bg-[#091322] transition ${
                slot.active
                    ? "ring-2 ring-[#00e5ff]"
                    : "hover:brightness-115 active:scale-95"
            }`}
            style={{
                borderColor: slot.active
                    ? "#00e5ff"
                    : !slot.ready || onCd
                      ? "#334155"
                      : LOL_GOLD,
            }}
        >
            {!imgErr ? (
                <img
                    src={slot.iconUrl}
                    alt={slot.name}
                    onError={() => setImgErr(true)}
                    className={`h-full w-full object-cover ${
                        !slot.ready || onCd ? "grayscale brightness-50" : ""
                    }`}
                />
            ) : (
                <span className="text-lg">{slot.fallbackEmoji}</span>
            )}

            {/* Keybind badge */}
            <span
                className="absolute top-0.5 left-1 rounded bg-black/80 px-1 font-mono text-[10px] font-bold text-[#f0e6d2]"
                style={{ border: `1px solid ${LOL_GOLD}55` }}
            >
                {slot.key}
            </span>

            {/* Ammo count badge (Gangplank E Powder Kegs) */}
            {slot.ammo !== undefined && (
                <span
                    className={`absolute right-0.5 bottom-0.5 rounded px-1 font-mono text-[10px] font-black ${
                        slot.ammo > 0
                            ? "bg-[#f59e0b] text-black"
                            : "bg-red-900/90 text-red-200"
                    }`}
                >
                    {slot.ammo}
                </span>
            )}

            {/* Cooldown overlay */}
            {onCd && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/75">
                    <div
                        className="absolute inset-x-0 bottom-0 bg-[#38bdf8]/25"
                        style={{ height: `${cdPct}%` }}
                    />
                    <span className="relative z-10 font-mono text-xs font-extrabold text-[#fef08a]">
                        {slot.cdRemaining.toFixed(1)}
                    </span>
                </div>
            )}
        </button>
    );
}

function ArcadePage() {
    const stageHostRef = useRef<HTMLDivElement>(null);
    const audioRef = useRef<ArcadeAudioEngine | null>(null);
    const engineRef = useRef<GangplankArenaEngine | MundoArenaEngine | null>(null);
    const multiplayerRef = useRef<ArcadeMultiplayerManager | null>(null);

    const [mode, setMode] = useState<ArcadeMode>("gangplank");
    const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
    const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("gold");
    const [controlMode, setControlMode] = useState<ControlMode>("moba");
    const [smartcastOrPreview, setSmartcastOrPreview] = useState(true);
    const [muted, setMuted] = useState(false);
    const [showGuide, setShowGuide] = useState(false);
    const [hoveredSkill, setHoveredSkill] = useState<SkillSlotHud | null>(null);

    // Multiplayer Room State
    const [lobby, setLobby] = useState<RoomLobbyState>({
        inRoom: false,
        roomId: "",
        role: "local",
        myName: "",
        hostName: "",
        guestName: null,
        spectatorCount: 0,
        statusText: "Đấu với Máy (Solo AI)",
        errorText: null,
        transportLabel: "Local",
    });
    const [showRoomModal, setShowRoomModal] = useState(false);
    const [roomTab, setRoomTab] = useState<"create" | "join">("create");
    const [createRoomIdInput, setCreateRoomIdInput] = useState("");
    const [joinRoomIdInput, setJoinRoomIdInput] = useState("");
    const [playerNameInput, setPlayerNameInput] = useState("");
    const [copyToast, setCopyToast] = useState<string | null>(null);

    // Copy to clipboard helper
    const copyToClipboard = async (text: string, toastMsg: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopyToast(toastMsg);
            setTimeout(() => setCopyToast(null), 3000);
        } catch {
            const ta = document.createElement("textarea");
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            setCopyToast(toastMsg);
            setTimeout(() => setCopyToast(null), 3000);
        }
    };

    const getInviteUrl = (roomId: string, role: "player" | "spectator") => {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        return `${origin}/arcade?room=${encodeURIComponent(roomId)}&role=${role}`;
    };

    // Initialize Multiplayer Manager on mount
    useEffect(() => {
        const mp = new ArcadeMultiplayerManager({
            onLobbyUpdate: (nextLobby) => {
                setLobby(nextLobby);
                if (engineRef.current) {
                    const hasGuest = Boolean(nextLobby.guestName);
                    engineRef.current.setMultiplayerRole(
                        nextLobby.role,
                        hasGuest,
                        nextLobby.hostName,
                        nextLobby.guestName || undefined,
                    );
                }
            },
            onRemoteInput: (action) => {
                engineRef.current?.applyRemoteGuestInput(action);
            },
            onSyncState: (state) => {
                const eng = engineRef.current;
                if (!eng) return;
                if (eng instanceof GangplankArenaEngine && state.mode === "gangplank") {
                    eng.applyRemoteSyncState(state);
                } else if (eng instanceof MundoArenaEngine && state.mode === "mundo") {
                    eng.applyRemoteSyncState(state);
                }
            },
            onRemoteVfx: (vfx) => {
                engineRef.current?.applyRemoteVfx(vfx);
            },
            onRemoteModeChange: (newMode) => {
                setMode(newMode);
            },
            onRemoteResetMatch: () => {
                engineRef.current?.resetMatch();
            },
        });
        multiplayerRef.current = mp;

        // Auto-detect URL query params (?room=CODE&role=player|spectator)
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            const queryRoom = params.get("room") || params.get("roomCode");
            const queryRole = params.get("role");
            if (queryRoom) {
                const cleanCode = queryRoom.trim().toUpperCase();
                setJoinRoomIdInput(cleanCode);
                setRoomTab("join");
                setShowRoomModal(true);

                const asSpectator = queryRole === "spectator";
                const randName = asSpectator
                    ? `Khán Giả ${Math.floor(10 + Math.random() * 89)}`
                    : `Hải Tặc Khách ${Math.floor(10 + Math.random() * 89)}`;
                setPlayerNameInput(randName);
                mp.joinRoom(cleanCode, randName, asSpectator);
            }
        }

        return () => {
            mp.leaveRoom(false);
            multiplayerRef.current = null;
        };
    }, []);

    useEffect(() => {
        const host = stageHostRef.current;
        if (!host) return;

        // Clean any leftover canvases in host
        host.innerHTML = "";

        if (!audioRef.current) {
            audioRef.current = new ArcadeAudioEngine();
        }
        const audio = audioRef.current;
        audio.muted = muted;

        const engine =
            mode === "gangplank"
                ? new GangplankArenaEngine(host, audio, (snap) => setHud(snap))
                : new MundoArenaEngine(host, audio, (snap) => setHud(snap));

        engine.setBotDifficulty(botDifficulty);
        engine.setControlMode(controlMode);
        if (engine instanceof GangplankArenaEngine) {
            engine.setShowKegPreview(smartcastOrPreview);
        } else {
            engine.setSmartcast(smartcastOrPreview);
        }

        // Multiplayer Hooks
        engine.onSendGuestInput = (action) => {
            multiplayerRef.current?.sendGuestInput(action);
        };
        (engine as any).onBroadcastSyncState = (st: any) => {
            multiplayerRef.current?.broadcastSyncState(st);
        };
        engine.onBroadcastVfx = (vfx) => {
            multiplayerRef.current?.broadcastVfx(vfx);
        };

        if (multiplayerRef.current) {
            multiplayerRef.current.setCurrentMode(mode, true);
            const curLobby = multiplayerRef.current.getLobbyState();
            if (curLobby.inRoom) {
                engine.setMultiplayerRole(
                    curLobby.role,
                    Boolean(curLobby.guestName),
                    curLobby.hostName,
                    curLobby.guestName || undefined,
                );
            }
        }

        engineRef.current = engine;

        const ro = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const { width, height } = entry.contentRect;
                if (width > 0 && height > 0) {
                    engine.resize(width, height);
                }
            }
        });
        ro.observe(host);

        const onMouseMove = (e: MouseEvent) => {
            engine.handleMouseMove(e.clientX, e.clientY);
        };
        const onMouseDown = (e: MouseEvent) => {
            engine.handleMouseDown(e.button, e.clientX, e.clientY);
        };
        const onContextMenu = (e: MouseEvent) => {
            e.preventDefault();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (
                document.activeElement &&
                ["INPUT", "SELECT", "TEXTAREA"].includes(
                    document.activeElement.tagName,
                )
            ) {
                return;
            }
            const k = e.key.toLowerCase();
            if (["q", "w", "e", "d", "f", "a", "s", " "].includes(k)) {
                e.preventDefault();
            }
            engine.handleKeyDown(k);
        };
        const onKeyUp = (e: KeyboardEvent) => {
            engine.handleKeyUp(e.key.toLowerCase());
        };

        host.addEventListener("mousemove", onMouseMove);
        host.addEventListener("mousedown", onMouseDown);
        host.addEventListener("contextmenu", onContextMenu);
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keyup", onKeyUp);

        return () => {
            ro.disconnect();
            host.removeEventListener("mousemove", onMouseMove);
            host.removeEventListener("mousedown", onMouseDown);
            host.removeEventListener("contextmenu", onContextMenu);
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("keyup", onKeyUp);
            engine.dispose();
            engineRef.current = null;
        };
    }, [mode]);

    const handleDifficultyChange = (nextDiff: BotDifficulty) => {
        setBotDifficulty(nextDiff);
        engineRef.current?.setBotDifficulty(nextDiff);
    };

    const handleControlChange = (nextCtrl: ControlMode) => {
        setControlMode(nextCtrl);
        engineRef.current?.setControlMode(nextCtrl);
    };

    const handleToggleSmartcastOrPreview = () => {
        const next = !smartcastOrPreview;
        setSmartcastOrPreview(next);
        const eng = engineRef.current;
        if (eng instanceof GangplankArenaEngine) {
            eng.setShowKegPreview(next);
        } else if (eng instanceof MundoArenaEngine) {
            eng.setSmartcast(next);
        }
    };

    const handleToggleMute = () => {
        const nextMuted = !muted;
        setMuted(nextMuted);
        if (audioRef.current) {
            audioRef.current.muted = nextMuted;
        }
    };

    const handleSwitchMode = (nextMode: ArcadeMode) => {
        if (nextMode === mode) return;
        setMode(nextMode);
        multiplayerRef.current?.setCurrentMode(nextMode, true);
    };

    const handleResetMatch = () => {
        engineRef.current?.resetMatch();
        if (lobby.inRoom && lobby.role === "host") {
            multiplayerRef.current?.broadcastResetMatch();
        }
    };

    const handleCreateRoom = (customCode?: string) => {
        const mp = multiplayerRef.current;
        if (!mp) return;
        const code = customCode || createRoomIdInput || mp.generateRandomRoomCode();
        const defaultName =
            mode === "gangplank" ? "Thuyền Trưởng Xanh" : "Dr. Mundo Xanh";
        const name = playerNameInput.trim() || defaultName;
        mp.createRoom(code, name, mode);
        setCreateRoomIdInput("");
        setJoinRoomIdInput("");
    };

    const handleJoinRoom = (asSpectator: boolean) => {
        const mp = multiplayerRef.current;
        if (!mp) return;
        const code = joinRoomIdInput.trim().toUpperCase();
        if (!code) {
            alert("Vui lòng nhập Mã Phòng!");
            return;
        }
        const defaultName = asSpectator
            ? `Khán Giả ${Math.floor(10 + Math.random() * 89)}`
            : mode === "gangplank"
              ? "Hải Tặc Đỏ (P2)"
              : "Corporate Mundo (P2)";
        const name = playerNameInput.trim() || defaultName;
        mp.joinRoom(code, name, asSpectator);
    };

    const handleLeaveRoom = () => {
        multiplayerRef.current?.leaveRoom(true);
        if (engineRef.current) {
            engineRef.current.setMultiplayerRole("local", false);
        }
    };

    const hpPct = Math.max(
        0,
        Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100),
    );
    const lagPct = Math.max(
        0,
        Math.min(100, (hud.lagHp / Math.max(1, hud.maxHp)) * 100),
    );

    return (
        <div className="relative h-[calc(100dvh-57px)] min-h-[560px] overflow-hidden bg-[#0b1626] select-none">
            {/* WebGL Stage Container: Three.js 3D Arena + PixiJS v8 2D Hardware Overlay */}
            <div
                ref={stageHostRef}
                className="absolute inset-0 z-0 cursor-crosshair overflow-hidden"
            />

            {/* Top-Left: Mode Switcher + Live Telemetry Card (Unified with roll.tsx) */}
            <div className="pointer-events-none absolute top-3 left-3 z-20 flex flex-col gap-2.5">
                <div
                    className="pointer-events-auto flex items-center gap-1.5 rounded-md border bg-[#0a1220]/90 p-1.5 backdrop-blur"
                    style={{ borderColor: `${LOL_GOLD}66` }}
                >
                    <button
                        type="button"
                        onClick={() => handleSwitchMode("gangplank")}
                        className={`flex items-center gap-2 rounded px-3 py-1.5 text-xs font-bold tracking-wider uppercase transition ${
                            mode === "gangplank"
                                ? "bg-gradient-to-b from-[#d97706] to-[#92400e] text-[#fffbeb] shadow-[0_0_12px_rgba(245,158,11,0.45)]"
                                : "text-[#a09b8c] hover:bg-white/5 hover:text-[#f0e6d2]"
                        }`}
                    >
                        <span>🏴‍☠️</span>
                        <span>Gangplank Nổ Thùng 3D</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => handleSwitchMode("mundo")}
                        className={`flex items-center gap-2 rounded px-3 py-1.5 text-xs font-bold tracking-wider uppercase transition ${
                            mode === "mundo"
                                ? "bg-gradient-to-b from-[#16a34a] to-[#14532d] text-[#f0fdf4] shadow-[0_0_12px_rgba(34,197,94,0.45)]"
                                : "text-[#a09b8c] hover:bg-white/5 hover:text-[#f0e6d2]"
                        }`}
                    >
                        <span>🪓</span>
                        <span>Mundo Ném Dao 3D</span>
                    </button>
                </div>

                {/* Telemetry Panel */}
                <div
                    className="w-64 rounded-md border bg-[#0a1220]/85 p-3 backdrop-blur"
                    style={{ borderColor: `${LOL_GOLD}55` }}
                >
                    <div className="mb-2 flex items-center justify-between">
                        <span
                            className="text-[11px] font-bold tracking-wider uppercase"
                            style={{ color: LOL_GOLD }}
                        >
                            {mode === "gangplank"
                                ? "Chỉ Số Nổ Thùng"
                                : "Chỉ Số Ném Dao"}
                        </span>
                        <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#a09b8c]">
                            Three.js + PixiJS
                        </span>
                    </div>

                    <div className="space-y-1 text-xs">
                        {hud.telemetry.map((t) => (
                            <div
                                key={t.label}
                                className="flex items-center justify-between border-b border-white/5 pb-1 last:border-none last:pb-0"
                            >
                                <span className="text-[#a09b8c]">{t.label}</span>
                                <span className="font-mono font-bold text-[#f0e6d2]">
                                    {t.value}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Top-Center: Hextech Match Scoreboard */}
            <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2">
                <div
                    className="flex items-center gap-5 rounded-md border bg-gradient-to-b from-[#121f33]/92 to-[#09101c]/95 px-6 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.55)] backdrop-blur"
                    style={{ borderColor: `${LOL_GOLD}80` }}
                >
                    <div className="flex items-center gap-3">
                        <div className="text-right">
                            <div className="text-[10px] font-bold tracking-widest text-[#38bdf8] uppercase">
                                {hud.blueChampLabel || `${hud.champName} (BẠN)`}
                            </div>
                            <div className="text-[10px] text-[#a09b8c]">Đội Xanh</div>
                        </div>
                        <div className="font-mono text-2xl font-black text-[#f0e6d2]">
                            {hud.blueScore}
                        </div>
                    </div>

                    <div
                        className="flex flex-col items-center border-x px-4"
                        style={{ borderColor: `${LOL_GOLD}33` }}
                    >
                        <div
                            className="font-mono text-xs font-extrabold tracking-widest"
                            style={{ color: LOL_GOLD }}
                        >
                            {hud.matchTimeFormatted}
                        </div>
                        <div className="text-[10px] text-[#a09b8c]">
                            Chạm {hud.maxScore} thắng
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="font-mono text-2xl font-black text-[#f0e6d2]">
                            {hud.redScore}
                        </div>
                        <div className="text-left">
                            <div className="text-[10px] font-bold tracking-widest text-[#f87171] uppercase">
                                {hud.redChampLabel ||
                                    (mode === "gangplank"
                                        ? "HẢI TẶC ĐỎ (AI)"
                                        : "CORP. MUNDO (AI)")}
                            </div>
                            <div className="text-[10px] text-[#a09b8c]">Đội Đỏ</div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Top-Right: Controls & Settings */}
            <div
                className="pointer-events-auto absolute top-3 right-3 z-20 flex flex-wrap items-center gap-2 rounded-md border bg-[#0a1220]/85 px-3 py-2 backdrop-blur"
                style={{ borderColor: `${LOL_GOLD}55` }}
            >
                <label className="flex items-center gap-1.5 text-[11px] text-[#a09b8c]">
                    <span className="font-semibold uppercase">Độ khó AI:</span>
                    <select
                        value={botDifficulty}
                        onChange={(e) =>
                            handleDifficultyChange(e.target.value as BotDifficulty)
                        }
                        className="rounded border bg-[#07101c] px-2 py-1 text-xs font-bold text-[#f0e6d2] outline-none"
                        style={{ borderColor: `${LOL_GOLD}55` }}
                    >
                        <option value="dojo">
                            {mode === "gangplank"
                                ? "Võ Đường (Tập Combo)"
                                : "Võ Đường (Tập Ném)"}
                        </option>
                        <option value="bronze">Đồng Đoàn</option>
                        <option value="gold">Vàng Đoàn</option>
                        <option value="challenger">Thách Đấu</option>
                    </select>
                </label>

                <label className="flex items-center gap-1.5 text-[11px] text-[#a09b8c]">
                    <span className="font-semibold uppercase">Di chuyển:</span>
                    <select
                        value={controlMode}
                        onChange={(e) =>
                            handleControlChange(e.target.value as ControlMode)
                        }
                        className="rounded border bg-[#07101c] px-2 py-1 text-xs font-bold text-[#f0e6d2] outline-none"
                        style={{ borderColor: `${LOL_GOLD}55` }}
                    >
                        <option value="moba">Chuột Phải (MOBA)</option>
                        <option value="wasd">Phím WASD</option>
                    </select>
                </label>

                <button
                    type="button"
                    onClick={handleToggleSmartcastOrPreview}
                    className={`rounded border px-2.5 py-1 text-[11px] font-bold transition ${
                        smartcastOrPreview
                            ? "border-[#f59e0b]/70 bg-[#f59e0b]/15 text-[#fde68a]"
                            : "border-white/15 bg-white/5 text-[#a09b8c]"
                    }`}
                >
                    {mode === "gangplank"
                        ? `🎯 Vòng Nối Thùng: ${smartcastOrPreview ? "BẬT" : "TẮT"}`
                        : `⚡ Dùng Nhanh Q: ${smartcastOrPreview ? "BẬT" : "TẮT"}`}
                </button>

                <button
                    type="button"
                    onClick={() => setShowRoomModal(true)}
                    className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-black uppercase tracking-wider transition ${
                        lobby.inRoom
                            ? "border-emerald-400/80 bg-gradient-to-r from-emerald-600/30 to-teal-600/30 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                            : "bg-gradient-to-r from-[#d97706]/30 to-[#b45309]/30 text-[#fde047] hover:brightness-110 shadow-[0_0_10px_rgba(234,179,8,0.25)]"
                    }`}
                    style={{ borderColor: lobby.inRoom ? "#10b981" : LOL_GOLD }}
                >
                    <span>{lobby.inRoom ? "🟢" : "⚔️"}</span>
                    <span>
                        {lobby.inRoom
                            ? `Phòng: ${lobby.roomId} (${lobby.role === "host" ? "HOST" : lobby.role === "guest" ? "P2" : "XEM"})`
                            : "Tạo Phòng / Mời Bạn"}
                    </span>
                    {lobby.inRoom && lobby.spectatorCount > 0 && (
                        <span className="ml-0.5 rounded bg-black/60 px-1 py-0.5 font-mono text-[10px] text-sky-300">
                            👁️ {lobby.spectatorCount}
                        </span>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => setShowGuide((v) => !v)}
                    className="rounded border px-2.5 py-1 text-[11px] font-bold text-[#f0e6d2] transition hover:bg-white/10"
                    style={{ borderColor: `${LOL_GOLD}55` }}
                >
                    📖 Bí Kíp Combo
                </button>

                <button
                    type="button"
                    onClick={handleToggleMute}
                    className="rounded border px-2 py-1 text-xs text-[#f0e6d2] transition hover:bg-white/10"
                    style={{ borderColor: `${LOL_GOLD}55` }}
                    title="Bật/Tắt Âm Thanh"
                >
                    {muted ? "🔇" : "🔊"}
                </button>

                <button
                    type="button"
                    onClick={handleResetMatch}
                    className="rounded border bg-gradient-to-b from-[#1e2d42] to-[#101926] px-2.5 py-1 text-[11px] font-bold text-[#f0e6d2] transition hover:brightness-110"
                    style={{ borderColor: `${LOL_GOLD}80` }}
                >
                    ↻ Ván Mới
                </button>
            </div>

            {/* Kill Announcement Banner */}
            {hud.killBanner && hud.killBanner.visible && (
                <div className="pointer-events-none absolute top-24 left-1/2 z-30 -translate-x-1/2 text-center">
                    <div
                        className="rounded-md border bg-[#070d17]/92 px-8 py-3 shadow-[0_0_40px_rgba(0,0,0,0.85)] backdrop-blur"
                        style={{
                            borderColor:
                                hud.killBanner.color === "blue"
                                    ? "#00e5ff"
                                    : "#ff5252",
                        }}
                    >
                        <div className="text-2xl font-black tracking-widest text-[#f0e6d2] uppercase drop-shadow">
                            {hud.killBanner.emblem} {hud.killBanner.title}
                        </div>
                        <div
                            className="mt-1 text-xs font-bold tracking-wider uppercase"
                            style={{ color: LOL_GOLD }}
                        >
                            {hud.killBanner.subtitle}
                        </div>
                    </div>
                </div>
            )}

            {/* Combo Guide Drawer */}
            {showGuide && (
                <div
                    className="pointer-events-auto absolute top-16 right-3 z-30 w-96 rounded-md border bg-[#0a1220]/95 p-4 text-xs text-[#f0e6d2] shadow-2xl backdrop-blur"
                    style={{ borderColor: LOL_GOLD }}
                >
                    <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                        <span
                            className="text-sm font-extrabold tracking-wider uppercase"
                            style={{ color: LOL_GOLD }}
                        >
                            {mode === "gangplank"
                                ? "🏴‍☠️ Bí Kíp Nổ Thùng Gangplank"
                                : "🪓 Bí Kíp Ném Dao Mundo"}
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowGuide(false)}
                            className="rounded px-1.5 py-0.5 text-[#a09b8c] hover:bg-white/10 hover:text-white"
                        >
                            ✕
                        </button>
                    </div>

                    {mode === "gangplank" ? (
                        <ul className="space-y-2 text-[#cbd5e1]">
                            <li>
                                <strong className="text-[#fbbf24]">
                                    Thùng 3 Vạch Máu (E):
                                </strong>{" "}
                                Thùng mới đặt có <strong>3 máu</strong> và tự rút dần{" "}
                                <strong>3 ➔ 2 ➔ 1</strong>. Chỉ khi thùng còn{" "}
                                <strong>1 máu</strong> mới có thể bắn Q hoặc chém nổ!
                            </li>
                            <li>
                                <strong className="text-[#fbbf24]">
                                    Combo 2 Thùng & 3 Thùng:
                                </strong>{" "}
                                Đặt thùng 1 chờ về 1 máu ➔ Đặt thùng 2 giao vòng nối ➔ Bắn{" "}
                                <strong>Q</strong> hoặc chém vào thùng 1 để nổ dây chuyền.
                            </li>
                            <li>
                                <strong className="text-[#fbbf24]">
                                    Combo Bóng Ma (One-Part / Phantom):
                                </strong>{" "}
                                Đứng ngoài tầm Q, bấm <strong>Q</strong> vào thùng 1 (1 máu) để
                                GP chạy vào. Ngay khoảnh khắc đạn vừa rời nòng súng, bấm{" "}
                                <strong>E</strong> đặt thùng 2 nối tới kẻ địch!
                            </li>
                            <li>
                                <strong className="text-[#fbbf24]">
                                    Phá Thùng & Nội Tại:
                                </strong>{" "}
                                Đối phương có thể canh thùng bạn xuống 1 máu để bắn/chém phá
                                trước. Mỗi khi nổ thùng sẽ lập tức hồi lại đao lửa{" "}
                                <strong>Thử Lửa</strong>!
                            </li>
                        </ul>
                    ) : (
                        <ul className="space-y-2 text-[#cbd5e1]">
                            <li>
                                <strong className="text-[#4ade80]">
                                    Q - Cưa Nhiễm Khuẩn:
                                </strong>{" "}
                                Phóng dao gây 26% máu hiện tại (tối thiểu 210) và làm chậm 40%.
                                Ném trúng hồi lại 115 máu!
                            </li>
                            <li>
                                <strong className="text-[#38bdf8]">
                                    Tắt Dùng Nhanh (Smartcast OFF):
                                </strong>{" "}
                                Bấm <strong>Q</strong> để hiện vệt xanh ngắm hướng bay theo con
                                trỏ chuột 3D, sau đó bấm <strong>Chuột Trái</strong> để phóng!
                            </li>
                            <li>
                                <strong className="text-[#fb923c]">
                                    Luật Dòng Sông Baron:
                                </strong>{" "}
                                Vượt qua vạch tím giữa sông sang phần sân đối phương sẽ bị thiêu
                                đốt máu và giảm tốc chạy.
                            </li>
                        </ul>
                    )}
                </div>
            )}

            {/* Bottom Unified Hextech HUD Dock (Matches roll.tsx bottom bar) */}
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center px-3">
                {/* Skill Tooltip Popover */}
                {hoveredSkill && (
                    <div
                        className="mb-2 w-80 rounded-md border bg-[#070e1a]/95 p-3 text-xs text-[#f0e6d2] shadow-2xl backdrop-blur"
                        style={{ borderColor: LOL_GOLD }}
                    >
                        <div className="flex items-center justify-between border-b border-white/10 pb-1">
                            <span
                                className="font-bold"
                                style={{ color: LOL_GOLD }}
                            >
                                {hoveredSkill.tooltipTitle}
                            </span>
                        </div>
                        <div className="mt-1 text-[10px] font-semibold text-[#38bdf8]">
                            {hoveredSkill.tooltipCost}
                        </div>
                        <p className="mt-1.5 leading-relaxed text-[#cbd5e1]">
                            {hoveredSkill.tooltipDesc}
                        </p>
                        {hoveredSkill.tooltipHighlight && (
                            <p className="mt-1.5 text-[11px] font-semibold text-[#fbbf24]">
                                {hoveredSkill.tooltipHighlight}
                            </p>
                        )}
                    </div>
                )}

                <div
                    className="pointer-events-auto flex items-center gap-4 rounded-md border bg-gradient-to-b from-[#0e1c2c]/95 to-[#070d16]/95 px-4 py-2.5 shadow-[0_-8px_30px_rgba(0,0,0,0.65)] backdrop-blur"
                    style={{ borderColor: `${LOL_GOLD}90` }}
                >
                    {/* Champion Avatar + Level 18 Badge */}
                    <div className="relative flex items-center">
                        <div
                            className="h-14 w-14 overflow-hidden rounded-full border-2 bg-[#09101c] shadow-inner"
                            style={{ borderColor: LOL_GOLD }}
                        >
                            <img
                                src={hud.champAvatarUrl}
                                alt={hud.champName}
                                className="h-full w-full object-cover"
                            />
                        </div>
                        <span
                            className="absolute -right-1 -bottom-1 rounded-full border bg-[#09101c] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#f0e6d2]"
                            style={{ borderColor: LOL_GOLD }}
                        >
                            18
                        </span>
                    </div>

                    {/* Passive + Primary Skills + Summoner Spells + Health Bar */}
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                            {/* Passive Icon */}
                            <div
                                className="relative h-10 w-10 overflow-hidden rounded border bg-[#091322]"
                                style={{
                                    borderColor: hud.skills.passive.ready
                                        ? "#f59e0b"
                                        : "#334155",
                                }}
                                title={`${hud.skills.passive.tooltipTitle}: ${hud.skills.passive.tooltipDesc}`}
                            >
                                <img
                                    src={hud.skills.passive.iconUrl}
                                    alt={hud.skills.passive.name}
                                    className={`h-full w-full object-cover ${
                                        !hud.skills.passive.ready
                                            ? "grayscale brightness-50"
                                            : ""
                                    }`}
                                />
                                <span className="absolute right-0.5 bottom-0.5 rounded bg-black/80 px-1 font-mono text-[8px] font-bold text-[#fbbf24]">
                                    P
                                </span>
                            </div>

                            {/* Primary Skills (Q, W, E) */}
                            <div className="flex items-center gap-1.5">
                                {hud.skills.primary.map((slot) => (
                                    <SkillSlotButton
                                        key={slot.key}
                                        slot={slot}
                                        size="md"
                                        onClick={() =>
                                            engineRef.current?.triggerSkillFromHud(
                                                slot.key,
                                            )
                                        }
                                        onHover={setHoveredSkill}
                                    />
                                ))}
                            </div>

                            <div
                                className="mx-1 h-9 w-px"
                                style={{ backgroundColor: `${LOL_GOLD}44` }}
                            />

                            {/* Summoner Spells (D, F) */}
                            <div className="flex items-center gap-1.5">
                                {hud.skills.summoners.map((slot) => (
                                    <SkillSlotButton
                                        key={slot.key}
                                        slot={slot}
                                        size="sm"
                                        onClick={() =>
                                            engineRef.current?.triggerSkillFromHud(
                                                slot.key,
                                            )
                                        }
                                        onHover={setHoveredSkill}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* Health Bar + Sub-resource Bar */}
                        <div className="flex w-80 flex-col gap-1">
                            <div className="relative h-4 w-full overflow-hidden rounded border border-emerald-950 bg-[#06121c]">
                                {/* White damage lag bar */}
                                <div
                                    className="absolute inset-y-0 left-0 bg-white/75 transition-all duration-150"
                                    style={{ width: `${lagPct}%` }}
                                />
                                {/* Green current HP bar */}
                                <div
                                    className="relative h-full bg-gradient-to-r from-[#15803d] via-[#22c55e] to-[#4ade80] transition-all duration-75"
                                    style={{ width: `${hpPct}%` }}
                                />
                                <div className="absolute inset-0 flex items-center justify-between px-2 font-mono text-[10px] font-bold text-white drop-shadow">
                                    <span>
                                        {hud.hp} / {hud.maxHp}
                                    </span>
                                    <span className="text-[#86efac]">
                                        {hud.hpRegenText}
                                    </span>
                                </div>
                            </div>

                            <div className="flex items-center justify-between rounded border border-amber-950/60 bg-[#081523] px-2 py-0.5 font-mono text-[10px]">
                                <span
                                    className={
                                        hud.passiveReady
                                            ? "font-bold text-[#fbbf24]"
                                            : "text-[#94a3b8]"
                                    }
                                >
                                    {hud.subbarLeft}
                                </span>
                                <span className="text-[#cbd5e1]">
                                    {hud.subbarRightLabel}:{" "}
                                    <strong style={{ color: LOL_GOLD }}>
                                        {hud.subbarRightValue}
                                    </strong>
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Micro Keybind Hint */}
                <div className="mt-1 text-[10px] text-[#a09b8c]">
                    {mode === "gangplank" ? (
                        <span>
                            <strong className="text-[#f0e6d2]">Chuột phải:</strong> Di
                            chuyển / Chém thùng •{" "}
                            <strong className="text-[#f0e6d2]">Q:</strong> Đàm Phán •{" "}
                            <strong className="text-[#f0e6d2]">W:</strong> Ăn Cam •{" "}
                            <strong className="text-[#f0e6d2]">E:</strong> Đặt Thùng Thuốc
                            Súng • <strong className="text-[#f0e6d2]">D/F:</strong> Tăng
                            Tốc / Tốc Biến
                        </span>
                    ) : (
                        <span>
                            <strong className="text-[#f0e6d2]">Chuột phải:</strong> Di
                            chuyển •{" "}
                            <strong className="text-[#f0e6d2]">Q / Space:</strong> Phóng
                            Cưa Nhiễm Khuẩn •{" "}
                            <strong className="text-[#f0e6d2]">D:</strong> Tốc Hành •{" "}
                            <strong className="text-[#f0e6d2]">F:</strong> Tốc Biến
                        </span>
                    )}
                </div>
            </div>

            {/* Game Over Summary Modal */}
            {hud.gameOver && hud.gameOver.visible && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
                    <div
                        className="w-full max-w-md rounded-lg border bg-gradient-to-b from-[#132238] to-[#09101c] p-6 text-center shadow-2xl"
                        style={{ borderColor: LOL_GOLD }}
                    >
                        <div className="mb-1 inline-block rounded border border-amber-400/40 bg-amber-500/10 px-3 py-0.5 font-mono text-xs font-black text-amber-300">
                            HẠNG {hud.gameOver.grade} • {hud.gameOver.durationFormatted}
                        </div>
                        <div
                            className="text-3xl font-black tracking-widest uppercase"
                            style={{
                                color: hud.gameOver.victory
                                    ? "#facc15"
                                    : "#f87171",
                            }}
                        >
                            {hud.gameOver.title}
                        </div>
                        <p className="mt-1 text-xs font-semibold text-[#cbd5e1]">
                            {hud.gameOver.subtitle}
                        </p>

                        <div className="my-5 space-y-2 rounded border border-white/10 bg-black/30 p-3 text-left text-xs">
                            {hud.gameOver.stats.map((st) => (
                                <div
                                    key={st.label}
                                    className="flex items-center justify-between border-b border-white/5 pb-1.5 last:border-none last:pb-0"
                                >
                                    <span className="text-[#a09b8c]">
                                        {st.label}
                                    </span>
                                    <span className="font-mono font-bold text-[#f0e6d2]">
                                        {st.value}
                                    </span>
                                </div>
                            ))}
                        </div>

                        <div className="flex items-center justify-center gap-3">
                            <button
                                type="button"
                                onClick={handleResetMatch}
                                className="rounded border bg-gradient-to-b from-[#d97706] to-[#92400e] px-5 py-2 text-xs font-extrabold tracking-wider text-white uppercase shadow-lg transition hover:brightness-110"
                                style={{ borderColor: LOL_GOLD }}
                            >
                                Chơi Lại Ngay
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    handleSwitchMode(
                                        mode === "gangplank"
                                            ? "mundo"
                                            : "gangplank",
                                    )
                                }
                                className="rounded border bg-[#0f1d30] px-4 py-2 text-xs font-bold text-[#f0e6d2] transition hover:bg-white/10"
                                style={{ borderColor: `${LOL_GOLD}66` }}
                            >
                                Đổi Sang{" "}
                                {mode === "gangplank"
                                    ? "Mundo 3D"
                                    : "Gangplank 3D"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Copy Notification Toast */}
            {copyToast && (
                <div className="fixed top-14 left-1/2 z-50 -translate-x-1/2 animate-bounce rounded-md border border-emerald-400 bg-[#06181b]/95 px-5 py-2.5 font-sans text-xs font-bold text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.5)] backdrop-blur">
                    ✨ {copyToast}
                </div>
            )}

            {/* Hextech Multiplayer Room & Invite Modal */}
            {showRoomModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                    <div
                        className="relative w-full max-w-lg rounded-xl border bg-gradient-to-b from-[#111c2e] via-[#09111c] to-[#050910] p-6 text-white shadow-[0_0_50px_rgba(0,0,0,0.85)]"
                        style={{ borderColor: LOL_GOLD }}
                    >
                        {/* Close Button */}
                        <button
                            type="button"
                            onClick={() => setShowRoomModal(false)}
                            className="absolute top-3.5 right-3.5 flex h-7 w-7 items-center justify-center rounded border border-white/20 bg-white/5 text-sm font-bold text-[#a09b8c] transition hover:bg-white/10 hover:text-white"
                        >
                            ✕
                        </button>

                        {/* Modal Header */}
                        <div className="mb-4 text-center">
                            <div
                                className="font-mono text-[11px] font-black tracking-widest uppercase"
                                style={{ color: LOL_GOLD }}
                            >
                                HEXTECH MULTIPLAYER ARENA • 1V1 PVP & SPECTATE
                            </div>
                            <h2 className="mt-1 text-xl font-black tracking-wider text-[#f0e6d2] uppercase">
                                {lobby.inRoom ? "Phòng Đấu Trực Tuyến" : "Chơi Cùng Bạn Bè"}
                            </h2>
                            <p className="mt-0.5 text-xs text-[#94a3b8]">
                                {lobby.inRoom
                                    ? `Giao thức: ${lobby.transportLabel} • Trạng thái: ${lobby.statusText}`
                                    : "Tạo phòng và gửi link 1-click cho bạn bè để cùng solo hoặc theo dõi trận đấu"}
                            </p>
                        </div>

                        {/* Error Message if any */}
                        {lobby.errorText && (
                            <div className="mb-3 rounded border border-red-500/50 bg-red-950/40 p-2.5 text-xs text-red-200">
                                ⚠️ {lobby.errorText}
                            </div>
                        )}

                        {lobby.inRoom ? (
                            /* IN-ROOM VIEW */
                            <div className="space-y-4">
                                {/* Room Code Showcase */}
                                <div className="rounded-lg border border-[#c8aa6e]/40 bg-[#070f1a] p-4 text-center">
                                    <div className="text-[10px] font-bold tracking-widest text-[#a09b8c] uppercase">
                                        Mã Phòng Thi Đấu
                                    </div>
                                    <div className="mt-1 flex items-center justify-center gap-3">
                                        <span className="font-mono text-3xl font-black tracking-widest text-[#fde047]">
                                            {lobby.roomId}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                copyToClipboard(
                                                    lobby.roomId,
                                                    `Đã sao chép Mã Phòng: ${lobby.roomId}!`,
                                                )
                                            }
                                            className="rounded border border-[#c8aa6e]/60 bg-[#c8aa6e]/20 px-2.5 py-1 text-xs font-bold text-[#fde047] transition hover:bg-[#c8aa6e]/30"
                                            title="Sao chép mã phòng"
                                        >
                                            📋 Chép Mã
                                        </button>
                                    </div>
                                    <div className="mt-1 text-[11px] text-[#94a3b8]">
                                        Vai trò của bạn:{" "}
                                        <span className="font-bold text-[#38bdf8]">
                                            {lobby.role === "host"
                                                ? "👑 CHỦ PHÒNG (Đội Xanh)"
                                                : lobby.role === "guest"
                                                  ? "⚔️ ĐỐI THỦ (Đội Đỏ)"
                                                  : "👁️ KHÁN GIẢ (Xem)"}
                                        </span>
                                    </div>
                                </div>

                                {/* 1-CLICK INVITE LINKS */}
                                <div className="space-y-2.5">
                                    <div className="text-[11px] font-black tracking-wider text-[#cbd5e1] uppercase">
                                        🔗 Link Mời 1-Click (Gửi Bạn Bè)
                                    </div>

                                    {/* Player Invite Link (1v1 Solo) */}
                                    <div className="rounded-lg border border-amber-500/40 bg-gradient-to-r from-amber-950/30 to-amber-900/10 p-3">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-base">⚔️</span>
                                                <span className="text-xs font-black text-amber-300 uppercase">
                                                    Link Mời Chơi (1v1 PvP)
                                                </span>
                                            </div>
                                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                                                ĐỘI ĐỎ
                                            </span>
                                        </div>
                                        <p className="mt-1 text-[11px] text-[#cbd5e1]">
                                            Bạn bè click link này sẽ vào phòng và điều khiển tướng Đội Đỏ ngay lập tức!
                                        </p>
                                        <div className="mt-2 flex items-center gap-2">
                                            <input
                                                type="text"
                                                readOnly
                                                value={getInviteUrl(lobby.roomId, "player")}
                                                className="flex-1 truncate rounded border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-[#f0e6d2] outline-none select-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    copyToClipboard(
                                                        getInviteUrl(lobby.roomId, "player"),
                                                        "Đã chép Link Mời Vào Chơi (1v1)!",
                                                    )
                                                }
                                                className="shrink-0 rounded border border-[#f59e0b] bg-gradient-to-r from-[#d97706] to-[#b45309] px-3 py-1.5 text-xs font-black text-white uppercase shadow transition hover:brightness-110 active:scale-95"
                                            >
                                                📋 Chép Link Chơi
                                            </button>
                                        </div>
                                    </div>

                                    {/* Spectator Invite Link */}
                                    <div className="rounded-lg border border-sky-500/40 bg-gradient-to-r from-sky-950/30 to-sky-900/10 p-3">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-base">👁️</span>
                                                <span className="text-xs font-black text-sky-300 uppercase">
                                                    Link Mời Khán GiẢ (Xem Trực Tiếp)
                                                </span>
                                            </div>
                                            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-200">
                                                60 FPS LIVE
                                            </span>
                                        </div>
                                        <p className="mt-1 text-[11px] text-[#cbd5e1]">
                                            Link dành cho bạn bè muốn vào xem hai bạn solo với camera và hiệu ứng mượt mà.
                                        </p>
                                        <div className="mt-2 flex items-center gap-2">
                                            <input
                                                type="text"
                                                readOnly
                                                value={getInviteUrl(lobby.roomId, "spectator")}
                                                className="flex-1 truncate rounded border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-[#f0e6d2] outline-none select-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    copyToClipboard(
                                                        getInviteUrl(lobby.roomId, "spectator"),
                                                        "Đã chép Link Xem Trực Tiếp (Khán Giả)!",
                                                    )
                                                }
                                                className="shrink-0 rounded border border-sky-400/80 bg-gradient-to-r from-sky-600 to-cyan-600 px-3 py-1.5 text-xs font-black text-white uppercase shadow transition hover:brightness-110 active:scale-95"
                                            >
                                                📋 Chép Link Xem
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Participants Card */}
                                <div className="rounded-lg border border-white/10 bg-black/30 p-3">
                                    <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                                        <span className="text-[11px] font-bold text-[#a09b8c] uppercase">
                                            Thành Viên Trong Phòng
                                        </span>
                                        <span className="font-mono text-[10px] text-sky-300">
                                            👁️ {lobby.spectatorCount} Khán giả
                                        </span>
                                    </div>
                                    <div className="space-y-1.5 text-xs">
                                        <div className="flex items-center justify-between">
                                            <span className="flex items-center gap-1.5 font-semibold text-[#38bdf8]">
                                                <span>👑</span> Đội Xanh: {lobby.hostName}
                                            </span>
                                            <span className="rounded bg-blue-500/20 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
                                                HOST
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span
                                                className={`flex items-center gap-1.5 font-semibold ${
                                                    lobby.guestName
                                                        ? "text-[#f87171]"
                                                        : "text-[#94a3b8] italic animate-pulse"
                                                }`}
                                            >
                                                <span>⚔️</span> Đội Đỏ:{" "}
                                                {lobby.guestName || "Đang đợi bạn bè tham gia..."}
                                            </span>
                                            <span
                                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                                    lobby.guestName
                                                        ? "bg-red-500/20 text-red-300"
                                                        : "bg-yellow-500/10 text-yellow-300"
                                                }`}
                                            >
                                                {lobby.guestName ? "ĐÃ VÀO" : "CHỜ ĐỐI THỦ"}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Room Footer Actions */}
                                <div className="flex items-center justify-between pt-1">
                                    <button
                                        type="button"
                                        onClick={handleLeaveRoom}
                                        className="rounded border border-red-500/50 bg-red-950/40 px-3.5 py-1.5 text-xs font-bold text-red-300 transition hover:bg-red-900/60"
                                    >
                                        🚪 Rời Phòng (Về Solo)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowRoomModal(false)}
                                        className="rounded border bg-gradient-to-b from-[#1e2d42] to-[#101926] px-4 py-1.5 text-xs font-black text-[#f0e6d2] uppercase transition hover:brightness-110"
                                        style={{ borderColor: `${LOL_GOLD}80` }}
                                    >
                                        Vào Trận Đấu
                                    </button>
                                </div>
                            </div>
                        ) : (
                            /* NOT IN ROOM VIEW: CREATE OR JOIN */
                            <div className="space-y-4">
                                {/* Player Name Input */}
                                <div>
                                    <label className="block text-[11px] font-bold text-[#a09b8c] uppercase">
                                        Tên Người Chơi Của Bạn
                                    </label>
                                    <input
                                        type="text"
                                        value={playerNameInput}
                                        onChange={(e) => setPlayerNameInput(e.target.value)}
                                        placeholder={
                                            mode === "gangplank"
                                                ? "Thuyền Trưởng Bilgewater"
                                                : "Bác Sĩ Điên Mundo"
                                        }
                                        className="mt-1 w-full rounded border border-white/15 bg-black/40 px-3 py-2 text-xs font-semibold text-[#f0e6d2] outline-none focus:border-[#c8aa6e]"
                                    />
                                </div>

                                {/* Tab Selector */}
                                <div className="flex rounded-lg border border-white/10 bg-black/40 p-1">
                                    <button
                                        type="button"
                                        onClick={() => setRoomTab("create")}
                                        className={`flex-1 rounded py-1.5 text-xs font-black uppercase transition ${
                                            roomTab === "create"
                                                ? "bg-gradient-to-r from-[#d97706] to-[#b45309] text-white shadow"
                                                : "text-[#a09b8c] hover:text-[#f0e6d2]"
                                        }`}
                                    >
                                        🚀 Tạo Phòng Mới
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRoomTab("join")}
                                        className={`flex-1 rounded py-1.5 text-xs font-black uppercase transition ${
                                            roomTab === "join"
                                                ? "bg-gradient-to-r from-sky-600 to-cyan-600 text-white shadow"
                                                : "text-[#a09b8c] hover:text-[#f0e6d2]"
                                        }`}
                                    >
                                        🔑 Vào Phòng Có Sẵn
                                    </button>
                                </div>

                                {roomTab === "create" ? (
                                    <div className="space-y-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#a09b8c] uppercase">
                                                Mã Phòng Tùy Chọn (Để trống để tự tạo mã ngẫu nhiên)
                                            </label>
                                            <input
                                                type="text"
                                                value={createRoomIdInput}
                                                onChange={(e) =>
                                                    setCreateRoomIdInput(
                                                        e.target.value.toUpperCase(),
                                                    )
                                                }
                                                placeholder="Ví dụ: GP-8888 hoặc SOLO-1V1"
                                                className="mt-1 w-full rounded border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs uppercase text-[#f0e6d2] outline-none focus:border-[#c8aa6e]"
                                            />
                                        </div>

                                        <div className="rounded border border-amber-500/20 bg-amber-950/20 p-2.5 text-[11px] text-amber-200/90">
                                            💡 Sau khi bấm Tạo Phòng, bạn sẽ nhận được <strong>Link Mời 1-Click</strong>. Chỉ cần gửi link đó cho bạn bè để vào chơi ngay không cần cài đặt!
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => handleCreateRoom()}
                                            className="w-full rounded border border-[#c8aa6e] bg-gradient-to-b from-[#d97706] to-[#92400e] py-2.5 text-xs font-black text-white uppercase shadow-lg transition hover:brightness-110 active:scale-[0.99]"
                                        >
                                            🚀 Tạo Phòng & Lấy Link Mời
                                        </button>
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-[#a09b8c] uppercase">
                                                Nhập Mã Phòng
                                            </label>
                                            <input
                                                type="text"
                                                value={joinRoomIdInput}
                                                onChange={(e) =>
                                                    setJoinRoomIdInput(
                                                        e.target.value.toUpperCase(),
                                                    )
                                                }
                                                placeholder="Nhập mã phòng ví dụ: GP-8888"
                                                className="mt-1 w-full rounded border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs uppercase text-[#f0e6d2] outline-none focus:border-[#c8aa6e]"
                                            />
                                        </div>

                                        <div className="grid grid-cols-2 gap-2.5">
                                            <button
                                                type="button"
                                                onClick={() => handleJoinRoom(false)}
                                                className="rounded border border-red-500/60 bg-gradient-to-b from-red-600 to-rose-700 py-2.5 text-xs font-black text-white uppercase shadow transition hover:brightness-110 active:scale-[0.99]"
                                            >
                                                ⚔️ Vào Chơi (Đội Đỏ)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleJoinRoom(true)}
                                                className="rounded border border-sky-500/60 bg-gradient-to-b from-sky-600 to-cyan-700 py-2.5 text-xs font-black text-white uppercase shadow transition hover:brightness-110 active:scale-[0.99]"
                                            >
                                                👁️ Vào Xem (Khán Giả)
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

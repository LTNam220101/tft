import type {
    ArcadeMode,
    ArcadeSyncState,
    NetworkRole,
    RemoteInputAction,
    RemoteVfxEvent,
    RoomLobbyState,
} from "./types";

interface PeerConnectionLike {
    peer: string;
    open: boolean;
    send: (data: unknown) => void;
    close: () => void;
    on: (event: string, cb: (...args: Array<any>) => void) => void;
}

interface PeerInstanceLike {
    id: string;
    destroyed: boolean;
    connect: (peerId: string, opts?: Record<string, unknown>) => PeerConnectionLike;
    destroy: () => void;
    on: (event: string, cb: (...args: Array<any>) => void) => void;
}

declare global {
    interface Window {
        Peer?: new (id?: string, opts?: Record<string, unknown>) => PeerInstanceLike;
    }
}

let peerJsLoadPromise: Promise<boolean> | null = null;

function ensurePeerJsLoaded(): Promise<boolean> {
    if (typeof window === "undefined") return Promise.resolve(false);
    if (window.Peer) return Promise.resolve(true);
    if (peerJsLoadPromise) return peerJsLoadPromise;

    peerJsLoadPromise = new Promise<boolean>((resolve) => {
        const script = document.createElement("script");
        script.src = "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js";
        script.async = true;
        script.onload = () => resolve(Boolean(window.Peer));
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
    });
    return peerJsLoadPromise;
}

export interface MultiplayerCallbacks {
    onLobbyUpdate: (lobby: RoomLobbyState) => void;
    onRemoteInput: (action: RemoteInputAction) => void;
    onSyncState: (state: ArcadeSyncState) => void;
    onRemoteVfx: (event: RemoteVfxEvent) => void;
    onRemoteModeChange: (mode: ArcadeMode) => void;
    onRemoteResetMatch: () => void;
}

export class ArcadeMultiplayerManager {
    private callbacks: MultiplayerCallbacks;
    private clientId = Math.random().toString(36).slice(2, 10);
    private currentMode: ArcadeMode = "gangplank";

    private lobby: RoomLobbyState = {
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
    };

    private bc: BroadcastChannel | null = null;
    private ws: WebSocket | null = null;
    private peer: PeerInstanceLike | null = null;
    private peerConns = new Map<string, PeerConnectionLike>();
    private hostPeerConn: PeerConnectionLike | null = null;

    // Host tracks connected clients across BroadcastChannel / WebRTC
    private hostGuestClientId: string | null = null;
    private hostSpectatorClientIds = new Set<string>();

    // Deduplication ring buffer for packet IDs
    private seenPacketIds = new Set<string>();
    private seenPacketQueue: Array<string> = [];
    private pktCounter = 0;

    constructor(callbacks: MultiplayerCallbacks) {
        this.callbacks = callbacks;
    }

    public getLobbyState(): RoomLobbyState {
        return { ...this.lobby };
    }

    public setCurrentMode(mode: ArcadeMode, broadcastIfHost = true) {
        this.currentMode = mode;
        if (broadcastIfHost && this.lobby.inRoom && this.lobby.role === "host") {
            this.sendPacket({
                type: "arcade_mode_change",
                mode,
            });
        }
    }

    public generateRandomRoomCode(): string {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let code = "";
        for (let i = 0; i < 6; i++) {
            code += chars[Math.floor(Math.random() * chars.length)];
        }
        return code;
    }

    public createRoom(rawRoomId: string, rawPlayerName: string, mode: ArcadeMode) {
        this.leaveRoom(false);
        this.currentMode = mode;

        const roomId =
            (rawRoomId || this.generateRandomRoomCode())
                .toUpperCase()
                .replace(/[^A-Z0-9_-]/g, "")
                .slice(0, 12) || this.generateRandomRoomCode();
        const myName =
            rawPlayerName.trim() ||
            (mode === "gangplank" ? "Thuyền Trưởng Xanh" : "Mundo Xanh");

        this.hostGuestClientId = null;
        this.hostSpectatorClientIds.clear();

        this.lobby = {
            inRoom: true,
            roomId,
            role: "host",
            myName,
            hostName: myName,
            guestName: null,
            spectatorCount: 0,
            statusText: `Phòng ${roomId}: Đang chờ bạn bè vào chơi hoặc xem...`,
            errorText: null,
            transportLabel: "Đa Kênh (Tab / LAN / P2P)",
        };
        this.emitLobby();

        this.setupBroadcastChannel(roomId);
        this.setupWebSocket(roomId, myName, "host", false);
        this.setupPeerJsHost(roomId);
    }

    public joinRoom(
        rawRoomId: string,
        rawPlayerName: string,
        asSpectator: boolean,
    ) {
        const roomId = rawRoomId
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, "")
            .trim();
        if (!roomId) {
            this.lobby.errorText = "Vui lòng nhập Mã Phòng hợp lệ!";
            this.emitLobby();
            return;
        }

        this.leaveRoom(false);

        const defaultName = asSpectator
            ? `Khán Giả ${Math.floor(10 + Math.random() * 89)}`
            : this.currentMode === "gangplank"
              ? "Hải Tặc Đỏ (P2)"
              : "Corporate Mundo (P2)";
        const myName = rawPlayerName.trim() || defaultName;
        const targetRole: NetworkRole = asSpectator ? "spectator" : "guest";

        this.lobby = {
            inRoom: true,
            roomId,
            role: targetRole,
            myName,
            hostName: "Chủ Phòng",
            guestName: asSpectator ? null : myName,
            spectatorCount: asSpectator ? 1 : 0,
            statusText: `Đang kết nối vào phòng ${roomId}...`,
            errorText: null,
            transportLabel: "Đang kết nối...",
        };
        this.emitLobby();

        this.setupBroadcastChannel(roomId);
        this.setupWebSocket(roomId, myName, targetRole, asSpectator);
        this.setupPeerJsClient(roomId, myName, asSpectator);

        // Broadcast join request on BroadcastChannel immediately
        this.sendRawViaBroadcastChannel({
            type: "arcade_join_req",
            roomId,
            clientId: this.clientId,
            name: myName,
            asSpectator,
        });
    }

    public leaveRoom(emit = true) {
        if (this.lobby.inRoom) {
            this.sendPacket({
                type: "arcade_leave",
                clientId: this.clientId,
                role: this.lobby.role,
                name: this.lobby.myName,
            });
        }

        if (this.bc) {
            try {
                this.bc.close();
            } catch {
                // ignore
            }
            this.bc = null;
        }

        if (this.ws) {
            try {
                this.ws.onclose = null;
                this.ws.close();
            } catch {
                // ignore
            }
            this.ws = null;
        }

        for (const conn of this.peerConns.values()) {
            try {
                conn.close();
            } catch {
                // ignore
            }
        }
        this.peerConns.clear();
        if (this.hostPeerConn) {
            try {
                this.hostPeerConn.close();
            } catch {
                // ignore
            }
            this.hostPeerConn = null;
        }
        if (this.peer) {
            try {
                this.peer.destroy();
            } catch {
                // ignore
            }
            this.peer = null;
        }

        this.hostGuestClientId = null;
        this.hostSpectatorClientIds.clear();

        this.lobby = {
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
        };

        if (emit) {
            this.emitLobby();
        }
    }

    public sendGuestInput(action: RemoteInputAction) {
        if (!this.lobby.inRoom || this.lobby.role !== "guest") return;
        this.sendPacket({
            type: "arcade_guest_input",
            action,
        });
    }

    public broadcastSyncState(state: ArcadeSyncState) {
        if (!this.lobby.inRoom || this.lobby.role !== "host") return;
        this.sendPacket({
            type: "arcade_sync_state",
            state,
        });
    }

    public broadcastVfx(event: RemoteVfxEvent) {
        if (!this.lobby.inRoom || this.lobby.role !== "host") return;
        this.sendPacket({
            type: "arcade_vfx",
            event,
        });
    }

    public broadcastResetMatch() {
        if (!this.lobby.inRoom || this.lobby.role !== "host") return;
        this.sendPacket({
            type: "arcade_reset_match",
        });
    }

    private setupBroadcastChannel(roomId: string) {
        if (typeof BroadcastChannel === "undefined") return;
        try {
            const bc = new BroadcastChannel(`tft-arcade-room-${roomId}`);
            bc.onmessage = (ev) => {
                if (ev.data && typeof ev.data === "object") {
                    this.handleIncomingPacket(ev.data, "Tab Sync");
                }
            };
            this.bc = bc;
        } catch {
            // ignore if BroadcastChannel unsupported
        }
    }

    private setupWebSocket(
        roomId: string,
        myName: string,
        role: NetworkRole,
        asSpectator: boolean,
    ) {
        if (typeof window === "undefined") return;
        const isLocal =
            window.location.hostname === "localhost" ||
            window.location.hostname === "127.0.0.1" ||
            window.location.port === "8089";
        if (!isLocal) return;

        try {
            const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
            const wsUrl = `${wsProto}//${window.location.hostname}:8089`;
            const ws = new WebSocket(wsUrl);
            this.ws = ws;

            ws.onopen = () => {
                if (role === "host") {
                    ws.send(
                        JSON.stringify({
                            type: "create_room",
                            roomId,
                            name: myName,
                        }),
                    );
                } else {
                    ws.send(
                        JSON.stringify({
                            type: "join_room",
                            roomId,
                            name: myName,
                            asSpectator,
                        }),
                    );
                }
            };

            ws.onmessage = (ev) => {
                try {
                    const msg = JSON.parse(String(ev.data));
                    this.handleWebSocketServerMessage(msg);
                } catch {
                    // ignore malformed json
                }
            };

            ws.onerror = () => {
                // Silent fallback to BroadcastChannel + PeerJS
            };
        } catch {
            // Ignore WS connection failures when server.js is not running
        }
    }

    private handleWebSocketServerMessage(msg: any) {
        if (!msg || typeof msg !== "object") return;

        if (msg.type === "room_created") {
            this.lobby.transportLabel = "LAN WebSocket + P2P";
            this.emitLobby();
            return;
        }

        if (msg.type === "room_joined") {
            const assignedRole: NetworkRole =
                msg.role === "spectator" ? "spectator" : "guest";
            this.lobby.role = assignedRole;
            this.lobby.hostName = msg.hostName || "Chủ Phòng";
            if (assignedRole === "guest") {
                this.lobby.guestName = this.lobby.myName;
                this.lobby.statusText = `⚔️ Đang đấu 1v1 với ${this.lobby.hostName}`;
            } else {
                this.lobby.guestName = msg.guestName || null;
                this.lobby.statusText = `👁️ Đang xem trận đấu phòng ${this.lobby.roomId}`;
            }
            this.lobby.transportLabel = "LAN WebSocket";
            this.emitLobby();
            return;
        }

        if (msg.type === "guest_joined") {
            this.lobby.guestName = msg.guestName || "Người Chơi 2";
            this.lobby.statusText = `⚔️ ${this.lobby.guestName} đã vào phòng! Bắt đầu 1v1!`;
            this.emitLobby();
            // Also sync current game mode to guest
            this.sendPacket({
                type: "arcade_mode_change",
                mode: this.currentMode,
            });
            return;
        }

        if (msg.type === "guest_left") {
            this.lobby.guestName = null;
            this.lobby.statusText = `Người chơi 2 đã rời phòng. Đang chờ người mới...`;
            this.emitLobby();
            return;
        }

        if (msg.type === "spectator_count") {
            this.lobby.spectatorCount = Math.max(
                this.hostSpectatorClientIds.size,
                Number(msg.count) || 0,
            );
            this.emitLobby();
            return;
        }

        if (msg.type === "room_closed") {
            this.lobby.errorText = msg.reason || "Chủ phòng đã đóng phòng.";
            this.leaveRoom(true);
            return;
        }

        // Otherwise it's a relayed arcade packet
        this.handleIncomingPacket(msg, "LAN WebSocket");
    }

    private async setupPeerJsHost(roomId: string) {
        const ok = await ensurePeerJsLoaded();
        if (!ok || !window.Peer || !this.lobby.inRoom || this.lobby.role !== "host") {
            return;
        }
        try {
            const peerId = `tft-arcade-room-${roomId.toLowerCase()}`;
            const peer = new window.Peer(peerId);
            this.peer = peer;

            peer.on("open", () => {
                if (this.lobby.inRoom) {
                    this.lobby.transportLabel = "WebRTC P2P + Tab Sync";
                    this.emitLobby();
                }
            });

            peer.on("connection", (conn: PeerConnectionLike) => {
                conn.on("open", () => {
                    this.peerConns.set(conn.peer, conn);
                });
                conn.on("data", (data: any) => {
                    if (data && typeof data === "object") {
                        this.handleIncomingPacket(data, "WebRTC P2P", conn);
                    }
                });
                conn.on("close", () => {
                    this.peerConns.delete(conn.peer);
                });
            });
        } catch {
            // PeerJS optional fallback
        }
    }

    private async setupPeerJsClient(
        roomId: string,
        myName: string,
        asSpectator: boolean,
    ) {
        const ok = await ensurePeerJsLoaded();
        if (!ok || !window.Peer || !this.lobby.inRoom || this.lobby.role === "host") {
            return;
        }
        try {
            const peer = new window.Peer();
            this.peer = peer;

            peer.on("open", () => {
                const hostPeerId = `tft-arcade-room-${roomId.toLowerCase()}`;
                const conn = peer.connect(hostPeerId, { reliable: true });
                this.hostPeerConn = conn;

                conn.on("open", () => {
                    conn.send({
                        type: "arcade_join_req",
                        pktId: `${this.clientId}-${++this.pktCounter}`,
                        senderId: this.clientId,
                        roomId,
                        clientId: this.clientId,
                        name: myName,
                        asSpectator,
                    });
                });

                conn.on("data", (data: any) => {
                    if (data && typeof data === "object") {
                        this.handleIncomingPacket(data, "WebRTC P2P");
                    }
                });
            });
        } catch {
            // ignore PeerJS errors if BroadcastChannel or WS is handling it
        }
    }

    private sendRawViaBroadcastChannel(payload: Record<string, unknown>) {
        if (!this.bc) return;
        try {
            this.bc.postMessage({
                ...payload,
                pktId: `${this.clientId}-${++this.pktCounter}`,
                senderId: this.clientId,
            });
        } catch {
            // ignore
        }
    }

    private sendPacket(payload: Record<string, unknown>) {
        const packet = {
            ...payload,
            pktId: `${this.clientId}-${++this.pktCounter}`,
            senderId: this.clientId,
        };

        if (this.bc) {
            try {
                this.bc.postMessage(packet);
            } catch {
                // ignore
            }
        }

        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            try {
                this.ws.send(JSON.stringify(packet));
            } catch {
                // ignore
            }
        }

        if (this.lobby.role === "host") {
            for (const conn of this.peerConns.values()) {
                if (conn.open) {
                    try {
                        conn.send(packet);
                    } catch {
                        // ignore
                    }
                }
            }
        } else if (this.hostPeerConn && this.hostPeerConn.open) {
            try {
                this.hostPeerConn.send(packet);
            } catch {
                // ignore
            }
        }
    }

    private handleIncomingPacket(
        msg: any,
        sourceLabel: string,
        replyConn?: PeerConnectionLike,
    ) {
        if (!msg || typeof msg !== "object") return;
        if (msg.senderId && msg.senderId === this.clientId) return;

        if (msg.pktId) {
            if (this.seenPacketIds.has(msg.pktId)) return;
            this.seenPacketIds.add(msg.pktId);
            this.seenPacketQueue.push(msg.pktId);
            if (this.seenPacketQueue.length > 400) {
                const oldest = this.seenPacketQueue.shift();
                if (oldest) this.seenPacketIds.delete(oldest);
            }
        }

        const { type } = msg;

        // Host handles join requests from BroadcastChannel / WebRTC
        if (type === "arcade_join_req" && this.lobby.role === "host") {
            const reqClientId = String(msg.clientId || msg.senderId || "");
            const reqName = String(msg.name || "Người Chơi 2");
            const wantsSpectator = Boolean(msg.asSpectator);

            let assignedRole: NetworkRole = "spectator";
            if (!wantsSpectator && (!this.hostGuestClientId || this.hostGuestClientId === reqClientId)) {
                this.hostGuestClientId = reqClientId;
                this.lobby.guestName = reqName;
                assignedRole = "guest";
                this.lobby.statusText = `⚔️ ${reqName} đã vào phòng! Đang đấu 1v1 PvP!`;
            } else {
                this.hostSpectatorClientIds.add(reqClientId);
                this.lobby.spectatorCount = this.hostSpectatorClientIds.size;
                assignedRole = "spectator";
            }

            this.lobby.transportLabel = sourceLabel;
            this.emitLobby();

            const welcomePacket = {
                type: "arcade_join_ack",
                pktId: `${this.clientId}-${++this.pktCounter}`,
                senderId: this.clientId,
                targetClientId: reqClientId,
                roomId: this.lobby.roomId,
                assignedRole,
                hostName: this.lobby.hostName,
                guestName: this.lobby.guestName,
                spectatorCount: this.lobby.spectatorCount,
                mode: this.currentMode,
            };

            if (replyConn && replyConn.open) {
                replyConn.send(welcomePacket);
            }
            this.sendPacket(welcomePacket);
            return;
        }

        // Guest / Spectator receives join acknowledgement from Host
        if (type === "arcade_join_ack" && this.lobby.role !== "host") {
            if (msg.targetClientId === this.clientId) {
                this.lobby.role = msg.assignedRole as NetworkRole;
            }
            this.lobby.hostName = msg.hostName || "Chủ Phòng";
            this.lobby.guestName = msg.guestName || null;
            this.lobby.spectatorCount = Number(msg.spectatorCount) || 0;
            this.lobby.transportLabel = sourceLabel;

            if (this.lobby.role === "guest") {
                this.lobby.statusText = `⚔️ Đang đấu 1v1 PvP với ${this.lobby.hostName}`;
            } else if (this.lobby.role === "spectator") {
                this.lobby.statusText = `👁️ Đang xem trực tiếp (${this.lobby.hostName} vs ${this.lobby.guestName || "AI"})`;
            }

            if (msg.mode && msg.mode !== this.currentMode) {
                this.currentMode = msg.mode;
                this.callbacks.onRemoteModeChange(msg.mode);
            }

            this.emitLobby();
            return;
        }

        // Handle participant leaving
        if (type === "arcade_leave") {
            const leftClientId = String(msg.clientId || "");
            if (msg.role === "host") {
                this.lobby.errorText = "Chủ phòng đã rời khỏi trận đấu.";
                this.leaveRoom(true);
                return;
            }
            if (this.lobby.role === "host") {
                if (this.hostGuestClientId === leftClientId || msg.role === "guest") {
                    this.hostGuestClientId = null;
                    this.lobby.guestName = null;
                    this.lobby.statusText = `Người chơi 2 đã rời phòng. Đang chờ người mới...`;
                }
                if (this.hostSpectatorClientIds.has(leftClientId)) {
                    this.hostSpectatorClientIds.delete(leftClientId);
                    this.lobby.spectatorCount = this.hostSpectatorClientIds.size;
                }
                this.emitLobby();
            }
            return;
        }

        if (type === "arcade_mode_change" && this.lobby.role !== "host") {
            if (msg.mode && msg.mode !== this.currentMode) {
                this.currentMode = msg.mode;
                this.callbacks.onRemoteModeChange(msg.mode);
            }
            return;
        }

        if (type === "arcade_reset_match" && this.lobby.role !== "host") {
            this.callbacks.onRemoteResetMatch();
            return;
        }

        if (type === "arcade_guest_input" && this.lobby.role === "host") {
            if (msg.action) {
                this.callbacks.onRemoteInput(msg.action as RemoteInputAction);
            }
            return;
        }

        if (type === "arcade_sync_state" && this.lobby.role !== "host") {
            if (msg.state) {
                this.callbacks.onSyncState(msg.state as ArcadeSyncState);
            }
            return;
        }

        if (type === "arcade_vfx" && this.lobby.role !== "host") {
            if (msg.event) {
                this.callbacks.onRemoteVfx(msg.event as RemoteVfxEvent);
            }
        }
    }

    private emitLobby() {
        this.callbacks.onLobbyUpdate({ ...this.lobby });
    }

    public dispose() {
        this.leaveRoom(false);
    }
}

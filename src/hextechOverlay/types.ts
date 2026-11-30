export type PingType =
  | 'generic'
  | 'danger'
  | 'missing'
  | 'omw'
  | 'allin'
  | 'assist'
  | 'push'
  | 'retreat'
  | 'bait'
  | 'needvision'
  | 'enemyvision'
  | 'visioncleared';

export type TriggerModifier = 'alt' | 'ctrl' | 'shift';
export type LangCode = 'vi' | 'en';

export type PingFxStyle = 'default' | 'omw' | 'allin' | 'danger' | 'vision';

export interface PingDefinition {
  id: PingType;
  nameVi: string;
  nameEn: string;
  descVi: string;
  descEn: string;
  wheelIcon: string;
  fxIcon: string;
  fxSecondaryIcon?: string;
  fxStyle?: PingFxStyle;
  sound: string;
  color: string;
  glow: string;
}

export const PING_CATALOG: Record<PingType, PingDefinition> = {
  generic: {
    id: 'generic',
    nameVi: 'Ping Cơ Bản',
    nameEn: 'Generic Ping',
    descVi: 'Đánh dấu vị trí nhanh trên trang web',
    descEn: 'Standard tactical location marker',
    wheelIcon: 'pingwheel_basicpingrender.png',
    fxIcon: 'generic_ping.png',
    sound: 'Base.wav',
    color: '#0ac8b9',
    glow: 'rgba(10, 200, 185, 0.78)',
  },
  danger: {
    id: 'danger',
    nameVi: 'Cẩn Thận / Nguy Hiểm',
    nameEn: 'Caution / Danger',
    descVi: 'Cảnh báo khu vực nguy hiểm cần lùi lại',
    descEn: 'High-priority danger warning',
    wheelIcon: 'pingwheel_cautionrender.png',
    fxIcon: 'caution.png',
    fxStyle: 'danger',
    sound: 'Danger.wav',
    color: '#ff4e5e',
    glow: 'rgba(255, 78, 94, 0.82)',
  },
  missing: {
    id: 'missing',
    nameVi: 'Kẻ Địch Mất Tích (?)',
    nameEn: 'Enemy Missing (?)',
    descVi: 'Báo hiệu đối phương biến mất khỏi đường',
    descEn: 'Signal that an enemy is missing',
    wheelIcon: 'enemy_missing.png',
    fxIcon: 'enemy_missing.png',
    sound: 'MIA.wav',
    color: '#f5c748',
    glow: 'rgba(245, 199, 72, 0.82)',
  },
  omw: {
    id: 'omw',
    nameVi: 'Đang Tới (On My Way)',
    nameEn: 'On My Way',
    descVi: 'Báo hiệu bạn đang di chuyển tới vị trí này',
    descEn: 'Indicate you are heading to this spot',
    wheelIcon: 'pingwheel_omw_cb.png',
    fxIcon: 'omw.png',
    fxStyle: 'omw',
    sound: 'OnMyWay.wav',
    color: '#20b6ff',
    glow: 'rgba(32, 182, 255, 0.85)',
  },
  allin: {
    id: 'allin',
    nameVi: 'Tổng Tấn Công (All-In)',
    nameEn: 'All-In Attack',
    descVi: 'Kêu gọi dồn toàn lực giao tranh ngay lập tức',
    descEn: 'Call for an immediate all-out engage',
    wheelIcon: 'all_in.png',
    fxIcon: 'pingwheel_allin_render_01.png',
    fxSecondaryIcon: 'pingwheel_allin_render_02.png',
    fxStyle: 'allin',
    sound: 'Attack.wav',
    color: '#ff6b2b',
    glow: 'rgba(255, 107, 43, 0.85)',
  },
  assist: {
    id: 'assist',
    nameVi: 'Cần Hỗ Trợ (Assist Me)',
    nameEn: 'Assist Me',
    descVi: 'Yêu cầu đồng đội tới ứng cứu hoặc phối hợp',
    descEn: 'Request immediate backup at location',
    wheelIcon: 'assist_me.png',
    fxIcon: 'assist_me.png',
    sound: 'ComeHere.wav',
    color: '#2ee68a',
    glow: 'rgba(46, 230, 138, 0.82)',
  },
  push: {
    id: 'push',
    nameVi: 'Đẩy Đường (Push)',
    nameEn: 'Push Forward',
    descVi: 'Kêu gọi đẩy lính hoặc tiến lên phía trước',
    descEn: 'Call to push the wave forward',
    wheelIcon: 'pingwheel_pushrender.png',
    fxIcon: 'push.png',
    sound: 'SRP_4.wav',
    color: '#38e2c7',
    glow: 'rgba(56, 226, 199, 0.8)',
  },
  retreat: {
    id: 'retreat',
    nameVi: 'Rút Lui / Phòng Thủ',
    nameEn: 'Retreat / Defend',
    descVi: 'Báo hiệu rút lui hoặc giữ vị trí phòng ngự',
    descEn: 'Signal to fall back or hold position',
    wheelIcon: 'pingwheel_retreatrender.png',
    fxIcon: 'retreat_cb_128x128.png',
    sound: 'GetBack.wav',
    color: '#ff9d3b',
    glow: 'rgba(255, 157, 59, 0.82)',
  },
  bait: {
    id: 'bait',
    nameVi: 'Nhử Mồi (Bait)',
    nameEn: 'Bait Enemy',
    descVi: 'Ra hiệu dụ đối phương vào bẫy',
    descEn: 'Lure opponent into a trap',
    wheelIcon: 'pingwheel_baitrender.png',
    fxIcon: 'pingwheel_baitrender.png',
    sound: 'SRP_9.wav',
    color: '#e5a93c',
    glow: 'rgba(229, 169, 60, 0.8)',
  },
  needvision: {
    id: 'needvision',
    nameVi: 'Cần Tầm Nhìn',
    nameEn: 'Need Vision',
    descVi: 'Yêu cầu cắm mắt kiểm soát khu vực này',
    descEn: 'Request ward placement here',
    wheelIcon: 'need_vision.png',
    fxIcon: 'need_vision.png',
    fxStyle: 'vision',
    sound: 'SRP_11.wav',
    color: '#46d89a',
    glow: 'rgba(70, 216, 154, 0.8)',
  },
  enemyvision: {
    id: 'enemyvision',
    nameVi: 'Có Mắt Địch',
    nameEn: 'Enemy Vision',
    descVi: 'Cảnh báo khu vực đã bị đối phương cắm mắt',
    descEn: 'Warn that enemy has vision here',
    wheelIcon: 'pingwheel_enemyvisionrender.png',
    fxIcon: 'enemy_vision.png',
    fxStyle: 'vision',
    sound: 'AreaIsWarded.wav',
    color: '#ff4268',
    glow: 'rgba(255, 66, 104, 0.82)',
  },
  visioncleared: {
    id: 'visioncleared',
    nameVi: 'Đã Phá Mắt',
    nameEn: 'Vision Cleared',
    descVi: 'Báo hiệu tầm nhìn địch đã được dọn sạch',
    descEn: 'Enemy vision has been cleared',
    wheelIcon: 'pingwheel_visionclearedrender.png',
    fxIcon: 'vision_cleared.png',
    fxStyle: 'vision',
    sound: 'SRP_13.wav',
    color: '#a87bff',
    glow: 'rgba(168, 123, 255, 0.82)',
  },
};

export const ALL_PING_IDS: PingType[] = [
  'generic',
  'danger',
  'missing',
  'omw',
  'allin',
  'assist',
  'push',
  'retreat',
  'bait',
  'needvision',
  'enemyvision',
  'visioncleared',
];

export const DEFAULT_WHEEL_SLOTS: PingType[] = [
  'danger',
  'allin',
  'omw',
  'push',
  'assist',
  'needvision',
  'missing',
  'enemyvision',
];

export const DIRECTION_LABELS: Record<LangCode, string[]> = {
  vi: ['Bắc (↑)', 'Đông Bắc (↗)', 'Đông (→)', 'Đông Nam (↘)', 'Nam (↓)', 'Tây Nam (↙)', 'Tây (←)', 'Tây Bắc (↖)'],
  en: ['North (↑)', 'North-East (↗)', 'East (→)', 'South-East (↘)', 'South (↓)', 'South-West (↙)', 'West (←)', 'North-West (↖)'],
};

export type PetAction = 'idle' | 'run' | 'joke' | 'taunt' | 'dance' | 'laugh' | 'celebrate';

export interface PetActionDef {
  id: PetAction;
  nameVi: string;
  nameEn: string;
  icon: string;
  hotkey?: string;
  color: string;
}

export const PET_ACTIONS: PetActionDef[] = [
  { id: 'idle', nameVi: 'Đứng nghỉ', nameEn: 'Idle', icon: '🧘', color: '#0ac8b9' },
  { id: 'run', nameVi: 'Chạy dạo', nameEn: 'Run Around', icon: '🏃', color: '#2ee6a6' },
  { id: 'joke', nameVi: 'Trêu chọc', nameEn: 'Joke', icon: '🎭', hotkey: 'Ctrl+1', color: '#f0b832' },
  { id: 'taunt', nameVi: 'Khiêu khích', nameEn: 'Taunt', icon: '⚔️', hotkey: 'Ctrl+2', color: '#ff4d4d' },
  { id: 'dance', nameVi: 'Nhảy múa', nameEn: 'Dance', icon: '💃', hotkey: 'Ctrl+3', color: '#a87bff' },
  { id: 'laugh', nameVi: 'Cười lớn', nameEn: 'Laugh', icon: '😂', hotkey: 'Ctrl+4', color: '#38a3ff' },
  { id: 'celebrate', nameVi: 'Ăn mừng', nameEn: 'Celebrate', icon: '🎆', color: '#ff6b2b' },
];

export interface TacticianDefinition {
  id: string;
  nameVi: string;
  nameEn: string;
  category: 'legend' | 'chibi';
  model: string;
  accent: string;
}

export const TACTICIAN_CATALOG: TacticianDefinition[] = [
  {
    id: 'PetPenguKnight',
    nameVi: 'Pengu Hiệp Sĩ',
    nameEn: 'Featherknight Pengu',
    category: 'legend',
    model: 'PetPenguKnight.glb',
    accent: '#f0b832',
  },
  {
    id: 'PetChoncc',
    nameVi: 'Choncc',
    nameEn: 'Choncc',
    category: 'legend',
    model: 'PetChoncc.glb',
    accent: '#ff934f',
  },
  {
    id: 'PetChibiAhri',
    nameVi: 'Ahri Tí Nị',
    nameEn: 'Chibi Ahri',
    category: 'chibi',
    model: 'PetChibiAhri.glb',
    accent: '#ff5c93',
  },
  {
    id: 'PetChibiYasuo',
    nameVi: 'Yasuo Tí Nị',
    nameEn: 'Chibi Yasuo',
    category: 'chibi',
    model: 'PetChibiYasuo.glb',
    accent: '#38a3ff',
  },
  {
    id: 'PetChibiJinx',
    nameVi: 'Jinx Tí Nị',
    nameEn: 'Chibi Jinx',
    category: 'chibi',
    model: 'PetChibiJinx.glb',
    accent: '#ff3b7c',
  },
  {
    id: 'PetAoShin',
    nameVi: 'Ao Shin',
    nameEn: 'Ao Shin',
    category: 'legend',
    model: 'PetAoShin.glb',
    accent: '#0ac8b9',
  },
  {
    id: 'PetBallDragon',
    nameVi: 'Dango',
    nameEn: 'Dango',
    category: 'legend',
    model: 'PetBallDragon.glb',
    accent: '#ffd04d',
  },
  {
    id: 'PetPoro',
    nameVi: 'Poro',
    nameEn: 'Poro',
    category: 'legend',
    model: 'PetPoro.glb',
    accent: '#7ce8ff',
  },
  {
    id: 'PetDuckBill',
    nameVi: 'Mỏ Vịt',
    nameEn: 'Duckbill',
    category: 'legend',
    model: 'PetDuckBill.glb',
    accent: '#4ae08c',
  },
  {
    id: 'PetUmbra',
    nameVi: 'Umbra Hắc Long',
    nameEn: 'Umbra',
    category: 'legend',
    model: 'PetUmbra.glb',
    accent: '#a87bff',
  },
  {
    id: 'PetSgShisa',
    nameVi: 'Shisa Vệ Binh',
    nameEn: 'Shisa',
    category: 'legend',
    model: 'PetSgShisa.glb',
    accent: '#ff6e7a',
  },
  {
    id: 'PetTFTAvatar',
    nameVi: 'Thủy Thần',
    nameEn: 'River Sprite',
    category: 'legend',
    model: 'PetTFTAvatar.glb',
    accent: '#28d7ff',
  },
];

export interface WebPingConfig {
  enabled: boolean;
  triggerKey: TriggerModifier;
  dragThreshold: number;
  clickPing: boolean;
  centerPing: PingType;
  wheelSlots: PingType[];
  wheelSize: number;
  pingSize: number;
  pingDuration: number;
  volume: number;
  muted: boolean;
  tickSound: boolean;
  lang: LangCode;
  petEnabled: boolean;
  petId: string;
  petScale: number;
  petFollowPing: boolean;
  petRoam: boolean;
  petHotkeys: boolean;
}

export const DEFAULT_WEB_PING_CONFIG: WebPingConfig = {
  enabled: true,
  triggerKey: 'alt',
  dragThreshold: 8,
  clickPing: true,
  centerPing: 'generic',
  wheelSlots: [...DEFAULT_WHEEL_SLOTS],
  wheelSize: 380,
  pingSize: 115,
  pingDuration: 3.0,
  volume: 75,
  muted: false,
  tickSound: true,
  lang: 'vi',
  petEnabled: true,
  petId: 'PetPenguKnight',
  petScale: 105,
  petFollowPing: true,
  petRoam: false,
  petHotkeys: true,
};

export type RecapIconAsset = {
    id: string;
    iconPath?: string;
    setKey: string | null;
    kind: "unit" | "trait" | "item";
};

const PATCH_BY_SET: Record<string, string> = {
    tftset16: "16.7",
    tftset17: "16.16",
    tftset18: "16.23",
};
const LEGACY_ITEM_PATCH = "16.23";

// These equipment filenames are present in both the 16.16 and 16.23 hexcore archives.
// Some match rows report only the old TFT_Item_ ID; don't infer files for unlisted IDs.
const LEGACY_ITEMS: Record<string, true> = {
    adaptivehelm: true, aegisofthelegion: true, archangelsstaff: true, bansheesveil: true, bfsword: true,
    bloodthirster: true, bluebuff: true, bramblevest: true, chainvest: true, chalice: true, crownguard: true,
    deathblade: true, dragonsclaw: true, eternalflame: true, forceofnature: true, frozenheart: true, fryingpan: true,
    gargoylestoneplate: true, giantsbelt: true, guardianangel: true, guinsoosrageblade: true, hextechgunblade: true,
    infinityedge: true, ionicspark: true, jeweledgauntlet: true, krakenslayer: true, krakenslayerradiant: true,
    lastwhisper: true, leviathan: true, locketoftheironsolari: true, madredsbloodrazor: true, moonstone: true,
    morellonomicon: true, needlesslylargerod: true, negatroncloak: true, nightharvester: true, powergauntlet: true,
    quicksilver: true, rabadonsdeathcap: true, radiantvirtue: true, rapidfirecannon: true, recurvebow: true, redbuff: true,
    sentinelswarm: true, shroud: true, sparringgloves: true, spatula: true, spearofshojin: true, spectralgauntlet: true,
    spiritvisagerr: true, steraksgage: true, supportknightsvow: true, tacticiansring: true, tacticiansscepter: true,
    tearofthegoddess: true, thiefsgloves: true, titanichydra: true, titansresolve: true, unstableconcoction: true,
    unstabletreasurechest: true, voidstaff: true, warmogsarmor: true, zekesherald: true, zephyr: true,
};
const LEGACY_ITEM_PREFIX = "tft_item_";

function archiveBase(patch: string) {
    return `https://raw.communitydragon.org/${patch}/plugins/rcp-be-lol-game-data/global/default`;
}

export function recapIconCandidates({ id, iconPath, setKey, kind }: RecapIconAsset, configuredBase?: string): ReadonlyArray<string> {
    if (iconPath && /^(?:https?:)?\/\//i.test(iconPath)) return [iconPath];

    const candidates: Array<string> = [];
    const set = setKey?.toLowerCase() ?? "";
    const patch = Object.hasOwn(PATCH_BY_SET, set) ? PATCH_BY_SET[set] : undefined;
    const configured = configuredBase?.replace(/\/+$/, "");

    function add(path: string, archivedPatch?: string) {
        if (archivedPatch) {
            const url = `${archiveBase(archivedPatch)}/${path}`;
            if (!candidates.includes(url)) candidates.push(url);
        }
        if (configured) {
            const url = `${configured}/${path}`;
            if (!candidates.includes(url)) candidates.push(url);
        }
    }

    if (iconPath) {
        const path = iconPath.toLowerCase().replace(/^\/?lol-game-data\/assets\//, "").replace(/^\/+/, "");
        if (path) add(path, patch);
    }

    if (kind === "item") {
        const itemId = id.toLowerCase();
        if (itemId.startsWith(LEGACY_ITEM_PREFIX) && Object.hasOwn(LEGACY_ITEMS, itemId.slice(LEGACY_ITEM_PREFIX.length))) {
            add(`assets/maps/tft/icons/items/hexcore/${itemId}.png`, patch === "16.16" ? patch : LEGACY_ITEM_PATCH);
        }
    }

    return candidates;
}

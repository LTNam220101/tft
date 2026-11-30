import * as PIXI from "pixi.js";

export interface ScreenPt {
    x: number;
    y: number;
}

export interface PixiChampionBarData {
    id: string;
    name: string;
    team: "blue" | "red";
    hp: number;
    maxHp: number;
    lagHp: number;
    screenPos: ScreenPt;
    badges: Array<{ text: string; color: number }>;
}

export interface PixiKegBarData {
    id: number;
    team: "blue" | "red";
    hp: number;
    maxHp: number;
    decayProgress: number; // 0..1
    detonating: boolean;
    screenPos: ScreenPt;
    radiusEdgeScreenPos: ScreenPt;
}

export interface PixiAimGuideData {
    mode: "gangplank" | "mundo";
    // Gangplank E preview
    showKegPreview?: boolean;
    mouseScreen?: ScreenPt;
    mouseRadiusEdgeScreen?: ScreenPt;
    canChain?: boolean;
    chainLinksScreen?: Array<{ from: ScreenPt; to: ScreenPt }>;
    // Mundo Q skillshot corridor (when Smartcast is OFF and aimingQ is true)
    showMundoCorridor?: boolean;
    casterScreen?: ScreenPt;
    endScreen?: ScreenPt;
    leftStartScreen?: ScreenPt;
    leftEndScreen?: ScreenPt;
    rightStartScreen?: ScreenPt;
    rightEndScreen?: ScreenPt;
    tipLeftScreen?: ScreenPt;
    tipRightScreen?: ScreenPt;
    targetLockedScreen?: ScreenPt | null;
}

interface InternalParticle {
    wx: number;
    wy: number;
    vx: number;
    vy: number;
    size: number;
    color: number;
    life: number;
    maxLife: number;
}

interface InternalRing {
    wx: number;
    wy: number;
    radius: number;
    maxRadius: number;
    color: number;
    life: number;
    maxLife: number;
    lineWidth: number;
}

interface InternalFloatingText {
    wx: number;
    wy: number;
    vy: number;
    text: string;
    color: number;
    size: number;
    life: number;
    maxLife: number;
    node: PIXI.Text;
}

export class PixiHudOverlay {
    private app: PIXI.Application | null = null;
    private mountEl: HTMLElement;
    private disposed = false;
    private ready = false;

    private reticleGraphics = new PIXI.Graphics();
    private vfxGraphics = new PIXI.Graphics();
    private hudGraphics = new PIXI.Graphics();
    private labelContainer = new PIXI.Container();
    private floatingTextContainer = new PIXI.Container();

    private labelPool: Array<PIXI.Text> = [];
    private activeLabelCount = 0;

    private particles: Array<InternalParticle> = [];
    private rings: Array<InternalRing> = [];
    private floatingTexts: Array<InternalFloatingText> = [];

    constructor(mountEl: HTMLElement) {
        this.mountEl = mountEl;
        void this.init();
    }

    private async init() {
        const app = new PIXI.Application();
        const w = Math.max(1, this.mountEl.clientWidth || 1060);
        const h = Math.max(1, this.mountEl.clientHeight || 620);

        await app.init({
            width: w,
            height: h,
            backgroundAlpha: 0,
            antialias: true,
            resolution: Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2),
            autoDensity: true,
        });

        if (this.disposed) {
            app.destroy(true, { children: true });
            return;
        }

        this.app = app;
        const canvas = app.canvas as HTMLCanvasElement;
        canvas.style.position = "absolute";
        canvas.style.inset = "0";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.pointerEvents = "none";
        canvas.style.zIndex = "5";
        this.mountEl.appendChild(canvas);

        app.stage.addChild(this.reticleGraphics);
        app.stage.addChild(this.vfxGraphics);
        app.stage.addChild(this.hudGraphics);
        app.stage.addChild(this.labelContainer);
        app.stage.addChild(this.floatingTextContainer);

        this.ready = true;
    }

    public resize(width: number, height: number) {
        if (!this.ready || !this.app) return;
        this.app.renderer.resize(Math.max(1, width), Math.max(1, height));
    }

    public clearAllVfx() {
        this.particles.length = 0;
        this.rings.length = 0;
        for (const ft of this.floatingTexts) {
            this.floatingTextContainer.removeChild(ft.node);
            ft.node.destroy();
        }
        this.floatingTexts.length = 0;
    }

    public spawnBurst(wx: number, wy: number, color: number, count = 20, speed = 220, size = 4.5, life = 0.42) {
        for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const s = (0.3 + Math.random() * 0.85) * speed;
            this.particles.push({
                wx,
                wy,
                vx: Math.cos(a) * s,
                vy: Math.sin(a) * s,
                size: (0.6 + Math.random() * 0.7) * size,
                color,
                life: (0.7 + Math.random() * 0.4) * life,
                maxLife: life,
            });
        }
    }

    public spawnShockwave(wx: number, wy: number, maxRadius: number, color: number, lineWidth = 4, duration = 0.34) {
        this.rings.push({
            wx,
            wy,
            radius: 12,
            maxRadius,
            color,
            life: duration,
            maxLife: duration,
            lineWidth,
        });
    }

    public spawnFloatingText(wx: number, wy: number, text: string, color = 0xffeb3b, size = 16) {
        if (!this.ready) return;
        const node = new PIXI.Text({
            text,
            style: {
                fontFamily: "'Montserrat', 'Be Vietnam Pro', sans-serif",
                fontSize: size,
                fontWeight: "900",
                fill: color,
                stroke: { color: 0x040810, width: 4 },
                dropShadow: {
                    color: 0x000000,
                    blur: 4,
                    distance: 2,
                    alpha: 0.75,
                },
            },
        });
        node.anchor.set(0.5, 0.5);
        this.floatingTextContainer.addChild(node);
        this.floatingTexts.push({
            wx,
            wy,
            vy: -54,
            text,
            color,
            size,
            life: 0.95,
            maxLife: 0.95,
            node,
        });
    }

    private acquireLabel(
        text: string,
        x: number,
        y: number,
        fontSize: number,
        color: number,
        anchorX = 0.5,
        anchorY = 0.5,
    ): PIXI.Text {
        let lbl: PIXI.Text;
        if (this.activeLabelCount < this.labelPool.length) {
            lbl = this.labelPool[this.activeLabelCount];
            lbl.visible = true;
            if (lbl.text !== text) lbl.text = text;
            lbl.style.fontSize = fontSize;
            lbl.style.fill = color;
        } else {
            lbl = new PIXI.Text({
                text,
                style: {
                    fontFamily: "'Be Vietnam Pro', 'Montserrat', sans-serif",
                    fontSize,
                    fontWeight: "800",
                    fill: color,
                    stroke: { color: 0x03070e, width: 3 },
                },
            });
            this.labelPool.push(lbl);
            this.labelContainer.addChild(lbl);
        }
        lbl.anchor.set(anchorX, anchorY);
        lbl.position.set(x, y);
        this.activeLabelCount++;
        return lbl;
    }

    public renderFrame(
        dt: number,
        worldToScreen: (wx: number, wy: number, wz?: number) => ScreenPt,
        champions: Array<PixiChampionBarData>,
        kegs: Array<PixiKegBarData>,
        aimGuide: PixiAimGuideData,
    ) {
        if (!this.ready || !this.app) return;

        // Reset label pool counter
        this.activeLabelCount = 0;

        this.reticleGraphics.clear();
        this.vfxGraphics.clear();
        this.hudGraphics.clear();

        // 1. Render Aiming Guides (Gangplank E/Q or Mundo Q Corridor)
        this.renderAimGuide(aimGuide);

        // 2. Update & Render Particles + Shockwave Rings + Floating Texts
        this.updateAndRenderVfx(dt, worldToScreen);

        // 3. Render Gangplank Powder Keg 3-pip Bars
        for (const keg of kegs) {
            this.renderKegHud(keg);
        }

        // 4. Render Champion Floating Health Bars
        for (const champ of champions) {
            this.renderChampionHud(champ);
        }

        // Hide unused pooled labels
        for (let i = this.activeLabelCount; i < this.labelPool.length; i++) {
            this.labelPool[i].visible = false;
        }
    }

    private renderAimGuide(aim: PixiAimGuideData) {
        const g = this.reticleGraphics;

        if (aim.mode === "gangplank" && aim.showKegPreview && aim.mouseScreen && aim.mouseRadiusEdgeScreen) {
            const s = aim.mouseScreen;
            const rScreen = Math.max(18, Math.hypot(aim.mouseRadiusEdgeScreen.x - s.x, aim.mouseRadiusEdgeScreen.y - s.y));
            const color = aim.canChain ? 0x00e676 : 0xc8aa6e;

            g.circle(s.x, s.y, rScreen)
                .fill({ color, alpha: aim.canChain ? 0.08 : 0.04 })
                .stroke({ width: 2, color, alpha: aim.canChain ? 0.72 : 0.36 });

            if (aim.chainLinksScreen && aim.chainLinksScreen.length > 0) {
                for (const link of aim.chainLinksScreen) {
                    g.moveTo(link.from.x, link.from.y)
                        .lineTo(link.to.x, link.to.y)
                        .stroke({ width: 2.5, color: 0x00e676, alpha: 0.85 });
                }
                this.acquireLabel("🔗 NỐI THÙNG", s.x, s.y - rScreen - 10, 11, 0x69f0ae, 0.5, 0.5);
            }
        }

        if (
            aim.mode === "mundo" &&
            aim.showMundoCorridor &&
            aim.casterScreen &&
            aim.endScreen &&
            aim.leftStartScreen &&
            aim.leftEndScreen &&
            aim.rightStartScreen &&
            aim.rightEndScreen &&
            aim.tipLeftScreen &&
            aim.tipRightScreen
        ) {
            // Corridor polygon
            g.poly([
                aim.leftStartScreen.x,
                aim.leftStartScreen.y,
                aim.leftEndScreen.x,
                aim.leftEndScreen.y,
                aim.rightEndScreen.x,
                aim.rightEndScreen.y,
                aim.rightStartScreen.x,
                aim.rightStartScreen.y,
            ])
                .fill({ color: 0x00e5ff, alpha: 0.14 })
                .stroke({ width: 2, color: 0x00e676, alpha: 0.78 });

            // Center line
            g.moveTo(aim.casterScreen.x, aim.casterScreen.y)
                .lineTo(aim.endScreen.x, aim.endScreen.y)
                .stroke({ width: 2, color: 0x80d8ff, alpha: 0.75 });

            // Arrowhead tip
            g.poly([
                aim.endScreen.x,
                aim.endScreen.y,
                aim.tipLeftScreen.x,
                aim.tipLeftScreen.y,
                aim.tipRightScreen.x,
                aim.tipRightScreen.y,
            ]).fill({ color: 0x00e676, alpha: 0.55 });

            if (aim.targetLockedScreen) {
                g.circle(aim.targetLockedScreen.x, aim.targetLockedScreen.y, 18).stroke({
                    width: 2.5,
                    color: 0xffeb3b,
                    alpha: 0.9,
                });
            }
        }
    }

    private updateAndRenderVfx(dt: number, worldToScreen: (wx: number, wy: number, wz?: number) => ScreenPt) {
        const g = this.vfxGraphics;

        // Shockwave rings
        for (let i = this.rings.length - 1; i >= 0; i--) {
            const r = this.rings[i];
            r.life -= dt;
            if (r.life <= 0) {
                this.rings.splice(i, 1);
                continue;
            }
            const progress = 1 - r.life / r.maxLife;
            r.radius = 12 + (r.maxRadius - 12) * (1 - Math.pow(1 - progress, 2));
            const center = worldToScreen(r.wx, r.wy, 4);
            const edge = worldToScreen(r.wx + r.radius, r.wy, 4);
            const screenR = Math.max(4, Math.hypot(edge.x - center.x, edge.y - center.y));
            const alpha = Math.max(0, r.life / r.maxLife);

            g.circle(center.x, center.y, screenR)
                .fill({ color: r.color, alpha: alpha * 0.12 })
                .stroke({ width: r.lineWidth, color: r.color, alpha: alpha * 0.85 });
        }

        // Particles
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life -= dt;
            if (p.life <= 0) {
                this.particles.splice(i, 1);
                continue;
            }
            p.wx += p.vx * dt;
            p.wy += p.vy * dt;
            p.vx *= 0.92;
            p.vy *= 0.92;
            const s = worldToScreen(p.wx, p.wy, 16);
            const alpha = Math.max(0, p.life / p.maxLife);
            g.circle(s.x, s.y, p.size * (0.5 + 0.5 * alpha)).fill({ color: p.color, alpha });
        }

        // Floating combat text
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            const ft = this.floatingTexts[i];
            ft.life -= dt;
            if (ft.life <= 0) {
                this.floatingTextContainer.removeChild(ft.node);
                ft.node.destroy();
                this.floatingTexts.splice(i, 1);
                continue;
            }
            ft.wy += ft.vy * dt;
            const s = worldToScreen(ft.wx, ft.wy, 54);
            ft.node.position.set(s.x, s.y);
            ft.node.alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
        }
    }

    private renderKegHud(keg: PixiKegBarData) {
        const g = this.hudGraphics;
        const s = keg.screenPos;

        const barW = 46;
        const barH = 8;
        const bx = s.x - barW / 2;
        const by = s.y - 8;

        // Background plate
        g.roundRect(bx - 2, by - 2, barW + 4, barH + 4, 2)
            .fill({ color: 0x050a12, alpha: 0.92 })
            .stroke({
                width: 1.4,
                color: keg.hp === 1 ? 0xffeb3b : keg.team === "blue" ? 0x00b0ff : 0xff5252,
                alpha: 0.95,
            });

        // 3 HP pips
        const pipW = (barW - 4) / 3;
        for (let p = 0; p < 3; p++) {
            const px = bx + p * (pipW + 2);
            if (p < keg.hp) {
                const fillColor = keg.hp === 1 ? 0xffea00 : keg.team === "blue" ? 0x29b6f6 : 0xff5252;
                g.rect(px, by, pipW, barH).fill({ color: fillColor, alpha: 1 });
            } else {
                g.rect(px, by, pipW, barH).fill({ color: 0xffffff, alpha: 0.1 });
            }
        }

        // Decay progress bar when HP > 1
        if (keg.hp > 1 && !keg.detonating) {
            g.rect(bx, by + barH + 2, barW * Math.max(0, Math.min(1, keg.decayProgress)), 2).fill({
                color: 0xffd54f,
                alpha: 0.9,
            });
        }

        // Number badge
        const badgeText = keg.detonating ? "💥" : `${keg.hp}`;
        const badgeColor = keg.hp === 1 ? 0xffea00 : 0xffffff;
        this.acquireLabel(badgeText, s.x, by - 9, keg.hp === 1 ? 13 : 11, badgeColor, 0.5, 0.5);
    }

    private renderChampionHud(champ: PixiChampionBarData) {
        const g = this.hudGraphics;
        const s = champ.screenPos;

        const barW = 92;
        const barH = 10;
        const bx = s.x - barW / 2;
        const by = s.y;

        // Nameplate
        this.acquireLabel(
            champ.name,
            s.x,
            by - 10,
            11.5,
            champ.team === "blue" ? 0xe1f5fe : 0xffebee,
            0.5,
            0.5,
        );

        // Status Badges above nameplate
        if (champ.badges.length > 0) {
            champ.badges.forEach((b, idx) => {
                this.acquireLabel(b.text, s.x, by - 25 - idx * 14, 11, b.color, 0.5, 0.5);
            });
        }

        // Level badge box on left
        g.roundRect(bx - 19, by - 1, 17, barH + 2, 2)
            .fill({ color: 0x0a1422, alpha: 0.95 })
            .stroke({ width: 1.2, color: 0xc8aa6e, alpha: 0.95 });
        this.acquireLabel("18", bx - 10.5, by + barH / 2, 9.5, 0xf0e6d2, 0.5, 0.5);

        // Outer frame
        g.rect(bx - 1, by - 1, barW + 2, barH + 2)
            .fill({ color: 0x040810, alpha: 0.92 })
            .stroke({ width: 1.2, color: 0xc8aa6e, alpha: 0.85 });

        // White lag bar
        const lagRatio = Math.max(0, Math.min(1, champ.lagHp / champ.maxHp));
        if (lagRatio > 0) {
            g.rect(bx, by, barW * lagRatio, barH).fill({ color: 0xffffff, alpha: 0.82 });
        }

        // Main team HP fill
        const hpRatio = Math.max(0, Math.min(1, champ.hp / champ.maxHp));
        if (hpRatio > 0) {
            const mainColor = champ.team === "blue" ? 0x00e676 : 0xff3d57;
            g.rect(bx, by, barW * hpRatio, barH).fill({ color: mainColor, alpha: 1 });
        }

        // 200-HP tick marks
        const tickCount = Math.floor(champ.maxHp / 200);
        for (let i = 1; i < tickCount; i++) {
            const tx = bx + (barW / tickCount) * i;
            g.moveTo(tx, by)
                .lineTo(tx, by + barH * 0.65)
                .stroke({ width: 1, color: 0x000000, alpha: 0.55 });
        }
    }

    public dispose() {
        this.disposed = true;
        if (this.app) {
            this.app.destroy(true, { children: true });
            this.app = null;
        }
    }
}

import * as THREE from "three";

export interface GPChampState {
    x: number;
    y: number;
    vx: number;
    vy: number;
    facingAngle: number;
    qCastAnim: number;
    meleeAnim: number;
    orangeAnim: number;
    passiveReady: boolean;
    ghostTimer: number;
}

export interface GPKegState {
    id: number;
    x: number;
    y: number;
    team: "blue" | "red";
    hp: number;
    detonating: boolean;
}

export interface GPBulletState {
    id: number;
    x: number;
    y: number;
}

interface TorchEntry {
    flame: THREE.Mesh;
    light: THREE.PointLight;
    phase: number;
}

interface KrakenTentacleEntry {
    group: THREE.Group;
    phase: number;
    speed: number;
    baseRotZ: number;
}

interface KegVisualEntry {
    group: THREE.Group;
    barrelCluster: THREE.Group;
    spark: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
    innerRingMat: THREE.MeshBasicMaterial;
    team: "blue" | "red";
}

interface Explosion3DEntry {
    group: THREE.Group;
    coreMat: THREE.MeshBasicMaterial;
    ringMat: THREE.MeshBasicMaterial;
    light: THREE.PointLight;
    debris: Array<{ mesh: THREE.Mesh; vx: number; vy: number; vz: number }>;
    life: number;
    maxLife: number;
}

interface GPChampMeshBundle {
    root: THREE.Group;
    bodyGroup: THREE.Group;
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    muzzleFlash: THREE.Mesh;
    muzzleMat: THREE.MeshBasicMaterial;
    flameMat: THREE.MeshBasicMaterial;
    passiveRingMat: THREE.MeshBasicMaterial;
    orangeOrb: THREE.Group;
}

export class GangplankThreeScene {
    public readonly worldW = 1060;
    public readonly worldH = 620;
    public readonly cx = 530;
    public readonly cy = 310;
    public readonly kegRadius = 128;

    private container: HTMLElement;
    private viewW = 1060;
    private viewH = 620;

    private scene: THREE.Scene;
    private camera: THREE.PerspectiveCamera;
    private renderer: THREE.WebGLRenderer;
    private raycaster = new THREE.Raycaster();
    private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    private torches: Array<TorchEntry> = [];
    private krakenTentacles: Array<KrakenTentacleEntry> = [];
    private krakenEyeLight: THREE.PointLight | null = null;

    private blueGP: GPChampMeshBundle;
    private redGP: GPChampMeshBundle;
    private kegMeshes = new Map<number, KegVisualEntry>();
    private bulletMeshes = new Map<number, THREE.Mesh>();
    private fuseLineGroup = new THREE.Group();
    private explosions3D: Array<Explosion3DEntry> = [];
    private moveMarker: THREE.Mesh;
    private moveMarkerTimer = 0;

    constructor(container: HTMLElement) {
        this.container = container;
        this.viewW = Math.max(1, container.clientWidth || 1060);
        this.viewH = Math.max(1, container.clientHeight || 620);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x040b12);
        this.scene.fog = new THREE.FogExp2(0x040b12, 0.00052);

        this.camera = new THREE.PerspectiveCamera(40, this.viewW / this.viewH, 10, 4000);
        this.camera.position.set(0, 745, 495);
        this.camera.lookAt(0, -12, 18);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        this.renderer.setSize(this.viewW, this.viewH);
        this.renderer.setPixelRatio(Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.18;

        const dom = this.renderer.domElement;
        dom.style.position = "absolute";
        dom.style.inset = "0";
        dom.style.width = "100%";
        dom.style.height = "100%";
        this.container.appendChild(dom);

        this.setupLights();
        this.buildBilgewaterArena();
        this.buildKrakenMonument();

        this.blueGP = this.createGangplankMesh("blue");
        this.redGP = this.createGangplankMesh("red");
        this.scene.add(this.blueGP.root);
        this.scene.add(this.redGP.root);
        this.scene.add(this.fuseLineGroup);

        const markerGeo = new THREE.RingGeometry(6, 15, 24);
        markerGeo.rotateX(-Math.PI / 2);
        const markerMat = new THREE.MeshBasicMaterial({
            color: 0x00e676,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
        });
        this.moveMarker = new THREE.Mesh(markerGeo, markerMat);
        this.moveMarker.visible = false;
        this.scene.add(this.moveMarker);
    }

    public resize(width: number, height: number) {
        this.viewW = Math.max(1, width);
        this.viewH = Math.max(1, height);
        this.camera.aspect = this.viewW / this.viewH;
        // Adjust camera distance slightly on narrow viewports so full arena stays framed
        const aspectScale = Math.max(1, (1060 / 620) / this.camera.aspect * 0.92);
        this.camera.position.set(0, 745 * aspectScale, 495 * aspectScale);
        this.camera.lookAt(0, -12, 18);
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(this.viewW, this.viewH);
    }

    public to3D(wx: number, wy: number) {
        return { x: wx - this.cx, z: wy - this.cy };
    }

    public screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
        const hit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
            return {
                x: Math.max(40, Math.min(this.worldW - 40, hit.x + this.cx)),
                y: Math.max(40, Math.min(this.worldH - 40, hit.z + this.cy)),
            };
        }
        return { x: this.cx, y: this.cy };
    }

    public worldToScreen(wx: number, wy: number, heightOffset = 0): { x: number; y: number } {
        const p = this.to3D(wx, wy);
        const vec = new THREE.Vector3(p.x, heightOffset, p.z);
        vec.project(this.camera);
        return {
            x: (vec.x * 0.5 + 0.5) * this.viewW,
            y: (-vec.y * 0.5 + 0.5) * this.viewH,
        };
    }

    private setupLights() {
        const hemi = new THREE.HemisphereLight(0x90caf9, 0x1a120b, 0.85);
        this.scene.add(hemi);

        const dirLight = new THREE.DirectionalLight(0xffe0b2, 1.35);
        dirLight.position.set(220, 620, 320);
        dirLight.castShadow = true;
        dirLight.shadow.mapSize.width = 2048;
        dirLight.shadow.mapSize.height = 2048;
        dirLight.shadow.camera.near = 100;
        dirLight.shadow.camera.far = 1600;
        const d = 620;
        dirLight.shadow.camera.left = -d;
        dirLight.shadow.camera.right = d;
        dirLight.shadow.camera.top = d;
        dirLight.shadow.camera.bottom = -d;
        dirLight.shadow.bias = -0.0005;
        this.scene.add(dirLight);

        const seaLight = new THREE.PointLight(0x00bfa5, 2.2, 680);
        seaLight.position.set(0, 95, -240);
        this.scene.add(seaLight);

        const lanternBlue = new THREE.PointLight(0xff9100, 1.4, 520);
        lanternBlue.position.set(-290, 110, 40);
        this.scene.add(lanternBlue);

        const lanternRed = new THREE.PointLight(0xff6d00, 1.4, 520);
        lanternRed.position.set(290, 110, 40);
        this.scene.add(lanternRed);
    }

    private createButcherBridgeTexture(): THREE.CanvasTexture {
        const canvas = document.createElement("canvas");
        canvas.width = 2048;
        canvas.height = 1280;
        const ctx = canvas.getContext("2d")!;

        const seaGrad = ctx.createRadialGradient(1024, 640, 200, 1024, 640, 1200);
        seaGrad.addColorStop(0, "#0c222b");
        seaGrad.addColorStop(0.55, "#07161d");
        seaGrad.addColorStop(1, "#030a0e");
        ctx.fillStyle = seaGrad;
        ctx.fillRect(0, 0, 2048, 1280);

        ctx.save();
        ctx.translate(1024, 650);
        ctx.scale(1.38, 0.9);
        ctx.beginPath();
        ctx.arc(0, 0, 560, 0, Math.PI * 2);
        ctx.clip();

        const woodGrad = ctx.createLinearGradient(-560, 0, 560, 0);
        woodGrad.addColorStop(0, "#2b1c12");
        woodGrad.addColorStop(0.45, "#3a2518");
        woodGrad.addColorStop(0.55, "#3e2719");
        woodGrad.addColorStop(1, "#2a1b11");
        ctx.fillStyle = woodGrad;
        ctx.fillRect(-600, -600, 1200, 1200);

        ctx.strokeStyle = "rgba(10, 5, 2, 0.55)";
        ctx.lineWidth = 4;
        for (let y = -560; y <= 560; y += 36) {
            ctx.beginPath();
            ctx.moveTo(-600, y);
            ctx.lineTo(600, y);
            ctx.stroke();
            for (let x = -540; x <= 540; x += 140) {
                const offset = (Math.floor((y + 600) / 36) % 2) * 70;
                ctx.beginPath();
                ctx.moveTo(x + offset, y);
                ctx.lineTo(x + offset, y + 36);
                ctx.stroke();
            }
        }

        ctx.strokeStyle = "rgba(200, 170, 110, 0.25)";
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(0, 0, 220, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "rgba(0, 229, 255, 0.16)";
        ctx.lineWidth = 4;
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * 55, Math.sin(a) * 55);
            ctx.lineTo(Math.cos(a) * 215, Math.sin(a) * 215);
            ctx.stroke();
        }

        ctx.strokeStyle = "rgba(200, 170, 110, 0.55)";
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.arc(0, 0, 550, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        const tex = new THREE.CanvasTexture(canvas);
        tex.anisotropy = 4;
        return tex;
    }

    private buildBilgewaterArena() {
        const floorGeo = new THREE.PlaneGeometry(1600, 1000);
        floorGeo.rotateX(-Math.PI / 2);
        const floorMat = new THREE.MeshStandardMaterial({
            map: this.createButcherBridgeTexture(),
            roughness: 0.84,
            metalness: 0.14,
        });
        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.receiveShadow = true;
        this.scene.add(floorMesh);

        const wallGroup = new THREE.Group();
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.88, metalness: 0.15 });
        const woodPostMat = new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.85, metalness: 0.1 });
        const brassMat = new THREE.MeshStandardMaterial({
            color: 0xc8aa6e,
            roughness: 0.35,
            metalness: 0.8,
            emissive: 0x3e2723,
            emissiveIntensity: 0.25,
        });

        const totalSegs = 38;
        for (let i = 0; i < totalSegs; i++) {
            const t = i / totalSegs;
            const angle = t * Math.PI * 2;
            if (Math.sin(angle) < -0.55 && Math.abs(Math.cos(angle)) < 0.68) continue;

            const rx = Math.cos(angle) * 498;
            const rz = Math.sin(angle) * 292;
            const h = 28 + (i % 3) * 10;

            const segGeo = new THREE.DodecahedronGeometry(26, 1);
            const seg = new THREE.Mesh(segGeo, stoneMat);
            seg.position.set(rx, h * 0.35, rz);
            seg.scale.set(1.25, h / 28, 1.1);
            seg.rotation.y = angle;
            seg.castShadow = true;
            seg.receiveShadow = true;
            wallGroup.add(seg);

            if (i % 4 === 0) {
                const post = new THREE.Mesh(new THREE.CylinderGeometry(8, 10, 62, 8), woodPostMat);
                post.position.set(rx * 0.96, 31, rz * 0.96);
                post.castShadow = true;
                wallGroup.add(post);

                const cap = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 6, 8), brassMat);
                cap.position.set(rx * 0.96, 62, rz * 0.96);
                wallGroup.add(cap);
            }
        }
        this.scene.add(wallGroup);

        const torchPositions = [
            { x: -390, z: -155 },
            { x: 390, z: -155 },
            { x: -420, z: 145 },
            { x: 420, z: 145 },
        ];
        torchPositions.forEach((tp, idx) => {
            const stand = new THREE.Mesh(new THREE.CylinderGeometry(6, 9, 48, 8), woodPostMat);
            stand.position.set(tp.x, 24, tp.z);
            this.scene.add(stand);

            const flameMat = new THREE.MeshBasicMaterial({ color: idx % 2 === 0 ? 0xff9100 : 0x00e676 });
            const flame = new THREE.Mesh(new THREE.ConeGeometry(8, 20, 8), flameMat);
            flame.position.set(tp.x, 56, tp.z);
            this.scene.add(flame);

            const light = new THREE.PointLight(idx % 2 === 0 ? 0xff9100 : 0x00e676, 1.3, 280);
            light.position.set(tp.x, 64, tp.z);
            this.scene.add(light);
            this.torches.push({ flame, light, phase: idx * 1.5 });
        });
    }

    private buildKrakenMonument() {
        const group = new THREE.Group();
        group.position.set(0, 0, -238);

        const poolMesh = new THREE.Mesh(
            new THREE.CircleGeometry(125, 36).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0x00bfa5, transparent: true, opacity: 0.28 }),
        );
        poolMesh.position.y = 1.2;
        group.add(poolMesh);

        const tentacleMat = new THREE.MeshStandardMaterial({
            color: 0x00695c,
            roughness: 0.35,
            metalness: 0.25,
            emissive: 0x004d40,
            emissiveIntensity: 0.45,
        });

        const configs = [
            { x: -68, z: -10, scale: 1.1, phase: 0.0, rotZ: 0.22 },
            { x: 68, z: -10, scale: 1.1, phase: 2.1, rotZ: -0.22 },
            { x: -32, z: -38, scale: 0.85, phase: 1.1, rotZ: 0.12 },
            { x: 32, z: -38, scale: 0.85, phase: 3.3, rotZ: -0.12 },
        ];
        configs.forEach((cfg) => {
            const tGroup = new THREE.Group();
            tGroup.position.set(cfg.x, 0, cfg.z);
            tGroup.scale.setScalar(cfg.scale);

            const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(7, 13, 42, 10), tentacleMat);
            seg1.position.y = 20;
            tGroup.add(seg1);

            const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(4, 7, 34, 10), tentacleMat);
            seg2.position.set(0, 52, 6);
            seg2.rotation.x = 0.28;
            tGroup.add(seg2);

            const tip = new THREE.Mesh(new THREE.ConeGeometry(4, 22, 8), tentacleMat);
            tip.position.set(0, 75, 14);
            tip.rotation.x = 0.52;
            tGroup.add(tip);

            group.add(tGroup);
            this.krakenTentacles.push({
                group: tGroup,
                phase: cfg.phase,
                speed: 2.1,
                baseRotZ: cfg.rotZ,
            });
        });

        const cannonMat = new THREE.MeshStandardMaterial({ color: 0x1c262b, roughness: 0.4, metalness: 0.85 });
        [-115, 115].forEach((cx) => {
            const cannon = new THREE.Group();
            cannon.position.set(cx, 16, 12);
            cannon.rotation.y = cx < 0 ? 0.35 : -0.35;
            const barrel = new THREE.Mesh(new THREE.CylinderGeometry(7, 9, 34, 12).rotateX(Math.PI / 2), cannonMat);
            barrel.position.y = 6;
            cannon.add(barrel);
            group.add(cannon);
        });

        this.krakenEyeLight = new THREE.PointLight(0x00e5ff, 1.8, 320);
        this.krakenEyeLight.position.set(0, 58, -10);
        group.add(this.krakenEyeLight);

        this.scene.add(group);
    }

    private createGangplankMesh(team: "blue" | "red"): GPChampMeshBundle {
        const isBlue = team === "blue";
        const root = new THREE.Group();

        const ringGeo = new THREE.RingGeometry(24, 29, 32);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
            color: isBlue ? 0x00b0ff : 0xff334b,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = 1.5;
        root.add(ring);

        const passiveRingGeo = new THREE.RingGeometry(30, 34, 32);
        passiveRingGeo.rotateX(-Math.PI / 2);
        const passiveRingMat = new THREE.MeshBasicMaterial({
            color: 0xff9100,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.0,
        });
        const passiveRing = new THREE.Mesh(passiveRingGeo, passiveRingMat);
        passiveRing.position.y = 2.0;
        root.add(passiveRing);

        const bodyGroup = new THREE.Group();
        root.add(bodyGroup);

        const coatColor = isBlue ? 0x154c79 : 0x8b1e24;
        const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.55, metalness: 0.2 });
        const skinMat = new THREE.MeshStandardMaterial({ color: 0xd7a17c, roughness: 0.65, metalness: 0.05 });
        const goldMat = new THREE.MeshStandardMaterial({
            color: 0xffca28,
            roughness: 0.3,
            metalness: 0.85,
            emissive: 0x4a3200,
            emissiveIntensity: 0.3,
        });
        const bootMat = new THREE.MeshStandardMaterial({ color: 0x1e140f, roughness: 0.8 });

        const leftLeg = new THREE.Group();
        leftLeg.position.set(-7, 14, 0);
        const lBoot = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5, 15, 8), bootMat);
        lBoot.position.y = -6;
        leftLeg.add(lBoot);
        bodyGroup.add(leftLeg);

        const rightLeg = new THREE.Group();
        rightLeg.position.set(7, 14, 0);
        const rBoot = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5, 15, 8), bootMat);
        rBoot.position.y = -6;
        rightLeg.add(rBoot);
        bodyGroup.add(rightLeg);

        const torso = new THREE.Mesh(new THREE.CylinderGeometry(13, 16, 26, 12), coatMat);
        torso.position.y = 24;
        torso.castShadow = true;
        bodyGroup.add(torso);

        const belt = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 15, 5, 12), bootMat);
        belt.position.y = 16;
        bodyGroup.add(belt);

        const lPauldron = new THREE.Mesh(new THREE.SphereGeometry(7.5, 10, 10), goldMat);
        lPauldron.position.set(-15, 34, 0);
        lPauldron.scale.set(1.2, 0.8, 1.1);
        bodyGroup.add(lPauldron);

        const rPauldron = new THREE.Mesh(new THREE.SphereGeometry(7.5, 10, 10), goldMat);
        rPauldron.position.set(15, 34, 0);
        rPauldron.scale.set(1.2, 0.8, 1.1);
        bodyGroup.add(rPauldron);

        const headGroup = new THREE.Group();
        headGroup.position.set(0, 41, 1);
        bodyGroup.add(headGroup);

        const head = new THREE.Mesh(new THREE.SphereGeometry(8.5, 12, 12), skinMat);
        headGroup.add(head);

        const beard = new THREE.Mesh(
            new THREE.ConeGeometry(7.5, 12, 8),
            new THREE.MeshStandardMaterial({ color: 0x261c17, roughness: 0.9 }),
        );
        beard.position.set(0, -5, 4);
        beard.rotation.x = Math.PI;
        headGroup.add(beard);

        const hatGroup = new THREE.Group();
        hatGroup.position.set(0, 5.5, 0);
        const hatBrim = new THREE.Mesh(
            new THREE.CylinderGeometry(16, 16, 2.2, 3),
            new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.7 }),
        );
        hatBrim.rotation.y = Math.PI;
        hatGroup.add(hatBrim);

        const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(7, 9.5, 8, 10), coatMat);
        hatCrown.position.y = 4;
        hatGroup.add(hatCrown);

        const skullBadge = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 8), goldMat);
        skullBadge.position.set(0, 4.5, 8.5);
        hatGroup.add(skullBadge);
        headGroup.add(hatGroup);

        // Left Arm: Flintlock Pistol (Q)
        const leftArm = new THREE.Group();
        leftArm.position.set(-17, 31, 2);
        const lArmMesh = new THREE.Mesh(new THREE.CylinderGeometry(4, 3.5, 14, 8), coatMat);
        lArmMesh.position.set(0, -5, 4);
        lArmMesh.rotation.x = Math.PI / 3;
        leftArm.add(lArmMesh);

        const pistolGroup = new THREE.Group();
        pistolGroup.position.set(0, -8, 12);
        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(2.0, 2.4, 15, 8).rotateX(Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: 0xb0bec5, metalness: 0.85, roughness: 0.25 }),
        );
        barrel.position.z = 5;
        pistolGroup.add(barrel);

        const muzzleMat = new THREE.MeshBasicMaterial({ color: 0xffea00, transparent: true, opacity: 0.0 });
        const muzzleFlash = new THREE.Mesh(new THREE.SphereGeometry(6, 8, 8), muzzleMat);
        muzzleFlash.position.z = 14;
        pistolGroup.add(muzzleFlash);

        leftArm.add(pistolGroup);
        bodyGroup.add(leftArm);

        // Right Arm: Fiery Pirate Cutlass (Passive / Melee)
        const rightArm = new THREE.Group();
        rightArm.position.set(17, 31, 2);
        const rArmMesh = new THREE.Mesh(new THREE.CylinderGeometry(4, 3.5, 14, 8), coatMat);
        rArmMesh.position.set(0, -5, 4);
        rArmMesh.rotation.x = Math.PI / 3;
        rightArm.add(rArmMesh);

        const cutlassGroup = new THREE.Group();
        cutlassGroup.position.set(0, -8, 10);
        const guard = new THREE.Mesh(new THREE.SphereGeometry(3.8, 8, 8), goldMat);
        cutlassGroup.add(guard);

        const bladeGeo = new THREE.BoxGeometry(2.2, 4.5, 28);
        bladeGeo.translate(0, 0, 14);
        const bladeMat = new THREE.MeshStandardMaterial({
            color: 0xeceff1,
            metalness: 0.9,
            roughness: 0.15,
            emissive: 0xff6d00,
            emissiveIntensity: 0.35,
        });
        const blade = new THREE.Mesh(bladeGeo, bladeMat);
        cutlassGroup.add(blade);

        const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9100, transparent: true, opacity: 0.75 });
        const bladeFlame = new THREE.Mesh(new THREE.BoxGeometry(3.5, 6.2, 26).translate(0, 0, 14), flameMat);
        cutlassGroup.add(bladeFlame);

        rightArm.add(cutlassGroup);
        bodyGroup.add(rightArm);

        const orangeOrb = new THREE.Group();
        orangeOrb.position.set(0, 56, 0);
        orangeOrb.visible = false;
        const orangeMesh = new THREE.Mesh(
            new THREE.SphereGeometry(7, 12, 12),
            new THREE.MeshStandardMaterial({
                color: 0xff6d00,
                emissive: 0xff9100,
                emissiveIntensity: 0.6,
                roughness: 0.4,
            }),
        );
        orangeOrb.add(orangeMesh);
        root.add(orangeOrb);

        return {
            root,
            bodyGroup,
            leftLeg,
            rightLeg,
            leftArm,
            rightArm,
            muzzleFlash,
            muzzleMat,
            flameMat,
            passiveRingMat,
            orangeOrb,
        };
    }

    private createPowderKegMesh(team: "blue" | "red"): KegVisualEntry {
        const isBlue = team === "blue";
        const group = new THREE.Group();

        const radiusRingGeo = new THREE.RingGeometry(this.kegRadius - 3.5, this.kegRadius, 48);
        radiusRingGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
            color: isBlue ? 0x00b0ff : 0xff5252,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.42,
        });
        const radiusRing = new THREE.Mesh(radiusRingGeo, ringMat);
        radiusRing.position.y = 1.2;
        group.add(radiusRing);

        const innerRingGeo = new THREE.RingGeometry(20, 24, 24);
        innerRingGeo.rotateX(-Math.PI / 2);
        const innerRingMat = new THREE.MeshBasicMaterial({
            color: 0xffd54f,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.0,
        });
        const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
        innerRing.position.y = 1.6;
        group.add(innerRing);

        const barrelCluster = new THREE.Group();
        group.add(barrelCluster);

        const woodMat = new THREE.MeshStandardMaterial({ color: 0x5d3a1a, roughness: 0.8, metalness: 0.1 });
        const body = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 28, 14), woodMat);
        body.position.y = 14;
        body.castShadow = true;
        body.receiveShadow = true;
        barrelCluster.add(body);

        const belly = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 14, 14), woodMat);
        belly.position.y = 14;
        barrelCluster.add(belly);

        const hoopMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.4, metalness: 0.85 });
        [6, 22].forEach((hy) => {
            const hoop = new THREE.Mesh(new THREE.CylinderGeometry(15.3, 15.3, 3, 14), hoopMat);
            hoop.position.y = hy;
            barrelCluster.add(hoop);
        });

        const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffea00 });
        const spark = new THREE.Mesh(new THREE.SphereGeometry(4.2, 8, 8), sparkMat);
        spark.position.set(0, 34, 0);
        barrelCluster.add(spark);

        return { group, barrelCluster, spark, ringMat, innerRingMat, team };
    }

    public spawnExplosion3D(wx: number, wy: number) {
        const p = this.to3D(wx, wy);
        const expGroup = new THREE.Group();
        expGroup.position.set(p.x, 4, p.z);

        const coreMat = new THREE.MeshBasicMaterial({ color: 0xff9100, transparent: true, opacity: 0.9 });
        const core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 16), coreMat);
        expGroup.add(core);

        const ringGeo = new THREE.RingGeometry(0.7, 1.0, 32);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0xffea00,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = 2;
        expGroup.add(ring);

        const light = new THREE.PointLight(0xff6d00, 4.0, 360);
        light.position.y = 35;
        expGroup.add(light);

        const debris: Array<{ mesh: THREE.Mesh; vx: number; vy: number; vz: number }> = [];
        const woodMat = new THREE.MeshBasicMaterial({ color: 0xffab00 });
        for (let i = 0; i < 10; i++) {
            const chunk = new THREE.Mesh(new THREE.BoxGeometry(5, 2.5, 9), woodMat);
            const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
            const spd = 120 + Math.random() * 160;
            debris.push({
                mesh: chunk,
                vx: Math.cos(ang) * spd,
                vy: 140 + Math.random() * 120,
                vz: Math.sin(ang) * spd,
            });
            expGroup.add(chunk);
        }

        this.scene.add(expGroup);
        this.explosions3D.push({ group: expGroup, coreMat, ringMat, light, debris, life: 0.42, maxLife: 0.42 });
    }

    public showMoveMarker(wx: number, wy: number) {
        const p = this.to3D(wx, wy);
        this.moveMarker.position.set(p.x, 2, p.z);
        this.moveMarker.visible = true;
        this.moveMarkerTimer = 0.38;
    }

    private updateGPChampion(mesh: GPChampMeshBundle, state: GPChampState, time: number) {
        const p = this.to3D(state.x, state.y);
        mesh.root.position.set(p.x, 0, p.z);

        const targetRotY = -state.facingAngle + Math.PI / 2;
        mesh.bodyGroup.rotation.y = targetRotY;

        const speed = Math.hypot(state.vx, state.vy);
        if (speed > 5) {
            const walkCycle = time * 15;
            mesh.leftLeg.rotation.x = Math.sin(walkCycle) * 0.55;
            mesh.rightLeg.rotation.x = -Math.sin(walkCycle) * 0.55;
            mesh.bodyGroup.position.y = Math.abs(Math.sin(walkCycle * 2)) * 2.2;
        } else {
            mesh.leftLeg.rotation.x *= 0.85;
            mesh.rightLeg.rotation.x *= 0.85;
            mesh.bodyGroup.position.y = Math.sin(time * 3) * 0.8;
        }

        if (state.qCastAnim > 0) {
            mesh.leftArm.rotation.x = -0.85;
            mesh.muzzleMat.opacity = Math.min(1, state.qCastAnim * 4);
            mesh.muzzleFlash.scale.setScalar(0.8 + Math.sin(time * 50) * 0.35);
        } else {
            mesh.leftArm.rotation.x *= 0.82;
            mesh.muzzleMat.opacity = 0;
        }

        if (state.meleeAnim > 0) {
            mesh.rightArm.rotation.x = -1.2 + Math.sin((1 - state.meleeAnim / 0.25) * Math.PI) * 2.1;
        } else {
            mesh.rightArm.rotation.x *= 0.82;
        }

        mesh.flameMat.opacity = state.passiveReady ? 0.55 + Math.sin(time * 12) * 0.25 : 0.0;
        mesh.passiveRingMat.opacity = state.passiveReady ? 0.45 + Math.sin(time * 8) * 0.2 : 0.0;

        if (state.orangeAnim > 0) {
            mesh.orangeOrb.visible = true;
            mesh.orangeOrb.position.y = 54 + (1 - state.orangeAnim / 0.45) * 18;
            mesh.orangeOrb.rotation.y = time * 8;
        } else {
            mesh.orangeOrb.visible = false;
        }
    }

    public render(
        dt: number,
        time: number,
        blueState: GPChampState,
        redState: GPChampState,
        kegs: Array<GPKegState>,
        bullets: Array<GPBulletState>,
    ) {
        this.torches.forEach((t) => {
            const s = 0.88 + Math.sin(time * 11 + t.phase) * 0.16;
            t.flame.scale.set(s, s * 1.15, s);
            t.light.intensity = 1.2 + Math.sin(time * 13 + t.phase) * 0.25;
        });

        this.krakenTentacles.forEach((kt) => {
            kt.group.rotation.z = kt.baseRotZ + Math.sin(time * kt.speed + kt.phase) * 0.14;
            kt.group.rotation.x = Math.cos(time * kt.speed * 0.8 + kt.phase) * 0.1;
        });
        if (this.krakenEyeLight) {
            this.krakenEyeLight.intensity = 1.6 + Math.sin(time * 4) * 0.4;
        }

        if (this.moveMarkerTimer > 0) {
            this.moveMarkerTimer -= dt;
            const s = 0.6 + (0.38 - this.moveMarkerTimer) * 2.2;
            this.moveMarker.scale.set(s, 1, s);
            if (this.moveMarkerTimer <= 0) this.moveMarker.visible = false;
        }

        this.updateGPChampion(this.blueGP, blueState, time);
        this.updateGPChampion(this.redGP, redState, time);

        // Sync Kegs
        const activeKegIds = new Set<number>();
        for (const k of kegs) {
            activeKegIds.add(k.id);
            let entry = this.kegMeshes.get(k.id);
            if (!entry) {
                entry = this.createPowderKegMesh(k.team);
                this.scene.add(entry.group);
                this.kegMeshes.set(k.id, entry);
            }
            const p = this.to3D(k.x, k.y);
            entry.group.position.set(p.x, 0, p.z);

            const sparkScale = k.hp === 1 ? 1.35 + Math.sin(time * 24) * 0.35 : 0.85 + Math.sin(time * 12) * 0.2;
            entry.spark.scale.setScalar(sparkScale);

            if (k.hp === 1) {
                entry.innerRingMat.opacity = 0.65 + Math.sin(time * 14) * 0.25;
                entry.ringMat.opacity = 0.58 + Math.sin(time * 10) * 0.18;
                entry.ringMat.color.setHex(k.team === "blue" ? 0x00e5ff : 0xff6d00);
            } else {
                entry.innerRingMat.opacity = 0.0;
                entry.ringMat.opacity = 0.32;
                entry.ringMat.color.setHex(k.team === "blue" ? 0x00b0ff : 0xff5252);
            }

            if (k.detonating) {
                const swell = 1.18 + Math.sin(time * 40) * 0.12;
                entry.barrelCluster.scale.set(swell, swell, swell);
            } else {
                entry.barrelCluster.scale.set(1, 1, 1);
            }
        }
        for (const [id, entry] of this.kegMeshes.entries()) {
            if (!activeKegIds.has(id)) {
                this.scene.remove(entry.group);
                this.kegMeshes.delete(id);
            }
        }

        // Sync Fuse Connections
        while (this.fuseLineGroup.children.length > 0) {
            const child = this.fuseLineGroup.children[0] as THREE.Mesh;
            this.fuseLineGroup.remove(child);
            child.geometry.dispose();
            (child.material as THREE.Material).dispose();
        }
        const linkDist = this.kegRadius * 2;
        for (let i = 0; i < kegs.length; i++) {
            for (let j = i + 1; j < kegs.length; j++) {
                const a = kegs[i];
                const b = kegs[j];
                const dist = Math.hypot(a.x - b.x, a.y - b.y);
                if (dist <= linkDist) {
                    const pa = this.to3D(a.x, a.y);
                    const pb = this.to3D(b.x, b.y);
                    const midX = (pa.x + pb.x) * 0.5;
                    const midZ = (pa.z + pb.z) * 0.5;
                    const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
                    const angle = Math.atan2(pb.z - pa.z, pb.x - pa.x);

                    const fuseGeo = new THREE.PlaneGeometry(len, 5);
                    fuseGeo.rotateX(-Math.PI / 2);
                    fuseGeo.rotateY(-angle);
                    const isHot = a.detonating || b.detonating || a.hp === 1 || b.hp === 1;
                    const fuseMat = new THREE.MeshBasicMaterial({
                        color: isHot ? 0xffab00 : 0xc8aa6e,
                        side: THREE.DoubleSide,
                        transparent: true,
                        opacity: isHot ? 0.72 + Math.sin(time * 18) * 0.2 : 0.42,
                    });
                    const fuseMesh = new THREE.Mesh(fuseGeo, fuseMat);
                    fuseMesh.position.set(midX, 2.2, midZ);
                    this.fuseLineGroup.add(fuseMesh);
                }
            }
        }

        // Sync Bullets
        const activeBulletIds = new Set<number>();
        for (const b of bullets) {
            activeBulletIds.add(b.id);
            let bMesh = this.bulletMeshes.get(b.id);
            if (!bMesh) {
                bMesh = new THREE.Mesh(
                    new THREE.SphereGeometry(5.5, 10, 10),
                    new THREE.MeshBasicMaterial({ color: 0xffea00 }),
                );
                this.scene.add(bMesh);
                this.bulletMeshes.set(b.id, bMesh);
            }
            const p = this.to3D(b.x, b.y);
            bMesh.position.set(p.x, 22, p.z);
        }
        for (const [id, mesh] of this.bulletMeshes.entries()) {
            if (!activeBulletIds.has(id)) {
                this.scene.remove(mesh);
                this.bulletMeshes.delete(id);
            }
        }

        // Update 3D Explosions
        for (let i = this.explosions3D.length - 1; i >= 0; i--) {
            const exp = this.explosions3D[i];
            exp.life -= dt;
            if (exp.life <= 0) {
                this.scene.remove(exp.group);
                this.explosions3D.splice(i, 1);
                continue;
            }
            const progress = 1 - exp.life / exp.maxLife;
            const radius = this.kegRadius * (0.25 + 0.85 * Math.pow(progress, 0.55));
            exp.group.children[0].scale.setScalar(radius * 0.55);
            exp.coreMat.opacity = Math.max(0, (1 - progress) * 0.85);
            exp.group.children[1].scale.setScalar(radius);
            exp.ringMat.opacity = Math.max(0, (1 - progress) * 0.95);
            exp.light.intensity = Math.max(0, (1 - progress) * 4.5);

            for (const d of exp.debris) {
                d.mesh.position.x += d.vx * dt;
                d.mesh.position.y += d.vy * dt;
                d.mesh.position.z += d.vz * dt;
                d.vy -= 420 * dt;
                d.mesh.rotation.x += 9 * dt;
                d.mesh.rotation.z += 7 * dt;
            }
        }

        this.renderer.render(this.scene, this.camera);
    }

    public dispose() {
        this.renderer.dispose();
        const dom = this.renderer.domElement;
        if (dom.parentElement) dom.parentElement.removeChild(dom);
    }
}

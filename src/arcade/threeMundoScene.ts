import * as THREE from "three";

export interface MundoChampState {
    x: number;
    y: number;
    vx: number;
    vy: number;
    facingAngle: number;
    throwAnimTimer: number;
    ghostTimer: number;
    slowTimer: number;
}

export interface MundoCleaverState {
    id: number;
    x: number;
    y: number;
    rotation: number;
    team: "blue" | "red";
    active: boolean;
}

interface MundoChampMeshBundle {
    root: THREE.Group;
    bodyGroup: THREE.Group;
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    ghostRingMat: THREE.MeshBasicMaterial;
}

export class MundoThreeScene {
    public readonly worldW = 1060;
    public readonly worldH = 620;
    public readonly cx = 530;
    public readonly cy = 310;

    private container: HTMLElement;
    private viewW = 1060;
    private viewH = 620;

    private scene: THREE.Scene;
    private camera: THREE.PerspectiveCamera;
    private renderer: THREE.WebGLRenderer;
    private raycaster = new THREE.Raycaster();
    private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    private baronHeadGroup: THREE.Group | null = null;
    private baronLight: THREE.PointLight | null = null;
    private blueMundo: MundoChampMeshBundle;
    private redMundo: MundoChampMeshBundle;
    private cleaverMeshes = new Map<number, THREE.Group>();
    private moveMarker: THREE.Mesh;
    private moveMarkerTimer = 0;

    constructor(container: HTMLElement) {
        this.container = container;
        this.viewW = Math.max(1, container.clientWidth || 1060);
        this.viewH = Math.max(1, container.clientHeight || 620);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x050811);
        this.scene.fog = new THREE.FogExp2(0x050811, 0.00052);

        this.camera = new THREE.PerspectiveCamera(40, this.viewW / this.viewH, 10, 4000);
        this.camera.position.set(0, 740, 490);
        this.camera.lookAt(0, -10, 18);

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
        this.buildBaronPitArena();
        this.buildBaronNashorBoss();

        this.blueMundo = this.createMundoMesh("blue");
        this.redMundo = this.createMundoMesh("red");
        this.scene.add(this.blueMundo.root);
        this.scene.add(this.redMundo.root);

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
        const aspectScale = Math.max(1, (1060 / 620) / this.camera.aspect * 0.92);
        this.camera.position.set(0, 740 * aspectScale, 490 * aspectScale);
        this.camera.lookAt(0, -10, 18);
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
        const hemi = new THREE.HemisphereLight(0x90caf9, 0x1a0b2e, 0.85);
        this.scene.add(hemi);

        const dirLight = new THREE.DirectionalLight(0xe1f5fe, 1.3);
        dirLight.position.set(180, 620, 320);
        dirLight.castShadow = true;
        dirLight.shadow.mapSize.width = 2048;
        dirLight.shadow.mapSize.height = 2048;
        const d = 620;
        dirLight.shadow.camera.left = -d;
        dirLight.shadow.camera.right = d;
        dirLight.shadow.camera.top = d;
        dirLight.shadow.camera.bottom = -d;
        this.scene.add(dirLight);

        this.baronLight = new THREE.PointLight(0xd500f9, 2.4, 650);
        this.baronLight.position.set(0, 95, -210);
        this.scene.add(this.baronLight);

        const riverLight = new THREE.PointLight(0x00e5ff, 1.4, 520);
        riverLight.position.set(0, 80, 120);
        this.scene.add(riverLight);
    }

    private createBaronFloorTexture(): THREE.CanvasTexture {
        const canvas = document.createElement("canvas");
        canvas.width = 2048;
        canvas.height = 1280;
        const ctx = canvas.getContext("2d")!;

        const bg = ctx.createRadialGradient(1024, 640, 180, 1024, 640, 1100);
        bg.addColorStop(0, "#152536");
        bg.addColorStop(0.55, "#0d1824");
        bg.addColorStop(1, "#050911");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 2048, 1280);

        ctx.save();
        ctx.translate(1024, 650);
        ctx.scale(1.38, 0.9);
        ctx.beginPath();
        ctx.arc(0, 0, 555, 0, Math.PI * 2);
        ctx.clip();

        const pitGrad = ctx.createRadialGradient(0, -120, 60, 0, 0, 560);
        pitGrad.addColorStop(0, "#241538");
        pitGrad.addColorStop(0.45, "#162638");
        pitGrad.addColorStop(1, "#0b1420");
        ctx.fillStyle = pitGrad;
        ctx.fillRect(-600, -600, 1200, 1200);

        ctx.strokeStyle = "rgba(186, 104, 200, 0.22)";
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(0, 0, 240, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "rgba(200, 170, 110, 0.5)";
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(0, 0, 548, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Central River Divide Line
        const riverGrad = ctx.createLinearGradient(1024, 90, 1024, 1190);
        riverGrad.addColorStop(0, "rgba(213, 0, 249, 0.65)");
        riverGrad.addColorStop(0.5, "rgba(0, 229, 255, 0.55)");
        riverGrad.addColorStop(1, "rgba(0, 230, 118, 0.55)");
        ctx.strokeStyle = riverGrad;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(1024, 120);
        ctx.lineTo(1024, 1160);
        ctx.stroke();

        const tex = new THREE.CanvasTexture(canvas);
        tex.anisotropy = 4;
        return tex;
    }

    private buildBaronPitArena() {
        const floorGeo = new THREE.PlaneGeometry(1600, 1000);
        floorGeo.rotateX(-Math.PI / 2);
        const floorMat = new THREE.MeshStandardMaterial({
            map: this.createBaronFloorTexture(),
            roughness: 0.82,
            metalness: 0.15,
        });
        const floor = new THREE.Mesh(floorGeo, floorMat);
        floor.receiveShadow = true;
        this.scene.add(floor);

        // Baron Pit Rim Rocks
        const rockMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88, metalness: 0.14 });
        const crystalMat = new THREE.MeshBasicMaterial({ color: 0xd500f9 });
        const totalRocks = 38;
        for (let i = 0; i < totalRocks; i++) {
            const angle = (i / totalRocks) * Math.PI * 2;
            if (Math.sin(angle) > 0.58 && Math.abs(Math.cos(angle)) < 0.52) continue;

            const rx = Math.cos(angle) * 498;
            const rz = Math.sin(angle) * 292;
            const h = 30 + (i % 4) * 10;
            const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(26, 1), rockMat);
            rock.position.set(rx, h * 0.35, rz);
            rock.scale.set(1.25, h / 26, 1.1);
            rock.rotation.y = angle;
            rock.castShadow = true;
            this.scene.add(rock);

            if (i % 6 === 0) {
                const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(9, 0), crystalMat);
                crystal.position.set(rx * 0.94, h * 0.78, rz * 0.94);
                this.scene.add(crystal);
            }
        }
    }

    private buildBaronNashorBoss() {
        const group = new THREE.Group();
        group.position.set(0, 0, -238);

        const pool = new THREE.Mesh(
            new THREE.CircleGeometry(110, 32).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0xaa00ff, transparent: true, opacity: 0.32 }),
        );
        pool.position.y = 1.5;
        group.add(pool);

        const skinMat = new THREE.MeshStandardMaterial({
            color: 0x311b92,
            roughness: 0.4,
            metalness: 0.3,
            emissive: 0x4a148c,
            emissiveIntensity: 0.45,
        });
        const hornMat = new THREE.MeshStandardMaterial({ color: 0xd1c4e9, roughness: 0.3, metalness: 0.5 });
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0x00e676 });

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(18, 28, 56, 12), skinMat);
        neck.position.y = 26;
        group.add(neck);

        const headGroup = new THREE.Group();
        headGroup.position.set(0, 58, 10);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(20, 14, 14), skinMat);
        skull.scale.set(1.1, 0.9, 1.35);
        headGroup.add(skull);

        [-14, 14].forEach((hx) => {
            const horn = new THREE.Mesh(new THREE.ConeGeometry(6, 30, 8), hornMat);
            horn.position.set(hx, 14, -4);
            horn.rotation.z = hx < 0 ? 0.45 : -0.45;
            headGroup.add(horn);
        });

        [-9, 9, -5, 5].forEach((ex, idx) => {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(2.8, 8, 8), eyeMat);
            eye.position.set(ex, idx < 2 ? 4 : -2, 22);
            headGroup.add(eye);
        });

        group.add(headGroup);
        this.baronHeadGroup = headGroup;
        this.scene.add(group);
    }

    private createMundoMesh(team: "blue" | "red"): MundoChampMeshBundle {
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

        const ghostRingGeo = new THREE.RingGeometry(31, 36, 32);
        ghostRingGeo.rotateX(-Math.PI / 2);
        const ghostRingMat = new THREE.MeshBasicMaterial({
            color: 0x00e676,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.0,
        });
        const ghostRing = new THREE.Mesh(ghostRingGeo, ghostRingMat);
        ghostRing.position.y = 2.0;
        root.add(ghostRing);

        const bodyGroup = new THREE.Group();
        root.add(bodyGroup);

        const skinMat = new THREE.MeshStandardMaterial({
            color: isBlue ? 0x5e35b1 : 0x8e24aa,
            roughness: 0.55,
            metalness: 0.15,
        });
        const coatMat = new THREE.MeshStandardMaterial({
            color: isBlue ? 0xe3f2fd : 0xffebee,
            roughness: 0.7,
        });
        const pantsMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.8 });

        const leftLeg = new THREE.Group();
        leftLeg.position.set(-8, 14, 0);
        const lLegMesh = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5, 15, 8), pantsMat);
        lLegMesh.position.y = -6;
        leftLeg.add(lLegMesh);
        bodyGroup.add(leftLeg);

        const rightLeg = new THREE.Group();
        rightLeg.position.set(8, 14, 0);
        const rLegMesh = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5, 15, 8), pantsMat);
        rLegMesh.position.y = -6;
        rightLeg.add(rLegMesh);
        bodyGroup.add(rightLeg);

        const torso = new THREE.Mesh(new THREE.CylinderGeometry(17, 13, 28, 12), skinMat);
        torso.position.y = 25;
        torso.castShadow = true;
        bodyGroup.add(torso);

        const coat = new THREE.Mesh(new THREE.CylinderGeometry(17.8, 14.5, 22, 12), coatMat);
        coat.position.y = 24;
        bodyGroup.add(coat);

        const head = new THREE.Mesh(new THREE.SphereGeometry(10, 12, 12), skinMat);
        head.position.set(0, 43, 2);
        bodyGroup.add(head);

        const tongue = new THREE.Mesh(
            new THREE.BoxGeometry(4.5, 2.2, 9),
            new THREE.MeshBasicMaterial({ color: 0xff4081 }),
        );
        tongue.position.set(0, 39, 11);
        tongue.rotation.x = 0.4;
        bodyGroup.add(tongue);

        const syringe = new THREE.Mesh(
            new THREE.CylinderGeometry(3.2, 3.2, 18, 8),
            new THREE.MeshBasicMaterial({ color: 0x00e676 }),
        );
        syringe.position.set(-14, 38, -6);
        syringe.rotation.z = 0.55;
        bodyGroup.add(syringe);

        const leftArm = new THREE.Group();
        leftArm.position.set(-19, 32, 0);
        const lArmMesh = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 4.5, 16, 8), skinMat);
        lArmMesh.position.set(0, -6, 3);
        leftArm.add(lArmMesh);
        bodyGroup.add(leftArm);

        const rightArm = new THREE.Group();
        rightArm.position.set(19, 32, 0);
        const rArmMesh = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 4.5, 16, 8), skinMat);
        rArmMesh.position.set(0, -6, 4);
        rArmMesh.rotation.x = Math.PI / 3;
        rightArm.add(rArmMesh);

        const cleaverInHand = this.createCleaverMesh(team);
        cleaverInHand.position.set(0, -10, 12);
        cleaverInHand.scale.setScalar(0.75);
        rightArm.add(cleaverInHand);
        bodyGroup.add(rightArm);

        return { root, bodyGroup, leftLeg, rightLeg, leftArm, rightArm, ghostRingMat };
    }

    private createCleaverMesh(team: "blue" | "red"): THREE.Group {
        const group = new THREE.Group();
        const bladeMat = new THREE.MeshStandardMaterial({
            color: 0xcfd8dc,
            metalness: 0.9,
            roughness: 0.2,
            emissive: team === "blue" ? 0x00e676 : 0xff5252,
            emissiveIntensity: 0.35,
        });
        const blade = new THREE.Mesh(new THREE.BoxGeometry(3.2, 12, 26), bladeMat);
        blade.position.z = 6;
        group.add(blade);

        const handle = new THREE.Mesh(
            new THREE.CylinderGeometry(2.2, 2.2, 12, 8).rotateX(Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: 0x4e342e, roughness: 0.8 }),
        );
        handle.position.z = -10;
        group.add(handle);
        return group;
    }

    public showMoveMarker(wx: number, wy: number) {
        const p = this.to3D(wx, wy);
        this.moveMarker.position.set(p.x, 2, p.z);
        this.moveMarker.visible = true;
        this.moveMarkerTimer = 0.38;
    }

    private updateMundoChampion(mesh: MundoChampMeshBundle, state: MundoChampState, time: number) {
        const p = this.to3D(state.x, state.y);
        mesh.root.position.set(p.x, 0, p.z);
        mesh.bodyGroup.rotation.y = -state.facingAngle + Math.PI / 2;

        const speed = Math.hypot(state.vx, state.vy);
        if (speed > 5) {
            const w = time * 15;
            mesh.leftLeg.rotation.x = Math.sin(w) * 0.55;
            mesh.rightLeg.rotation.x = -Math.sin(w) * 0.55;
            mesh.bodyGroup.position.y = Math.abs(Math.sin(w * 2)) * 2.2;
        } else {
            mesh.leftLeg.rotation.x *= 0.85;
            mesh.rightLeg.rotation.x *= 0.85;
            mesh.bodyGroup.position.y = Math.sin(time * 3) * 0.8;
        }

        if (state.throwAnimTimer > 0) {
            mesh.rightArm.rotation.x = -1.2 + (1 - state.throwAnimTimer / 0.25) * 1.9;
        } else {
            mesh.rightArm.rotation.x *= 0.82;
        }

        mesh.ghostRingMat.opacity = state.ghostTimer > 0 ? 0.55 + Math.sin(time * 12) * 0.25 : 0.0;
    }

    public render(
        dt: number,
        time: number,
        blueState: MundoChampState,
        redState: MundoChampState,
        cleavers: Array<MundoCleaverState>,
    ) {
        if (this.baronHeadGroup) {
            this.baronHeadGroup.rotation.y = Math.sin(time * 1.6) * 0.28;
            this.baronHeadGroup.position.y = 58 + Math.sin(time * 2.4) * 3.5;
        }
        if (this.baronLight) {
            this.baronLight.intensity = 2.1 + Math.sin(time * 4) * 0.45;
        }

        if (this.moveMarkerTimer > 0) {
            this.moveMarkerTimer -= dt;
            const s = 0.6 + (0.38 - this.moveMarkerTimer) * 2.2;
            this.moveMarker.scale.set(s, 1, s);
            if (this.moveMarkerTimer <= 0) this.moveMarker.visible = false;
        }

        this.updateMundoChampion(this.blueMundo, blueState, time);
        this.updateMundoChampion(this.redMundo, redState, time);

        const activeIds = new Set<number>();
        for (const c of cleavers) {
            if (!c.active) continue;
            activeIds.add(c.id);
            let mesh = this.cleaverMeshes.get(c.id);
            if (!mesh) {
                mesh = this.createCleaverMesh(c.team);
                this.scene.add(mesh);
                this.cleaverMeshes.set(c.id, mesh);
            }
            const p = this.to3D(c.x, c.y);
            mesh.position.set(p.x, 24, p.z);
            mesh.rotation.x = c.rotation;
            mesh.rotation.y = time * 14;
        }
        for (const [id, mesh] of this.cleaverMeshes.entries()) {
            if (!activeIds.has(id)) {
                this.scene.remove(mesh);
                this.cleaverMeshes.delete(id);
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

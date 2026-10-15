export class ArcadeAudioEngine {
    private ctx: AudioContext | null = null;
    public muted = false;

    private init() {
        if (this.muted || typeof window === "undefined") return;
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.ctx && this.ctx.state === "suspended") {
            void this.ctx.resume();
        }
    }

    // ── Gangplank Sounds ─────────────────────────────────────────────────────
    public playKegPlace() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(145, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.14);
        gain.gain.setValueAtTime(0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.005, now + 0.16);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);

        const clink = this.ctx.createOscillator();
        const clinkGain = this.ctx.createGain();
        clink.type = "sine";
        clink.frequency.setValueAtTime(880, now + 0.02);
        clink.frequency.exponentialRampToValueAtTime(420, now + 0.09);
        clinkGain.gain.setValueAtTime(0.11, now + 0.02);
        clinkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        clink.connect(clinkGain);
        clinkGain.connect(this.ctx.destination);
        clink.start(now + 0.02);
        clink.stop(now + 0.1);
    }

    public playKegTick(hpRemaining: number) {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = hpRemaining === 1 ? "sine" : "triangle";
        const baseFreq = hpRemaining === 1 ? 1080 : 540;
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, now + 0.07);

        gain.gain.setValueAtTime(hpRemaining === 1 ? 0.18 : 0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (hpRemaining === 1 ? 0.16 : 0.08));

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + (hpRemaining === 1 ? 0.16 : 0.08));
    }

    public playParrrleyShot() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;

        const bufferSize = Math.floor(this.ctx.sampleRate * 0.18);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(1200, now);
        filter.Q.setValueAtTime(1.1, now);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.4, now);
        nGain.gain.exponentialRampToValueAtTime(0.01, now + 0.17);

        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        noise.start(now);

        const punch = this.ctx.createOscillator();
        const pGain = this.ctx.createGain();
        punch.type = "sawtooth";
        punch.frequency.setValueAtTime(240, now);
        punch.frequency.exponentialRampToValueAtTime(48, now + 0.14);
        pGain.gain.setValueAtTime(0.32, now);
        pGain.gain.exponentialRampToValueAtTime(0.005, now + 0.15);
        punch.connect(pGain);
        pGain.connect(this.ctx.destination);
        punch.start(now);
        punch.stop(now + 0.15);
    }

    public playCutlassSlash(isPassiveFire = false) {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = isPassiveFire ? "sawtooth" : "sine";
        osc.frequency.setValueAtTime(isPassiveFire ? 620 : 480, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.15);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.005, now + 0.16);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
    }

    public playBarrelExplosion(chainIndex = 0) {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;

        const bufferSize = Math.floor(this.ctx.sampleRate * 0.45);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(680 + chainIndex * 180, now);
        filter.frequency.exponentialRampToValueAtTime(90, now + 0.42);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.55, now);
        nGain.gain.exponentialRampToValueAtTime(0.008, now + 0.44);

        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        noise.start(now);

        const sub = this.ctx.createOscillator();
        const sGain = this.ctx.createGain();
        sub.type = "sine";
        sub.frequency.setValueAtTime(130 + chainIndex * 18, now);
        sub.frequency.exponentialRampToValueAtTime(28, now + 0.38);
        sGain.gain.setValueAtTime(0.48, now);
        sGain.gain.exponentialRampToValueAtTime(0.005, now + 0.4);
        sub.connect(sGain);
        sGain.connect(this.ctx.destination);
        sub.start(now);
        sub.stop(now + 0.4);
    }

    public playBarrelDefuse() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        [520, 340].forEach((freq, idx) => {
            if (!this.ctx) return;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, now + idx * 0.05);
            gain.gain.setValueAtTime(0.2, now + idx * 0.05);
            gain.gain.exponentialRampToValueAtTime(0.005, now + idx * 0.05 + 0.12);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now + idx * 0.05);
            osc.stop(now + idx * 0.05 + 0.12);
        });
    }

    public playEatOrange() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const notes = [440, 554.37, 659.25, 880];
        notes.forEach((f, i) => {
            if (!this.ctx) return;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(f, now + i * 0.055);
            gain.gain.setValueAtTime(0.16, now + i * 0.055);
            gain.gain.exponentialRampToValueAtTime(0.005, now + i * 0.055 + 0.18);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now + i * 0.055);
            osc.stop(now + i * 0.055 + 0.18);
        });
    }

    // ── Mundo Sounds ─────────────────────────────────────────────────────────
    public playThrow() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.18);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.18);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.18);
    }

    public playHit() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
        gain.gain.setValueAtTime(0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.22);

        const metal = this.ctx.createOscillator();
        const mGain = this.ctx.createGain();
        metal.type = "square";
        metal.frequency.setValueAtTime(580, now);
        metal.frequency.exponentialRampToValueAtTime(190, now + 0.1);
        mGain.gain.setValueAtTime(0.18, now);
        mGain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        metal.connect(mGain);
        mGain.connect(this.ctx.destination);
        metal.start(now);
        metal.stop(now + 0.1);
    }

    // ── Shared Summoner & Match Sounds ───────────────────────────────────────
    public playFlash() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(1480, now + 0.16);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.18);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.18);
    }

    public playGhost() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(660, now + 0.35);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.35);
    }

    public playKill() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const notes = [261.63, 329.63, 392.0, 523.25];
        notes.forEach((freq, i) => {
            if (!this.ctx) return;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, now + i * 0.08);
            gain.gain.setValueAtTime(0.25, now + i * 0.08);
            gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.08 + 0.38);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now + i * 0.08);
            osc.stop(now + i * 0.08 + 0.38);
        });
    }

    public playVictory() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const notes = [293.66, 369.99, 440.0, 587.33, 739.99];
        notes.forEach((freq, i) => {
            if (!this.ctx) return;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, now + i * 0.11);
            gain.gain.setValueAtTime(0.28, now + i * 0.11);
            gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.11 + 0.55);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now + i * 0.11);
            osc.stop(now + i * 0.11 + 0.55);
        });
    }

    public playDefeat() {
        this.init();
        if (!this.ctx || this.muted) return;
        const now = this.ctx.currentTime;
        const notes = [392.0, 349.23, 311.13, 261.63];
        notes.forEach((freq, i) => {
            if (!this.ctx) return;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = "sawtooth";
            osc.frequency.setValueAtTime(freq, now + i * 0.14);
            gain.gain.setValueAtTime(0.18, now + i * 0.14);
            gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.14 + 0.45);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now + i * 0.14);
            osc.stop(now + i * 0.14 + 0.45);
        });
    }
}

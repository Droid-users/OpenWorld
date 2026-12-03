// Dynamic Weather Engine — rain streaks, dust haze and smooth transitions
export class WeatherSystem {
    constructor(THREE, game) {
        this.THREE = THREE;
        this.game = game;
        this.currentWeather = 'Clear';
        this.timer = 0;
        this.weatherDuration = 180;

        this.rainCount = 1400;
        this.dustCount = 700;
        this.rain = null;
        this.dust = null;
        this.particleGroup = new THREE.Group();
        this.rainOpacity = 0;
        this.rainTarget = 0;
        this.dustOpacity = 0;
        this.dustTarget = 0;
        this.windPhase = 0;

        this.setupParticles();
    }

    makeDustTexture() {
        if (this._dustTexture) return this._dustTexture;
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        const grd = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        grd.addColorStop(0, 'rgba(255,255,255,0.95)');
        grd.addColorStop(0.45, 'rgba(255,255,255,0.35)');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, size, size);
        const tex = new this.THREE.CanvasTexture(canvas);
        tex.colorSpace = this.THREE.SRGBColorSpace;
        this._dustTexture = tex;
        return tex;
    }

    setupParticles() {
        const THREE = this.THREE;

        // Rebuild cleanly if a previous journey left layers behind
        while (this.particleGroup.children.length > 0) {
            this.particleGroup.remove(this.particleGroup.children[0]);
        }

        // ---- Rain: thin line streaks ----
        const rainPositions = new Float32Array(this.rainCount * 6);
        const rainDrops = [];
        for (let i = 0; i < this.rainCount; i++) {
            rainDrops.push({
                x: (Math.random() - 0.5) * 90,
                y: Math.random() * 42,
                z: (Math.random() - 0.5) * 90,
                len: 0.9 + Math.random() * 1.4,
                speed: 34 + Math.random() * 22
            });
        }
        this.rainDrops = rainDrops;

        const rainGeo = new THREE.BufferGeometry();
        rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
        const rainMat = new THREE.LineBasicMaterial({
            color: 0xc8dce4,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });
        this.rain = new THREE.LineSegments(rainGeo, rainMat);
        this.rain.frustumCulled = false;
        this.particleGroup.add(this.rain);

        // ---- Dust / drifting motes ----
        const dustPositions = new Float32Array(this.dustCount * 3);
        for (let i = 0; i < this.dustCount; i++) {
            dustPositions[i * 3] = (Math.random() - 0.5) * 90;
            dustPositions[i * 3 + 1] = Math.random() * 16;
            dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
        }
        const dustGeo = new THREE.BufferGeometry();
        dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
        const dustMat = new THREE.PointsMaterial({
            color: 0xc0a878,
            size: 1.5,
            map: this.makeDustTexture(),
            transparent: true,
            opacity: 0,
            depthWrite: false,
            sizeAttenuation: true
        });
        this.dust = new THREE.Points(dustGeo, dustMat);
        this.dust.frustumCulled = false;
        this.particleGroup.add(this.dust);

        if (this.particleGroup.parent !== this.game.renderer.scene) {
            this.game.renderer.scene.add(this.particleGroup);
        }
    }

    setWeather(weatherName) {
        const changed = this.currentWeather !== weatherName;
        this.currentWeather = weatherName;
        this.timer = 0;

        const renderer = this.game.renderer;
        if (!renderer || !renderer.scene) return;

        const w = weatherName;
        if (w.includes('Monsoon')) {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.009;
            this.rainTarget = 0.85;
            this.dustTarget = 0;
        } else if (w.includes('Thunderstorm') || w.includes('Heavy Rain')) {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.010;
            this.rainTarget = 0.7;
            this.dustTarget = 0;
        } else if (w.includes('Rain')) {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.006;
            this.rainTarget = 0.45;
            this.dustTarget = 0;
        } else if (w.includes('Fog')) {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.017;
            this.rainTarget = 0;
            this.dustTarget = 0.06;
        } else if (w.includes('Dust')) {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.011;
            this.rainTarget = 0;
            this.dustTarget = 0.55;
        } else if (w.includes('Heat')) {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.0032;
            this.rainTarget = 0;
            this.dustTarget = 0.12;
        } else {
            if (renderer.scene.fog) renderer.scene.fog.density = 0.0032;
            this.rainTarget = 0;
            this.dustTarget = w.includes('Cloudy') ? 0.05 : 0.02;
        }

        if (changed && this.game.ui && this.game.started) {
            this.game.ui.showToast(`🌦 Weather changed to ${weatherName}`);
        }
    }

    update(dt, playerPos) {
        this.timer += dt;
        this.windPhase += dt;

        if (this.timer > this.weatherDuration) {
            const types = this.game.currentCountry.weatherTypes || ['Clear', 'Rain', 'Fog'];
            const next = types[Math.floor(Math.random() * types.length)];
            this.setWeather(next);
        }

        // Smoothly fade particle layers instead of popping
        this.rainOpacity += (this.rainTarget - this.rainOpacity) * Math.min(1, dt * 1.6);
        this.dustOpacity += (this.dustTarget - this.dustOpacity) * Math.min(1, dt * 1.2);
        this.rain.material.opacity = this.rainOpacity;
        this.dust.material.opacity = this.dustOpacity;

        // Follow the rider
        this.particleGroup.position.set(playerPos.x, 0, playerPos.z);

        if (this.rainOpacity > 0.01) {
            const pos = this.rain.geometry.attributes.position;
            const arr = pos.array;
            const windX = 5.5 + Math.sin(this.windPhase * 0.4) * 2.5;
            const windZ = 1.6;
            for (let i = 0; i < this.rainCount; i++) {
                const d = this.rainDrops[i];
                d.y -= d.speed * dt;
                d.x += windX * dt;
                d.z += windZ * dt;

                if (d.y < 0) {
                    d.y += 42;
                    d.x = (Math.random() - 0.5) * 90;
                    d.z = (Math.random() - 0.5) * 90;
                }
                if (d.x > 45) d.x -= 90;
                if (d.z > 45) d.z -= 90;

                const i6 = i * 6;
                arr[i6] = d.x;
                arr[i6 + 1] = d.y;
                arr[i6 + 2] = d.z;
                arr[i6 + 3] = d.x - windX * 0.045;
                arr[i6 + 4] = d.y - d.len;
                arr[i6 + 5] = d.z - windZ * 0.045;
            }
            pos.needsUpdate = true;
        }

        if (this.dustOpacity > 0.01) {
            const pos = this.dust.geometry.attributes.position;
            const arr = pos.array;
            for (let i = 0; i < this.dustCount; i++) {
                const i3 = i * 3;
                arr[i3] += dt * (7.0 + Math.sin(this.windPhase + i) * 2.0);
                arr[i3 + 1] -= dt * 0.7;
                arr[i3 + 2] += dt * 1.2;
                if (arr[i3] > 45) arr[i3] = -45;
                if (arr[i3 + 1] < 0) arr[i3 + 1] = 16;
                if (arr[i3 + 2] > 45) arr[i3 + 2] = -45;
            }
            pos.needsUpdate = true;
        }
    }
}

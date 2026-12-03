// 24-Hour Astronomical Day/Night Cycle, Sky Gradients & Dynamic Lighting
export class DayNightSystem {
    constructor(THREE, game) {
        this.THREE = THREE;
        this.game = game;
        this.time = 8.5; // Hours (0.0 to 24.0), starts at 08:30
        this.timeScale = 1.0; // 1 real second = ~0.04 in-game hours

        this.sunLight = null;
        this.hemiLight = null;
        this.moonLight = null;
        this.ambientLight = null;

        this._sunDir = new THREE.Vector3(0.4, 0.6, 0.4);
        this._topColor = new THREE.Color();
        this._horizonColor = new THREE.Color();
        this._groundColor = new THREE.Color();
        this._sunColor = new THREE.Color();
        this._targetColor = new THREE.Color();
        this._colorA = new THREE.Color();
        this._colorB = new THREE.Color();
    }

    initLights(scene) {
        const THREE = this.THREE;

        if (this.sunLight) {
            scene.remove(this.sunLight);
            scene.remove(this.sunLight.target);
        }
        if (this.hemiLight) scene.remove(this.hemiLight);
        if (this.moonLight) scene.remove(this.moonLight);
        if (this.ambientLight) scene.remove(this.ambientLight);

        // Soft sky/ground bounce plus a gentle fill so shadows keep detail
        this.hemiLight = new THREE.HemisphereLight(0xbfd6e8, 0x3c4636, 1.0);
        scene.add(this.hemiLight);

        this.ambientLight = new THREE.AmbientLight(0x93a294, 0.55);
        scene.add(this.ambientLight);

        // Warm key light (sun by day, moon by night)
        this.sunLight = new THREE.DirectionalLight(0xffe9c4, 2.2);
        this.sunLight.castShadow = true;
        this.sunLight.shadow.mapSize.width = 2048;
        this.sunLight.shadow.mapSize.height = 2048;
        this.sunLight.shadow.camera.near = 1;
        this.sunLight.shadow.camera.far = 260;
        this.sunLight.shadow.camera.left = -55;
        this.sunLight.shadow.camera.right = 55;
        this.sunLight.shadow.camera.top = 55;
        this.sunLight.shadow.camera.bottom = -55;
        this.sunLight.shadow.bias = -0.0004;
        this.sunLight.shadow.normalBias = 0.035;
        scene.add(this.sunLight);
        scene.add(this.sunLight.target);

        this.moonLight = new THREE.DirectionalLight(0x8fa8ff, 0);
        scene.add(this.moonLight);

        this.updateLighting();
    }

    advanceHours(hours) {
        this.time = (this.time + hours) % 24.0;
        this.updateLighting();
    }

    get isNight() {
        return this.time < 5.8 || this.time > 19.8;
    }

    get formattedTime() {
        const hours = Math.floor(this.time);
        const mins = Math.floor((this.time - hours) * 60);
        return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    }

    update(dt) {
        this.time = (this.time + dt * 0.04 * this.timeScale) % 24.0;
        this.updateLighting();
    }

    weatherDimFactor() {
        const w = this.game.weather ? this.game.weather.currentWeather : 'Clear';
        if (w.includes('Monsoon')) return 0.68;
        if (w.includes('Heavy Rain') || w.includes('Rain')) return 0.76;
        if (w.includes('Thunderstorm')) return 0.6;
        if (w.includes('Fog')) return 0.8;
        if (w.includes('Dust')) return 0.86;
        if (w.includes('Cloudy')) return 0.9;
        if (w.includes('Heat')) return 1.06;
        return 1.0;
    }

    updateLighting() {
        if (!this.sunLight || !this.hemiLight) return;

        const THREE = this.THREE;
        const cfg = this.game.currentCountry || {};
        const playerPos = this.game.player ? this.game.player.position : new THREE.Vector3();

        // Sun travels east -> overhead -> west between 06:00 and 18:00
        const dayAngle = ((this.time - 6.0) / 12.0) * Math.PI;
        const sunElevation = Math.sin(dayAngle);
        const sunDir = this._sunDir.set(
            Math.cos(dayAngle) * 0.82,
            sunElevation,
            0.32 + Math.cos(dayAngle) * 0.12
        ).normalize();

        // Day / twilight / night blend
        const daylight = THREE.MathUtils.smoothstep(sunElevation, -0.06, 0.28);
        const horizonGlow = Math.max(0, 1 - Math.abs(sunElevation) / 0.35) * daylight;
        const night = 1 - daylight;

        // Country palette provides the base mood
        const daySky = this._colorA.setHex(cfg.skyDayColor ?? 0x889d8e);
        const sunsetSky = this._colorB.setHex(cfg.skySunsetColor ?? 0xb5825b);
        const nightSky = this._groundColor.setHex(cfg.skyNightColor ?? 0x08110c);

        // Sky dome: bright horizon, deeper blue zenith
        this._horizonColor.copy(daySky).lerp(this._colorA.setHex(0xe4e9d8), 0.32)
            .lerp(sunsetSky, horizonGlow * 0.85)
            .lerp(nightSky, night * 0.92);
        this._topColor.copy(daySky).lerp(this._colorA.setHex(0x3f6c9e), 0.6)
            .lerp(sunsetSky, horizonGlow * 0.35)
            .lerp(nightSky, night * 0.9);
        this._groundColor.copy(this._horizonColor).multiplyScalar(0.4);

        // Sun / moon tint
        this._sunColor.setHex(0xfff0cf).lerp(this._colorA.setHex(0xff8a3d), horizonGlow * 0.9);

        const weatherFactor = this.weatherDimFactor();
        const starOpacity = Math.min(1, night * 1.35) * weatherFactor;

        this.game.renderer.setSky({
            top: this._topColor,
            horizon: this._horizonColor,
            ground: this._groundColor,
            sunColor: this._sunColor,
            sunDir,
            sunGlow: horizonGlow * 1.6 + daylight * 0.5,
            haze: 0.55 + horizonGlow * 0.8,
            starOpacity,
            exposure: 0.98 + daylight * 0.42
        });

        // Fog matches the horizon so the world melts into the sky
        const scene = this.game.renderer.scene;
        if (scene.fog) {
            const w = this.game.weather ? this.game.weather.currentWeather : 'Clear';
            if (w.includes('Dust')) {
                scene.fog.color.copy(this._horizonColor).lerp(this._colorA.setHex(0xc2a97f), 0.55);
            } else {
                scene.fog.color.copy(this._horizonColor).multiplyScalar(weatherFactor * 0.95 + 0.05);
            }
        }

        // Hemisphere light follows the sky
        this.hemiLight.color.copy(this._horizonColor).lerp(this._colorA.setHex(0xffffff), 0.35);
        this.hemiLight.groundColor.setHex(cfg.groundColor ?? 0x3c4636).multiplyScalar(0.55);
        this.hemiLight.intensity = (0.4 + daylight * 0.6) * weatherFactor;
        if (this.ambientLight) this.ambientLight.intensity = 0.28 + daylight * 0.32;

        // Place and orient the shadow-casting light; the moon takes over at night
        const isDay = sunElevation > -0.04;
        const lightDir = isDay
            ? sunDir.clone()
            : sunDir.clone().multiplyScalar(-1).setY(Math.max(0.32, -sunElevation));

        this.sunLight.position.copy(playerPos).addScaledVector(lightDir, 95);
        this.sunLight.target.position.copy(playerPos);
        this.sunLight.target.updateMatrixWorld();

        const baseIntensity = isDay ? 3.0 : 0.45;
        this.sunLight.intensity = baseIntensity * (isDay ? daylight : night) * weatherFactor + 0.05;
        this.sunLight.color.copy(isDay ? this._sunColor : this._colorA.setHex(0x9db5ff));

        this.moonLight.position.copy(playerPos).addScaledVector(sunDir.clone().multiplyScalar(-1).setY(0.7), 80);
        this.moonLight.target.position.copy(playerPos);
        this.moonLight.target.updateMatrixWorld();
        this.moonLight.intensity = night * 0.28 * weatherFactor;
    }
}

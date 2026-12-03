// Three.js Scene, Atmospheric Sky, Camera Controller & Colour Pipeline
export class Renderer {
    constructor(THREE, canvasContainer) {
        this.THREE = THREE;
        this.container = canvasContainer;

        // Scene & distance haze
        this.scene = new THREE.Scene();
        this.scene.fog = new THREE.FogExp2(0xa8b89d, 0.0042);

        // Camera
        this.camera = new THREE.PerspectiveCamera(
            62,
            window.innerWidth / window.innerHeight,
            0.08,
            900
        );

        // WebGL Renderer
        this.webgl = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: 'high-performance'
        });
        this.webgl.setSize(window.innerWidth, window.innerHeight);
        this.webgl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.webgl.shadowMap.enabled = true;
        this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
        this.webgl.outputColorSpace = THREE.SRGBColorSpace;
        this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
        this.webgl.toneMappingExposure = 1.0;
        this.container.appendChild(this.webgl.domElement);

        // Sky & stars
        this.sky = null;
        this.stars = null;
        this.buildSky();

        // Camera follow state
        this.cameraTarget = new THREE.Vector3(0, 1.2, 0);
        this.lookTarget = new THREE.Vector3(0, 1.2, 0);
        this.smoothCamPos = new THREE.Vector3(0, 6, -12);
        this.cameraPitch = 0.12;
        this.cameraYaw = 0;
        this.cameraDistance = 4.4;
        this.shake = 0;
        this.baseFov = 62;
        this._tmp = new THREE.Vector3();

        this.onResize = this.onResize.bind(this);
        window.addEventListener('resize', this.onResize);
    }

    buildSky() {
        const THREE = this.THREE;

        const uniforms = {
            uTop: { value: new THREE.Color(0x4d6f8c) },
            uHorizon: { value: new THREE.Color(0xc8c0a4) },
            uGround: { value: new THREE.Color(0x2b302a) },
            uSunColor: { value: new THREE.Color(0xfff2d0) },
            uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.5) },
            uSunGlow: { value: 1.0 },
            uHaze: { value: 1.0 }
        };
        this.skyUniforms = uniforms;

        const vertexShader = `
            varying vec3 vDir;
            void main() {
                vDir = normalize(position);
                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mvPosition;
                gl_Position.z = gl_Position.w; // always at the far plane
            }
        `;

        const fragmentShader = `
            uniform vec3 uTop;
            uniform vec3 uHorizon;
            uniform vec3 uGround;
            uniform vec3 uSunColor;
            uniform vec3 uSunDir;
            uniform float uSunGlow;
            uniform float uHaze;
            varying vec3 vDir;

            void main() {
                vec3 dir = normalize(vDir);
                float up = max(dir.y, 0.0);

                // Vertical atmosphere gradient
                vec3 col = mix(uHorizon, uTop, pow(up, 0.55));

                // Warm haze band hugging the horizon
                float band = exp(-abs(dir.y) * 7.0) * uHaze;
                col = mix(col, uHorizon, band * 0.45);

                // Ground side of the dome fades into dark earth tones
                col = mix(col, uGround, smoothstep(0.0, -0.22, dir.y));

                // Sun / moon disc and bloom halo
                float sd = max(dot(dir, normalize(uSunDir)), 0.0);
                col += uSunColor * pow(sd, 900.0) * 6.0;
                col += uSunColor * pow(sd, 24.0) * 0.45 * uSunGlow;
                col += uSunColor * pow(sd, 4.0) * 0.10 * uSunGlow;

                gl_FragColor = vec4(col, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `;

        const skyGeo = new THREE.SphereGeometry(700, 32, 20);
        const skyMat = new THREE.ShaderMaterial({
            uniforms,
            vertexShader,
            fragmentShader,
            side: THREE.BackSide,
            depthWrite: false,
            depthTest: false,
            fog: false
        });
        this.sky = new THREE.Mesh(skyGeo, skyMat);
        this.sky.frustumCulled = false;
        this.sky.renderOrder = -1000;
        this.scene.add(this.sky);

        // Star field (fades in at night)
        const starCount = 1400;
        const positions = new Float32Array(starCount * 3);
        for (let i = 0; i < starCount; i++) {
            const u = Math.random() * Math.PI * 2;
            const v = Math.random() * 0.85 + 0.02;
            const r = 620;
            positions[i * 3] = Math.cos(u) * Math.cos(v) * r;
            positions[i * 3 + 1] = Math.sin(v) * r;
            positions[i * 3 + 2] = Math.sin(u) * Math.cos(v) * r;
        }
        const starGeo = new THREE.BufferGeometry();
        starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const starMat = new THREE.PointsMaterial({
            color: 0xdfe8ff,
            size: 2.0,
            sizeAttenuation: false,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            fog: false
        });
        this.stars = new THREE.Points(starGeo, starMat);
        this.stars.frustumCulled = false;
        this.stars.renderOrder = -999;
        this.scene.add(this.stars);

        this.buildClouds();
    }

    makeCloudTexture() {
        const THREE = this.THREE;
        const w = 256, h = 128;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        for (let i = 0; i < 14; i++) {
            const cx = 40 + Math.random() * (w - 80);
            const cy = 50 + Math.random() * (h - 80);
            const r = 26 + Math.random() * 40;
            const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            grd.addColorStop(0, 'rgba(255,255,255,0.5)');
            grd.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = grd;
            ctx.fillRect(0, 0, w, h);
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    buildClouds() {
        const THREE = this.THREE;
        this.clouds = new THREE.Group();
        const tex = this.makeCloudTexture();

        for (let i = 0; i < 16; i++) {
            const mat = new THREE.SpriteMaterial({
                map: tex,
                transparent: true,
                opacity: 0.26 + Math.random() * 0.16,
                depthWrite: false,
                fog: false,
                color: 0xe6ece8
            });
            const sprite = new THREE.Sprite(mat);
            const angle = Math.random() * Math.PI * 2;
            const radius = 170 + Math.random() * 320;
            sprite.position.set(
                Math.cos(angle) * radius,
                60 + Math.random() * 70,
                Math.sin(angle) * radius
            );
            const w = 150 + Math.random() * 200;
            sprite.scale.set(w, w * 0.42, 1);
            this.clouds.add(sprite);
        }
        this.scene.add(this.clouds);
    }

    // Called by the day/night system every frame
    setSky({ top, horizon, ground, sunColor, sunDir, sunGlow, haze, starOpacity, exposure }) {
        if (!this.skyUniforms) return;
        const u = this.skyUniforms;
        if (top) u.uTop.value.copy(top);
        if (horizon) u.uHorizon.value.copy(horizon);
        if (ground) u.uGround.value.copy(ground);
        if (sunColor) u.uSunColor.value.copy(sunColor);
        if (sunDir) u.uSunDir.value.copy(sunDir);
        if (sunGlow !== undefined) u.uSunGlow.value = sunGlow;
        if (haze !== undefined) u.uHaze.value = haze;
        if (this.stars && starOpacity !== undefined) this.stars.material.opacity = starOpacity;
        if (exposure !== undefined) this.webgl.toneMappingExposure = exposure;
    }

    resetWorld() {
        for (const child of [...this.scene.children]) {
            if (child === this.sky || child === this.stars || child === this.clouds) continue;
            this.scene.remove(child);
        }
        this.shake = 0;
    }

    onResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.webgl.setSize(window.innerWidth, window.innerHeight);
    }

    addShake(amount) {
        this.shake = Math.min(0.35, this.shake + amount);
    }

    updateCamera(dt, targetPos, targetRotation, mouseDelta, isRiding, heightFn) {
        const THREE = this.THREE;

        // Mouse look
        this.cameraYaw -= mouseDelta.x * 0.0022;
        this.cameraPitch = Math.max(-0.35, Math.min(0.95, this.cameraPitch + mouseDelta.y * 0.0018));

        // While riding, the view eases in behind the bicycle (unless the player is looking around)
        if (isRiding) {
            let diff = targetRotation - this.cameraYaw;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            const follow = 1 - Math.exp(-(Math.abs(mouseDelta.x) > 0.5 ? 0.6 : 2.4) * dt);
            this.cameraYaw += diff * follow;
        }

        const cosPitch = Math.cos(this.cameraPitch);
        const speedFactor = isRiding ? Math.min(1, Math.abs(this._lastSpeed || 0) / 32) : 0;
        const dist = isRiding ? 4.3 + speedFactor * 1.4 : 3.1;
        const height = isRiding ? 1.55 : 1.45;

        const targetY = targetPos.y + height;
        const desiredX = targetPos.x - Math.sin(this.cameraYaw) * cosPitch * dist;
        const desiredZ = targetPos.z - Math.cos(this.cameraYaw) * cosPitch * dist;
        let desiredY = targetY + Math.sin(this.cameraPitch) * dist;

        // Keep the camera out of the terrain
        if (heightFn) {
            const groundY = heightFn(desiredX, desiredZ);
            desiredY = Math.max(desiredY, groundY + 0.85);
        }

        this._tmp.set(desiredX, desiredY, desiredZ);

        // Exponential smoothing, frame-rate independent
        const posLerp = 1 - Math.exp(-11 * dt);
        this.smoothCamPos.lerp(this._tmp, posLerp);
        this.camera.position.copy(this.smoothCamPos);

        // Smooth look target, nudged ahead of the rider for a sense of speed
        const forward = new THREE.Vector3(Math.sin(this.cameraYaw), 0, Math.cos(this.cameraYaw));
        const focusAhead = isRiding ? 1.4 + speedFactor * 4.0 : 1.0;
        this._tmp.copy(targetPos).addScaledVector(forward, focusAhead);
        this._tmp.y += isRiding ? 1.15 : 1.35;
        this.lookTarget.lerp(this._tmp, 1 - Math.exp(-14 * dt));

        // Camera shake impulse decay
        if (this.shake > 0.0005) {
            this.camera.position.x += (Math.random() - 0.5) * this.shake;
            this.camera.position.y += (Math.random() - 0.5) * this.shake;
            this.shake *= Math.exp(-6 * dt);
        } else {
            this.shake = 0;
        }

        this.camera.lookAt(this.lookTarget);

        // Dynamic FOV for speed
        const targetFov = this.baseFov + speedFactor * 8;
        if (Math.abs(this.camera.fov - targetFov) > 0.05) {
            this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-4 * dt));
            this.camera.updateProjectionMatrix();
        }
    }

    setSpeedKmh(speedKmh) {
        this._lastSpeed = speedKmh;
    }

    render() {
        if (this.sky) this.sky.position.copy(this.camera.position);
        if (this.stars) this.stars.position.copy(this.camera.position);
        if (this.clouds) this.clouds.position.set(this.camera.position.x, 0, this.camera.position.z);
        this.webgl.render(this.scene, this.camera);
    }
}

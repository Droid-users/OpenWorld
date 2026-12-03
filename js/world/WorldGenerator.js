// Procedural Open-World Post-Apocalyptic Environment Generator
export class WorldGenerator {
    constructor(THREE, game) {
        this.THREE = THREE;
        this.game = game;
        this.group = new THREE.Group();

        this.colliders = [];
        this.pois = [];
        this.caches = [];
        this.buildings = [];
        this.roads = [];
        this.trails = [];
        this.trailSegments = [];
        this.cfg = null;
        this.groundMesh = null;
    }

    generate(countryConfig) {
        this.cfg = countryConfig;

        while (this.group.children.length > 0) {
            this.group.remove(this.group.children[0]);
        }
        this.colliders = [];
        this.pois = [];
        this.caches = [];
        this.buildings = [];
        this.trails = [];
        this.trailSegments = [];

        // 1. Road network
        this.roads = [
            { x: 0, z: 0, w: 12, l: 470, axis: 'z' },
            { x: 0, z: 0, w: 10, l: 470, axis: 'x' }
        ];

        if (countryConfig.id === 'usa') {
            this.roads.push({ x: -120, z: 0, w: 16, l: 470, axis: 'z' });
        } else if (countryConfig.id === 'portugal') {
            this.roads.push({ x: 40, z: 0, w: 6, l: 380, axis: 'z', isTram: true });
        } else if (countryConfig.id === 'india') {
            this.roads.push({ x: 0, z: -110, w: 8, l: 440, axis: 'x' });
        } else if (countryConfig.id === 'spain') {
            this.roads.push({ x: -100, z: 0, w: 9, l: 430, axis: 'z' });
        }

        // 2. Trails that connect the camp to the expedition objective
        const questTarget = (countryConfig.landmarks || []).find(lm => lm.id === countryConfig.quest?.targetPoi);
        if (questTarget) {
            this.buildTrailTo(questTarget.x, questTarget.z, countryConfig.id);
        }

        // 3. Terrain, water and roads
        this.buildTerrain();
        this.roads.forEach(r => this.buildRoadMesh(r));
        if (countryConfig.id === 'india') this.buildRailway();
        if (countryConfig.id === 'portugal') this.buildTramRails();

        // 4. Landmarks & settlements
        this.buildSurvivorCamp();
        this.buildLandmarks();
        this.buildRuinedSettlements();
        this.scatterVehicles();
        this.scatterTrees();
        this.scatterGrass();
        this.scatterRocks();
        this.buildUtilityLines();
        this.scatterLootCaches();

        return this.group;
    }

    // ------------------------------------------------------------------
    // Height field
    // ------------------------------------------------------------------
    waterAt(x, z) {
        if (this.cfg.id === 'portugal') return x < -195;
        if (this.cfg.id === 'india') return x > 190 && x < 225 && Math.abs(z) > 10;
        if (this.cfg.id === 'spain') return Math.abs(x - 140) < 18 && z > 50;
        return false;
    }

    baseHeight(x, z) {
        const outsideDist = Math.max(0, (Math.hypot(x, z) - 80) / 180);
        let h = outsideDist * (6.0 + Math.sin(x * 0.025) * 4.5 + Math.cos(z * 0.028) * 4.0);

        // Fine rolling detail so the ground never looks like a flat plane
        h += Math.sin(x * 0.09) * Math.cos(z * 0.075) * 0.55;
        h += Math.sin(x * 0.31 + z * 0.22) * 0.16;

        if (this.cfg.id === 'portugal') {
            h += (x + 100) * 0.04 + Math.sin(z * 0.03) * 3.5;
        } else if (this.cfg.id === 'spain') {
            h += outsideDist * 10.0 + Math.sin(x * 0.04) * 2.5;
        } else if (this.cfg.id === 'usa') {
            h += Math.sin(x * 0.015) * 6.0 + Math.cos(z * 0.018) * 6.0;
        }

        // Camp sits on a small plateau
        const campDist = Math.hypot(x, z);
        if (campDist < 22) {
            const t = 1 - this.THREE.MathUtils.smoothstep(campDist, 8, 22);
            h = h * (1 - t) + this.baseHeightNoCamp(0, 0) * t;
        }

        // Ridge line around the valley keeps the rider inside the world
        const edge = Math.max(Math.abs(x), Math.abs(z));
        if (edge > 228 && !this.waterAt(x, z)) {
            const ridge = this.THREE.MathUtils.smoothstep(edge, 228, 292);
            h += ridge * ridge * 62;
        }

        return h;
    }

    baseHeightNoCamp(x, z) {
        const outsideDist = Math.max(0, (Math.hypot(x, z) - 80) / 180);
        let h = outsideDist * (6.0 + Math.sin(x * 0.025) * 4.5 + Math.cos(z * 0.028) * 4.0);
        h += Math.sin(x * 0.09) * Math.cos(z * 0.075) * 0.55;
        if (this.cfg.id === 'portugal') h += (x + 100) * 0.04 + Math.sin(z * 0.03) * 3.5;
        else if (this.cfg.id === 'spain') h += outsideDist * 10.0 + Math.sin(x * 0.04) * 2.5;
        else if (this.cfg.id === 'usa') h += Math.sin(x * 0.015) * 6.0 + Math.cos(z * 0.018) * 6.0;
        return h;
    }

    roadAt(x, z, padding = 0) {
        return this.roads.some(r => {
            if (r.axis === 'z') {
                return Math.abs(x - r.x) < r.w / 2 + padding && Math.abs(z - r.z) < r.l / 2;
            }
            return Math.abs(z - r.z) < r.w / 2 + padding && Math.abs(x - r.x) < r.l / 2;
        });
    }

    trailAt(x, z, padding = 0) {
        for (const seg of this.trailSegments) {
            const dx = seg.x2 - seg.x1;
            const dz = seg.z2 - seg.z1;
            const lenSq = dx * dx + dz * dz;
            if (lenSq === 0) continue;
            let t = ((x - seg.x1) * dx + (z - seg.z1) * dz) / lenSq;
            t = Math.max(0, Math.min(1, t));
            const px = seg.x1 + dx * t;
            const pz = seg.z1 + dz * t;
            if (Math.hypot(x - px, z - pz) < seg.halfWidth + padding) return true;
        }
        return false;
    }

    getHeight(x, z) {
        if (this.waterAt(x, z)) return -1.5;

        let h = this.baseHeight(x, z);

        // Flatten the road bed so riding is smooth and asphalt sits cleanly
        if (this.roads && this.roads.length) {
            let nearest = null;
            let nearestDist = Infinity;
            for (const r of this.roads) {
                const along = r.axis === 'z'
                    ? Math.abs(z - r.z) <= r.l / 2
                    : Math.abs(x - r.x) <= r.l / 2;
                if (!along) continue;
                const lateral = r.axis === 'z' ? Math.abs(x - r.x) : Math.abs(z - r.z);
                if (lateral < r.w / 2 + 5 && lateral < nearestDist) {
                    nearestDist = lateral;
                    nearest = r;
                }
            }
            if (nearest) {
                const cx = nearest.axis === 'z' ? nearest.x : x;
                const cz = nearest.axis === 'x' ? nearest.z : z;
                const h0 = this.baseHeight(cx, cz);
                const t = 1 - this.THREE.MathUtils.smoothstep(nearestDist, nearest.w / 2, nearest.w / 2 + 5);
                h = h * (1 - t) + h0 * t;
            }
        }

        return Math.max(0, h);
    }

    getSurface(x, z, weatherName = '') {
        if (this.waterAt(x, z)) return 'Water';
        if (this.roadAt(x, z)) return 'Asphalt';
        if (this.trailAt(x, z)) return 'Gravel';
        if (this.cfg.id === 'spain') {
            if (Math.abs(x - 140) < 34 && z > 20) return 'Sand';
            return 'Dirt';
        }
        if (weatherName.includes('Rain') || weatherName.includes('Monsoon')) return 'Mud';
        return 'Dirt';
    }

    addCollider(x, z, w, d) {
        this.colliders.push({ x, z, hw: w / 2, hd: d / 2 });
    }

    isBlocked(x, z, radius = 0.5) {
        return this.colliders.some(c =>
            Math.abs(x - c.x) < c.hw + radius && Math.abs(z - c.z) < c.hd + radius
        );
    }

    // ------------------------------------------------------------------
    // Terrain & water
    // ------------------------------------------------------------------
    makeGroundTexture() {
        const THREE = this.THREE;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#efefef';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 2600; i++) {
            const shade = 190 + Math.random() * 60;
            ctx.fillStyle = `rgba(${shade},${shade},${shade},${0.15 + Math.random() * 0.35})`;
            const r = 0.4 + Math.random() * 1.6;
            ctx.beginPath();
            ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
            ctx.fill();
        }
        // Sparse dry-grass flecks
        for (let i = 0; i < 260; i++) {
            ctx.strokeStyle = `rgba(150,150,135,${0.15 + Math.random() * 0.3})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            const x = Math.random() * size;
            const y = Math.random() * size;
            ctx.moveTo(x, y);
            ctx.lineTo(x + (Math.random() - 0.5) * 6, y + 2 + Math.random() * 4);
            ctx.stroke();
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(80, 80);
        tex.anisotropy = 4;
        return tex;
    }

    buildTerrain() {
        const THREE = this.THREE;
        const size = 600;
        const segments = 170;
        const geom = new THREE.PlaneGeometry(size, size, segments, segments);
        geom.rotateX(-Math.PI / 2);

        const pos = geom.attributes.position;
        const colors = [];
        const baseGround = new THREE.Color(this.cfg.groundColor);
        const rockColor = new THREE.Color(this.cfg.id === 'spain' ? 0x8f8164 : 0x6d7066);
        const sandColor = new THREE.Color(0x9c8f6d);
        const roadDirt = new THREE.Color(this.cfg.groundColor).offsetHSL(0.02, -0.08, -0.06);
        const c = new THREE.Color();

        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const y = this.getHeight(x, z);
            pos.setY(i, y);

            const hx = this.getHeight(x + 1.4, z) - y;
            const hz = this.getHeight(x, z + 1.4) - y;
            const slope = Math.min(1, Math.hypot(hx, hz) * 0.85);

            const noise = (Math.sin(x * 0.13) + Math.cos(z * 0.11)) * 0.045
                + Math.sin(x * 0.4 + z * 0.33) * 0.02;

            c.copy(baseGround).offsetHSL(noise, 0.02 + noise, noise * 0.6);
            c.lerp(roadDirt, this.roadAt(x, z, 3) ? 0.6 : 0);
            c.lerp(rockColor, slope * 0.8);

            // Sandy shorelines
            if (this.cfg.id === 'portugal' && x < -180) {
                c.lerp(sandColor, Math.min(1, (-180 - x) / 20));
            } else if (this.cfg.id === 'india' && x > 178 && x < 198) {
                c.lerp(sandColor, 0.55);
            }

            // Damp, dark lowlands
            if (y < 1.2) c.multiplyScalar(0.88);

            colors.push(c.r, c.g, c.b);
        }

        geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geom.computeVertexNormals();

        const mat = new THREE.MeshStandardMaterial({
            map: this.makeGroundTexture(),
            vertexColors: true,
            roughness: 0.93,
            metalness: 0.02
        });

        this.groundMesh = new THREE.Mesh(geom, mat);
        this.groundMesh.receiveShadow = true;
        this.group.add(this.groundMesh);

        this.buildWater();
    }

    buildWater() {
        const THREE = this.THREE;
        const makeWater = (width, depth, x, z, color) => {
            const waterGeom = new THREE.PlaneGeometry(width, depth, 1, 1);
            waterGeom.rotateX(-Math.PI / 2);
            const waterMat = new THREE.MeshStandardMaterial({
                color,
                roughness: 0.12,
                metalness: 0.55,
                transparent: true,
                opacity: 0.9
            });
            const water = new THREE.Mesh(waterGeom, waterMat);
            water.position.set(x, 0.35, z);
            water.receiveShadow = true;
            this.group.add(water);

            // Darker depth layer beneath for a sense of volume
            const bed = new THREE.Mesh(
                new THREE.PlaneGeometry(width, depth),
                new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.35), roughness: 0.9 })
            );
            bed.rotation.x = -Math.PI / 2;
            bed.position.set(x, -0.4, z);
            this.group.add(bed);
        };

        if (this.cfg.id === 'portugal') makeWater(160, 600, -275, 0, 0x2e4a4a);
        else if (this.cfg.id === 'india') makeWater(35, 600, 207.5, 0, 0x3d5045);
        else if (this.cfg.id === 'spain') makeWater(36, 360, 140, 230, 0x39504f);
    }

    // ------------------------------------------------------------------
    // Roads, rails and trails
    // ------------------------------------------------------------------
    buildStrip(points, halfWidth, color, yOffset, roughness = 0.9) {
        const THREE = this.THREE;
        const verts = [];
        const inds = [];

        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            const prev = points[Math.max(0, i - 1)];
            const next = points[Math.min(points.length - 1, i + 1)];
            let tx = next.x - prev.x;
            let tz = next.z - prev.z;
            const len = Math.hypot(tx, tz) || 1;
            tx /= len;
            tz /= len;
            const nx = -tz;
            const nz = tx;

            const y = this.getHeight(p.x, p.z) + yOffset;
            verts.push(p.x + nx * halfWidth, y, p.z + nz * halfWidth);
            verts.push(p.x - nx * halfWidth, y, p.z - nz * halfWidth);

            if (i < points.length - 1) {
                const a = i * 2;
                inds.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        geo.setIndex(inds);
        geo.computeVertexNormals();

        const mat = new THREE.MeshStandardMaterial({
            color,
            roughness,
            metalness: 0.02,
            side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        this.group.add(mesh);
        return mesh;
    }

    buildRoadMesh(road) {
        const THREE = this.THREE;
        const points = [];
        const samples = 120;
        for (let i = 0; i <= samples; i++) {
            const t = -road.l / 2 + (i * road.l) / samples;
            points.push({
                x: road.axis === 'z' ? road.x : t,
                z: road.axis === 'z' ? t : road.z
            });
        }

        this.buildStrip(points, road.w / 2, 0x3b423e, 0.05, 0.86);
        // Gravel shoulders
        this.buildStrip(points, road.w / 2 + 1.5, 0x5a5447, 0.035, 0.95);

        // Dashed centre line
        const stripeMat = new THREE.MeshStandardMaterial({ color: 0xb9a76e, roughness: 0.8 });
        for (let t = -road.l / 2 + 8; t < road.l / 2 - 8; t += 16) {
            const sx = road.x + (road.axis === 'x' ? t : 0);
            const sz = road.z + (road.axis === 'z' ? t : 0);
            const sy = this.getHeight(sx, sz) + 0.075;

            const stripe = new THREE.Mesh(
                new THREE.BoxGeometry(road.axis === 'z' ? 0.18 : 3.8, 0.02, road.axis === 'z' ? 3.8 : 0.18),
                stripeMat
            );
            stripe.position.set(sx, sy, sz);
            this.group.add(stripe);
        }
    }

    buildTrailTo(targetX, targetZ, countryId) {
        const THREE = this.THREE;
        const midX = targetX * 0.45 + Math.cos(targetZ * 0.01) * 22;
        const midZ = targetZ * 0.5 + Math.sin(targetX * 0.01) * 22;
        const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(midX, 0, midZ),
            new THREE.Vector3(targetX * 0.9, 0, targetZ * 0.9),
            new THREE.Vector3(targetX, 0, targetZ)
        ]);

        const pts = curve.getPoints(46);
        const points = pts.map(p => ({ x: p.x, z: p.z }));
        this.trails.push({ points, width: 5.2 });
        for (let i = 0; i < points.length - 1; i++) {
            this.trailSegments.push({
                x1: points[i].x,
                z1: points[i].z,
                x2: points[i + 1].x,
                z2: points[i + 1].z,
                halfWidth: 2.6
            });
        }

        this.buildStrip(points, 2.6, countryId === 'portugal' ? 0x8b7f6a : 0x6f6654, 0.045, 0.97);
    }

    buildRailway() {
        const THREE = this.THREE;
        const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(6, 0, -2),
            new THREE.Vector3(52, 0, 34),
            new THREE.Vector3(108, 0, 92),
            new THREE.Vector3(154, 0, 142),
            new THREE.Vector3(169.5, 0, 168),
            new THREE.Vector3(169.5, 0, 226)
        ]);
        const pts = curve.getPoints(120);
        const points = pts.map(p => ({ x: p.x, z: p.z }));

        // Ballast bed, then the two steel rails
        this.buildStrip(points, 1.7, 0x5e5a4d, 0.03, 0.98);
        for (const offset of [-0.72, 0.72]) {
            const railPoints = points.map(p => {
                const idx = points.indexOf(p);
                const prev = points[Math.max(0, idx - 1)];
                const next = points[Math.min(points.length - 1, idx + 1)];
                const tx = next.x - prev.x;
                const tz = next.z - prev.z;
                const len = Math.hypot(tx, tz) || 1;
                return { x: p.x + (-tz / len) * offset, z: p.z + (tx / len) * offset };
            });
            this.buildStrip(railPoints, 0.06, 0x9aa1a0, 0.16, 0.35);
        }

        // Sleepers (instanced for performance)
        const sleeperGeo = new THREE.BoxGeometry(2.1, 0.12, 0.32);
        const sleeperMesh = new THREE.InstancedMesh(sleeperGeo, new THREE.MeshStandardMaterial({ color: 0x4a3d2f, roughness: 0.95 }), Math.floor(points.length / 2));
        const dummy = new THREE.Object3D();
        let idx = 0;
        for (let i = 0; i < points.length - 1; i += 2) {
            const p = points[i];
            const n = points[i + 1];
            dummy.position.set(p.x, this.getHeight(p.x, p.z) + 0.1, p.z);
            dummy.rotation.y = Math.atan2(n.x - p.x, n.z - p.z);
            dummy.updateMatrix();
            sleeperMesh.setMatrixAt(idx++, dummy.matrix);
        }
        sleeperMesh.count = idx;
        sleeperMesh.receiveShadow = true;
        this.group.add(sleeperMesh);

    }

    buildTramRails() {
        const points = [];
        for (let z = -190; z <= 190; z += 6) points.push({ x: 40, z });
        for (const offset of [-0.6, 0.6]) {
            this.buildStrip(points.map(p => ({ x: p.x + offset, z: p.z })), 0.06, 0x9aa1a0, 0.13, 0.35);
        }
    }

    // ------------------------------------------------------------------
    // Camp & landmarks
    // ------------------------------------------------------------------
    buildSurvivorCamp() {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const y = this.getHeight(0, 0);
        g.position.set(0, y, 0);

        // Fire ring
        const fireBase = new THREE.Mesh(
            new THREE.CylinderGeometry(0.8, 0.95, 0.22, 10),
            new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.9 })
        );
        fireBase.position.set(0, 0.11, 0);
        fireBase.receiveShadow = true;
        g.add(fireBase);

        const flame = new THREE.Mesh(
            new THREE.ConeGeometry(0.34, 0.9, 7),
            new THREE.MeshBasicMaterial({ color: 0xffa13d, transparent: true, opacity: 0.9 })
        );
        flame.position.set(0, 0.55, 0);
        g.add(flame);

        const flameLight = new THREE.PointLight(0xff8a33, 3.0, 22, 1.6);
        flameLight.position.set(0, 0.9, 0);
        g.add(flameLight);

        // Workbench with tools
        const benchMat = new THREE.MeshStandardMaterial({ color: 0x5a4836, roughness: 0.85 });
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.8), benchMat);
        bench.position.set(3.5, 0.82, 1.5);
        bench.castShadow = true;
        bench.receiveShadow = true;
        g.add(bench);
        for (const [lx, lz] of [[-0.7, -0.3], [0.7, -0.3], [-0.7, 0.3], [0.7, 0.3]]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), benchMat);
            leg.position.set(3.5 + lx, 0.4, 1.5 + lz);
            leg.castShadow = true;
            g.add(leg);
        }
        const toolbox = new THREE.Mesh(
            new THREE.BoxGeometry(0.5, 0.22, 0.3),
            new THREE.MeshStandardMaterial({ color: 0x8a4a38, roughness: 0.7, metalness: 0.2 })
        );
        toolbox.position.set(3.4, 0.99, 1.5);
        g.add(toolbox);
        this.addCollider(3.5, 1.5, 1.8, 0.8);

        // Bike stand
        const stand = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, 1.1, 0.6),
            new THREE.MeshStandardMaterial({ color: 0x737d77, metalness: 0.7, roughness: 0.4 })
        );
        stand.position.set(2.4, 0.55, 1.5);
        stand.castShadow = true;
        g.add(stand);

        // Tent
        const tentGeom = new THREE.ConeGeometry(2.2, 2.4, 4);
        tentGeom.rotateY(Math.PI / 4);
        const tent = new THREE.Mesh(tentGeom, new THREE.MeshStandardMaterial({ color: 0x3d4a3c, roughness: 0.95 }));
        tent.position.set(-3.8, 1.2, -2.5);
        tent.castShadow = true;
        tent.receiveShadow = true;
        g.add(tent);
        this.addCollider(-3.8, -2.5, 3.2, 3.2);

        // Lantern by the tent
        const lanternPost = new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6),
            new THREE.MeshStandardMaterial({ color: 0x3a3630 })
        );
        lanternPost.position.set(-2.3, 0.8, -2.5);
        g.add(lanternPost);
        const lantern = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.24, 0.18),
            new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffaa44, emissiveIntensity: 2.2 })
        );
        lantern.position.set(-2.3, 1.65, -2.5);
        g.add(lantern);
        const lanternLight = new THREE.PointLight(0xffc27a, 1.4, 12, 1.8);
        lanternLight.position.set(-2.3, 1.6, -2.5);
        g.add(lanternLight);

        // Water barrel
        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.45, 0.45, 1.1, 12),
            new THREE.MeshStandardMaterial({ color: 0x243e42, metalness: 0.35, roughness: 0.6 })
        );
        barrel.position.set(-2.5, 0.55, 2.8);
        barrel.castShadow = true;
        g.add(barrel);
        this.addCollider(-2.5, 2.8, 0.9, 0.9);

        // Crates & firewood
        for (const [cx, cz, s] of [[4.8, -2.2, 0.8], [5.4, -1.4, 0.5], [-4.6, 3.4, 0.7]]) {
            const crate = new THREE.Mesh(
                new THREE.BoxGeometry(s, s * 0.8, s),
                new THREE.MeshStandardMaterial({ color: 0x8a7a58, roughness: 0.9 })
            );
            crate.position.set(cx, s * 0.4, cz);
            crate.rotation.y = Math.random() * 0.5;
            crate.castShadow = true;
            g.add(crate);
        }

        // Camp perimeter fence posts
        const postMat = new THREE.MeshStandardMaterial({ color: 0x4b3d2d, roughness: 0.95 });
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.0, 5), postMat);
            post.position.set(Math.cos(a) * 11, 0.5, Math.sin(a) * 11);
            g.add(post);
        }

        // NPC
        const npcGroup = new THREE.Group();
        npcGroup.position.set(1.6, 0, -1.8);
        const npcBody = new THREE.Mesh(
            new THREE.BoxGeometry(0.32, 0.9, 0.24),
            new THREE.MeshStandardMaterial({ color: 0xb57848, roughness: 0.8 })
        );
        npcBody.position.y = 0.85;
        npcBody.castShadow = true;
        npcGroup.add(npcBody);
        const npcHead = new THREE.Mesh(
            new THREE.BoxGeometry(0.19, 0.21, 0.19),
            new THREE.MeshStandardMaterial({ color: 0xba9274, roughness: 0.7 })
        );
        npcHead.position.y = 1.45;
        npcHead.castShadow = true;
        npcGroup.add(npcHead);
        g.add(npcGroup);

        this.group.add(g);

        this.pois.push({
            id: 'camp_safehouse',
            name: this.cfg.npc.community,
            x: 0,
            z: 0,
            type: 'camp',
            npcId: this.cfg.npc.id,
            isCamp: true
        });
    }

    buildLandmarks() {
        const landmarks = this.cfg.landmarks || [];
        const questTargetId = this.cfg.quest?.targetPoi;

        landmarks.forEach(lm => {
            // The starting camp is modelled separately at the origin
            if (lm.type === 'camp') return;

            const y = this.getHeight(lm.x, lm.z);
            const g = new this.THREE.Group();
            g.position.set(lm.x, y, lm.z);

            switch (lm.id) {
                case 'lighthouse':
                    this.buildLighthouse(g, lm.x, lm.z);
                    break;
                case 'viaduct_substation':
                    this.buildViaduct(g, lm.x, lm.z);
                    break;
                case 'clock_plaza':
                    this.buildClockPlaza(g, lm.x, lm.z);
                    break;
                case 'grain_silo':
                    this.buildSilos(g, lm.x, lm.z);
                    break;
                case 'highway_motel':
                    this.buildMotel(g, lm.x, lm.z);
                    break;
                case 'temple_tank':
                    this.buildTemple(g, lm.x, lm.z);
                    break;
                default:
                    if (lm.type === 'station') this.buildRailwayStation(g, lm.x, lm.z);
                    else if (lm.type === 'tower') this.buildRadioTower(g, lm.x, lm.z, lm);
                    else if (lm.type === 'water') this.buildWaterWell(g, lm.x, lm.z);
                    else this.buildRuinedFacility(g, lm.x, lm.z, lm.name);
                    break;
            }

            this.group.add(g);
            this.pois.push(lm);
        });
    }

    buildRailwayStation(parent, x, z) {
        const THREE = this.THREE;
        const platformMat = new THREE.MeshStandardMaterial({ color: 0x6e7065, roughness: 0.95 });
        const platform = new THREE.Mesh(new THREE.BoxGeometry(14, 0.8, 38), platformMat);
        platform.position.y = 0.4;
        platform.castShadow = true;
        platform.receiveShadow = true;
        parent.add(platform);
        this.addCollider(x, z, 14, 38);

        // Canopy
        const canopy = new THREE.Mesh(
            new THREE.BoxGeometry(12, 0.3, 26),
            new THREE.MeshStandardMaterial({ color: 0x474943, metalness: 0.3, roughness: 0.7 })
        );
        canopy.position.set(0, 4.3, 0);
        canopy.castShadow = true;
        parent.add(canopy);

        for (let cz = -10; cz <= 10; cz += 5) {
            for (const cx of [-4.5, 4.5]) {
                const col = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.16, 0.16, 4.3, 8),
                    new THREE.MeshStandardMaterial({ color: 0x333b37, metalness: 0.75, roughness: 0.4 })
                );
                col.position.set(cx, 2.15, cz);
                col.castShadow = true;
                parent.add(col);
            }
        }

        // Station house ruin
        const houseMat = new THREE.MeshStandardMaterial({ color: 0x8c8773, roughness: 0.92 });
        const house = new THREE.Mesh(new THREE.BoxGeometry(7, 4.6, 10), houseMat);
        house.position.set(-9, 2.3, -6);
        house.castShadow = true;
        house.receiveShadow = true;
        parent.add(house);
        this.addCollider(x - 9, z - 6, 7, 10);

        // Stalled locomotive & freight car
        const trainMat = new THREE.MeshStandardMaterial({ color: 0x8a4538, roughness: 0.65, metalness: 0.45 });
        const train = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.4, 16), trainMat);
        train.position.set(9.5, 2.1, 0);
        train.castShadow = true;
        train.receiveShadow = true;
        parent.add(train);

        const cab = new THREE.Mesh(
            new THREE.BoxGeometry(3.0, 1.8, 3.0),
            new THREE.MeshStandardMaterial({ color: 0x6f3a30, roughness: 0.6, metalness: 0.4 })
        );
        cab.position.set(9.5, 4.2, 5.5);
        cab.castShadow = true;
        parent.add(cab);

        const windowMat = new THREE.MeshStandardMaterial({
            color: 0x1b2220,
            emissive: 0x1b3326,
            emissiveIntensity: 0.6,
            roughness: 0.2,
            metalness: 0.6
        });
        const cabWindow = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 0.08), windowMat);
        cabWindow.position.set(9.5, 4.4, 7.02);
        parent.add(cabWindow);

        this.addCollider(x + 9.5, z, 3.5, 16);

        this.caches.push({
            id: 'radio_unit_cache',
            x: x + 9.5,
            z: z + 6,
            name: 'Locomotive Receiver Cab',
            loot: { radio_unit: 1, scrap: 4, tool: 1, food: 2 }
        });
    }

    buildRadioTower(parent, x, z, landmark) {
        const THREE = this.THREE;
        const height = 30;
        const matTower = new THREE.MeshStandardMaterial({ color: 0xa84e44, metalness: 0.8, roughness: 0.45 });
        const legGeom = new THREE.CylinderGeometry(0.1, 0.24, height, 6);

        for (const signX of [-1, 1]) {
            for (const signZ of [-1, 1]) {
                const leg = new THREE.Mesh(legGeom, matTower);
                leg.position.set(signX * 1.9, height / 2, signZ * 1.9);
                leg.castShadow = true;
                parent.add(leg);
            }
        }
        // Cross braces
        for (let h = 4; h < height; h += 5) {
            const brace = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.08, 0.08), matTower);
            brace.position.set(0, h, 1.85);
            parent.add(brace);
            const brace2 = brace.clone();
            brace2.position.z = -1.85;
            parent.add(brace2);
        }

        const dish = new THREE.Mesh(
            new THREE.SphereGeometry(1.7, 14, 10, 0, Math.PI * 2, 0, Math.PI / 3),
            new THREE.MeshStandardMaterial({ color: 0xdde3d5, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.4 })
        );
        dish.position.set(0, height - 2.5, 0);
        dish.rotation.x = Math.PI / 4;
        dish.castShadow = true;
        parent.add(dish);

        const beacon = new THREE.Mesh(
            new THREE.SphereGeometry(0.26, 8, 8),
            new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2211, emissiveIntensity: 3.0 })
        );
        beacon.position.set(0, height + 0.2, 0);
        parent.add(beacon);
        const beaconLight = new THREE.PointLight(0xff2222, 3.0, 40, 1.4);
        beaconLight.position.copy(beacon.position);
        parent.add(beaconLight);

        const bunker = new THREE.Mesh(
            new THREE.BoxGeometry(6, 3.2, 6),
            new THREE.MeshStandardMaterial({ color: 0x565851, roughness: 0.92 })
        );
        bunker.position.set(0, 1.6, 0);
        bunker.castShadow = true;
        bunker.receiveShadow = true;
        parent.add(bunker);
        this.addCollider(x, z, 6, 6);

        const door = new THREE.Mesh(
            new THREE.BoxGeometry(1.4, 2.2, 0.1),
            new THREE.MeshStandardMaterial({ color: 0x2d322f, metalness: 0.7, roughness: 0.4 })
        );
        door.position.set(0, 1.1, 3.03);
        parent.add(door);

        const loot = { battery: 2, scrap: 6, medkit: 1 };
        if (this.cfg.id === 'usa') loot.relay_battery = 1;
        if (this.cfg.id === 'portugal') loot.harbor_log = 1;
        if (this.cfg.id === 'spain') loot.clock_recorder = 1;

        this.caches.push({
            id: 'tower_bunker_cache',
            x: x + 2,
            z: z + 2,
            name: 'Relay Bunker Supply Safe',
            loot
        });

        if (landmark) landmark.questCache = 'tower_bunker_cache';
    }

    buildWaterWell(parent, x, z) {
        const THREE = this.THREE;
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x767063, roughness: 0.95 });
        const well = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 1.2, 16), stoneMat);
        well.position.y = 0.6;
        well.castShadow = true;
        well.receiveShadow = true;
        parent.add(well);

        const rim = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.18, 8, 24), stoneMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 1.2;
        parent.add(rim);

        this.addCollider(x, z, 5.2, 5.2);
        this.caches.push({
            id: 'well_cache',
            x,
            z,
            name: 'Ancient Stone Aquifer',
            loot: { water: 3, fruit: 2 }
        });
    }

    buildRuinedFacility(parent, x, z, title) {
        const THREE = this.THREE;
        const w = 16, d = 20, h = 5.5;
        const wallMat = new THREE.MeshStandardMaterial({ color: this.cfg.wallColors[0], roughness: 0.9 });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x151b19, roughness: 0.9 });

        const leftWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), wallMat);
        leftWall.position.set(0, h / 2, -d / 2);
        leftWall.castShadow = true;
        leftWall.receiveShadow = true;
        parent.add(leftWall);

        const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.4, h, d), wallMat);
        sideL.position.set(-w / 2, h / 2, 0);
        sideL.castShadow = true;
        parent.add(sideL);

        const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.4, h, d), wallMat);
        sideR.position.set(w / 2, h / 2, 0);
        sideR.castShadow = true;
        parent.add(sideR);

        const frontL = new THREE.Mesh(new THREE.BoxGeometry(6, h, 0.4), wallMat);
        frontL.position.set(-5, h / 2, d / 2);
        frontL.castShadow = true;
        parent.add(frontL);

        const frontR = new THREE.Mesh(new THREE.BoxGeometry(6, h, 0.4), wallMat);
        frontR.position.set(5, h / 2, d / 2);
        frontR.castShadow = true;
        parent.add(frontR);

        this.addCollider(x - 5, z + d / 2, 6, 0.6);
        this.addCollider(x + 5, z + d / 2, 6, 0.6);
        this.addCollider(x, z - d / 2, w, 0.6);
        this.addCollider(x - w / 2, z, 0.6, d);
        this.addCollider(x + w / 2, z, 0.6, d);

        // Floor
        const floor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.8, 0.15, d - 0.8), new THREE.MeshStandardMaterial({ color: 0x3d403c, roughness: 0.95 }));
        floor.position.y = 0.08;
        floor.receiveShadow = true;
        parent.add(floor);

        // Window voids
        for (const side of [-1, 1]) {
            for (let i = -1; i <= 1; i++) {
                const win = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 0.05), darkMat);
                win.position.set(i * 4.5, 2.7, side * (d / 2 + 0.01));
                parent.add(win);
            }
        }

        // Furniture
        const deskMat = new THREE.MeshStandardMaterial({ color: 0x5a4b38, roughness: 0.9 });
        const desk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.8, 0.9), deskMat);
        desk.position.set(-3, 0.4, -4);
        desk.castShadow = true;
        parent.add(desk);

        // Ceiling debris
        const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x6a6a60, roughness: 0.95 });
        for (let i = 0; i < 7; i++) {
            const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35 + Math.random() * 0.5, 0), rubbleMat);
            chunk.position.set((Math.random() - 0.5) * (w - 3), 0.3, (Math.random() - 0.5) * (d - 3));
            chunk.rotation.set(Math.random(), Math.random(), Math.random());
            chunk.castShadow = true;
            chunk.receiveShadow = true;
            parent.add(chunk);
        }

        this.caches.push({
            id: `facility_loot_${x}_${z}`,
            x: x - 3,
            z: z - 4,
            name: `${title} - Filing Vault`,
            loot: { food: 3, medkit: 1, scrap: 5, battery: 1 }
        });
    }

    buildLighthouse(parent, x, z) {
        const THREE = this.THREE;
        const baseMat = new THREE.MeshStandardMaterial({ color: 0xd8d5c8, roughness: 0.85 });
        const redMat = new THREE.MeshStandardMaterial({ color: 0xa8443a, roughness: 0.8 });
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c6260, metalness: 0.8, roughness: 0.35 });

        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.6, 1.2, 16), baseMat);
        plinth.position.y = 0.6;
        plinth.receiveShadow = true;
        plinth.castShadow = true;
        parent.add(plinth);

        const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 3.2, 19, 16), baseMat);
        tower.position.y = 10.8;
        tower.castShadow = true;
        tower.receiveShadow = true;
        parent.add(tower);

        for (const [y, r] of [[6, 2.95], [12, 2.6], [17.5, 2.3]]) {
            const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.04, 2.0, 16), redMat);
            band.position.y = y;
            band.castShadow = true;
            parent.add(band);
        }

        const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.4, 16), steelMat);
        gallery.position.y = 20.4;
        gallery.castShadow = true;
        parent.add(gallery);

        const railing = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.06, 6, 24), steelMat);
        railing.rotation.x = Math.PI / 2;
        railing.position.y = 21.2;
        parent.add(railing);

        const lantern = new THREE.Mesh(
            new THREE.CylinderGeometry(1.5, 1.5, 2.4, 12),
            new THREE.MeshStandardMaterial({
                color: 0xfff0c0,
                emissive: 0xffcc66,
                emissiveIntensity: 2.4,
                transparent: true,
                opacity: 0.85,
                roughness: 0.2
            })
        );
        lantern.position.y = 21.8;
        parent.add(lantern);

        const roof = new THREE.Mesh(new THREE.ConeGeometry(2.0, 1.6, 12), redMat);
        roof.position.y = 23.7;
        roof.castShadow = true;
        parent.add(roof);

        const lamp = new THREE.PointLight(0xffd68a, 4.5, 60, 1.4);
        lamp.position.set(0, 21.8, 0);
        parent.add(lamp);

        // Signal keeper's hut
        const hut = new THREE.Mesh(
            new THREE.BoxGeometry(6, 3, 5),
            new THREE.MeshStandardMaterial({ color: 0xc2bfa0, roughness: 0.9 })
        );
        hut.position.set(6.5, 1.5, 0);
        hut.castShadow = true;
        hut.receiveShadow = true;
        parent.add(hut);
        const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 1.6, 4), new THREE.MeshStandardMaterial({ color: 0x8c5a42, roughness: 0.9 }));
        hutRoof.position.set(6.5, 3.8, 0);
        hutRoof.rotation.y = Math.PI / 4;
        parent.add(hutRoof);

        this.addCollider(x, z, 6.4, 6.4);
        this.addCollider(x + 6.5, z, 6, 5);

        this.caches.push({
            id: 'lighthouse_cache',
            x: x + 6.5,
            z: z + 1.5,
            name: 'Lighthouse Signal Desk',
            loot: { harbor_log: 1, battery: 2, medkit: 1, scrap: 4 }
        });
    }

    buildViaduct(parent, x, z) {
        const THREE = this.THREE;
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0xa89a7c, roughness: 0.95 });
        const deckMat = new THREE.MeshStandardMaterial({ color: 0x6f6757, roughness: 0.9 });

        const deck = new THREE.Mesh(new THREE.BoxGeometry(50, 1.6, 9), deckMat);
        deck.position.y = 16;
        deck.castShadow = true;
        deck.receiveShadow = true;
        parent.add(deck);

        for (let i = -2; i <= 2; i++) {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 16, 6.2), stoneMat);
            pier.position.set(i * 11, 8, 0);
            pier.castShadow = true;
            pier.receiveShadow = true;
            parent.add(pier);
            this.addCollider(x + i * 11, z, 3.4, 6.4);

            // Arch shoulders
            const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 3.2, 12, 1, false, 0, Math.PI), stoneMat);
            shoulder.rotation.z = Math.PI / 2;
            shoulder.position.set(i * 11 + 5.5, 9.5, 0);
            parent.add(shoulder);
        }

        // Substation on the deck
        const bunker = new THREE.Mesh(new THREE.BoxGeometry(7, 3.4, 5), new THREE.MeshStandardMaterial({ color: 0x5c6058, roughness: 0.9 }));
        bunker.position.set(0, 18.5, 0);
        bunker.castShadow = true;
        parent.add(bunker);

        // Insulators / pylons
        const pylonMat = new THREE.MeshStandardMaterial({ color: 0x7d8380, metalness: 0.7, roughness: 0.4 });
        for (let i = -1; i <= 1; i++) {
            const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 6, 6), pylonMat);
            pylon.position.set(i * 18, 19.5, 2.6);
            parent.add(pylon);
        }

        this.caches.push({
            id: 'viaduct_cache',
            x: x + 4,
            z: z + 2,
            name: 'Viaduct Electrical Bunker',
            loot: { clock_recorder: 1, battery: 2, scrap: 5, medkit: 1 }
        });
    }

    buildClockPlaza(parent, x, z) {
        const THREE = this.THREE;
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb3a07d, roughness: 0.95 });

        // Arcade
        for (let i = -2; i <= 2; i++) {
            const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 6, 10), stoneMat);
            col.position.set(i * 4.2, 3, -4);
            col.castShadow = true;
            parent.add(col);
        }
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(20, 1.4, 2), stoneMat);
        lintel.position.set(0, 6.7, -4);
        lintel.castShadow = true;
        parent.add(lintel);

        // Clock tower
        const tower = new THREE.Mesh(new THREE.BoxGeometry(6, 22, 6), stoneMat);
        tower.position.set(7, 11, 2);
        tower.castShadow = true;
        tower.receiveShadow = true;
        parent.add(tower);
        this.addCollider(x + 7, z + 2, 6, 6);

        const clockFaceMat = new THREE.MeshStandardMaterial({ color: 0xf2ead0, roughness: 0.7, emissive: 0x221a0c, emissiveIntensity: 0.4 });
        const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 0.15, 20), clockFaceMat);
        clockFace.rotation.x = Math.PI / 2;
        clockFace.position.set(7, 17, 5.1);
        parent.add(clockFace);

        const handMat = new THREE.MeshStandardMaterial({ color: 0x2a2620 });
        const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.08), handMat);
        hand.position.set(7, 17.5, 5.2);
        hand.rotation.z = 0.4;
        parent.add(hand);
        const hand2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.08), handMat);
        hand2.position.set(7.4, 17, 5.2);
        parent.add(hand2);

        const dome = new THREE.Mesh(new THREE.ConeGeometry(4.4, 3, 4), new THREE.MeshStandardMaterial({ color: 0x8b5c3f, roughness: 0.9 }));
        dome.position.set(7, 23.5, 2);
        dome.rotation.y = Math.PI / 4;
        parent.add(dome);

        this.caches.push({
            id: 'clock_cache',
            x: x + 7,
            z: z + 5.2,
            name: 'Frozen Station Clock',
            loot: { clock_recorder: 1, battery: 1, scrap: 3, food: 2 }
        });
    }

    buildSilos(parent, x, z) {
        const THREE = this.THREE;
        const metalMat = new THREE.MeshStandardMaterial({ color: 0x8d8b7c, metalness: 0.55, roughness: 0.6 });
        for (let i = -1; i <= 1; i++) {
            const silo = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 20, 20), metalMat);
            silo.position.set(i * 9.5, 10, 0);
            silo.castShadow = true;
            silo.receiveShadow = true;
            parent.add(silo);

            const cap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3, 20), metalMat);
            cap.position.set(i * 9.5, 21.5, 0);
            cap.castShadow = true;
            parent.add(cap);

            this.addCollider(x + i * 9.5, z, 8, 8);
        }

        const barn = new THREE.Mesh(
            new THREE.BoxGeometry(14, 6, 9),
            new THREE.MeshStandardMaterial({ color: 0x7c4a3a, roughness: 0.92 })
        );
        barn.position.set(0, 3, -13);
        barn.castShadow = true;
        barn.receiveShadow = true;
        parent.add(barn);
        this.addCollider(x, z - 13, 14, 9);

        this.caches.push({ id: 'silo_cache', x: x + 9.5, z: z + 4.6, name: 'Grain Silo Hopper', loot: { food: 4, scrap: 3, tool: 1, battery: 1 } });
    }

    buildMotel(parent, x, z) {
        const THREE = this.THREE;
        const wallMat = new THREE.MeshStandardMaterial({ color: 0x9a8f78, roughness: 0.92 });
        const doorMat = new THREE.MeshStandardMaterial({ color: 0x51392b, roughness: 0.85 });

        for (let i = 0; i < 4; i++) {
            const room = new THREE.Mesh(new THREE.BoxGeometry(6, 4.2, 7), wallMat);
            room.position.set(i * 6.6 - 10, 2.1, 0);
            room.castShadow = true;
            room.receiveShadow = true;
            parent.add(room);

            const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.1), doorMat);
            door.position.set(i * 6.6 - 10, 1.1, 3.55);
            parent.add(door);

            const windowMat = new THREE.MeshStandardMaterial({ color: 0x1d2523, roughness: 0.2, metalness: 0.5 });
            const win = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 0.08), windowMat);
            win.position.set(i * 6.6 - 7.4, 2.4, 3.55);
            parent.add(win);
        }
        this.addCollider(x - 3.3, z, 6, 7);
        this.addCollider(x + 3.3, z, 6, 7);
        this.addCollider(x - 9.9, z, 6, 7);
        this.addCollider(x + 9.9, z, 6, 7);

        // Roof canopy
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(30, 0.4, 8), new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: 0.9 }));
        canopy.position.set(0, 4.4, 2.2);
        canopy.castShadow = true;
        parent.add(canopy);

        // Neon sign frame
        const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 8, 8), new THREE.MeshStandardMaterial({ color: 0x4a4640, metalness: 0.6 }));
        signPost.position.set(-16, 4, 5);
        parent.add(signPost);
        const sign = new THREE.Mesh(
            new THREE.BoxGeometry(5, 2.2, 0.3),
            new THREE.MeshStandardMaterial({ color: 0x3a2620, emissive: 0xff6a3d, emissiveIntensity: 0.5, roughness: 0.6 })
        );
        sign.position.set(-16, 7.5, 5);
        parent.add(sign);

        this.caches.push({ id: 'motel_cache', x: x - 7.4, z: z + 4.2, name: 'Motel Reception Desk', loot: { food: 3, water: 2, scrap: 4, medkit: 1 } });
    }

    buildTemple(parent, x, z) {
        const THREE = this.THREE;
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9d8a6d, roughness: 0.95 });

        for (let tier = 0; tier < 3; tier++) {
            const s = 12 - tier * 3;
            const block = new THREE.Mesh(new THREE.BoxGeometry(s, 2.2, s), stoneMat);
            block.position.y = 1.1 + tier * 2.2;
            block.castShadow = true;
            block.receiveShadow = true;
            parent.add(block);
        }
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6, 5, 4), stoneMat);
        spire.position.y = 9.5;
        spire.rotation.y = Math.PI / 4;
        spire.castShadow = true;
        parent.add(spire);
        this.addCollider(x, z, 12, 12);

        this.buildWaterWell(parent, x + 14, z + 4);
    }

    buildRuinedSettlements() {
        const THREE = this.THREE;
        const coords = [
            [-70, -60], [-95, -130], [-130, -50],
            [65, -75], [90, -140], [125, -60],
            [-80, 85], [-130, 110], [75, 95], [115, 140]
        ];

        coords.forEach(([cx, cz], i) => {
            const w = 9 + (i % 3) * 3;
            const d = 11 + (i % 2) * 4;
            const h = 4.2 + (i % 4) * 1.8;
            const color = this.cfg.wallColors[i % this.cfg.wallColors.length];

            const y = this.getHeight(cx, cz);
            const bldg = new THREE.Group();
            bldg.position.set(cx, y, cz);

            const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
            const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
            box.position.y = h / 2;
            box.castShadow = true;
            box.receiveShadow = true;
            bldg.add(box);

            // Broken roofline
            const roof = new THREE.Mesh(
                new THREE.BoxGeometry(w + 0.8, 0.3, d + 0.8),
                new THREE.MeshStandardMaterial({ color: this.cfg.roofColor, roughness: 0.9 })
            );
            roof.position.y = h + 0.15;
            roof.castShadow = true;
            bldg.add(roof);

            // Dark window voids
            const winMat = new THREE.MeshStandardMaterial({ color: 0x141a18, roughness: 0.95 });
            for (let wi = -1; wi <= 1; wi++) {
                for (const side of [-1, 1]) {
                    const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 0.08), winMat);
                    win.position.set(wi * (w / 4), h * 0.62, side * (d / 2 + 0.02));
                    bldg.add(win);
                }
            }

            // Rubble & beams
            for (let r = 0; r < 4; r++) {
                const rubble = new THREE.Mesh(
                    new THREE.DodecahedronGeometry(0.4 + Math.random() * 0.6, 0),
                    new THREE.MeshStandardMaterial({ color: 0x716b5c, roughness: 0.95 })
                );
                rubble.position.set((Math.random() - 0.5) * w, 0.3, d / 2 + Math.random() * 2.2);
                rubble.rotation.set(Math.random(), Math.random(), Math.random());
                rubble.castShadow = true;
                bldg.add(rubble);
            }

            this.group.add(bldg);
            this.addCollider(cx, cz, w, d);
        });
    }

    scatterVehicles() {
        const THREE = this.THREE;
        const vehicleSpots = [
            [-8, -45], [6, -85], [-7, 65], [8, 120],
            [-95, 8], [75, -6], [-140, 8], [130, -6]
        ];

        vehicleSpots.forEach(([vx, vz], idx) => {
            const y = this.getHeight(vx, vz);
            const vg = new THREE.Group();
            vg.position.set(vx, y, vz);
            vg.rotation.y = (idx * 0.7) - 0.3;

            const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1a, roughness: 0.95 });
            const glassMat = new THREE.MeshStandardMaterial({ color: 0x2b3634, roughness: 0.25, metalness: 0.4 });

            const wheels = (positions) => {
                positions.forEach(([wx, wz]) => {
                    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 12), wheelMat);
                    wheel.rotation.z = Math.PI / 2;
                    wheel.position.set(wx, 0.34, wz);
                    wheel.castShadow = true;
                    vg.add(wheel);
                });
            };

            if (this.cfg.id === 'india' && idx % 2 === 0) {
                const rickMat = new THREE.MeshStandardMaterial({ color: 0x8a9438, roughness: 0.7 });
                const rickBody = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 2.4), rickMat);
                rickBody.position.y = 0.85;
                rickBody.castShadow = true;
                vg.add(rickBody);
                const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 1.8), new THREE.MeshStandardMaterial({ color: 0xc4b46c, roughness: 0.8 }));
                canopy.position.set(0, 1.6, 0.15);
                canopy.castShadow = true;
                vg.add(canopy);
                wheels([[-0.85, 1.1], [0.85, 1.1], [0, -1.2]]);
                this.addCollider(vx, vz, 1.8, 2.6);
            } else if (this.cfg.id === 'portugal' && idx === 0) {
                const tramMat = new THREE.MeshStandardMaterial({ color: 0xc49b39, roughness: 0.55, metalness: 0.2 });
                const tramBody = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.6, 8.5), tramMat);
                tramBody.position.y = 1.6;
                tramBody.castShadow = true;
                vg.add(tramBody);
                const tramGlass = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.9, 7.6), glassMat);
                tramGlass.position.y = 2.0;
                vg.add(tramGlass);
                this.addCollider(vx, vz, 2.6, 9.0);
            } else {
                const carMat = new THREE.MeshStandardMaterial({ color: 0x58635d, roughness: 0.6, metalness: 0.25 });
                const carBody = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.75, 3.9), carMat);
                carBody.position.y = 0.7;
                carBody.castShadow = true;
                vg.add(carBody);
                const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 2.0), glassMat);
                cabin.position.set(0, 1.35, -0.2);
                cabin.castShadow = true;
                vg.add(cabin);
                wheels([[-0.95, 1.2], [0.95, 1.2], [-0.95, -1.3], [0.95, -1.3]]);
                this.addCollider(vx, vz, 2.1, 4.1);
            }

            this.group.add(vg);
        });
    }

    scatterTrees() {
        const THREE = this.THREE;
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2d, roughness: 0.95 });
        const foliageColors = [
            this.cfg.foliageColor,
            new THREE.Color(this.cfg.foliageColor).offsetHSL(0.03, 0.05, -0.06).getHex(),
            new THREE.Color(this.cfg.foliageColor).offsetHSL(-0.03, -0.03, 0.05).getHex()
        ];
        const foliageMats = foliageColors.map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));

        const count = 90;
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 30 + Math.random() * 210;
            const tx = Math.cos(angle) * dist;
            const tz = Math.sin(angle) * dist;

            if (this.roadAt(tx, tz, 4) || this.trailAt(tx, tz, 3) || Math.hypot(tx, tz) < 22) continue;
            if (this.waterAt(tx, tz)) continue;

            const ty = this.getHeight(tx, tz);
            const tg = new THREE.Group();
            tg.position.set(tx, ty, tz);
            const scale = 0.75 + Math.random() * 0.7;

            const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 3.6, 6), trunkMat);
            trunk.position.y = 1.8;
            trunk.castShadow = true;
            tg.add(trunk);

            const foliageMat = foliageMats[i % foliageMats.length];
            if (this.cfg.id === 'usa') {
                for (let ci = 0; ci < 3; ci++) {
                    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2 - ci * 0.42, 3.0, 7), foliageMat);
                    cone.position.y = 3.4 + ci * 1.25;
                    cone.castShadow = true;
                    tg.add(cone);
                }
            } else if (this.cfg.id === 'spain') {
                const trunk2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 1.4, 5), trunkMat);
                trunk2.position.y = 3.4;
                tg.add(trunk2);
                const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7, 0), foliageMat);
                canopy.position.y = 4.6;
                canopy.scale.set(1.3, 0.8, 1.3);
                canopy.castShadow = true;
                tg.add(canopy);
            } else {
                const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.3, 1), foliageMat);
                canopy.position.y = 4.4;
                canopy.scale.set(1.15, 0.95, 1.15);
                canopy.castShadow = true;
                tg.add(canopy);
                const canopy2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), foliageMat);
                canopy2.position.set(0.8, 5.5, -0.5);
                canopy2.castShadow = true;
                tg.add(canopy2);
            }

            tg.scale.setScalar(scale);
            this.group.add(tg);
            this.addCollider(tx, tz, 0.7, 0.7);
        }
    }

    makeGrassTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, 128, 64);
        for (let i = 0; i < 46; i++) {
            const x = 6 + Math.random() * 116;
            const height = 18 + Math.random() * 42;
            ctx.strokeStyle = `rgba(255,255,255,${0.55 + Math.random() * 0.45})`;
            ctx.lineWidth = 1.4 + Math.random() * 1.4;
            ctx.beginPath();
            ctx.moveTo(x, 64);
            ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 16, 64 - height * 0.6, x + (Math.random() - 0.5) * 26, 64 - height);
            ctx.stroke();
        }
        const tex = new this.THREE.CanvasTexture(canvas);
        tex.colorSpace = this.THREE.SRGBColorSpace;
        return tex;
    }

    scatterGrass() {
        const THREE = this.THREE;
        const tex = this.makeGrassTexture();
        const geo = new THREE.PlaneGeometry(1.3, 0.8);
        geo.translate(0, 0.4, 0);

        const mat = new THREE.MeshStandardMaterial({
            map: tex,
            alphaTest: 0.35,
            transparent: false,
            side: THREE.DoubleSide,
            roughness: 0.95,
            color: 0xffffff
        });
        const crossMat = mat.clone();

        const max = 1400;
        const meshA = new THREE.InstancedMesh(geo, mat, max);
        const meshB = new THREE.InstancedMesh(geo, crossMat, max);
        const dummy = new THREE.Object3D();
        const color = new THREE.Color();
        const baseColor = new THREE.Color(this.cfg.foliageColor)
            .lerp(new THREE.Color(this.cfg.groundColor), 0.35)
            .offsetHSL(0, 0.04, 0.09);

        let placed = 0;
        let attempts = 0;
        while (placed < max && attempts < max * 4) {
            attempts++;
            const x = (Math.random() - 0.5) * 500;
            const z = (Math.random() - 0.5) * 500;
            if (Math.hypot(x, z) < 14) continue;
            if (this.roadAt(x, z, 1.5) || this.trailAt(x, z, 1.2)) continue;
            if (this.waterAt(x, z)) continue;

            const y = this.getHeight(x, z);
            dummy.position.set(x, y, z);
            dummy.rotation.y = Math.random() * Math.PI;
            const s = 0.6 + Math.random() * 0.9;
            dummy.scale.set(s, s * (0.8 + Math.random() * 0.5), s);
            dummy.updateMatrix();

            meshA.setMatrixAt(placed, dummy.matrix);
            dummy.rotation.y += Math.PI / 2;
            dummy.updateMatrix();
            meshB.setMatrixAt(placed, dummy.matrix);

            color.copy(baseColor).offsetHSL((Math.random() - 0.5) * 0.04, 0.05, (Math.random() - 0.5) * 0.12);
            meshA.setColorAt(placed, color);
            meshB.setColorAt(placed, color);
            placed++;
        }
        meshA.count = placed;
        meshB.count = placed;
        meshA.receiveShadow = true;
        meshB.receiveShadow = true;
        this.group.add(meshA, meshB);
    }

    scatterRocks() {
        const THREE = this.THREE;
        const geo = new THREE.DodecahedronGeometry(1, 0);
        const mat = new THREE.MeshStandardMaterial({ color: 0x7c7a70, roughness: 0.95, flatShading: true });
        const count = 130;
        const rocks = new THREE.InstancedMesh(geo, mat, count);
        const dummy = new THREE.Object3D();

        let placed = 0;
        let attempts = 0;
        while (placed < count && attempts < count * 4) {
            attempts++;
            const x = (Math.random() - 0.5) * 480;
            const z = (Math.random() - 0.5) * 480;
            if (this.roadAt(x, z, 2) || this.trailAt(x, z, 1.5) || Math.hypot(x, z) < 16) continue;
            if (this.waterAt(x, z)) continue;

            const y = this.getHeight(x, z);
            const s = 0.25 + Math.random() * 1.1;
            dummy.position.set(x, y + s * 0.25, z);
            dummy.rotation.set(Math.random(), Math.random(), Math.random());
            dummy.scale.set(s * (0.8 + Math.random() * 0.6), s * (0.5 + Math.random() * 0.5), s);
            dummy.updateMatrix();
            rocks.setMatrixAt(placed++, dummy.matrix);
        }
        rocks.count = placed;
        rocks.castShadow = true;
        rocks.receiveShadow = true;
        this.group.add(rocks);
    }

    buildUtilityLines() {
        const THREE = this.THREE;
        const poleMat = new THREE.MeshStandardMaterial({ color: 0x5b4b39, roughness: 0.95 });
        const wireMat = new THREE.LineBasicMaterial({ color: 0x2a2c28, transparent: true, opacity: 0.75 });
        const wirePoints = [];
        const spacing = 46;

        for (let z = -200; z <= 200; z += spacing) {
            const x = 8.6;
            const y = this.getHeight(x, z);
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.19, 8.5, 6), poleMat);
            pole.position.set(x, y + 4.25, z);
            pole.castShadow = true;
            this.group.add(pole);

            const crossbar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.12), poleMat);
            crossbar.position.set(x, y + 7.9, z);
            this.group.add(crossbar);

            this.addCollider(x, z, 0.5, 0.5);
            wirePoints.push(new THREE.Vector3(x - 1.0, y + 8.0, z));
            wirePoints.push(new THREE.Vector3(x + 1.0, y + 8.0, z));
        }

        // Sagging catenary-style wires between consecutive poles
        for (let i = 0; i < wirePoints.length - 2; i += 2) {
            const a = wirePoints[i];
            const b = wirePoints[i + 2];
            if (!a || !b) continue;
            for (const offset of [0, 2.0]) {
                const pts = [];
                for (let t = 0; t <= 8; t++) {
                    const k = t / 8;
                    const x = a.x + (b.x - a.x) * k + offset;
                    const z = a.z + (b.z - a.z) * k;
                    const sag = Math.sin(k * Math.PI) * 1.2;
                    pts.push(new THREE.Vector3(x, a.y + (b.y - a.y) * k - sag, z));
                }
                const geo = new THREE.BufferGeometry().setFromPoints(pts);
                this.group.add(new THREE.Line(geo, wireMat));
            }
        }
    }

    scatterLootCaches() {
        const THREE = this.THREE;
        const cachePoints = [
            { x: -45, z: -25, name: 'Abandoned Service Station Crate', loot: { kit: 1, scrap: 3, fruit: 2 } },
            { x: 35, z: -85, name: 'Roadside Emergency Cache', loot: { bandage: 2, water: 1, scrap: 2 } },
            { x: -110, z: 45, name: 'Wrecked Courier Van Cargo', loot: { food: 2, tool: 1, battery: 2 } },
            { x: 85, z: 65, name: 'Surveyor Field Kit', loot: { water: 2, rope: 2, scrap: 4 } }
        ];

        cachePoints.forEach(cp => {
            const y = this.getHeight(cp.x, cp.z);
            const crate = new THREE.Mesh(
                new THREE.BoxGeometry(0.9, 0.7, 0.8),
                new THREE.MeshStandardMaterial({ color: 0x8a7a58, roughness: 0.85 })
            );
            crate.position.set(cp.x, y + 0.35, cp.z);
            crate.rotation.y = Math.random() * 0.6;
            crate.castShadow = true;
            crate.receiveShadow = true;
            this.group.add(crate);

            // Small warm marker so caches read as interactive
            const marker = new THREE.Mesh(
                new THREE.SphereGeometry(0.08, 6, 6),
                new THREE.MeshStandardMaterial({ color: 0xffcf8a, emissive: 0xff9a3d, emissiveIntensity: 3 })
            );
            marker.position.set(cp.x, y + 0.85, cp.z);
            this.group.add(marker);

            this.caches.push({
                id: `cache_${cp.x}_${cp.z}`,
                x: cp.x,
                z: cp.z,
                name: cp.name,
                loot: cp.loot
            });
        });
    }
}

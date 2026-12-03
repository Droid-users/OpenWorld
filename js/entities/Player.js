// 3D Procedural Traveler Player Model & Procedural IK Animation
export class Player {
    constructor(THREE, game) {
        this.THREE = THREE;
        this.game = game;
        this.mesh = new THREE.Group();

        // State Machine
        this.isRiding = true; // true: On bicycle, false: On foot
        this.position = new THREE.Vector3(0, 0, 0);
        this.rotation = 0;
        this.walkSpeed = 3.5;
        this.sprintSpeed = 6.2;
        this.speed = 0;
        this.walkCycle = 0;
        this.velocity = new THREE.Vector3();
        this._moveDir = new THREE.Vector3();
        this._desiredVel = new THREE.Vector3();
        this.footBob = 0;

        // Survival Vitals
        this.vitals = {
            health: 100,
            maxHealth: 100,
            stamina: 100,
            maxStamina: 100,
            hunger: 85,
            thirst: 85,
            fatigue: 15,
            temperature: 37.0 // Celsius
        };

        // 3D Sub-components
        this.torso = null;
        this.head = null;
        this.backpack = null;
        this.leftThigh = null;
        this.leftShin = null;
        this.rightThigh = null;
        this.rightShin = null;
        this.leftArm = null;
        this.rightArm = null;

        this.buildModel();
    }

    buildModel() {
        const THREE = this.THREE;
        const g = this.mesh;

        // Materials
        const jacketColor = 0x3f4e42; // Weathered dark olive jacket
        const pantsColor = 0x2b332b; // Dark canvas trousers
        const skinColor = 0xbd997e;
        const packColor = 0x6e5d48; // Rugged leather/canvas pack
        const bootColor = 0x1f1a17;

        const matJacket = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.8 });
        const matPants = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.9 });
        const matSkin = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.6 });
        const matPack = new THREE.MeshStandardMaterial({ color: packColor, roughness: 0.85 });
        const matBoot = new THREE.MeshStandardMaterial({ color: bootColor, roughness: 0.7 });

        // 1. Pelvis / Lower Body
        this.pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), matPants);
        this.pelvis.position.set(0, 0.82, -0.22);
        this.pelvis.castShadow = true;
        g.add(this.pelvis);

        // 2. Torso & Jacket
        this.torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.2), matJacket);
        this.torso.position.set(0, 0.24, 0.04);
        this.torso.castShadow = true;
        this.pelvis.add(this.torso);

        // 3. Backpack on Back
        this.backpack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.15), matPack);
        this.backpack.position.set(0, 0.02, -0.16);
        this.backpack.castShadow = true;
        this.torso.add(this.backpack);

        // Rolled Sleeping Mat atop Backpack
        const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 12), matPack);
        bedroll.rotation.z = Math.PI / 2;
        bedroll.position.set(0, 0.2, -0.16);
        this.torso.add(bedroll);

        // 4. Neck & Head with Explorer Cap
        this.head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.16), matSkin);
        this.head.position.set(0, 0.28, 0.02);
        this.head.castShadow = true;
        this.torso.add(this.head);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.22), matJacket);
        cap.position.set(0, 0.1, 0.02);
        this.head.add(cap);

        // 5. Left Leg
        this.leftThigh = new THREE.Group();
        this.leftThigh.position.set(-0.1, -0.06, 0);
        const lThighMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.1), matPants);
        lThighMesh.position.set(0, -0.14, 0);
        lThighMesh.castShadow = true;
        this.leftThigh.add(lThighMesh);

        this.leftShin = new THREE.Group();
        this.leftShin.position.set(0, -0.28, 0);
        const lShinMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.28, 0.09), matPants);
        lShinMesh.position.set(0, -0.14, 0);
        lShinMesh.castShadow = true;
        this.leftShin.add(lShinMesh);

        const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.18), matBoot);
        lBoot.position.set(0, -0.28, 0.04);
        lBoot.castShadow = true;
        this.leftShin.add(lBoot);
        this.leftThigh.add(this.leftShin);
        this.pelvis.add(this.leftThigh);

        // 6. Right Leg
        this.rightThigh = new THREE.Group();
        this.rightThigh.position.set(0.1, -0.06, 0);
        const rThighMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.1), matPants);
        rThighMesh.position.set(0, -0.14, 0);
        rThighMesh.castShadow = true;
        this.rightThigh.add(rThighMesh);

        this.rightShin = new THREE.Group();
        this.rightShin.position.set(0, -0.28, 0);
        const rShinMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.28, 0.09), matPants);
        rShinMesh.position.set(0, -0.14, 0);
        rShinMesh.castShadow = true;
        this.rightShin.add(rShinMesh);

        const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.18), matBoot);
        rBoot.position.set(0, -0.28, 0.04);
        rBoot.castShadow = true;
        this.rightShin.add(rBoot);
        this.rightThigh.add(this.rightShin);
        this.pelvis.add(this.rightThigh);

        // 7. Arms & Hands Gripping Handlebars
        this.leftArm = new THREE.Group();
        this.leftArm.position.set(-0.18, 0.16, 0);
        const lUpperArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.08), matJacket);
        lUpperArm.position.set(0, -0.12, 0.04);
        this.leftArm.add(lUpperArm);
        const lForearm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, 0.07), matJacket);
        lForearm.position.set(0, -0.26, 0.14);
        this.leftArm.add(lForearm);
        this.torso.add(this.leftArm);

        this.rightArm = new THREE.Group();
        this.rightArm.position.set(0.18, 0.16, 0);
        const rUpperArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.08), matJacket);
        rUpperArm.position.set(0, -0.12, 0.04);
        this.rightArm.add(rUpperArm);
        const rForearm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, 0.07), matJacket);
        rForearm.position.set(0, -0.26, 0.14);
        this.rightArm.add(rForearm);
        this.torso.add(this.rightArm);
    }

    mountBicycle(bicycle) {
        this.isRiding = true;
        this.velocity.set(0, 0, 0);
        this.mesh.parent?.remove(this.mesh);
        bicycle.mesh.add(this.mesh);
        this.mesh.position.set(0, 0, 0);
        this.mesh.rotation.set(0, 0, 0);
        this.pelvis.position.set(0, 0.82, -0.22);
        this.position.copy(bicycle.position);
        this.rotation = bicycle.rotation;
    }

    dismountBicycle(scene, bicycle) {
        this.isRiding = false;
        bicycle.mesh.remove(this.mesh);
        scene.add(this.mesh);
        // Step off to the left of the bicycle
        this.position.copy(bicycle.position).add(
            new this.THREE.Vector3(-0.7 * Math.cos(bicycle.rotation), 0, 0.7 * Math.sin(bicycle.rotation))
        );
        this.rotation = bicycle.rotation;
        this.velocity.set(0, 0, 0);
        this.mesh.position.copy(this.position);
        this.mesh.rotation.set(0, this.rotation, 0);
        this.pelvis.position.set(0, 0.82, 0);
    }

    update(dt, input, bicycle, worldHeightFn, currentSurface) {
        const v = this.vitals;
        const THREE = this.THREE;

        if (this.isRiding) {
            // ----- RIDING POSTURE -----
            const isSprinting = input.sprint && Math.abs(bicycle.speed) > 2;
            const targetLean = isSprinting ? 0.62 : 0.34;
            this.torso.rotation.x += (targetLean - this.torso.rotation.x) * Math.min(1, dt * 7);
            this.pelvis.position.y += ((isSprinting ? 0.92 : 0.82) - this.pelvis.position.y) * Math.min(1, dt * 7);
            this.pelvis.position.z += ((isSprinting ? -0.16 : -0.22) - this.pelvis.position.z) * Math.min(1, dt * 7);

            // Arms reach for the bars
            this.leftArm.rotation.x = 0.65 + bicycle.steerAngle * 0.3;
            this.rightArm.rotation.x = 0.65 - bicycle.steerAngle * 0.3;

            // Pedal stroke follows the crank
            const crankAngle = bicycle.crankGroup ? -bicycle.crankGroup.rotation.x : 0;
            this.leftThigh.rotation.x = Math.sin(crankAngle) * 0.5 + 0.4;
            this.leftShin.rotation.x = Math.max(0, -Math.sin(crankAngle) * 0.8);
            this.rightThigh.rotation.x = Math.sin(crankAngle + Math.PI) * 0.5 + 0.4;
            this.rightShin.rotation.x = Math.max(0, -Math.sin(crankAngle + Math.PI) * 0.8);

            // Stamina drain from pedalling
            if (input.forward) {
                const drainMultiplier = isSprinting ? 10.0 : 3.2;
                v.stamina = Math.max(0, v.stamina - drainMultiplier * dt);
            } else {
                v.stamina = Math.min(v.maxStamina, v.stamina + 7.5 * dt);
            }

            // Sync world coordinates with the bicycle
            this.position.copy(bicycle.position);
            this.rotation = bicycle.rotation;

        } else {
            // ----- ON-FOOT MOVEMENT (camera relative) -----
            const camYaw = this.game.renderer.cameraYaw;
            const fwd = input.forward ? 1 : 0;
            const back = input.backward ? 1 : 0;
            const left = input.left ? 1 : 0;
            const right = input.right ? 1 : 0;

            // Forward is where the camera looks, right is camera-right
            this._moveDir.set(
                Math.sin(camYaw) * (fwd - back) - Math.cos(camYaw) * (right - left),
                0,
                Math.cos(camYaw) * (fwd - back) + Math.sin(camYaw) * (right - left)
            );

            const moving = this._moveDir.lengthSq() > 0.001;
            const canSprint = input.sprint && v.stamina > 2;
            const desiredSpeed = moving ? (canSprint ? this.sprintSpeed : this.walkSpeed) : 0;

            if (moving) {
                this._moveDir.normalize();
                this._desiredVel.copy(this._moveDir).multiplyScalar(desiredSpeed);
            } else {
                this._desiredVel.set(0, 0, 0);
            }

            // Walk acceleration / deceleration
            this.velocity.lerp(this._desiredVel, 1 - Math.exp(-(moving ? 11 : 14) * dt));
            this.speed = this.velocity.length();

            // Smoothly face the movement direction
            if (this.speed > 0.15) {
                const targetRot = Math.atan2(this.velocity.x, this.velocity.z);
                let diff = targetRot - this.rotation;
                diff = Math.atan2(Math.sin(diff), Math.cos(diff));
                this.rotation += diff * Math.min(1, dt * 12);
            }

            // Integrate position with simple obstacle blocking
            const nextX = this.position.x + this.velocity.x * dt;
            const nextZ = this.position.z + this.velocity.z * dt;
            const worldGen = this.game.worldGen;
            if (!worldGen.isBlocked(nextX, nextZ, 0.35)) {
                this.position.x = nextX;
                this.position.z = nextZ;
            } else {
                if (!worldGen.isBlocked(nextX, this.position.z, 0.35)) {
                    this.position.x = nextX;
                } else {
                    this.velocity.x *= 0.2;
                }
                if (!worldGen.isBlocked(this.position.x, nextZ, 0.35)) {
                    this.position.z = nextZ;
                } else {
                    this.velocity.z *= 0.2;
                }
            }

            // Stay inside the world
            this.position.x = THREE.MathUtils.clamp(this.position.x, -246, 246);
            this.position.z = THREE.MathUtils.clamp(this.position.z, -246, 246);
            this.position.y = worldHeightFn(this.position.x, this.position.z);

            // Walk cycle & body bob
            this.walkCycle += dt * this.speed * 2.6;
            const stride = Math.min(1, this.speed / this.walkSpeed);
            this.leftThigh.rotation.x = Math.sin(this.walkCycle) * 0.65 * stride;
            this.rightThigh.rotation.x = -Math.sin(this.walkCycle) * 0.65 * stride;
            this.leftArm.rotation.x = -Math.sin(this.walkCycle) * 0.5 * stride;
            this.rightArm.rotation.x = Math.sin(this.walkCycle) * 0.5 * stride;
            this.torso.rotation.x += ((this.speed > this.walkSpeed + 0.5 ? 0.2 : 0.04) - this.torso.rotation.x) * Math.min(1, dt * 6);

            this.footBob = Math.abs(Math.sin(this.walkCycle)) * 0.05 * stride;
            this.mesh.position.copy(this.position);
            this.mesh.position.y += this.footBob;
            this.mesh.rotation.set(0, this.rotation, 0);

            if (canSprint && moving) {
                v.stamina = Math.max(0, v.stamina - 9.0 * dt);
            } else {
                v.stamina = Math.min(v.maxStamina, v.stamina + 10.0 * dt);
            }
        }

        // Natural metabolic drain
        v.hunger = Math.max(0, v.hunger - 0.08 * dt);
        v.thirst = Math.max(0, v.thirst - 0.14 * dt);
        v.fatigue = Math.min(100, v.fatigue + 0.04 * dt);

        if (v.hunger <= 0 || v.thirst <= 0) {
            v.health = Math.max(0, v.health - 1.5 * dt);
        }
    }
}

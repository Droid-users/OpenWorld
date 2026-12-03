// Input Manager - Keyboard, Mouse Look, Pointer Lock & Focus Safety
export class InputManager {
    constructor() {
        this.keys = {};
        this.mouseDelta = { x: 0, y: 0 };
        this.isPointerLocked = false;
        this.isMouseDown = false;
        this.lastMouse = { x: 0, y: 0 };
        this.callbacks = {};
        this.lookSensitivity = 1.0;

        this.actionMap = {
            'KeyE': 'interact',
            'KeyF': 'mountToggle',
            'KeyL': 'lightToggle',
            'KeyB': 'bell',
            'KeyJ': 'hop',
            'KeyM': 'mapToggle',
            'KeyI': 'inventoryToggle',
            'KeyQ': 'journalToggle',
            'Escape': 'pauseToggle',
            'KeyP': 'pauseToggle'
        };
        this.gearMap = {
            'Digit1': 1, 'Digit2': 2, 'Digit3': 3, 'Digit4': 4, 'Digit5': 5
        };

        this.setupKeyboard();
        this.setupMouse();
    }

    on(event, cb) {
        if (!this.callbacks[event]) this.callbacks[event] = [];
        this.callbacks[event].push(cb);
    }

    emit(event, payload) {
        if (this.callbacks[event]) {
            this.callbacks[event].forEach(cb => cb(payload));
        }
    }

    setupKeyboard() {
        const tracked = new Set([
            'KeyW', 'KeyA', 'KeyS', 'KeyD',
            'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
            'ShiftLeft', 'ShiftRight', 'Space'
        ]);

        window.addEventListener('keydown', (e) => {
            const isEditable = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable);
            if (isEditable) return;

            this.keys[e.code] = true;
            this.keys[e.key.toLowerCase()] = true;

            // Stop page scrolling from the in-game keys
            if (tracked.has(e.code)) e.preventDefault();

            if (e.repeat) return; // hold keys should not spam actions

            if (this.actionMap[e.code]) {
                this.emit(this.actionMap[e.code]);
            } else if (this.gearMap[e.code]) {
                this.emit('gearChange', this.gearMap[e.code]);
            }
        }, { passive: false });

        window.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;
            this.keys[e.key.toLowerCase()] = false;
        });

        // Never leave a key stuck down when focus leaves the page
        const releaseAll = () => {
            this.keys = {};
            this.isMouseDown = false;
        };
        window.addEventListener('blur', releaseAll);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) releaseAll();
        });
    }

    setupMouse() {
        document.addEventListener('pointerlockchange', () => {
            this.isPointerLocked = document.pointerLockElement !== null;
        });
        document.addEventListener('pointerlockerror', () => {
            this.isPointerLocked = false;
        });

        window.addEventListener('mousemove', (e) => {
            if (this.isPointerLocked) {
                this.mouseDelta.x += e.movementX * this.lookSensitivity;
                this.mouseDelta.y += e.movementY * this.lookSensitivity;
            } else if (this.isMouseDown) {
                this.mouseDelta.x += (e.clientX - this.lastMouse.x) * this.lookSensitivity;
                this.mouseDelta.y += (e.clientY - this.lastMouse.y) * this.lookSensitivity;
                this.lastMouse.x = e.clientX;
                this.lastMouse.y = e.clientY;
            }
        });

        window.addEventListener('mousedown', (e) => {
            if (e.target.tagName === 'CANVAS') {
                this.isMouseDown = true;
                this.lastMouse.x = e.clientX;
                this.lastMouse.y = e.clientY;
            }
        });

        window.addEventListener('mouseup', () => {
            this.isMouseDown = false;
        });
    }

    requestPointerLock(element) {
        if (!element || this.isPointerLocked || !element.requestPointerLock) return;
        try {
            const result = element.requestPointerLock();
            if (result && typeof result.catch === 'function') {
                result.catch(() => {});
            }
        } catch (err) {
            // Browser may refuse during cooldown — user can click the canvas to retry
        }
    }

    exitPointerLock() {
        if (document.pointerLockElement && document.exitPointerLock) {
            document.exitPointerLock();
        }
    }

    isDown(...codes) {
        return codes.some(code => !!this.keys[code] || !!this.keys[code.toLowerCase()]);
    }

    get forward() {
        return this.isDown('KeyW', 'ArrowUp', 'w');
    }

    get backward() {
        return this.isDown('KeyS', 'ArrowDown', 's');
    }

    get left() {
        return this.isDown('KeyA', 'ArrowLeft', 'a');
    }

    get right() {
        return this.isDown('KeyD', 'ArrowRight', 'd');
    }

    get sprint() {
        return this.isDown('ShiftLeft', 'ShiftRight', 'shift');
    }

    get brake() {
        return this.isDown('Space', ' ');
    }

    consumeMouseDelta() {
        const delta = { x: this.mouseDelta.x, y: this.mouseDelta.y };
        this.mouseDelta.x = 0;
        this.mouseDelta.y = 0;
        return delta;
    }
}

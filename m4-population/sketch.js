/* ============================================================
   M4 族群 —— 輪迴水靈：一群個體＋關係
   承接 M2／M3「泡泡裡的生物」設定，這裡拿掉複雜的自訂 shader 與器官，
   換成一次養一整群（boids flocking），重點放在「個體之間的關係」：

   1. 群聚關係：標準 separation / alignment / cohesion 三力，
      靠近的同類會互相靠攏、同步擺動方向，但不會撞在一起。
   2. 情感同步：靠得夠近的兩隻，泡泡裡小心臟的心跳頻率會慢慢對齊
      （呼應「輪迴」設定——牠們其實是同一個靈魂的不同世）。
   3. 共同天敵：召喚天敵後，天敵靠近的個體會把「害怕」訊號傳給鄰居，
      恐慌像漣漪一樣在群體裡擴散，大家一起逃，離開夠久後才慢慢平靜。
   ============================================================ */

(function () {
    const canvas = document.getElementById('c');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x15123a);
    scene.fog = new THREE.FogExp2(0x2a2462, 0.0085);

    const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
    camera.position.set(0, 30, 95);

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 20;
    controls.maxDistance = 220;
    controls.target.set(0, 10, 0);

    scene.add(new THREE.HemisphereLight(0xffc6e0, 0x241f52, 0.75));
    const key = new THREE.DirectionalLight(0xffe4f0, 0.65);
    key.position.set(20, 60, 30);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc8ff, 0.4);
    rim.position.set(-30, 20, -40);
    scene.add(rim);

    // 簡單海床，純粹給視覺一個「下面」的參照
    const floor = new THREE.Mesh(
        new THREE.CircleGeometry(220, 48),
        new THREE.MeshStandardMaterial({ color: 0x3a3270, roughness: 0.95, metalness: 0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -60;
    scene.add(floor);

    // ---------- 共用幾何 ----------
    const bubbleGeo = new THREE.SphereGeometry(1, 20, 16);
    const bodyGeo = new THREE.SphereGeometry(1, 16, 12);
    const eyeGeo = new THREE.SphereGeometry(1, 10, 8);
    const heartGeo = new THREE.SphereGeometry(1, 10, 8);

    const THEMES = [0xff6f91, 0xffc857, 0x7bdff2, 0xb28dff, 0xff9770, 0x8ee3c8];

    function makeIndividual(colorHex) {
        const g = new THREE.Group();

        const bubbleMat = new THREE.MeshPhysicalMaterial({
            color: 0xffffff, transparent: true, opacity: 0.22,
            roughness: 0.05, metalness: 0, transmission: 0.55, thickness: 0.6,
            clearcoat: 1, clearcoatRoughness: 0.1, side: THREE.DoubleSide, depthWrite: false
        });
        const bubble = new THREE.Mesh(bubbleGeo, bubbleMat);
        bubble.scale.setScalar(3.2);
        g.add(bubble);

        const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.05 });
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.scale.set(1.0, 1.25, 1.0);
        body.position.y = -0.3;
        g.add(body);

        const eyeMat = new THREE.MeshStandardMaterial({ color: 0xfaf6ff, roughness: 0.4 });
        const pupilMat = new THREE.MeshStandardMaterial({ color: 0x241a2e, roughness: 0.3 });
        const eyes = [];
        for (const side of [-1, 1]) {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.scale.setScalar(0.46);
            eye.position.set(side * 0.42, 0.55, 0.78);
            const pupil = new THREE.Mesh(eyeGeo, pupilMat);
            pupil.scale.setScalar(0.22);
            pupil.position.set(side * 0.42, 0.5, 1.05);
            g.add(eye, pupil);
            eyes.push(eye);
        }

        const heartMat = new THREE.MeshBasicMaterial({ color: 0xffb0d6, transparent: true, opacity: 0.85 });
        const heart = new THREE.Mesh(heartGeo, heartMat);
        heart.scale.setScalar(0.3);
        heart.position.set(0, 0, 0.3);
        body.add(heart);

        scene.add(g);
        return { group: g, body, bubble, heart, heartMat, eyes };
    }

    // ---------- Boid 群體 ----------
    const N = 16;
    const BOUND = 55;
    const boids = [];

    for (let i = 0; i < N; i++) {
        const theme = THEMES[i % THEMES.length];
        const vis = makeIndividual(theme);
        const pos = new THREE.Vector3((Math.random() - 0.5) * BOUND, 10 + Math.random() * 30, (Math.random() - 0.5) * BOUND);
        const vel = new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5) * 0.3, (Math.random() - 0.5)).normalize().multiplyScalar(4);
        vis.group.position.copy(pos);
        boids.push({
            vis, pos, vel,
            heartPhase: Math.random() * Math.PI * 2,
            heartFreq: 1.4 + Math.random() * 0.6,
            fear: 0,
            blinkT: Math.random() * 4
        });
    }

    // ---------- 天敵 ----------
    let predator = null;
    function spawnPredator() {
        if (predator) return;
        const mat = new THREE.MeshStandardMaterial({ color: 0x2a1030, roughness: 0.6, emissive: 0x3a0018, emissiveIntensity: 0.4 });
        const mesh = new THREE.Mesh(new THREE.ConeGeometry(3.2, 10, 10), mat);
        mesh.rotation.x = Math.PI / 2;
        const pos = new THREE.Vector3((Math.random() - 0.5) * 20, 20 + Math.random() * 10, -70);
        mesh.position.copy(pos);
        scene.add(mesh);
        predator = { mesh, pos, life: 16 };
    }

    // ---------- HUD ----------
    const hud = document.getElementById('hud');
    const countEl = document.getElementById('count');
    const fearEl = document.getElementById('fearState');
    document.getElementById('btnPredator').addEventListener('click', spawnPredator);
    document.getElementById('btnAdd').addEventListener('click', () => {
        const theme = THEMES[Math.floor(Math.random() * THEMES.length)];
        const vis = makeIndividual(theme);
        const pos = new THREE.Vector3((Math.random() - 0.5) * BOUND, 10 + Math.random() * 30, (Math.random() - 0.5) * BOUND);
        const vel = new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5) * 0.3, (Math.random() - 0.5)).normalize().multiplyScalar(4);
        vis.group.position.copy(pos);
        boids.push({ vis, pos, vel, heartPhase: Math.random() * Math.PI * 2, heartFreq: 1.4 + Math.random() * 0.6, fear: 0, blinkT: Math.random() * 4 });
    });
    document.getElementById('toggleHud').addEventListener('click', () => {
        hud.classList.toggle('is-collapsed');
    });

    // ---------- 主迴圈 ----------
    const clock = new THREE.Clock();
    const tmp = new THREE.Vector3();

    function step(dt) {
        const time = clock.elapsedTime;

        // 天敵移動：緩緩繞圈、慢慢接近群體中心
        if (predator) {
            predator.life -= dt;
            const center = new THREE.Vector3();
            boids.forEach(b => center.add(b.pos));
            center.divideScalar(boids.length || 1);
            tmp.copy(center).sub(predator.pos).normalize().multiplyScalar(6);
            predator.pos.addScaledVector(tmp, dt);
            predator.pos.y += Math.sin(time * 0.6) * dt * 2;
            predator.mesh.position.copy(predator.pos);
            predator.mesh.lookAt(center);
            if (predator.life <= 0) {
                scene.remove(predator.mesh);
                predator = null;
            }
        }

        // boids 更新：separation + alignment + cohesion + 邊界 + 恐慌傳播 + 天敵迴避
        let totalFear = 0;
        for (const b of boids) {
            const sep = new THREE.Vector3(), ali = new THREE.Vector3(), coh = new THREE.Vector3();
            let nSep = 0, nAli = 0, nearestFearNeighborDist = Infinity, neighborFear = 0;

            for (const o of boids) {
                if (o === b) continue;
                const d = b.pos.distanceTo(o.pos);
                if (d < 6) { tmp.copy(b.pos).sub(o.pos).normalize().multiplyScalar((6 - d) / 6); sep.add(tmp); nSep++; }
                if (d < 20) { ali.add(o.vel); coh.add(o.pos); nAli++; }
                // 情感同步：靠得夠近的兩隻，慢慢對齊心跳頻率與相位
                if (d < 9) {
                    b.heartFreq += (o.heartFreq - b.heartFreq) * 0.01;
                    let diff = o.heartPhase - b.heartPhase;
                    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
                    b.heartPhase += diff * 0.01;
                }
                // 恐慌像漣漪一樣擴散給鄰居
                if (d < 14 && o.fear > neighborFear) neighborFear = o.fear;
            }
            if (nSep > 0) sep.divideScalar(nSep);
            if (nAli > 0) { ali.divideScalar(nAli).normalize(); coh.divideScalar(nAli).sub(b.pos).normalize(); }

            const accel = new THREE.Vector3();
            accel.addScaledVector(sep, 3.2);
            accel.addScaledVector(ali, 1.0);
            accel.addScaledVector(coh, 0.9);

            // 天敵迴避 + 害怕值
            if (predator) {
                const dp = b.pos.distanceTo(predator.pos);
                if (dp < 26) {
                    b.fear = Math.min(1, b.fear + (1 - dp / 26) * dt * 2.2);
                    tmp.copy(b.pos).sub(predator.pos).normalize().multiplyScalar((26 - dp) / 26 * 8);
                    accel.add(tmp);
                }
            }
            // 恐慌傳染：鄰居比自己更怕，就跟著怕一點
            b.fear = Math.max(b.fear, neighborFear * 0.92);
            b.fear = Math.max(0, b.fear - dt * 0.15);
            totalFear += b.fear;

            // 邊界：軟性拉回中心
            const distFromCenter = b.pos.length();
            if (distFromCenter > BOUND) accel.addScaledVector(b.pos, -0.02);
            if (b.pos.y < 2) accel.y += 0.5;
            if (b.pos.y > 55) accel.y -= 0.5;

            // 輕微亂走，維持「活的」感覺
            accel.x += Math.sin(time * 0.7 + b.heartPhase) * 0.3;
            accel.z += Math.cos(time * 0.5 + b.heartPhase) * 0.3;

            b.vel.addScaledVector(accel, dt);
            const speed = b.vel.length();
            const maxSpeed = 5 + b.fear * 7;
            if (speed > maxSpeed) b.vel.multiplyScalar(maxSpeed / speed);
            if (speed < 2) b.vel.multiplyScalar(2 / Math.max(speed, 0.001));
            b.pos.addScaledVector(b.vel, dt);

            // 視覺同步
            b.vis.group.position.copy(b.pos);
            if (b.vel.lengthSq() > 0.001) {
                const look = b.pos.clone().add(b.vel);
                b.vis.group.lookAt(look);
            }
            b.heartPhase += dt * b.heartFreq;
            const beat = 0.3 + 0.18 * Math.max(0, Math.sin(b.heartPhase));
            b.vis.heart.scale.setScalar(beat);
            b.vis.heartMat.color.setHex(b.fear > 0.35 ? 0xff3b3b : 0xffb0d6);
            b.vis.body.scale.y = 1.25 + Math.sin(time * 2 + b.heartPhase) * 0.03;

            // 眨眼
            b.blinkT -= dt;
            if (b.blinkT <= 0) {
                b.blinkT = 2.5 + Math.random() * 3;
                b.vis.eyes.forEach(e => {
                    e.scale.y = 0.05;
                    setTimeout(() => { e.scale.y = 0.46; }, 110);
                });
            }
        }

        countEl.textContent = boids.length;
        const avgFear = totalFear / (boids.length || 1);
        fearEl.textContent = avgFear > 0.5 ? '恐慌逃散 Panicking' : avgFear > 0.15 ? '警戒 Alert' : '平靜 Calm';
    }

    function animate() {
        requestAnimationFrame(animate);
        const dt = Math.min(clock.getDelta(), 0.1);
        step(dt);
        controls.update();
        renderer.render(scene, camera);
    }
    animate();

    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // 暴露給測試腳本使用
    window.__m4 = { boids, spawnPredator, scene };
})();

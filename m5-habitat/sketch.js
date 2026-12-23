/* ============================================================
   M5 棲地 —— 輪迴水靈：棲地與互動（ml5 感測）
   延續 M4 的簡化個體，放進一個固定的棲地（海床＋珊瑚），
   並用 ml5.js 的 bodyPose（webcam 鏡頭 + MoveNet 模型）偵測
   「有沒有人站在鏡頭前」，把偵測到的人體位置換算成棲地裡的
   一個「訪客光點」，水靈會好奇地游過去看，沒人的時候就自己悠游。

   沒有授權鏡頭、或瀏覽器不支援鏡頭時，會自動退回「滑鼠模式」：
   滑鼠在畫面上的位置代替訪客位置，行為邏輯完全相同，
   方便在沒有鏡頭的環境（或評分時）也能看到互動效果。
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
    scene.background = new THREE.Color(0x171340);
    scene.fog = new THREE.FogExp2(0x2c2566, 0.012);

    const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
    camera.position.set(0, 18, 55);

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 15;
    controls.maxDistance = 140;
    controls.target.set(0, 6, 0);

    scene.add(new THREE.HemisphereLight(0xffc6e0, 0x241f52, 0.8));
    const key = new THREE.DirectionalLight(0xffe4f0, 0.65);
    key.position.set(16, 40, 24);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc8ff, 0.4);
    rim.position.set(-24, 16, -30);
    scene.add(rim);

    // ---------- 棲地：海床＋簡單珊瑚 ----------
    const floor = new THREE.Mesh(
        new THREE.CircleGeometry(60, 48),
        new THREE.MeshStandardMaterial({ color: 0x433a7c, roughness: 0.95 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -8;
    scene.add(floor);

    const coralColors = [0xff6f91, 0xffc857, 0x7bdff2, 0xb28dff];
    for (let i = 0; i < 10; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: coralColors[i % coralColors.length], roughness: 0.5 });
        const h = 2 + Math.random() * 4;
        const coral = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.5, h, 8), mat);
        const ang = (i / 10) * Math.PI * 2;
        const r = 20 + Math.random() * 20;
        coral.position.set(Math.cos(ang) * r, -8 + h / 2, Math.sin(ang) * r);
        coral.rotation.z = (Math.random() - 0.5) * 0.3;
        scene.add(coral);
    }

    // 「訪客光點」：代表鏡頭前的人（或滑鼠）在棲地裡的位置
    const visitorLight = new THREE.PointLight(0xfff3d6, 0, 40, 2);
    scene.add(visitorLight);
    const visitorMarker = new THREE.Mesh(
        new THREE.SphereGeometry(1, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0 })
    );
    scene.add(visitorMarker);

    // ---------- 個體（沿用 M4 的簡化版） ----------
    const bubbleGeo = new THREE.SphereGeometry(1, 20, 16);
    const bodyGeo = new THREE.SphereGeometry(1, 16, 12);
    const eyeGeo = new THREE.SphereGeometry(1, 10, 8);
    const THEMES = [0xff6f91, 0xffc857, 0x7bdff2, 0xb28dff, 0xff9770];

    function makeIndividual(colorHex) {
        const g = new THREE.Group();
        const bubbleMat = new THREE.MeshPhysicalMaterial({
            color: 0xffffff, transparent: true, opacity: 0.22, roughness: 0.05,
            transmission: 0.55, thickness: 0.6, clearcoat: 1, clearcoatRoughness: 0.1,
            side: THREE.DoubleSide, depthWrite: false
        });
        const bubble = new THREE.Mesh(bubbleGeo, bubbleMat);
        bubble.scale.setScalar(2.6);
        g.add(bubble);
        const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35 });
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.scale.set(0.85, 1.05, 0.85);
        g.add(body);
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0xfaf6ff });
        const pupilMat = new THREE.MeshStandardMaterial({ color: 0x241a2e });
        for (const side of [-1, 1]) {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.scale.setScalar(0.38);
            eye.position.set(side * 0.34, 0.45, 0.66);
            const pupil = new THREE.Mesh(eyeGeo, pupilMat);
            pupil.scale.setScalar(0.18);
            pupil.position.set(side * 0.34, 0.42, 0.88);
            g.add(eye, pupil);
        }
        scene.add(g);
        return { group: g, body };
    }

    const residents = [];
    for (let i = 0; i < 7; i++) {
        const vis = makeIndividual(THEMES[i % THEMES.length]);
        const ang = Math.random() * Math.PI * 2;
        const r = 8 + Math.random() * 14;
        const pos = new THREE.Vector3(Math.cos(ang) * r, 2 + Math.random() * 12, Math.sin(ang) * r);
        vis.group.position.copy(pos);
        residents.push({
            vis, pos,
            home: pos.clone(),
            wanderPhase: Math.random() * Math.PI * 2,
            curiosity: 0
        });
    }

    // ---------- 訪客訊號：ml5 bodyPose（鏡頭）或滑鼠（備援） ----------
    const visitor = {
        present: false,     // 目前是否偵測到訪客
        target: new THREE.Vector3(0, 6, 0),
        mode: 'none'         // 'camera' | 'mouse' | 'none'
    };

    const statusEl = document.getElementById('visitorStatus');
    const modeEl = document.getElementById('visitorMode');

    function setVisitorFromNormalized(nx, ny) {
        // nx, ny ∈ [0,1]，左上為原點；換算成棲地座標（一個以原點為中心的圓盤範圍）
        const x = (nx - 0.5) * 2 * 26;
        const y = 2 + (1 - ny) * 14;
        visitor.target.set(x, y, (ny - 0.5) * 2 * 20);
    }

    // --- 滑鼠備援：沒有鏡頭權限、或 ml5 載入失敗時使用 ---
    let usingCamera = false;
    window.addEventListener('mousemove', (e) => {
        if (usingCamera) return;
        visitor.mode = 'mouse';
        visitor.present = true;
        setVisitorFromNormalized(e.clientX / window.innerWidth, e.clientY / window.innerHeight);
    });
    window.addEventListener('mouseleave', () => { if (!usingCamera) visitor.present = false; });

    // --- 鏡頭 + ml5 bodyPose：偵測到有人就用人體位置取代滑鼠 ---
    async function startCamera() {
        try {
            const video = document.createElement('video');
            video.autoplay = true; video.playsInline = true; video.muted = true;
            video.width = 320; video.height = 240;
            document.getElementById('camPreviewWrap').appendChild(video);
            const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
            video.srcObject = stream;
            await video.play();

            if (typeof ml5 === 'undefined') throw new Error('ml5 未載入');
            const bodyPose = ml5.bodyPose('MoveNet', { flipped: true }, () => {
                bodyPose.detectStart(video, (results) => {
                    if (results && results.length > 0 && results[0].confidence > 0.25) {
                        const kp = results[0].nose || results[0].keypoints?.[0];
                        if (kp) {
                            usingCamera = true;
                            visitor.mode = 'camera';
                            visitor.present = true;
                            setVisitorFromNormalized(kp.x / video.width, kp.y / video.height);
                        }
                    } else {
                        if (usingCamera) visitor.present = false;
                    }
                });
            });
            statusEl.textContent = '鏡頭啟用中，站到鏡頭前試試看';
        } catch (err) {
            console.warn('無法啟用鏡頭／ml5，退回滑鼠模式：', err);
            statusEl.textContent = '沒有鏡頭權限，改用滑鼠位置代替訪客（移動滑鼠試試看）';
            visitor.mode = 'mouse';
        }
    }
    document.getElementById('btnCamera').addEventListener('click', startCamera);

    // ---------- 主迴圈 ----------
    const clock = new THREE.Clock();
    function step(dt) {
        const time = clock.elapsedTime;

        visitorLight.position.copy(visitor.target);
        visitorMarker.position.copy(visitor.target);
        const show = visitor.present ? 1 : 0;
        visitorLight.intensity += (show * 1.6 - visitorLight.intensity) * Math.min(1, dt * 4);
        visitorMarker.material.opacity += (show * 0.6 - visitorMarker.material.opacity) * Math.min(1, dt * 4);

        for (const r of residents) {
            r.wanderPhase += dt * 0.6;
            let targetPos;
            if (visitor.present) {
                r.curiosity = Math.min(1, r.curiosity + dt * 0.8);
                const toVisitor = visitor.target.distanceTo(r.pos);
                const approach = r.home.clone().lerp(visitor.target, 0.7 * r.curiosity);
                targetPos = approach;
            } else {
                r.curiosity = Math.max(0, r.curiosity - dt * 0.4);
                targetPos = r.home.clone().add(new THREE.Vector3(
                    Math.sin(time * 0.3 + r.wanderPhase) * 4,
                    Math.sin(time * 0.5 + r.wanderPhase * 1.3) * 2,
                    Math.cos(time * 0.4 + r.wanderPhase) * 4
                ));
            }
            r.pos.lerp(targetPos, Math.min(1, dt * (0.6 + r.curiosity * 1.2)));
            r.vis.group.position.copy(r.pos);
            r.vis.body.scale.y = 1.05 + Math.sin(time * 2.2 + r.wanderPhase) * 0.04;
        }

        statusEl && (statusEl.dataset.present = visitor.present ? '1' : '0');
        modeEl.textContent = visitor.mode === 'camera' ? '鏡頭 Camera' : visitor.mode === 'mouse' ? '滑鼠 Mouse (備援)' : '尚未啟用';
        document.getElementById('presenceState').textContent = visitor.present ? '偵測到訪客 Visitor present' : '目前沒有人 No visitor';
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

    // 暴露給測試腳本／手動除錯使用
    window.__m5 = { residents, visitor, setVisitorFromNormalized };
})();

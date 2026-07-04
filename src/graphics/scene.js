import * as THREE from 'three';
import { audioSynth } from '../audio/synth.js';

export class GameScene {
  constructor(canvasId, onCardHover, onCardInteract) {
    this.canvas = document.getElementById(canvasId);
    this.onCardHover = onCardHover;
    this.onCardInteract = onCardInteract;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    
    // Custom VHS Shader Post-processing setup
    this.vhsScene = null;
    this.vhsCamera = null;
    this.vhsTarget = null;
    this.vhsMaterial = null;
    this.inspectMesh = null;

    // Movement & Controls (Speed boosted to 5.6 for better response)
    this.keys = { 
      w: false, a: false, s: false, d: false,
      arrowup: false, arrowdown: false, arrowleft: false, arrowright: false
    };
    this.moveSpeed = 5.6; 
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.isLocked = false;

    // 1st-Person Hand & Sway variables
    this.handGroup = null;
    this.lastYaw = 0;
    this.lastPitch = 0;
    this.handBobTimer = 0;

    // Jumpscare Ghost elements
    this.ghostGroup = null;
    this.jumpscareActive = false;
    this.jumpscareTime = 0;
    this.jumpscareTriggeredOnce = false;

    // Lighting elements
    this.flashlight = null;
    this.ambientLight = null;
    this.loungeLights = [];
    this.flashlightOn = true;

    // Game Elements
    this.cards = [];
    this.chairs = [];
    
    // AR Mode management
    this.arModeActive = false;
    this.terrainMeshes = []; // Reference of 가상 cafe environmental meshes to toggle off in AR

    this.wetParticleSystem = null;
    this.isWetShaderActive = false;

    // Global Stress Level tracking (Linked to PIP emotion sensor 0 - 100%)
    this.stressLevel = 0;

    this.clock = new THREE.Clock();

    this.init();
    this.buildMap();
    this.createFirstPersonHand();
    this.createJumpscareGhost();
    this.createSpatialHUD(); 
    this.setupVRControllers(); 
    this.setupControls();
    this.setupGyroControls();
    this.animate();
  }

  init() {
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x030805, 0.025);

    this.camera = new THREE.PerspectiveCamera(65, width / height, 0.1, 100);
    this.camera.position.set(0, 1.6, 0);

    // Renderer initialized with alpha transparency enabled for AR backing video overlay
    this.renderer = new THREE.WebGLRenderer({ 
      canvas: this.canvas, 
      antialias: true, 
      alpha: true,
      preserveDrawingBuffer: true 
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.xr.enabled = true; // Unlock HMD Meta Quest VR capabilities

    this.vhsTarget = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat
    });

    this.vhsScene = new THREE.Scene();
    this.vhsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.vhsMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.vhsTarget.texture },
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(width, height) },
        uGlitchIntensity: { value: 0.0 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform vec2 uResolution;
        uniform float uGlitchIntensity;
        varying vec2 vUv;

        float rand(vec2 co) {
          return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
        }

        void main() {
          vec2 uv = vUv;

          float glitch = sin(uv.y * 10.0 + uTime * 5.0) * 0.001 * uGlitchIntensity;
          glitch += (rand(vec2(uTime, uv.y)) - 0.5) * 0.005 * uGlitchIntensity;
          
          float shift = 0.003 + sin(uTime * 2.0) * 0.001 + (uGlitchIntensity * 0.01);
          float r = texture2D(tDiffuse, vec2(uv.x - shift + glitch, uv.y)).r;
          float g = texture2D(tDiffuse, vec2(uv.x + glitch, uv.y)).g;
          float b = texture2D(tDiffuse, vec2(uv.x + shift + glitch, uv.y)).b;

          vec3 color = vec3(r, g, b);

          float scanline = sin(uv.y * uResolution.y * 1.5) * 0.08;
          color -= scanline;

          float noise = (rand(uv + uTime) - 0.5) * 0.06;
          color += noise;

          // Standard vignette bypassed slightly in AR to prevent masking real-world cam feed
          float dist = distance(uv, vec2(0.5, 0.5));
          color *= mix(smoothstep(0.9, 0.35, dist), 1.0, 0.15);

          color = mix(color, vec3(color.r * 1.1, color.g * 0.95, color.b * 0.8), 0.3);

          gl_FragColor = vec4(color, 1.0);
        }
      `
    });

    const vhsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.vhsMaterial);
    this.vhsScene.add(vhsQuad);

    this.ambientLight = new THREE.AmbientLight(0x0a100b, 0.55);
    this.scene.add(this.ambientLight);

    window.addEventListener('resize', this.onWindowResize.bind(this));
  }

  onWindowResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.vhsTarget.setSize(width, height);
    this.vhsMaterial.uniforms.uResolution.value.set(width, height);
  }

  // --- MODELING 1ST-PERSON LEFT-HAND INTERACTIVE FLASHLIGHT ---
  createFirstPersonHand() {
    this.handGroup = new THREE.Group();
    this.handGroup.position.set(-0.35, -0.38, -0.55);
    
    const armGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.65, 6);
    const armMat = new THREE.MeshStandardMaterial({
      color: 0x37474f, 
      roughness: 0.95
    });
    const armMesh = new THREE.Mesh(armGeo, armMat);
    armMesh.rotation.x = Math.PI / 2.2;
    armMesh.position.set(-0.05, -0.1, 0.15);
    armMesh.castShadow = true;
    this.handGroup.add(armMesh);

    const gloveGeo = new THREE.BoxGeometry(0.12, 0.13, 0.13);
    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a1a, 
      roughness: 0.7,
      metalness: 0.1
    });
    const gloveMesh = new THREE.Mesh(gloveGeo, gloveMat);
    gloveMesh.position.set(-0.03, -0.02, -0.15);
    gloveMesh.castShadow = true;
    this.handGroup.add(gloveMesh);

    const flashGroup = new THREE.Group();
    const bodyGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8);
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x121415,
      roughness: 0.4,
      metalness: 0.8
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, metalMat);
    bodyMesh.rotation.x = Math.PI / 2;
    bodyMesh.castShadow = true;
    flashGroup.add(bodyMesh);

    const headGeo = new THREE.CylinderGeometry(0.045, 0.03, 0.08, 8);
    const headMesh = new THREE.Mesh(headGeo, metalMat);
    headMesh.rotation.x = Math.PI / 2;
    headMesh.position.z = -0.2; 
    headMesh.castShadow = true;
    flashGroup.add(headMesh);

    const buttonGeo = new THREE.BoxGeometry(0.012, 0.015, 0.025);
    const buttonMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
    const buttonMesh = new THREE.Mesh(buttonGeo, buttonMat);
    buttonMesh.position.set(0, 0.035, -0.05);
    flashGroup.add(buttonMesh);

    const coneGeo = new THREE.CylinderGeometry(0.045, 2.8, 14.0, 16, 1, true);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const volumetricCone = new THREE.Mesh(coneGeo, coneMat);
    volumetricCone.rotation.x = Math.PI / 2;
    volumetricCone.position.set(0, 0, -7.1); 
    flashGroup.add(volumetricCone);
    this.volumetricCone = volumetricCone;

    flashGroup.position.set(-0.01, 0.03, -0.22);
    this.handGroup.add(flashGroup);

    this.flashlight = new THREE.SpotLight(0xffffff, 4.5, 22, Math.PI / 7, 0.5, 1.2);
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.width = 1024;
    this.flashlight.shadow.mapSize.height = 1024;
    this.flashlight.shadow.bias = -0.0015;
    
    this.flashlight.position.set(0, 0, -0.24); 
    this.flashlight.target.position.set(0, 0, -10); 
    
    flashGroup.add(this.flashlight);
    flashGroup.add(this.flashlight.target);

    this.camera.add(this.handGroup);
    this.scene.add(this.camera); 
  }

  // --- MODELING 3D GHASTLY JUMPSCARE GHOST FACE ---
  createJumpscareGhost() {
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.position.set(0, 0, -0.45);
    this.ghostGroup.visible = false;

    const skullGeo = new THREE.DodecahedronGeometry(0.18, 0);
    const skullMat = new THREE.MeshBasicMaterial({
      color: 0xe0e0e0,
      wireframe: false
    });
    const skullMesh = new THREE.Mesh(skullGeo, skullMat);
    this.ghostGroup.add(skullMesh);

    const eyeGeo = new THREE.SphereGeometry(0.022, 5, 5);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.065, 0.045, 0.14);
    
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.065, 0.045, 0.14);

    this.ghostGroup.add(leftEye, rightEye);

    const mouthGeo = new THREE.BoxGeometry(0.12, 0.04, 0.03);
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x070000 });
    const mouthMesh = new THREE.Mesh(mouthGeo, mouthMat);
    mouthMesh.position.set(0, -0.06, 0.14);
    this.ghostGroup.add(mouthMesh);

    const hairMat = new THREE.MeshBasicMaterial({ color: 0x0f0c0b });
    for (let i = 0; i < 6; i++) {
      const lock = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.02), hairMat);
      lock.position.set(
        -0.12 + Math.random() * 0.24,
        0.1,
        -0.05 + Math.random() * 0.1
      );
      lock.rotation.set(Math.random() * 0.5, Math.random() * 0.5, Math.random() * 0.5);
      this.ghostGroup.add(lock);
    }

    for (let i = -0.05; i <= 0.05; i += 0.025) {
      const dripGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.035, 4);
      const dripMat = new THREE.MeshBasicMaterial({ color: 0x7a0505 });
      const drip = new THREE.Mesh(dripGeo, dripMat);
      drip.position.set(i, -0.075, 0.15);
      drip.rotation.x = Math.PI / 2.2;
      this.ghostGroup.add(drip);
    }

    this.camera.add(this.ghostGroup);
  }

  // --- TRIGGER JUMPSCARE EVENT ---
  triggerJumpscare() {
    if (this.jumpscareTriggeredOnce) return;
    this.jumpscareTriggeredOnce = true;

    this.jumpscareActive = true;
    this.jumpscareTime = 0;
    this.ghostGroup.visible = true;

    audioSynth.playJumpscareScream();
    this.spikeGlitch(15.0);

    let flickerCount = 0;
    const flickerTimer = setInterval(() => {
      if (flickerCount < 12) {
        const state = (flickerCount % 2 === 0);
        this.flashlight.intensity = state ? 9.5 : 0.0;
        this.volumetricCone.visible = state;
        flickerCount++;
      } else {
        clearInterval(flickerTimer);
        
        this.jumpscareActive = false;
        this.ghostGroup.visible = false;
        this.flashlight.intensity = 0; 
        this.volumetricCone.visible = false;

        let restoreTime = 0;
        const restoreInterval = setInterval(() => {
          restoreTime += 0.05;
          if (restoreTime >= 2.0) {
            clearInterval(restoreInterval);
            this.flashlight.intensity = 4.5;
            this.volumetricCone.visible = true;
          } else {
            this.flashlight.intensity = (restoreTime / 2.0) * 4.5;
            this.volumetricCone.visible = (Math.random() < (restoreTime / 2.0)); 
          }
        }, 50);
      }
    }, 100);
  }

  // --- MAP BUILDER (LOW POLY) ---
  buildMap() {
    // 💡 Brightened Floor Slate concrete tone to receive flashlight beams
    const floorGeo = new THREE.PlaneGeometry(100, 100);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x242a25, 
      roughness: 0.68, // Lowered roughness to show spotlight gloss reflections
      metalness: 0.15
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.terrainMeshes.push(floor);

    // 💡 Add Neon Green Grid Helper to make floor coordinate movements clearly visible
    const gridHelper = new THREE.GridHelper(100, 50, 0x39ff14, 0x143c1c);
    gridHelper.position.y = 0.015;
    gridHelper.material.opacity = 0.28;
    gridHelper.material.transparent = true;
    this.scene.add(gridHelper);
    this.terrainMeshes.push(gridHelper);

    // 💡 Brightened concrete slate walls with concrete beams
    const w1 = this.createWall(0, 0, -25, 50, 10, true);
    const w2 = this.createWall(0, 0, 25, 50, 10, true);
    const w3 = this.createWall(-25, 0, 0, 50, 10, false);
    const w4 = this.createWall(25, 0, 0, 50, 10, false);
    this.terrainMeshes.push(w1, w2, w3, w4);

    // Ceiling beams framing the cell
    const beamGeo = new THREE.BoxGeometry(50, 0.3, 0.3);
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1c241f, roughness: 0.9 });
    
    const beam1 = new THREE.Mesh(beamGeo, beamMat);
    beam1.position.set(0, 5, -24.8);
    const beam2 = new THREE.Mesh(beamGeo, beamMat);
    beam2.position.set(0, 5, 24.8);
    
    const beamGeoRot = new THREE.BoxGeometry(0.3, 0.3, 50);
    const beam3 = new THREE.Mesh(beamGeoRot, beamMat);
    beam3.position.set(-24.8, 5, 0);
    const beam4 = new THREE.Mesh(beamGeoRot, beamMat);
    beam4.position.set(24.8, 5, 0);
    
    this.scene.add(beam1, beam2, beam3, beam4);
    this.terrainMeshes.push(beam1, beam2, beam3, beam4);

    // Discussion Lounge - 5 Rusty Chairs in a pentagonal arrangement for 5-player layout
    const chairR = 2.4;
    const chairAngles = [0, Math.PI * 0.4, Math.PI * 0.8, Math.PI * 1.2, Math.PI * 1.6];
    const chairColors = [0x1b3524, 0x14281b, 0x223c28, 0x1a3020, 0x1f2e1a];

    chairAngles.forEach((angle, idx) => {
      const chair = new THREE.Group();
      
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.1, 0.7),
        new THREE.MeshStandardMaterial({ color: chairColors[idx], roughness: 0.8, metalness: 0.3 })
      );
      seat.position.y = 0.45;
      seat.castShadow = true;
      seat.receiveShadow = true;
      chair.add(seat);

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.6, 0.1),
        new THREE.MeshStandardMaterial({ color: chairColors[idx], roughness: 0.8, metalness: 0.3 })
      );
      back.position.set(0, 0.75, -0.3);
      back.castShadow = true;
      chair.add(back);

      for (let x = -0.3; x <= 0.3; x += 0.6) {
        for (let z = -0.3; z <= 0.3; z += 0.6) {
          const leg = new THREE.Mesh(
            new THREE.CylinderGeometry(0.03, 0.03, 0.45),
            new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 })
          );
          leg.position.set(x, 0.225, z);
          leg.castShadow = true;
          chair.add(leg);
        }
      }

      const xPos = Math.cos(angle) * chairR;
      const zPos = Math.sin(angle) * chairR;
      chair.position.set(xPos, 0, zPos);
      chair.rotation.y = -angle + Math.PI / 2;
      
      this.scene.add(chair);
      this.chairs.push({
        position: new THREE.Vector3(xPos, 0, zPos),
        rotation: -angle + Math.PI / 2
      });
    });

    const table = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 0.75, 12),
      new THREE.MeshStandardMaterial({ color: 0x2d3a2f, roughness: 0.9, metalness: 0.4 })
    );
    table.position.y = 0.375;
    table.castShadow = true;
    table.receiveShadow = true;
    this.scene.add(table);
    this.terrainMeshes.push(table);

    const lampFlicker = new THREE.PointLight(0xffaa44, 1.2, 8);
    lampFlicker.position.set(0, 2.5, 0);
    this.scene.add(lampFlicker);
    this.loungeLights.push(lampFlicker);

    const pillarGeo = new THREE.BoxGeometry(1.2, 6, 1.2);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e2620, roughness: 0.95 });
    const pillarPos = [
      [-6, -6], [-6, 6], [6, -6], [6, 6]
    ];
    pillarPos.forEach(pos => {
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(pos[0], 3, pos[1]);
      p.castShadow = true;
      p.receiveShadow = true;
      this.scene.add(p);
      this.terrainMeshes.push(p);
    });

    // --- ZONE A (Elevated Window overhead) ---
    const zoneAPos = new THREE.Vector3(-15, 0, -15);
    const stairWall1 = this.createWall(zoneAPos.x - 2, 0, zoneAPos.z, 0.2, 4, true);
    const stairWall2 = this.createWall(zoneAPos.x + 2, 0, zoneAPos.z, 0.2, 4, true);
    this.terrainMeshes.push(stairWall1, stairWall2);
    
    const winFrame = new THREE.Mesh(
      new THREE.BoxGeometry(3, 1.5, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x0a0f0b, roughness: 0.9 })
    );
    winFrame.position.set(zoneAPos.x, 0.75, zoneAPos.z - 3);
    this.scene.add(winFrame);
    this.terrainMeshes.push(winFrame);
    
    for (let i = -1.2; i <= 1.2; i += 0.4) {
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 1.5),
        new THREE.MeshStandardMaterial({ color: 0x3d332d, metalness: 0.8, roughness: 0.7 })
      );
      bar.position.set(zoneAPos.x + i, 0.75, zoneAPos.z - 3);
      bar.castShadow = true;
      this.scene.add(bar);
      this.terrainMeshes.push(bar);
    }
    
    // Y set to 2.4 (Atmos Height Elevation Clue)
    this.createQRCard('A', zoneAPos.x - 0.7, 2.4, zoneAPos.z - 2.85);

    // --- ZONE B (Low Forest Deck under feet) ---
    const zoneBPos = new THREE.Vector3(-16, 0, 14);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.15, 12),
      new THREE.MeshStandardMaterial({ color: 0x1a120b, roughness: 0.9, metalness: 0.1 })
    );
    deck.position.set(zoneBPos.x, 0.075, zoneBPos.z);
    deck.receiveShadow = true;
    this.scene.add(deck);
    this.terrainMeshes.push(deck);

    for (let z = -5; z <= 5; z += 2.5) {
      const pil = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 1.2, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x0d0905, roughness: 0.9 })
      );
      pil.position.set(zoneBPos.x + 1.9, 0.6, zoneBPos.z + z);
      pil.castShadow = true;
      this.scene.add(pil);
      this.terrainMeshes.push(pil);
    }

    for (let i = 0; i < 8; i++) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.25, 3),
        new THREE.MeshStandardMaterial({ color: 0x0a0502, roughness: 0.95 })
      );
      trunk.position.y = 1.5;
      tree.add(trunk);

      const leaves = new THREE.Mesh(
        new THREE.ConeGeometry(1.2, 4, 5),
        new THREE.MeshStandardMaterial({ color: 0x050e06, roughness: 0.98 })
      );
      leaves.position.y = 4.0;
      leaves.castShadow = true;
      tree.add(leaves);

      const tX = zoneBPos.x - 3 - Math.random() * 3;
      const tZ = zoneBPos.z - 5 + Math.random() * 10;
      tree.position.set(tX, 0, tZ);
      this.scene.add(tree);
      this.terrainMeshes.push(tree);
    }

    // Y set to 0.1 (Atmos Low Elevation Footsteps)
    this.createQRCard('B', zoneBPos.x + 1.7, 0.1, zoneBPos.z + 2.6);

    // --- ZONE C (Sunken Pond deep below floor) ---
    const zoneCPos = new THREE.Vector3(15, 0, 15);
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(2.5, 8),
      new THREE.MeshStandardMaterial({ color: 0x0a1a0d, roughness: 0.1, metalness: 0.9 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(zoneCPos.x, 0.02, zoneCPos.z);
    this.scene.add(water);
    this.terrainMeshes.push(water);

    const numStones = 9;
    let largestStone = null;
    for (let i = 0; i < numStones; i++) {
      const angle = (i / numStones) * Math.PI * 2;
      const r = 2.5 + Math.random() * 0.4;
      const scaleX = 0.8 + Math.random() * 0.7;
      const scaleY = 0.5 + Math.random() * 1.2;
      const scaleZ = 0.8 + Math.random() * 0.7;
      
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x161c14, roughness: 0.9 });
      const stone = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.7, 0),
        stoneMat
      );
      stone.scale.set(scaleX, scaleY, scaleZ);
      const sX = zoneCPos.x + Math.cos(angle) * r;
      const sZ = zoneCPos.z + Math.sin(angle) * r;
      stone.position.set(sX, scaleY * 0.3, sZ);
      stone.rotation.set(Math.random(), Math.random(), Math.random());
      stone.castShadow = true;
      stone.receiveShadow = true;
      this.scene.add(stone);
      this.terrainMeshes.push(stone);

      if (!largestStone || scaleY > largestStone.scale.y) {
        largestStone = stone;
      }
    }

    // Y set to -0.2 (Atmos Deep Sunken Water bubbles)
    if (largestStone) {
      this.createQRCard('C', largestStone.position.x - 0.25, -0.2, largestStone.position.z - 0.15);
    } else {
      this.createQRCard('C', zoneCPos.x + 2.0, -0.2, zoneCPos.z + 1.0);
    }

    // --- ZONE D (Climbing Steel Staircase) ---
    const zoneDPos = new THREE.Vector3(14, 0, -14);
    const stairWidth = 2.2;
    const stairSteps = 10;
    const stairRise = 0.35;
    const stairRun = 0.45;

    for (let i = 0; i < stairSteps; i++) {
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(stairWidth, 0.05, stairRun),
        new THREE.MeshStandardMaterial({ color: 0x1f1f23, roughness: 0.8, metalness: 0.8 })
      );
      step.position.set(
        zoneDPos.x, 
        (i + 1) * stairRise - 0.025, 
        zoneDPos.z - (i * stairRun)
      );
      step.castShadow = true;
      step.receiveShadow = true;
      this.scene.add(step);
      this.terrainMeshes.push(step);
    }

    for (let s = -1; s <= 1; s += 2) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.08, stairSteps * stairRun * 1.3),
        new THREE.MeshStandardMaterial({ color: 0x0f0f12, roughness: 0.6, metalness: 0.9 })
      );
      rail.position.set(
        zoneDPos.x + (s * (stairWidth / 2 + 0.05)),
        (stairSteps * stairRise) / 2 + 0.9,
        zoneDPos.z - (stairSteps * stairRun) / 2 + 0.3
      );
      rail.rotation.x = -Math.atan2(stairSteps * stairRise, stairSteps * stairRun);
      this.scene.add(rail);
      this.terrainMeshes.push(rail);
    }

    // Y set to 0.1 (Dynamic sound source coordinates will slide Y: 0.1 ~ 3.8 based on climb)
    this.createQRCard('D', zoneDPos.x - 0.3, 0.1, zoneDPos.z - (2 * stairRun));

    // --- ZONE E (지하실 입구 목재 문 구역) ---
    const zoneEPos = new THREE.Vector3(0, 0, -21);
    const entranceDoor = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 3.2, 0.15),
      new THREE.MeshStandardMaterial({ color: 0x2b1e17, roughness: 0.9, metalness: 0.2 })
    );
    entranceDoor.position.set(zoneEPos.x, 1.6, zoneEPos.z);
    entranceDoor.castShadow = true;
    this.scene.add(entranceDoor);
    this.terrainMeshes.push(entranceDoor);

    // Y set to 1.6 (Atmos eye-level height click heels)
    this.createQRCard('E', zoneEPos.x + 0.5, 1.6, zoneEPos.z + 1.8);

    // Sky beacon
    const towerGeo = new THREE.CylinderGeometry(0.1, 0.5, 30, 4);
    const towerMat = new THREE.MeshBasicMaterial({ color: 0x050806 });
    const tower = new THREE.Mesh(towerGeo, towerMat);
    tower.position.set(10, 15, -45);
    this.scene.add(tower);
    this.terrainMeshes.push(tower);

    const redBeacon = new THREE.PointLight(0xff0000, 10.0, 30);
    redBeacon.position.set(10, 30, -45);
    this.scene.add(redBeacon);

    const beaconVisual = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xff0000 })
    );
    beaconVisual.position.copy(redBeacon.position);
    this.scene.add(beaconVisual);
    this.terrainMeshes.push(beaconVisual);

    this.redBeacon = redBeacon;
  }

  createWall(x, y, z, w, h, isRotated) {
    const wallGeo = new THREE.BoxGeometry(w, h, 0.4);
    // 💡 Slate concrete grey material with lower roughness for reflections
    const wallMat = new THREE.MeshStandardMaterial({ 
      color: 0x2d3630, 
      roughness: 0.70,
      metalness: 0.2
    });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(x, y + h / 2, z);
    if (isRotated) {
      wall.rotation.y = Math.PI / 2;
    }
    wall.receiveShadow = true;
    wall.castShadow = true;
    this.scene.add(wall);
    return wall;
  }

  createQRCard(zoneLabel, x, y, z) {
    const cardGroup = new THREE.Group();
    
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.02, 0.45),
      new THREE.MeshStandardMaterial({ 
        color: 0x4e2f2a, 
        roughness: 0.9, 
        metalness: 0.1 
      })
    );
    base.castShadow = true;
    cardGroup.add(base);

    const bloodSpot = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.021, 0.12),
      new THREE.MeshBasicMaterial({ color: 0x5a0505 })
    );
    bloodSpot.position.set(0.06, 0.001, -0.1);
    cardGroup.add(bloodSpot);

    // Create an off-screen canvas to draw a stylized retro Dossier Card
    const qrCanvas = document.createElement('canvas');
    qrCanvas.width = 256;
    qrCanvas.height = 256;

    const g = qrCanvas.getContext('2d');
    
    // Background
    g.fillStyle = '#020603';
    g.fillRect(0, 0, 256, 256);
    
    // Glowing borders
    g.strokeStyle = '#39ff14';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 244, 244);
    
    g.lineWidth = 1.5;
    g.strokeRect(14, 14, 228, 228);
    
    // Corner brackets decoration
    g.fillStyle = '#39ff14';
    // Top-left corner cross
    g.fillRect(20, 28, 20, 3);
    g.fillRect(28, 20, 3, 20);
    // Top-right corner cross
    g.fillRect(216, 28, 20, 3);
    g.fillRect(225, 20, 3, 20);
    
    // Title
    g.fillStyle = '#39ff14';
    g.font = 'bold 13px "Courier New", Courier, monospace';
    g.textAlign = 'center';
    g.fillText('NAMSAN CAFE 1993', 128, 48);
    
    // Sub-title
    g.font = 'bold 11px "Courier New", Courier, monospace';
    g.fillText('RADIO CLUE DOSSIER', 128, 68);
    
    // Draw stylized cassette icon in the middle
    // Cassette shell
    g.strokeStyle = '#39ff14';
    g.lineWidth = 2.5;
    g.strokeRect(68, 85, 120, 68);
    
    // Spindle circles
    g.beginPath();
    g.arc(104, 114, 10, 0, 2 * Math.PI);
    g.stroke();
    g.beginPath();
    g.arc(152, 114, 10, 0, 2 * Math.PI);
    g.stroke();
    
    // Tape trapezoid at the bottom
    g.beginPath();
    g.moveTo(92, 153);
    g.lineTo(102, 137);
    g.lineTo(154, 137);
    g.lineTo(164, 153);
    g.closePath();
    g.stroke();
    
    // Zone Text
    g.fillStyle = '#39ff14';
    g.font = 'bold 36px "Courier New", Courier, monospace';
    g.fillText(`ZONE ${zoneLabel}`, 128, 202);
    
    // Status text at the bottom
    g.font = 'bold 11px "Courier New", Courier, monospace';
    g.fillText('>> STATUS: SECURE <<', 128, 230);

    const qrTexture = new THREE.CanvasTexture(qrCanvas);
    qrTexture.colorSpace = THREE.SRGBColorSpace;

    const qrMaterial = new THREE.MeshStandardMaterial({
      map: qrTexture,
      emissive: new THREE.Color(0x39ff14),
      emissiveMap: qrTexture,
      emissiveIntensity: 0.85,
      roughness: 0.3,
      metalness: 0.4
    });

    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.022, 0.24),
      qrMaterial
    );
    screen.position.set(0, 0.005, 0.05);
    cardGroup.add(screen);

    const glowLight = new THREE.PointLight(0x39ff14, 0.8, 1.8);
    glowLight.position.y = 0.2;
    cardGroup.add(glowLight);

    const beaconGeo = new THREE.CylinderGeometry(0.06, 0.18, 25.0, 5, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xff3333,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    beaconMesh.position.y = 12.5; 
    cardGroup.add(beaconMesh);

    cardGroup.position.set(x, y, z);
    cardGroup.rotation.y = Math.random() * Math.PI;

    this.scene.add(cardGroup);

    this.cards.push({
      id: zoneLabel,
      mesh: cardGroup,
      light: glowLight,
      beacon: beaconMesh,
      initialY: y,
      collected: false,
      position: new THREE.Vector3(x, y, z)
    });

    audioSynth.createSpatialSource(zoneLabel, x, y, z);
  }

  // --- AR MODE TRANSITION ---
  toggleARMode(state) {
    this.arModeActive = state;
    
    // Toggle 3D environmental map meshes
    this.terrainMeshes.forEach(mesh => {
      mesh.visible = !state;
    });

    // Adjust renderer background transparency
    if (state) {
      this.renderer.setClearColor(0x000000, 0); // Transparent canvas
      document.getElementById('ar-background-video').style.display = 'block';
    } else {
      this.renderer.setClearColor(0x030805, 1.0);
      document.getElementById('ar-background-video').style.display = 'none';
    }
  }

  // --- MOBILE GYROSCOPE PORTING CONTROL ---
  setupGyroControls() {
    window.addEventListener('deviceorientation', (e) => {
      // Direct gyro link when AR mode is active on smartphones
      if (this.arModeActive && e.alpha !== null) {
        const alpha = e.alpha * (Math.PI / 180); // horizontal yaw
        const beta = e.beta * (Math.PI / 180);   // vertical pitch
        
        this.yaw = alpha;
        this.pitch = beta - Math.PI / 2; // clamp offset positioning
        this.pitch = Math.max(-Math.PI / 2.1, Math.min(Math.PI / 2.1, this.pitch));

        this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
      }
    });
  }

  // --- VR WEBXR SPATIAL HUD BOARD ---
  createSpatialHUD() {
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = 512;
    this.hudCanvas.height = 256;
    this.hudCtx = this.hudCanvas.getContext('2d');
    
    this.hudTexture = new THREE.CanvasTexture(this.hudCanvas);
    const hudGeo = new THREE.PlaneGeometry(0.85, 0.42);
    const hudMat = new THREE.MeshBasicMaterial({
      map: this.hudTexture,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide
    });
    this.spatialHUD = new THREE.Mesh(hudGeo, hudMat);
    // Attach floating 3D HUD directly under HMD camera view
    this.spatialHUD.position.set(0, -0.42, -0.85); 
    this.spatialHUD.rotation.x = -Math.PI / 6; // Tilt slightly for comfortable reading
    this.spatialHUD.visible = false; // Hidden in flat screen, only shown in VR
    this.camera.add(this.spatialHUD);
  }

  // --- VR CONTROLLER Flashlight BINDING ---
  setupVRControllers() {
    this.controller = this.renderer.xr.getController(0);
    this.controller.addEventListener('connected', (e) => {
      // Reparent flashlight to VR Controller when HMD is activated
      if (this.handGroup) {
        this.controller.add(this.handGroup);
        this.handGroup.position.set(0, 0, 0);
        this.handGroup.rotation.set(0, 0, 0);
      }
      this.spatialHUD.visible = true; // Auto expose spatial board in VR session
    });
    this.controller.addEventListener('disconnected', () => {
      // Return back to camera
      this.camera.add(this.handGroup);
      this.handGroup.position.set(-0.35, -0.38, -0.55);
      this.spatialHUD.visible = false;
    });
    this.scene.add(this.controller);
  }

  // --- CONTROLS & CAMERA ---
  setupControls() {
    this.canvas.addEventListener('click', () => {
      if (!this.isLocked) {
        this.canvas.requestPointerLock();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.isLocked = (document.pointerLockElement === this.canvas);
      const reticle = document.getElementById('hud-reticle');
      if (this.isLocked) {
        reticle.classList.remove('hidden');
      } else {
        reticle.classList.add('hidden');
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked) return;

      const sensitivity = 0.002;
      this.yaw -= e.movementX * sensitivity;
      this.pitch -= e.movementY * sensitivity;
      this.pitch = Math.max(-Math.PI / 2.1, Math.min(Math.PI / 2.1, this.pitch));

      // Quaternions updated directly from Eulerian Yaw, Pitch, Roll in animate()
    });

    window.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (key in this.keys) this.keys[key] = true;
      
      // Map Arrow keys for movement coordinates
      if (e.key === 'ArrowUp') this.keys.arrowup = true;
      if (e.key === 'ArrowDown') this.keys.arrowdown = true;
      if (e.key === 'ArrowLeft') this.keys.arrowleft = true;
      if (e.key === 'ArrowRight') this.keys.arrowright = true;
      
      if (e.key.toLowerCase() === 'e') {
        this.triggerInteraction();
      }
    });

    window.addEventListener('keyup', (e) => {
      const key = e.key.toLowerCase();
      if (key in this.keys) this.keys[key] = false;
      
      if (e.key === 'ArrowUp') this.keys.arrowup = false;
      if (e.key === 'ArrowDown') this.keys.arrowdown = false;
      if (e.key === 'ArrowLeft') this.keys.arrowleft = false;
      if (e.key === 'ArrowRight') this.keys.arrowright = false;
    });
  }

  // --- WET SLEEVE SHADER / PARTICLE EFFECT FOR KILLER ---
  triggerWetShaderEffect() {
    this.isWetShaderActive = true;
    
    const particleCount = 45;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const velocities = [];

    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 1.5;
      positions[i * 3 + 1] = -0.5 - Math.random() * 1.0;
      positions[i * 3 + 2] = -0.8 - Math.random() * 0.4;
      
      velocities.push({
        y: -1.0 - Math.random() * 2.0,
        resetY: -0.5
      });
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: 0x39ff14,
      size: 0.025,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending
    });

    this.wetParticleSystem = new THREE.Points(geometry, material);
    this.camera.add(this.wetParticleSystem);
    this.scene.add(this.camera);
  }

  // --- INTERACTION & RAYCASTING ---
  triggerInteraction() {
    // If we have a cached active proximity card, bypass strict raycast aiming for easy rooting
    if (window.activeNearCardId) {
      this.onCardInteract(window.activeNearCardId);
      return;
    }

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);

    const interactableMeshes = this.cards
      .filter(c => !c.collected)
      .map(c => c.mesh);

    const intersects = raycaster.intersectObjects(interactableMeshes, true);
    
    if (intersects.length > 0 && intersects[0].distance < 4.0) {
      let cardGroup = intersects[0].object;
      while (cardGroup.parent && cardGroup.parent !== this.scene) {
        cardGroup = cardGroup.parent;
      }
      
      const cardData = this.cards.find(c => c.mesh === cardGroup);
      if (cardData && !cardData.collected) {
        this.onCardInteract(cardData.id);
      }
    }
  }

  teleportToChair(chairIdx) {
    if (chairIdx < 0 || chairIdx >= this.chairs.length) return;
    const chair = this.chairs[chairIdx];
    
    const seatHeight = 1.0;
    this.camera.position.copy(chair.position).y += seatHeight;
    
    this.yaw = chair.rotation;
    this.pitch = 0;
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    
    this.velocity.set(0, 0, 0);
  }

  setFlashlight(state) {
    this.flashlightOn = state;
    if (this.flashlight) {
      this.flashlight.intensity = state ? 4.5 : 0.0;
    }
    if (this.volumetricCone) {
      this.volumetricCone.visible = state;
    }
  }

  setLoungeLights(state) {
    this.loungeLights.forEach(light => {
      light.intensity = state ? 1.2 : 0.0;
    });
  }

  // --- ANIMATE LOOP ---
  animate() {
    requestAnimationFrame(this.animate.bind(this));

    const delta = this.clock.getDelta();
    const time = this.clock.getElapsedTime();

    // 1. Movement Calculations
    let moveForward = 0;
    let moveRight = 0;

    if (this.moveSpeed > 0.0) {
      if (this.keys.w || this.keys.arrowup) moveForward += 1;
      if (this.keys.s || this.keys.arrowdown) moveForward -= 1;
      if (this.keys.d || this.keys.arrowright) moveRight += 1;
      if (this.keys.a || this.keys.arrowleft) moveRight -= 1;

      if (window.touchMoveVector && window.touchMoving) {
        moveForward += window.touchMoveVector.y; 
        moveRight += window.touchMoveVector.x;   
      }

      const direction = new THREE.Vector3();
      const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      camDir.y = 0;
      camDir.normalize();

      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      camRight.y = 0;
      camRight.normalize();

      direction.addScaledVector(camDir, moveForward);
      direction.addScaledVector(camRight, moveRight);
      
      if (direction.lengthSq() > 0.001) {
        direction.normalize();
      }

      this.velocity.copy(direction).multiplyScalar(this.moveSpeed);
      this.camera.position.addScaledVector(this.velocity, delta);

      this.camera.position.x = Math.max(-23, Math.min(23, this.camera.position.x));
      this.camera.position.z = Math.max(-23, Math.min(23, this.camera.position.z));
    }

    const isMoving = this.velocity.lengthSq() > 0.1;

    // 💡 2. Dynamic 1st-Person Camera Head Bobbing & Z-axis Rolling
    let cameraY = 1.6;
    let cameraRoll = 0.0;

    if (isMoving) {
      // Accelerate bob timer when walking
      this.handBobTimer += delta * 13.5;
      
      // Vertical sinusoidal bounce for head bob
      cameraY = 1.6 + Math.sin(this.handBobTimer) * 0.055;
      
      // Rhythmical Z-axis roll (shoulder sway)
      cameraRoll = Math.cos(this.handBobTimer) * 0.0065;
    } else {
      // Gentle sinusoidal idle breathing sway when standing still
      this.handBobTimer += delta * 1.6;
      cameraY = 1.6 + Math.sin(this.handBobTimer) * 0.008;
      cameraRoll = 0.0;
    }
    
    // Write spatial positioning directly to the camera matrix
    this.camera.position.y = cameraY;
    
    // Apply camera rotation matching Pitch, Yaw, and Roll
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, cameraRoll, 'YXZ'));

    // Audio listener spatial orientation update
    audioSynth.updateListener(this.camera.position, this.camera.quaternion);

    // 3. Hand Sway & Walk Bobbing Physics
    if (this.handGroup && this.flashlightOn) {
      const diffYaw = this.yaw - this.lastYaw;
      const diffPitch = this.pitch - this.lastPitch;

      const targetHandPos = new THREE.Vector3(-0.35, -0.38, -0.55);
      
      if (this.jumpscareActive) {
        const shakeX = Math.sin(time * 68.0) * 0.05;
        const shakeY = Math.cos(time * 78.0) * 0.05;
        
        targetHandPos.x += shakeX;
        targetHandPos.y += shakeY;
        
        const surgeZ = -0.28;
        this.ghostGroup.position.z = surgeZ;
        this.ghostGroup.rotation.z = Math.sin(time * 50.0) * 0.18;
      } else {
        targetHandPos.x -= diffYaw * 0.45;
        targetHandPos.y += diffPitch * 0.45;

        if (isMoving) {
          targetHandPos.x += Math.sin(this.handBobTimer) * 0.015;
          targetHandPos.y += Math.cos(this.handBobTimer * 2.0) * 0.012;
        } else {
          targetHandPos.y += Math.sin(this.handBobTimer) * 0.005;
        }
      }

      this.handGroup.position.lerp(targetHandPos, 0.08);

      const targetHandRot = new THREE.Euler(0, 0, 0);
      targetHandRot.y = -diffYaw * 0.8;
      targetHandRot.x = diffPitch * 0.8;
      
      const targetQuat = new THREE.Quaternion().setFromEuler(targetHandRot);
      this.handGroup.quaternion.slerp(targetQuat, 0.1);

      this.lastYaw = this.yaw;
      this.lastPitch = this.pitch;
    }

    // 4. Pulse Card Beacons & Levitation
    this.cards.forEach(card => {
      if (!card.collected) {
        card.mesh.rotation.y += delta * 1.0;
        
        const hoverOffset = Math.sin(time * 2.0) * 0.08;
        card.mesh.position.y = card.initialY + hoverOffset;
        
        card.light.intensity = 0.5 + Math.sin(time * 5.0) * 0.4;

        if (card.beacon) {
          card.beacon.material.opacity = 0.2 + Math.sin(time * 3.5) * 0.18;
          const scaleOffset = 1.0 + Math.sin(time * 2.5) * 0.1;
          card.beacon.scale.set(scaleOffset, 1.0, scaleOffset);
        }
      }
    });

    // 5. Dolby Atmos-like Dynamic Sound Trajectory for Zone D (Staircase Footsteps)
    const cardD = this.cards.find(c => c.id === 'D');
    if (cardD && !cardD.collected) {
      const stepLFO = (Math.sin(time * 0.9) + 1.0) / 2.0; 
      const dynY = 0.1 + stepLFO * 3.7;
      const dynZ = -12.2 - stepLFO * 4.3;
      audioSynth.updateSpatialSourcePosition('D', 14.0, dynY, dynZ);
    }

    // 6. Pulse Sky Namsan Tower beacon
    if (this.redBeacon) {
      this.redBeacon.intensity = 5.0 + Math.sin(time * 6.0) * 5.0;
    }

    // 7. Wet Particle updates
    if (this.isWetShaderActive && this.wetParticleSystem) {
      const posAttr = this.wetParticleSystem.geometry.attributes.position;
      const count = posAttr.count;

      for (let i = 0; i < count; i++) {
        let y = posAttr.getY(i);
        y -= delta * (1.5 + Math.random() * 2.0);
        if (y < -1.8) {
          y = -0.5;
        }
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    // 8. Distance check for Toast Interaction Prompt (Easy Proximity)
    if (this.flashlightOn) {
      let nearCard = null;
      let minDistance = 3.8;
      
      this.cards.forEach(card => {
        if (!card.collected) {
          const dist = this.camera.position.distanceTo(card.position);
          if (dist < minDistance) {
            nearCard = card;
          }
        }
      });

      const toast = document.getElementById('interaction-prompt');
      if (nearCard) {
        if (toast) toast.style.display = 'block';
        window.activeNearCardId = nearCard.id; // global flag to easily trigger scan overlay
      } else {
        if (toast) toast.style.display = 'none';
        window.activeNearCardId = null;
      }
    }

    // 💡 VR Mode Spatial Hologram 3D HUD CanvasTexture Renderer
    if (this.spatialHUD && this.spatialHUD.visible) {
      const ctx = this.hudCtx;
      const w = 512;
      const h = 256;
      
      // Clear with dark CRT green wash
      ctx.fillStyle = 'rgba(2, 12, 5, 0.96)';
      ctx.fillRect(0, 0, w, h);
      
      // Outer HUD frame
      ctx.strokeStyle = '#39ff14';
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, w-10, h-10);
      
      // Title
      ctx.fillStyle = '#ffb300';
      ctx.font = 'bold 22px Courier New';
      ctx.fillText('VR TACTICAL HUD (WebXR)', 25, 38);
      
      // Timer
      const tText = document.getElementById('hud-timer')?.textContent || '05:00';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 25px Courier New';
      ctx.fillText(`TIME REMAINING: ${tText}`, 25, 82);
      
      // Stress Level
      ctx.fillStyle = '#ff3333';
      ctx.fillText(`STRESS FACTOR: ${Math.floor(this.stressLevel)}%`, 25, 122);

      // Clues
      const collectedCount = this.cards.filter(c => c.collected).length;
      ctx.fillStyle = '#39ff14';
      ctx.font = 'bold 21px Courier New';
      ctx.fillText(`CLUES ACQUIRED: ${collectedCount} / 5`, 25, 162);
      
      // Dynamic ECG wave Scribe
      ctx.strokeStyle = '#39ff14';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(25, 215);
      
      for (let i = 0; i < 460; i += 4) {
        let pulse = 0;
        const cycle = (time * (1.2 + this.stressLevel / 100 * 2.2) * 50 + i) % 120;
        if (cycle < 8) pulse = -12;
        else if (cycle < 16) pulse = 32;
        else if (cycle < 22) pulse = -8;
        
        ctx.lineTo(25 + i, 215 + pulse + Math.sin(time*6 + i*0.05)*3);
      }
      ctx.stroke();
      
      this.hudTexture.needsUpdate = true;
    }

    // 8.5. Inspect Item Rotation Update
    if (this.inspectMesh) {
      this.inspectMesh.rotation.y += delta * 1.5;
      this.inspectMesh.rotation.x += delta * 0.5;
      this.inspectMesh.position.y = -0.1 + Math.sin(time * 3) * 0.02;
    }

    // 9. VHS Shader Post-processing Renderer Pass
    const stressGlitch = (this.stressLevel / 100.0) * 4.8;
    this.vhsMaterial.uniforms.uGlitchIntensity.value = Math.max(this.vhsMaterial.uniforms.uGlitchIntensity.value, stressGlitch);
    
    this.vhsMaterial.uniforms.uTime.value = time;
    
    this.renderer.setRenderTarget(this.vhsTarget);
    this.renderer.render(this.scene, this.camera);
    
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.vhsScene, this.vhsCamera);
  }

  removeCardGlobally(zoneId) {
    const card = this.cards.find(c => c.id === zoneId);
    if (card) {
      card.collected = true;
      this.scene.remove(card.mesh);
      
      audioSynth.removeSpatialSource(zoneId);
    }
  }

  spikeGlitch(intensity = 4.5) {
    this.vhsMaterial.uniforms.uGlitchIntensity.value = intensity;
    
    let duration = 0.35;
    const fadeOut = () => {
      if (duration > 0) {
        duration -= 0.05;
        this.vhsMaterial.uniforms.uGlitchIntensity.value = duration * (intensity * 2.2);
        setTimeout(fadeOut, 50);
      } else {
        this.vhsMaterial.uniforms.uGlitchIntensity.value = 0.0;
      }
    };
    fadeOut();
  }

  show3DInspectItem(cardId) {
    // Clean up any existing inspect mesh first
    this.hide3DInspectItem();

    const group = new THREE.Group();

    // Base materials
    const rustyMetalMat = new THREE.MeshStandardMaterial({ color: 0xc5a059, roughness: 0.8, metalness: 0.9 });
    const silverMetalMat = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.2, metalness: 0.8 });
    const bloodMat = new THREE.MeshBasicMaterial({ color: 0x8b0000 });
    const plasticMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5 });
    const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xa9b7c6, roughness: 0.1 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4a2e1b, roughness: 0.9 });
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d5, roughness: 1.0 });

    if (cardId === 'A') {
      // 🔑 Old Key assembly
      // Ring head
      const ringGeo = new THREE.TorusGeometry(0.04, 0.008, 8, 24);
      const ring = new THREE.Mesh(ringGeo, rustyMetalMat);
      ring.position.set(0, 0.08, 0);
      group.add(ring);

      // Shaft
      const shaftGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.12, 12);
      const shaft = new THREE.Mesh(shaftGeo, rustyMetalMat);
      shaft.position.set(0, 0, 0);
      group.add(shaft);

      // Teeth
      const teethGeo = new THREE.BoxGeometry(0.025, 0.025, 0.007);
      const teeth = new THREE.Mesh(teethGeo, rustyMetalMat);
      teeth.position.set(0.015, -0.045, 0);
      group.add(teeth);

    } else if (cardId === 'B') {
      // ✂️ Bloody Scissors assembly
      // Blade 1
      const blade1Geo = new THREE.BoxGeometry(0.01, 0.14, 0.003);
      const blade1 = new THREE.Mesh(blade1Geo, silverMetalMat);
      blade1.position.set(-0.01, 0.02, 0);
      blade1.rotation.z = 0.15;
      group.add(blade1);

      // Blade 2
      const blade2Geo = new THREE.BoxGeometry(0.01, 0.14, 0.003);
      const blade2 = new THREE.Mesh(blade2Geo, silverMetalMat);
      blade2.position.set(0.01, 0.02, 0);
      blade2.rotation.z = -0.15;
      group.add(blade2);

      // Rings handles
      const handle1Geo = new THREE.TorusGeometry(0.02, 0.005, 6, 16);
      const handle1 = new THREE.Mesh(handle1Geo, plasticMat);
      handle1.position.set(-0.022, -0.06, 0);
      group.add(handle1);

      const handle2Geo = new THREE.TorusGeometry(0.02, 0.005, 6, 16);
      const handle2 = new THREE.Mesh(handle2Geo, plasticMat);
      handle2.position.set(0.022, -0.06, 0);
      group.add(handle2);

      // Pivot screw
      const boltGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.01, 8);
      const bolt = new THREE.Mesh(boltGeo, rustyMetalMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(0, -0.01, 0);
      group.add(bolt);

      // Blood stains
      const blood1Geo = new THREE.BoxGeometry(0.012, 0.04, 0.004);
      const blood1 = new THREE.Mesh(blood1Geo, bloodMat);
      blood1.position.set(-0.014, 0.06, 0.001);
      blood1.rotation.z = 0.15;
      group.add(blood1);

    } else if (cardId === 'C') {
      // 📼 Cassette Tape
      const bodyGeo = new THREE.BoxGeometry(0.14, 0.08, 0.012);
      const body = new THREE.Mesh(bodyGeo, plasticMat);
      group.add(body);

      // Spindle hole 1
      const spindle1Geo = new THREE.CylinderGeometry(0.012, 0.012, 0.015, 12);
      const spindle1 = new THREE.Mesh(spindle1Geo, paperMat);
      spindle1.rotation.x = Math.PI / 2;
      spindle1.position.set(-0.03, 0, 0);
      group.add(spindle1);

      // Spindle hole 2
      const spindle2 = new THREE.Mesh(spindle1Geo, paperMat);
      spindle2.rotation.x = Math.PI / 2;
      spindle2.position.set(0.03, 0, 0);
      group.add(spindle2);

      // Label sticker
      const labelGeo = new THREE.BoxGeometry(0.09, 0.05, 0.013);
      const label = new THREE.Mesh(labelGeo, paperMat);
      label.position.set(0, 0, 0);
      group.add(label);

    } else if (cardId === 'D') {
      // ☕ Cracked Ceramic Cup
      const cupGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.09, 16);
      const cup = new THREE.Mesh(cupGeo, ceramicMat);
      group.add(cup);

      // Handle
      const handleGeo = new THREE.TorusGeometry(0.025, 0.007, 6, 16);
      const handle = new THREE.Mesh(handleGeo, ceramicMat);
      handle.position.set(0.045, 0, 0);
      group.add(handle);

      // Blood drip representing crack
      const crackGeo = new THREE.BoxGeometry(0.004, 0.04, 0.051);
      const crack = new THREE.Mesh(crackGeo, bloodMat);
      crack.position.set(-0.02, 0.025, 0.02);
      crack.rotation.z = -0.15;
      group.add(crack);

    } else if (cardId === 'E') {
      // 📓 Leather Notebook
      const coverGeo = new THREE.BoxGeometry(0.09, 0.13, 0.018);
      const cover = new THREE.Mesh(coverGeo, leatherMat);
      group.add(cover);

      // Pages
      const pagesGeo = new THREE.BoxGeometry(0.082, 0.12, 0.014);
      const pages = new THREE.Mesh(pagesGeo, paperMat);
      pages.position.set(0.003, 0, 0);
      group.add(pages);

      // Binder strap
      const strapGeo = new THREE.BoxGeometry(0.01, 0.135, 0.02);
      const strap = new THREE.Mesh(strapGeo, plasticMat);
      strap.position.set(-0.038, 0, 0);
      group.add(strap);
    }

    // Set position relative to camera view
    group.position.set(0, -0.1, -0.55);
    group.scale.set(1.5, 1.5, 1.5);
    
    // Add to camera so it stays locked in front of the screen
    this.camera.add(group);
    this.inspectMesh = group;

    // Release mouse lock to let player click out
    try {
      document.exitPointerLock();
    } catch(e){}
    this.isLocked = false;
  }

  hide3DInspectItem() {
    if (this.inspectMesh) {
      this.camera.remove(this.inspectMesh);
      // Recursively dispose geometries and materials
      this.inspectMesh.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) {
            child.material.forEach(m => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      });
      this.inspectMesh = null;
    }
  }
}
export default GameScene;

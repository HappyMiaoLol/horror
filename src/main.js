import * as THREE from 'three';
import confetti from 'canvas-confetti';
import { gameState } from './game/state.js';
import { GameScene } from './graphics/scene.js';
import { ChatEngine } from './game/chat.js';
import { audioSynth } from './audio/synth.js';
import { MediaPipeHandsTracker } from './camera/mediapipe.js';
import { MediaPipeFaceTracker } from './camera/faceTracker.js';
import { multiCamSim } from './camera/multiCamSim.js';

class GameController {
  constructor() {
    this.gameScene = null;
    this.chatEngine = null;
    this.handsTracker = null;
    this.faceTracker = null;
    
    // Core timing configurations (5-Player setup)
    this.phase1Duration = 300; 
    this.phase2Duration = 600; 
    this.currentTimer = 0;
    this.timerInterval = null;
    this.gamePhase = 'LOBBY'; 
    
    // State variables
    this.myRoleInfo = null;
    this.botLootInterval = null;
    this.votedPlayerId = null;
    this.botStressInterval = null; // Scribe periodic bot stress jitter

    // WebRTC streams
    this.cameraStream = null;      
    this.arBackgroundStream = null; 
    this.fallbackActive = false;
    this.fallbackProgress = 0;
    this.jumpscareTriggered = false;

    // Radar HUD
    this.radarCanvas = null;
    this.radarCtx = null;
    this.radarSweepAngle = 0;
    this.radarAnimationId = null;

    // Joystick 
    this.joystickBase = null;
    this.joystickKnob = null;
    this.isJoystickDragging = false;

    // Screen drag
    this.isScreenDragging = false;
    this.lastScreenX = 0;
    this.lastScreenY = 0;

    // Mental Stress and ECG graph variables
    this.mentalStress = 0;
    this.ecgCanvas = null;
    this.ecgCtx = null;
    this.ecgAnimationId = null;
    this.arModeActive = false;

    this.cacheElements();
    this.bindEvents();
  }

  cacheElements() {
    this.lobbyScreen = document.getElementById('lobby-screen');
    this.endScreen = document.getElementById('end-screen');
    this.hudOverlay = document.getElementById('game-hud');
    this.timerDisplay = document.getElementById('hud-timer');
    this.phaseNameDisplay = document.getElementById('hud-phase-name');
    this.guidanceDisplay = document.getElementById('general-guidance');
    
    this.inventoryStatus = document.getElementById('inv-card-status');
    this.inventoryDetails = document.getElementById('inv-card-details');
    this.invRoleTitle = document.getElementById('inv-role-title');
    this.invMeshDesc = document.getElementById('inv-mesh-desc');
    this.invAudioDesc = document.getElementById('inv-audio-desc');
    this.downloadInventoryAudioBtn = document.getElementById('download-inventory-audio-btn');
    
    this.playPrivateAudioBtn = document.getElementById('play-private-audio-btn');
    this.audioWave = document.getElementById('audio-wave');
    this.chatContainer = document.getElementById('hud-chat-container');
    
    this.startBtn = document.getElementById('start-game-btn');
    this.restartBtn = document.getElementById('restart-btn');
    this.accompliceCheckbox = document.getElementById('accomplice-option');

    // Download Modal elements
    this.lobbyDownloadBtn = document.getElementById('lobby-download-btn');
    this.downloadModal = document.getElementById('download-modal');
    this.closeDownloadModalBtn = document.getElementById('close-download-modal');
    this.hudCaptureBtn = document.getElementById('hud-capture-btn');

    // Viewfinder Scanner UI elements
    this.cameraOverlay = document.getElementById('camera-scanner-view');
    this.signalContainer = this.cameraOverlay ? this.cameraOverlay.querySelector('.signal-container') : null;
    this.progressFill = document.getElementById('scan-progress');
    this.scannerInstruction = document.getElementById('scanner-instruction');

    // Radar Elements
    this.radarCanvas = document.getElementById('radar-canvas');
    if (this.radarCanvas) {
      this.radarCtx = this.radarCanvas.getContext('2d');
    }

    // Joystick Elements
    this.joystickBase = document.getElementById('joystick-base');
    this.joystickKnob = document.getElementById('joystick-knob');

    // AR Button
    this.arToggleBtn = document.getElementById('ar-toggle-btn');

    // PIP & ECG elements
    this.pipVideo = document.getElementById('player-pip-video');
    this.pipCanvas = document.getElementById('player-pip-canvas');
    this.ecgCanvas = document.getElementById('ecg-canvas');
    if (this.ecgCanvas) {
      this.ecgCtx = this.ecgCanvas.getContext('2d');
    }
  }

  bindEvents() {
    this.startBtn.addEventListener('click', () => this.startGame());
    this.restartBtn.addEventListener('click', () => this.resetGame());
    this.playPrivateAudioBtn.addEventListener('click', () => this.togglePrivateAudio());
    this.arToggleBtn.addEventListener('click', () => this.toggleARMode());
    if (this.hudCaptureBtn) {
      this.hudCaptureBtn.addEventListener('click', () => this.triggerCapture());
    }

    // Sound Download Modal bindings
    if (this.lobbyDownloadBtn && this.downloadModal) {
      this.lobbyDownloadBtn.addEventListener('click', () => {
        this.downloadModal.classList.remove('hidden');
      });
    }
    if (this.closeDownloadModalBtn && this.downloadModal) {
      this.closeDownloadModalBtn.addEventListener('click', () => {
        this.downloadModal.classList.add('hidden');
      });
    }
    window.addEventListener('click', (e) => {
      if (this.downloadModal && !this.downloadModal.classList.contains('hidden') && e.target === this.downloadModal) {
        this.downloadModal.classList.add('hidden');
      }
    });

    // Individual Clue download buttons inside the modal
    document.querySelectorAll('.download-clue-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const cardId = e.currentTarget.getAttribute('data-card');
        this.downloadClueWavFile(cardId);
      });
    });

    // Inventory Clue download button
    if (this.downloadInventoryAudioBtn) {
      this.downloadInventoryAudioBtn.addEventListener('click', () => {
        const cardId = gameState.players[0].cardId;
        if (cardId) {
          this.downloadClueWavFile(cardId);
        } else {
          alert('획득한 단서가 없습니다.');
        }
      });
    }

    // WebXR VR Mode triggers for HMD (Meta Quest, etc)
    const startVR = async () => {
      if (!this.gameScene) {
        // Start the game framework first if VR button is tapped from lobby
        this.startGame();
      }
      
      if (navigator.xr) {
        try {
          const session = await navigator.xr.requestSession('immersive-vr', {
            optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
          });
          this.gameScene.renderer.xr.setSession(session);
          this.gameScene.canvas.classList.add('webxr-active-canvas');
          
          session.addEventListener('end', () => {
            this.gameScene.canvas.classList.remove('webxr-active-canvas');
            const lobbyVrBtn = document.getElementById('lobby-vr-btn');
            const hudVrBtn = document.getElementById('hud-vr-btn');
            if (lobbyVrBtn) lobbyVrBtn.textContent = '🕶️ VR 모드';
            if (hudVrBtn) hudVrBtn.textContent = 'VR 모드 [OFF]';
          });

          const lobbyVrBtn = document.getElementById('lobby-vr-btn');
          const hudVrBtn = document.getElementById('hud-vr-btn');
          if (lobbyVrBtn) lobbyVrBtn.textContent = '🕶️ VR [ON]';
          if (hudVrBtn) hudVrBtn.textContent = 'VR 모드 [ON]';
        } catch (e) {
          alert('WebXR VR 세션 개설 실패: ' + e.message);
        }
      } else {
        alert('현재 기기/브라우저가 WebXR VR 환경을 지원하지 않습니다.');
      }
    };

    document.getElementById('lobby-vr-btn')?.addEventListener('click', startVR);
    document.getElementById('hud-vr-btn')?.addEventListener('click', startVR);
    
    // Hold Scan Events for simplified fallback interaction
    this.cameraOverlay.addEventListener('mousedown', (e) => this.startHoldScan(e));
    this.cameraOverlay.addEventListener('touchstart', (e) => this.startHoldScan(e));
    
    window.addEventListener('mouseup', () => this.stopHoldScan());
    window.addEventListener('touchend', () => this.stopHoldScan());

    window.addEventListener('keydown', (e) => {
      // Handle closing 3D Inspect view first
      if (window.inspectingMode) {
        if (e.key.toLowerCase() === 'e') {
          this.close3DInspectView();
        }
        return;
      }

      // Direct click interact on distance-based proximity cards when clicking screen or E key
      if (e.key.toLowerCase() === 'e' && window.activeNearCardId && this.gamePhase === 'PHASE1') {
        this.onCardInteract(window.activeNearCardId);
      }
      
      // Fallback hold scan trigger
      if (this.fallbackActive && e.code === 'Space' && this.gamePhase === 'PHASE1') {
        this.startHoldScan(e);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.fallbackActive && e.code === 'Space' && this.gamePhase === 'PHASE1') {
        this.stopHoldScan();
      }
    });

    // Screen tab / click interact fallback when close to cards
    window.addEventListener('click', () => {
      if (window.inspectingMode) {
        this.close3DInspectView();
        return;
      }

      if (window.activeNearCardId && this.gamePhase === 'PHASE1' && !this.cameraOverlay.classList.contains('active')) {
        // Automatically start scanning if near card YXZ radius on tab click
        this.onCardInteract(window.activeNearCardId);
      }
    });
  }

  // --- GAME LIFE CYCLE ---
  startGame() {
    this.jumpscareTriggered = false;
    audioSynth.init();
    audioSynth.startWind();
    
    // Start procedural heartbeat loop
    audioSynth.startHeartbeatLoop();
    audioSynth.updateHeartbeatBPM(72);

    // Request iOS motion & orientation sensors permission on user interaction
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission()
        .then(permissionState => {
          if (permissionState === 'granted') {
            console.log('Motion sensors permission granted.');
          }
        })
        .catch(err => {
          console.warn('Motion sensors permission request rejected or failed: ', err);
        });
    }

    gameState.reset();
    gameState.useAccomplice = this.accompliceCheckbox.checked;
    gameState.setupAccomplice();

    // Hide complex widgets to build a clean Don't Scream style minimal HUD in Phase 1
    const micHud = document.getElementById('mic-level-container');
    if (micHud) micHud.style.display = 'flex';
    
    const leftWrapper = document.querySelector('.hud-left-wrapper');
    const multiCamPanel = document.getElementById('multi-cam-grid-panel');
    const inventoryPanel = document.getElementById('hud-inventory');
    
    if (leftWrapper) leftWrapper.classList.add('hidden-phase1');
    if (multiCamPanel) multiCamPanel.classList.add('minimal-hud');
    if (inventoryPanel) inventoryPanel.classList.add('hidden-phase1');

    this.lobbyScreen.classList.add('hidden');
    this.hudOverlay.classList.add('active');

    this.gameScene = new GameScene(
      'game-canvas',
      (cardId) => this.onCardHover(cardId),
      (cardId) => this.onCardInteract(cardId)
    );

    this.chatEngine = new ChatEngine(gameState, this.gameScene, (msg) => {
      this.chatEngine.addMessage(-1, 'SYSTEM', msg, false);
    });

    this.setupVirtualJoystick();
    this.setupDragToLook();

    // 💡 Start Multiplayer Video grid loop for 4 AI remote bots
    multiCamSim.start();
    this.startBotStressSimulation();

    // Initialize PIP face mesh tracker & mic volume capture
    this.mentalStress = 0;
    this.gameScene.stressLevel = 0;
    this.startFaceAndAudioTracking();

    // Start ECG heartbeat graph animation
    this.startECGMonitor();

    this.startPhase1();
    this.startRadarHUD();
  }

  startPhase1() {
    this.gamePhase = 'PHASE1';
    this.phaseNameDisplay.textContent = 'PHASE 1: 밤 - 침묵의 탐색';
    this.guidanceDisplay.textContent = '어두운 남산 카페를 수색하여 1개의 단서 카드를 획득하십시오. (E키를 누르거나 터치패드로 붉은 비콘 카드에 밀접 접촉)';
    this.timerDisplay.textContent = '05:00';
    this.currentTimer = this.phase1Duration;

    this.gameScene.setLoungeLights(false);
    this.gameScene.setFlashlight(true);

    this.startTimer(() => {
      this.startPhase2();
    });

    this.scheduleBotLooting();
  }

  scheduleBotLooting() {
    const lootAttempt = () => {
      if (this.gamePhase !== 'PHASE1') return;

      const result = gameState.simulateBotLooting();
      if (result) {
        this.gameScene.removeCardGlobally(result.cardId);
        
        const shoeAttr = result.playerId === gameState.getKiller()?.id ? '젖은 고무 슬리퍼' : '건조한 신발';
        
        // Map shoe description to Left HUD panel
        const elementId = `ai${result.playerId}-shoes-mesh`;
        const listEl = document.getElementById(elementId);
        if (listEl) {
          listEl.textContent = shoeAttr;
        }
        
        this.chatEngine.addMessage(-1, 'SYSTEM', `${result.playerName}님이 단서 조각을 회수하였습니다.`, false);
      }

      if (gameState.allCardsCollected()) {
        setTimeout(() => {
          this.startPhase2();
        }, 3000);
        return;
      }

      this.botLootInterval = setTimeout(lootAttempt, 20000 + Math.random() * 20000);
    };

    this.botLootInterval = setTimeout(lootAttempt, 15000);
  }

  onCardHover(cardId) {}

  // --- SONAR RADAR HUD ENGINE ---
  startRadarHUD() {
    if (!this.radarCtx) return;
    
    const radarLoop = () => {
      if (this.gamePhase !== 'PHASE1') {
        this.radarCtx.clearRect(0, 0, 180, 180);
        return;
      }

      const ctx = this.radarCtx;
      const w = 180;
      const h = 180;
      const cx = w / 2;
      const cy = h / 2;
      const maxRange = 25.0;

      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(57, 255, 20, 0.15)';
      ctx.lineWidth = 1;
      for (let r = 25; r <= 80; r += 25) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, 2 * Math.PI);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(cx - 85, cy); ctx.lineTo(cx + 85, cy);
      ctx.moveTo(cx, cy - 85); ctx.lineTo(cx, cy + 85);
      ctx.stroke();

      this.radarSweepAngle += 0.038;
      if (this.radarSweepAngle >= Math.PI * 2) this.radarSweepAngle = 0;

      const sweepX = cx + Math.cos(this.radarSweepAngle) * 85;
      const sweepY = cy + Math.sin(this.radarSweepAngle) * 85;
      
      const grad = ctx.createRadialGradient(cx, cy, 5, cx, cy, 85);
      grad.addColorStop(0, 'rgba(57, 255, 20, 0.05)');
      grad.addColorStop(1, 'rgba(57, 255, 20, 0.35)');

      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(sweepX, sweepY);
      ctx.stroke();

      if (this.gameScene && this.gameScene.camera) {
        const camPos = this.gameScene.camera.position;
        const camQuat = this.gameScene.camera.quaternion;

        const yawEuler = new THREE.Euler().setFromQuaternion(camQuat, 'YXZ');
        const camYaw = yawEuler.y;

        this.gameScene.cards.forEach(card => {
          if (!card.collected) {
            const dx = card.position.x - camPos.x;
            const dz = card.position.z - camPos.z;
            const dist = Math.sqrt(dx * dx + dz * dz);

            let cardAngle = Math.atan2(dz, dx);
            let relativeAngle = cardAngle - camYaw - Math.PI / 2;

            const radiusScale = Math.min((dist / maxRange) * 80, 80);
            
            const dotX = cx + Math.cos(relativeAngle) * radiusScale;
            const dotY = cy + Math.sin(relativeAngle) * radiusScale;

            const sweepDiff = Math.abs(this.radarSweepAngle - (relativeAngle < 0 ? relativeAngle + Math.PI*2 : relativeAngle));
            const isSweepOverlap = sweepDiff < 0.12 || sweepDiff > Math.PI*2 - 0.12;

            ctx.shadowBlur = isSweepOverlap ? 15 : 6;
            ctx.shadowColor = '#ff3333';
            ctx.fillStyle = isSweepOverlap ? '#ff3333' : 'rgba(255, 51, 51, 0.7)';

            ctx.beginPath();
            ctx.arc(dotX, dotY, isSweepOverlap ? 5.5 : 3.5, 0, 2 * Math.PI);
            ctx.fill();
            
            if (dist < 3.0 && isSweepOverlap) {
              const beepOsc = audioSynth.ctx.createOscillator();
              beepOsc.type = 'sine';
              beepOsc.frequency.setValueAtTime(450, audioSynth.ctx.currentTime);
              const beepGain = audioSynth.ctx.createGain();
              beepGain.gain.setValueAtTime(0.04, audioSynth.ctx.currentTime);
              beepGain.gain.exponentialRampToValueAtTime(0.001, audioSynth.ctx.currentTime + 0.08);
              beepOsc.connect(beepGain);
              beepGain.connect(audioSynth.ctx.destination);
              beepOsc.start();
              beepOsc.stop(audioSynth.ctx.currentTime + 0.1);
            }
          }
        });
        
        ctx.shadowBlur = 0;
      }

      this.radarAnimationId = requestAnimationFrame(radarLoop);
    };

    radarLoop();
  }

  // --- VIRTUAL JOYSTICK CONTROLS ---
  setupVirtualJoystick() {
    if (!this.joystickBase || !this.joystickKnob) return;

    window.touchMoving = false;
    window.touchMoveVector = new THREE.Vector2(0, 0);

    // Dynamically calculate base radius based on visual element width for responsiveness
    const baseRadius = this.joystickBase.offsetWidth / 2 || 50; 

    const handleStart = (clientX, clientY) => {
      this.isJoystickDragging = true;
      window.touchMoving = true;
      updateKnob(clientX, clientY);
    };

    const handleMove = (clientX, clientY) => {
      if (!this.isJoystickDragging) return;
      updateKnob(clientX, clientY);
    };

    const handleEnd = () => {
      this.isJoystickDragging = false;
      window.touchMoving = false;
      window.touchMoveVector.set(0, 0);
      this.joystickKnob.style.transform = 'translate(0px, 0px)';
    };

    const updateKnob = (clientX, clientY) => {
      const rect = this.joystickBase.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      let dx = clientX - centerX;
      let dy = clientY - centerY;

      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > baseRadius) {
        dx = (dx / dist) * baseRadius;
        dy = (dy / dist) * baseRadius;
      }

      this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;

      window.touchMoveVector.x = dx / baseRadius;
      window.touchMoveVector.y = -dy / baseRadius; 
    };

    this.joystickBase.addEventListener('touchstart', (e) => {
      const touch = e.touches[0];
      handleStart(touch.clientX, touch.clientY);
      e.preventDefault();
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      if (!this.isJoystickDragging) return;
      const touch = e.touches[0];
      handleMove(touch.clientX, touch.clientY);
    }, { passive: true });

    window.addEventListener('touchend', () => {
      if (this.isJoystickDragging) handleEnd();
    });

    this.joystickBase.addEventListener('mousedown', (e) => {
      handleStart(e.clientX, e.clientY);
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isJoystickDragging) return;
      handleMove(e.clientX, e.clientY);
    });

    window.addEventListener('mouseup', () => {
      if (this.isJoystickDragging) handleEnd();
    });
  }

  // --- SWIPE/DRAG-TO-LOOK FALLBACK ---
  setupDragToLook() {
    const canvas = document.getElementById('game-canvas');
    if (!canvas) return;

    const onLookStart = (x, y) => {
      if (this.gameScene && !this.gameScene.isLocked) {
        this.isScreenDragging = true;
        this.lastScreenX = x;
        this.lastScreenY = y;
      }
    };

    const onLookMove = (x, y) => {
      if (!this.isScreenDragging || !this.gameScene) return;

      const dx = x - this.lastScreenX;
      const dy = y - this.lastScreenY;

      const sensitivity = 0.005;
      this.gameScene.yaw -= dx * sensitivity;
      this.gameScene.pitch -= dy * sensitivity;
      
      this.gameScene.pitch = Math.max(-Math.PI / 2.1, Math.min(Math.PI / 2.1, this.gameScene.pitch));

      this.gameScene.camera.quaternion.setFromEuler(new THREE.Euler(this.gameScene.pitch, this.gameScene.yaw, 0, 'YXZ'));

      this.lastScreenX = x;
      this.lastScreenY = y;
    };

    const onLookEnd = () => {
      this.isScreenDragging = false;
    };

    let initialPinchDistance = null;
    let initialFOV = null;

    canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        initialPinchDistance = Math.hypot(dx, dy);
        if (this.gameScene && this.gameScene.camera) {
          initialFOV = this.gameScene.camera.fov;
        }
        return;
      }
      
      if (e.touches[0].clientX < 150 && e.touches[0].clientY > window.innerHeight - 150) return;
      
      const touch = e.touches[0];
      onLookStart(touch.clientX, touch.clientY);
    }, { passive: false });

    canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && initialPinchDistance !== null && initialFOV !== null) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const newDist = Math.hypot(dx, dy);
        
        const ratio = newDist / initialPinchDistance;
        
        if (this.gameScene && this.gameScene.camera) {
          const targetFOV = initialFOV / ratio;
          this.gameScene.camera.fov = Math.max(25, Math.min(85, targetFOV));
          this.gameScene.camera.updateProjectionMatrix();
        }
        return;
      }

      const touch = e.touches[0];
      onLookMove(touch.clientX, touch.clientY);
    }, { passive: false });

    canvas.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) {
        initialPinchDistance = null;
        initialFOV = null;
      }
      onLookEnd();
    });

    canvas.addEventListener('mousedown', (e) => {
      onLookStart(e.clientX, e.clientY);
    });

    canvas.addEventListener('mousemove', (e) => {
      onLookMove(e.clientX, e.clientY);
    });

    window.addEventListener('mouseup', onLookEnd);
  }

  // --- AR MODE TOGGLE CONTROLLER ---
  async toggleARMode() {
    if (this.gamePhase !== 'PHASE1') return;
    
    this.arModeActive = !this.arModeActive;
    
    if (this.arModeActive) {
      this.arToggleBtn.textContent = 'AR 모드 전환 [ON]';
      this.arToggleBtn.classList.add('active');
      
      // Stop face tracking front webcam first to avoid hardware conflicts
      if (this.faceTracker) {
        this.faceTracker.stopCameraOnly();
      }

      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const videoEl = document.getElementById('ar-background-video');
          this.arBackgroundStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' }
          });
          videoEl.srcObject = this.arBackgroundStream;
          videoEl.play();
        }
      } catch (err) {
        console.warn('AR backdrop stream failed: ', err);
      }

      if (this.gameScene) {
        this.gameScene.toggleARMode(true);
      }
    } else {
      this.arToggleBtn.textContent = 'AR 모드 전환 [OFF]';
      this.arToggleBtn.classList.remove('active');
      
      if (this.arBackgroundStream) {
        this.arBackgroundStream.getTracks().forEach(track => track.stop());
        this.arBackgroundStream = null;
      }
      document.getElementById('ar-background-video').srcObject = null;

      // Restart front-facing camera for face tracking
      if (this.faceTracker) {
        this.faceTracker.restartCameraOnly();
      }

      if (this.gameScene) {
        this.gameScene.toggleARMode(false);
      }
    }
  }

  // --- MEDIAPIPE PIP FACE AND MIC TRACKING ---
  startFaceAndAudioTracking() {
    this.faceTracker = new MediaPipeFaceTracker(
      this.pipVideo,
      this.pipCanvas,
      (amount) => this.increaseMentalStress(amount),
      (db) => this.updateMicLevelBar(db),
      (inst) => {}
    );

    this.faceTracker.start();
    
    // Fallback click on Slot 0 for manual testing
    document.getElementById('cam-slot-0').addEventListener('click', () => {
      this.increaseMentalStress(10); 
    });
  }

  updateMicLevelBar(db) {
    if (this.gamePhase !== 'PHASE1') return;
    const bar = document.getElementById('mic-level-bar');
    if (bar) {
      // db ranges from 0 to 80. Map 42dB - 68dB range to 0 - 100% progress
      const minDb = 42;
      const maxDb = 68;
      const pct = Math.min(Math.max((db - minDb) / (maxDb - minDb) * 100, 0), 100);
      bar.style.width = `${pct}%`;
    }
  }

  // --- VIRTUAL MULTIPLAYER BOTS STRESS TICKER ---
  startBotStressSimulation() {
    this.botStressInterval = setInterval(() => {
      if (this.gamePhase === 'END') return;

      // Update stress values on multi-cam feed for remote AI players
      multiCamSim.bots.forEach(bot => {
        if (!bot.dead) {
          // Keep bot stress relatively synced to player's mental panic state with jitter
          const baseStress = this.mentalStress * 0.85;
          const targetStress = Math.min(100, Math.max(0, baseStress + (Math.random() - 0.4) * 15));
          
          multiCamSim.updateBotStress(bot.id, targetStress);

          // Simulate accidental bot deaths if their stress levels hit 92%
          if (targetStress > 92 && Math.random() < 0.08) {
            multiCamSim.setBotDead(bot.id, true);
            this.chatEngine.addMessage(-1, 'SYSTEM', `${bot.name}님의 신호가 해제되었습니다. [NO SIGNAL]`, false);
          }
        }
      });
    }, 2000);
  }

  increaseMentalStress(amount) {
    if (this.gamePhase === 'END') return;

    this.mentalStress = Math.min(this.mentalStress + amount * 0.08, 100);

    // Sync stress value to 3D scene shaders
    if (this.gameScene) {
      this.gameScene.stressLevel = this.mentalStress;
    }

    // Sync glitch static strength to remote bot feeds
    multiCamSim.glitchIntensity = this.mentalStress / 100.0;

    // Update text labels
    document.getElementById('ecg-mental-text').textContent = `MY STRESS: ${Math.floor(this.mentalStress)}%`;
    document.getElementById('player-stress-status').textContent = `STRESS: ${Math.floor(this.mentalStress)}%`;
    
    const calculatedHeartbeat = Math.floor(72 + (this.mentalStress / 100) * 98);
    document.getElementById('ecg-rate-text').textContent = `HR: ${calculatedHeartbeat} BPM`;

    // Speed up procedural heartbeat
    audioSynth.updateHeartbeatBPM(calculatedHeartbeat);

    // Trigger ghostly spatial whispers when stress is above 50%
    if (this.mentalStress >= 50) {
      audioSynth.startHorrorWhispers();
    } else {
      audioSynth.stopHorrorWhispers();
    }

    // Trigger flatline game over if stress hits 100%
    if (this.mentalStress >= 100) {
      this.triggerHeartAttackGameOver();
    }
  }

  // --- REAL-TIME ECG EEG SCRIBE OSCILLOSCOPE GRAPH ---
  startECGMonitor() {
    if (!this.ecgCtx) return;

    const w = 220;
    const h = 30;
    const ctx = this.ecgCtx;
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#39ff14';
    ctx.shadowBlur = 3;
    ctx.shadowColor = '#39ff14';

    let points = [];
    for (let i = 0; i < w; i++) {
      points.push(h / 2);
    }

    let cycleTimer = 0;

    const ecgLoop = () => {
      if (this.gamePhase === 'END' || !this.ecgCtx) return;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#020603';
      ctx.fillRect(0, 0, w, h);

      const bpm = audioSynth.heartbeatBpm;
      const cycleLen = (60.0 / bpm) * 60; 

      cycleTimer++;
      let currentVal = h / 2;

      if (cycleTimer >= cycleLen) {
        cycleTimer = 0;
      }
      
      const phase = cycleTimer / cycleLen;
      if (phase > 0.1 && phase < 0.15) {
        currentVal = h / 2 - 3;
      } else if (phase >= 0.15 && phase < 0.18) {
        currentVal = h / 2 + 2;
      } else if (phase >= 0.18 && phase < 0.22) {
        currentVal = h / 2 - 12; // R peak
      } else if (phase >= 0.22 && phase < 0.26) {
        currentVal = h / 2 + 5;
      } else if (phase >= 0.26 && phase < 0.32) {
        currentVal = h / 2 - 4;
      }

      points.shift();
      points.push(currentVal);

      ctx.beginPath();
      ctx.moveTo(0, points[0]);
      for (let i = 1; i < w; i++) {
        ctx.lineTo(i, points[i]);
      }
      ctx.stroke();

      this.ecgAnimationId = requestAnimationFrame(ecgLoop);
    };

    ecgLoop();
  }

  // --- HEART ATTACK GAME OVER SEQUENCE ---
  triggerHeartAttackGameOver() {
    this.gamePhase = 'END';
    this.stopTimer();

    if (this.radarAnimationId) {
      cancelAnimationFrame(this.radarAnimationId);
      this.radarAnimationId = null;
    }
    if (this.ecgAnimationId) {
      cancelAnimationFrame(this.ecgAnimationId);
      this.ecgAnimationId = null;
    }

    if (this.botStressInterval) {
      clearInterval(this.botStressInterval);
      this.botStressInterval = null;
    }

    // Stop camera streams
    if (this.faceTracker) {
      this.faceTracker.stop();
      this.faceTracker = null;
    }
    if (this.handsTracker) {
      this.handsTracker.stop();
      this.handsTracker = null;
    }
    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach(t => t.stop());
      this.cameraStream = null;
    }
    if (this.arBackgroundStream) {
      this.arBackgroundStream.getTracks().forEach(t => t.stop());
      this.arBackgroundStream = null;
    }

    multiCamSim.stop();
    audioSynth.stop();
    audioSynth.stopAllSpatial();

    // Play high-pitch flatline beep (410Hz oscillator tone) for 2.5 seconds
    const flatBeep = audioSynth.ctx.createOscillator();
    flatBeep.type = 'sine';
    flatBeep.frequency.setValueAtTime(410, audioSynth.ctx.currentTime);
    const flatGain = audioSynth.ctx.createGain();
    flatGain.gain.setValueAtTime(0.65, audioSynth.ctx.currentTime);
    
    flatBeep.connect(flatGain);
    flatGain.connect(audioSynth.ctx.destination);
    flatBeep.start();
    flatBeep.stop(audioSynth.ctx.currentTime + 2.5);

    if (this.gameScene) {
      this.gameScene.spikeGlitch(25.0);
    }

    this.hudOverlay.classList.remove('active');
    document.exitPointerLock();

    setTimeout(() => {
      const titleEl = document.getElementById('end-title');
      const subtitleEl = document.getElementById('end-subtitle');
      const logEl = document.getElementById('end-details-log');

      titleEl.textContent = 'HEART ATTACK';
      titleEl.className = 'end-title-text lose';
      subtitleEl.textContent = '⚠️ 과도한 놀람과 비명으로 인해 심장마비사 하였습니다.';
      
      logEl.innerHTML = `
        <div class="timeline-step">
          <span class="timeline-time">[사망 분석]</span>
          <span class="timeline-desc">최종 측정 심박수: 170 BPM 초과. <br>
          MediaPipe 안면 랜드마크 분석결과 극심한 충격 표정이 감지되었으며, 마이크 센서에 한계 데시벨 이상의 비명 소동이 기록되었습니다. 
          오컬트 저주 에너지가 심장 평형 상태를 해제하여 평평선(Flatline)에 도달하였습니다.</span>
        </div>
      `;

      this.endScreen.classList.remove('hidden');
    }, 2000);
  }

  // --- WEBRTC SCANNER ---
  async onCardInteract(cardId) {
    if (this.gamePhase !== 'PHASE1') return;
    if (gameState.players[0].cardId) {
      this.chatEngine.addMessage(-1, 'SYSTEM', '이미 단서를 확보하였습니다. 지목된 단서 주파수는 인벤토리에 보존되어 있습니다.', false);
      return;
    }

    if (this.gameScene) {
      this.gameScene.triggerJumpscare();
    }

    document.exitPointerLock();

    setTimeout(() => {
      this.cameraOverlay.classList.remove('hidden');
      this.progressFill.style.width = '0%';
      this.fallbackActive = false;
      
      this.activateScanFallback(cardId);
    }, 1200); 
  }

  activateScanFallback(cardId) {
    this.fallbackActive = true;
    this.fallbackProgress = 0;
    this.progressFill.style.width = '0%';
    this.scannerInstruction.innerHTML = '🖐️ [단서 동기화 대기]: 화면을 꾹 누르고 있거나 스페이스바[Space]를 누르고 계십시오.';
    
    this.activeFallbackCardId = cardId;
  }

  startHoldScan(e) {
    if (e) {
      if (e.code === 'Space' && e.repeat) return; // Ignore repeat fires when holding spacebar
      e.preventDefault();
    }
    if (!this.fallbackActive) return;
    
    // Stop decay when pressing down
    if (this.decayInterval) {
      clearInterval(this.decayInterval);
      this.decayInterval = null;
    }
    if (this.holdScanInterval) return;

    this.scannerInstruction.innerHTML = '⚡ 단서 동기화 진행 중... 떼지 말고 꾹 누르십시오.';

    this.holdScanInterval = setInterval(() => {
      // Expression / Scream check
      const gapingMouth = (this.faceTracker && this.faceTracker.lastMouthRatio > 0.16) || (this.faceTracker && this.faceTracker.screamDetected);
      
      if (gapingMouth) {
        this.fallbackProgress = Math.max(0, this.fallbackProgress - 15);
        this.progressFill.style.width = `${Math.min(Math.floor(this.fallbackProgress), 100)}%`;
        this.scannerInstruction.innerHTML = '<span style="color:#ff3333; font-weight:bold; animation: blink 0.5s step-start infinite;">⚠️ [ 동기화 노이즈 간섭 발생! 침착하십시오! ]</span>';
        if (this.gameScene) {
          this.gameScene.spikeGlitch(7.5);
        }
        return;
      }

      this.fallbackProgress += 6.5; // ~1.5 seconds to complete
      const currentPct = Math.min(Math.floor(this.fallbackProgress), 100);
      this.progressFill.style.width = `${currentPct}%`;

      if (Math.random() < 0.22) {
        audioSynth.playScanSuccessBeep();
      }

      if (this.fallbackProgress >= 100) {
        this.stopHoldScan();
        this.fallbackActive = false;
        setTimeout(() => {
          this.finalizeScannedCard(this.activeFallbackCardId || 'A');
        }, 300);
      }
    }, 100);
  }

  stopHoldScan() {
    if (this.holdScanInterval) {
      clearInterval(this.holdScanInterval);
      this.holdScanInterval = null;
    }
    if (this.fallbackActive) {
      this.scannerInstruction.innerHTML = '🖐️ [단서 분석 대기]: 화면을 꾹 누르고 있거나 스페이스바[Space]를 누르고 계십시오.';
      
      // Start smooth decay back to 0%
      if (this.decayInterval) clearInterval(this.decayInterval);
      this.decayInterval = setInterval(() => {
        if (this.fallbackProgress > 0) {
          this.fallbackProgress = Math.max(0, this.fallbackProgress - 8.0);
          this.progressFill.style.width = `${Math.floor(this.fallbackProgress)}%`;
        } else {
          clearInterval(this.decayInterval);
          this.decayInterval = null;
        }
      }, 50);
    }
  }

  finalizeScannedCard(cardId) {
    this.fallbackActive = false;

    if (!cardId) {
      const nextCard = Object.keys(gameState.cardsCollected).find(k => !gameState.cardsCollected[k]);
      cardId = nextCard || 'A';
    }

    audioSynth.playScanSuccessBeep();

    // 2. Determine Jumpscare vs 3D Inspect Viewer (33% Ghost Jumpscare / 67% 3D Inspect View, Max 1 Jumpscare)
    const triggerGhost = (Math.random() < 0.33) && !this.jumpscareTriggered;

    if (triggerGhost) {
      this.jumpscareTriggered = true; // Block further jumpscares
      this.cameraOverlay.classList.add('hidden');
      if (this.gameScene) {
        this.gameScene.canvas.requestPointerLock();
        this.gameScene.triggerJumpscare();
      }
      this.applyCardCollectionState(cardId);
    } else {
      // 3D Inspect triggers - Hide the retro oscilloscope wave screen
      if (this.signalContainer) this.signalContainer.style.opacity = '0';
      this.progressFill.parentElement.style.opacity = '0';

      if (this.gameScene) {
        this.gameScene.show3DInspectItem(cardId);
      }

      // Assign card state and immediately play matching clue audio loop!
      const result = gameState.assignCardToPlayer(0, cardId);
      this.myRoleInfo = result;
      if (this.gameScene) {
        this.gameScene.removeCardGlobally(cardId);
      }
      
      document.getElementById('my-shoes-mesh').textContent = result.shoes;
      
      this.inventoryStatus.classList.add('hidden');
      this.inventoryDetails.classList.remove('hidden');
      this.invRoleTitle.textContent = `역할: ${result.role}`;
      this.invMeshDesc.textContent = `식별 메쉬: ${result.shoes}`;
      this.invAudioDesc.textContent = result.audioDesc;

      // Play clue audio track simultaneously during 3D model rotation inspect
      this.playPrivateAudio(result.audioId);

      const itemNameMap = { A: '녹슨 옛날 열쇠', B: '피 묻은 가위', C: '낡은 카세트테이프', D: '깨진 회색 찻잔', E: '가죽 다이어리' };
      const itemName = itemNameMap[cardId] || '미상의 단서';

      this.scannerInstruction.innerHTML = `<span style="color:#39ff14; font-weight:bold; font-size:1.1rem; animation: pulse 1.5s infinite;">🔍 단서 분석 완료: [ ${itemName} ]</span><br><span style="color:#cccccc; font-size:0.85rem;">(화면을 클릭하거나 E 키를 눌러 획득을 완료하십시오.)</span>`;
      
      window.inspectingMode = true;
      window.inspectingCardId = cardId;
    }
  }

  // Helper to bundle state modifications for scanned card
  applyCardCollectionState(cardId) {
    const result = gameState.assignCardToPlayer(0, cardId);
    if (result) {
      this.myRoleInfo = result;
      if (this.gameScene) {
        this.gameScene.removeCardGlobally(cardId);
      }
      
      document.getElementById('my-shoes-mesh').textContent = result.shoes;
      
      this.inventoryStatus.classList.add('hidden');
      this.inventoryDetails.classList.remove('hidden');
      this.invRoleTitle.textContent = `역할: ${result.role}`;
      this.invMeshDesc.textContent = `식별 메쉬: ${result.shoes}`;
      this.invAudioDesc.textContent = result.audioDesc;

      this.playPrivateAudio(result.audioId);

      if (this.gameScene) {
        this.gameScene.setFlashlight(false);
      }
      this.guidanceDisplay.textContent = '⚠️ 단서 동기화: 전파 방해로 인해 5초간 전등이 암전됩니다. 사운드를 감상하십시오.';
      
      if (result.isWet && this.gameScene) {
        this.gameScene.triggerWetShaderEffect();
      }

      setTimeout(() => {
        if (this.gamePhase === 'PHASE1' && this.gameScene) {
          this.gameScene.setFlashlight(true);
          this.guidanceDisplay.textContent = '단서 동기화 완료. 전등이 복구되었습니다. 탐색을 계속하십시오.';
        }
      }, 5000);

      if (gameState.allCardsCollected()) {
        setTimeout(() => {
          this.startPhase2();
        }, 4000);
      }
    }
  }

  close3DInspectView() {
    if (!window.inspectingMode) return;
    
    // Clear 3D model
    if (this.gameScene) {
      this.gameScene.hide3DInspectItem();
      this.gameScene.canvas.requestPointerLock();
    }

    // Reset styles - Restore oscilloscope wave screen visibility
    if (this.signalContainer) this.signalContainer.style.opacity = '1';
    this.progressFill.parentElement.style.opacity = '1';

    // Apply flashlight blackout transition for 5 seconds
    if (this.gameScene) {
      this.gameScene.setFlashlight(false);
    }
    this.guidanceDisplay.textContent = '⚠️ 단서 동기화: 전파 방해로 인해 5초간 전등이 암전됩니다. 사운드를 감상하십시오.';
    
    if (this.myRoleInfo && this.myRoleInfo.isWet && this.gameScene) {
      this.gameScene.triggerWetShaderEffect();
    }

    setTimeout(() => {
      if (this.gamePhase === 'PHASE1' && this.gameScene) {
        this.gameScene.setFlashlight(true);
        this.guidanceDisplay.textContent = '단서 동기화 완료. 전등이 복구되었습니다. 탐색을 계속하십시오.';
      }
    }, 5000);

    if (gameState.allCardsCollected()) {
      setTimeout(() => {
        this.startPhase2();
      }, 4000);
    }

    // Close overlay
    this.cameraOverlay.classList.add('hidden');
    window.inspectingMode = false;
  }

  playPrivateAudio(audioId) {
    this.playPrivateAudioBtn.textContent = '■ 단서 소리 중지';
    this.playPrivateAudioBtn.classList.add('playing');
    this.audioWave.classList.add('active');
    
    if (audioId === 'Audio_300_Window') audioSynth.playWindowLoop(0.75);
    else if (audioId === 'Audio_310_Forest') audioSynth.playForestLoop(0.75);
    else if (audioId === 'Audio_330_Stairs') audioSynth.playStairsLoop(0.75);
    else if (audioId === 'Audio_340_Entrance') audioSynth.playEntranceLoop(0.75); // Play clue Card E
    else if (audioId === 'Audio_Master_Timeline') audioSynth.playMasterTimeline(0.75);
  }

  togglePrivateAudio() {
    if (!this.myRoleInfo) return;
    
    if (this.playPrivateAudioBtn.classList.contains('playing')) {
      audioSynth.stopClue();
      this.playPrivateAudioBtn.textContent = '▶ 단서 소리 듣기';
      this.playPrivateAudioBtn.classList.remove('playing');
      this.audioWave.classList.remove('active');
    } else {
      this.playPrivateAudio(this.myRoleInfo.audioId);
    }
  }

  downloadClueWavFile(cardId) {
    if (!cardId) return;

    // Find the button to show feedback
    let activeBtn = null;
    if (this.downloadModal && !this.downloadModal.classList.contains('hidden')) {
      activeBtn = this.downloadModal.querySelector(`.download-clue-btn[data-card="${cardId}"]`);
    } else {
      activeBtn = this.downloadInventoryAudioBtn;
    }

    const originalText = activeBtn ? activeBtn.textContent : '';
    if (activeBtn) {
      activeBtn.textContent = '⏳ 내보내는 중...';
      activeBtn.style.pointerEvents = 'none';
      activeBtn.style.opacity = '0.7';
    }

    // Call ProceduralAudioEngine rendering method
    audioSynth.renderWavFile(cardId).then(buffer => {
      const blob = new Blob([buffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      const nameMap = { 
        A: 'Rusty_Key_ZoneA', 
        B: 'Bloody_Scissors_ZoneB', 
        C: 'Cassette_Tape_Killer_ZoneC', 
        D: 'Broken_Teacup_ZoneD', 
        E: 'Leather_Diary_ZoneE' 
      };
      a.download = `Namsan_1993_Clue_${nameMap[cardId] || cardId}.wav`;
      
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      if (activeBtn) {
        activeBtn.textContent = originalText;
        activeBtn.style.pointerEvents = 'auto';
        activeBtn.style.opacity = '1';
      }
    }).catch(err => {
      console.error(err);
      alert('오디오 내보내기 실패: ' + err.message);
      if (activeBtn) {
        activeBtn.textContent = originalText;
        activeBtn.style.pointerEvents = 'auto';
        activeBtn.style.opacity = '1';
      }
    });
  }

  triggerCapture() {
    // Play camera shutter sound
    audioSynth.playCameraShutterSound();

    // Trigger flash screen overlay animation
    const flash = document.getElementById('camera-flash');
    if (flash) {
      flash.classList.remove('hidden');
      flash.classList.add('flash-active');
      
      // Force repaint
      flash.offsetHeight;

      setTimeout(() => {
        flash.classList.remove('flash-active');
        setTimeout(() => {
          flash.classList.add('hidden');
        }, 150);
      }, 40);
    }

    // Capture WebGL rendering context
    const canvas = document.getElementById('game-canvas');
    if (canvas && this.gameScene) {
      try {
        // Re-render immediately to guarantee preserveDrawingBuffer holds the active view
        this.gameScene.renderer.render(this.gameScene.scene, this.gameScene.camera);
        
        const dataUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `Namsan_1993_Capture_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch (err) {
        console.error('Screenshot capture failed: ', err);
      }
    }
  }

  startPhase2() {
    if (this.gamePhase !== 'PHASE1') return;
    this.gamePhase = 'PHASE2';
    
    // Hide mic indicator bar in Phase 2
    const micHud = document.getElementById('mic-level-container');
    if (micHud) micHud.style.display = 'none';

    // Restore hidden HUD panels for deduction
    document.querySelectorAll('.hidden-phase1').forEach(el => {
      el.classList.remove('hidden-phase1');
    });

    const multiCamPanel = document.getElementById('multi-cam-grid-panel');
    if (multiCamPanel) multiCamPanel.classList.remove('minimal-hud');

    if (this.botLootInterval) {
      clearTimeout(this.botLootInterval);
    }

    audioSynth.stopAllSpatial();
    
    if (this.radarAnimationId) {
      cancelAnimationFrame(this.radarAnimationId);
      this.radarAnimationId = null;
    }

    this.forceDistributeRemainingCards();

    this.gameScene.teleportToChair(0);
    this.gameScene.setFlashlight(false);
    this.gameScene.setLoungeLights(false);

    this.gameScene.moveSpeed = 0.0; 

    this.phaseNameDisplay.textContent = 'PHASE 2: 낮 - 사운드 브레이크다운';
    this.timerDisplay.textContent = '10:00';
    this.currentTimer = this.phase2Duration;

    this.chatContainer.classList.remove('hidden');
    this.chatEngine.clearChat();

    const header = this.chatContainer.querySelector('.chat-header');
    if (!document.getElementById('bypass-vote-btn')) {
      const voteBtn = document.createElement('button');
      voteBtn.id = 'bypass-vote-btn';
      voteBtn.className = 'retro-btn';
      voteBtn.style.padding = '2px 8px';
      voteBtn.style.fontSize = '0.75rem';
      voteBtn.style.marginLeft = '15px';
      voteBtn.style.border = '1px solid var(--neon-amber)';
      voteBtn.style.color = 'var(--neon-amber)';
      voteBtn.style.backgroundColor = 'transparent';
      voteBtn.innerHTML = '투표 개시';
      voteBtn.addEventListener('click', () => this.startPhase3());
      header.appendChild(voteBtn);
    }

    this.guidanceDisplay.textContent = '⚠️ 완전 암흑 상태. 대화 검열을 피해 의성어와 순서로 타임라인을 대조하십시오.';

    this.startTimer(() => {
      this.startPhase3();
    });

    this.chatEngine.startAIDialogueLoop();
  }

  forceDistributeRemainingCards() {
    gameState.players.forEach(p => {
      if (!p.cardId) {
        const uncollected = Object.keys(gameState.cardsCollected).filter(k => !gameState.cardsCollected[k]);
        if (uncollected.length > 0) {
          const card = uncollected[0];
          gameState.assignCardToPlayer(p.id, card);
          this.gameScene.removeCardGlobally(card);
          
          const isKiller = p.id === gameState.getKiller()?.id;
          const displayShoes = isKiller ? '젖은 고무 슬리퍼' : '건조한 신발';
          
          const elementId = p.id === 0 ? 'my-shoes-mesh' : `ai${p.id}-shoes-mesh`;
          const listEl = document.getElementById(elementId);
          if (listEl) {
            listEl.textContent = displayShoes;
          }
        }
      }
    });
  }

  startPhase3() {
    if (this.gamePhase !== 'PHASE2') return;
    this.gamePhase = 'PHASE3';

    this.stopTimer();
    this.chatEngine.stopAIDialogueLoop();
    audioSynth.stop();

    this.chatContainer.classList.add('hidden');

    this.gameScene.setFlashlight(true);
    this.gameScene.flashlight.angle = Math.PI / 18;
    this.gameScene.flashlight.intensity = 5.0;

    this.phaseNameDisplay.textContent = 'PHASE 3: 투표 - 신체 검사 개시';
    this.guidanceDisplay.textContent = '의심되는 플레이어의 의자 방향을 바라보고 클릭하여 손전등 투표를 완료하십시오.';
    this.timerDisplay.textContent = 'VOTE';

    const handleVoteClick = () => {
      if (this.gamePhase !== 'PHASE3') return;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(0, 0), this.gameScene.camera);

      const intersectChairs = this.gameScene.chairs.map((c, idx) => {
        const boxGeo = new THREE.BoxGeometry(1.5, 2.0, 1.5);
        const boxMat = new THREE.MeshBasicMaterial({ visible: false });
        const boxMesh = new THREE.Mesh(boxGeo, boxMat);
        boxMesh.position.copy(c.position).y += 1.0;
        boxMesh.userData = { playerId: idx };
        this.gameScene.scene.add(boxMesh);
        return boxMesh;
      });

      const intersects = raycaster.intersectObjects(intersectChairs);
      if (intersects.length > 0) {
        const votedId = intersects[0].object.userData.playerId;
        intersectChairs.forEach(mesh => this.gameScene.scene.remove(mesh));
        window.removeEventListener('click', handleVoteClick);
        this.processVoteResults(votedId);
      }
    };

    setTimeout(() => {
      window.addEventListener('click', handleVoteClick);
    }, 1000);
  }

  processVoteResults(playerVotedId) {
    this.gamePhase = 'END';
    this.hudOverlay.classList.remove('active');
    
    document.exitPointerLock();

    const killer = gameState.getKiller();
    const accomplice = gameState.getAccomplice();
    const votedPlayer = gameState.players.find(p => p.id === playerVotedId);

    const titleEl = document.getElementById('end-title');
    const subtitleEl = document.getElementById('end-subtitle');
    const logEl = document.getElementById('end-details-log');
    
    let isWin = false;

    if (votedPlayer && votedPlayer.cardId === 'C') {
      isWin = true;
      titleEl.textContent = 'INVESTIGATORS WIN';
      titleEl.className = 'end-title-text win';
      subtitleEl.textContent = `처형자(${votedPlayer.name}) 검거 완료.`;
      
      confetti({
        particleCount: 150,
        spread: 80,
        origin: { y: 0.6 }
      });
    } else {
      isWin = false;
      titleEl.textContent = 'CULTISTS WIN';
      titleEl.className = 'end-title-text lose';
      
      const votedName = votedPlayer ? votedPlayer.name : '시간 초과';
      subtitleEl.textContent = `사이비 처형자가 탈출했습니다. (지목된 대상: ${votedName})`;
    }

    let logsHtml = `
      <div class="timeline-step">
        <span class="timeline-time">[03:00]</span> 
        <span class="timeline-desc">반지하 창문 구역: 철창 뒤에서 기분 나쁜 쇠 긁기("서걱... 서걱...")에 이어 "쾅! 탕!" 격렬한 강타음 발생. 
        <strong>(담당: ${gameState.players.find(p => p.cardId === 'A')?.name})</strong></span>
      </div>
      <div class="timeline-step">
        <span class="timeline-time">[03:10]</span> 
        <span class="timeline-desc">나무 숲길 구역: 빽빽한 낙엽길 위를 질질 끄는 무거운 고무 발소리("지익- 잘칵-")가 멀어짐. 
        <strong>(담당: ${gameState.players.find(p => p.cardId === 'B')?.name})</strong></span>
      </div>
      <div class="timeline-step">
        <span class="timeline-time">[03:20]</span> 
        <span class="timeline-desc">작은 연못 구역: 연못 물가에서 격렬한 물 튀김 소리("팍! 푸하악!")와 익사 질식음("꼬르륵... 읍..."). 옷자락이 강제로 찢기며 단추들이 우수수 튕겨나감("투두둑... 팅!"). 
        <strong>(처형자: ${killer?.name})</strong></span>
      </div>
      <div class="timeline-step">
        <span class="timeline-time">[03:30]</span> 
        <span class="timeline-desc">철제 계단 구역: 범인이 젖은 슬리퍼를 신은 채 철제 계단단을 무겁게 뛰어올라 도망침("캉! 캉! 캉!") 마지막에 쿵 떨어짐. 
        <strong>(담당: ${gameState.players.find(p => p.cardId === 'D')?.name})</strong></span>
      </div>
      <div class="timeline-step">
        <span class="timeline-time">[03:40]</span> 
        <span class="timeline-desc">지하 입구 복도 구역: 대리석 복도를 가죽 단화 굽이 또각또각 걷고("또각... 또각..."), 이어 무겁고 거대한 나무 문이 쿵 닫히며 덜컹거림. 
        <strong>(담당: ${gameState.players.find(p => p.cardId === 'E')?.name})</strong></span>
      </div>
    `;

    if (gameState.useAccomplice && accomplice) {
      logsHtml += `
        <div class="timeline-step" style="margin-top: 15px; border-top: 1px dashed rgba(76, 175, 80, 0.4); padding-top: 10px;">
          <span class="timeline-time">[변형 정보]</span>
          <span class="timeline-desc">이 판은 공범 모드가 활성화되었습니다. 
          <strong>${accomplice.name}</strong>님이 사이비 처형자의 조력자였습니다.</span>
        </div>
      `;
    }

    logEl.innerHTML = logsHtml;
    this.endScreen.classList.remove('hidden');
  }

  startTimer(onComplete) {
    this.stopTimer();

    this.timerInterval = setInterval(() => {
      this.currentTimer--;

      const mins = Math.floor(this.currentTimer / 60).toString().padStart(2, '0');
      const secs = (this.currentTimer % 60).toString().padStart(2, '0');
      this.timerDisplay.textContent = `${mins}:${secs}`;

      if (this.currentTimer <= 0) {
        this.stopTimer();
        onComplete();
      }
    }, 1000);
  }

  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  resetGame() {
    // Hide mic indicator bar
    const micHud = document.getElementById('mic-level-container');
    if (micHud) micHud.style.display = 'none';

    const multiCamPanel = document.getElementById('multi-cam-grid-panel');
    if (multiCamPanel) multiCamPanel.classList.remove('minimal-hud');

    gameState.reset();
    this.jumpscareTriggered = false;
    audioSynth.stop();
    audioSynth.stopClue();
    audioSynth.stopAllSpatial();
    multiCamSim.stop();
    this.myRoleInfo = null;

    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach(track => track.stop());
      this.cameraStream = null;
    }
    if (this.handsTracker) {
      this.handsTracker.stop();
      this.handsTracker = null;
    }
    if (this.faceTracker) {
      this.faceTracker.stop();
      this.faceTracker = null;
    }
    if (this.arBackgroundStream) {
      this.arBackgroundStream.getTracks().forEach(track => track.stop());
      this.arBackgroundStream = null;
    }
    document.getElementById('ar-background-video').srcObject = null;
    document.getElementById('ar-background-video').style.display = 'none';

    document.getElementById('my-shoes-mesh').textContent = '-';
    document.getElementById('ai1-shoes-mesh').textContent = '-';
    document.getElementById('ai2-shoes-mesh').textContent = '-';
    document.getElementById('ai3-shoes-mesh').textContent = '-';
    document.getElementById('ai4-shoes-mesh').textContent = '-';

    this.inventoryStatus.classList.remove('hidden');
    this.inventoryDetails.classList.add('hidden');
    this.playPrivateAudioBtn.textContent = '▶ 단서 소리 듣기';
    this.playPrivateAudioBtn.classList.remove('playing');
    this.audioWave.classList.remove('active');

    // Reset slot styles
    for (let i = 1; i <= 4; i++) {
      const slot = document.getElementById(`cam-slot-${i}`);
      if (slot) slot.classList.remove('no-signal');
    }

    if (this.gameScene) {
      this.gameScene.isLocked = false;
      this.gameScene.setFlashlight(false);
      
      const canvas = document.getElementById('game-canvas');
      const parent = canvas.parentNode;
      const newCanvas = canvas.cloneNode(true);
      parent.replaceChild(newCanvas, canvas);
      
      this.gameScene = null;
    }

    if (this.radarAnimationId) {
      cancelAnimationFrame(this.radarAnimationId);
      this.radarAnimationId = null;
    }
    if (this.ecgAnimationId) {
      cancelAnimationFrame(this.ecgAnimationId);
      this.ecgAnimationId = null;
    }
    if (this.botStressInterval) {
      clearInterval(this.botStressInterval);
      this.botStressInterval = null;
    }

    this.endScreen.classList.add('hidden');
    this.lobbyScreen.classList.remove('hidden');
    this.cameraOverlay.classList.add('hidden');
    this.fallbackActive = false;
    
    this.arModeActive = false;
    this.arToggleBtn.textContent = 'AR 모드 전환 [OFF]';
    this.arToggleBtn.classList.remove('active');

    window.touchMoving = false;
    window.touchMoveVector = null;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.gameController = new GameController();
});

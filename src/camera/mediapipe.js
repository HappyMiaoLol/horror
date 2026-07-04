// MediaPipe Hands Gesture Tracking Module
// Wraps CDN MediaPipe initialization, landmark canvas skeletal rendering, and the Grab-to-Release gestural detection algorithm.

export class MediaPipeHandsTracker {
  constructor(videoElement, canvasElement, onProgressUpdate, onInstructionUpdate) {
    this.video = videoElement;
    this.canvas = canvasElement;
    this.ctx = this.canvas.getContext('2d');
    
    this.onProgressUpdate = onProgressUpdate; // Callback to add scanner progress %
    this.onInstructionUpdate = onInstructionUpdate; // Callback to guide user in scan HUD

    this.hands = null;
    this.camera = null;
    
    // Grab-to-Release motion sequence state machine
    // 0: Wait for Open Hand, 1: Hand Closed (Grabbed), 2: Hand Opened again (Released -> Scanned!)
    this.gestureState = 0;
    this.scanProgress = 0;
    this.isTracking = false;

    this.init();
  }

  init() {
    // Check if CDN loaded MediaPipe Hands successfully
    if (typeof window.Hands === 'undefined') {
      console.error('MediaPipe Hands is not loaded from CDN.');
      return;
    }

    this.hands = new window.Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    this.hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    this.hands.onResults((results) => this.processLandmarks(results));
  }

  // Start feed capturing
  async start() {
    if (!this.hands) return false;
    this.scanProgress = 0;
    this.gestureState = 0;
    this.isTracking = true;
    this.onInstructionUpdate('🖐️ 카메라를 향해 손바닥을 펼치십시오.');

    try {
      // Use CameraUtils if loaded, otherwise run custom requestAnimFrame video loops
      if (window.Camera) {
        this.camera = new window.Camera(this.video, {
          onFrame: async () => {
            if (this.isTracking) {
              await this.hands.send({ image: this.video });
            }
          },
          width: 320,
          height: 290
        });
        await this.camera.start();
        return true;
      }
    } catch (e) {
      console.error('Failed starting MediaPipe camera: ', e);
    }
    return false;
  }

  // Stop tracking and clean up camera streams
  stop() {
    this.isTracking = false;
    if (this.camera) {
      try {
        this.camera.stop();
      } catch (e) {
        console.warn("MediaPipe camera stop fail:", e);
      }
      this.camera = null;
    }
    
    // Explicitly shut down video track streams to release hardware lock and prevent background loop fires
    if (this.video && this.video.srcObject) {
      const stream = this.video.srcObject;
      if (stream && typeof stream.getTracks === 'function') {
        stream.getTracks().forEach(track => {
          try { track.stop(); } catch (e) {}
        });
      }
      this.video.srcObject = null;
    }
    
    // Clear canvas
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // --- MOTION GESTURE RECOGNITION ENGINE (Palm detection auto-scan) ---
  processLandmarks(results) {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      if (this.scanProgress < 100) {
        this.onInstructionUpdate('⚠️ 손이 감지되지 않았습니다. 손바닥을 비추십시오.');
        this.onProgressUpdate(this.scanProgress, false, false);
      }
      return;
    }

    const landmarks = results.multiHandLandmarks[0];
    this.drawHandSkeleton(landmarks);

    const isOpen = this.isOpenHand(landmarks);
    const isClosed = this.isFist(landmarks);

    if (isOpen) {
      this.scanProgress += 2.2; // Smooth charge rate (~35% progress increment per second)
      const currentPct = Math.min(Math.floor(this.scanProgress), 100);
      this.onProgressUpdate(currentPct, isOpen, false);
      
      if (currentPct < 100) {
        this.onInstructionUpdate(`🖐️ 손바닥 감지됨... 단서 분석 중 (${currentPct}%)`);
        if (Math.random() < 0.15) {
          audioSynth.playScanSuccessBeep();
        }
      } else {
        this.onInstructionUpdate('✅ 동기화 완료! 단서를 획득하였습니다.');
      }
    } else {
      this.onInstructionUpdate('🖐️ 손바닥을 활짝 펼쳐서 카메라에 비추어 주세요.');
      this.onProgressUpdate(this.scanProgress, false, false);
    }
  }

  // Finger tracking mathematics (comparing fingertip Y-axis relative to knuckle Y-axis)
  isOpenHand(landmarks) {
    // Knuckles (MCP joints)
    const mcpY = [landmarks[5].y, landmarks[9].y, landmarks[13].y, landmarks[17].y];
    // Fingertips (Tip joints)
    const tipY = [landmarks[8].y, landmarks[12].y, landmarks[16].y, landmarks[20].y];

    // In normalized coords, 0 is top of screen, 1 is bottom. Open fingers have Y tips < Y knuckles
    let openCount = 0;
    for (let i = 0; i < 4; i++) {
      if (tipY[i] < mcpY[i] - 0.05) {
        openCount++;
      }
    }
    return openCount >= 3;
  }

  isFist(landmarks) {
    const mcpY = [landmarks[5].y, landmarks[9].y, landmarks[13].y, landmarks[17].y];
    const tipY = [landmarks[8].y, landmarks[12].y, landmarks[16].y, landmarks[20].y];

    // Closed fist has tips folded in (highly sensitive grab)
    let closedCount = 0;
    for (let i = 0; i < 4; i++) {
      if (tipY[i] > mcpY[i] - 0.045) {
        closedCount++;
      }
    }
    return closedCount >= 3;
  }

  // --- CRT GREEN SKELETON DRAWER ---
  drawHandSkeleton(landmarks) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.strokeStyle = '#39ff14';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#ffb300';
    ctx.shadowBlur = 8;
    ctx.shadowColor = '#39ff14';

    // Connections map for hand skeleton joints
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4], // thumb
      [0, 5], [5, 6], [6, 7], [7, 8], // index
      [5, 9], [9, 10], [10, 11], [11, 12], // middle
      [9, 13], [13, 14], [14, 15], [15, 16], // ring
      [13, 17], [17, 18], [18, 19], [19, 20], // pinky
      [0, 17] // palm boundary
    ];

    // Draw connection lines
    connections.forEach(([from, to]) => {
      const pt1 = landmarks[from];
      const pt2 = landmarks[to];

      ctx.beginPath();
      // Mirror horizontal coordinates to align with video transform
      ctx.moveTo((1 - pt1.x) * w, pt1.y * h);
      ctx.lineTo((1 - pt2.x) * w, pt2.y * h);
      ctx.stroke();
    });

    // Draw joint dots
    landmarks.forEach((pt) => {
      ctx.beginPath();
      ctx.arc((1 - pt.x) * w, pt.y * h, 4, 0, 2 * Math.PI);
      ctx.fill();
    });

    // Reset shadow values for next draw runs
    ctx.shadowBlur = 0;
  }
}
export default MediaPipeHandsTracker;

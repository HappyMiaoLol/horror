// MediaPipe Face Mesh & Microphone Decibel Sound Detector
// Processes real-time camera frames to draw facial landmarks and calculates mouth openness and scream decibels.

export class MediaPipeFaceTracker {
  constructor(videoElement, canvasElement, onStressIncrease, onVolumeUpdate, onInstUpdate) {
    this.video = videoElement;
    this.canvas = canvasElement;
    this.ctx = this.canvas.getContext('2d');
    
    this.onStressIncrease = onStressIncrease; // Callback to add stress level (Mental/Heart Rate %)
    this.onVolumeUpdate = onVolumeUpdate;     // Callback to update raw microphone decibels on HUD
    this.onInstUpdate = onInstUpdate;

    this.faceMesh = null;
    this.camera = null;
    this.isTracking = false;

    // Exposed emotion states for matching interactions
    this.lastMouthRatio = 0.0;
    this.screamDetected = false;

    // Mic decibel sensor variables
    this.audioContext = null;
    this.analyser = null;
    this.micStream = null;
    this.dataArray = null;

    this.init();
  }

  init() {
    if (typeof window.FaceMesh === 'undefined') {
      console.error('MediaPipe FaceMesh not loaded from CDN.');
      return;
    }

    this.faceMesh = new window.FaceMesh({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
    });

    this.faceMesh.setOptions({
      maxNumFaces: 1,
      refineLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    this.faceMesh.onResults((results) => this.processFaceResults(results));
  }

  async start() {
    if (!this.faceMesh) return false;
    this.isTracking = true;

    // 1. Request Webcam Media Stream
    try {
      if (window.Camera) {
        this.camera = new window.Camera(this.video, {
          onFrame: async () => {
            if (this.isTracking) {
              await this.faceMesh.send({ image: this.video });
            }
          },
          width: 140,
          height: 110
        });
        await this.camera.start();
      }
    } catch (e) {
      console.warn('PIP Webcam failed for face tracking: ', e);
    }

    // 2. Request Microphone Media Stream and bind decibel AudioAnalyser
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      
      const source = this.audioContext.createMediaStreamSource(this.micStream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      
      source.connect(this.analyser);
      
      const bufferLength = this.analyser.frequencyBinCount;
      this.dataArray = new Uint8Array(bufferLength);
      
      this.startMicMonitor();
    } catch (err) {
      console.warn('Microphone stream rejected or failed: ', err);
    }

    return true;
  }

  stopCameraOnly() {
    if (this.camera) {
      try { this.camera.stop(); } catch(e) {}
      this.camera = null;
    }
  }

  async restartCameraOnly() {
    if (!this.isTracking || !this.faceMesh) return;
    this.stopCameraOnly();
    try {
      if (window.Camera) {
        this.camera = new window.Camera(this.video, {
          onFrame: async () => {
            if (this.isTracking) {
              await this.faceMesh.send({ image: this.video });
            }
          },
          width: 140,
          height: 110,
          facingMode: 'user'
        });
        await this.camera.start();
      }
    } catch (e) {
      console.warn('Failed restarting front camera for face tracking: ', e);
    }
  }

  stop() {
    this.isTracking = false;
    
    this.stopCameraOnly();

    if (this.micStream) {
      this.micStream.getTracks().forEach(track => track.stop());
      this.micStream = null;
    }

    if (this.audioContext) {
      try { this.audioContext.close(); } catch(e) {}
      this.audioContext = null;
    }

    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // --- AUDIO DECIBEL MONITORING LOOP ---
  startMicMonitor() {
    const checkMic = () => {
      if (!this.isTracking || !this.analyser) return;

      this.analyser.getByteFrequencyData(this.dataArray);
      
      // Calculate Root Mean Square (RMS) volume level
      let sum = 0;
      for (let i = 0; i < this.dataArray.length; i++) {
        sum += this.dataArray[i] * this.dataArray[i];
      }
      const rms = Math.sqrt(sum / this.dataArray.length);
      
      // Map to approximate Decibels
      const db = 20 * Math.log10(rms || 1);

      // Trigger volume indicator hook on HUD
      if (this.onVolumeUpdate) {
        this.onVolumeUpdate(db);
      }

      // Decibel threshold for screaming (65 dB)
      if (db > 68) {
        this.screamDetected = true;
        
        // Player screamed! Double stress impact (12% increase per tick)
        this.onStressIncrease(12);
        this.onInstUpdate('🔊 비명이 감지되었습니다! 심박수가 가속됩니다!');
      } else {
        this.screamDetected = false;
      }

      setTimeout(checkMic, 120); // Faster tracking interval for better responsiveness
    };

    checkMic();
  }

  // --- FACIAL LANDMARK EXPRESSION DETECTION ---
  processFaceResults(results) {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) {
      return;
    }

    const landmarks = results.multiFaceLandmarks[0];
    this.drawFaceMesh(landmarks);

    // Mouth openness detection (Calculate vertical ratio between lip landmarks 13, 14 vs forehead 10, chin 152)
    const lipTop = landmarks[13];
    const lipBottom = landmarks[14];
    const forehead = landmarks[10];
    const chin = landmarks[152];

    const verticalLipDist = Math.abs(lipTop.y - lipBottom.y);
    const headScale = Math.abs(forehead.y - chin.y);

    const mouthRatio = verticalLipDist / (headScale || 1);
    this.lastMouthRatio = mouthRatio;

    // Threshold ratio for mouth gaping shock expression (Mouth ratio > 0.16)
    if (mouthRatio > 0.16) {
      // Gaping mouth detected: player is shocked! (6% increase per frame trigger)
      this.onStressIncrease(6);
      this.onInstUpdate('😱 놀람 감지! 심장 박동 주파수가 요동칩니다.');
    }
  }

  // --- CRT GREEN FACE MESH DRAWER ---
  drawFaceMesh(landmarks) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.fillStyle = '#39ff14';
    ctx.shadowBlur = 3;
    ctx.shadowColor = '#39ff14';

    // Draw subset of face landmarks (lips, eyes outline) to save performance and render retro wireframes
    const landmarkIndexes = [
      0, 13, 14, 17, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95, 105, 107, 
      267, 269, 270, 291, 308, 310, 311, 312, 314, 317, 318, 321, 324, 334, 336,
      33, 133, 159, 144, 362, 263, 386, 373 // Eyes outline
    ];

    landmarkIndexes.forEach((idx) => {
      const pt = landmarks[idx];
      if (pt) {
        ctx.beginPath();
        // Mirror coordinates for visual comfort
        ctx.arc((1 - pt.x) * w, pt.y * h, 1.2, 0, 2 * Math.PI);
        ctx.fill();
      }
    });

    ctx.shadowBlur = 0;
  }
}
export default MediaPipeFaceTracker;

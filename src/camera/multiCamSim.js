// Multi-Player Remote Video Cam Simulator
// Generates simulated real-time WebRTC streams for AI agents using 2D Canvas rendering.
// Displays moving facial vector grids, CRT noise static, and signal loss states.

export class MultiCamSimulator {
  constructor() {
    this.canvases = [];
    this.ctxs = [];
    this.animationId = null;
    
    // Virtual state registers for 4 remote agents (Im, Park, Choi, Kim)
    this.bots = [
      { id: 1, name: '임형사', stress: 0, headOffset: 0, blinkTimer: 0, mouthSize: 0, dead: false },
      { id: 2, name: '박기자', stress: 0, headOffset: 0.5, blinkTimer: 0, mouthSize: 0, dead: false },
      { id: 3, name: '최학자', stress: 0, headOffset: 1.2, blinkTimer: 0, mouthSize: 0, dead: false },
      { id: 4, name: '김요원', stress: 0, headOffset: 2.0, blinkTimer: 0, mouthSize: 0, dead: false }
    ];
    
    this.glitchIntensity = 0.0;
    this.active = false;
  }

  init() {
    this.canvases = [
      document.getElementById('bot-cam-1'),
      document.getElementById('bot-cam-2'),
      document.getElementById('bot-cam-3'),
      document.getElementById('bot-cam-4')
    ];
    
    this.ctxs = this.canvases.map(canvas => canvas ? canvas.getContext('2d') : null);
  }

  start() {
    this.init();
    this.active = true;
    this.loop();
  }

  stop() {
    this.active = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  // Set specific bot to DEAD state (triggers CCTV [NO SIGNAL] layout overlay)
  setBotDead(botId, isDead = true) {
    const bot = this.bots.find(b => b.id === botId);
    if (bot) {
      bot.dead = isDead;
      const slot = document.getElementById(`cam-slot-${botId}`);
      if (slot) {
        if (isDead) {
          slot.classList.add('no-signal');
          document.getElementById(`bot${botId}-stress-status`).textContent = 'OFFLINE';
        } else {
          slot.classList.remove('no-signal');
        }
      }
    }
  }

  updateBotStress(botId, stressVal) {
    const bot = this.bots.find(b => b.id === botId);
    if (bot && !bot.dead) {
      bot.stress = Math.min(100, Math.max(0, stressVal));
      const statusEl = document.getElementById(`bot${botId}-stress-status`);
      if (statusEl) {
        statusEl.textContent = `STRESS: ${Math.floor(bot.stress)}%`;
      }
    }
  }

  loop() {
    if (!this.active) return;
    
    const time = Date.now() * 0.001;

    this.bots.forEach((bot, idx) => {
      const ctx = this.ctxs[idx];
      const canvas = this.canvases[idx];
      
      if (!ctx || !canvas || bot.dead) return;

      const w = canvas.width;
      const h = canvas.height;

      // 1. Draw CCTV CRT Noise Static Background
      ctx.fillStyle = '#010502';
      ctx.fillRect(0, 0, w, h);

      // Procedural pixel noise grains
      const imgData = ctx.createImageData(w, h);
      const data = imgData.data;
      const noiseStrength = 15 + (this.glitchIntensity * 60) + (bot.stress * 0.3);

      for (let i = 0; i < data.length; i += 4) {
        const grain = (Math.random() - 0.5) * noiseStrength;
        data[i] = 57 + grain;      // R (Green tinted)
        data[i + 1] = 255 + grain;  // G
        data[i + 2] = 20 + grain;   // B
        data[i + 3] = 24 + Math.random() * 20; // low alpha
      }
      ctx.putImageData(imgData, 0, 0);

      // Draw running horizontal scanlines
      ctx.strokeStyle = 'rgba(57, 255, 20, 0.06)';
      ctx.lineWidth = 1;
      const lineY = (time * 25) % h;
      ctx.beginPath();
      ctx.moveTo(0, lineY);
      ctx.lineTo(w, lineY);
      ctx.stroke();

      // Horizontal glitch lines when player stress rises
      if (this.glitchIntensity > 0.1 || Math.random() < 0.04) {
        ctx.fillStyle = 'rgba(57, 255, 20, 0.4)';
        const glitchY = Math.random() * h;
        const glitchH = 2 + Math.random() * 4;
        ctx.fillRect(0, glitchY, w, glitchH);
      }

      // 2. Scribe face vector grids (facial mesh mask overlay)
      ctx.strokeStyle = '#39ff14';
      ctx.lineWidth = 1.2;
      ctx.shadowBlur = 2;
      ctx.shadowColor = '#39ff14';

      // Periodic head tilt movements (LFO)
      const headTilt = Math.sin(time * 0.8 + bot.headOffset) * 6;
      const headX = w / 2 + Math.cos(time * 0.5 + bot.headOffset) * 4;
      const headY = h / 2 - 2;

      // Draw Head Circle
      ctx.beginPath();
      ctx.ellipse(headX, headY, 16, 20, (headTilt * Math.PI) / 180, 0, 2 * Math.PI);
      ctx.stroke();

      // Eye positions
      const eyeL = { x: headX - 5.5, y: headY - 4 };
      const eyeR = { x: headX + 5.5, y: headY - 4 };

      // Eye blink calculations (blink for 0.1s every 2.5s)
      const isBlinking = (Math.floor(time + bot.headOffset) % 3 === 0) && ((time * 10) % 30 < 2);

      if (isBlinking) {
        // Draw closed eyes (flat horizontal lines)
        ctx.beginPath();
        ctx.moveTo(eyeL.x - 3, eyeL.y); ctx.lineTo(eyeL.x + 3, eyeL.y);
        ctx.moveTo(eyeR.x - 3, eyeR.y); ctx.lineTo(eyeR.x + 3, eyeR.y);
        ctx.stroke();
      } else {
        // Draw open eyes
        ctx.beginPath();
        ctx.arc(eyeL.x, eyeL.y, 2, 0, 2 * Math.PI);
        ctx.arc(eyeR.x, eyeR.y, 2, 0, 2 * Math.PI);
        ctx.stroke();
      }

      // Nose
      ctx.beginPath();
      ctx.moveTo(headX, headY - 1);
      ctx.lineTo(headX - 1.5, headY + 3);
      ctx.lineTo(headX + 1.5, headY + 3);
      ctx.closePath();
      ctx.stroke();

      // Mouth movements (Speaks periodically if in Phase 2)
      const isSpeaking = (Math.floor(time * 1.5 + bot.headOffset) % 4 < 2);
      const mouthOpenness = isSpeaking ? 3 + Math.sin(time * 12) * 2.5 : 0;

      ctx.beginPath();
      if (mouthOpenness > 0.5) {
        ctx.ellipse(headX, headY + 8, 4, mouthOpenness, 0, 0, 2 * Math.PI);
      } else {
        ctx.moveTo(headX - 4, headY + 8);
        ctx.lineTo(headX + 4, headY + 8);
      }
      ctx.stroke();

      // Wireframe chin lines (CCTV grid atmosphere)
      ctx.strokeStyle = 'rgba(57, 255, 20, 0.25)';
      ctx.beginPath();
      ctx.moveTo(headX - 16, headY);
      ctx.lineTo(headX, headY + 20);
      ctx.lineTo(headX + 16, headY);
      ctx.stroke();

      ctx.shadowBlur = 0;
    });

    this.animationId = requestAnimationFrame(() => this.loop());
  }
}

export const multiCamSim = new MultiCamSimulator();
export default multiCamSim;

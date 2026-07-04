// Procedural Audio Engine using Web Audio API
// Generates realistic horror sound effects programmatically to eliminate dependencies on external asset files.
// Integrates 3D spatial audio mapping (PannerNode) and a 4-channel Feedback Delay Network (FDN) Reverb for surround acoustics.
// Implements Dolby Atmos-like 3D HRTF elevation acoustics and dynamic sound trajectories.

import * as THREE from 'three';

class ProceduralAudioEngine {
  constructor() {
    this.ctx = null;
    this.activeNodes = [];
    this.isPlaying = false;
    this.loopInterval = null;

    // Dedicated Clue Audio Track Channel
    this.clueInterval = null;
    this.clueNodes = [];
    this.cluePlaying = false;

    // Spatial Audio management
    this.spatialSources = {};
    
    // FDN Reverb System Nodes
    this.reverbInput = null;
    this.reverbDryWet = null;

    // Heartbeat Loop variables
    this.heartbeatTimer = null;
    this.heartbeatBpm = 72;
    this.isHeartbeatPlaying = false;

    // Horror Whisper loop properties
    this.whisperPanner = null;
    this.whisperInterval = null;
    this.whisperAngle = 0;
  }

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    if (!this.reverbInput) {
      this.buildFDNReverb();
    }
  }

  // --- 4-CHANNEL FEEDBACK DELAY NETWORK (FDN) REVERB ---
  buildFDNReverb() {
    const ctx = this.ctx;
    
    this.reverbInput = ctx.createGain();
    this.reverbDryWet = ctx.createGain();
    this.reverbDryWet.gain.setValueAtTime(0.35, ctx.currentTime);

    const delayTimes = [0.031, 0.047, 0.067, 0.089]; 
    const delays = [];
    const feedbackGains = [];

    for (let i = 0; i < 4; i++) {
      const d = ctx.createDelay(0.5);
      d.delayTime.setValueAtTime(delayTimes[i], ctx.currentTime);
      
      const fg = ctx.createGain();
      fg.gain.setValueAtTime(0.48, ctx.currentTime);

      delays.push(d);
      feedbackGains.push(fg);
    }

    for (let i = 0; i < 4; i++) {
      this.reverbInput.connect(delays[i]);
    }

    for (let i = 0; i < 4; i++) {
      delays[i].connect(feedbackGains[i]);
      
      feedbackGains[i].connect(delays[(i + 1) % 4]);
      feedbackGains[i].connect(delays[(i + 2) % 4]);
      
      feedbackGains[i].connect(this.reverbDryWet);
    }

    this.reverbDryWet.connect(ctx.destination);
    this.activeNodes.push(this.reverbInput, this.reverbDryWet, ...delays, ...feedbackGains);
  }

  createNoiseBuffer() {
    if (!this.ctx) return null;
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  playFilteredNoise(time, duration, startFreq, endFreq, Q, gainVal, destination = null) {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(Q, time);
    filter.frequency.setValueAtTime(startFreq, time);
    if (startFreq !== endFreq) {
      filter.frequency.exponentialRampToValueAtTime(endFreq, time + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(gainVal, time + 0.05);
    gain.gain.setValueAtTime(gainVal, time + duration - 0.05);
    gain.gain.linearRampToValueAtTime(0, time + duration);

    noise.connect(filter);
    filter.connect(gain);
    
    gain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      gain.connect(this.reverbInput);
    }

    noise.start(time);
    noise.stop(time + duration);

    this.activeNodes.push(noise, filter, gain);
  }

  startWind() {
    this.init();
    const ctx = this.ctx;
    
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3.0, ctx.currentTime);
    
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, ctx.currentTime);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    
    if (this.reverbInput) {
      gain.connect(this.reverbInput);
    }

    noise.start(0);
    this.activeNodes.push(noise, filter, gain);

    const windSweep = () => {
      if (!this.isPlaying && this.activeNodes.indexOf(noise) === -1) return;
      const t = ctx.currentTime;
      const targetFreq = 150 + Math.random() * 600;
      const sweepTime = 2 + Math.random() * 3;
      filter.frequency.exponentialRampToValueAtTime(targetFreq, t + sweepTime);
      gain.gain.linearRampToValueAtTime(0.04 + Math.random() * 0.08, t + sweepTime);
      setTimeout(windSweep, sweepTime * 1000);
    };
    windSweep();
  }

  synthScrape(time, duration, volume = 0.5, destination = null) {
    const ctx = this.ctx;
    
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(12.0, time);
    
    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(1000, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    
    const half = duration / 2;
    gain.gain.linearRampToValueAtTime(volume, time + 0.1);
    filter.frequency.setValueAtTime(1200, time);
    filter.frequency.linearRampToValueAtTime(1500, time + half - 0.1);
    gain.gain.setValueAtTime(volume, time + half - 0.1);
    gain.gain.linearRampToValueAtTime(0, time + half);
    
    const start2 = time + half + 0.05;
    gain.gain.linearRampToValueAtTime(volume * 0.8, start2 + 0.1);
    filter.frequency.setValueAtTime(1100, start2);
    filter.frequency.linearRampToValueAtTime(1300, time + duration - 0.1);
    gain.gain.setValueAtTime(volume * 0.8, time + duration - 0.1);
    gain.gain.linearRampToValueAtTime(0, time + duration);

    noise.connect(hpFilter);
    hpFilter.connect(filter);
    filter.connect(gain);
    
    gain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      gain.connect(this.reverbInput);
    }

    noise.start(time);
    noise.stop(time + duration);
    this.activeNodes.push(noise, filter, hpFilter, gain);
  }

  synthMetalSlam(time, volume = 1.0, destination = null) {
    const ctx = this.ctx;
    
    const freqs = [110, 185, 290, 420, 750, 1100, 1800];
    const oscs = [];
    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(0, time);
    mainGain.gain.linearRampToValueAtTime(volume, time + 0.01);
    mainGain.gain.exponentialRampToValueAtTime(0.001, time + 2.5);

    const distortion = ctx.createWaveShaper();
    const makeDistortionCurve = (amount = 20) => {
      const k = typeof amount === 'number' ? amount : 50;
      const n_samples = 44100;
      const curve = new Float32Array(n_samples);
      const deg = Math.PI / 180;
      for (let i = 0 ; i < n_samples; ++i ) {
        const x = (i * 2) / n_samples - 1;
        curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
      }
      return curve;
    };
    distortion.curve = makeDistortionCurve(35);
    distortion.oversample = '4x';

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(350, time);
    filter.Q.setValueAtTime(1.5, time);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, time);
      
      const oscGain = ctx.createGain();
      const decay = 2.0 / (idx + 1);
      oscGain.gain.setValueAtTime(0.15, time);
      oscGain.gain.exponentialRampToValueAtTime(0.001, time + decay);

      osc.connect(oscGain);
      oscGain.connect(distortion);
      oscs.push(osc);
    });

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(volume * 0.7, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);
    
    noise.connect(noiseGain);
    noiseGain.connect(mainGain);

    distortion.connect(filter);
    filter.connect(mainGain);
    
    mainGain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      mainGain.connect(this.reverbInput);
    }

    oscs.forEach(osc => osc.start(time));
    noise.start(time);

    oscs.forEach(osc => osc.stop(time + 2.5));
    noise.stop(time + 2.5);

    this.activeNodes.push(...oscs, noise, mainGain, distortion, filter, noiseGain);
  }

  synthWoodFootstep(time, volume = 0.5, destination = null) {
    const ctx = this.ctx;

    const dragNoise = ctx.createBufferSource();
    dragNoise.buffer = this.createNoiseBuffer();
    const dragGain = ctx.createGain();
    const dragFilter = ctx.createBiquadFilter();
    dragFilter.type = 'lowpass';
    dragFilter.frequency.setValueAtTime(250, time);
    dragFilter.frequency.linearRampToValueAtTime(150, time + 0.4);

    dragGain.gain.setValueAtTime(0, time);
    dragGain.gain.linearRampToValueAtTime(volume * 0.5, time + 0.1);
    dragGain.gain.linearRampToValueAtTime(0, time + 0.4);

    dragNoise.connect(dragFilter);
    dragFilter.connect(dragGain);
    
    dragGain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      dragGain.connect(this.reverbInput);
    }
    
    dragNoise.start(time);
    dragNoise.stop(time + 0.4);

    const creakOsc = ctx.createOscillator();
    creakOsc.type = 'triangle';
    creakOsc.frequency.setValueAtTime(450, time + 0.15);
    creakOsc.frequency.exponentialRampToValueAtTime(280, time + 0.35);

    const creakGain = ctx.createGain();
    creakGain.gain.setValueAtTime(0, time);
    creakGain.gain.setValueAtTime(volume * 0.4, time + 0.15);
    creakGain.gain.exponentialRampToValueAtTime(0.001, time + 0.4);

    const creakFilter = ctx.createBiquadFilter();
    creakFilter.type = 'bandpass';
    creakFilter.Q.setValueAtTime(4, time);
    creakFilter.frequency.setValueAtTime(350, time);

    creakOsc.connect(creakFilter);
    creakFilter.connect(creakGain);
    
    creakGain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      creakGain.connect(this.reverbInput);
    }

    creakOsc.start(time + 0.15);
    creakOsc.stop(time + 0.4);

    this.activeNodes.push(dragNoise, dragGain, dragFilter, creakOsc, creakGain, creakFilter);
  }

  synthMetalStep(time, volume = 0.6, destination = null) {
    const ctx = this.ctx;
    
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, time);
    osc.frequency.exponentialRampToValueAtTime(80, time + 0.25);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(450, time);
    filter.Q.setValueAtTime(3.0, time);

    const resonance = ctx.createOscillator();
    resonance.type = 'sine';
    resonance.frequency.setValueAtTime(620, time);

    const resGain = ctx.createGain();
    resGain.gain.setValueAtTime(volume * 0.3, time);
    resGain.gain.exponentialRampToValueAtTime(0.001, time + 0.35);

    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(volume, time);
    mainGain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'highpass';
    noiseFilter.frequency.setValueAtTime(800, time);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(volume * 0.4, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);

    osc.connect(filter);
    filter.connect(mainGain);

    resonance.connect(resGain);
    resGain.connect(mainGain);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(mainGain);

    mainGain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      mainGain.connect(this.reverbInput);
    }

    osc.start(time);
    resonance.start(time);
    noise.start(time);

    osc.stop(time + 0.4);
    resonance.stop(time + 0.4);
    noise.stop(time + 0.4);

    this.activeNodes.push(osc, filter, resonance, resGain, mainGain, noise, noiseFilter, noiseGain);
  }

  synthLeatherHeelsStep(time, volume = 0.58, destination = null) {
    const ctx = this.ctx;
    
    // High resonant frequency for sharp leather shoe click on marble floor
    const clickOsc = ctx.createOscillator();
    clickOsc.type = 'sine';
    clickOsc.frequency.setValueAtTime(950, time);
    clickOsc.frequency.exponentialRampToValueAtTime(320, time + 0.08);

    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(volume, time);
    clickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);

    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(140, time);
    bodyOsc.frequency.linearRampToValueAtTime(70, time + 0.16);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(volume * 0.6, time);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

    clickOsc.connect(clickGain);
    bodyOsc.connect(bodyGain);
    
    clickGain.connect(destination || ctx.destination);
    bodyGain.connect(destination || ctx.destination);
    
    if (this.reverbInput && destination) {
      clickGain.connect(this.reverbInput);
      bodyGain.connect(this.reverbInput);
    }

    clickOsc.start(time);
    bodyOsc.start(time);
    clickOsc.stop(time + 0.15);
    bodyOsc.stop(time + 0.22);

    this.activeNodes.push(clickOsc, clickGain, bodyOsc, bodyGain);
  }

  synthHeavyThud(time, volume = 1.0, destination = null) {
    const ctx = this.ctx;
    
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(75, time);
    osc.frequency.exponentialRampToValueAtTime(35, time + 0.4);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.5);

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(100, time);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(volume * 0.6, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.35);

    osc.connect(gain);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(gain);

    gain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      gain.connect(this.reverbInput);
    }

    osc.start(time);
    noise.start(time);

    osc.stop(time + 0.6);
    noise.stop(time + 0.6);

    this.activeNodes.push(osc, gain, noise, filter, noiseGain);
  }

  synthSplash(time, volume = 1.0, destination = null) {
    const ctx = this.ctx;

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.5, time);
    filter.frequency.setValueAtTime(800, time);
    filter.frequency.exponentialRampToValueAtTime(200, time + 1.2);

    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(250, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 1.5);

    noise.connect(hpFilter);
    hpFilter.connect(filter);
    filter.connect(gain);
    
    gain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      gain.connect(this.reverbInput);
    }

    noise.start(time);
    noise.stop(time + 1.5);

    this.activeNodes.push(noise, filter, hpFilter, gain);
  }

  synthBubbles(time, duration, volume = 0.6, destination = null) {
    const ctx = this.ctx;
    const end = time + duration;

    let bubbleTime = time;
    while (bubbleTime < end - 0.15) {
      const bOsc = ctx.createOscillator();
      bOsc.type = 'sine';
      
      const startFreq = 150 + Math.random() * 200;
      const endFreq = startFreq + 180 + Math.random() * 120;
      const bDuration = 0.08 + Math.random() * 0.07;

      bOsc.frequency.setValueAtTime(startFreq, bubbleTime);
      bOsc.frequency.exponentialRampToValueAtTime(endFreq, bubbleTime + bDuration);

      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0, bubbleTime);
      bGain.gain.linearRampToValueAtTime(volume * 0.4, bubbleTime + 0.02);
      bGain.gain.exponentialRampToValueAtTime(0.001, bubbleTime + bDuration);

      bOsc.connect(bGain);
      
      bGain.connect(destination || ctx.destination);
      if (this.reverbInput && destination) {
        bGain.connect(this.reverbInput);
      }

      bOsc.start(bubbleTime);
      bOsc.stop(bubbleTime + bDuration);

      this.activeNodes.push(bOsc, bGain);
      bubbleTime += 0.04 + Math.random() * 0.05;
    }

    const gurgleOsc = ctx.createOscillator();
    gurgleOsc.type = 'sawtooth';
    gurgleOsc.frequency.setValueAtTime(75, time);
    
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(140, time);

    const gurgleGain = ctx.createGain();
    gurgleGain.gain.setValueAtTime(0, time);
    gurgleGain.gain.linearRampToValueAtTime(volume * 0.3, time + 0.1);
    gurgleGain.gain.exponentialRampToValueAtTime(0.001, end);

    gurgleOsc.connect(filter);
    filter.connect(gurgleGain);
    
    gurgleGain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      gurgleGain.connect(this.reverbInput);
    }

    gurgleOsc.start(time);
    gurgleOsc.stop(end);
    this.activeNodes.push(gurgleOsc, filter, gurgleGain);
  }

  synthButtons(time, volume = 0.5, destination = null) {
    const ctx = this.ctx;

    const popInterval = 0.08;
    const numPops = 4;
    for (let i = 0; i < numPops; i++) {
      const popTime = time + i * popInterval;
      const popOsc = ctx.createOscillator();
      popOsc.type = 'sine';
      popOsc.frequency.setValueAtTime(400 - i * 50, popTime);
      
      const popGain = ctx.createGain();
      popGain.gain.setValueAtTime(volume * 0.6, popTime);
      popGain.gain.exponentialRampToValueAtTime(0.001, popTime + 0.04);

      popOsc.connect(popGain);
      
      popGain.connect(destination || ctx.destination);
      if (this.reverbInput && destination) {
        popGain.connect(this.reverbInput);
      }

      popOsc.start(popTime);
      popOsc.stop(popTime + 0.05);
      this.activeNodes.push(popOsc, popGain);
    }

    const tingTime = time + numPops * popInterval + 0.05;
    const tingOsc1 = ctx.createOscillator();
    const tingOsc2 = ctx.createOscillator();
    
    tingOsc1.type = 'sine';
    tingOsc1.frequency.setValueAtTime(2500, tingTime);
    tingOsc2.type = 'sine';
    tingOsc2.frequency.setValueAtTime(3200, tingTime);

    const tingGain = ctx.createGain();
    tingGain.gain.setValueAtTime(0, tingTime);
    tingGain.gain.linearRampToValueAtTime(volume * 0.7, tingTime + 0.005);
    tingGain.gain.exponentialRampToValueAtTime(0.001, tingTime + 1.2);

    tingOsc1.connect(tingGain);
    tingOsc2.connect(tingGain);
    
    tingGain.connect(destination || ctx.destination);
    if (this.reverbInput && destination) {
      tingGain.connect(this.reverbInput);
    }

    tingOsc1.start(tingTime);
    tingOsc2.start(tingTime);
    tingOsc1.stop(tingTime + 1.25);
    tingOsc2.stop(tingTime + 1.25);

    this.activeNodes.push(tingOsc1, tingOsc2, tingGain);
  }

  // --- PLAY LOOPS ---
  playWindowLoop(volume = 0.5, destination = null) {
    this.init();
    if (!destination) {
      this.stopClue();
      this.cluePlaying = true;
    } else {
      this.isPlaying = true;
    }

    const playSequence = () => {
      const t = this.ctx.currentTime;
      const preCount = this.activeNodes.length;

      this.synthScrape(t, 1.2, volume * 0.7, destination);
      this.synthScrape(t + 1.8, 1.2, volume * 0.7, destination);
      this.synthMetalSlam(t + 3.8, volume, destination);

      if (!destination) {
        const added = this.activeNodes.splice(preCount);
        this.clueNodes.push(...added);
      }
    };

    playSequence();
    const interval = setInterval(() => {
      if (!destination && this.cluePlaying) playSequence();
      else if (destination && this.isPlaying) playSequence();
    }, 8000);
    
    if (!destination) this.clueInterval = interval;
    return interval;
  }

  playForestLoop(volume = 0.5, destination = null) {
    this.init();
    if (!destination) {
      this.stopClue();
      this.cluePlaying = true;
    } else {
      this.isPlaying = true;
    }

    const playSequence = () => {
      const t = this.ctx.currentTime;
      const preCount = this.activeNodes.length;

      this.synthWoodFootstep(t, volume, destination);
      this.synthWoodFootstep(t + 0.9, volume * 0.9, destination);
      this.synthWoodFootstep(t + 2.0, volume, destination);
      this.synthWoodFootstep(t + 2.9, volume * 0.95, destination);

      if (!destination) {
        const added = this.activeNodes.splice(preCount);
        this.clueNodes.push(...added);
      }
    };

    playSequence();
    const interval = setInterval(() => {
      if (!destination && this.cluePlaying) playSequence();
      else if (destination && this.isPlaying) playSequence();
    }, 6000);
    
    if (!destination) this.clueInterval = interval;
    return interval;
  }

  playStairsLoop(volume = 0.5, destination = null) {
    this.init();
    if (!destination) {
      this.stopClue();
      this.cluePlaying = true;
    } else {
      this.isPlaying = true;
    }

    const playSequence = () => {
      const t = this.ctx.currentTime;
      const preCount = this.activeNodes.length;

      this.synthMetalStep(t, volume, destination);
      this.synthMetalStep(t + 0.25, volume * 0.95, destination);
      this.synthMetalStep(t + 0.5, volume, destination);
      this.synthMetalStep(t + 0.75, volume * 0.9, destination);
      this.synthMetalStep(t + 1.0, volume * 0.95, destination);
      this.synthMetalStep(t + 1.25, volume, destination);
      this.synthHeavyThud(t + 1.8, volume * 1.2, destination);

      if (!destination) {
        const added = this.activeNodes.splice(preCount);
        this.clueNodes.push(...added);
      }
    };

    playSequence();
    const interval = setInterval(() => {
      if (!destination && this.cluePlaying) playSequence();
      else if (destination && this.isPlaying) playSequence();
    }, 7000);
    
    if (!destination) this.clueInterval = interval;
    return interval;
  }

  playEntranceLoop(volume = 0.5, destination = null) {
    this.init();
    if (!destination) {
      this.stopClue();
      this.cluePlaying = true;
    } else {
      this.isPlaying = true;
    }

    const playSequence = () => {
      const t = this.ctx.currentTime;
      const preCount = this.activeNodes.length;

      this.synthLeatherHeelsStep(t, volume, destination);
      this.synthLeatherHeelsStep(t + 0.8, volume * 0.9, destination);
      this.synthLeatherHeelsStep(t + 1.6, volume, destination);
      this.synthHeavyThud(t + 2.8, volume * 1.25, destination);

      if (!destination) {
        const added = this.activeNodes.splice(preCount);
        this.clueNodes.push(...added);
      }
    };

    playSequence();
    const interval = setInterval(() => {
      if (!destination && this.cluePlaying) playSequence();
      else if (destination && this.isPlaying) playSequence();
    }, 5500);
    
    if (!destination) this.clueInterval = interval;
    return interval;
  }

  playMasterTimeline(volume = 0.5, destination = null) {
    this.init();
    if (!destination) {
      this.stopClue();
      this.cluePlaying = true;
    } else {
      this.isPlaying = true;
    }

    const playSequence = () => {
      const t = this.ctx.currentTime;
      const preCount = this.activeNodes.length;

      this.synthScrape(t, 1.0, volume * 0.5, destination);
      this.synthScrape(t + 1.2, 1.0, volume * 0.5, destination);
      this.synthMetalSlam(t + 2.6, volume * 0.7, destination);

      this.synthWoodFootstep(t + 4.0, volume * 0.7, destination);
      this.synthWoodFootstep(t + 4.8, volume * 0.6, destination);
      this.synthWoodFootstep(t + 5.8, volume * 0.7, destination);

      this.synthSplash(t + 7.5, volume * 1.1, destination);
      this.synthBubbles(t + 8.2, 3.8, volume * 0.9, destination);
      this.synthButtons(t + 10.0, volume * 0.85, destination);

      this.synthMetalStep(t + 13.0, volume * 0.85, destination);
      this.synthMetalStep(t + 13.8, volume * 0.8, destination);
      this.synthMetalStep(t + 14.8, volume * 0.75, destination);
      this.synthMetalStep(t + 15.8, volume * 0.7, destination);
      this.synthHeavyThud(t + 16.8, volume * 0.8, destination);
      
      this.synthLeatherHeelsStep(t + 18.0, volume * 0.8, destination);
      this.synthLeatherHeelsStep(t + 18.8, volume * 0.8, destination);

      if (!destination) {
        const added = this.activeNodes.splice(preCount);
        this.clueNodes.push(...added);
      }
    };

    playSequence();
    const interval = setInterval(() => {
      if (!destination && this.cluePlaying) playSequence();
      else if (destination && this.isPlaying) playSequence();
    }, 21000);
    
    if (!destination) this.clueInterval = interval;
    return interval;
  }

  // --- REAL-TIME 3D SPATIAL AUDIO MAPPING ---
  createSpatialSource(zoneId, x, y, z) {
    this.init();
    const ctx = this.ctx;

    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    
    // Dolby Atmos-like custom configurations
    panner.refDistance = 0.8; 
    panner.maxDistance = 25.0;
    panner.rolloffFactor = 2.4; 
    
    panner.positionX.setValueAtTime(x, ctx.currentTime);
    panner.positionY.setValueAtTime(y, ctx.currentTime);
    panner.positionZ.setValueAtTime(z, ctx.currentTime);

    let intervalId = null;
    if (zoneId === 'A') {
      intervalId = this.playWindowLoop(0.55, panner);
    } else if (zoneId === 'B') {
      intervalId = this.playForestLoop(0.55, panner);
    } else if (zoneId === 'D') {
      intervalId = this.playStairsLoop(0.55, panner);
    } else if (zoneId === 'E') {
      intervalId = this.playEntranceLoop(0.55, panner);
    } else if (zoneId === 'C') {
      const playPondLoop = () => {
        const t = ctx.currentTime;
        this.synthBubbles(t, 2.5, 0.5, panner);
        if (Math.random() < 0.3) {
          this.synthSplash(t + 2.8, 0.6, panner);
        }
      };
      playPondLoop();
      intervalId = setInterval(playPondLoop, 4500);
    }

    panner.connect(ctx.destination);
    if (this.reverbInput) {
      panner.connect(this.reverbInput);
    }

    this.spatialSources[zoneId] = {
      panner: panner,
      intervalId: intervalId
    };
  }

  updateSpatialSourcePosition(zoneId, x, y, z) {
    const src = this.spatialSources[zoneId];
    if (src && src.panner) {
      const t = this.ctx.currentTime;
      src.panner.positionX.setValueAtTime(x, t);
      src.panner.positionY.setValueAtTime(y, t);
      src.panner.positionZ.setValueAtTime(z, t);
    }
  }

  // --- ATMOS 3D LISTENER UPDATE ---
  updateListener(position, cameraRotation) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const listener = ctx.listener;
    const t = ctx.currentTime;

    // Apply look directions (pitch & yaw) from Camera rotation quaternion
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cameraRotation);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cameraRotation);

    if (listener.positionX) {
      listener.positionX.setValueAtTime(position.x, t);
      listener.positionY.setValueAtTime(position.y, t);
      listener.positionZ.setValueAtTime(position.z, t);
      listener.forwardX.setValueAtTime(forward.x, t);
      listener.forwardY.setValueAtTime(forward.y, t);
      listener.forwardZ.setValueAtTime(forward.z, t);
      listener.upX.setValueAtTime(up.x, t);
      listener.upY.setValueAtTime(up.y, t);
      listener.upZ.setValueAtTime(up.z, t);
    } else {
      listener.setPosition(position.x, position.y, position.z);
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  removeSpatialSource(zoneId) {
    const src = this.spatialSources[zoneId];
    if (src) {
      clearInterval(src.intervalId);
      try {
        src.panner.disconnect();
      } catch (e) {}
      delete this.spatialSources[zoneId];
    }
  }

  // --- SPECIAL SFX ---
  playScanSuccessBeep() {
    this.init();
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const playBeep = (startTime) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(950, startTime);
      osc.frequency.exponentialRampToValueAtTime(1900, startTime + 0.12);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.25, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.15);

      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(startTime);
      osc.stop(startTime + 0.16);
    };

    playBeep(t);
    playBeep(t + 0.18);
  }

  playGlitchAudio() {
    this.init();
    const ctx = this.ctx;
    const t = ctx.currentTime;
    
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();

    const filter = ctx.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.setValueAtTime(2000, t);
    filter.Q.setValueAtTime(5.0, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(t);
    noise.stop(t + 0.4);
  }

  playJumpscareScream() {
    this.init();
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const freqs = [880, 1150, 1550];
    const oscs = [];
    
    const screamerGain = ctx.createGain();
    screamerGain.gain.setValueAtTime(0, t);
    screamerGain.gain.linearRampToValueAtTime(1.8, t + 0.02); 
    screamerGain.gain.exponentialRampToValueAtTime(0.001, t + 1.25);

    const fmOsc = ctx.createOscillator();
    fmOsc.frequency.setValueAtTime(45, t);
    const fmGain = ctx.createGain();
    fmGain.gain.setValueAtTime(320, t);
    fmOsc.connect(fmGain);

    const dist = ctx.createWaveShaper();
    const makeDistCurve = () => {
      const n_samples = 44100;
      const curve = new Float32Array(n_samples);
      for (let i = 0; i < n_samples; ++i) {
        const x = (i * 2) / n_samples - 1;
        curve[i] = Math.tanh(x * 12); 
      }
      return curve;
    };
    dist.curve = makeDistCurve();
    dist.oversample = '4x';

    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(600, t);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(f, t);
      
      fmGain.connect(osc.frequency);
      
      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.4, t);
      oGain.gain.exponentialRampToValueAtTime(0.001, t + 1.2);

      osc.connect(oGain);
      oGain.connect(dist);
      oscs.push(osc);
    });

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer();
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.85, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    
    noise.connect(hpFilter);
    hpFilter.connect(noiseGain);
    noiseGain.connect(screamerGain);

    dist.connect(screamerGain);
    screamerGain.connect(ctx.destination);
    
    if (this.reverbInput) {
      screamerGain.connect(this.reverbInput);
    }

    fmOsc.start(t);
    oscs.forEach(osc => osc.start(t));
    noise.start(t);

    fmOsc.stop(t + 1.3);
    oscs.forEach(osc => osc.stop(t + 1.3));
    noise.stop(t + 1.3);

    this.activeNodes.push(fmOsc, fmGain, dist, hpFilter, ...oscs, noise, noiseGain, screamerGain);
  }

  // --- PROCEDURAL DYNAMIC HEARTBEAT LOOP ---
  startHeartbeatLoop() {
    this.init();
    if (this.isHeartbeatPlaying) return;
    this.isHeartbeatPlaying = true;
    
    const triggerHeartbeat = () => {
      if (!this.isHeartbeatPlaying) return;

      const t = this.ctx.currentTime;
      const bpm = this.heartbeatBpm;
      
      const playKick = (kickTime, vol) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(55, kickTime);
        osc.frequency.exponentialRampToValueAtTime(0.01, kickTime + 0.16);

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vol * 0.85, kickTime);
        gain.gain.exponentialRampToValueAtTime(0.001, kickTime + 0.15);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(90, kickTime);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(kickTime);
        osc.stop(kickTime + 0.18);
        this.activeNodes.push(osc, gain, filter);
      };

      playKick(t, 0.7); // lub
      playKick(t + 0.16, 0.55); // dub

      const intervalSec = 60.0 / bpm;
      this.heartbeatTimer = setTimeout(triggerHeartbeat, intervalSec * 1000);
    };

    triggerHeartbeat();
  }

  updateHeartbeatBPM(bpm) {
    this.heartbeatBpm = Math.max(50, Math.min(bpm, 180));
  }

  stopHeartbeatLoop() {
    this.isHeartbeatPlaying = false;
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // --- SURROUND HALLUCINATORY HORROR WHISPERS ---
  // Connects a PannerNode rotating continuously around the player's head playing procedural noise whisper sweeps
  // Upgraded to orbit in a 3D spiral (horizontal rotation + height elevation sine sweeps)
  startHorrorWhispers() {
    this.init();
    if (this.whisperInterval) return;

    const ctx = this.ctx;
    this.whisperPanner = ctx.createPanner();
    this.whisperPanner.panningModel = 'HRTF';
    this.whisperPanner.distanceModel = 'inverse';
    
    this.whisperPanner.connect(ctx.destination);
    if (this.reverbInput) {
      this.whisperPanner.connect(this.reverbInput);
    }

    this.whisperAngle = 0;
    
    const playWhisperSeq = () => {
      const t = ctx.currentTime;
      // Synthesize a sweeping resonant whistle
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(180, t);
      osc.frequency.exponentialRampToValueAtTime(900 + Math.random()*400, t + 1.2);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(15, t);
      filter.frequency.setValueAtTime(300, t);
      filter.frequency.exponentialRampToValueAtTime(700, t + 1.2);

      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer();
      
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.2);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.5);

      osc.connect(filter);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.whisperPanner);

      osc.start(t);
      noise.start(t);
      osc.stop(t + 1.6);
      noise.stop(t + 1.6);

      this.activeNodes.push(osc, noise, filter, gain);
    };

    // Rotate Panner coordinates around the listener's head in a 3D Spiral
    this.whisperInterval = setInterval(() => {
      this.whisperAngle += 0.14;
      const radius = 3.2;
      const x = Math.sin(this.whisperAngle) * radius;
      const z = Math.cos(this.whisperAngle) * radius;
      
      // Vertical Y-elevation swing to feel whispers sweeping overhead and under feet
      const y = Math.sin(this.whisperAngle * 0.4) * 2.2; 
      
      this.whisperPanner.positionX.setValueAtTime(x, ctx.currentTime);
      this.whisperPanner.positionY.setValueAtTime(y, ctx.currentTime);
      this.whisperPanner.positionZ.setValueAtTime(z, ctx.currentTime);

      if (Math.random() < 0.28) {
        playWhisperSeq();
      }
    }, 150);
  }

  stopHorrorWhispers() {
    if (this.whisperInterval) {
      clearInterval(this.whisperInterval);
      this.whisperInterval = null;
    }
    if (this.whisperPanner) {
      try {
        this.whisperPanner.disconnect();
      } catch(e) {}
      this.whisperPanner = null;
    }
  }

  stop() {
    this.isPlaying = false;
    this.stopHeartbeatLoop();
    this.stopHorrorWhispers();
    if (this.loopInterval) {
      clearInterval(this.loopInterval);
      this.loopInterval = null;
    }
    this.activeNodes.forEach(node => {
      try {
        node.stop();
      } catch (e) {}
      try {
        node.disconnect();
      } catch (e) {}
    });
    this.activeNodes = [];
    
    if (this.reverbInput) {
      this.activeNodes.push(this.reverbInput, this.reverbDryWet);
    }
  }

  stopClue() {
    this.cluePlaying = false;
    if (this.clueInterval) {
      clearInterval(this.clueInterval);
      this.clueInterval = null;
    }
    this.clueNodes.forEach(node => {
      try {
        node.stop();
      } catch (e) {}
      try {
        node.disconnect();
      } catch (e) {}
    });
    this.clueNodes = [];
  }

  stopAllSpatial() {
    Object.keys(this.spatialSources).forEach(k => this.removeSpatialSource(k));
    this.spatialSources = {};
  }

  async renderWavFile(cardId) {
    this.init();
    const originalCtx = this.ctx;
    const originalReverb = this.reverbInput;
    
    // Choose duration
    let duration = 6.0;
    if (cardId === 'A') duration = 5.0;
    else if (cardId === 'B') duration = 4.0;
    else if (cardId === 'C') duration = 20.0;
    else if (cardId === 'D') duration = 3.0;
    else if (cardId === 'E') duration = 4.0;

    const sampleRate = 44100;
    const offlineCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(
      1,
      sampleRate * duration,
      sampleRate
    );

    // Swap context temporarily and disable reverb connection to avoid DOMException
    this.ctx = offlineCtx;
    this.reverbInput = null;

    // Trigger the sequence at time 0
    if (cardId === 'A') {
      this.synthScrape(0, 1.2, 0.7 * 0.7, offlineCtx.destination);
      this.synthScrape(1.8, 1.2, 0.7 * 0.7, offlineCtx.destination);
      this.synthMetalSlam(3.8, 0.7, offlineCtx.destination);
    } else if (cardId === 'B') {
      this.synthWoodFootstep(0, 0.5, offlineCtx.destination);
      this.synthWoodFootstep(0.9, 0.5 * 0.9, offlineCtx.destination);
      this.synthWoodFootstep(2.0, 0.5, offlineCtx.destination);
      this.synthWoodFootstep(2.9, 0.5 * 0.95, offlineCtx.destination);
    } else if (cardId === 'C') {
      this.synthScrape(0, 1.0, 0.5 * 0.5, offlineCtx.destination);
      this.synthScrape(1.2, 1.0, 0.5 * 0.5, offlineCtx.destination);
      this.synthMetalSlam(2.6, 0.5 * 0.7, offlineCtx.destination);
      this.synthWoodFootstep(4.0, 0.5 * 0.7, offlineCtx.destination);
      this.synthWoodFootstep(4.8, 0.5 * 0.6, offlineCtx.destination);
      this.synthWoodFootstep(5.8, 0.5 * 0.7, offlineCtx.destination);
      this.synthSplash(7.5, 0.5 * 1.1, offlineCtx.destination);
      this.synthBubbles(8.2, 3.8, 0.5 * 0.9, offlineCtx.destination);
      this.synthButtons(10.0, 0.5 * 0.85, offlineCtx.destination);
      this.synthMetalStep(13.0, 0.5 * 0.85, offlineCtx.destination);
      this.synthMetalStep(13.8, 0.5 * 0.8, offlineCtx.destination);
      this.synthMetalStep(14.8, 0.5 * 0.75, offlineCtx.destination);
      this.synthMetalStep(15.8, 0.5 * 0.7, offlineCtx.destination);
      this.synthHeavyThud(16.8, 0.5 * 0.8, offlineCtx.destination);
      this.synthLeatherHeelsStep(18.0, 0.5 * 0.8, offlineCtx.destination);
      this.synthLeatherHeelsStep(18.8, 0.5 * 0.8, offlineCtx.destination);
    } else if (cardId === 'D') {
      this.synthMetalStep(0, 0.5, offlineCtx.destination);
      this.synthMetalStep(0.25, 0.5 * 0.95, offlineCtx.destination);
      this.synthMetalStep(0.5, 0.5, offlineCtx.destination);
      this.synthMetalStep(0.75, 0.5 * 0.9, offlineCtx.destination);
      this.synthMetalStep(1.0, 0.5 * 0.95, offlineCtx.destination);
      this.synthMetalStep(1.25, 0.5, offlineCtx.destination);
      this.synthHeavyThud(1.8, 0.5 * 1.2, offlineCtx.destination);
    } else if (cardId === 'E') {
      this.synthLeatherHeelsStep(0, 0.5, offlineCtx.destination);
      this.synthLeatherHeelsStep(0.8, 0.5 * 0.9, offlineCtx.destination);
      this.synthLeatherHeelsStep(1.6, 0.5, offlineCtx.destination);
      this.synthHeavyThud(2.8, 0.5 * 1.25, offlineCtx.destination);
    }

    // Start rendering
    const renderedBuffer = await offlineCtx.startRendering();

    // Restore original context
    this.ctx = originalCtx;
    this.reverbInput = originalReverb;

    // Convert buffer to WAV bytes
    return this.bufferToWav(renderedBuffer);
  }

  bufferToWav(buffer) {
    const numOfChan = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const format = 1; // LPCM
    const bitDepth = 16;
    const samples = buffer.getChannelData(0);
    const bufferArr = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(bufferArr);
    
    // RIFF identifier
    this.writeString(view, 0, 'RIFF');
    // file length
    view.setUint32(4, 36 + samples.length * 2, true);
    // RIFF type
    this.writeString(view, 8, 'WAVE');
    // format chunk identifier
    this.writeString(view, 12, 'fmt ');
    // format chunk length
    view.setUint32(16, 16, true);
    // sample format (raw)
    view.setUint16(20, format, true);
    // channel count
    view.setUint16(22, numOfChan, true);
    // sample rate
    view.setUint32(24, sampleRate, true);
    // byte rate (sample rate * block align)
    view.setUint32(28, sampleRate * numOfChan * (bitDepth / 8), true);
    // block align (channel count * bytes per sample)
    view.setUint16(32, numOfChan * (bitDepth / 8), true);
    // bits per sample
    view.setUint16(34, bitDepth, true);
    // data chunk identifier
    this.writeString(view, 36, 'data');
    // data chunk length
    view.setUint32(40, samples.length * 2, true);
    
    // Write samples
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    
    return bufferArr;
  }

  writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }

  playCameraShutterSound() {
    this.init();
    const ctx = this.ctx;
    const t = ctx.currentTime;
    
    // 1. High frequency mechanical shutter click (triangle sweep)
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(600, t);
    osc.frequency.exponentialRampToValueAtTime(120, t + 0.1);
    
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.25, t);
    gainNode.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    
    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);

    // 2. Wind-up click/shutter noise burst
    const noiseOsc = ctx.createOscillator();
    noiseOsc.type = 'sawtooth';
    noiseOsc.frequency.setValueAtTime(150, t);
    
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1000, t);
    filter.Q.setValueAtTime(3, t);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.12, t + 0.02);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);

    noiseOsc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    
    noiseOsc.start(t + 0.02);
    noiseOsc.stop(t + 0.09);
  }
}

export const audioSynth = new ProceduralAudioEngine();
export default audioSynth;

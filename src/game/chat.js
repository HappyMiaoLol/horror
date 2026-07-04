// Chat System & AI Agent Dialogue Engine
// Implements the vocabulary blacklist censor engine, mute penalty, and procedurally generates conversational exchanges for AI bots during Phase 2.

import { audioSynth } from '../audio/synth.js';

export class ChatEngine {
  constructor(state, scene, onSystemMessage) {
    this.state = state;
    this.scene = scene;
    this.onSystemMessage = onSystemMessage;

    this.chatLogEl = document.getElementById('chat-log');
    this.chatInputEl = document.getElementById('chat-input');
    this.chatSendEl = document.getElementById('chat-send-btn');
    
    // Expanded blacklist from spatial audio spec
    this.blacklist = [
      "구두", "슬리퍼", "운동화", "물", "젖다", "젖었", "축축", 
      "키", "크다", "길쭉", "단추", "연못", "창문", "계단", "숲"
    ];

    this.isMuted = false;
    this.botTurnIndex = 0;
    this.dialogueTimer = null;

    this.setupUI();
  }

  setupUI() {
    this.chatSendEl.addEventListener('click', () => this.handlePlayerSend());
    this.chatInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.handlePlayerSend();
      }
    });
  }

  // --- CENSOR ENGINE ---
  censorText(text) {
    let censored = false;
    let processedText = text;

    this.blacklist.forEach(word => {
      const regex = new RegExp(word, 'gi');
      if (regex.test(processedText)) {
        censored = true;
        processedText = processedText.replace(regex, '`[검열됨 / GLITCH_STATIC]`');
      }
    });

    return { censored, text: processedText };
  }

  // Handle Player message send
  handlePlayerSend() {
    if (this.isMuted) return;

    const rawText = this.chatInputEl.value.trim();
    if (!rawText) return;

    this.chatInputEl.value = '';
    
    this.addMessage(0, '나 (플레이어)', rawText, false);

    const check = this.censorText(rawText);
    if (check.censored) {
      this.scene.spikeGlitch();
      audioSynth.playGlitchAudio();

      setTimeout(() => {
        this.addMessage(0, '나 (플레이어)', check.text, true);
        this.applyMutePenalty();
      }, 200);
    } else {
      this.triggerBotReaction(rawText);
    }
  }

  applyMutePenalty() {
    this.isMuted = true;
    this.chatInputEl.disabled = true;
    this.chatSendEl.disabled = true;
    
    const warnEl = document.createElement('div');
    warnEl.className = 'chat-msg censored-mute';
    warnEl.innerHTML = 'SYSTEM: 특정 금지 단어가 검출되었습니다. 주파수가 3초간 강제 차단됩니다.';
    this.chatLogEl.appendChild(warnEl);
    this.scrollToBottom();

    setTimeout(() => {
      this.isMuted = false;
      this.chatInputEl.disabled = false;
      this.chatSendEl.disabled = false;
      this.chatInputEl.placeholder = '소리를 묘사하여 범인을 지목하십시오...';
      this.chatInputEl.focus();
    }, 3000);
  }

  // --- RENDER CHAT ---
  addMessage(playerId, author, text, isCensoredOverride = false) {
    if (playerId === 0 && !isCensoredOverride) {
      const tempId = 'temp-msg-' + Date.now();
      const msgEl = document.createElement('div');
      msgEl.className = 'chat-msg me';
      msgEl.id = tempId;
      msgEl.innerHTML = `<span class="msg-author">[${author}]:</span> <span class="msg-text">${text}</span>`;
      
      // Visual dark cave reverb shadow effect for normal speeches
      msgEl.style.textShadow = '0 0 4px rgba(76, 175, 80, 0.3)';
      
      this.chatLogEl.appendChild(msgEl);
      this.scrollToBottom();
      
      this.lastTempMsgId = tempId;
      return;
    }

    if (isCensoredOverride && this.lastTempMsgId) {
      const tempEl = document.getElementById(this.lastTempMsgId);
      if (tempEl) {
        tempEl.querySelector('.msg-text').innerHTML = text;
        tempEl.querySelector('.msg-text').classList.add('censored');
        return;
      }
    }

    const msgEl = document.createElement('div');
    if (playerId === 0) {
      msgEl.className = 'chat-msg me';
      msgEl.style.textShadow = '0 0 4px rgba(76, 175, 80, 0.3)';
    } else if (playerId === -1) {
      msgEl.className = 'chat-msg system';
    } else {
      msgEl.className = 'chat-msg bot';
      // Apply cave reverb glow for AI bots too
      msgEl.style.textShadow = '0 0 4px rgba(57, 255, 20, 0.25)';
    }

    const authorSpan = playerId !== -1 ? `<span class="msg-author">[${author}]:</span> ` : '';
    const textSpan = `<span class="msg-text ${isCensoredOverride ? 'censored' : ''}">${text}</span>`;

    msgEl.innerHTML = authorSpan + textSpan;
    this.chatLogEl.appendChild(msgEl);
    this.scrollToBottom();
  }

  scrollToBottom() {
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight;
  }

  clearChat() {
    this.chatLogEl.innerHTML = '';
  }

  // --- AI DIALOGUE ORCHESTRATION ---
  startAIDialogueLoop() {
    this.botTurnIndex = 0;
    this.chatInputEl.disabled = false;
    this.chatSendEl.disabled = false;
    
    this.addMessage(-1, 'SYSTEM', '회의 단계가 개시되었습니다. 서로의 사운드 조각을 맞춰 타임라인을 완성하고 범인을 검거하십시오.', false);

    const runBotTurn = () => {
      if (this.state.allCardsCollected()) {
        this.executeBotSpeech(this.botTurnIndex);
        this.botTurnIndex = (this.botTurnIndex + 1) % 3;
      }
      this.dialogueTimer = setTimeout(runBotTurn, 14000 + Math.random() * 6000);
    };

    setTimeout(runBotTurn, 4000);
  }

  stopAIDialogueLoop() {
    if (this.dialogueTimer) {
      clearTimeout(this.dialogueTimer);
      this.dialogueTimer = null;
    }
  }

  executeBotSpeech(turnIndex) {
    const bots = this.state.players.filter(p => p.isBot);
    const bot = bots[turnIndex];
    if (!bot || !bot.cardId) return;

    let speechText = '';
    const name = bot.name;
    const phaseRound = Math.floor(this.botTurnIndex / 3);

    // 1. Bot holds Window (Zone A) Clue: "서걱... 서걱..." -> "쾅! 탕!"
    if (bot.cardId === 'A') {
      if (phaseRound === 0) {
        speechText = '제 쪽 구역에서 엄청 음침한 쇠 긁는 소리가 났어요. "서걱... 서걱..." 하더니 갑자기 "쾅! 탕!" 하고 쇠창살을 강하게 때렸습니다. 정말 심장이 내려앉을 뻔했어요.';
      } else if (phaseRound === 1) {
        speechText = '제 소리는 03:00 즈음에 났던 것 같습니다. 누군가 철창... 아니, 창...[검열됨]을 뜯으려 하는 것 같았달까요?';
      } else {
        speechText = '타임라인상 창...[검열됨] 소리 다음은 어디선가 무언가를 끄는 소리가 났다고 하지 않았나요? 박기자 쪽이었던 것 같은데.';
      }
    } 
    // 2. Bot holds Forest (Zone B) Clue: "지익-, 잘칵-, 지익-"
    else if (bot.cardId === 'B') {
      const isAccomplice = this.state.useAccomplice && this.state.accompliceCard === 'B';
      
      if (isAccomplice) {
        if (phaseRound === 0) {
          speechText = '저는 숲...[검열됨] 쪽에서 축축하고 끈적한 소리를 들었어요. "지익- 잘칵-" 하는 무겁고 음산한 발소리요. 그런데 이게 연못 소리랑 겹쳐 들렸던 것 같아서 헷갈리네요.';
        } else if (phaseRound === 1) {
          speechText = '범인이 젖은 발을 하고 있다고요? 아까 다 같이 다녀서 바닥이 질척거려 다 젖었을 수도 있잖아요! 너무 억측하지 맙시다.';
        } else {
          speechText = '최학자님이 너무 의심스럽습니다. 아까부터 철제 계...[검열됨] 쪽 소리에 대해 숨기는 게 있는 것 같아요!';
        }
      } else {
        if (phaseRound === 0) {
          speechText = '저는 나무 데크가 빽빽한 길 쪽에서 이상한 마찰음을 들었어요. "지익-, 잘칵-, 지익-" 하고 질질 끄는 생고무 발소리였는데, 뒤로 축축한 질감이 느껴져서 엄청 소름 돋았습니다.';
        } else if (phaseRound === 1) {
          speechText = '가죽 구...[검열됨]나 운...[검열됨] 소리는 아닌 것 같았어요. 아주 무겁고 마찰이 심한 고무 재질 소리였는데... 설마 슬리...[검열됨]인가요?';
        } else {
          speechText = '타임라인을 맞추면 제 소리가 대략 03:10 부근일 겁니다. 창...[검열됨] 긁는 소리 바로 직후였거든요. 그 뒤에 더 끔찍한 물소리가 났던 거죠.';
        }
      }
    } 
    // 3. Bot holds Stairs (Zone D) Clue: "캉! 캉! 캉!" -> "쿵!"
    else if (bot.cardId === 'D') {
      const isAccomplice = this.state.useAccomplice && this.state.accompliceCard === 'D';

      if (isAccomplice) {
        if (phaseRound === 0) {
          speechText = '제 단서는 철제 계...[검열됨]를 달리는 엇박자 발소리였어요. "캉! 캉!" 하는 금속성 울림이 엄청 크게 났고 밤바람이 거칠었죠. 근데 범인은 전혀 다른 방향으로 간 것 같습니다.';
        } else if (phaseRound === 1) {
          speechText = '어쩌면 범인은 아예 물...[검열됨] 속에서 나온 게 아니라 위쪽 계...[검열됨]로 도망친 게 아닐까요? 03:30 계...[검열됨] 소리 낸 사람이 범인 같아요!';
        } else {
          speechText = '임형사님이 계속 03:00 소리만 고집하는 것도 좀 이상하네요. 물타기 하시는 건가요?';
        }
      } else {
        if (phaseRound === 0) {
          speechText = '철제 프레임워크 아래에서 귀가 멍할 정도의 금속 공명음을 들었습니다. "캉! 캉! 캉!" 하고 급하게 계...[검열됨]단을 질주하다가 마지막에 "쿵!" 하고 무거운 물체가 둔탁하게 떨구어지는 소리요.';
        } else if (phaseRound === 1) {
          speechText = '제 계...[검열됨]단 질주음은 맨 마지막인 03:30 경에 난 소리입니다. 03:20에 끔찍한 비명과 물 소리가 난 직후였으니까요. 범인이 위로 달린 것 같습니다!';
        } else {
          speechText = '가장 유력한 건 03:20에 살해를 저지른 처형자의 발소리가 젖어있을 거란 점입니다. 물...[검열됨]에 젖은 발을 한 사람을 찾아야 합니다!';
        }
      }
    } 
    // 4. Bot is the Cult Killer (Zone C) Clue: Master Timeline
    else if (bot.cardId === 'C') {
      if (phaseRound === 0) {
        speechText = '저도 연...[검열됨] 주변을 서성이다 가벼운 바람 소리밖에 못 들었습니다. 제 단서 주파수 카드가 훼손된 건지 잘 들리지 않더군요. 그냥 물이 약간 잔잔하게 출렁이는 소리 정도?';
      } else if (phaseRound === 1) {
        speechText = '03:20에 살인 사건이 난 것 같은데, 03:10에 데크 숲...[검열됨]길에서 질질 끄는 발소리를 낸 사람이 범인 아닌가요? 박기자님이 수상해요!';
      } else {
        speechText = '제 발이 축축하다고요? 카페 지하 내부 습기 때문에 젖은 것뿐입니다. 저는 무고한 수사관입니다!';
      }
    }

    const processedSpeech = this.censorText(speechText);
    
    setTimeout(() => {
      this.addMessage(bot.id, name, processedSpeech.text, processedSpeech.censored);
    }, 1500);
  }

  triggerBotReaction(playerText) {
    const lower = playerText.toLowerCase();
    
    if (lower.includes('범인') || lower.includes('살인마') || lower.includes('누구')) {
      setTimeout(() => {
        const reply = '그날 밤 03:20경, 끔찍한 물소리와 함께 단추가 뜯어지며 살해당하는 현장을 본 자는 없습니다. 오직 젖은 발소리와 젖은 신체를 한 자만이 범인일 테죠. 각자의 신체 메쉬를 조사합시다!';
        this.addMessage(-1, 'SYSTEM GUIDE', reply, false);
      }, 1000);
    }
  }
}
export default ChatEngine;

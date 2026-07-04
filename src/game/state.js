// Game State and Role Administration Engine (5-Player Extension)
// Governs participant registries, shoe identity matches, and clue audio fragments.

export class GameState {
  constructor() {
    this.players = [];
    this.useAccomplice = false;
    this.cardsCollected = { A: false, B: false, C: false, D: false, E: false };

    // Clue card audio metadata definitions (5-Player Set)
    this.cardConfigs = {
      A: {
        audioId: 'Audio_300_Window',
        role: '반지하 창문 구역 목격자',
        shoes: '쇠가죽 워커',
        isWet: false,
        audioDesc: '쇠 긁는 소리("서걱... 서걱...")와 함께 이어진 쇠창살 강타음("쾅! 탕!").'
      },
      B: {
        audioId: 'Audio_310_Forest',
        role: '숲길 구역 목격자',
        shoes: '고무 장화',
        isWet: false,
        audioDesc: '낙엽 위를 질질 끄는 불규칙한 고무 발소리("지익- 잘칵-")와 올빼미 소리.'
      },
      C: {
        audioId: 'Audio_Master_Timeline', // Contains the murder sequence
        role: '사이비 처형자 (살인마)',
        shoes: '젖은 고무 슬리퍼',
        isWet: true,
        audioDesc: '물가 튀김 소리("팍! 푸하악!")와 익사 질식음("꼬르륵... 읍..."), 옷자락 찢기는 소리("투두둑...").'
      },
      D: {
        audioId: 'Audio_330_Stairs',
        role: '철제 계단 구역 목격자',
        shoes: '방말형 전투화',
        isWet: false,
        audioDesc: '철제 계단을 성급하게 뒤어오르는 둔탁한 발걸음("캉! 캉! 캉!")과 바람소리.'
      },
      E: {
        audioId: 'Audio_340_Entrance', // New 5th clue card
        role: '지하실 입구 구역 목격자',
        shoes: '가죽 단화',
        isWet: false,
        audioDesc: '대리석 복도를 또각거리는 가죽 단화 굽 소리("또각... 또각...")와 묵직한 목재문 닫히는 잔향("쿵! 덜컹").'
      }
    };
  }

  reset() {
    this.cardsCollected = { A: false, B: false, C: false, D: false, E: false };
    
    // Build 5 players
    this.players = [
      { id: 0, name: '나 (플레이어)', isBot: false, isKiller: false, isAccomplice: false, cardId: null, shoes: '', audioId: '', audioDesc: '' },
      { id: 1, name: '임형사 (AI)', isBot: true, isKiller: false, isAccomplice: false, cardId: null, shoes: '', audioId: '', audioDesc: '' },
      { id: 2, name: '박기자 (AI)', isBot: true, isKiller: false, isAccomplice: false, cardId: null, shoes: '', audioId: '', audioDesc: '' },
      { id: 3, name: '최학자 (AI)', isBot: true, isKiller: false, isAccomplice: false, cardId: null, shoes: '', audioId: '', audioDesc: '' },
      { id: 4, name: '김요원 (AI)', isBot: true, isKiller: false, isAccomplice: false, cardId: null, shoes: '', audioId: '', audioDesc: '' }
    ];
  }

  setupAccomplice() {
    // 1. Randomly designate 1 player as Killer (assigned to Card C / Wet Slippers)
    const killerIdx = Math.floor(Math.random() * 5);
    this.players[killerIdx].isKiller = true;

    // 2. Randomly designate 1 accomplice if option is checked
    if (this.useAccomplice) {
      let accompliceIdx;
      do {
        accompliceIdx = Math.floor(Math.random() * 5);
      } while (accompliceIdx === killerIdx);
      this.players[accompliceIdx].isAccomplice = true;
    }
  }

  assignCardToPlayer(playerId, cardId) {
    const player = this.players.find(p => p.id === playerId);
    if (!player) return null;

    const config = this.cardConfigs[cardId];
    if (!config) return null;

    player.cardId = cardId;
    this.cardsCollected[cardId] = true;

    // Assign appropriate card properties based on roles
    if (player.isKiller) {
      // Force Killer to carry Card C (Wet slippers)
      const killerConfig = this.cardConfigs['C'];
      player.shoes = killerConfig.shoes;
      player.audioId = killerConfig.audioId;
      player.audioDesc = killerConfig.audioDesc;
      player.role = killerConfig.role;
      player.isWet = true;
    } else {
      // Regular investigator mapping
      player.shoes = config.shoes;
      player.audioId = config.audioId;
      player.audioDesc = config.audioDesc;
      player.role = config.role;
      player.isWet = config.isWet;
    }

    return {
      role: player.role,
      shoes: player.shoes,
      audioId: player.audioId,
      audioDesc: player.audioDesc,
      isWet: player.isWet
    };
  }

  simulateBotLooting() {
    // Collect unassigned bots
    const availableBots = this.players.filter(p => p.isBot && !p.cardId);
    if (availableBots.length === 0) return null;

    // Collect unassigned card IDs
    const uncollectedCards = Object.keys(this.cardsCollected).filter(k => !this.cardsCollected[k]);
    if (uncollectedCards.length === 0) return null;

    const chosenBot = availableBots[Math.floor(Math.random() * availableBots.length)];
    const chosenCard = uncollectedCards[Math.floor(Math.random() * uncollectedCards.length)];

    this.assignCardToPlayer(chosenBot.id, chosenCard);

    return {
      playerId: chosenBot.id,
      playerName: chosenBot.name,
      cardId: chosenCard
    };
  }

  allCardsCollected() {
    return Object.values(this.cardsCollected).every(val => val === true);
  }

  getKiller() {
    return this.players.find(p => p.isKiller);
  }

  getAccomplice() {
    return this.players.find(p => p.isAccomplice);
  }
}

export const gameState = new GameState();
export default gameState;

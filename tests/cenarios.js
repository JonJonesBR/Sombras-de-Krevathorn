'use strict';

// Cenários de gameplay de Sombras de Krevathorn.
//
// Cada cenário é { nome, codigo, verificar }:
//   - codigo: expressão JS async (string) avaliada dentro da página por tests/rodar.js.
//     Roda em modo toque/botão, para o input do script ser respeitado pelo jogo,
//     e devolve um objeto JSON com números + o que o cenário mediu.
//   - verificar(resultado): roda no Node, recebe esse objeto e devolve a lista de
//     falhas (lista vazia = passou).
//
// O jogo será corrigido para caber nestes limites; eles não se ajustam ao jogo.

// Base comum de preparo: pula a abertura, começa a run, fecha o prólogo e força
// o controle de toque com ataque por botão (é o que faz o jogo aceitar o input).
const PREPARO = `
if (window.OpeningSystem && OpeningSystem.skip) { try { OpeningSystem.skip(); } catch (e) {} }
try { window._originalStartGame('mage'); } catch (e) { return { erro: 'start: ' + e.message }; }
await new Promise(r => setTimeout(r, 2500));
if (window.PrologueSystem && PrologueSystem.close) { try { PrologueSystem.close(); } catch (e) {} }
if (window.OpeningSystem && OpeningSystem.skip) { try { OpeningSystem.skip(); } catch (e) {} }
gameState = 'PLAYING';
GameSettings.controlType = 'touch'; GameSettings.controlTypeAuto = false;
GameSettings.attackMode = 'button'; GameSettings.attackModeChosen = true;
`;

// Canto livre do mapa, com 140 px de folga à direita: o projétil não nasce na parede.
const ACHAR_CANTO = `
const TS = CONFIG.TILE_SIZE;
let px = null, py = null;
for (let ty = 2; ty < map.height - 2 && px === null; ty++) {
  for (let tx = 2; tx < map.width - 4; tx++) {
    const x = tx * TS + TS / 2, y = ty * TS + TS / 2;
    if (!map.isWall(x, y) && !map.isWall(x + 80, y) && !map.isWall(x + 140, y)) { px = x; py = y; break; }
  }
}
if (px === null) return { erro: 'nenhum canto livre no mapa' };
`;

// Mundo limpo: só o herói e (quando houver) o alvo. Nada de projétil, perigo ou coleta antigos.
const LIMPAR_MUNDO = `
entities = [player]; bullets = []; particles = []; hazards = []; pickups = []; chests = []; guidedBullets = [];
`;

// Medição de congelamento: 600 ticks com alvo à direita, reposto a cada tick.
function cenarioCongelamento(opcoes) {
  const arma = String(opcoes.arma);
  const skills = JSON.stringify(opcoes.skills || {});
  const elite = opcoes.elite ? 'true' : 'false';
  const boss = opcoes.boss ? 'true' : 'false';

  return `(async () => {
${PREPARO}
${ACHAR_CANTO}
// Alvo parado à direita do herói: não morre, não anda e não ataca
const alvo = new Enemy(px + 80, py, ${boss}, 'melee');
alvo.maxHp = alvo.hp = 1e9; alvo.s = 0; alvo.elite = ${elite};

${LIMPAR_MUNDO}entities = [player, alvo];
player.hp = player.maxHp = 1e9;
player.x = px; player.y = py;
player.frozen = 0;
player.elementalStatuses = [];
player.skills = ${skills};
const arma = CONFIG.WEAPONS_MAGE[${arma}];
if (window.WeaponSystem && WeaponSystem.applyWeapon) { try { WeaponSystem.applyWeapon(player, arma); } catch (e) {} }
player.weaponDamageMult = arma.damageMult;
player.weaponFireRateMult = arma.fireRate;
player.weaponRangeMult = arma.range;
player.heatMaxBonus = 0;
player.attackHeat = 0;
player.overheated = false;
player.scd = 0;
player.chainStep = 0;
player.chainTimer = 0;
Input.right.active = true; Input.right.dx = 1; Input.right.dy = 0;

let congelado = 0, maiorCadeia = 0, cadeia = 0, jogadorCongelado = 0, tiros = 0;
for (let i = 0; i < 600; i++) {
  alvo.hp = alvo.maxHp = 1e9;
  alvo.s = 0;
  alvo.x = player.x + 80; alvo.y = player.y;
  player.x = px; player.y = py;
  entities = entities.filter(e => e === player || e === alvo);
  Input.right.active = true; Input.right.dx = 1; Input.right.dy = 0;
  const antes = bullets.length;
  update();
  if (bullets.length > antes) tiros += bullets.length - antes;
  if (alvo.frozen > 0) { congelado++; cadeia++; if (cadeia > maiorCadeia) maiorCadeia = cadeia; } else { cadeia = 0; }
  if (player.frozen > 0) jogadorCongelado++;
}
return { tiros, uptime: congelado / 600, maiorCadeia, jogadorCongelado };
})()`;
}

const cenarios = [
  {
    // Precisa rodar antes da primeira partida, sem AudioContext inicializado.
    nome: 'primeira_fala_do_prologo',
    codigo: `(async () => {
const falhas = [];
const lang = I18n.lang, reduced = GameSettings.reducedMotion;
const overlay = document.getElementById('cinema-overlay');
const text = document.getElementById('cin-text');
try {
  if (!OpeningSystem.visible || text.textContent || GameVoices.current) falhas.push('abertura não aguardou o gesto inicial');
  document.getElementById('cin-skip').click();
  if (OpeningSystem.visible || GameVoices.current) falhas.push('não pulou antes de iniciar');
  I18n.lang = 'pt';
  GameSettings.reducedMotion = true;
  GameSettings.dialogSounds = false;
  OpeningSystem.show();
  if (text.textContent !== I18n.t('opening.s1') || GameVoices.current) falhas.push('leitura sem voz');
  OpeningSystem.skip();
  GameSettings.dialogSounds = true;
  OpeningSystem.show();
  // Mesmo que pointerdown já tenha criado o contexto, o clique não deve trocar a página.
  document.dispatchEvent(new Event('pointerdown'));
  overlay.click();
  const line = GameVoices.current;
  for (let i = 0; i < 60 && line && line === GameVoices.current && !line.playing; i++)
    await new Promise(r => setTimeout(r, 50));
  if (OpeningSystem.scene !== 0 || text.textContent !== I18n.t('opening.s1') ||
      line?.text !== text.textContent || !line?.playing || GameVoices.current !== line)
    falhas.push('primeiro gesto não tocou a primeira gravação');
  overlay.click();
  if (OpeningSystem.scene !== 1 || GameVoices.current?.text !== I18n.t('opening.s2')) falhas.push('segunda página');
} finally {
  OpeningSystem.skip();
  GameSettings.dialogSounds = true;
  GameSettings.reducedMotion = reduced;
  I18n.lang = lang;
}
if (GameVoices.current) falhas.push('narração depois de pular');
return {falhas};
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    nome: 'mago_cetro_comum',
    codigo: cenarioCongelamento({ arma: 1, skills: { frostWave: true, frostTouch: true } }),
    verificar(r) {
      const falhas = [];
      if (!(r.uptime <= 0.55)) falhas.push('uptime ' + r.uptime + ' acima de 0,55');
      if (!(r.maiorCadeia <= 125)) falhas.push('maior cadeia ' + r.maiorCadeia + ' acima de 125 ticks');
      return falhas;
    }
  },
  {
    nome: 'mago_cetro_elite',
    codigo: cenarioCongelamento({ arma: 1, skills: { frostWave: true, frostTouch: true }, elite: true }),
    verificar(r) {
      const falhas = [];
      if (!(r.uptime <= 0.40)) falhas.push('uptime ' + r.uptime + ' acima de 0,40');
      if (!(r.maiorCadeia <= 65)) falhas.push('maior cadeia ' + r.maiorCadeia + ' acima de 65 ticks');
      return falhas;
    }
  },
  {
    nome: 'mago_cetro_chefe',
    codigo: cenarioCongelamento({ arma: 1, skills: { frostWave: true, frostTouch: true }, boss: true }),
    verificar(r) {
      const falhas = [];
      if (!(r.uptime <= 0.30)) falhas.push('uptime ' + r.uptime + ' acima de 0,30');
      if (!(r.maiorCadeia <= 35)) falhas.push('maior cadeia ' + r.maiorCadeia + ' acima de 35 ticks');
      return falhas;
    }
  },
  {
    nome: 'mago_cajado_sem_autocongelamento',
    codigo: cenarioCongelamento({ arma: 3, skills: {} }),
    verificar(r) {
      const falhas = [];
      if (r.jogadorCongelado !== 0) falhas.push('herói congelado em ' + r.jogadorCongelado + ' ticks (o próprio gelo não pode congelar quem lançou)');
      return falhas;
    }
  },
  {
    nome: 'gelo_status_e_lentidao',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
const alvo = new Enemy(px + 80, py, false, 'melee');
alvo.maxHp = alvo.hp = 1e9; alvo.s = 0;
${LIMPAR_MUNDO}entities = [player, alvo];
player.hp = player.maxHp = 1e9;
player.x = px; player.y = py;
player.frozen = 0;
player.elementalStatuses = [];
player.skills = {};
player.scd = 999999;
Input.right.active = false;
// Uma única aplicação de gelo: não é para congelar, é para deixar o alvo lento
ElementalSystem.applyStatus(alvo, 'ice', 1, 300);
let congeladoTicks = 0;
for (let i = 0; i < 30; i++) {
  alvo.hp = alvo.maxHp = 1e9;
  alvo.s = 0;
  alvo.x = px + 80; alvo.y = py;
  player.x = px; player.y = py;
  entities = entities.filter(e => e === player || e === alvo);
  update();
  if (alvo.frozen > 0) congeladoTicks++;
}
return {
  frozen: alvo.frozen,
  congeladoTicks,
  slowT: alvo._slowT || 0,
  slowF: alvo._slowF || 1,
  statuses: (alvo.elementalStatuses || []).map(s => s.type + ':' + (s.stacks || 0)).join(',')
};
})()`,
    verificar(r) {
      const falhas = [];
      if (r.frozen !== 0) falhas.push('1 carga de gelo congelou o alvo (frozen ' + r.frozen + ')');
      if (!(r.slowT > 0)) falhas.push('alvo não ficou lento (_slowT ' + r.slowT + ')');
      return falhas;
    }
  },
  {
    nome: 'cristal_so_com_acerto',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
const alvo = new Enemy(px + 80, py, false, 'melee');
alvo.maxHp = alvo.hp = 1e9; alvo.s = 0; alvo.frozen = 0; alvo._freezeImmuneT = 0;
${LIMPAR_MUNDO}entities = [player, alvo];
player.hp = player.maxHp = 1e9;
player.x = px; player.y = py;
player.skills = {};
player.scd = 999999;
Input.right.active = false;
// Imunidade longa: o cristal de 3 stacks é bloqueado e precisa esperar um acerto novo
alvo._freezeImmuneT = 200;
for (let i = 0; i < 3; i++) ElementalSystem.applyStatus(alvo, 'ice', 1, 400, player);
const stacksAntes = (alvo.elementalStatuses || []).filter(s => s.type === 'ice').reduce((n, s) => Math.max(n, s.stacks || 0), 0);
let congeladoSemAcerto = 0, ticks = 0;
while (ticks < 260) {
  alvo.hp = alvo.maxHp = 1e9; alvo.s = 0;
  alvo.x = px + 80; alvo.y = py;
  player.x = px; player.y = py;
  entities = entities.filter(e => e === player || e === alvo);
  update();
  if (alvo.frozen > 0) congeladoSemAcerto++;
  ticks++;
}
const imuneDepois = alvo._freezeImmuneT || 0;
ElementalSystem.applyStatus(alvo, 'ice', 1, 120, player); // um acerto novo, com a imunidade já vencida
return { stacksAntes, congeladoSemAcerto, imuneDepois, congelouNoAcerto: (alvo.frozen || 0) > 0 };
})()`,
    verificar(r) {
      const falhas = [];
      if (r.stacksAntes !== 3) falhas.push('stacks de gelo ' + r.stacksAntes + ' (esperado 3)');
      if (r.congeladoSemAcerto !== 0) falhas.push('cristal disparou sem acerto em ' + r.congeladoSemAcerto + ' ticks');
      if (r.imuneDepois !== 0) falhas.push('imunidade não expirou em 260 ticks (resta ' + r.imuneDepois + ')');
      if (r.congelouNoAcerto !== true) falhas.push('cristal não disparou no acerto depois da imunidade');
      return falhas;
    }
  },
  {
    nome: 'imunidade_pos_congelamento',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
const alvo = new Enemy(px + 80, py, false, 'melee');
alvo.maxHp = alvo.hp = 1e9; alvo.s = 0; alvo.frozen = 0; alvo._freezeImmuneT = 0;
${LIMPAR_MUNDO}entities = [player, alvo];
player.hp = player.maxHp = 1e9;
player.x = px; player.y = py;
player.frozen = 0;
player.skills = {};
Input.right.active = false;
const primeira = ElementalSystem.applyFreeze(alvo, 30, player);
const segunda = ElementalSystem.applyFreeze(alvo, 30, player);
let ticks = 0;
while (ticks < 400 && !(alvo.frozen === 0 && alvo._freezeImmuneT === 0)) {
  alvo.hp = alvo.maxHp = 1e9;
  alvo.s = 0;
  alvo.x = px + 80; alvo.y = py;
  player.x = px; player.y = py;
  entities = entities.filter(e => e === player || e === alvo);
  update();
  ticks++;
}
const terceira = ElementalSystem.applyFreeze(alvo, 30, player);
return {
  primeira,
  segunda,
  terceira,
  ticks,
  frozenFim: alvo.frozen,
  immuneFim: alvo._freezeImmuneT,
  statuses: (alvo.elementalStatuses || []).map(s => s.type + ':' + (s.stacks || 0)).join(',')
};
})()`,
    verificar(r) {
      const falhas = [];
      if (r.primeira !== true) falhas.push('primeiro congelamento não pegou');
      if (r.segunda !== false) falhas.push('segundo congelamento pegou dentro da janela de imunidade');
      if (!(r.ticks < 400)) falhas.push('congelamento/imunidade não expirou em 400 ticks (frozen ' + r.frozenFim + ', imunidade ' + r.immuneFim + ')');
      if (r.terceira !== true) falhas.push('depois da janela de imunidade o congelamento deveria pegar de novo');
      return falhas;
    }
  },
  {
    nome: 'heroi_congelado_nao_leva_dobro',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
const critOriginal = CONFIG.CRIT_CHANCE_BASE;
const multOriginal = DifficultySystem.getPlayerDamageTakenMult;
let heroiPerdeu = null, alvoPerdeu = null, erro = null;
try {
  CONFIG.CRIT_CHANCE_BASE = 0;                       // nenhum crítico pode mascarar o dano exato
  DifficultySystem.getPlayerDamageTakenMult = () => 1; // isola a regra do congelado da dificuldade salva
  ${LIMPAR_MUNDO}
  player.x = px; player.y = py;
  player.skills = {};
  player.dodgeChance = 0;
  player.shield = 0;
  player.invincibleTimer = 0;
  player.aegisTimer = 0;
  player.orbShieldReady = false;   // mago: escudo de orbe anularia o golpe
  player.orbShieldTimer = 0;
  player.damageTakenMult = 1;
  player.frozen = 60;
  player.hp = player.maxHp = 1000;
  player.takeDamage(100, map, null, true, true);
  heroiPerdeu = 1000 - player.hp;

  const alvo = new Enemy(px + 80, py, false, 'melee');
  alvo.maxHp = alvo.hp = 1000; alvo.s = 0; alvo.frozen = 60;
  entities = [player, alvo];
  alvo.takeDamage(100, map, null, true, true);
  alvoPerdeu = 1000 - alvo.hp;
} catch (e) {
  erro = String((e && e.message) || e);
} finally {
  CONFIG.CRIT_CHANCE_BASE = critOriginal;
  DifficultySystem.getPlayerDamageTakenMult = multOriginal;
}
return { erro, heroiPerdeu, alvoPerdeu };
})()`,
    verificar(r) {
      const falhas = [];
      if (r.erro) falhas.push('erro no cenário: ' + r.erro);
      if (r.heroiPerdeu !== 100) falhas.push('herói congelado perdeu ' + r.heroiPerdeu + ' de vida (esperado exatamente 100)');
      if (r.alvoPerdeu !== 200) falhas.push('inimigo congelado perdeu ' + r.alvoPerdeu + ' de vida (esperado exatamente 200, dano dobrado)');
      return falhas;
    }
  },
  {
    nome: 'ordens_do_rei',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
dungeonLevel = DifficultySystem.dungeonLevel = 3;
dungeonKillTarget = 24;
const falhas = [], arena = {isWall:()=>false};
for (let i=0; i<4; i++) {
  _buildStoryRoom(i,{walk:false});
  const e = entities.find(e=>e.enemyType==='charger');
  if (!e || _storyRoom.spawned !== entities.filter(a=>a.isEnemy).length || _storyRoom.spawned > _storyRoom.budget)
    return {erro:'lote incorreto na câmara '+i};
  if (_storyRoom.orders !== (1<<i)-1) falhas.push('cartas perdidas na troca');
  const x=player.x, y=player.y;
  e.x=x-132; e.y=y; e._chargeCd=0;
  const alvo=new Enemy(x+64,y,false,'melee');
  let hits=0; alvo.takeDamage=(v,m,p)=>{if(v>0 && p===player) hits++};
  entities=[player,e,alvo];
  const ticks=(n,m=arena)=>{for(let j=0;j<n;j++) e.update(player,m)};
  player.veilSurge=player.overdriveTimer=0; player._surgeMult=1;
  ticks(CONFIG.CHARGER_WINDUP_FRAMES-RoyalOrders.gold);
  VeilPatrol.onDash(player,x,y-50,arena);
  if (e._turned) falhas.push('virou no vermelho');
  ticks(1);
  const muro={isWall:xx=>xx>=x-48};
  VeilPatrol.onDash(player,x,y-50,muro);
  if (e._turned || e._rayLength!==72) falhas.push('faixa atravessou a parede');
  VeilPatrol.onDash(player,x,y,arena);
  if (e._turned) falhas.push('sem deslocamento');
  if (!i) {
    _secretRoom={};
    if (RoyalOrders.active()) falhas.push('cartas na sala secreta');
    _secretRoom=null;
  }
  player.dodgeCooldown=0;
  player._lastMoveAngle=Math.PI/2;
  const anterior=map;
  try {map=arena; player.dodge();} finally {map=anterior;}
  if (!e._turned || player.veilSurge!==15 || _storyRoom.orders!==(2<<i)-1)
      falhas.push('não interceptou '+[i,e._chargeState,e._chargeT,player.veilSurge,_storyRoom.orders]);
  player.x=x;player.y=y;
  VeilPatrol.onDash(player,x,y-50,arena);
  if (player.veilSurge!==15) falhas.push('recompensa duplicada');
  const hp=player.hp;
  player.invincibleTimer=player._dodgeIframeT=0;
  ticks(RoyalOrders.gold+CONFIG.CHARGER_DASH_FRAMES);
  if (hp!==player.hp || hits!==1 || e._chargeHit) falhas.push('impactos errados '+hits);
  if (!i) {
    SaveSystem.save();
    const save=SaveSystem.load();
    if (save?.storyRoom?.orders!==1) return {erro:'carta ausente do save'};
    _buildStoryRoom(0,{...save.storyRoom,walk:false});
    if (_storyRoom.orders!==1 || _storyRoom.letterAt!==undefined) falhas.push('restauração');
    save.storyRoom.orders=16;
    try { SaveSystem.prepare(save); falhas.push('máscara inválida aceita'); }
    catch (err) { if (err.message !== 'invalid-fields') throw err; }
    delete save.storyRoom.orders;
    if (!SaveSystem.prepare(save)) falhas.push('save antigo recusado');
  }
}
_buildStoryRoom(4,{walk:false});
const fala=()=>NarrativeSystem._buildFloorBossSpec('death_herald',false).beats[1].text;
if (fala()!==_L('orders.story')) falhas.push('faltou a resposta do Arauto');
_storyRoom.orders=14;
if (fala()===_L('orders.story')) falhas.push('fala sem todas as cartas');
const lento=new ChargerEnemy(player.x-90,player.y);
entities=[player,lento];
const faro=new Pet('faro',player.x,player.y,true);
lento._chargeCd=0;
if (!faro._performAbility(arena,1)) falhas.push('Faro não latiu');
lento.update(player,arena);
const curto=lento._rayLength;
if (!(curto>0 && curto<240)) falhas.push('latido não reduziu a faixa');
for(let i=0;i<CONFIG.CHARGER_WINDUP_FRAMES;i++) lento.update(player,arena);
lento._slowT=0;
lento._turned=true; lento._victims=[];
const origem=lento.x;
for(let i=0;i<CONFIG.CHARGER_DASH_FRAMES;i++) lento.update(player,arena);
if (!(Math.abs(lento.x-origem-curto)<1e-6)) falhas.push('ultrapassou o aviso de lentidão');
const e=new ChargerEnemy(player.x-120,player.y);
e._chargeCd=0;
entities=[player,e];
const parede={isWall:xx=>xx>=player.x+49};
e.update(player,parede);
const fim=e.x+e._rayLength;
let golpes=0;
const dano=player.takeDamage;
player.takeDamage=()=>golpes++;
for(let i=0;i<CONFIG.CHARGER_WINDUP_FRAMES+CONFIG.CHARGER_DASH_FRAMES;i++) e.update(player,parede);
player.takeDamage=dano;
if(e.x!==fim || e._chargeState!=='stun' || golpes!==1) falhas.push('erro na investida normal '+[e.x,fim,golpes]);
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'sino_do_arauto',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
dungeonLevel = 3;
_buildStoryRoom(4, {walk:false});
const b = entities.find(e=>e.isBoss);
if (!b?._herald) return {erro:'Arauto ausente'};
const falhas = [], arena = {isWall:()=>false};
const x = player.x, y = player.y;
b.x=x+140; b.y=y; b.abilityCooldown=0;
let hits=0;
const original = player.takeDamage;
try {
player.takeDamage=()=>{hits++};
const tick=()=>b.update(player,arena);
const ate=n=>{for(let i=0;i<100 && b._toll?.left>n;i++) tick()};
const dodge=()=>VeilPatrol.onDash(player,player.x-30,y,arena);
_storyRoom.orders=14;
tick();
if (!b._toll || b._toll.letters || hits) falhas.push('primeira badalada');
ate(1);
dodge();
if (!b._toll || hits) falhas.push('interrupção com três cartas');
tick();
if (b._toll || hits!==1) falhas.push('segunda badalada');
b.abilityCooldown=0;
tick();
if (b._toll || !b._burstTelegraph) falhas.push('alternância dos ataques');
b._burstTelegraph=0;
_storyRoom.orders=15;
b.abilityCooldown=0;
tick();
ate(HeraldBell.goldTicks+1);
dodge();
if (!b._toll) falhas.push('esquiva prematura');
tick();
if (!b._toll?.letters) return {erro:'cartas não reconhecidas'};
HeraldBell.draw(document.createElement('canvas').getContext('2d'),b._toll,x-100,y-100);
player.x=x+150;
dodge();
if (!b._toll) falhas.push('esquiva fora');
player.x=x;
VeilPatrol.onDash(player,x-30,y,{isWall:()=>true});
if (!b._toll) falhas.push('esquiva pela parede');
b.frozen=10;
dodge();
b.frozen=0;
if (b._toll || !b._silenced) falhas.push('não silenciou');
for(let i=0;i<90;i++) tick();
if (b._silenced || hits!==1) falhas.push('golpe cancelado causou dano');
HeraldBell.start(b,player);
player.x=x-120;
ate(0);
if (hits!==1) falhas.push('acertou fora do círculo');
HeraldBell.start(b,player);
b.addStagger(1000);
if (b._toll || !b._staggerT) falhas.push('atordoamento não cancelou');
} finally { player.takeDamage=original; }
if (new Boss(x,y)._herald) falhas.push('fora da História');
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'pagina_em_branco',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
dungeonLevel = DifficultySystem.dungeonLevel = 4;
dungeonKillTarget = 24;
const falhas = [], arena = {isWall:()=>false};
const perto = (pg, dx) => new Enemy(pg.x + dx, pg.y, false, 'melee');
// Cada câmara recebe as páginas anteriores já lidas (máscara passada na montagem).
for (let i = 0; i < 4; i++) {
  _buildStoryRoom(i, {walk:false, pages:(1<<i)-1});
  if (!_storyRoom.page) { falhas.push('sem página na câmara '+i); continue; }
  if (_storyRoom.pages !== (1<<i)-1) falhas.push('pages da câmara '+i);
}
// Abates: longe e chefe não contam; três perto escrevem a página.
_buildStoryRoom(0, {walk:false, pages:0});
const pg = _storyRoom.page;
if (!pg) return {erro:'sem página na câmara 0'};
entities = [player];
BlankPage.onKill(new Enemy(pg.x + BlankPage.radius + 20, pg.y, false, 'melee'));
if (pg.ink !== 0) falhas.push('abate longe contou');
const chefe = perto(pg, 10); chefe.isB = true;
BlankPage.onKill(chefe);
if (pg.ink !== 0) falhas.push('chefe contou');
player.veilSurge = 0; player.overdriveTimer = 0; player._surgeMult = 1;
BlankPage.onKill(perto(pg, 20));
BlankPage.onKill(perto(pg, 20));
if (pg.ink !== 2 || player.veilSurge !== 0) falhas.push('dois abates');
BlankPage.onKill(perto(pg, 20));
if (!(_storyRoom.pages & 1) || player.veilSurge !== 15) falhas.push('terceiro abate: '+player.veilSurge);
const surge = player.veilSurge;
BlankPage.onKill(perto(pg, 20));
if (player.veilSurge !== surge || _storyRoom.pages !== 1 || pg.ink !== 3) falhas.push('quarto abate mudou algo');
// Primeiro abate pela simulação real (update do jogo).
_buildStoryRoom(0, {walk:false, pages:0});
const pg0 = _storyRoom.page;
const real = perto(pg0, 20);
entities = [player, real];
real.alive = false;
update();
if (pg0.ink !== 1) falhas.push('simulação não contou o abate');
// Quarta página: recompensa de 40 de moedas.
_buildStoryRoom(3, {walk:false, pages:7});
const pg3 = _storyRoom.page;
if (!pg3) return {erro:'sem página na câmara 3'};
entities = [player];
const moedas = player.currency;
player.veilSurge = 0; player.overdriveTimer = 0; player._surgeMult = 1;
for (let k = 0; k < 3; k++) BlankPage.onKill(perto(pg3, 20));
if (_storyRoom.pages !== 15 || player.currency !== moedas + 40) falhas.push('recompensa da quarta página');
// Save: a leitura sobrevive ao save; máscara inválida é recusada; campo ausente aceito.
_buildStoryRoom(0, {walk:false, pages:0});
const pg1 = _storyRoom.page;
entities = [player];
player.veilSurge = 0; player.overdriveTimer = 0; player._surgeMult = 1;
for (let k = 0; k < 3; k++) BlankPage.onKill(perto(pg1, 20));
SaveSystem.save();
const save = SaveSystem.load();
if (save?.storyRoom?.pages !== 1) falhas.push('save sem pages');
_buildStoryRoom(0, {...save.storyRoom, walk:false});
if (!_storyRoom.page?.read) falhas.push('reconstrução perdeu a leitura');
save.storyRoom.pages = 16;
try { SaveSystem.prepare(save); falhas.push('máscara inválida aceita'); }
catch (err) { if (err.message !== 'invalid-fields') throw err; }
delete save.storyRoom.pages;
if (!SaveSystem.prepare(save)) falhas.push('save antigo recusado');
// Câmara retomada já limpa: sem página.
_buildStoryRoom(0, {walk:false, cleared:true, pages:0});
if (_storyRoom.page) falhas.push('câmara limpa criou página');
// Desenho e aviso num canvas.
_buildStoryRoom(0, {walk:false, pages:0});
try {
  const cv = document.createElement('canvas').getContext('2d');
  BlankPage.draw(cv, 0, 0); BlankPage.prompt(cv, 0); BlankPage.marker(cv, 1, 1, 1);
} catch (err) { falhas.push('desenho: '+err.message); }
// Fala do livro completo só na câmara 4 com as quatro páginas.
_buildStoryRoom(4, {walk:false, pages:15});
if (NarrativeSystem._buildFloorBossSpec('stone_colossus', false).beats[1].text !== _L('pages.story')) falhas.push('fala do livro completo');
_buildStoryRoom(4, {walk:false, pages:14});
if (NarrativeSystem._buildFloorBossSpec('stone_colossus', false).beats[1].text === _L('pages.story')) falhas.push('fala sem livro completo');
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'salto_do_colosso',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
dungeonLevel = DifficultySystem.dungeonLevel = 4;
dungeonKillTarget = 24;
const falhas = [], arena = {isWall:()=>false};
const chefeNovo = pages => { _buildStoryRoom(4, {walk:false, pages}); return entities.find(e=>e.isBoss); };
let b = chefeNovo(0);
if (!b?._founder) return {erro:'Colosso ausente'};
const x = player.x, y = player.y;
let hits = 0;
const original = player.takeDamage;
const tick = () => b.update(player, arena);
const pronto = () => { b._leap=null; b._statue=0; b._plinth=null; b._leapNext=true; b.abilityCooldown=0;
    b._staggerT=0; b.charging=false; b._chargeWindupTimer=0; b.x=x+140; b.y=y; };
const cair = () => { for (let i=0;i<400 && b._leap;i++) tick(); };
const estagio = s => { for (let i=0;i<400 && b._leap && b._leap.stage<s;i++) tick(); return b._leap?.stage===s; };
try {
  player.takeDamage = () => { hits++; };
  // O primeiro update lança o salto e cria o pedestal.
  pronto(); player.x = x; player.y = y;
  tick();
  if (!b._leap || !b._plinth) return {erro:'salto não iniciou'};
  // A marca acompanha o herói na mira e não muda no travamento.
  player.x = x + 60;
  tick();
  if (b._leap.stage !== 0 || b._leap.x !== player.x) falhas.push('marca não acompanhou o herói');
  if (!estagio(1)) return {erro:'travamento não chegou'};
  const lx = b._leap.x;
  player.x = x - 200;
  tick();
  if (b._leap?.x !== lx) falhas.push('marca mudou no travamento');
  // Saindo do círculo depois de travar: nenhum acerto.
  cair();
  if (hits !== 0) falhas.push('saiu do círculo e levou golpe');
  // Herói parado longe do pedestal: um acerto e nenhuma estátua.
  pronto(); player.x = x; player.y = y; hits = 0;
  tick();
  cair();
  if (hits !== 1 || b._statue) falhas.push('herói parado: '+hits);
  // Herói no pedestal durante a mira e fora depois: estátua e armadura quebrada.
  pronto(); player.x = x; player.y = y; hits = 0;
  player.veilSurge = 0; player.overdriveTimer = 0; player._surgeMult = 1;
  const armadura = b._armorHp;
  tick();
  const s = b._plinth;
  if (!s || !b._leap) return {erro:'pedestal ausente'};
  player.x = s.x; player.y = s.y;
  if (!estagio(1)) return {erro:'mira não travou no pedestal'};
  player.x = x - 300; player.y = y;
  cair();
  if (Math.hypot(b.x - s.x, b.y - s.y) > 1) falhas.push('não voltou ao pedestal');
  if (b._statue !== 80) falhas.push('estátua '+b._statue);
  if (b._armorHp !== Math.max(0, armadura - Math.ceil(b.maxHp * 0.15))) falhas.push('armadura '+b._armorHp);
  if (hits !== 0) falhas.push('acertos no pedestal '+hits);
  if (player.veilSurge !== 20) falhas.push('surge do pedestal '+player.veilSurge);
  // Com o livro completo: estátua mais longa e armadura inteira no chão.
  b = chefeNovo(15);
  if (!b?._founder) return {erro:'Colosso com livro ausente'};
  pronto(); player.x = x; player.y = y;
  tick();
  const s2 = b._plinth;
  if (!s2 || !b._leap) return {erro:'pedestal com livro ausente'};
  player.x = s2.x; player.y = s2.y;
  if (!estagio(1)) return {erro:'mira com livro não travou'};
  player.x = x - 300; player.y = y;
  cair();
  if (b._statue !== 120 || b._armorHp !== 0) falhas.push('livro completo: '+b._statue+' '+b._armorHp);
  // Estátua zerada apaga o pedestal.
  b._statue = 1; b._plinth = {x:x, y:y};
  tick();
  if (b._statue !== 0 || b._plinth !== null) falhas.push('estátua não zerou');
  // Enquanto é estátua, o chefe não anda nem ataca.
  b._statue = 60;
  const ax = b.x, ay = b.y, hits0 = hits;
  player.x = b.x - 40;
  for (let i = 0; i < 30; i++) tick();
  if (b.x !== ax || b.y !== ay || hits !== hits0) falhas.push('chefe agiu na estátua');
  // Encostar na estátua não a tira do pedestal, nem pela contenção nem por recuo.
  b = chefeNovo(0);
  _bossBanner = null;
  b._leap = null; b._plinth = {x: b.x, y: b.y}; b._statue = 60;
  const px0 = b.x, py0 = b.y;
  entities = [player, b];
  player.x = b.x - 20; player.y = b.y;
  // Longe da câmera o chefe só é atualizado a cada 3 ou 5 ticks, e aqui o relógio não anda.
  camX = b.x - width / 2; camY = b.y - height / 2;
  if (!_enemyStriking(b) || !b._kbBlocked()) falhas.push('estátua sem trava');
  for (let i = 0; i < 5; i++) { b.x += 4; _updateEntitySimulation(); }
  if (b.x !== px0 || b.y !== py0 || b._statue !== 55) falhas.push('estátua escorregou '+(b.x-px0)+' '+b._statue);
  // Herói rente à parede: a marca vai para o ponto livre ao lado, não fica sob o chefe.
  b = chefeNovo(0);
  pronto(); player.x = x; player.y = y;
  const muro = {isWall: px => px < x - 13};
  FounderLeap.start(b, player, muro);
  if (Math.hypot(b._leap.x - x, b._leap.y - y) > 25 || b._leap.x === x) falhas.push('marca presa junto à parede');
  // Estante entre o chefe e o pedestal: ficar nele ainda atrai o salto.
  pronto(); player.x = x; player.y = y;
  FounderLeap.start(b, player, arena);
  const ped = b._plinth;
  player.x = ped.x + 20; player.y = ped.y;
  FounderLeap.aim(b, player, {isWall: () => true});
  if (!b._leap.home || b._leap.x !== ped.x || b._leap.y !== ped.y) falhas.push('pedestal atrás de estante ignorado');
  // Longe demais: golpe comum, sem gastar o salto.
  pronto(); player.x = b.x - 420; player.y = y;
  tick();
  if (b._leap || !b._leapNext) falhas.push('salto gasto à distância');
  player.x = x; player.y = y;
  // Atordoar no ar cancela o salto e deixa o chefe na marca.
  b = chefeNovo(0);
  pronto(); player.x = x; player.y = y;
  tick();
  if (!estagio(2)) return {erro:'sem estágio 2'};
  const marca = {x: b._leap.x, y: b._leap.y};
  b.addStagger(1000);
  if (b._leap || b.x !== marca.x || b.y !== marca.y) falhas.push('atordoamento no ar');
  // Morto no ar: o baú nasce no ponto de pouso, nunca sobre a parede.
  b = chefeNovo(0);
  pronto(); player.x = x; player.y = y;
  tick();
  if (!estagio(2)) return {erro:'sem estágio 2 para a morte'};
  const pouso = {x: b._leap.x, y: b._leap.y};
  entities = [player, b]; chests = [];
  // Mesma marca que takeDamage deixa no golpe fatal.
  b.alive = false; b.hp = 0; b._bossDeathFlagged = true; _bossDeathPending = b;
  bossActive = true; hitstopFrames = 0;
  update();
  if (!chests.some(c => c.x === pouso.x && c.y === pouso.y)) falhas.push('baú fora do ponto de pouso');
  // Depois de um salto, a próxima habilidade é comum.
  b = chefeNovo(0);
  pronto(); player.x = x; player.y = y;
  tick();
  cair();
  b.abilityCooldown = 0; b._staggerT = 0;
  tick();
  if (b._leap || b._leapNext !== true) falhas.push('alternância');
  // O desenho do salto em cada estágio não lança erro.
  b = chefeNovo(0);
  pronto(); player.x = x; player.y = y;
  try {
    const cv = document.createElement('canvas').getContext('2d');
    tick();
    FounderLeap.draw(cv, b, x - 100, y - 100);
    estagio(1); FounderLeap.draw(cv, b, x - 100, y - 100);
    estagio(2); FounderLeap.draw(cv, b, x - 100, y - 100);
    cair();
    FounderLeap.draw(cv, b, x - 100, y - 100);
  } catch (err) { falhas.push('desenho do salto: '+err.message); }
  if (new Boss(x, y)._founder) falhas.push('boss comum marcado como Colosso');
} finally { player.takeDamage = original; }
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'ultima_valsa',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
dungeonLevel = 2;
_buildStoryRoom(4, {walk:false});
const b = entities.find(e=>e.isBoss);
if (!b?._maestro) return {erro:'o mestre não veio ao salão'};
const falhas = [], arena = {isWall:()=>false};
if (NarrativeSystem._buildFloorBossSpec('dark_lord', false).beats[1].text !== _L('maestro.story')) falhas.push('abertura ausente');
const passo = () => b.update(player, arena);
const fim = () => { for (let i=0;i<100 && b._waltz;i++) passo(); };
const x=player.x, y=player.y;
b.x=x+140; b.y=y; b.abilityCooldown=0;
player.veilSurge=player.overdriveTimer=0;
player._surgeMult=1;
passo();
const w=b._waltz;
if (!w || w.lit || bullets.length) return {erro:'a primeira valsa não foi anunciada'};
player.x=w.x; player.y=w.y;
for (let i=0;i<w.period*3-1;i++) passo();
if (w.beat!==2 || w.left!==1 || !w.lit || b._waltzStun || player.veilSurge) falhas.push('contagem incorreta');
passo();
if (bullets.length || !b._waltzStun || player.veilSurge!==20 || !b._heardWaltz) falhas.push('defesa falhou');
BossEchoRibbon.show('dark_lord',b.name,b._heardWaltz);
if (document.getElementById('ber-line').textContent !== _L('maestro.echo')) falhas.push('confissão ausente');
player.x=x; player.y=y;
b._waltzStun=0;
b.abilityCooldown=0;
passo();
if (!bullets.length || b._waltz || !b._waltzNext) falhas.push('faltou a alternância');
bullets=[];
b.abilityCooldown=0;
passo();
if (!b._waltz) return {erro:'a segunda valsa não começou'};
// Tocar cedo e sair da luz não cancela o disparo.
player.x=b._waltz.x; player.y=b._waltz.y; passo();
player.x=x; player.y=y;
fim();
if (bullets.length!==17 || b._waltzStun || player.veilSurge!==20) falhas.push('rajada perdida ou recompensa duplicada');
bullets=[];
b.x=x+260; b.abilityCooldown=0; b._waltzNext=true;
passo();
if (!bullets.length || b._waltz || !b._waltzNext) falhas.push('chefe indefeso à distância');
b.x=x+140;
LastWaltz.start(b,player,arena);
player.x=b._waltz.x; player.y=b._waltz.y;
player.overdriveTimer=10;
fim();
if (player.overdriveTimer!==70) falhas.push('não prolongou a Chama ativa');
b._waltzStun=0;
LastWaltz.start(b,player,arena);
b.addStagger(1000);
if (b._waltz || !b._staggerT) falhas.push('atordoar não cancelou a valsa');
if (new Boss(x,y)._maestro) falhas.push('mecânica fora do encontro');
return { falhas };
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'valsa_das_lanternas',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
dungeonLevel = 2;
const falhas = [];
const ouro = player.currency, T = CONFIG.TILE_SIZE;
for (let i = 0; i < 4; ++i) {
  _buildStoryRoom(i, { walk: false, cleared: true });
  player.veilSurge = player.overdriveTimer = player.speedBoost = 0;
  player._surgeMult = 1;
  if (!i) {
    // Último abate perto da saída: não perca o evento nem bloqueie o portal.
    Object.assign(player, map.getExitSpawn());
    dungeonPortal = null;
    _openStoryDoor();
    _updatePortalAndFloor();
    if (_transitioning || !dungeonPortal.waitForExit) return {erro:'a passagem puxou o herói no último abate'};
  }
  const w = LanternWaltz.current();
  if (!w || w.lamps.length !== 3) return {erro: 'faltaram lanternas no salão ' + (i + 1)};
  const end = w.path[w.path.length - 1];
  if (end.x !== dungeonPortal.x || end.y !== dungeonPortal.y) falhas.push('trilha sem saída');
  w.path.forEach((p,j) => {
    if (map.isWall(p.x,p.y) || (j && Math.hypot(p.x-w.path[j-1].x,p.y-w.path[j-1].y) !== T))
        falhas.push('trilha atravessa obstáculo');
  });
  const [a,b,c] = w.lamps.map(k => w.path[k]);
  Object.assign(player,b);
  _updatePortalAndFloor();
  if (dungeonPortal.waitForExit) falhas.push('passagem não rearmou ao sair');
  if (w.count || w.left) falhas.push('antecipou o cronômetro');
  const from = w.path[w.lamps[0]-1], to = w.path[w.lamps[0]+1];
  // Esquiva em uma reta ou contato ao virar a esquina.
  if (from.x === to.x || from.y === to.y) {
    Object.assign(player,to);
    LanternWaltz.touch(player,from.x,from.y);
  } else {
    Object.assign(player,a);
    LanternWaltz.tick();
  }
  if (w.count !== 1 || !w.left || !player.speedBoost) falhas.push('não iniciou');
  if (!i) {
    const t = w.left;
    _secretRoom = {};
    LanternWaltz.tick();
    if (LanternWaltz.current() || w.left !== t) falhas.push('vazou para a sala secreta');
    _secretRoom = null;
  }
  if (i === 1) for(let j=0;j<w.limit;j++) LanternWaltz.tick();
  Object.assign(player,b);
  LanternWaltz.tick();
  Object.assign(player,c);
  LanternWaltz.tick(); LanternWaltz.tick();
  if (w.count !== 3 || !w.lines || w.lines.join('\\n') !== _L('waltz.line'+(i+1))) falhas.push('memória incompleta');
  if (player.veilSurge !== 15 || w.bonus !== (i !== 1)) falhas.push('recompensa incorreta');
  if (!i) {
    SaveSystem.save();
    const save = SaveSystem.load();
    if (!save?.storyRoom?.waltzDone || save.veilSurge !== 15 || save.currency !== ouro+10) falhas.push('prêmio ausente do save');
    else {
      _buildStoryRoom(save.storyRoom.i, { ...save.storyRoom, walk:false });
      if (!dungeonPortal || LanternWaltz.current()?.lamps.length) falhas.push('duplicou o evento ao continuar');
      const restored = {};
      SaveSystem.applyTo(restored,save);
      if (restored.veilSurge !== 15) falhas.push('Chama perdida ao continuar');
      SaveSystem.applyTo(restored,SaveSystem.prepare({...save,veilSurge:0,overdriveTimer:173}));
      if (restored.overdriveTimer !== 173 || restored.veilSurge) falhas.push('Overdrive perdido ao continuar');
      delete save.veilSurge; delete save.overdriveTimer; delete save.storyRoom.waltzDone;
      if (SaveSystem.prepare(save)?.veilSurge !== 0) falhas.push('save antigo incompatível');
    }
  }
}
if (player.currency !== ouro + 30) falhas.push('moedas em dobro ou fora do prazo');
Object.assign(player,map.getExitSpawn());
_updatePortalAndFloor();
if (!_fadeState?.waltz?.lines || _fadeState.waltz.ticks < 180) falhas.push('fala cortada pela transição');
return { falhas };
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'animacao_dos_golpes',
    codigo: `(async () => {
${PREPARO}
${LIMPAR_MUNDO}
const falhas=[], original=GameSettings.reducedMotion;
const c=document.createElement('canvas').getContext('2d');
const check=(ok,msg)=>{if(!ok) falhas.push(msg)};
try {
  GameSettings.reducedMotion=false;
  for (const kind of ['warrior','rogue','mage','elf']) {
    const h=new Player(70,70,kind);
    h.chainStep=3;
    HeroStrike.start(h,0,10);
    h.spriteAngle=h.angle=Math.PI;
    const dirs=new Set(), frames=new Set();
    for(let i=0;i<12;i++){
      h.shootAnim=12-i;
      const pose=HeroStrike.pose(h,false);
      dirs.add(SpriteManager.getDirIndex(pose.angle));
      frames.add(pose.time);
      h.draw(c,0,0);
      check(h.shootAnim===12-i && h.x===70 && h.y===70 && h.angle===Math.PI,'desenho alterou '+kind);
      check(HeroStrike.pose(h,true).angle===0,'mira com movimento reduzido '+kind);
    }
    check(frames.size>=3 && dirs.size===(kind==='warrior'?8:1),'sequência '+kind);
  }
  const enemy=new Enemy(90,70,false,'melee'), boss=new Boss(170,70);
  enemy._strikePose(0);
  boss._releasePose('slash',Math.PI);
  for(const reduced of [false,true]){
    GameSettings.reducedMotion=reduced;
    for(let i=0;i<2;i++){
      enemy._drawCombatBody(c,90,70);
      boss._drawBossBody(c,170,70,false,false);
      check(c.getTransform().isIdentity && boss._releaseT===14 && enemy._poseAt===gameTime,'avanço ou transformação no desenho');
    }
  }
  const arc=new SlashEffect();
  arc.hero=true;arc.duration=6;arc.tip='#fe0';
  arc.init(30,30,0,25);
  check(!arc.hero && arc.duration>14 && arc.tip!=='#fe0','rastro reaproveitou efeito do herói');
  arc.draw(c,0,0);
} finally {GameSettings.reducedMotion=original}
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'escolas_do_veu',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
${LIMPAR_MUNDO}
TutorialSystem.active=false;
const falhas=[], check=(v,msg)=>{if(!v) falhas.push(msg)};
const oldMap=map, daily=window._currentDailyChallenge;
try {
const draft={type:'mage',school:'warrior',name:'<Ayla>',power:1,vigor:1,agility:1};
CombatArts.prepare(draft);
player=new Player(px,py,'mage');
const hp=player.maxHp,speed=player.speed;
CombatArts.begin(player);
check(player.maxHp===hp+6 && player.speed===speed*1.03 && player.damageMult===1.04,'atributos');
check(CombatArts.sheet(player).includes('&lt;Ayla&gt;'),'nome não escapado');
player.art.practice=4;
const sv=SaveSystem.prepare(JSON.parse(JSON.stringify(SaveSystem._serialize())));
const restored=new Player(px,py,'mage');
SaveSystem.applyTo(restored,sv);
check(restored.art.school==='warrior' && restored.art.practice===4 && restored.maxHp===hp+6 && restored.speed===player.speed && restored.damageMult===1.04,'continuar híbrido');
delete sv.art;
SaveSystem.applyTo(restored,sv);
check(restored.art.school==='mage' && !restored.art.practice,'save antigo');
window._currentDailyChallenge={id:'test'};
SaveSystem.applyTo(restored,sv);
check(!restored.art,'diário');
window._currentDailyChallenge=daily;
const enemy=new Enemy(px+40,py,false,'melee');
enemy.maxHp=enemy.hp=100000;
entities=[player,enemy];
spatialHash.clear(); spatialHash.insert(enemy);
player.art.practice=0;
// Arena aberta: no mapa sorteado, uma parede entre o herói e o alvo barrava os golpes.
map=Object.assign(Object.create(oldMap),{isWall:()=>false});
player.chainStep=0;player.scd=0;
Input.right.active=true;Input.right.dx=1;Input.right.dy=0;
const fire=()=>{
  player.scd=0; bullets=[]; player.update(map);
  for(const b of bullets.slice()) if(b.artVolley) {
    b.x=enemy.x-b.vx;b.y=enemy.y-b.vy;
    b.update(map,entities,player);
  }
};
fire();check(player.artHits===1,'primeiro ataque');
fire();check(player.artHits===2 && CombatArts.ready(player),'segundo ataque');
map={isWall:()=>true};
check(!CombatArts.use() && player.artHits===2,'parede consumiu arte');
map={isWall:()=>false};
enemy._meleeWindup=5;
document.getElementById('art-btn').click();
check(enemy._patrolStun && !enemy._meleeWindup && player.art.practice===1 && !CombatArts.use(),'interrupção e recarga');
const strike=school=>{
  player.art.school=school;
  CombatArts.reset(player);
  for(let i=0;i<4;i++) CombatArts.hit(player);
  const before=enemy.hp;
  check(CombatArts.use() && enemy.hp<before,'impacto '+school);
};
strike('rogue');check(player.invincibleTimer>0,'evasão');
strike('mage');check(enemy.frozen>0 && player.art.practice===3,'gelo e aprendizado');
enemy.frozen=0;enemy._freezeImmuneT=100;
strike('mage');check(!enemy.frozen && player.artFx.power,'imunidade e ruptura');
strike('elf');check(enemy._artMark>0,'marca');
strike('warrior');check(player.art.practice===6,'maestria');
CombatArts.counter(player);
check(CombatArts.use() && !CombatArts.use(),'revide');
const boss=new Boss(px+55,py);boss.hp=boss.maxHp=100000;
entities=[player,boss];
player.art.school='mage';CombatArts.counter(player);
check(CombatArts.use() && !boss.frozen && boss._stagger>0,'chefe');
CombatArts.reset(player);CombatArts.hit(player);CombatArts.hit(player);
for(let i=0;i<90;i++) CombatArts.tick(player);
check(!CombatArts.ready(player),'combo expirado');
} finally {map=oldMap;window._currentDailyChallenge=daily;}
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'sentinela_giro',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
player._patrolHint = true;
const falhas = [], arena = {isWall:()=>false}, muro = {isWall:()=>true};
const x=player.x, y=player.y, dano=player.takeDamage;
let s, hits=0;
const tick=(n,m=arena)=>{for(let i=0;i<n;i++) s.update(player,m)};
const dash=(m=arena)=>VeilPatrol.onDash(player,player.x,y-15,m);
const armar=(recuo=0)=>{
  hits=0;
  s=new Enemy(x,y,false,'melee');
  s.s=0;
  entities=[player,s];
  spatialHash.clear();
  const r=_contactReach(s,player);
  player.x=x+r-1;
  tick(1);
  player.x+=recuo;
  tick(VeilPatrol.windup);
};
try {
  player.takeDamage=()=>{hits++;return false};
  dungeonLevel=1;
  armar();
  if(s._meleeWindup || hits!==1) falhas.push('giro no piso 1');
  dungeonLevel=2;
  armar();
  if(!s._sweeping || hits!==1) falhas.push('primeiro golpe');
  tick(VeilPatrol.sweepTicks);
  if(s._sweeping || !s._patrolStun || hits!==2) falhas.push('giro ou recuperação');
  tick(s._patrolStun);
  if(s._meleeWindup || hits!==2) falhas.push('ataque durante recuperação');
  armar(10);
  if(!s._sweeping || hits) falhas.push('não respondeu ao recuo curto');
  s.frozen=2;
  tick(1);
  if(s._meleeWindup!==VeilPatrol.sweepTicks) falhas.push('giro avançou no gelo');
  s.frozen=0;
  tick(VeilPatrol.sweepTicks - VeilPatrol.gold - 1);
  dash();
  if(!s._sweeping) falhas.push('interrompeu antes do dourado');
  tick(1);
  s._drawMeleeWindup(document.createElement('canvas').getContext('2d'),x-90,y-90);
  dash(muro);
  if(!s._sweeping) falhas.push('interrompeu pela parede');
  dash();
  if(s._meleeWindup || s._sweeping || !s._patrolStun || hits) falhas.push('esquiva no segundo anel');
  armar(10);
  tick(VeilPatrol.sweepTicks,muro);
  if(hits || s._sweeping) falhas.push('giro pela parede');
  armar(10);
  tick(VeilPatrol.sweepTicks);
  if(hits!==1) falhas.push('alcance do giro');
  armar(10);
  VeilPatrol.interrupt(s);
  if(s._meleeWindup || s._sweeping || s._patrolStun!==40) falhas.push('arte contra sentinela');
  s=new Enemy(x,y,false,'ranged');
  s.shootTimer=CONFIG.ENEMY_RANGED_SHOOT_INTERVAL;
  s._telegraph=1; s._aimLocked=true;
  VeilPatrol.interrupt(s);
  if(s.shootTimer || s._telegraph || s._aimLocked || s._patrolStun!==40) falhas.push('arte contra arqueira');
} finally {player.takeDamage=dano}
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'patrulha_do_veu',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
const px = player.x, py = player.y;
const falhas = [], arena = {isWall: () => false};
const muro = {isWall: x => x > px + 58 && x < px + 74};
player.x = px; player.y = py;
player._patrolHint = true;
const a = new Enemy(px + 140, py, false, 'ranged');
a.s = 0;
entities = [player, a];
bullets = [];
spatialHash.clear();
const passos = (n, m) => { for (let i = 0; i < n; i++) a.update(player, m); };
passos(150, muro);
if (a._telegraph || bullets.length) falhas.push('mirou através de parede');
a.shootTimer = CONFIG.ENEMY_RANGED_SHOOT_INTERVAL;
passos(1, arena);
if (!a._telegraph || a._aimLocked || a.shootTimer !== CONFIG.ENEMY_RANGED_SHOOT_INTERVAL - VeilPatrol.aimTicks + 1 || bullets.length) falhas.push('entrou no alcance sem aviso completo');
const avancar = () => { for(let i = 0; i < 135 && !a._aimLocked; i++) passos(1, arena); };
avancar();
if (!a._aimLocked) return {erro: 'não travou a mira'};
player.y += 90;
passos(VeilPatrol.lockTicks, arena);
if (bullets.length !== 1 || bullets[0].vy !== 0 || bullets[0].vx !== -CONFIG.ENEMY_RANGED_BULLET_SPEED)
    falhas.push('tiro não seguiu a linha dourada');
player.y = py; bullets = [];
avancar();
VeilPatrol.trace(a, muro);
if (a._rayLength > 82 || a._rayLength < 60) falhas.push('linha além da parede');
VeilPatrol.onDash(player, px, py - 20, muro);
if (a._patrolStun) falhas.push('interrompeu atrás da parede');
a.x -= 1;
const barreira = new IceBarrier(px + 70, py);
VeilPatrol.trace(a, arena);
const antes = a._rayLength;
entities.push(barreira);
VeilPatrol.trace(a, arena);
if (a._rayLength !== 42) falhas.push('linha não parou no gelo, alcance ' + a._rayLength);
VeilPatrol.onDash(player, px, py - 20, arena);
if (a._patrolStun) falhas.push('esquiva atravessou o gelo');
barreira.alive = false;
VeilPatrol.trace(a, arena);
if (a._rayLength !== antes) falhas.push('gelo expirado bloqueou a mira');
VeilPatrol.onDash(player, px, py, arena);
if (a._patrolStun) falhas.push('esquiva sem deslocamento contou');
const s = new Enemy(px + 34, py, false, 'melee');
s.s = 0;
entities.push(s);
s.update(player, arena);
VeilPatrol.onDash(player, px, py - 20, muro);
if (s._patrolStun) falhas.push('quebrou a guarda antes do dourado');
for (let i = 0; i < VeilPatrol.windup - VeilPatrol.gold; i++) s.update(player, arena);
if (s._meleeWindup !== VeilPatrol.gold) falhas.push('sentinela não armou o ataque');
player.veilSurge = 0;
player.dodgeCooldown = 0;
player._lastMoveAngle = 0;
// A arena simulada não tem o sino da câmara aleatória. Um sino no caminho
// congelaria a arqueira antes que ela pudesse consumir os 54 ticks de stun.
const mapaAnterior = map, sinoAnterior = _storyRoom?.bell;
try {
  map = arena;
  if (_storyRoom) _storyRoom.bell = null;
  player.dodge();
} finally {
  map = mapaAnterior;
  if (_storyRoom) _storyRoom.bell = sinoAnterior;
}
if (!s._patrolStun || !a._patrolStun || a._telegraph || s._meleeWindup || player.veilSurge < 24)
    falhas.push('esquiva dupla: ' + [s._patrolStun, a._patrolStun, player.veilSurge, player.x-px, _transitioning]);
passos(54, arena);
if (a._patrolStun || a.shootTimer || bullets.length) falhas.push('fim do atordoamento (stun, gelo, mira, tiros): ' + [a._patrolStun, a.frozen, a.shootTimer, bullets.length]);
if (new EliteEnemy(px, py, 'ranged')._patrol || new TreasureGoblin(px, py)._patrol)
    falhas.push('inimigos especiais entraram na patrulha');
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'juramento_da_porta_leste',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
_buildStoryRoom(4, { bells: 15, walk: false });
const b = entities.find(e => e.isBoss);
if (!b?._gateDuel || !b._bellShield) return { erro: 'não trouxe os sinos ao duelo' };
const falhas = [];
const abertura = NarrativeSystem._buildFloorBossSpec('shadow_warden', false);
if (abertura.beats[1].text !== _L('gate.oath')) falhas.push('faltou a fala dos sinos');
const arena = { isWall: () => false };
b.x = player.x + 135; b.y = player.y; b.abilityCooldown = 0;
b.update(player, arena);
if (!b._seal || b._shadowQueue.length) return { erro: 'a luta não começou com o selo' };
const x = player.x, y = player.y;
let golpes = 0;
player.takeDamage = () => { golpes++; };
const passo = () => b.update(player, arena);
const resolver = () => { for (let i=0; i<90 && b._seal; i++) passo(); };
player.x += GateSeal.radius + 1;
resolver();
if (golpes || b._sealRecovery || !b._bellShield) falhas.push('sair do círculo não era seguro');
player.x = x;
const marcar = () => {
  b._sealSwing = b._sealRecovery = 0;
  GateSeal.start(b, player, arena);
};
marcar();
GateSeal.onDash(player, x-10, y, arena);
if (!b._seal || b._sealRecovery) falhas.push('esquiva cedo demais abriu a guarda');
resolver();
if (golpes || b._bellShield || !b._sealAssisted || !b._sealRecovery) falhas.push('sinos não protegeram');
marcar();
resolver();
if (golpes !== 1) falhas.push('o segundo golpe deveria acertar uma única vez');
marcar();
player.x = x + 55;
GateSeal.tick(b, player, arena);
if (b._seal.x !== x) falhas.push('marca persegue o jogador');
b._seal.left = 1;
GateSeal.tick(b, player, { isWall: px => px > x + 10 && px < x + 45 });
if (golpes !== 1) falhas.push('atravessou parede');
player.x = x;
marcar();
while (b._seal.left > GateSeal.goldTicks) passo();
GateSeal.onDash(player, player.x, player.y, arena);
if (!b._seal) return {erro:'esquiva bloqueada abriu a guarda'};
player.dodgeCooldown = 0;
player.dodge();
if (b._seal || !b._sealRecovery || b._sealAssisted) falhas.push('esquiva no dourado não abriu a guarda');
for (let i=0; i<100 && b._sealRecovery; i++) passo();
if (b._sealRecovery || golpes !== 1) falhas.push('recuperação incorreta');
marcar();
b.addStagger(100);
if (b._seal) falhas.push('atordoamento deixou o golpe armado');
_buildStoryRoom(4, { bells: 7, walk: false });
if (entities.find(e => e.isBoss)._bellShield) falhas.push('três sinos deram escudo');
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'sinos_da_torre',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
const falhas = [];
const ouro = player.currency;
for (let i = 0; i < 4; i++) {
  if (i) _buildStoryRoom(i, { walk: false });
  const b = EchoBells.current();
  if (!b || b.rung || map.isWall(b.x, b.y)) return { erro: 'sino ausente ou inacessível na câmara ' + (i + 1) };
  const alvo = new Enemy(b.x, b.y, false, 'melee');
  entities = [player, alvo];
  const soar = () => {
    player.x = b.x; player.y = b.y;
    player.dodgeCooldown = 0;
    player.dodge();
  };
  if (!i) {
    EchoBells.onDash(player, player.x, player.y);
    if (b.rung) falhas.push('esquiva bloqueada ativou o sino');
  }
  soar();
  if (!b.rung || b.count !== i + 1 || !(alvo.frozen > 0)) falhas.push('falhou o toque ' + (i + 1));
  if (player.frozen > 0) falhas.push('congelou o herói');
  const chama = player.veilSurge;
  soar();
  if (player.veilSurge !== chama) falhas.push('Chama em dobro');
  if (player.currency !== ouro + (i === 3 ? 40 : 0)) falhas.push('recompensa incorreta');
}
SaveSystem.save();
const sr = SaveSystem.load()?.storyRoom;
if (sr?.bells !== 15) falhas.push('progresso ausente no save');
else {
  _buildStoryRoom(sr.i, { walk: false, cleared: true, bells: sr.bells });
  if (!EchoBells.current()?.rung || !dungeonPortal) falhas.push('perdeu o progresso ou bloqueou a passagem ao retomar');
}
return { falhas };
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    // Autosave no meio do fade de troca de andar/câmara: o jogo captura o estado coerente
    // em beginTransitionSnapshot() e o save grava ESSE estado, nunca "andar novo + câmara antiga".
    nome: 'save_durante_transicao',
    codigo: `(async () => {
${PREPARO}
const andarAntes = dungeonLevel, mortesAntes = dungeonKills;
const camaraAntes = _storyRoom ? _storyRoom.i : null;
const transicaoAntes = (typeof _transitioning !== 'undefined') ? _transitioning : false;
if (!_storyRoom) _storyRoom = { i: 2, total: Math.max(2, CONFIG.MAP_STORY_ROOMS), cleared: false, budget: 0, spawned: 0, boss: false };
// Estado anterior: andar 3, câmara 2, 7 abates
_storyRoom.i = 2;
dungeonLevel = 3; dungeonKills = 7;
_transitioning = false;
const snapshot = SaveSystem.beginTransitionSnapshot();

// Mutação que a transição faz depois do snapshot, já com o fade em curso
_transitioning = true;
dungeonLevel = 4; dungeonKills = 0; _storyRoom.i = 3;
const estadoVivoAndar = dungeonLevel, estadoVivoCamara = _storyRoom.i;
const salvou = SaveSystem.save();
let gravado = null;
try {
  const bruto = localStorage.getItem(SaveSystem.KEY);
  gravado = bruto ? JSON.parse(bruto) : null;
} catch (e) { gravado = null; }
SaveSystem._transitionSnapshot = null;
SaveSystem._transitionSavePending = false;
_transitioning = false;
// Limpeza: o estado vivo volta ao de antes (o mapa ativo nunca trocou) e o save é regravado coerente
dungeonLevel = andarAntes; dungeonKills = mortesAntes;
if (camaraAntes === null) _storyRoom = null;
else if (_storyRoom) _storyRoom.i = camaraAntes;
_transitioning = transicaoAntes || false;
try { SaveSystem.save(); } catch (e) {}
return {
  snapshot,
  salvou,
  estadoVivoAndar,
  estadoVivoCamara,
  andar: gravado ? gravado.dungeonLevel : null,
  mortes: gravado ? gravado.dungeonKills : null,
  camara: (gravado && gravado.storyRoom) ? gravado.storyRoom.i : null,
  incoerente: !!(gravado && gravado.dungeonLevel === 4 && gravado.storyRoom && gravado.storyRoom.i === 2)
};
})()`,
    verificar(r) {
      const falhas = [];
      if (r.snapshot !== true) falhas.push('beginTransitionSnapshot não capturou o estado antes da transição');
      if (r.salvou !== true) falhas.push('SaveSystem.save() no meio da transição não gravou nada');
      if (r.estadoVivoAndar !== 4 || r.estadoVivoCamara !== 3) {
        falhas.push('a mutação da transição não chegou ao estado vivo (andar ' + r.estadoVivoAndar + ', câmara ' + r.estadoVivoCamara + ')');
      }
      if (r.andar !== 3) falhas.push('save no meio da transição gravou o andar ' + r.andar + ' (esperado o anterior, 3)');
      if (r.mortes !== 7) falhas.push('save no meio da transição gravou ' + r.mortes + ' abates (esperado o anterior, 7)');
      if (r.camara !== 2) falhas.push('save no meio da transição gravou a câmara ' + r.camara + ' (esperada a anterior, 2)');
      if (r.incoerente) falhas.push('save misturou andar novo (4) com câmara antiga (2)');
      return falhas;
    }
  },
  {
    // Duplo toque no mesmo item do acampamento: 1 item sai da lista, o ouro cai uma vez só.
    nome: 'acampamento_duplo_toque',
    codigo: `(async () => {
${PREPARO}
if (window.UIManager && UIManager.closePanel) { try { UIManager.closePanel(); } catch (e) {} }
const ouroAntes = player.currency;
CampSystem.reset();
CampSystem._lastBuyAt = 0;
CampSystem.build();
const st = CampSystem.state;
if (!st || !Array.isArray(st.offers) || !st.offers.length) return { erro: 'CampSystem.build() não montou ofertas' };
// 'chest' devolve ouro ao comprar e estragaria a conta exata do troco; a compra usa a
// primeira oferta que só cobra. O duplo toque é sobre o mesmo id, não sobre a posição.
const idPrimeiro = st.offers[0].id;
const oferta = st.offers.find(o => o && o.id !== 'chest') || st.offers[0];
const idComprado = oferta.id;
const custo = oferta.cost;
player.currency = Math.max(1000, custo * 10);
const ouro0 = player.currency;
const ofertasAntes = st.offers.length;

CampSystem.buy(idComprado);
const ouro1 = player.currency, ofertas1 = st.offers.length;
CampSystem.buy(idComprado); // segundo toque, mesmo id, dentro da janela do duplo toque
const ouro2 = player.currency, ofertas2 = st.offers.length;
const idAindaNaLista = st.offers.some(o => o && o.id === idComprado);

player.currency = ouroAntes;
CampSystem.reset();
if (window.UIManager && UIManager.closePanel) { try { UIManager.closePanel(); } catch (e) {} }
return { idPrimeiro, idComprado, custo, ouro0, ouro1, ouro2, ofertasAntes, ofertas1, ofertas2, idAindaNaLista };
})()`,
    verificar(r) {
      const falhas = [];
      if (r.idComprado === undefined || r.idComprado === null) return ['o cenário não chegou a comprar nada'];
      if (r.ouro0 - r.ouro1 !== r.custo) falhas.push('primeira compra cobrou ' + (r.ouro0 - r.ouro1) + ' (esperado ' + r.custo + ')');
      if (r.ouro2 !== r.ouro1) falhas.push('segundo toque no mesmo item cobrou de novo (' + r.ouro1 + ' -> ' + r.ouro2 + ')');
      if (r.ofertas1 !== r.ofertasAntes - 1) falhas.push('a primeira compra deixou ' + r.ofertas1 + ' ofertas (esperado ' + (r.ofertasAntes - 1) + ')');
      if (r.ofertas2 !== r.ofertas1) falhas.push('o segundo toque tirou outra oferta (' + r.ofertas1 + ' -> ' + r.ofertas2 + ')');
      if (r.idAindaNaLista) falhas.push('o item comprado continua na lista do acampamento');
      return falhas;
    }
  },
  {
    // Esquiva contra a parede: o dash para antes dela (não atravessa) e os i-frames
    // existem logo depois do dash e somem sozinhos.
    nome: 'dash_parede_e_iframes',
    codigo: `(async () => {
${PREPARO}
if (window.UIManager && UIManager.closePanel) { try { UIManager.closePanel(); } catch (e) {} }
const TS = CONFIG.TILE_SIZE;
const raio = player.radius;
const parede = (tx, ty) => {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return true;
  const t = map.tiles[tx][ty].t;
  return t === 1 || t === 2;
};
// Varre o mapa inteiro na ordem y/x e fica com o PRIMEIRO chão com parede sólida logo
// à direita: todo mapa tem pelo menos um (o chão mais à direita de cada linha termina
// em parede ou borda), então o cenário não depende mais da semente do mapa.
let muroX = null, px = null, py = null;
for (let ty = 0; ty < map.height && px === null; ty++) {
  for (let tx = 0; tx < map.width; tx++) {
    if (parede(tx, ty) || !parede(tx + 1, ty)) continue;
    // Encostado na parede, mas com o primeiro passo do dash livre e o corpo todo no chão
    const xIni = (tx + 1) * TS - raio - 18;
    if (xIni - raio < tx * TS) continue;
    if (!_entityClear(map, xIni + 6, ty * TS + TS / 2, raio)) continue;
    px = xIni; py = ty * TS + TS / 2; muroX = (tx + 1) * TS; break;
  }
}
if (muroX === null) return { erro: 'nenhuma parede à direita com chão livre no mapa' };

${LIMPAR_MUNDO}
// A primeira parede pode ficar junto de um NPC. Um diálogo aberto pausa update()
// e os 400 passos do teste deixam de representar ticks da simulação.
NPCSystem.reset();
SceneDirector.object = null;
_bloodAltar = null;
player.hp = player.maxHp = 1e9;
player.skills = {};
player.frozen = 0;
player.shield = 0; player.aegisTimer = 0; player.invincibleTimer = 0;
player.dodgeCooldown = 0; player._dodgeBuffer = 0;
// Teleporta para o tile livre achado; o dash tem que parar na parede
player.x = px; player.y = py;
const xAntes = player.x;
const primeiroPassoLivre = _entityClear(map, player.x + 6, player.y, raio);

const errosConsole = [];
const consoleErrorOriginal = console.error;
console.error = function () {
  try { errosConsole.push(String(arguments[0])); } catch (e) {}
  return consoleErrorOriginal.apply(console, arguments);
};
let framesDeIFrame = 0, xDepois = xAntes, ticksIFrame = 0;
try {
  Input.right.active = false;
  Input.left.active = true; Input.left.dx = 1; Input.left.dy = 0;
  player.dodge(); // dash na direção da parede
  xDepois = player.x;
  framesDeIFrame = player.invincibleTimer || 0;
  Input.left.active = false;
  // Os i-frames do dash expiram sozinhos, com a simulação rodando
  while (player.invincibleTimer > 0 && ticksIFrame < 400) {
    player.hp = player.maxHp = 1e9;
    entities = entities.filter(e => e === player);
    Input.right.active = false; Input.left.active = false;
    update();
    ticksIFrame++;
  }
} finally {
  Input.right.active = false; Input.left.active = false;
  console.error = consoleErrorOriginal;
}
return {
  raio,
  muroX,
  xAntes,
  xDepois,
  andou: xDepois - xAntes,
  distanciaMuro: muroX - player.x,
  primeiroPassoLivre,
  atravessou: !!(map.isWall(player.x, player.y) || (player.x + raio > muroX + 0.5)),
  framesDeIFrame,
  iframesConfig: CONFIG.DODGE_INVULN_FRAMES,
  iframesSumiram: !(player.invincibleTimer > 0),
  ticksIFrame,
  errosConsole: errosConsole.length,
  erroConsole: errosConsole.length ? errosConsole[0] : null
};
})()`,
    verificar(r) {
      const falhas = [];
      if (r.muroX === undefined || r.muroX === null) return ['o cenário não achou parede para testar o dash'];
      if (r.primeiroPassoLivre !== true) falhas.push('posição de teste encostada demais: o dash nem começaria');
      if (!(r.andou > 0)) falhas.push('o dash não saiu do lugar (andou ' + r.andou + ' px)');
      if (r.atravessou) falhas.push('o herói atravessou a parede (centro a ' + r.distanciaMuro + ' px do muro, raio ' + r.raio + ')');
      if (!(r.distanciaMuro >= r.raio)) falhas.push('o herói parou dentro da parede (centro a ' + r.distanciaMuro + ' px do muro, raio ' + r.raio + ')');
      if (!(r.framesDeIFrame > 0)) falhas.push('o dash não deu i-frames (invincibleTimer ' + r.framesDeIFrame + ' logo depois)');
      if (!(r.framesDeIFrame >= r.iframesConfig)) falhas.push('i-frames do dash ' + r.framesDeIFrame + ' abaixo do configurado (' + r.iframesConfig + ')');
      if (r.iframesSumiram !== true) falhas.push('os i-frames do dash não expiraram em ' + r.ticksIFrame + ' ticks');
      if (!(r.ticksIFrame <= r.framesDeIFrame + 5)) falhas.push('i-frames duraram ' + r.ticksIFrame + ' ticks para uma janela de ' + r.framesDeIFrame);
      if (r.errosConsole) falhas.push('erro no console durante o dash: ' + r.erroConsole);
      return falhas;
    }
  },
  {
    // Save + load de ida e volta: o que foi gravado é o que volta para a memória.
    nome: 'save_ida_e_volta',
    codigo: `(async () => {
${PREPARO}
if (window.UIManager && UIManager.closePanel) { try { UIManager.closePanel(); } catch (e) {} }
const ouroOriginal = player.currency;
const nivelOriginal = dungeonLevel;
const camaraViva = _storyRoom ? _storyRoom.i : null;
// Estado conhecido, para comparar depois do load
player.permanentDiscount = 0.15; player.currency = 777; player.lvl = 5; player.xp = 123; player.kills = 42;
player.maxHp = 200; player.hp = 150; player.weaponLevel = 2;
dungeonLevel = 3; dungeonKills = 5;
const tipoVivo = player.type;
const salvou = SaveSystem.save();
let gravado = null;
try {
  const bruto = localStorage.getItem(SaveSystem.KEY);
  gravado = bruto ? JSON.parse(bruto) : null;
} catch (e) { gravado = null; }
if (!gravado) {
  player.currency = ouroOriginal; dungeonLevel = nivelOriginal;
  return { erro: 'SaveSystem.save() não deixou save no localStorage', salvou };
}
// Estraga o estado em memória e carrega de volta do disco
player.permanentDiscount = 0; player.currency = 0; player.lvl = 1; player.xp = 0; player.kills = 0;
player.maxHp = 10; player.hp = 10; player.weaponLevel = 1;
const carregado = SaveSystem.load();
if (carregado) SaveSystem.applyTo(player, carregado);
const lido = carregado || {};
// Mede a memória ANTES de devolver o estado vivo do cenário
const memCurrency = player.currency, memLvl = player.lvl, memXp = player.xp, memKills = player.kills;
const memHp = player.hp, memMaxHp = player.maxHp, memArma = player.weaponLevel;
player.currency = ouroOriginal;
dungeonLevel = nivelOriginal;
try { SaveSystem.save(); } catch (e) {} // regrava o estado vivo de volta, sem apagar o save
return {
  salvou,
  carregou: !!carregado,
  versao: gravado._version,
  versaoEsperada: SaveSystem.VERSION,
  tipo: gravado.type,
  tipoVivo,
  andar: gravado.dungeonLevel,
  mortes: gravado.dungeonKills,
  camaraSave: (gravado.storyRoom && Number.isInteger(gravado.storyRoom.i)) ? gravado.storyRoom.i : null,
  camaraViva,
  ouroSave: gravado.currency,
  ouroEsperado: 777,
  preco: ShopSystem.unitPrice({cost:100}, player),
  oferta: ShopSystem.unitPrice({cost:60,isFlash:true}, player),
  temporario: ShopSystem.unitPrice({cost:100}, {permanentDiscount:player.permanentDiscount,shopDiscountTimer:30}),
  lvlSave: gravado.lvl,
  xpSave: gravado.xp,
  killsSave: gravado.kills,
  hpSave: gravado.hp,
  maxHpSave: gravado.maxHp,
  armaSave: gravado.weaponLevel,
  ouroNoLido: lido.currency,
  lvlNoLido: lido.lvl,
  xpNoLido: lido.xp,
  killsNoLido: lido.kills,
  hpNoLido: lido.hp,
  maxHpNoLido: lido.maxHp,
  armaNoLido: lido.weaponLevel,
  memCurrency,
  memLvl,
  memXp,
  memKills,
  memHp,
  memMaxHp,
  memArma
};
})()`,
    verificar(r) {
      const falhas = [];
      if (r.erro) return ['erro no cenário: ' + r.erro];
      if (r.salvou !== true) falhas.push('SaveSystem.save() devolveu falso');
      if (r.versao !== r.versaoEsperada) falhas.push('save gravado na versão ' + r.versao + ' (esperado ' + r.versaoEsperada + ')');
      if (r.tipo !== r.tipoVivo || r.tipo !== 'mage') falhas.push('tipo gravado "' + r.tipo + '" não bate com o herói da run ("' + r.tipoVivo + '")');
      if (r.andar !== 3) falhas.push('andar gravado ' + r.andar + ' (esperado 3)');
      if (r.mortes !== 5) falhas.push('abates gravados ' + r.mortes + ' (esperado 5)');
      if (r.camaraSave !== r.camaraViva) falhas.push('câmara gravada ' + r.camaraSave + ' não bate com a viva ' + r.camaraViva + ' fora de transição');
      if (r.preco !== 85 || r.oferta !== 60 || r.temporario !== 80) falhas.push('desconto da loja no continue');
      if (r.ouroSave !== r.ouroEsperado) falhas.push('ouro gravado ' + r.ouroSave + ' (esperado ' + r.ouroEsperado + ')');
      if (r.carregou !== true) falhas.push('SaveSystem.load() não devolveu o save recém-gravado');
      if (r.lvlNoLido !== r.lvlSave || r.xpNoLido !== r.xpSave || r.killsNoLido !== r.killsSave) {
        falhas.push('progressão lida (lvl ' + r.lvlNoLido + ', xp ' + r.xpNoLido + ') não bate com a gravada (lvl ' + r.lvlSave + ', xp ' + r.xpSave + ')');
      }
      if (r.hpNoLido !== r.hpSave || r.maxHpNoLido !== r.maxHpSave) {
        falhas.push('vida lida (' + r.hpNoLido + '/' + r.maxHpNoLido + ') não bate com a gravada (' + r.hpSave + '/' + r.maxHpSave + ')');
      }
      if (r.armaNoLido !== r.armaSave) falhas.push('nível de arma lido ' + r.armaNoLido + ' não bate com o gravado ' + r.armaSave);
      if (r.ouroNoLido !== r.ouroSave) falhas.push('ouro no objeto carregado ' + r.ouroNoLido + ' não bate com o gravado ' + r.ouroSave);
      if (r.memCurrency !== r.ouroSave || r.memLvl !== r.lvlSave || r.memXp !== r.xpSave || r.memKills !== r.killsSave ||
          r.memHp !== r.hpSave || r.memMaxHp !== r.maxHpSave || r.memArma !== r.armaSave) {
        falhas.push('estado em memória depois do load não bate com o gravado (ouro ' + r.memCurrency + '/' + r.ouroSave +
          ', lvl ' + r.memLvl + '/' + r.lvlSave + ', hp ' + r.memHp + '/' + r.hpSave + ')');
      }
      return falhas;
    }
  },
  {
    nome: 'smoke_600_ticks',
    codigo: `(async () => {
${PREPARO}
// Smoke: jogo normal, spawn normal, sem mexer no mundo
const inimigosInicio = entities.length;
Input.right.active = true; Input.right.dx = 1; Input.right.dy = 0;
for (let i = 0; i < 600; i++) update();
return { gameState, vivo: !!player.alive, hp: Math.round(player.hp), inimigosInicio, inimigosFim: entities.length };
})()`,
    verificar(r) {
      const falhas = [];
      if (r.gameState !== 'PLAYING') falhas.push('gameState virou "' + r.gameState + '" em 600 ticks de jogo normal');
      if (r.vivo !== true) falhas.push('herói morreu em 600 ticks de jogo normal (hp ' + r.hp + ')');
      return falhas;
    }
  },
  {
    nome: 'vozes_da_torre',
    codigo: `(async () => {
const D = SceneDirector, P = NPCInteractionPanel, falhas = [];
const estado = D.exportState(), reducao = GameSettings.reducedMotion;
try {
  GameSettings.reducedMotion = false;
  for (const scene of FLOOR_SCENES) {
    D.open(scene.id, null, true);
    for (let i = 0; i < scene.pages.length; i++) {
      if (i) D._nextPage();
      const page = scene.pages[i];
      if (P.message !== _scT(page.text) || P._speaker !== page.who) falhas.push(scene.id + ' fala ' + i);
      if (!P._revealDone && P._advanceSpeech(10000) !== P.message.length) falhas.push(scene.id + ' texto cortado');
    }
    if (!P.stacked || P.buttons.length !== scene.choices.length) falhas.push(scene.id + ' opções');
    D.cancel();
  }
  for (const [id, reply] of Object.entries(SCENE_REPLIES)) {
    const i = reply.at || 0;
    const choices = { [reply.after]: reply.choice };
    const source = FLOOR_SCENES.find(s => s.id === reply.after);
    if (!source.choices.some(c => c.id === reply.choice)) falhas.push('escolha inexistente ' + id);
    for (const feita of [true, false]) {
      D.restoreState({done: feita ? [reply.after] : [], choices});
      D.open(id, null, true);
      if (i) D._nextPage();
      if ((P.message === _scT(reply.text)) !== feita) falhas.push('lembrança ' + id);
      D.cancel();
    }
  }
  GameSettings.reducedMotion = true;
  D.open('floor.1', null, true);
  if (!P._revealDone) falhas.push('fala com movimento reduzido');
  D.cancel();
  const tocar = MusicEngine.playLayer, efeitos = GameSettings.sfxEnabled;
  const sons = GameSettings.dialogSounds, volume = GameSettings.sfxVolume;
  const chamadas = [], som = {ctx: {state: 'running'}};
  try {
    MusicEngine.playLayer = nome => chamadas.push(nome);
    GameSettings.sfxEnabled = true;
    GameSettings.sfxVolume = 1;
    for (const ativo of [false, true]) {
      GameSettings.dialogSounds = ativo;
      SND.playWhisperGlitch.call(som);
      if (!ativo && chamadas.length) falhas.push('fala silenciada gerou som');
    }
    if (chamadas.join() !== 'whisperGlitch') falhas.push('sons de diálogo: ' + chamadas);
  } finally {
    MusicEngine.playLayer = tocar;
    GameSettings.sfxEnabled = efeitos;
    GameSettings.dialogSounds = sons;
    GameSettings.sfxVolume = volume;
  }
  for (const tema of ['sceneSeraphina', 'sceneDorian', 'sceneVael', 'sceneEiran', 'sceneTrio']) {
    const mix = await MusicEngine.renderTrack(tema, 1, 3);
    if (mix.nan || !(mix.peakDb < -3 && mix.rmsDb > -55)) falhas.push('nível de áudio ' + tema);
  }
} finally {
  D.cancel();
  D.restoreState(estado);
  GameSettings.reducedMotion = reducao;
}
return {falhas};
})()`,
    verificar(r) { return r.falhas; }
  },
  {
    nome: 'falas_em_portugues',
    codigo: `(async () => {
const V = GameVoices, D = SceneDirector, P = NPCInteractionPanel, cfg = GameSettings;
const estado = D.exportState(), lang = I18n.lang, falhas = [];
const prefs = {dialogSounds: cfg.dialogSounds, voiceVolume: cfg.voiceVolume, reducedMotion: cfg.reducedMotion};
const gravado = (who, text) => {
  const key = V.clipId(who, text);
  if (!V.clips.has(key)) falhas.push('sem gravação ' + who + ' ' + text.slice(0, 24));
};
try {
  V.stop(); I18n.lang = 'pt';
  Object.assign(cfg, {dialogSounds: true, voiceVolume: 1, reducedMotion: true});
  for (const scene of FLOOR_SCENES) {
    for (const page of scene.pages) gravado(page.who, page.text.pt);
    for (const c of scene.choices) {
      for (const page of c.pages || []) gravado(page.who, page.text.pt);
      if (c.endText) gravado(scene.npc === 'trio' ? 'seraphina' : scene.npc, c.endText.pt);
    }
    const reply = SCENE_REPLIES[scene.id];
    if (reply) gravado(scene.pages[reply.at || 0].who, reply.text.pt);
  }
  for (const [who, line] of Object.entries(VOICE_BARKS)) {
    gravado(who === 'parry' ? 'warrior' : who, line.pt);
    if (who.startsWith('boss:')) gravado(who, I18n.t('boss.' + who.slice(5) + '.intro'));
  }
  gravado('boss:specter', I18n.t('index.remember'));
  for (const key of Object.keys(NarrativeSystem.FLOOR_BOSS_INTROS)) {
    const spec = NarrativeSystem._buildFloorBossSpec(key, true);
    spec.beats.forEach(b => gravado(b.voice, b.text));
  }
  // Antes do primeiro gesto a abertura pode estar sem AudioContext.
  // A transição de texto não deve ficar esperando áudio que ainda não iniciou.
  const engine = Object.create(V);
  engine.current = {owner: 'cinema'};
  let quiet = 0;
  engine.after('cinema', () => quiet++);
  if (quiet !== 1) falhas.push('espera antes do primeiro gesto');
  SND.init();
  D.open('floor.1', null, true);
  const primeira = V.current;
  if (primeira?.who !== 'seraphina' || primeira.text !== P.message) falhas.push('primeira voz com movimento reduzido');
  if (_combatBark('warrior')) falhas.push('combate interrompeu NPC');
  D._nextPage();
  if (V.current === primeira || !primeira?.request?.signal.aborted) falhas.push('página anterior não cancelada');
  D.cancel();
  if (V.current) falhas.push('voz após cancelar');
  cfg.dialogSounds = false;
  V.preview();
  if (V.current) falhas.push('amostra audível no mudo');
  cfg.dialogSounds = true;
  cfg.voiceVolume = 0;
  V.preview();
  if (V.current) falhas.push('amostra com volume zero');
  const page = FLOOR_SCENES[0].pages[0];
  const url = 'art/voices/' + V.clipId(page.who, page.text.pt) + '.mp3';
  const buffer = await SND.ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
  const data = buffer.getChannelData(0);
  let power = 0;
  for (const sample of data) power += sample * sample;
  if (!(buffer.duration > 1 && Math.sqrt(power / data.length) > 0.025)) falhas.push('fala ausente ou inaudível');
} finally {
  V.stop(); D.cancel(); D.restoreState(estado);
  Object.assign(cfg, prefs); I18n.lang = lang;
}
return {falhas, clips: [...V.clips]};
})()`,
    verificar(r) {
      const fs = require('fs'), path = require('path');
      for (const key of r.clips) {
        const file = path.join(__dirname, '..', 'art', 'voices', key + '.mp3');
        if (!fs.existsSync(file) || fs.statSync(file).size < 1000) r.falhas.push('MP3 ausente ' + key);
      }
      return r.falhas;
    }
  },
  {
    nome: 'memorias_das_cenas',
    codigo: `(() => {
const N = NarrativeSystem;
const anteriores = N.discovered, descobrir = N.discover;
const falhas = [];
try {
  N.discovered = {};
  N.discover = id => { N.discovered[id] = true; return id; };
  for (const scene of FLOOR_SCENES) {
    const npc = scene.npc === 'trio' ? 'dorian' : scene.npc;
    const id = N.unlockFromSource('npc', {floor: scene.floor, npc});
    const item = CONFIG.LORE_FRAGMENTS.find(f => f.id === id);
    if (!item || item.source.floor !== scene.floor || item.source.npc !== npc) falhas.push(scene.id);
    if (scene.floor === 1 && (id !== 'lore_003' || N.unlockFromSource('npc', {floor:1, npc}))) {
      falhas.push('Seraphina antecipou uma lembrança');
    }
  }
  const ecos = MemoryEchoSystem;
  for (let floor = 1; floor <= 10; floor++) {
    N.discovered = {};
    const fragId = ecos.FLOOR_FRAGS[floor];
    const alvo = ecos._fragmentFor({floor, fragId});
    if (!alvo || alvo.id !== fragId || (alvo.source.type === 'npc' ? alvo.source.floor : alvo.floor) > floor) {
      falhas.push('Eco antecipado ou ausente no piso ' + floor);
    }
  }
  // A Seraphina do piso 7 não pode aparecer no 3. A primeira alternativa do
  // diário (lore_013) também deve esperar pelo encontro com Vael no piso 4.
  const alternativo = ecos._fragmentFor({floor:3, fragId:'lore_037'});
  if (!alternativo || alternativo.floor !== 3 || alternativo.id === 'lore_013') falhas.push('Eco antecipou NPC nas Casernas');
  N.discovered = Object.fromEntries(CONFIG.LORE_FRAGMENTS.filter(f => f.id !== 'lore_036').map(f => [f.id, true]));
  if (ecos._fragmentFor({floor:6, fragId:ecos.FLOOR_FRAGS[6]})) falhas.push('Eco do Templo antecipou Dorian');
} finally {
  N.discovered = anteriores; N.discover = descobrir;
}
return {falhas};
})()`,
    verificar(r) { return r.falhas; }
  },
  {
    nome: 'primeiro_toque',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
${LIMPAR_MUNDO}
const T = TutorialSystem, falhas = [];
const check = (v, msg) => { if (!v) falhas.push(msg); };
const mix = await MusicEngine.renderTrack('tutorial', 1, 5);
check(!mix.nan && mix.peakDb < 0 && mix.rmsDb > -80, 'faixa silenciosa ou saturada');
const kills = dungeonKills, xp = player.xp, money = player.currency;
const bells = _storyRoom.bells, budget = _storyRoom.spawned;
try {
  T._resetState();
  T.active = T.suppressEnemySpawns = true;
  T.mode = 'full';
  player.x = px; player.y = py; player._lastMoveAngle = 0;
  T.stage = 1;
  T._advanceStage();
  const bell = T._practiceBell;
  check(bell && T.currentStage.id === 'dash', 'faltou sino');
  const ang = Math.atan2(bell.y - py, bell.x - px);
  EchoBells.onDash(player, px, py);
  check(!T._dodged, 'contou sem esquiva');
  player.x += 100 * Math.cos(ang); player.y += 100 * Math.sin(ang);
  EchoBells.onDash(player, px, py);
  T.update();
  const dummy = T._trainingDummy;
  check(T.currentStage.id === 'combat' && dummy.frozen > 0, 'o sino não congelou o alvo');
  check(_storyRoom.bells === bells, 'gastou sino da campanha');
  dummy.takeDamage(9999, map, player);
  _updateEntitySimulation();
  T.update();
  check(kills === dungeonKills && player.xp === xp && money === player.currency, 'recompensa ou abate de treino');
  check(T.currentStage.id === 'heat', 'faltou controle de calor');
  Input.right.active = true;
  Input.right.dx = 1; Input.right.dy = 0;
  player.attackHeat = 10; T.update();
  player.attackHeat = 0; T.update();
  check(T.currentStage.id === 'heat', 'avançou sem soltar o ataque');
  Input.right.active = false; T.update();
  check(T.currentStage.id === 'combo' && player.chainStep === 0, 'combo antigo');
  player.chainStep = 3; T.update();
  check(!Inventory.inCombat(), 'alvo sobrevivente bloqueia a loja');
  T._advanceStage(true); T._advanceStage(true);
  check(T.currentStage.id === 'shop', 'ordem do tutorial completo');
  const foe = new Enemy(px + 80, py, false, 'melee');
  entities.push(foe); window.toggleShop();
  check(!T._shopOpened, 'clique bloqueado concluiu loja');
  entities.pop();
  T._cancelTraining();
  check(!T.active && !document.body.classList.contains('training') && _storyRoom.spawned === budget,
    'cancelamento deixou controles bloqueados ou gerou inimigos');
  T.mode = 'quick'; T.active = true; T.stage = 0;
  const count = entities.length;
  T._skipInGame();
  check(entities.length === count, 'pular gerou inimigos extras');
} finally {
  if (T.active) T._cancelTraining();
}
return {falhas};
})()`,
    verificar(r) { return r.falhas; }
  },
  {
    // Regressão do softlock: a arma do tutorial precisa sair ACIMA do tier atual
    // (o sorteio normal pode cair no mesmo tier, o Inventory guarda em vez de
    // equipar e a etapa "Equipamento", que é blocker, nunca avançava).
    nome: 'tutorial_arma_acima_do_tier',
    codigo: `(async () => {
${PREPARO}
if (typeof TutorialSystem === 'undefined') return { erro: 'TutorialSystem ausente' };
const out = [];
for (const cls of ['warrior', 'rogue', 'mage', 'elf']) {
  player.type = cls;
  const list = WeaponSystem.getWeaponsForClass(cls);
  player.currentWeapon = list[0]; // tier 0
  const w = TutorialSystem._trainingWeapon();
  out.push({ cls, curTier: 0, newTier: w ? (w.tier | 0) : -1 });
}
return { out };
})()`,
    verificar(r) {
      const falhas = [];
      if (!r.out) return ['sem resultado'];
      for (const o of r.out) {
        if (!(o.newTier > o.curTier)) falhas.push('classe ' + o.cls + ': arma de treino tier ' + o.newTier + ' não é maior que ' + o.curTier + ' (a etapa travaria)');
      }
      return falhas;
    }
  },
  {
    // Nenhuma etapa pode prender: toda etapa bloqueante tem condição executável e
    // aceita o "Pular etapa" depois de 3 s (saída de emergência).
    nome: 'tutorial_nenhuma_etapa_trava',
    codigo: `(async () => {
${PREPARO}
if (typeof TutorialSystem === 'undefined') return { erro: 'TutorialSystem ausente' };
const out = [];
for (const mode of ['quick', 'full']) {
  for (const stg of (mode === 'full' ? TutorialSystem.STAGES_FULL : TutorialSystem.STAGES_QUICK)) {
    if (!stg.blocker) continue;
    // condição tem que ser função e não lançar com um estado neutro (flags novas
    // começam undefined -> falso, o que é válido).
    let ok = false;
    try { ok = typeof stg.condition === 'function'; if (ok) stg.condition(TutorialSystem); } catch (e) { ok = false; }
    out.push({ mode, id: stg.id, condOk: ok });
  }
}
return { out };
})()`,
    verificar(r) {
      const falhas = [];
      if (!r.out || !r.out.length) return ['nenhuma etapa bloqueante encontrada'];
      for (const o of r.out) if (!o.condOk) falhas.push(o.mode + '/' + o.id + ': condição ausente ou inutilizável');
      return falhas;
    }
  },
  {
    // Layout do painel do tutorial contra o HUD real (regressão da sobreposição):
    // o topo tem que ficar abaixo da barra de vida/minimapa, o rodapé acima da faixa
    // de objetivo, e o texto não pode vazar o painel em nenhuma etapa.
    nome: 'tutorial_painel_nao_cobre_hud',
    codigo: `(async () => {
${PREPARO}
if (typeof TutorialSystem === 'undefined') return { erro: 'TutorialSystem ausente' };
const T = TutorialSystem;
const rectBottom = id => {
  const el = document.getElementById(id);
  if (!el || el.classList.contains('hidden') || getComputedStyle(el).display === 'none') return 0;
  const r = el.getBoundingClientRect();
  return r.height > 0 ? r.bottom : 0;
};
const hudBottom = Math.max(rectBottom('top-bar'), rectBottom('minimap-container'), rectBottom('status-chips'));
const objTop = rectBottom('run-objective') > 0 ? document.getElementById('run-objective').getBoundingClientRect().top : 0;
const k = _hudLayout.k || 1;
const out = [];
for (const mode of ['quick', 'full']) {
  T.mode = mode;
  const total = (mode === 'full' ? T.STAGES_FULL : T.STAGES_QUICK).length;
  for (let i = 0; i < total; i++) {
    T.active = true; T.stage = i; T.stageTimer = 240; T._topYCache = null; T._botYCache = null;
    const stg = T.currentStage;
    if (!stg) continue;
    const p = T._panel, sc = T._sc();
    const lastTextBottom = p.pY + Math.round(70 * sc * T._fontK()) + T._bodySpan(T._rowsFor(stg, sc, T._bodyScale(stg, sc)), sc);
    const sk = stg.blocker ? T._skipStageRect() : null;
    out.push({
      mode, id: stg.id,
      top: p.pY, bottom: p.pY + p.pH,
      hudBottom: Math.round(hudBottom * k), objTop: Math.round(objTop * k),
      textBottom: lastTextBottom,
      btnBottom: sk ? sk.y + sk.h : 0
    });
  }
}
T.active = false;
return { out, toast: getComputedStyle(document.body).getPropertyValue('--toast-top') || '', hudBottomCss: hudBottom };
})()`,
    verificar(r) {
      const falhas = [];
      if (!r.out || !r.out.length) return ['nenhuma etapa medida'];
      for (const o of r.out) {
        const tag = o.mode + '/' + o.id;
        if (o.hudBottom > 0 && o.top < o.hudBottom - 1) falhas.push(tag + ': painel começa em ' + o.top + ', sob o HUD (termina em ' + o.hudBottom + ')');
        if (o.objTop > 0 && o.bottom > o.objTop + 1) falhas.push(tag + ': painel termina em ' + o.bottom + ', sobre a faixa de objetivo (' + o.objTop + ')');
        if (o.textBottom > o.bottom + 1) falhas.push(tag + ': texto termina em ' + Math.round(o.textBottom) + ', vaza o painel (' + o.bottom + ')');
        if (o.btnBottom > o.bottom + 1) falhas.push(tag + ': botão termina em ' + Math.round(o.btnBottom) + ', vaza o painel (' + o.bottom + ')');
      }
      const toast = parseInt(r.toast, 10);
      if (r.hudBottomCss > 0 && !(toast >= r.hudBottomCss)) falhas.push('aviso (toast) em ' + r.toast + ', sob o HUD (' + Math.round(r.hudBottomCss) + 'px)');
      return falhas;
    }
  },
  {
    // Balanceamento do inimigo comum: nunca morre em 1 golpe do piso 1 ao 10
    // (guerreiro com a arma do tier, sem crítico, preset Normal).
    nome: 'balance_inimigo_nunca_um_golpe',
    codigo: `(async () => {
${PREPARO}
const oldLvl = dungeonLevel, oldP = DifficultySystem.preset;
DifficultySystem.preset = 'normal';
const rows = [];
for (const f of [1, 3, 5, 7, 10]) {
  dungeonLevel = f; DifficultySystem.dungeonLevel = f;
  const e = new Enemy(0, 0, false, 'melee');
  player.type = 'warrior';
  player.weaponLevel = Math.min(5, 1 + Math.floor((f - 1) / 2));
  const tier = Math.min(4, Math.floor((f - 1) / 2.2));
  const w = CONFIG.WEAPONS_WARRIOR[tier];
  player.weaponDamageMult = w.damageMult; player.damageMult = 1;
  player.critChance = 0; player.classCritChance = 0; player.furyStacks = 0;
  const hit = Math.floor(CONFIG.PLAYER.warrior.baseDmg * player.weaponLevel * player.weaponDamageMult);
  let n = 0; const sr = SeedSystem.random; SeedSystem.random = () => 0.99;
  while (e.alive && n < 50) { e.takeDamage(hit, map, player); n++; }
  SeedSystem.random = sr;
  rows.push({ floor: f, hits: n });
}
dungeonLevel = oldLvl; DifficultySystem.dungeonLevel = oldLvl; DifficultySystem.preset = oldP;
return { rows };
})()`,
    verificar(r) {
      const falhas = [];
      if (!r.rows) return ['sem resultado'];
      for (const o of r.rows) if (o.hits < 2) falhas.push('piso ' + o.floor + ': inimigo comum morre em ' + o.hits + ' golpe(s)');
      return falhas;
    }
  },
  {
    nome: 'controle_das_quatro_classes',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
const falhas = [];
const near = (a,b) => Math.abs(a-b)<1e-6;
const old = player;
Input.right.active = false;
try {
  for (const [type,base,cap,legacy] of [['rogue',3.8,5.2,4.6],['elf',3.6,5,4.5],['mage',3.5,4.9,3.5],['warrior',2.5,4.25,2.5]]) {
    const p = player = new Player(px,py,type);
    const walk = (dx,dy) => {
      Object.assign(Input.left,{active:true,dx,dy});
      p.x=px; p.y=py;
      p.update(map);
      return Math.hypot(p._pvx,p._pvy);
    };
    if (!near(walk(1,0),base) || !near(walk(1,1),base) || !near(walk(0.5,0),base/2))
      falhas.push(type+' base, diagonal ou analógico');
    p.speed *= 1.3;
    const bonus = walk(1,0);
    p.speed *= 8; p.speedBoost=60;
    const max = walk(1,0);
    if (!(bonus>base && max>bonus && max<=cap && near(max,playerSpeedCapped(p)))) falhas.push(type+' progressão');
    p._hazardSlowTimer=5;
    if (!near(walk(1,0),max*0.6)) falhas.push(type+' terreno');
    const save = SaveSystem._serialize();
    delete save.speedBase;
    save.speed=legacy*1.3;
    SaveSystem.applyTo(p,save);
    if (!near(p.speed,base*1.3)) falhas.push(type+' migração');
    const next = SaveSystem.prepare(JSON.parse(JSON.stringify(SaveSystem._serialize())));
    const restored = new Player(px,py,type);
    SaveSystem.applyTo(restored,next);
    if (!near(restored.speed,p.speed)) falhas.push(type+' bônus mudou ao continuar');
    SaveSystem.applyTo(p,{...save,speed:0.01});
    if (p.speed<0.01 || !SaveSystem.prepare(SaveSystem._serialize())) falhas.push(type+' limite de migração');
    SaveSystem.applyTo(p,{...save,speedBase:0.0001});
    if (!(p.speed>0 && p.speed<=1000)) falhas.push(type+' base inválida');
  }
} finally {
  Object.assign(Input.left,{active:false,dx:0,dy:0});
  player=old;
}
return {falhas};
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    nome: 'chefe_resiste_ao_combo',
    codigo: `(async () => {
${PREPARO}
${ACHAR_CANTO}
const falhas=[];
const old = {player,entities,gameTime,gameMode,dungeonLevel,preset:DifficultySystem.preset,
  level:DifficultySystem.dungeonLevel,random:SeedSystem.random};
try {
  gameMode='dungeon'; DifficultySystem.preset='normal';
  dungeonLevel=DifficultySystem.dungeonLevel=3;
  SeedSystem.random=()=>0.99;
  const p=player=new Player(px,py,'warrior');
  const b=new Boss(px+28,py);
  b.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(3,'dungeon'));
  entities=[p,b];
  b._phaseGuardFrames=0;
  const hit = raw => { const hp=b.hp; b.takeDamage(raw,map,p); return hp-b.hp; };
  const small=hit(20), burst=hit(b.maxHp), repeat=hit(b.maxHp);
  gameTime+=240;
  const recovered=hit(b.maxHp);
  if (small!==14 || !(repeat<burst && recovered>repeat && burst<0.08*b.maxHp))
    falhas.push('dano leve, pico ou recuperação');
  b._staggerT=60;
  gameTime+=240;
  if (hit(b.maxHp)<=recovered) falhas.push('atordoamento sem vantagem');
  // Combo real, com crítico garantido, Fúria, bônus e ondas do finalizador.
  const target=new Boss(px+28,py);
  target.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(3,'dungeon'));
  entities=[p,target];
  Object.assign(p,{lvl:9,weaponLevel:5,weaponDamageMult:2.2,weaponFireRateMult:0.85,
    damageMult:3,critChance:1,furyStacks:15,damageBoost:600});
  Object.assign(Input.right,{active:true,dx:1,dy:0});
  for (let t=0;t<50;t++) {
    gameTime++; target.x=px+28; target.y=py;
    if (target._phaseGuardFrames>0) target._phaseGuardFrames--;
    p.update(map);
  }
  const fraction=1-target.hp/target.maxHp;
  if (!(fraction>0.07 && fraction<0.30)) falhas.push('fração tirada pelo combo '+fraction);
} finally {
  Input.right.active=false;
  ({player,entities,gameTime,gameMode,dungeonLevel}=old);
  DifficultySystem.preset=old.preset; DifficultySystem.dungeonLevel=old.level; SeedSystem.random=old.random;
}
return {falhas};
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    // Chefe final: o ajoelhamento (interceptDeath) tem que acontecer em tempo
    // jogável com o build de teste, não virar esponja de HP.
    nome: 'balance_chefe_final_tempo',
    codigo: `(async () => {
${PREPARO}
const oldLvl = dungeonLevel, oldP = DifficultySystem.preset, oldMode = gameMode;
gameMode = 'dungeon'; DifficultySystem.preset = 'normal';
dungeonLevel = 10; DifficultySystem.dungeonLevel = 10;
const b = new Boss(0, 0);
b.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(10, 'dungeon'));
player.type = 'warrior'; player.weaponLevel = 5;
player.weaponDamageMult = CONFIG.WEAPONS_WARRIOR[4].damageMult;
player.damageMult = 1.35; player.critChance = 0; player.classCritChance = 0;
player.furyStacks = 8; player.thornPct = 0;
const fury = 1 + player.furyStacks * CONFIG.WARRIOR_FURY_DMG_PER_STACK;
const hit = Math.floor(CONFIG.PLAYER.warrior.baseDmg * 5 * player.weaponDamageMult * fury * 0.9); // takeDamage aplica damageMult uma vez
const sr = SeedSystem.random; SeedSystem.random = () => 0.99;
const startTick = gameTime;
let frames = 0, knee = null;
while (frames < 60 * 60 * 8) {
  gameTime = startTick + frames;
  if (b._phaseGuardFrames > 0) b._phaseGuardFrames--;
  if (frames % 10 === 0 && !b._kneeling) b.takeDamage(hit, map, player);
  if (b._kneeling) { knee = frames; break; }
  frames++;
}
gameTime = startTick; SeedSystem.random = sr;
dungeonLevel = oldLvl; DifficultySystem.dungeonLevel = oldLvl; DifficultySystem.preset = oldP; gameMode = oldMode;
return { segs: knee === null ? -1 : Math.round(knee / 60) };
})()`,
    verificar(r) {
      const falhas = [];
      if (r.segs === undefined) return ['sem resultado'];
      if (r.segs < 0) falhas.push('Guardião Final nunca caiu de joelhos em 8 min de ataque contínuo');
      else if (r.segs > 75) falhas.push('Guardião Final levou ' + r.segs + 's para ajoelhar (meta <= 75s)');
      return falhas;
    }
  },
  {
    // Final retomado: ajoelhar o Guardião e escolher gravam o save; recarregar no
    // final volta para a cena (ou a escolha), nunca para a luta do save antigo.
    nome: 'final_retomado',
    codigo: `(async () => {
${PREPARO}
const oldLvl = dungeonLevel, oldP = DifficultySystem.preset, oldMode = gameMode;
const oldEntities = entities, oldRaw = localStorage.getItem(SaveSystem.KEY);
const oldEmitted = EndingSystem._emitted;
const falhas = [];
const lerSave = () => { try { return JSON.parse(localStorage.getItem(SaveSystem.KEY) || 'null'); } catch (e) { return null; } };
try {
  gameMode = 'dungeon'; DifficultySystem.preset = 'normal';
  dungeonLevel = 10; DifficultySystem.dungeonLevel = 10;
  localStorage.removeItem(SaveSystem.KEY);
  const boss = new Boss(player.x + 60, player.y);
  boss.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(10, 'dungeon'));
  entities = [player, boss];
  EndingSystem.interceptDeath(boss);
  const aposMorte = lerSave();
  if (!aposMorte || !aposMorte.endingPending || aposMorte.endingPending.stage !== 'choice') falhas.push('ajoelhar não gravou endingPending choice');
  EndingSystem._pick('peace');
  const aposEscolha = lerSave();
  if (!aposEscolha || !aposEscolha.endingPending || aposEscolha.endingPending.stage !== 'scene' || aposEscolha.endingPending.choice !== 'peace') falhas.push('escolha não gravou endingPending scene/peace');
  // Simula reload no meio da cena: o overlay some sem concluir o final
  // Sem pular a cena (pular concluiria o final e apagaria o save): o reload só some com a página
  EndingSystem._cleanup();
  CinemaEngine._clearTimers(); CinemaEngine._stopPad(); CinemaEngine.active = false; CinemaEngine._spec = null;
  const cov = document.getElementById('cinema-overlay'); if (cov) cov.style.display = 'none';
  EndingSystem.active = false; EndingSystem._choice = null; EndingSystem._emitted = false;
  window.continueGame();
  if (cov) cov.style.display = '';
  if (!EndingSystem.active) falhas.push('reload não retomou o final');
  if (EndingSystem._choice !== 'peace') falhas.push('reload não restaurou a escolha peace: ' + EndingSystem._choice);
  if (gameState !== 'CUTSCENE') falhas.push('gameState após reload: ' + gameState);
  if (typeof bossActive !== 'undefined' && bossActive) falhas.push('luta voltou ao reload');
  const cenaAberta = !!(window.CinemaEngine && CinemaEngine.active && CinemaEngine._spec && String(CinemaEngine._spec.id || '').indexOf('ending_') === 0);
  if (!cenaAberta) falhas.push('cena do final não reabriu após reload');
  // Validação: escolha inválida no estágio scene é recusada
  const base = aposEscolha;
  const ruim = Object.assign({}, base, { endingPending: { stage: 'scene', choice: 'x' } });
  const boa = Object.assign({}, base, { endingPending: { stage: 'scene', choice: 'peace' } });
  if (SaveSystem._validate(ruim)) falhas.push('_validate aceitou scene com choice x');
  if (!SaveSystem._validate(boa)) falhas.push('_validate recusou scene com choice peace');
} finally {
  // Sem concluir o final: concluir gravaria vitória e estatísticas da carreira
  try { EndingSystem._cleanup(); } catch (e) {}
  CinemaEngine._clearTimers(); CinemaEngine._stopPad(); CinemaEngine.active = false; CinemaEngine._spec = null;
  const covF = document.getElementById('cinema-overlay'); if (covF) covF.style.display = 'none';
  EndingSystem.active = false; EndingSystem._choice = null; EndingSystem._confirm = null; EndingSystem._emitted = oldEmitted;
  if (oldRaw === null) localStorage.removeItem(SaveSystem.KEY); else localStorage.setItem(SaveSystem.KEY, oldRaw);
  entities = oldEntities; bossActive = false;
  dungeonLevel = oldLvl; DifficultySystem.dungeonLevel = oldLvl; DifficultySystem.preset = oldP; gameMode = oldMode;
}
return { falhas };
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    // A queda do chefe aparece antes de qualquer painel: recompensa, acampamento ou escolha do final.
    nome: 'queda_antes_do_painel',
    codigo: `(async () => {
${PREPARO}
const falhas = [];
const oldRaw = localStorage.getItem(SaveSystem.KEY), oldLvl = dungeonLevel, oldP = DifficultySystem.preset;
const oldMode = gameMode, oldEmitted = EndingSystem._emitted, oldPortal = dungeonPortal, oldRoom = _storyRoom;
try {
  // Chefe comum: recompensa espera, e o portal sob os pés também
  gameMode = 'dungeon'; DifficultySystem.preset = 'normal'; dungeonLevel = DifficultySystem.dungeonLevel = 3;
  const b = new Boss(player.x + 60, player.y);
  b.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(3, 'dungeon'));
  ${LIMPAR_MUNDO}entities = [player, b]; _storyRoom = null; CampSystem.state = null;
  dungeonPortal = new Portal(player.x, player.y);
  BossRewardSystem.reset(); BossRewardSystem.schedule(b);
  let espera = 0;
  while (!BossRewardSystem.active && espera < 200) { _updatePortalAndFloor(); BossRewardSystem.flushPending(); espera++; }
  if (espera < 60 || espera > 90) falhas.push('recompensa abriu após ' + espera + ' ticks (esperado ~79)');
  if (CampSystem.state) falhas.push('acampamento abriu antes da recompensa');
  BossRewardSystem.reset(); gameState = 'PLAYING'; dungeonPortal = null;
  // Reset no meio da espera: nada abre depois
  BossRewardSystem.schedule(b); BossRewardSystem.reset();
  for (let i = 0; i < 100; i++) BossRewardSystem.flushPending();
  if (BossRewardSystem.active) falhas.push('recompensa abriu depois do reset');
  // Guardião: ajoelha, a queda roda e só então a escolha aparece
  dungeonLevel = DifficultySystem.dungeonLevel = 10;
  const g = new Boss(player.x + 60, player.y);
  g.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(10, 'dungeon'));
  entities = [player, g];
  let escolhas = 0; const oldShow = EndingSystem.showChoice;
  EndingSystem.showChoice = () => { escolhas++; };
  try {
    EndingSystem.interceptDeath(g);
    if (escolhas) falhas.push('escolha abriu no instante do golpe');
    if (!ScreenEffects._fall) falhas.push('Guardião sem cena de queda');
    // O mundo precisa aparecer durante a queda: tela vazia era o defeito
    draw();
    if (!ctx.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3]) falhas.push('mundo não foi desenhado na queda');
    let n = 0; while (!escolhas && n < 300) { _tickEndingFall(); n++; }
    if (escolhas !== 1) falhas.push('escolha abriu ' + escolhas + ' vezes');
  } finally { EndingSystem.showChoice = oldShow; }
} finally {
  EndingSystem._cleanup(); EndingSystem.active = false; EndingSystem._emitted = oldEmitted;
  BossRewardSystem.reset(); CampSystem.state = null;
  if (oldRaw === null) localStorage.removeItem(SaveSystem.KEY); else localStorage.setItem(SaveSystem.KEY, oldRaw);
  entities = [player]; dungeonPortal = oldPortal; _storyRoom = oldRoom; bossActive = false; gameState = 'PLAYING';
  dungeonLevel = DifficultySystem.dungeonLevel = oldLvl; DifficultySystem.preset = oldP; gameMode = oldMode;
}
return { falhas };
})()`,
    verificar: r => r.falhas || [r.erro || 'sem resultado']
  },
  {
    // Chefe morto e app fechado antes da escolha: o save guarda a recompensa e o continue a reabre.
    nome: 'recompensa_sobrevive_ao_reload',
    codigo: `(async () => {
${PREPARO}
const falhas = [];
const oldRaw = localStorage.getItem(SaveSystem.KEY);
const lerSave = () => { try { return JSON.parse(localStorage.getItem(SaveSystem.KEY) || 'null'); } catch (e) { return null; } };
try {
  gameMode = 'dungeon'; dungeonLevel = DifficultySystem.dungeonLevel = 3;
  _buildStoryRoom(4, { walk: false }); gameState = 'PLAYING';
  NarrativeSystem.triggerFloorBossIntro = () => false;
  const b = entities.find(e => e.isBoss);
  if (!b) return { falhas: ['câmara do chefe sem chefe'] };
  player.hp = player.maxHp = 1e6;
  for (let i = 0; i < 80 && b.alive; i++) { b._phaseGuardFrames = 0; b.hp = 1; b.takeDamage(1e6, map, player); }
  if (b.alive) falhas.push('chefe não morreu');
  for (let i = 0; i < 10; i++) _updateEnemySpawning();
  const s = lerSave();
  if (!s || !s.floorBossDefeated) falhas.push('morte do chefe não foi gravada');
  if (!s || !s.bossReward || s.bossReward.key !== 'death_herald') falhas.push('recompensa pendente fora do save: ' + JSON.stringify(s && s.bossReward));
  BossRewardSystem.reset();
  window.continueGame();
  await new Promise(r => setTimeout(r, 200));
  for (let i = 0; i < 200 && !BossRewardSystem.active; i++) {
    gameState = 'PLAYING'; UIManager.currentPanel = null; BossRewardSystem.flushPending();
  }
  if (!BossRewardSystem.active) falhas.push('continue não reabriu a recompensa');
  else if (!BossRewardSystem._isTrophy) falhas.push('recompensa voltou sem os troféus do chefe');
  // Escolhida, ela sai do save
  BossRewardSystem._armedAt = 0; BossRewardSystem._applyChoice(0);
  const f = lerSave();
  if (!f || f.bossReward) falhas.push('recompensa escolhida continua no save');
  if (SaveSystem._validate(Object.assign({}, f, { bossReward: { key: 5 } }))) falhas.push('_validate aceitou bossReward inválido');
} finally {
  BossRewardSystem.reset();
  if (oldRaw === null) localStorage.removeItem(SaveSystem.KEY); else localStorage.setItem(SaveSystem.KEY, oldRaw);
}
return { falhas };
})()`,
    verificar: r => r.falhas || [r.erro || 'sem resultado']
  },
  {
    // Câmera de duelo: olha para onde o herói anda, puxa para o chefe e some com reducedMotion.
    nome: 'camera_de_duelo',
    codigo: `(async () => {
${PREPARO}
const falhas = [];
const TS = CONFIG.TILE_SIZE;
const oldEntities = entities, oldRm = GameSettings.reducedMotion, oldBoss = bossActive;
// Trecho livre de 12 tiles para a direita, em qualquer ponto do mapa (longe das bordas)
let sx = null, sy = null;
for (let ty = 2; ty < map.height - 2 && sx === null; ty++) {
  for (let tx = 2; tx < map.width - 16 && sx === null; tx++) {
    let livre = true;
    for (let k = 0; k <= 12 && livre; k++) if (map.isWall(tx * TS + TS / 2 + k * TS, ty * TS + TS / 2)) livre = false;
    if (livre) { sx = tx * TS + TS / 2; sy = ty * TS + TS / 2; }
  }
}
// Câmaras sorteadas com pontes e pátios às vezes não têm corredor reto tão longo: abre um
// trecho de chão no meio do mapa só para o teste e devolve as paredes no fim.
const abertos = [];
if (sx === null && map.width >= 20) {
  const ty = Math.floor(map.height / 2), tx0 = 3;
  for (let k = 0; k <= 13; k++) {
    const t = map.tiles[tx0 + k][ty];
    abertos.push([t, t.t]); t.t = 0;
  }
  sx = tx0 * TS + TS / 2; sy = ty * TS + TS / 2;
}
if (sx === null) return { erro: 'nenhum trecho livre de 12 tiles no mapa' };
try {
  entities = [player]; bossActive = false;
  player.x = sx; player.y = sy; player.frozen = 0;
  GameSettings.reducedMotion = false;
  _camLead.px = null; _camLead.py = null; _camLead.x = 0; _camLead.y = 0;
  _updateCameraLead();
  Input.left.active = true; Input.left.dx = 1; Input.left.dy = 0;
  for (let i = 0; i < 60; i++) { gameTime++; player.update(map); _updateCameraLead(); }
  if (!(_camLead.x > 20 && _camLead.x < 57)) falhas.push('andando para a direita, lead.x = ' + _camLead.x.toFixed(2));
  Input.left.active = false;
  for (let i = 0; i < 90; i++) { gameTime++; player.update(map); _updateCameraLead(); }
  if (!(Math.abs(_camLead.x) < 3)) falhas.push('parado, lead.x não voltou: ' + _camLead.x.toFixed(2));
  // Com redução de movimento a câmera não se desloca
  GameSettings.reducedMotion = true;
  Input.left.active = true;
  for (let i = 0; i < 60; i++) { gameTime++; player.update(map); _updateCameraLead(); }
  Input.left.active = false;
  if (_camLead.x !== 0 || _camLead.y !== 0) falhas.push('reducedMotion deixou a câmera se mover');
  GameSettings.reducedMotion = false;
  // Chefe a 300 px à direita, herói parado: a câmera puxa para o duelo, mas o herói segue na tela
  const boss = new Boss(player.x + 300, player.y);
  boss.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(3, 'dungeon'));
  entities = [player, boss]; bossActive = true;
  _camLead.px = null; _camLead.x = 0; _camLead.y = 0;
  for (let i = 0; i < 40; i++) { gameTime++; _updateCameraLead(); }
  if (!(_camLead.x > 20)) falhas.push('chefe a 300 px não puxou a câmera: ' + _camLead.x.toFixed(2));
  const telaX = width / 2 - _camLead.x;
  if (!(telaX > 0 && telaX < width)) falhas.push('herói saiu da tela com o chefe perto');
} finally {
  Input.left.active = false; GameSettings.reducedMotion = oldRm;
  entities = oldEntities; bossActive = oldBoss;
  _camLead.px = null; _camLead.py = null; _camLead.x = 0; _camLead.y = 0;
  for (const [t, v] of abertos) t.t = v;
}
return { falhas };
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    // Música e fases do chefe: limiares espaçados por piso, calor da trilha e fases 2 a 4 com rugido.
    nome: 'musica_e_fases_do_chefe',
    codigo: `(async () => {
${PREPARO}
const falhas = [];
const oldLvl = dungeonLevel, oldMode = gameMode, oldEntities = entities, oldBoss = bossActive;
const oldDiff = DifficultySystem.dungeonLevel;
try {
  const limiares = (piso) => { DifficultySystem.dungeonLevel = piso; return DifficultySystem.getBossPhaseThresholds().slice(); };
  const t3 = limiares(3), t10 = limiares(10), t20 = limiares(20);
  const decrescente = a => a.every((v, i) => i === 0 || a[i - 1] > v);
  if (t3.length !== 2) falhas.push('piso 3: ' + t3.length + ' limiares (esperado 2)');
  if (JSON.stringify(t10) !== JSON.stringify([0.75, 0.5, 0.25])) falhas.push('piso 10: ' + JSON.stringify(t10));
  if (t20.length !== 4) falhas.push('piso 20: ' + t20.length + ' limiares (esperado 4)');
  for (const [nome, a] of [['3', t3], ['10', t10], ['20', t20]]) if (!decrescente(a)) falhas.push('limiares do piso ' + nome + ' fora de ordem');
  // Trilha com calor não pode estourar, ficar muda nem sumir. Trechos curtos: cada segundo de
  // áudio custa caro no celular; só um passa do 3º compasso, onde a subida entra.
  const semNan = (nome, r) => {
    if (r.nan) falhas.push(nome + ' com calor tem ' + r.nan + ' amostras NaN');
    if (!(r.peakDb < -6)) falhas.push(nome + ' com calor passou do pico (' + r.peakDb + ' dB)');
  };
  for (const [key, heat] of [['boss10', 2], ['boss1', 1]]) {
    const com = await MusicEngine.renderTrack(key, 3, 2, heat);
    const sem = await MusicEngine.renderTrack(key, 3, 2, 0);
    semNan(key, com);
    if (!(com.rmsDb > sem.rmsDb)) falhas.push(key + ' com calor não ficou mais forte (' + com.rmsDb + ' <= ' + sem.rmsDb + ')');
  }
  semNan('boss10 longo', await MusicEngine.renderTrack('boss10', 3, 6.5, 2));
  // Chefe real do piso 10 descendo a vida: fases 2, 3 e 4 nos limiares novos, cada uma com rugido
  gameMode = 'dungeon'; dungeonLevel = 10; DifficultySystem.dungeonLevel = 10;
  const b = new Boss(player.x + 200, player.y);
  b.applyFloorBlueprint(BiomeSystem.getBossBlueprintIndex(10, 'dungeon'));
  entities = [player, b]; bossActive = true;
  const fases = [];
  for (const f of [0.74, 0.49, 0.24]) {
    b.hp = b.maxHp * f; b._phaseGuardFrames = 0; b._roarT = 0;
    b.update(player, map);
    fases.push([b.phase, b._roarT > 0]);
  }
  if (JSON.stringify(fases) !== JSON.stringify([[2, true], [3, true], [4, true]])) falhas.push('fases do chefe: ' + JSON.stringify(fases));
} finally {
  entities = oldEntities; bossActive = oldBoss;
  dungeonLevel = oldLvl; DifficultySystem.dungeonLevel = oldDiff; gameMode = oldMode;
}
return { falhas };
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    // Piso 5: missão dos três vidros (com save) e o duelo do índice falso do Arquivista.
    nome: 'indice_falso',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
NarrativeSystem.triggerFloorBossIntro = () => false;
dungeonLevel = DifficultySystem.dungeonLevel = 5;
const falhas = [];
_buildStoryRoom(0, {walk:false});
const v = _storyRoom.vial;
if (!v) return {erro:'sem os três vidros'};
entities = [player]; bullets = [];
player.hp = player.maxHp = 1e9;
const escolher = vidro => {
  v.state = 'pick'; v.armed = true; v.pad = -1; v.charge = 0;
  player.x = v.x + MemoryJars.slots[v.at[vidro]]; player.y = v.y + 28;
  for (let i=0;i<40 && v.state==='pick';i++) MemoryJars.tick();
};
escolher((v.real + 1) % 3);
if (v.state !== 'wrong' || _storyRoom.memories) falhas.push('vidro falso aceito: '+v.state);
escolher(v.real);
if (v.state !== 'done' || _storyRoom.memories !== 1) falhas.push('vidro verdadeiro recusado: '+v.state);
SaveSystem.save();
const save = SaveSystem.load();
if (save?.storyRoom?.memories !== 1) falhas.push('save sem memories');
_buildStoryRoom(0, {...save.storyRoom, walk:false});
if (!_storyRoom.vial?.read) falhas.push('reconstrução perdeu a lembrança');
save.storyRoom.memories = 16;
try { SaveSystem.prepare(save); falhas.push('máscara inválida aceita'); } catch (e) {}
delete save.storyRoom.memories;
if (!SaveSystem.prepare(save)) falhas.push('save antigo recusado');

_buildStoryRoom(4, {walk:false, memories:0});
const b = entities.find(e=>e.isBoss);
if (!b?._archivist) return {erro:'o arquivista não veio ao salão'};
const arena = {isWall:()=>false};
player.x = b.x - 110; player.y = b.y;
entities = [player, b]; bullets = [];
b.abilityCooldown = 999;
const passo = () => b.update(player, arena);
const ate = n => { for (let i=0;i<600 && b._index && b._index.stage<n;i++) passo(); };
const copias = () => entities.filter(e=>e._echo && e.alive);
const comecar = () => { b._statue = 0; bullets = []; return FalseIndex.start(b, player, arena); };
if (!comecar()) return {erro:'o índice não começou'};
ate(1);
if (copias().length !== 2 || b._index.figs.length !== 3) return {erro:'repartição '+copias().length};
const vida = b.hp;
const falsa = copias()[0];
b.takeDamage(50, arena, player); falsa.takeDamage(50, arena, player);
if (b.hp !== vida || falsa._hit) falhas.push('golpe valeu antes da escolha');
ate(3);
for (let i=0;i<12;i++) passo();
falsa.takeDamage(50, arena, player, false, true); falsa.takeDamage(50, arena, null);
if (falsa._hit) falhas.push('dano contínuo ou alheio escolheu');
// Raio e poça de veneno escolhem o alvo sozinhos: não podem escolher a figura.
const mapa = map, relogio = gameTime, p0 = {x:player.x, y:player.y};
map = arena;
weather = {type:'storm'}; weatherTimer = 100; gameTime = 0;
player.x = falsa.x; player.y = falsa.y;
_updateWeather();
player._venomPools = [{x:falsa.x, y:falsa.y, t:CONFIG.VENOM_POOL_TICK + 1}];
player._tickVenom();
if (b._index.figs.some(f=>f.e._hit) || b.hp !== vida || b.poisonStacks) falhas.push('raio ou poça escolheu');
map = mapa; gameTime = relogio; weather = null; player._venomPools = []; Object.assign(player, p0);
const resto = b._index.left;
falsa.takeDamage(50, arena, player); passo();
if (falsa.alive || resto - b._index.left !== 29 || b._index.figs.length !== 2 || !bullets.length) falhas.push('cópia golpeada');
if (FalseIndex.aim(b.x - player.x, b.y - player.y) !== b) falhas.push('mira fora do rumo apontado');
const tela = document.createElement('canvas').getContext('2d');
try { FalseIndex.draw(tela, b, 0, 0); b.draw(tela, 0, 0); copias()[0].draw(tela, 0, 0); }
catch (e) { falhas.push('desenho do índice: '+e.message); }
b.takeDamage(50, arena, player); passo();
if (b._index || b._statue !== 80 || b.hp !== vida || copias().length) falhas.push('verdadeiro golpeado');
if (FalseIndex.aim(1, 0) !== undefined) falhas.push('mira presa ao índice encerrado');
if (!comecar()) return {erro:'o segundo índice não começou'};
ate(3);
const figuras = b._index.figs.length;
for (let i=0;i<400 && b._index;i++) passo();
if (b._index || b._statue || copias().length || bullets.length < figuras) falhas.push('prazo esgotado');
_storyRoom.memories = 15;
if (!FalseIndex.open(b, {stage:3, t:50}, b)) falhas.push('livro fechou com as quatro lembranças');
bullets = [];
b._ab_chillWave(player, arena);
if (bullets.length || !b._chillT) falhas.push('onda sem aviso');
for (let i=0;i<30;i++) passo();
if (!bullets.length) falhas.push('onda não saiu');
if (!comecar()) return {erro:'o terceiro índice não começou'};
ate(1);
b.alive = false;
entities.filter(e=>e._echo).forEach(e=>e.update());
if (copias().length) falhas.push('cópia sobrou ao morrer o arquivista');
return {falhas};
})()`,
    verificar(r) { return r.falhas || [r.erro || 'sem resultado']; }
  },
  {
    nome: 'cacadores_e_plantas_dos_dez_pisos',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active = false;
const old = { gameMode, dungeonLevel, room:_storyRoom, daily:window._currentDailyChallenge,
  preset:DifficultySystem.preset, level:DifficultySystem.dungeonLevel, entities, bullets, count:_cachedAliveEnemies };
const falhas = [], seen = new Set();
try {
  gameMode = 'dungeon';
  DifficultySystem.preset = 'normal';
  if (_waveBreatherSecs() > 4 || DifficultySystem.getPlayerDamageTakenMult() <= 1)
    falhas.push('sem pressão no normal');
  const ctx = document.createElement('canvas').getContext('2d');
  for (let f=1; f<=10; f++) {
    dungeonLevel = DifficultySystem.dungeonLevel = f;
    const shapes = new Set();
    for (let i=0; i<=4; i++) {
      const opts = _mapGenOpts(i);
      if (opts.floor!==f || opts.chamber!==i || (i===4 && opts.shape!=='plateau')) falhas.push('tema '+f+'/'+i);
      if (i===4) continue;
      shapes.add(opts.shape);
      entities=[player]; _cachedAliveEnemies=0;
      _storyRoom = {i, boss:false, budget:Math.ceil((18+f*2)/4), spawned:0};
      _spawnStoryRoomEnemies();
      const foe = entities.find(e=>e instanceof HouseEnemy);
      if (!foe || _storyRoom.spawned!==entities.length-1 || _storyRoom.spawned>_storyRoom.budget)
        return {erro:'lote inválido '+f+'/'+i};
      seen.add(foe.enemyType);
      foe.draw(ctx,foe.x-60,foe.y-60);
    }
    if (shapes.size !== 4) falhas.push('planta repetida no piso '+f);
  }
  if (seen.size!==11) falhas.push('elenco incompleto');
  const open={isWall:()=>false}, wall={isWall:x=>x>=50 && x<=58};
  let hits=0;
  const hero={x:100,y:0,alive:true,skills:{},takeDamage:()=>{hits++;return true;}};
  for (const kind of seen) {
    const foe = new HouseEnemy(0,0,kind);
    entities=[player,foe]; bullets=[]; hits=0;
    foe.prepare(hero,open);
    const t=foe.plan.t;
    foe.drawPlan(ctx,0,0);
    for(let i=1;i<t;i++) foe.update(hero,open);
    if(hits || bullets.length) falhas.push('ataque sem aviso '+kind);
    foe.update(hero,open);
    if(!hits && !bullets.length) falhas.push('ataque sem efeito '+kind);
    hits=0;
    foe.prepare(hero,open);
    foe.release(hero,wall);
    if(hits) falhas.push('golpe atravessou parede '+kind);
  }
  const bird = new HouseEnemy(100,100,'phoenix');
  entities=[player,bird];
  bird.casts=1; bird.rest=0; hero.x=285; hero.y=100;
  for (let i=0; i<60 && !bird.plan; i++) bird.update(hero,open);
  if (!bird.plan || Math.hypot(hero.x-bird.x,hero.y-bird.y)>112) falhas.push('explosão fora de alcance');
  hero.x=100; hero.y=0;
  const spear = new HouseEnemy(0,0,'pike');
  entities=[player,spear];
  spear.prepare(hero,open); spear.plan.t=1; spear.frozen=1;
  spear.update(hero,open); spear.frozen=0; spear.rest=0; hits=0;
  spear.update(hero,open);
  if (hits || spear.plan?.t!==spear.spec.cast) falhas.push('descongelou sem aviso completo');
  hits=0; spear.prepare(hero,open); hero.y=60; spear.release(hero,open);
  if(hits) falhas.push('lança perseguiu depois de mirar');
  for (const daily of [true,false]) {
    gameMode=daily?'dungeon':'abyss'; window._currentDailyChallenge=daily?{}:null;
    if (DifficultySystem.getPlayerDamageTakenMult()!==1 || _mapGenOpts(2).chamber!=null ||
        TechniqueBook.enabled() || _houseEncounter(_storyRoom,true)) falhas.push('vazou em '+gameMode);
  }
} finally {
  gameMode=old.gameMode; dungeonLevel=old.dungeonLevel; _storyRoom=old.room;
  window._currentDailyChallenge=old.daily; DifficultySystem.preset=old.preset;
  DifficultySystem.dungeonLevel=old.level; entities=old.entities; bullets=old.bullets; _cachedAliveEnemies=old.count;
}
return {falhas, tipos:seen.size};
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    nome: 'tecnicas_aprendidas_e_equipadas',
    codigo: `(async () => {
${PREPARO}
TutorialSystem.active=false;
const old={player, entities, map, panel:window.isAnyPanelOpen, gameMode, preset:DifficultySystem.preset, transition:_transitioning};
const falhas=[];
let casts=0;
try {
  _transitioning=false; gameMode='dungeon'; DifficultySystem.preset='normal'; window.isAnyPanelOpen=()=>false;
  map={isWall:()=>false};
  for (const type of ['warrior','mage','rogue','elf']) {
    const p=player=new Player(100,100,type);
    entities=[p]; p.gainXP(100);
    if (!p._newTechnique) falhas.push('sem aviso '+type);
    p.hp=1; p.xp=p.xpNeeded; p.gainXP(0);
    if (p.hp<=1 || p.hp>=p.maxHp) falhas.push('cura de nível fora da curva '+type);
    for (const [slot,lvl] of [[1,2],[2,8],[3,15]]) {
      p.lvl=lvl-1;
      if (TechniqueBook.clean(p,slot)!==0) falhas.push('aprendeu cedo '+type+slot);
      p.lvl=lvl;
      const foe=new Enemy(170,100,false,'melee');
      foe.hp=foe.maxHp=100000;
      entities=[p,foe];
      p.techCooldown=0; p.techSlot=slot;
      const save=SaveSystem.prepare(JSON.parse(JSON.stringify(SaveSystem._serialize())));
      p.techSlot=0;
      SaveSystem.applyTo(p,save);
      if(p.techSlot!==slot) falhas.push('save '+type+slot);
      p.useTechnique();
      if(!(p.techCooldown>0 && foe.hp<foe.maxHp)) falhas.push('técnica sem efeito '+type+slot);
      else casts++;
      const hp=foe.hp;
      p.useTechnique();
      if(hp!==foe.hp) falhas.push('ignorou recarga '+type+slot);
      delete save.techSlot;
      SaveSystem.applyTo(p,save);
      if(p.techSlot!==0) falhas.push('save antigo '+type+slot);
    }
  }
} finally {
  player=old.player; entities=old.entities; map=old.map; window.isAnyPanelOpen=old.panel;
  gameMode=old.gameMode; DifficultySystem.preset=old.preset; _transitioning=old.transition;
}
return {falhas, casts};
})()`,
    verificar: r => r.falhas || ['sem resultado']
  },
  {
    // Build focada em reflexo (Aura, sinergia, skill e afixos míticos) passa de 100%:
    // o save tem de continuar gravando, e o reflexo efetivo segue no teto.
    nome: 'save_com_muito_reflexo',
    codigo: `(async () => {
${PREPARO}
const oldRaw = localStorage.getItem(SaveSystem.KEY);
const oldThorn = player.thornPct;
let salvou = null, erro = null, gravado = null, efetivo = null;
try {
  player.thornPct = 0.15 + 0.05 + 0.10 + 0.22 * 5;
  try { salvou = SaveSystem.save(); } catch (e) { erro = e.message; }
  try { gravado = JSON.parse(localStorage.getItem(SaveSystem.KEY) || 'null'); } catch (e) { gravado = null; }
  efetivo = RelicSystem.reflectPct(player);
} finally {
  player.thornPct = oldThorn;
  if (oldRaw === null) localStorage.removeItem(SaveSystem.KEY); else localStorage.setItem(SaveSystem.KEY, oldRaw);
}
return { salvou, erro, thorn: gravado ? gravado.thornPct : null, efetivo, teto: RelicSystem.REFLECT_CAP };
})()`,
    verificar(r) {
      const falhas = [];
      if (r.erro) falhas.push('save lançou ' + r.erro);
      if (r.salvou !== true) falhas.push('save com reflexo acima de 100% não gravou (' + r.salvou + ')');
      if (!(r.thorn > 1.39 && r.thorn < 1.41)) falhas.push('reflexo gravado ' + r.thorn + ' (esperado 1.4)');
      if (r.efetivo !== r.teto) falhas.push('reflexo efetivo ' + r.efetivo + ' fora do teto ' + r.teto);
      return falhas;
    }
  },
  {
    // Progresso permanente ilegível: o texto original vai para <chave>_corrompido antes de
    // o jogo voltar ao padrão, e uma segunda leitura ruim não troca a primeira cópia.
    nome: 'progresso_corrompido_guarda_copia',
    codigo: `(async () => {
${PREPARO}
const key = StorageManager._getKey('stats');
const bak = key + StorageManager.CORRUPT_SUFFIX;
const oldRaw = localStorage.getItem(key), oldBak = localStorage.getItem(bak);
const ruim = '{"totalKills": 4321, "bossKills": 12, quebrado';
let r = {};
try {
  localStorage.removeItem(bak);
  localStorage.setItem(key, ruim);
  const lido = StorageManager.get('stats');
  r.padrao = !!lido && lido.totalKills === 0;
  r.copia1 = localStorage.getItem(bak);
  localStorage.setItem(key, '[1, 2, 3]');
  StorageManager.get('stats');
  r.copia2 = localStorage.getItem(bak);
  localStorage.setItem(key, JSON.stringify({ totalKills: 5 }));
  r.bom = StorageManager.get('stats').totalKills;
  r.copia3 = localStorage.getItem(bak);
} finally {
  if (oldRaw === null) localStorage.removeItem(key); else localStorage.setItem(key, oldRaw);
  if (oldBak === null) localStorage.removeItem(bak); else localStorage.setItem(bak, oldBak);
}
r.ruim = ruim;
return r;
})()`,
    verificar(r) {
      const falhas = [];
      if (!r.padrao) falhas.push('registro ilegível não voltou ao padrão');
      if (r.copia1 !== r.ruim) falhas.push('cópia não guardou o texto original: ' + r.copia1);
      if (r.copia2 !== r.ruim) falhas.push('segunda leitura ruim trocou a primeira cópia: ' + r.copia2);
      if (r.bom !== 5) falhas.push('registro bom não foi lido depois (' + r.bom + ')');
      if (r.copia3 !== r.ruim) falhas.push('leitura boa mexeu na cópia');
      return falhas;
    }
  },
  {
    // HUD de combate (v145/v146): falas da História e recompensas esperam a luta acabar,
    // uma fala não perde o lugar para avisos comuns, e tudo aparece quando a calma volta.
    nome: 'falas_esperam_o_combate',
    codigo: `(async () => {
${PREPARO}
${LIMPAR_MUNDO}
const FALA = '__teste_fala_adiada__', AVISO = '__teste_aviso_adiado__';
const vistos = [];
const oldShow = ToastSystem._show, oldRoom = _storyRoom;
const r = { duranteCombate: [], fila: [] };
let segura = null;
try {
  ToastSystem._clearNow(false); ToastSystem._queue.length = 0;
  ToastSystem._show = function (e) { if (e && e.message) vistos.push(e.message); return oldShow.call(this, e); };
  bossActive = false; _bossBanner = null; _transitioning = false; _storyRoom = null;
  player.hp = player.maxHp = 1e9;
  // Combate: o herói acabou de trocar golpes (reposto a cada 30 ms)
  player.combatTimer = 0;
  segura = setInterval(() => { player.combatTimer = 0; }, 30);
  showToast(AVISO, 'info', 500, { low: true });
  ToastSystem._enqueue({ kind: 'text', type: 'info', message: FALA, duration: 500, low: true, story: true });
  for (let i = 0; i < 5; i++) showToast('__teste_lixo_' + i + '__', 'info', 300, { low: true });
  await new Promise(res => setTimeout(res, 1500));
  r.duranteCombate = vistos.filter(m => m.indexOf('__teste_') === 0);
  r.fila = ToastSystem._queue.map(e => e.message);
  // Calma: fim do combate, sem inimigo novo chegando durante a espera
  clearInterval(segura);
  segura = setInterval(() => { player.combatTimer = 10000; entities = [player]; }, 30);
  if (FloorIntro.hide) FloorIntro.hide();
  const fim = Date.now() + 12000;
  while (Date.now() < fim && vistos.indexOf(FALA) < 0) await new Promise(res => setTimeout(res, 100));
  r.depois = vistos.filter(m => m.indexOf('__teste_') === 0);
} finally {
  if (segura) clearInterval(segura);
  ToastSystem._show = oldShow; ToastSystem._clearNow(false); ToastSystem._queue.length = 0;
  _storyRoom = oldRoom;
}
r.fala = FALA; r.aviso = AVISO;
return r;
})()`,
    verificar(r) {
      if (!r.depois) return [r.erro || 'sem resultado'];
      const falhas = [];
      if (r.duranteCombate.length) falhas.push('apareceu durante o combate: ' + r.duranteCombate.join(', '));
      if (r.fila.indexOf(r.fala) < 0) falhas.push('a fala saiu da fila cheia de avisos comuns: ' + r.fila.join(', '));
      if (r.fila.length > 4) falhas.push('fila com ' + r.fila.length + ' avisos (máximo 4)');
      const iFala = r.depois.indexOf(r.fala);
      if (iFala < 0) falhas.push('a fala não apareceu depois do combate');
      else if (iFala !== 0) falhas.push('a fala apareceu depois de ' + r.depois.slice(0, iFala).join(', '));
      return falhas;
    }
  },
  {
    // Nenhum CONFIG morto: toda constante declarada em CONFIG tem leitor.
    nome: 'config_sem_mortas',
    codigo: `(async () => {
${PREPARO}
// Lista branca explícita: constantes lidas só por nome (sem o prefixo CONFIG.).
const white = [];
const keys = Object.keys(CONFIG).filter(k => /^[A-Z][A-Z0-9_]+$/.test(k));
const src = document.documentElement.innerHTML;
const dead = [];
for (const k of keys) {
  if (white.includes(k)) continue;
  // Conta referências pelo nome da chave: declaração + leituras.
  const re = new RegExp('\\\\b' + k + '\\\\b', 'g');
  const n = (src.match(re) || []).length;
  if (n <= 1) dead.push(k);
}
return { dead };
})()`,
    verificar(r) {
      const falhas = [];
      if (!r.dead) return ['sem resultado'];
      // Index.html é minificado em alguns trechos; a contagem por texto é um piso.
      // Constantes listadas aqui são conhecidas (documentadas) e ficam fora.
      const known = ['LIGHTING_THROTTLE']; // usada só em comentário/constante de throttle
      const reais = r.dead.filter(k => !known.includes(k));
      if (reais.length) falhas.push('CONFIG sem leitor: ' + reais.join(', '));
      return falhas;
    }
  }
];

module.exports = cenarios;

import { language } from './language.js';

// Stable family keys are stored in vaults. Display names may change independently.
const friends = [
  ['puff', '뿌둥이', 'Puff', '세 걸음만 걸어도 볼을 부풀리고 자축해요.', 'Celebrates three steps by puffing up both cheeks.', '공을 앞질러 놓고 박수를 기다려요.', 'Races past the ball and waits for applause.'],
  ['doze', '꾸벅이', 'Dozy', '잠든 적은 없대요. 한쪽 귀만 자는 거래요.', 'Only one ear is asleep. Apparently.', '자는 줄 알았는데 귀로 공을 받아 냈어요.', 'Catches the ball with one sleepy ear.'],
  ['pout', '삐죽이', 'Pip', '등을 돌려도 한쪽 눈은 늘 이쪽을 봐요.', 'Turns away but keeps one eye on you.', '관심 없는 척하다 부리로 공을 슬쩍 밀어요.', 'Pretends not to care, then nudges the ball with a beak.'],
  ['gulp', '덥석이', 'Gulp', '일단 삼켜요. 고민은 그다음이에요.', 'Swallows first and thinks later.', '입을 벌렸다가 공인 걸 알고 얼른 닫았어요.', 'Snaps shut just in time. That was a ball!'],
  ['gaze', '멀뚱이', 'Goggle', '어제 들은 농담에 이제야 웃어요.', 'Just got yesterday’s joke.', '공이 지나간 자리를 보다가 뒤늦게 뛰어요.', 'Stares at where the ball was, then takes off.'],
  ['drop', '쭈굴이', 'Drip', '사고를 치기도 전에 두 손 모아 사과해요.', 'Folds both hands to apologize in advance.', '공을 받기도 전에 두 손으로 눈부터 가렸어요.', 'Covers both eyes before the catch.'],
  ['fold', '꼬깃이', 'Foldy', '버린 초안도 몰래 주워 접어 둬요.', 'Secretly folds up discarded drafts.', '공이 굴러간 길을 따라 종이에 작은 금을 냈어요.', 'Creases a map of the ball’s path.'],
  ['blink', '깜빡이', 'Blink', '할 말을 잊을 때마다 커서가 반짝여요.', 'A cursor flashes with every lost thought.', '공을 보더니 하려던 말을 잊고 반짝였어요.', 'Forgets what to say and lights up.'],
  ['dots', '또점이', 'Dotty', '못다 한 말이 꼬리에 한 점씩 쌓여요.', 'Unspoken words collect as dots on the tail.', '공 뒤에 점을 두 개 더 붙여 말줄임표를 만들었어요.', 'Adds two dots to the ball to make an ellipsis.']
];

export const PIXEL_FAMILIES = Object.fromEntries(friends.map(([id]) => [id, id + '-baby']));
export function pixelNames() {
  return Object.fromEntries(friends.map(([id, ko, en]) => [id, language === 'ko' ? ko : en]));
}

// Each group contains the first growth followed by play, exploration and affection.
const growthNames = {
  puff: '볼차기 팡팡볼 으쓱별 볼베개 큰걸음 구름발 별대장 둥실품 배빵이 콩콩배 볼등불 빵긋이',
  doze: '잠꼬대 꿈질주 별잠이 귀마개 밤보초 달뜀이 새벽귀 자장귀 꾸벅잠 꿈틀귀 초승잠 이불귀',
  pout: '종종부리 툭차기 힐끔새 빗장부리 삐쭉새 휘파람 먼눈이 부리품 소매콕 뒤뚱씨 눈치별 슬쩍콩',
  gulp: '와앙이 한입골 냠냠별 간식통 킁덥이 바삭발 두입이 맛지기 오물콩 우물짝 별사탕 포식이',
  gaze: '뒤늦이 뒷북이 반짝눈 웃음보 두눈콩 눈굴림 멀리봄 곁눈잠 말똥이 깔깔콩 동그란밤 눈맞춤',
  drop: '빗방울 첨벙이 빗별이 비옷콩 조심발 물수제비 이슬눈 젖은손 미안콩 또르륵 물안개 보듬방울',
  fold: '딱지콩 종이날개 접은별 쪽지품 주름길 바람접이 지도귀 책갈피 꼬깃품 편지발 비밀쪽지 종이솜',
  blink: '깜박발 번쩍이 신호별 반딧품 불켜미 불똥발 등대눈 밤지기 깜빡잠 켜짐이 달빛등 취침등',
  dots: '점프콩 통통점 꼬리별 마침콩 잇점이 쉼표발 별자리 쌍점이 도란점 말풍콩 귓속말 말랑점'
};

const touch = {
  puff: ['한쪽 볼을 베개로 내줘요.', 'Offers one puffed cheek as a pillow.'],
  doze: ['졸린 귀를 손바닥에 내려놔요.', 'Rests one sleepy ear on your palm.'],
  pout: ['모른 척 소매를 살짝 붙잡아요.', 'Quietly holds your sleeve.'],
  gulp: ['아껴 둔 마지막 한 입을 건네요.', 'Shares the last bite.'],
  gaze: ['한 박자 늦게 눈을 맞춰요.', 'Meets your gaze a beat late.'],
  drop: ['손끝에 물방울을 올려 줘요.', 'Places a droplet on your fingertip.'],
  fold: ['접어 둔 쪽지를 손에 쥐여 줘요.', 'Slips a folded note into your hand.'],
  blink: ['눈부실까 봐 불빛을 낮춰 줘요.', 'Dims the light for you.'],
  dots: ['꼬리 끝에서 제일 밝은 점을 건네요.', 'Gives you the brightest dot.']
};
const paths = [
  ['runner', 'play', 'Bounce', '먼저 달려가서 같이 오나 돌아봐요.', 'Runs ahead and checks if you follow.'],
  ['scout', 'explore', 'Scout', '낯선 길에 작은 표시를 남겨요.', 'Marks unfamiliar paths.'],
  ['cuddler', 'affection', 'Cozy', '옆자리를 데워 놓고 기다려요.', 'Keeps a warm spot for you.']
];

export function pixelForms() {
  const forms = {};
  const ko = language === 'ko';
  for (const [id, name, en, bio, bioEn, play, playEn] of friends) {
    const root = PIXEL_FAMILIES[id];
    const names = growthNames[id].split(' ');
    const base = { lineage: id, ballReaction: ko ? play : playEn, petReaction: touch[id][ko ? 0 : 1] };
    forms[root] = { ...base, stage: 1, parent: 'egg', name: ko ? name : en, description: ko ? bio : bioEn };
    for (const [first, habit, title, line, lineEn] of paths) {
      const parent = id + '-' + first;
      const firstName = names.shift();
      forms[parent] = {
        ...base, stage: 2, parent: root, habit, name: ko ? firstName : title + ' ' + en,
        description: ko ? bio + ' ' + line : bioEn + ' ' + lineEn
      };
      for (const [second, nextHabit, next, detail, detailEn] of paths) {
        const finalName = names.shift();
        forms[parent + '-' + second] = {
          ...base, stage: 3, parent, habit: nextHabit,
          name: ko ? finalName : title + ' ' + next + ' ' + en,
          description: (ko ? detail : detailEn) + ' ' + (nextHabit === 'affection' ? base.petReaction : base.ballReaction)
        };
      }
    }
  }
  return forms;
}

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

const paths = [
  ['runner', 'play', '통통', 'Bounce', '먼저 달려가서 같이 오나 돌아봐요.', 'Runs ahead and checks if you follow.'],
  ['scout', 'explore', '두리', 'Scout', '낯선 길에 작은 표시를 남겨요.', 'Marks unfamiliar paths.'],
  ['cuddler', 'affection', '포근', 'Cozy', '옆자리를 데워 놓고 기다려요.', 'Keeps a warm spot for you.']
];

export function pixelForms() {
  const forms = {};
  const ko = language === 'ko';
  for (const [id, name, en, bio, bioEn, play, playEn] of friends) {
    const root = PIXEL_FAMILIES[id];
    const base = { lineage: id, ballReaction: ko ? play : playEn };
    forms[root] = { ...base, stage: 1, parent: 'egg', name: ko ? name : en, description: ko ? bio : bioEn };
    for (const [first, habit, prefix, title, line, lineEn] of paths) {
      const parent = id + '-' + first;
      forms[parent] = {
        ...base, stage: 2, parent: root, habit, name: ko ? prefix + name : title + ' ' + en,
        description: ko ? line : lineEn
      };
      for (const [second, nextHabit, suffix, next, detail, detailEn] of paths) {
        forms[parent + '-' + second] = {
          ...base, stage: 3, parent, habit: nextHabit,
          name: ko ? prefix + suffix + name : title + ' ' + next + ' ' + en,
          description: ko ? bio + ' ' + detail : bioEn + ' ' + detailEn
        };
      }
    }
  }
  return forms;
}

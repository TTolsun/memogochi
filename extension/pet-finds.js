import { t, onLanguage } from './language.js';
// Each find has a place, a physical object to keep, and something to do with it later.
export let FINDS;
onLanguage(() => {
  FINDS = {
    seed: { place: 'grass', name: t('날개씨앗'),
      found: t('풀잎 사이에서 날개씨앗을 톡 쳤어요. 빙글 돌다 내려오자 얼른 품었어요.'),
      shared: t('날개씨앗을 손바닥 위에 올렸어요. 살짝 불어 주자 빙글 도는 씨앗 밑으로 뛰어갔어요.') },
    leaf: { place: 'grass', name: t('단풍잎'),
      found: t('앞발로 낙엽을 뒤집다가 코에 붙은 단풍잎을 조심스레 떼어 왔어요.'),
      shared: t('단풍잎 아래로 코를 쏙 숨겼어요. 살짝 들춰 주자 손등에 코를 맞댔어요.') },
    feather: { place: 'grass', name: t('깃털'),
      found: t('풀 끝에 걸린 깃털을 잡았어요. 코끝이 간지러운지 고개를 한 번 털었어요.'),
      shared: t('깃털로 손끝을 살살 건드렸어요. 간지럽다고 손을 빼자 이번엔 제 코를 간질였어요.') },
    acorn: { place: 'grass', name: t('도토리'),
      found: t('풀숲에서 도토리를 굴렸어요. 떼구르르 달아나자 두 앞발로 감싸 안았어요.'),
      shared: t('도토리를 손 쪽으로 굴렸어요. 되굴려 주자 두 발 사이에 딱 멈춰 세웠어요.') },
    shell: { place: 'water', name: t('조개껍데기'),
      found: t('진흙에 반쯤 묻힌 조개껍데기를 건졌어요. 귀에 대듯 고개를 기울였어요.'),
      shared: t('조개껍데기를 귀 가까이 밀어 줬어요. 물소리를 듣는 동안 가만히 곁에 앉았어요.') },
    stone: { place: 'water', name: t('납작돌'),
      found: t('얕은 물에 앞발을 담가 납작돌을 꺼냈어요. 매끈한 면을 몇 번이고 문질렀어요.'),
      shared: t('납작돌을 뒤집어 손바닥에 얹었어요. 보송하게 마른 면에 턱을 가만히 괴었어요.') },
    reed: { place: 'water', name: t('갈대 줄기'),
      found: t('물살을 따라오는 갈대 줄기를 건져 냈어요. 끝에서 물방울이 똑똑 떨어졌어요.'),
      shared: t('갈대 줄기 끝으로 작은 원을 그렸어요. 옆에 하나 더 그려 주자 그 사이에 발자국을 찍었어요.') },
    wood: { place: 'water', name: t('나뭇조각'),
      found: t('물 위에 뜬 나뭇조각을 따라가다가 물가에 닿는 순간 앞발로 끌어안았어요.'),
      shared: t('나뭇조각을 물에 살며시 띄웠어요. 나란히 앉아 작은 배가 멀어지는 걸 지켜봤어요.') }
  };
});

export let FAMILIAR_PLAY;
onLanguage(() => {
  FAMILIAR_PLAY = {
    seed: t('날개씨앗을 들고 먼저 입김을 후 불었어요. 지난번처럼 함께 불어 주길 기다리네요.'),
    leaf: t('단풍잎을 먼저 손등에 덮었어요. 이번엔 자기가 잎 아래로 코를 넣어 손을 찾았어요.'),
    feather: t('깃털을 슬쩍 등 뒤에 감췄어요. 손이 가까워지자 기다렸다는 듯 손끝을 간질였어요.'),
    acorn: t('도토리를 굴려 보내고 두 앞발을 벌렸어요. 지난번처럼 되굴려 줄 차례예요.'),
    shell: t('조개껍데기를 제 귀에 한 번 댔다가 곧장 내밀었어요. 이번에는 먼저 들어 보래요.'),
    stone: t('납작돌을 손바닥에 올리고 고개를 쏙 들이밀었어요. 턱을 얹을 자리까지 기억하고 있어요.'),
    reed: t('갈대 줄기로 동그라미 하나를 그리고 옆을 비워 뒀어요. 손끝으로 마저 그리자 그 안에 발을 콕 찍었어요.'),
    wood: t('나뭇조각을 띄우고 먼저 물가 아래쪽에 앉았어요. 지난번 작은 배가 닿았던 자리예요.')
  };
});

function midnight(now) {
  return new Date(now).setHours(0, 0, 0, 0);
}

export function validateFinds(finds) {
  if (!Array.isArray(finds) || finds.length > 5 || !finds.every((find, index) =>
    find && typeof find.item === 'string' && Object.hasOwn(FINDS, find.item)
    && Number.isSafeInteger(find.at) && find.at >= 0 && Number.isFinite(new Date(find.at).getTime())
    && (!index || finds[index - 1].at <= find.at)
    && (find.shared === undefined || typeof find.shared === 'boolean'))) {
    throw new Error(t('펫의 탐색 기록이 올바르지 않습니다.'));
  }
  return finds.map(({ item, at, shared }) => shared ? { item, at, shared } : { item, at });
}

export function exploreGarden(pet, place, now, random) {
  const finds = pet.finds || [];
  const recent = finds.slice(-2).map(find => find.item);
  const candidates = Object.keys(FINDS).filter(key => FINDS[key].place === place && !recent.includes(key));
  const item = candidates[Math.floor(random() * candidates.length)];
  // Keep the preceding day's souvenir even after a long walk today.
  const start = midnight(now);
  const earlier = finds.findLast(find => find.at < start);
  const today = finds.filter(find => find.at >= start && find.at <= now).slice(-3);
  pet.finds = [...(earlier ? [earlier] : []), ...today, { item, at: now }];
  return item;
}

export function rememberedFind(pet, now) {
  const start = midnight(now);
  const find = pet?.finds?.findLast(entry => entry.at < start);
  if (!find || find.shared) return;
  const yesterday = new Date(start);
  yesterday.setDate(yesterday.getDate() - 1);
  return { ...find, when: find.at >= yesterday.getTime() ? t('어제') : t('지난번') };
}

import { ABILITIES, EQUIPMENT, EQUIPMENT_SLOTS, MAX_ABILITY, SKIER_CLASSES,
  getBaseAbilities, getEffectiveAbilities, getEquipmentBonuses, getFreeSessionsLeft, getLevelProgress } from '../skier'
import { skierView } from './skier-view'
import type { ScreenContext } from './context'
import { artImage, button, el, formatAbility } from './dom'

const effects = {
  speed: 'Reach a higher top speed.',
  turning: 'Change direction faster.',
  balance: 'Stay steady over bumps.',
  stamina: 'Use less energy each second.',
  strength: 'Hold your line when skiers collide.',
}

export function renderHome(ctx: ScreenContext): HTMLElement {
  const { skier, go } = ctx
  const { level, currentXp, neededXp } = getLevelProgress(skier)
  const progress = el('div', { class: 'panel progress' }, el('h3', { text: 'Level ' + level }),
    neededXp ? `${currentXp} / ${neededXp} XP to level ${level + 1}` : 'Maximum level')
  if (neededXp) progress.append(el('progress', { attrs: {
    value: String(currentXp), max: String(neededXp), 'aria-label': 'Level progress',
  } }))
  const ranks = el('ol', { class: 'ranks' })
  SKIER_CLASSES.forEach((rank, i) => {
    const unlocked = i <= SKIER_CLASSES.indexOf(skier.unlockedClass)
    ranks.append(el('li', { class: unlocked ? 'delta-up' : 'muted', text: (unlocked ? '✓ ' : '') + rank }))
  })
  progress.append(el('h3', { text: 'Class · ' + skier.unlockedClass }), ranks)

  const starting = skier.money === 0 && skier.appliedRaceIds.length === 0
  const primary = starting ? 'compete' : 'train'
  const hint = getFreeSessionsLeft(skier)
    ? 'Try free practice in Train or enter Compete to earn prize money!'
    : 'Finish a race in Compete to earn prize money and refill free practice!'
  const actions = el('div', { class: 'destinations' })
  for (const target of ['train', 'buy', 'compete'] as const) {
    const entry = button(target[0]!.toUpperCase() + target.slice(1), () => go(target),
      { class: target === primary ? 'btn-primary' : '' })
    entry.dataset.focusKey = 'home-' + target
    actions.append(entry)
  }

  const base = getBaseAbilities(skier)
  const bonus = getEquipmentBonuses(skier)
  const total = getEffectiveAbilities(skier)
  const abilities = el('div', { class: 'panel' }, el('h3', { text: 'Abilities' }))
  for (const name of ABILITIES) {
    const bar = el('div', { class: 'meter', attrs: { 'aria-hidden': 'true' } })
    const trained = el('span')
    const gear = el('span', { class: 'bonus' })
    trained.style.width = base[name] / MAX_ABILITY * 100 + '%'
    gear.style.width = (total[name] - base[name]) / MAX_ABILITY * 100 + '%'
    bar.append(trained, gear)
    abilities.append(el('div', { class: 'stat' },
      el('strong', { text: name + ' · ' + formatAbility(total[name]) }),
      el('span', { text: `Base ${formatAbility(base[name])} + gear ${formatAbility(bonus[name])}` }),
      bar, el('span', { class: 'muted', text: effects[name] })))
  }

  const worn = el('ul', { class: 'worn' })
  for (const slot of EQUIPMENT_SLOTS) {
    const item = EQUIPMENT.find(entry => entry.id === skier.equipped[slot])!
    worn.append(el('li', {}, artImage('equipment/' + item.id + '.png', slot, 'gear-art', { width: 512, height: 512 }), item.name))
  }
  const edit = button('Edit look', () => go('look'))
  edit.dataset.focusKey = 'edit-look'
  return el('section', {}, el('h2', { text: 'Home', attrs: { tabindex: '-1' } }),
    starting ? el('p', { text: hint }) : '', actions,
    el('div', { class: 'profile' },
      el('div', { class: 'home-look' }, skierView(ctx).element, edit), progress),
    el('div', { class: 'grid' }, abilities, el('div', { class: 'panel' }, el('h3', { text: 'Worn gear' }), worn)))
}

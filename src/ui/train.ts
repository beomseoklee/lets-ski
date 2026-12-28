import { ABILITIES, getLevel, MAX_ABILITY, previewTraining, train, TRAINING_OPTIONS, type TrainingOption } from '../skier'
import type { ScreenContext } from './context'
import { button, el, formatAbility, formatMoney } from './dom'
import './train.css'

const tiers = ['Free practice', 'Coaching', 'Workshop', 'Camp']

function session(ctx: ScreenContext, option: TrainingOption) {
  const { skier } = ctx
  const { id, name, gains, price, xp } = option
  const { before, after, delta } = previewTraining(skier, id)
  const maxed = ABILITIES.every(key => !gains[key] || skier.baseAbilities[key] >= MAX_ABILITY)
  const reason = maxed ? 'Already at maximum'
    : price > skier.money ? `Need ${formatMoney(price - skier.money)} more` : ''

  const action = button('Train', () => {
    const result = ctx.store.update(skier.id, s => train(s, id))
    const level = result.ok ? getLevel(result.skier) : getLevel(skier)
    const promotion = level > getLevel(skier) ? ` You reached level ${level}!` : ''
    ctx.commit(result, `${name} complete. +${xp} XP.${promotion}`)
  }, { class: 'btn-primary', disabled: !!reason, ariaLabel: `Train — ${name}` })
  action.dataset.focusKey = `train-${id}`

  const changes = ABILITIES.filter(key => delta[key] !== 0).map(key =>
    el('div', { class: 'delta-up', text: `${key.charAt(0).toUpperCase() + key.slice(1)} ${formatAbility(before[key])} to ${formatAbility(after[key])}` }))
  const card = el('article', { class: 'panel train-card' },
    el('h4', { text: name }),
    ...(changes.length ? changes : [el('div', { text: 'No change' })]),
    el('div', { class: 'train-cost' }, `+${xp} XP`,
      el('span', { class: 'price', text: price ? formatMoney(price) : 'Free' })))
  if (reason) card.append(el('strong', { text: reason }))
  card.append(action)
  return card
}

export function renderTrain(ctx: ScreenContext): HTMLElement {
  return el('section', { class: 'training' },
    el('h2', { text: 'Train', attrs: { tabindex: '-1' } }),
    el('p', { class: 'price', text: `Available ${formatMoney(ctx.skier.money)}` }),
    el('p', { class: 'muted', text: 'Paid sessions give bigger gains and more XP. Camp trains all four abilities.' }),
    ...tiers.map((name, index) => el('section', {},
      el('h3', { text: name }),
      el('div', { class: 'grid train-options' },
        ...TRAINING_OPTIONS.filter(option => option.tier === index + 1).map(option => session(ctx, option))))))
}

import { ABILITIES, buyEquipment, equip, EQUIPMENT, EQUIPMENT_SLOTS, previewEquipment, type EquipmentItem } from '../skier'
import type { ScreenContext } from './context'
import { artImage, button, el, formatAbility, formatMoney } from './dom'
import './buy.css'

function title(word: string) {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

function itemCard(ctx: ScreenContext, item: EquipmentItem) {
  const { skier } = ctx
  const { id, name, slot, price, bonuses } = item
  const worn = skier.equipped[slot] === id
  const owned = skier.ownedEquipment.includes(id)
  const { before, after, delta } = previewEquipment(skier, id)
  const changes = ABILITIES.filter(key => delta[key] !== 0).map(key =>
    el('div', {
      class: delta[key] > 0 ? 'delta-up' : 'buy-decrease',
      text: `${title(key)} ${formatAbility(before[key])} to ${formatAbility(after[key])}`,
    }))
  const bonus = ABILITIES.filter(key => bonuses[key]).map(key =>
    `+${formatAbility(bonuses[key] ?? 0)} ${key}`).join(', ')
  const card = el('article', { class: worn ? 'panel buy-card is-worn' : 'panel buy-card' },
    artImage(`equipment/${id}.png`, name, 'buy-art', {
      width: 512, height: 512, lazy: slot !== EQUIPMENT_SLOTS[0],
    }),
    el('h4', { text: name }),
    el('div', { class: 'muted', text: bonus || 'No bonus' }),
    ...(changes.length ? changes : [el('div', { text: 'No change' })]),
    el('div', { class: 'price', text: formatMoney(price) }))

  if (worn) {
    card.append(el('strong', { class: 'buy-worn', text: 'Worn' }))
    return card
  }
  const shortfall = owned ? 0 : price - skier.money
  if (owned) card.append(el('span', { text: 'Owned · Free to wear' }))
  if (shortfall > 0) card.append(el('strong', { text: `Need ${formatMoney(shortfall)} more` }))
  const label = owned ? 'Wear' : 'Buy'
  const action = button(label, () => {
    const result = ctx.store.update(skier.id, s => owned ? equip(s, id) : buyEquipment(s, id))
    ctx.commit(result, owned ? `Now wearing ${name}.` : `Bought and equipped ${name}.`)
  }, { class: 'btn-primary', disabled: shortfall > 0, ariaLabel: `${label} ${name}` })
  action.dataset.focusKey = `equipment-${id}`
  card.append(action)
  return card
}

export function renderBuy(ctx: ScreenContext): HTMLElement {
  return el('section', { class: 'shop' },
    el('h2', { text: 'Buy equipment', attrs: { tabindex: '-1' } }),
    el('p', { class: 'price', text: `Available ${formatMoney(ctx.skier.money)}` }),
    el('p', { class: 'muted', text: 'Compare with your current gear. Purchases equip immediately.' }),
    ...EQUIPMENT_SLOTS.map(slot => el('section', {},
      el('h3', { text: title(slot) }),
      el('div', { class: 'grid buy-options' },
        ...EQUIPMENT.filter(item => item.slot === slot)
          .sort((a, b) => a.tier - b.tier)
          .map(item => itemCard(ctx, item))))))
}

import { ABILITIES, buyEquipment, equip, EQUIPMENT, EQUIPMENT_SLOTS, previewEquipment, type EquipmentItem, type EquipmentSlot } from '../skier'
import type { ScreenContext } from './context'
import { artImage, button, el, formatAbility, formatMoney } from './dom'
import { skierView } from './skier-view'
import './buy.css'

function title(word: string) {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

function itemCard(ctx: ScreenContext, item: EquipmentItem, preview: (item?: EquipmentItem) => void) {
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
  const tryOn = button('Try on', () => preview(item), { ariaLabel: 'Try on ' + name })
  card.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') preview(item) })
  card.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') preview() })
  card.addEventListener('focusin', () => preview(item))
  card.addEventListener('focusout', e => { if (!card.contains(e.relatedTarget as Node | null)) preview() })
  card.addEventListener('keydown', e => { if (e.key === 'Escape') preview() })
  const shortfall = owned ? 0 : price - skier.money
  if (owned) card.append(el('span', { text: 'Owned · Free to wear' }))
  if (shortfall > 0) card.append(el('strong', { text: `Need ${formatMoney(shortfall)} more` }))
  const label = owned ? 'Wear' : 'Buy'
  const action = button(label, () => {
    const result = ctx.store.update(skier.id, s => owned ? equip(s, id) : buyEquipment(s, id))
    ctx.commit(result, owned ? `Now wearing ${name}.` : `Bought and equipped ${name}.`, slot)
  }, { class: 'btn-primary', disabled: shortfall > 0, ariaLabel: `${label} ${name}` })
  action.dataset.focusKey = `equipment-${id}`
  card.append(el('div', { class: 'buy-actions' }, tryOn, action))
  return card
}

export function renderBuy(ctx: ScreenContext, changed?: EquipmentSlot): HTMLElement {
  const view = skierView(ctx, changed)
  const worn = changed && EQUIPMENT.find(item => item.id === ctx.skier.equipped[changed])
  const label = el('strong', { text: worn ? 'Wearing ' + worn.name : ctx.skier.name, attrs: { 'aria-live': 'polite' } })
  const reset = button('Show worn gear', () => preview())
  reset.hidden = !changed
  let trying: EquipmentItem | undefined
  function preview(item?: EquipmentItem) {
    if (item && trying === item) return
    trying = item
    label.textContent = item ? 'Trying on ' + item.name : ctx.skier.name
    reset.hidden = !item
    view.preview(item)
  }
  const display = el('div', { class: 'panel fitting' }, view.element,
    el('div', {}, label, reset))
  const catalog = el('div', { class: 'catalog' }, ...EQUIPMENT_SLOTS.map(slot =>
    el('section', {}, el('h3', { text: title(slot) }),
      el('div', { class: 'grid buy-options' },
        ...EQUIPMENT.filter(item => item.slot === slot)
          .sort((a, b) => a.tier - b.tier)
          .map(item => itemCard(ctx, item, preview))))))
  return el('section', { class: 'shop' },
    el('h2', { text: 'Buy equipment', attrs: { tabindex: '-1' } }),
    el('p', { class: 'price', text: `Available ${formatMoney(ctx.skier.money)}` }),
    el('p', { class: 'muted', text: 'Compare with your current gear. Purchases equip immediately.' }),
    el('div', { class: 'shop-layout' }, display, catalog))
}

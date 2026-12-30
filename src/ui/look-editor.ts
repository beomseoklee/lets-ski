import { changeLook, LOOK_OPTIONS, LOOK_PARTS, type Look, type LookPart } from '../skier'
import type { ScreenContext } from './context'
import { button, el } from './dom'
import { skierView } from './skier-view'
import './look.css'

const labels: Record<LookPart, string> = {
  skin: 'Skin tone', eyes: 'Eyes', eyeColor: 'Eye color', nose: 'Nose',
  mouth: 'Mouth', hair: 'Hair style', hairColor: 'Hair color',
}

export function lookEditor(ctx: Pick<ScreenContext, 'skier' | 'store'>, submit: string,
  save: (look: Look) => void, cancel: () => void) {
  let draft = ctx.skier.look
  const view = skierView(ctx, 'face')
  const helmet = el('input', { attrs: { type: 'checkbox' } })
  function show() {
    const description = LOOK_PARTS.map(part =>
      labels[part] + ' ' + LOOK_OPTIONS[part].find(option => option.id === draft[part])!.name)
    view.previewLook(draft, helmet.checked, [ctx.skier.name, helmet.checked ? 'With helmet' : 'Bare head', ...description].join(', '))
  }
  helmet.onchange = show
  show()
  const preview = el('div', { class: 'panel look-preview' }, view.element,
    el('label', {}, helmet, 'Show with helmet'))
  const options = el('div', { class: 'panel look-options' })
  for (const part of LOOK_PARTS) {
    const chips = el('div', { class: 'look-chips' })
    for (const option of LOOK_OPTIONS[part]) {
      const input = el('input', { attrs: { type: 'radio', name: part, value: option.id } })
      input.checked = draft[part] === option.id
      input.onchange = () => {
        draft = { ...draft, [part]: option.id }
        show()
      }
      const chip = el('label', {}, input)
      if ('color' in option) {
        const swatch = el('span')
        swatch.style.backgroundColor = '#' + option.color.toString(16).padStart(6, '0')
        chip.append(swatch)
      }
      chip.append(option.name)
      chips.append(chip)
    }
    options.append(el('fieldset', {}, el('legend', { text: labels[part] }), chips))
  }
  const confirm = el('button', { class: 'btn btn-primary', text: submit, attrs: { type: 'submit' } })
  options.append(el('div', { class: 'actions' }, confirm, button('Cancel', cancel, { class: 'look-cancel' })))
  const form = el('form', { class: 'look-editor' }, el('div', { class: 'look-layout' }, preview, options))
  form.onsubmit = event => {
    event.preventDefault()
    save(draft)
  }
  return form
}

export function renderLook(ctx: ScreenContext) {
  return el('section', {}, el('h2', { text: 'Edit look', attrs: { tabindex: '-1' } }),
    lookEditor(ctx, 'Save look', look => {
      ctx.commit(ctx.store.update(ctx.skier.id, skier => changeLook(skier, look)), 'Look saved.')
    }, () => ctx.go('home')))
}

import { lookEditor } from './look-editor'
import { MAX_NAME_LENGTH, newSkier, MAX_SKIERS, getLevel, type Result, type Skier } from '../skier'
import type { SkierStore } from './context'
import { artImage, button, el, formatMoney } from './dom'
import { exportSkiers, renderTransfer } from './transfer'

function action(key: string, label: string, run: () => void, style = '') {
  const control = button(label, run, { class: style })
  control.dataset.focusKey = key
  return control
}

function confirmation(key: string, label: string, question: string, run: () => void) {
  const box = el('div')
  const open = action(key, label, () => {
    const card = box.closest('.panel') ?? box
    const onKey = (event: Event) => {
      if ((event as KeyboardEvent).key === 'Escape') cancel()
    }
    const cancel = () => {
      card.removeEventListener('keydown', onKey)
      box.replaceChildren(open)
      open.focus()
    }
    const prompt = el('p', { text: question, attrs: { id: key + '-prompt' } })
    const keep = action(key + '-keep', 'Keep', cancel)
    const confirm = action(key + '-confirm', label, run, 'btn-danger')
    keep.setAttribute('aria-describedby', prompt.id)
    const group = el('div', {}, prompt, el('div', { class: 'actions' }, confirm, keep))
    card.addEventListener('keydown', onKey)
    box.replaceChildren(group)
    keep.focus()
  }, 'btn-danger')
  box.append(open)
  return box
}

export function renderSelect(store: SkierStore, play: (id: string) => void,
  refresh: () => void, report: (message: string, error?: boolean) => void) {
  const section = el('section', {}, el('h2', { text: 'Choose a skier', attrs: { tabindex: '-1' } }))
  function finish(result: Result<object>) {
    if (result.ok) refresh()
    else report(result.message)
  }
  const list = store.list()
  if (!list.ok) {
    const panel = el('div', { class: 'panel' }, el('p', { text: list.message }))
    if (list.code === 'corrupt-save' || list.code === 'newer-version') {
      panel.append(confirmation('reset', 'Start over',
        'Start over? A backup of the old save will be kept in this browser before all slots are cleared.',
        () => finish(store.resetCorruptSave())))
    } else panel.append(action('retry', 'Try again', refresh))
    section.append(panel)
    return section
  }

  const used = list.skiers.length + list.damaged.length
  const grid = el('div', { class: 'grid slots' })
  section.append(el('p', { class: 'muted', text: used === MAX_SKIERS
    ? 'All five slots are full.' : `${used} of ${MAX_SKIERS} slots used` }), grid)
  function exportButton(skier: Skier) {
    const control = action('export-' + skier.id, 'Export', () => exportSkiers(store.exportSkier(skier.id), report))
    control.setAttribute('aria-label', 'Export ' + skier.name)
    return control
  }
  let next = 0
  for (let i = 0; i < MAX_SKIERS; i++) {
    const key = 'slot-' + (i + 1)
    const card = el('article', { class: 'panel slot' },
      el('small', { text: 'Slot 0' + (i + 1) }))
    grid.append(card)
    const damaged = list.damaged.find(entry => entry.index === i)
    if (damaged) {
      card.append(el('h3', { text: damaged.name || 'Damaged skier' }),
        el('p', { text: damaged.reason }),
        confirmation(key, 'Remove', 'Remove this damaged entry? A backup copy is kept in this browser.',
          () => finish(store.removeDamaged(i))))
    } else if (i < used) {
      const skier = list.skiers[next++]!
      card.prepend(artImage('skiers/player.png', skier.name, 'slot-player', { width: 512, height: 768 }))
      card.append(el('h3', { text: skier.name }),
        el('p', { text: `Level ${getLevel(skier)} · ${skier.unlockedClass} · ${formatMoney(skier.money)}` }),
        el('div', { class: 'actions' },
          action('play-' + skier.id, 'Play', () => play(skier.id), 'btn-primary'),
          exportButton(skier),
          confirmation(key, 'Delete', `Delete ${skier.name}? This cannot be undone.`,
            () => finish(store.delete(skier.id)))))
    } else {
      const open = action('new-' + key, 'New skier', () => {
        const slots = [...section.childNodes]
        const cancel = () => {
          section.replaceChildren(...slots)
          open.focus()
        }
        const error = el('div', { class: 'error', attrs: { id: key + '-error', role: 'alert' } })
        const input = el('input', { attrs: { id: key, maxlength: String(MAX_NAME_LENGTH),
          'aria-describedby': error.id, autocomplete: 'off', placeholder: 'Up to 20 characters' } })
        const form = lookEditor({ store, skier: newSkier('', 'New skier', 0) }, 'Create', look => {
          const result = store.create(input.value, look)
          if (result.ok) play(result.skier.id)
          else {
            error.textContent = result.message
            input.setAttribute('aria-invalid', String(result.code === 'invalid-name'))
            input.focus()
          }
        }, cancel)
        form.prepend(el('div', { class: 'look-name' }, el('label', { text: 'Skier name', attrs: { for: key } }), input, error))
        section.replaceChildren(el('h2', { text: 'New skier' }), form)
        input.focus()
      }, 'btn-primary')
      card.append(open)
    }
  }
  section.append(renderTransfer(store, list.skiers.length > 0, message => {
    refresh()
    report(message, false)
  }, report))
  return section
}

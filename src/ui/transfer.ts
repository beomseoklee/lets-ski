import { fileTooLarge, getLevel, MAX_IMPORT_BYTES, type ImportPlan, type Skier } from '../skier'
import type { SkierStore } from './context'
import { button, el, formatMoney } from './dom'

type Report = (message: string, error?: boolean) => void
const skierCount = (n: number) => `${n} ${n === 1 ? 'skier' : 'skiers'}`
const summary = (skier: Skier) => `Level ${getLevel(skier)} · ${skier.unlockedClass.replace(/^./, c => c.toUpperCase())} · ${formatMoney(skier.money)}`

export function exportSkiers(result: ReturnType<SkierStore['exportAll']>, report: Report) {
  if (!result.ok) return report(result.message)
  const url = URL.createObjectURL(new Blob([result.text], { type: 'application/json' }))
  const link = el('a', { attrs: { href: url, download: result.filename } })
  document.body.append(link)
  link.click()
  link.remove()
  // Some browsers start reading the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  const left = result.skipped ? ` ${skierCount(result.skipped)} left out because of damage.` : ''
  report(`Exported ${skierCount(result.count)} to ${result.filename}.${left}`, false)
}

export function renderTransfer(store: SkierStore, canExport: boolean, done: (message: string) => void, report: Report) {
  const input = el('input', { attrs: { type: 'file', accept: '.json,application/json', 'aria-label': 'Skier file' } })
  input.hidden = true
  const choose = button('Import skiers', () => input.click())
  choose.dataset.focusKey = 'import'
  const exportAll = button('Export all skiers', () => exportSkiers(store.exportAll(), report), { disabled: !canExport })
  exportAll.dataset.focusKey = 'export-all'
  const result = el('div', { class: 'import-result' })
  const panel = el('section', { class: 'panel transfer', attrs: { 'aria-labelledby': 'transfer-title' } },
    el('h3', { text: 'Back up or move skiers', attrs: { id: 'transfer-title' } }),
    el('p', { class: 'muted', text: 'Export saves skiers to a file. Import adds them from a file, here or in another browser or computer.' }),
    el('div', { class: 'actions' }, exportAll, choose), input, result)

  function close() {
    result.replaceChildren()
    choose.focus()
  }
  function showError(message: string) {
    result.replaceChildren(el('p', { class: 'error', text: message, attrs: { role: 'alert' } }))
    choose.focus()
  }

  function showPlan(plan: ImportPlan) {
    const replacing = plan.items.filter(item => item.existing).length
    const heading = el('h4', { attrs: { tabindex: '-1' },
      text: plan.fits ? `Import ${skierCount(plan.items.length)}?` : 'Not enough free slots' })
    const list = el('ul')
    for (const { incoming, existing } of plan.items) {
      const row = el('li', {}, el('strong', { text: incoming.name }))
      if (existing) {
        row.append(el('p', { text: `In this browser: ${existing.name === incoming.name ? '' : existing.name + ' · '}${summary(existing)}` }),
          el('p', { text: `In the file: ${summary(incoming)}` }))
      } else row.append(el('p', { text: `New skier: ${summary(incoming)}` }))
      list.append(row)
    }
    const actions = el('div', { class: 'actions' })
    result.replaceChildren(heading, list)
    if (!plan.fits) {
      result.append(el('p', { class: 'error', text: `This file needs ${plan.needed} free ${plan.needed === 1 ? 'slot' : 'slots'}, but ${
        plan.free ? `only ${plan.free} ${plan.free === 1 ? 'is' : 'are'} free` : 'all five are full'}. Nothing was imported.` }))
    } else {
      if (replacing) result.append(el('p', { class: 'error',
        text: `Replacing overwrites ${replacing === 1 ? "this browser's version of that skier" : "this browser's versions of those skiers"}. This cannot be undone.` }))
      actions.append(button(replacing ? 'Replace and import' : 'Import', () => {
        const saved = store.importSkiers(plan, replacing > 0)
        if (saved.ok) done(`Imported ${saved.skiers.map(skier => skier.name).join(', ')}.`)
        else showError(saved.message)
      }, { class: replacing ? 'btn-danger' : 'btn-primary' }))
    }
    actions.append(button(plan.fits ? 'Cancel' : 'Close', close))
    result.append(actions)
    heading.focus()
  }
  result.addEventListener('keydown', event => { if (event.key === 'Escape') close() })

  let latest = 0
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    if (!file) return
    const request = ++latest
    result.replaceChildren()
    let text: string | undefined
    if (file.size <= MAX_IMPORT_BYTES) {
      try { text = await file.text() } catch { /* Reported below. */ }
    }
    // Another file was chosen, or the player left this screen, while reading.
    if (request !== latest || !panel.isConnected) return
    input.value = '' // Lets the same file be chosen again.
    if (file.size > MAX_IMPORT_BYTES) return showError(fileTooLarge().message)
    if (text === undefined) return showError('This file could not be read. Try choosing it again.')
    const preview = store.previewImport(text)
    if (preview.ok) showPlan(preview.plan)
    else showError(preview.message)
  })
  return panel
}

import type { ScreenContext } from './context'
import { el } from './dom'

// Race work replaces renderCompete.
export function renderCompete(_ctx: ScreenContext): HTMLElement {
  return el('section', {}, el('h2', { text: 'Compete', attrs: { tabindex: '-1' } }),
    el('p', { class: 'panel', text: 'Races are coming soon.' }))
}

import { SKIER_CLASSES, type SkierClass } from '../skier'
import { CLASSES, MISS_PENALTY } from '../race/config'
import { canEnter } from '../race/rewards'
import '../race/race.css'
import type { ScreenContext } from './context'
import { button, el, formatMoney } from './dom'
import { skierView } from './skier-view'

const descriptions: Record<SkierClass, string> = {
  beginner: 'Wide turns and plenty of room to recover.',
  intermediate: 'Steeper snow with more ice.',
  advanced: 'Tighter gates and more rocks.',
  expert: 'Fast bends with little room to drift.',
  master: 'The steepest descent and narrowest gates.',
  olympic: 'The steepest descent and narrowest gates.',
}

export function renderCompete(ctx: ScreenContext): HTMLElement {
  const cards = el('div', { class: 'grid race-cards' })
  const content = el('div', {}, el('p', { text: `The lowest total time wins. Each missed gate adds ${MISS_PENALTY} seconds.` }), cards)
  const heading = el('h2', { text: 'Compete', attrs: { tabindex: '-1' } })
  const titleRow = el('div', { class: 'race-heading' }, heading,
    skierView(ctx).element)
  const exit = () => ctx.go('compete')
  let unmount: (() => void) | undefined

  async function start(skierClass: SkierClass) {
    unmount?.()
    const host = el('div', {}, 'Loading course… ', button('Back', exit))
    content.replaceChildren(host)
    titleRow.replaceChildren(heading)
    heading.focus()
    try {
      const [{ mountRace }, { loadRaceArt }] = await Promise.all([import('../race/mount'), import('../race/art')])
      if (!host.isConnected) return
      const art = await loadRaceArt(skierClass)
      if (!host.isConnected) return art.dispose()
      unmount = mountRace(host, {
        art,
        skierId: ctx.skier.id, store: ctx.store, skierClass,
        onExit: home => ctx.go(home ? 'home' : 'compete'),
        onRaceAgain: () => start(skierClass),
      })
    } catch {
      if (host.isConnected) host.replaceChildren('Could not load the race. ', button('Back', exit))
    }
  }

  SKIER_CLASSES.forEach((level, i) => {
    const { length, slope, prizes } = CLASSES[level]
    const locked = !canEnter(ctx.skier, level)
    const title = level[0]!.toUpperCase() + level.slice(1)
    const awards = ['1st', '2nd', '3rd'].map((place, j) =>
      el('li', {}, place + ' ', el('strong', { text: formatMoney(prizes[j]!) })))
    cards.append(el('article', { class: 'panel' },
      el('div', {}, el('h3', { text: title }), el('strong', { text: length + ' m · ' + slope + '°' })),
      el('p', { text: descriptions[level] }), el('ul', { class: 'ranks' }, ...awards),
      el('p', { class: 'muted', text: locked ? 'Finish in the top 3 in ' + SKIER_CLASSES[i - 1] + ' to unlock.' : 'Ready to race' }),
      button(locked ? 'Locked' : 'Race ' + title, () => start(level), { disabled: locked, class: locked ? '' : 'btn-primary' })))
  })
  return el('section', {}, titleRow, content)
}

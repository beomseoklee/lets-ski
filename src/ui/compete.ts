import { SKIER_CLASSES, type SkierClass } from '../skier'
import { CLASSES, MISS_PENALTY } from '../race/config'
import { SLOPES, SLOPE_CONFIG, type Slope } from '../race/slopes'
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
  master: 'Fast, linked turns through very narrow gates.',
  olympic: 'The steepest descent and narrowest gates.',
}

let lastSlope: Slope | undefined

const title = (text: string) => text[0]!.toUpperCase() + text.slice(1)

function rating(label: string, value: number) {
  const dots = Array.from({ length: 5 }, (_, i) => el('i', { class: i < value ? 'filled' : '' }))
  return el('div', { class: 'slope-rating', attrs: { role: 'img', 'aria-label': label + ' ' + value + ' of 5' } },
    label, el('span', {}, ...dots))
}

export function renderCompete(ctx: ScreenContext): HTMLElement {
  const cards = el('div', { class: 'grid race-cards' })
  const content = el('div', {}, el('p', { text: `The lowest total time wins. Each missed gate adds ${MISS_PENALTY} seconds.` }), cards)
  const heading = el('h2', { text: 'Compete', attrs: { tabindex: '-1' } })
  const titleRow = el('div', { class: 'race-heading' }, heading,
    skierView(ctx).element)
  const exit = () => ctx.go('compete')
  let unmount: (() => void) | undefined

  function choose(level: SkierClass) {
    unmount?.()
    unmount = undefined
    heading.textContent = 'Choose a slope'
    titleRow.replaceChildren(heading)
    const tracks = el('div', { class: 'grid race-cards slope-cards' })
    for (const slope of SLOPES) {
      const c = SLOPE_CONFIG[slope]
      const card = el('article', { class: 'panel' },
        el('h3', { text: c.name }), el('p', { text: c.sentence }),
        el('div', { class: 'slope-ratings' }, rating('Steepness', c.steepness), rating('Bends', c.bends),
          rating('Obstacles', c.obstacles), rating('Ice', c.ice)),
        el('strong', { text: 'Counts more here: ' + title(c.helps) }),
        button('Race ' + c.name, () => start(level, slope), { class: 'btn-primary' }))
      if (lastSlope === slope) {
        card.setAttribute('aria-current', 'true')
        tracks.prepend(card)
      } else tracks.append(card)
    }
    content.replaceChildren(el('p', { text: title(level) + ' class. Speed helps on every slope, and each slope rewards something else too.' }), tracks, button('Back', exit))
    heading.focus()
  }

  async function start(skierClass: SkierClass, slope: Slope) {
    lastSlope = slope
    heading.textContent = title(skierClass)
    unmount?.()
    const host = el('div', {}, 'Loading course… ', button('Back', () => choose(skierClass)))
    content.replaceChildren(host)
    titleRow.replaceChildren(heading)
    heading.focus()
    try {
      const [{ mountRace }, { loadRaceArt }] = await Promise.all([import('../race/mount'), import('../race/art')])
      if (!host.isConnected) return
      const art = await loadRaceArt(skierClass)
      if (!host.isConnected) return art.dispose()
      unmount = mountRace(host, {
        art, slope,
        skierId: ctx.skier.id, store: ctx.store, skierClass,
        onExit: home => home ? ctx.go('home') : choose(skierClass),
        onRaceAgain: () => start(skierClass, slope),
      })
    } catch {
      if (host.isConnected) host.replaceChildren('Could not load the race. ', button('Back', () => choose(skierClass)))
    }
  }

  SKIER_CLASSES.forEach((level, i) => {
    const { length, slope, prizes } = CLASSES[level]
    const locked = !canEnter(ctx.skier, level)
    const name = title(level)
    const awards = ['1st', '2nd', '3rd'].map((place, j) =>
      el('li', {}, place + ' ', el('strong', { text: formatMoney(prizes[j]!) })))
    cards.append(el('article', { class: 'panel' },
      el('div', {}, el('h3', { text: name }), el('strong', { text: length + ' m · ' + slope + '°' })),
      el('p', { text: descriptions[level] }), el('ul', { class: 'ranks' }, ...awards),
      el('p', { class: 'muted', text: locked ? 'Finish in the top 3 in ' + SKIER_CLASSES[i - 1] + ' to unlock.' : 'Ready to race' }),
      button(locked ? 'Locked' : 'Race ' + name, () => choose(level), { disabled: locked, class: locked ? '' : 'btn-primary' })))
  })
  return el('section', {}, titleRow, content)
}

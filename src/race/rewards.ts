import { SKIER_CLASSES, type Skier, type SkierClass } from '../skier'
import { CLASSES, PODIUM } from './config'

export function prizeFor(level: SkierClass, place: number) {
  return CLASSES[level].prizes[place - 1] ?? 0
}
export function xpFor(level: SkierClass, place: number) {
  return CLASSES[level].xp[place - 1] ?? 0
}
export function canEnter(skier: Pick<Skier, 'unlockedClass'>, level: SkierClass) {
  return SKIER_CLASSES.indexOf(level) <= SKIER_CLASSES.indexOf(skier.unlockedClass)
}
export function promotion(unlocked: SkierClass, level: SkierClass, place: number, dnf: boolean) {
  if (dnf || level !== unlocked || place < 1 || place > PODIUM) return
  return SKIER_CLASSES[SKIER_CLASSES.indexOf(level) + 1]
}

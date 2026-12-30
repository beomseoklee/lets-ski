import type { EquipmentSlot, Skier, SkierResult, createSkierStore } from '../skier'

export type Screen = 'select' | 'home' | 'train' | 'buy' | 'compete' | 'look'
export type SkierStore = ReturnType<typeof createSkierStore>

export interface ScreenContext {
  skier: Skier
  store: SkierStore
  go(screen: Screen): void
  commit(result: SkierResult, successMessage: string, slot?: EquipmentSlot): boolean
}

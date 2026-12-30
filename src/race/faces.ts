import { LOOK_OPTIONS, LOOK_PARTS, type Look } from '../skier/look'
import { OPPONENTS } from './config'
import { createRng } from './rng'

export function rivalFaces(seed: number): Look[] {
  const random = createRng(seed)
  const faces: Look[] = []
  while (faces.length < OPPONENTS) {
    const face = Object.fromEntries(LOOK_PARTS.map(key => {
      const choices = LOOK_OPTIONS[key].filter(v => faces.length !== 1 || v.id !== faces[0]![key])
      return [key, choices[Math.floor(random() * choices.length)]!.id]
    })) as Look
    // Goggles hide the eyes, and a helmet can cover the entire haircut.
    if (faces.every(v => v.skin !== face.skin || v.mouth !== face.mouth || v.nose !== face.nose)) faces.push(face)
  }
  return faces
}

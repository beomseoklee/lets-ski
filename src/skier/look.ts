/** Appearance only. Never rename these ids: saves and exported files depend on them. */
export const LOOK_OPTIONS = {
  skin: [
    { id: 'skin-1', name: 'Lightest', color: 0xffdfca },
    { id: 'skin-2', name: 'Light', color: 0xf6c3a0 },
    { id: 'skin-3', name: 'Tan', color: 0xe3a077 },
    { id: 'skin-4', name: 'Medium', color: 0xb97850 },
    { id: 'skin-5', name: 'Deep', color: 0x87502f },
    { id: 'skin-6', name: 'Deepest', color: 0x54301f },
  ],
  eyes: [
    { id: 'eyes-round', name: 'Round' },
    { id: 'eyes-oval', name: 'Oval' },
    { id: 'eyes-wide', name: 'Wide' },
    { id: 'eyes-relaxed', name: 'Relaxed' },
    { id: 'eyes-lashes', name: 'Long lashes' },
  ],
  eyeColor: [
    { id: 'eye-dark', name: 'Dark brown', color: 0x2e1c14 },
    { id: 'eye-brown', name: 'Brown', color: 0x6f4326 },
    { id: 'eye-hazel', name: 'Hazel', color: 0x94783a },
    { id: 'eye-green', name: 'Green', color: 0x3d8457 },
    { id: 'eye-blue', name: 'Blue', color: 0x2f7ed0 },
    { id: 'eye-gray', name: 'Gray', color: 0x74879a },
  ],
  nose: [
    { id: 'nose-small', name: 'Small' },
    { id: 'nose-straight', name: 'Straight' },
    { id: 'nose-round', name: 'Round' },
    { id: 'nose-wide', name: 'Wide' },
    { id: 'nose-long', name: 'Long' },
  ],
  mouth: [
    { id: 'mouth-smile', name: 'Smile' },
    { id: 'mouth-grin', name: 'Big grin' },
    { id: 'mouth-straight', name: 'Calm' },
    { id: 'mouth-small', name: 'Small' },
    { id: 'mouth-full', name: 'Full lips' },
  ],
  hair: [
    { id: 'hair-none', name: 'None' },
    { id: 'hair-short', name: 'Short' },
    { id: 'hair-curly', name: 'Curly' },
    { id: 'hair-bob', name: 'Bob' },
    { id: 'hair-long', name: 'Long' },
    { id: 'hair-ponytail', name: 'Ponytail' },
  ],
  hairColor: [
    { id: 'hair-black', name: 'Black', color: 0x1c1a1f },
    { id: 'hair-brown', name: 'Brown', color: 0x5a3520 },
    { id: 'hair-red', name: 'Red', color: 0xb2492a },
    { id: 'hair-blond', name: 'Blond', color: 0xe2b65f },
    { id: 'hair-gray', name: 'Gray', color: 0xa9adb5 },
    { id: 'hair-blue', name: 'Blue', color: 0x2f78d8 },
  ],
} as const

export type LookPart = keyof typeof LOOK_OPTIONS
export type Look = { [K in LookPart]: typeof LOOK_OPTIONS[K][number]['id'] }
export const LOOK_PARTS = Object.keys(LOOK_OPTIONS) as LookPart[]
export const DEFAULT_LOOK: Look = {
  skin: 'skin-3', eyes: 'eyes-round', eyeColor: 'eye-brown', nose: 'nose-straight',
  mouth: 'mouth-smile', hair: 'hair-short', hairColor: 'hair-brown',
}

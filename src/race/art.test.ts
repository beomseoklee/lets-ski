import * as T from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { loadRaceArt } from './art'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function mockImages() {
  const images = new Map<string, { texture: T.Texture, succeed: () => void, fail: () => void }>()
  vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((url, onLoad, _, onError) => {
    const texture = new T.Texture<HTMLImageElement>()
    vi.spyOn(texture, 'dispose')
    images.set(url, { texture, succeed: () => onLoad?.(texture), fail: () => onError?.(new Error()) })
    return texture
  })
  return images
}

it('loads the class backdrop, tiles and cutouts under BASE_URL and releases each once', async () => {
  vi.stubEnv('BASE_URL', '/ski/')
  const images = mockImages()
  const pending = loadRaceArt('expert')
  const paths = {
    snow: 'race/snow.jpg', ice: 'race/ice.jpg', backdrop: 'race/backdrop-expert.jpg',
    pine: 'obstacles/pine.png', rock: 'obstacles/rock.png',
  } as const
  expect([...images.keys()].sort()).toEqual(Object.values(paths).map(path => '/ski/art/' + path).sort())
  for (const image of images.values()) image.succeed()
  const art = await pending
  for (const key of Object.keys(paths) as (keyof typeof paths)[]) {
    const texture = images.get('/ski/art/' + paths[key])!.texture
    expect(art.textures[key]).toBe(texture)
    expect(texture.colorSpace).toBe(T.SRGBColorSpace)
    const tile = key === 'snow' || key === 'ice'
    expect(texture.wrapS).toBe(tile || key === 'backdrop' ? T.MirroredRepeatWrapping : T.ClampToEdgeWrapping)
    expect(texture.wrapT).toBe(tile ? T.MirroredRepeatWrapping : T.ClampToEdgeWrapping)
    expect(texture.dispose).not.toHaveBeenCalled()
  }
  art.dispose()
  art.dispose()
  for (const { texture } of images.values()) expect(texture.dispose).toHaveBeenCalledOnce()
})

it('falls back only for the failed image', async () => {
  const images = mockImages()
  const pending = loadRaceArt('advanced')
  for (const [url, image] of images) {
    if (url.endsWith('/pine.png')) image.fail()
    else image.succeed()
  }
  const { textures, dispose } = await pending
  expect(textures.pine).toBeNull()
  expect(Object.values(textures).filter(Boolean)).toHaveLength(4)
  dispose()
})

it('times out a stuck image and releases its texture when it arrives late', async () => {
  vi.useFakeTimers()
  const images = mockImages()
  const pending = loadRaceArt('master')
  const stuck = images.get(import.meta.env.BASE_URL + 'art/obstacles/rock.png')!
  for (const image of images.values()) if (image !== stuck) image.succeed()
  vi.runAllTimers()
  const art = await pending
  expect(art.textures.rock).toBeNull()
  art.dispose()
  stuck.succeed()
  expect(stuck.texture.dispose).toHaveBeenCalledOnce()
})

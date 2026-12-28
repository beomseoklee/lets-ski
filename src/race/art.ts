import * as T from 'three'
import type { SkierClass } from '../skier'

const LOAD_TIMEOUT = 4000 // GUESS milliseconds before starting with fallback shapes

function load(loader: T.TextureLoader, path: string): Promise<T.Texture | null> {
  return new Promise(resolve => {
    let done = false
    function finish(texture: T.Texture | null) {
      if (done) {
        texture?.dispose()
        return
      }
      done = true
      clearTimeout(timer)
      if (texture) {
        texture.colorSpace = T.SRGBColorSpace
        texture.generateMipmaps = true
        texture.minFilter = T.LinearMipmapLinearFilter
        texture.anisotropy = 4
        if (path.startsWith('race/')) {
          texture.wrapS = T.MirroredRepeatWrapping
          if (!path.includes('backdrop')) texture.wrapT = T.MirroredRepeatWrapping
        }
      }
      resolve(texture)
    }
    const fail = () => finish(null)
    const timer = setTimeout(fail, LOAD_TIMEOUT)
    try {
      loader.load(`${import.meta.env.BASE_URL}art/${path}`, finish, undefined, fail)
    } catch {
      fail()
    }
  })
}

export async function loadRaceArt(skierClass: SkierClass) {
  const loader = new T.TextureLoader()
  const [snow, ice, backdrop, pine, rock] = await Promise.all([
    load(loader, 'race/snow.jpg'),
    load(loader, 'race/ice.jpg'),
    load(loader, `race/backdrop-${skierClass}.jpg`),
    load(loader, 'obstacles/pine.png'),
    load(loader, 'obstacles/rock.png'),
  ])
  const textures = { snow, ice, backdrop, pine, rock }
  const owned = new Set(Object.values(textures))
  return {
    textures,
    dispose() {
      for (const texture of owned) texture?.dispose()
      owned.clear()
    },
  }
}

export type RaceArt = Awaited<ReturnType<typeof loadRaceArt>>
export type RaceTextures = RaceArt['textures']

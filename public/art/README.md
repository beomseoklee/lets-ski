# Art

Every image here was generated with Codex image generation in the low poly style of
`docs/art-samples/a-low-poly.png`. Afterwards they were only cropped, resized, converted and had
their transparent edges cleaned. `docs/art-samples/contact-sheet.jpg` shows the whole set.

| File | Use | Size in px | Transparent |
| --- | --- | --- | --- |
| `title.jpg` | Title screen, calm sky at upper left and center for the title | 1600x900 | no |
| `skiers/player.png` | Fallback when the 3D skier is unavailable | 512x768 | yes |
| `skiers/rival-<class>.png` | Computer rival for `beginner`, `intermediate`, `advanced`, `expert`, `master`, `olympic` | 512x768 | yes |
| `equipment/<id>.png` | Shop and worn gear, `skis`, `boots`, `poles`, `suit`, `helmet`, each `-1` to `-4` | 512x512 | yes |
| `training/<id>.jpg` | Training cards, `speed`, `turning`, `balance`, `stamina`, each `-1` to `-3`, and `camp-4` | 768x512 | no |
| `training/strength-1.jpg` | Strength practice, squats in the snow by a cabin | 768x512 | no |
| `training/strength-2.jpg` | Strength coaching, barbell in a small mountain gym | 768x512 | no |
| `training/strength-3.jpg` | Strength workshop, pushing a weighted sled at a training center | 768x512 | no |
| `race/snow.jpg` | Repeating piste texture | 1024x1024 | no |
| `race/ice.jpg` | Repeating ice patch texture | 1024x1024 | no |
| `race/rock.jpg` | Repeating rock texture | 1024x1024 | no |
| `race/backdrop-<class>.jpg` | Sky and mountains for each class, the same six as the rivals | 2048x683 | no |
| `obstacles/pine.png` | Pine tree billboard | 512x768 | yes |
| `obstacles/rock.png` | Rock billboard | 512x512 | yes |
| `obstacles/gate-red.png`, `obstacles/gate-blue.png` | Slalom gate billboards | 512x768 | yes |

## Notes

- Skiers and obstacles stand 12 px above the bottom edge of the image.
- The textures repeat in both directions with very small kinks at the joins. The backdrops repeat
  horizontally with small mismatches in the mountains. Use `MirroredRepeatWrapping` if a join shows.
- Set `colorSpace = SRGBColorSpace` on these textures in Three.js.
- Each gate image is a complete gate of two poles and a panel. The race scene currently places one
  pole and flag on each side of a gate, so use one image per side.

## Guesses

- One rival per class. The race code gives rivals names but no fixed look.
- Backdrop weather: beginner clear day, intermediate morning clouds, advanced sunset, expert
  overcast snow, master dusk with aurora, olympic golden hour over the highest peaks.
- Tier colors: starter grey and faded blue, sport blue and white, pro red and navy, elite black and gold.
- The scenes shown for each training.
- The class id `olympic` and the white, platinum and sapphire rival, made before the class existed in the code.
- The strength ids and scenes, made before strength existed in the code. They follow the other abilities.

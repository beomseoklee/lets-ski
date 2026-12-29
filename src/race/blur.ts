import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { SkierClass } from '../skier'
import { BLUR as b, CLASSES, OPPONENTS } from './config'
import type { Race } from './types'

export function blurStrength(speed: number, level: SkierClass) {
  const reference = CLASSES[level].speed
  return b.strength * T.MathUtils.smoothstep(speed, b.start * reference, b.full * reference)
}

const BOXES = OPPONENTS + 2

const fragmentShader = `
  varying vec2 point;
  uniform sampler2D source;
  uniform vec2 focus;
  uniform vec2 aim;
  uniform float aspect;
  uniform float strength;
  uniform vec4 body;
  uniform vec4 boxes[${BOXES}];
  uniform int count;

  // Distance outside a box, in half-heights.
  float outside(vec4 box) {
    return length(max(max(box.xy - point, point - box.zw), 0.0) * vec2(aspect, 1.0));
  }

  void main() {
    vec2 uv = point * 0.5 + 0.5;
    vec4 color = texture2D(source, uv);
    float amount = strength * smoothstep(${b.body}, ${b.body + b.ring}, outside(body));
    if (amount > 0.0) {
      vec2 ray = point - focus;
      vec2 shape = vec2(aspect, 1.0);
      vec2 from = ray * shape, path = (aim - focus) * shape;
      float along = clamp(dot(from, path) / max(dot(path, path), 1e-4), 0.0, 1.0);
      float side = length(from - path * along);
      amount *= mix(${b.pathKeep}, 1.0, smoothstep(${b.path}, ${b.path + b.pathFade}, side));
      for (int i = 0; i < count; ++i) amount *= smoothstep(0.0, ${b.feather}, outside(boxes[i]));
      // Static interleaved gradient noise offsets the taps by less than half a step.
      float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      float reach = length(from);
      vec2 stride = ray * ((min(reach, ${b.reach}) + ${b.near}) / max(reach, 0.05)) * (0.5 * amount / 11.0);
      for (int i = 1; i < 12; ++i)
        color += texture2D(source, uv - stride * (float(i) + jitter));
      color /= 12.0;
    }
    gl_FragColor = color;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

interface Model { root: T.Object3D, bounds: T.Box3 }

export function createBlur(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
  const canvas = renderer.domElement
  const renderScene = () => renderer.render(scene, camera)
  const aim = new T.Vector3()
  const flagBox = new T.Box3()
  const focus = new T.Vector2(), path = new T.Vector2()
  const body = new T.Vector4()
  const boxes = Array.from({ length: BOXES }, () => new T.Vector4())
  const uniforms = {
    source: { value: null as T.Texture | null }, focus: { value: focus },
    aim: { value: path }, aspect: { value: 1 }, body: { value: body },
    strength: { value: 0 }, boxes: { value: boxes }, count: { value: 0 },
  }
  let target: T.WebGLRenderTarget | undefined
  let quad: FullScreenQuad | undefined
  let failed = false

  function disable() {
    failed = true
    target?.dispose()
    quad?.material.dispose()
    quad?.dispose()
    target = undefined
    quad = undefined
    uniforms.source.value = null
  }
  canvas.addEventListener('webglcontextlost', disable)
  // The animation loop won't repaint a paused race after Three restores the context.
  canvas.addEventListener('webglcontextrestored', renderScene)
  function dispose() {
    canvas.removeEventListener('webglcontextlost', disable)
    canvas.removeEventListener('webglcontextrestored', renderScene)
    disable()
  }

  function protect({ min, max }: T.Box3, padding: number, box = boxes[uniforms.count.value++]!) {
    box.set(min.x - padding, min.y - padding, max.x + padding, max.y + padding)
  }

  function project(race: Race, models: Model[], projection: T.Matrix4, dt: number) {
    const { vx, vy, vs, nextGate } = race.racers[0]!.state
    const { root, bounds } = models[0]!
    const player = root.position
    // The streaks spread from the skier's body, wherever it is on screen.
    focus.set((bounds.min.x + bounds.max.x) / 2, (bounds.min.y + bounds.max.y) / 2)
    const padding = (box: T.Box3) => (box.max.y - box.min.y) * b.margin
    protect(bounds, padding(bounds), body)
    aim.set(vx, vy, -vs).setLength(b.look).add(player).applyMatrix4(projection).clampScalar(-1, 1)
    path.x = T.MathUtils.damp(path.x, aim.x, b.response, dt)
    path.y = T.MathUtils.damp(path.y, aim.y, b.response, dt)

    uniforms.count.value = 0
    for (const { root, bounds } of models.slice(1)) {
      if (!root.visible || player.z - root.position.z > b.look || root.position.z > player.z + b.behind) continue
      // Overlap bounds cover the torso. Leave room for ski tips and poles too.
      protect(bounds, padding(bounds))
    }
    const gate = race.course.gates[nextGate]
    if (!gate) return
    for (const side of [-1, 1]) {
      const x = gate.x + side * gate.width / 2, y = race.course.height(gate.s, x)
      flagBox.min.set(x - b.flag, y, -gate.s)
      flagBox.max.set(x + b.flag, y + b.arrow, -gate.s)
      protect(flagBox.applyMatrix4(projection), 0)
    }
  }

  function pass() {
    const { width, height } = canvas
    const resize = !target || target.width !== width || target.height !== height
    target ??= new T.WebGLRenderTarget(width, height, {
      colorSpace: T.SRGBColorSpace, samples: 4, resolveDepthBuffer: false,
      storeMultisampledColorBuffer: false, storeMultisampledDepthBuffer: false,
    })
    target.setSize(width, height)
    uniforms.aspect.value = width / Math.max(1, height)
    uniforms.source.value = target.texture
    quad ??= new FullScreenQuad(new T.ShaderMaterial({
      uniforms, depthTest: false, depthWrite: false, fragmentShader,
      vertexShader: `
        varying vec2 point;
        void main() {
          point = position.xy;
          gl_Position = vec4(position, 1.0);
        }
      `,
    }))

    try {
      renderer.setRenderTarget(target)
      if (resize) {
        const gl = renderer.getContext()
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('Incomplete blur target')
      }
      renderScene()
    } finally {
      renderer.setRenderTarget(null)
    }
    quad.render(renderer)
  }

  // Three reports shader link failures through a callback, without throwing.
  function fail() { failed = true }
  function renderBlur() {
    const previous = renderer.debug.onShaderError
    renderer.debug.onShaderError = fail
    try {
      pass()
    } finally {
      renderer.debug.onShaderError = previous
    }
  }

  function draw(race: Race, models: Model[], projection: T.Matrix4, dt: number, disabled: boolean) {
    const state = race.racers[0]!.state
    const strength = uniforms.strength
    if (failed || disabled || race.phase !== 'racing' || state.s <= 0 || state.finishTime !== null || state.dnf) {
      strength.value = 0
    } else {
      const stopping = state.fall || state.lastInput.brake
      const goal = stopping ? 0 : blurStrength(state.speed, race.course.skierClass)
      const step = b.strength * dt / (stopping ? b.stop : b.fade)
      strength.value += T.MathUtils.clamp(goal - strength.value, -step, step)
    }
    if (strength.value > 0) {
      try {
        project(race, models, projection, dt)
        renderBlur()
      } catch {
        failed = true
      }
      if (!failed) return
      disable()
    }
    renderScene()
  }

  return { draw, dispose }
}

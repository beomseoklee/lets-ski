import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { SkierClass } from '../skier'
import { BLUR as b, CLASSES } from './config'
import type { Race } from './types'

export function blurStrength(speed: number, level: SkierClass) {
  const reference = CLASSES[level].speed
  return b.strength * T.MathUtils.smoothstep(speed, b.start * reference, b.full * reference)
}

const fragmentShader = `
  varying vec2 point;
  uniform sampler2D source;
  uniform vec2 focus;
  uniform vec2 aim;
  uniform float aspect;
  uniform float strength;

  float keep(float a) {
    return smoothstep(0.5, 1.0, a);
  }

  void main() {
    vec2 uv = point * 0.5 + 0.5;
    vec4 sharp = texture2D(source, uv);
    float own = keep(sharp.a);
    vec3 color = sharp.rgb;
    if (own > 0.0) {
      vec2 ray = point - focus;
      vec2 shape = vec2(aspect, 1.0);
      vec2 from = ray * shape, path = (aim - focus) * shape;
      float along = clamp(dot(from, path) / max(dot(path, path), 1e-4), 0.0, 1.0);
      float side = length(from - path * along);
      float amount = strength * mix(${b.pathKeep}, 1.0, smoothstep(${b.path}, ${b.path + b.pathFade}, side));
      // The valley and sky are too far away to streak. Trees beside the course still do.
      float beside = smoothstep(0.35, 0.85, abs(point.x - aim.x));
      float valley = smoothstep(aim.y - 0.05, aim.y + 0.2, point.y) * (1.0 - beside);
      float above = smoothstep(${b.sky}, ${b.sky} + 0.12, point.y);
      amount *= mix(1.0, ${b.farKeep}, max(valley, above));
      // Static interleaved gradient noise offsets the taps by less than half a step.
      float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      float reach = length(from);
      vec2 stride = ray * ((min(reach, ${b.reach}) + ${b.near}) / max(reach, 0.05)) * (0.5 * amount / 11.0);
      vec3 sum = sharp.rgb * own;
      float weight = own;
      for (int i = 1; i < 12; ++i) {
        vec4 tap = texture2D(source, uv - stride * (float(i) + jitter));
        float w = keep(tap.a);
        sum += tap.rgb * w;
        weight += w;
      }
      if (weight > 1e-4) color = mix(sharp.rgb, sum / weight, own);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

interface Model { root: T.Object3D, bounds: T.Box3 }

/** Everything blurs except what `body` covers, so only one skier may use that material. */
export function createBlur(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera, body: T.Material) {
  // Blend colours as usual. In the blur target the body also clears alpha, which masks exactly
  // its visible pixels. On the canvas alpha must stay 1, or the page would show through.
  body.setValues({
    blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.SrcAlphaFactor,
    blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
  })
  const canvas = renderer.domElement
  const renderScene = () => renderer.render(scene, camera)
  const aim = new T.Vector3()
  const focus = new T.Vector2(), path = new T.Vector2()
  const uniforms = {
    source: { value: null as T.Texture | null }, focus: { value: focus },
    aim: { value: path }, aspect: { value: 1 },
    strength: { value: 0 },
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

  function project(race: Race, model: Model, projection: T.Matrix4, dt: number) {
    const { vx, vy, vs } = race.racers[0]!.state
    const { root, bounds } = model
    const player = root.position
    // The streaks spread from the skier's body, wherever it is on screen.
    focus.set((bounds.min.x + bounds.max.x) / 2, (bounds.min.y + bounds.max.y) / 2)
    aim.set(vx, vy, -vs).setLength(b.look).add(player).applyMatrix4(projection).clampScalar(-1, 1)
    path.x = T.MathUtils.damp(path.x, aim.x, b.response, dt)
    path.y = T.MathUtils.damp(path.y, aim.y, b.response, dt)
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
      body.blendDstAlpha = T.ZeroFactor
      renderScene()
    } finally {
      body.blendDstAlpha = T.OneFactor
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

  function draw(race: Race, model: Model, projection: T.Matrix4, dt: number, disabled: boolean) {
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
        project(race, model, projection, dt)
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

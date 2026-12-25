/**
 * A decoded picture put on a canvas (TERM-183). By WebGL where there is one: the picture is the
 * canvas's texture and is drawn by one triangle, which costs the graphics process a quarter of what
 * a 2D canvas's own drawing does; by a 2D canvas elsewhere. A drawing context is dear and is let go
 * of late: a closed screen's canvas is kept, emptied, for the next one (`spare`), so opening and
 * closing screens makes no new ones. A context the browser takes away is said (`lost`).
 */
export interface Painter {
  readonly canvas: HTMLCanvasElement
  readonly paint: (frame: VideoFrame) => void
  readonly end: () => void
}

/** A canvas and what paints on it, for as long as the page has it. */
interface Easel {
  readonly canvas: HTMLCanvasElement
  readonly paint: (frame: VideoFrame) => void
  readonly empty: () => void
  readonly drop: () => void
  /** Told when what was drawn is gone. */
  lost: () => void
}

/** The canvas of the last screen closed. */
let spare: Easel | null = null

const VERTEX = `attribute vec2 at;
varying vec2 on;
void main() {
  on = vec2(at.x * 0.5 + 0.5, 0.5 - at.y * 0.5);
  gl_Position = vec4(at, 0.0, 1.0);
}`
const FRAGMENT = `precision mediump float;
varying vec2 on;
uniform sampler2D picture;
void main() {
  gl_FragColor = texture2D(picture, on);
}`
/** One triangle that covers the canvas and more. */
const COVER = new Float32Array([-1, -1, 3, -1, -1, 3])

/** The canvas made the picture's size; only as it changes, since setting it clears the canvas. */
function sized(canvas: HTMLCanvasElement, frame: VideoFrame): boolean {
  const { displayWidth, displayHeight } = frame
  if (canvas.width === displayWidth && canvas.height === displayHeight) return false
  canvas.width = displayWidth
  canvas.height = displayHeight
  return true
}

function shader(gl: WebGLRenderingContext, kind: number, source: string): WebGLShader {
  const made = gl.createShader(kind)
  if (made === null) throw new Error('no shader')
  gl.shaderSource(made, source)
  gl.compileShader(made)
  return made
}

/** The program that draws the one texture over the whole canvas, in use from here on. */
function ready(gl: WebGLRenderingContext): void {
  const program = gl.createProgram()
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, COVER, gl.STATIC_DRAW)
  const at = gl.getAttribLocation(program, 'at')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
}

const nothing = (): void => undefined

function byGl(canvas: HTMLCanvasElement, gl: WebGLRenderingContext): Easel {
  ready(gl)
  const easel: Easel = {
    canvas,
    lost: nothing,
    paint: (frame) => {
      if (sized(canvas, frame)) gl.viewport(0, 0, canvas.width, canvas.height)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, frame)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    empty: () => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, null)
      canvas.width = 1
      canvas.height = 1
    },
    drop: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  }
  // Held back, the browser gives the context again; its program and texture are then made anew.
  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => {
    ready(gl)
    easel.lost()
  })
  return easel
}

function flat(canvas: HTMLCanvasElement): Easel {
  const context = canvas.getContext('2d', { alpha: false })
  if (context === null) throw new Error('no canvas to draw on')
  return {
    canvas,
    lost: nothing,
    paint: (frame) => {
      sized(canvas, frame)
      context.drawImage(frame, 0, 0)
    },
    empty: () => {
      canvas.width = 0
      canvas.height = 0
    },
    drop: nothing,
  }
}

function newEasel(): Easel {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false })
  return gl === null ? flat(canvas) : byGl(canvas, gl)
}

/** A canvas and what draws on it; `lost` runs when what it had drawn is gone. */
export function painter(lost: () => void): Painter {
  const easel = spare ?? newEasel()
  spare = null
  easel.lost = lost
  return {
    canvas: easel.canvas,
    paint: easel.paint,
    end: () => {
      easel.lost = nothing
      easel.canvas.remove()
      easel.empty()
      if (spare === null) spare = easel
      else easel.drop()
    },
  }
}

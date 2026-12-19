// A dot is attached to a point on the sphere, so the spacing and silhouette
// foreshorten naturally. land.png is a local Natural Earth mask (see land.txt).
const vertex = `
attribute vec3 aPoint;
attribute vec2 aInk;
uniform vec2 uMeridian;
uniform float uScale;
varying vec3 ink;
varying vec2 screen;
varying float alpha;

void main() {
  float x = dot(aPoint.xz, vec2(uMeridian.x, -uMeridian.y));
  float forward = dot(aPoint.xz, uMeridian.yx);
  float y = aPoint.y * .990268 - forward * .139173;
  float z = forward * .990268 + aPoint.y * .139173;
  gl_Position = vec4(x, y, z < 0.0 ? 2. : 0., 1.);
  screen = vec2(x,-y);

  float sun = smoothstep(.00, .94, x + .3 * y + .12 * sin(8. * x + 4. * y));
  float bright = clamp(.28 + y * .68 + x * .24 + .22 * sin(y * 14. - x * 9.) + .26 * aInk.y, 0., 1.);
  vec3 cool = mix(vec3(.04, .12, .52), vec3(.19,.32,.97), smoothstep(.0,.84,bright));
  cool = mix(cool, vec3(.02,.72,.93), smoothstep(.68,1.,bright));
  vec3 warm = mix(vec3(.45,.16,.76),vec3(1.,.28,.18),smoothstep(.15,.76,bright));
  warm = mix(warm,vec3(1.,.66,.17),smoothstep(.64,.99,bright));
  vec3 land = mix(cool, warm, sun);
  ink = (aInk.x > .5 ? land : mix(vec3(.20,.4,.97),vec3(.9,.45,.26),sun)) * (.86 + .24 * aInk.y);
  alpha = (aInk.x > .5 ? .97 : aInk.x) * smoothstep(.0,.23,z);
  gl_PointSize = (aInk.x > .5 ? .74 + .29 * aInk.y : .48) * uScale;
}`

const fragment = `
precision mediump float;
varying vec3 ink;
varying vec2 screen;
varying float alpha;
void main() {
  vec2 p = (gl_PointCoord - .5) * 2.;
  float radius = max(.29, 1. - dot(screen,screen) * .86);
  float r = length(vec3(p,dot(p,screen) / radius));
  gl_FragColor = vec4(ink, alpha * (1. - smoothstep(.79,1.,r)));
}`

function coordinates(mask: HTMLImageElement) {
  const image = document.createElement("canvas")
  const w = image.width = mask.naturalWidth
  const h = image.height = mask.naturalHeight
  const ctx = image.getContext("2d")!
  ctx.drawImage(mask, 0, 0)
  const source = ctx.getImageData(0, 0, w, h).data
  const dots = []
  const step = Math.PI / 360
  for (let i = 1; i < 360; i++) {
    const latitude = Math.PI / 2 - i * step
    const parallel = Math.cos(latitude)
    const count = Math.round(720 * parallel)
    for (let j = 0; j < count; j++) {
      const u = (j + .5 * (i % 2)) / count
      const longitude = (u - .5) * Math.PI * 2
      const land = source[(Math.floor(i / 360 * h) * w + Math.floor(u * w)) * 4] > 127
      const grid = i % 30 === 0 || Math.abs(u * 24 - Math.round(u * 24)) < 12 / count
      const noise = Math.sin(i * 1387.12 + j * 17.71) * 12043.19
      dots.push(Math.sin(longitude) * parallel, Math.sin(latitude), Math.cos(longitude) * parallel,
        land ? 1 : grid ? .48 : .16, noise - Math.floor(noise))
    }
  }
  return new Float32Array(dots)
}

export function earth(canvas: HTMLCanvasElement, mask: HTMLImageElement) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false })
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) return
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return
  }
  const points = coordinates(mask)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
  gl.useProgram(program)
  for (const [name, size, offset] of [["aPoint", 3, 0], ["aInk", 2, 12]] as const) {
    const attr = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(attr)
    gl.vertexAttribPointer(attr, size, gl.FLOAT, false, 20, offset)
  }
  const angle = gl.getUniformLocation(program, "uMeridian")
  const scale = gl.getUniformLocation(program, "uScale")
  return {
    draw(degrees: number) {
      const a = degrees * Math.PI / 180
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(angle, Math.cos(a), Math.sin(a))
      gl.uniform1f(scale, canvas.width * Math.PI / 720)
      gl.drawArrays(gl.POINTS, 0, points.length / 5)
    },
    destroy() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}

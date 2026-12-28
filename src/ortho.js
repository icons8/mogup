// The camera of the studio in both projections. s.projection 'orthographic' draws parallel lines parallel.
// Everything reads the same camera: the canvas, exports, the pointer, the handles and the final render.
const isOrtho = s => s.projection === 'orthographic'
// The eye stands at least this far, so nothing in front of the target is cut. The lamps reach objects up to 100 from it.
const orthoAway = 80
class StudioCamera extends T.PerspectiveCamera {
  // Half the height of the frame in scene units, 0 in perspective.
  flat = 0
  // What the size on the screen is divided by at this depth.
  span(depth) { return this.flat ? 1 : depth }
  updateProjectionMatrix() {
    // The base constructor calls this before the field exists.
    const flat = this.flat || 0
    this.isPerspectiveCamera = !flat
    this.isOrthographicCamera = !!flat
    if (!flat) return super.updateProjectionMatrix()
    let top = flat / this.zoom, height = 2 * top, width = this.aspect * height, left = -width / 2
    const v = this.view
    if (v?.enabled) {
      left += v.offsetX * width / v.fullWidth
      top -= v.offsetY * height / v.fullHeight
      width *= v.width / v.fullWidth
      height *= v.height / v.fullHeight
    }
    this.projectionMatrix.makeOrthographic(left, left + width, top, top - height, this.near, this.far, this.coordinateSystem)
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert()
  }
  copy(source, recursive) {
    super.copy(source, recursive)
    this.flat = source.flat || 0
    this.isPerspectiveCamera = !this.flat
    this.isOrthographicCamera = !!this.flat
    return this
  }
}
// The lens of the final render: the height of the frame and the distance of the eye only in an orthographic view.
const cyclesLens = s => ({fov:s.fov, ...(camera.flat ? {ortho:2 * camera.flat, away:camera.far / 2} : {})})
// The distance and the lens of an orthographic view that shows the target at the size it has in perspective.
function orthoLens(distance, fov) {
  const flat = distance * Math.tan(fov * Math.PI / 360), away = Math.max(distance, orthoAway)
  return {flat, away, far: 2 * away, fov: 2 * Math.atan(flat / away) * 180 / Math.PI}
}

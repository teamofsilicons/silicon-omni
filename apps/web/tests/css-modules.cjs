// Next bundles Silicon UI's CSS modules. The Node markup tests only need class names.
require.extensions[".css"] = (module) => {
  module.exports = new Proxy({}, { get: (_, key) => key === "__esModule" ? false : key })
}

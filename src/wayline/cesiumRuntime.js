export let Cesium = globalThis.Cesium

/** Pass the same Cesium namespace that created the host Viewer. */
export function configureCesium(namespace) {
  if (!namespace?.Cartesian3 || !namespace?.Cartographic) throw Error('请传入 Cesium 命名空间')
  Cesium = namespace
}

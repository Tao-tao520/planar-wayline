---
name: dji-wayline-editor
description: >-
  Build DJI FlightHub 2 (司空2) wayline editors in this repo: 航点航线, 斜面航线, 几何体航线.
  Use when the user asks for 航点, waypoint, 司空, FlightHub, wayline KMZ, 测区, 起飞点,
  or continues the planar-wayline editor. Slope and geometric are done; start waypoint
  from the copied planners in src/wayline, never from the wayline-sdk folder.
---

# 司空航线编辑器

斜面航线和几何体航线已经验收。新对话只做航点航线，做完停下来等用户测。不要改面状航线的页面和算法，不要重做斜面或几何体，除非用户指出回归。

## 做法

1. 页面按司空 2 复刻。交互和文案以 `research/fh2/` 里已抓到的页面和 JS 为准。没有证据就问，不要猜 UI。`research/fh2/` 被 gitignore，不要提交，不要递归 `chrome-profile`。
2. 算法从 `wayline-sdk/` 拷进 `src/wayline/` 再调用。禁止 `import` `@wayline` 或 `wayline-sdk` 下的文件。Vite 别名已经删掉。航点需要的 `useWaypoint.js`、`core/waypointActionConfig.js`、`core/waypointCameraCone.js`、`core/djiWaypointRelativeExport.js`、`core/djiWaypointTerrainExport.js` 还在 `wayline-sdk/`，用到哪份就拷哪份，并改掉它对 `wayline-sdk` 其他文件的引用。
3. 光学参数用 `飞行器焦距参数明细_2026-11-27.xlsx` 和 `src/views/components/airlineEdit/config/devices.ts`。机型列表、负载和动作能力用 `src/wayline/aircraft.config.js`。
4. 页面不调用 libppe / libwpmz。航点编辑器用拷进 `src/wayline` 的 JS 规划，不另写一套。
5. 改完编辑器后在浏览器里走主流程。开发地址 `http://127.0.0.1:5180/`，启动是 `.\node_modules\.bin\vite.cmd --mode env.local`。类型检查用 `.\node_modules\.bin\vue-tsc.cmd`，pnpm 不在 PATH 上。
6. 不要提交、不要推送，除非用户明确要求。PowerShell 用 `>` 写文件会带 BOM。

## 已经定下的交互

这些是用户在斜面和几何体上反复要求、不能在航点上再犯的点。

- 绘制前必须先设参考起飞点。唯一提示是黑色 `.wayMap .draw-center-tips`（「点击地图设置参考起飞点」）。不要再显示一条同样文案的白底提示。
- 起飞点光标是 `start_point.svg`，热点 32 32，加在 canvas、widget 父节点和 `.wayMap.map-menu-panel` 上。点落下后恢复默认光标。重设起飞点仍走 `addStartPoint`，`isSetTakeoffPoint` 还为真时不要被别的提示清掉。
- 绘制和拖动过程中测区实时跟着鼠标。用常驻实体加 `CallbackProperty`，不要每帧销毁重建。拖动第一帧不能跳：记下按下时的状态，只加位移，不要把光标下的绝对地形点或绝对射线交点写进去。
- 绘制和拖动过程中不生成航线。确认点击或松开鼠标后再规划。拖动开始时清掉航线，保留测区。
- 航线展示用面状航线样式：PALEGREEN、宽度 2、GEODESIC。不要用几何体管道。
- 点测区外退出编辑，隐藏调节器和周围的点，只留测区和航线。点测区进入编辑。点航线不进入编辑，点调节器不退出编辑。松开拖动的那一下点击要吞掉，避免马上退出编辑。新画完的测区处于编辑态；导入和查看完成时处于非编辑态。
- 面板里高级设置的文字、数值、单位、下拉框都是白色。
- 规划前丢掉连续重复点和闭合时重复的最后一个顶点。
- 贴地多边形在 `drawDataSource` 里，不在 `viewer.entities`。删除用 `entity.entityCollection.remove`。贴地多边形的 `CallbackProperty` 经常不重建，拖动时要换成新的 `ConstantProperty`。
- 导入的测区保留文件里的椭球高，不要采样地形，不要拉成贴地多边形，不要在导入后继续处于绘制态。切换航线类型后 Vue 的 watch 是异步的，要显式调用对应地图控制器。

## 航点航线

- 只做航点。不要顺手改斜面、几何体、面状。
- 先看 `research/fh2/` 里司空航点编辑器的页面和 JS，再拷 `wayline-sdk/useWaypoint.js` 及其直接依赖到 `src/wayline/`。
- 动作是否可用、变焦和云台范围以 `src/wayline/aircraft.config.js` 为准。拷贝 `waypointActionConfig.js` 时把它对 `wayline-sdk` 的引用改到 `src/wayline`。
- 导出走航点自己的 KMZ。不要复用面状的 `buildPlanarKmz`，也不要复用几何体的 `exportGeometricKmz`。几何体曾经因为走到面状导出而报「请先完成测区和航线规划」。
- 做完主流程（设起飞点、加航点、编辑动作、航线实时显示、保存 KMZ）后停下来，让用户测。

## 浏览器里读页面

- 状态在 `.planarRoutePage.__vueParentComponent.setupState`。几何体参数在 `.config-box` 的 `setupState.solidConfig`，不在 page 上。`window.mainViewer` 是 viewer。Cesium 不是全局变量。
- 黑色起飞提示还在时，地图点击会走进绘制并重置已完成测区。自动化点击前先去掉 `ScreenSpaceEventType` 2 的 `LEFT_CLICK`，测完恢复。
- 不要把用户正在看的测区坐标改成测试用的退化多边形。测完把改过的坐标和相机恢复。

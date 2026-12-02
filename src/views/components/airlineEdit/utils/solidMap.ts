/**
 * 几何体测区绘制。底面沿用面状测区的白点、蓝色边线和半透明填充。
 * 底面闭合后进入高度阶段，上下移动鼠标拉高度，再单击确认。
 */
import * as Cesium from 'cesium';
import { watch, WatchStopHandle } from 'vue';
import { solidBodyHeight, solidConfig, SolidMode } from '../config/solidConfig';

const CLOSE_PIXELS = 12;
const FILL = Cesium.Color.fromCssColorString('#2d8cf0').withAlpha(0.22);
const EDGE = Cesium.Color.DODGERBLUE;
const CAGE = Cesium.Color.fromCssColorString('#2d8cf0');
const HEIGHT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M14 2h4v12h12v4H18v12h-4V18H2v-4h12z" fill="#19be6b"/></svg>',
)}") 16 16, crosshair`;
const LIFT_COLOR = Cesium.Color.fromCssColorString('#e0232a');

export class SolidMapController {
	private viewer: Cesium.Viewer;
	private dataSource: Cesium.CustomDataSource;
	private handler: Cesium.ScreenSpaceEventHandler | null = null;
	private stopWatch: WatchStopHandle | null = null;
	private stopHeightWatch: WatchStopHandle | null = null;
	private heightAnchorY = 0;
	private heightAnchorMeters = 0.5;
	private heightStartedAt = 0;
	private heightMoved = false;
	private heightAnchorSet = false;
	private heightPointer: Cesium.Cartesian2 | null = null;
	private previewPosition: Cesium.Cartesian3 | null = null;
	private volumeEntity: Cesium.Entity | null = null;
	private groundFill: Cesium.Entity | null = null;
	private groundOutline: Cesium.Entity | null = null;
	private liveTop = 0;
	private liveBottom = 0;
	private heightFrame = 0;
	private groundRequest = 0;
	private edgeDrag: 'top' | 'bottom' | 'side' | 'lift' | null = null;
	private liftBottom = 0;
	private liftTop = 0;
	private dragAnchor: Cesium.Cartesian2 | null = null;
	private dragScreenUp = new Cesium.Cartesian2(0, -1);
	private dragAxisScale = 1;
	private dragPlaneTop = 0;
	private dragPlaneBottom = 0;
	private dragPlane: Cesium.Plane | null = null;
	private dragPlanePoint: Cesium.Cartesian3 | null = null;
	private dragOriginPoints: Array<{ longitude: number; latitude: number }> | null = null;
	private dragRadius = 0;
	private dragIndex = -1;
	private editing = false;
	private hoverEdge: { role: 'top' | 'bottom' | 'side'; index: number } | null = null;
	private livePoints: Array<{ longitude: number; latitude: number }> | null = null;
	private liveRadius: number | null = null;
	private ringDragged = false;
	private suppressClick = false;
	private cameraInputEnabled = true;

	constructor(viewer: Cesium.Viewer) {
		this.viewer = viewer;
		this.dataSource = new Cesium.CustomDataSource('solidDataSource');
		void viewer.dataSources.add(this.dataSource);
		this.stopWatch = watch(
			() => [
				solidConfig.radius,
				solidConfig.mode,
				solidConfig.stage,
				solidConfig.coordinates.map((point) => `${point.longitude},${point.latitude}`).join('|'),
			],
			() => this.redraw(),
		);
		this.stopHeightWatch = watch(
			() => [solidConfig.topAsl, solidConfig.bottomAsl],
			() => {
				if (this.edgeDrag) {
					return;
				}
				this.liveTop = solidConfig.topAsl;
				this.liveBottom = solidConfig.bottomAsl;
				this.viewer.scene.requestRender();
			},
		);
	}

	activate(mode: SolidMode): void {
		solidConfig.mode = mode;
		solidConfig.stage = 'base';
		solidConfig.coordinates = [];
		solidConfig.radius = 0;
		this.editing = false;
		this.hoverEdge = null;
		this.livePoints = null;
		this.liveRadius = null;
		this.previewPosition = null;
		this.viewer.canvas.style.cursor = 'crosshair';
		this.bind();
		this.viewer.canvas.style.cursor = 'crosshair';
		this.redraw();
	}

	stop(): void {
		this.destroyHandler();
		if (solidConfig.stage !== 'done') {
			solidConfig.stage = solidConfig.coordinates.length > 0 ? 'done' : 'idle';
		}
	}

	suspend(): void {
		this.destroyHandler();
	}

	beginHeight(): void {
		if (solidBodyHeight() < 0.5) {
			solidConfig.topAsl = solidConfig.bottomAsl + 0.5;
		}
		this.heightAnchorY = this.viewer.canvas.clientHeight / 2;
		this.heightAnchorMeters = solidBodyHeight();
		this.heightStartedAt = performance.now();
		this.heightMoved = false;
		this.heightAnchorSet = false;
		this.heightPointer = null;
		this.previewPosition = null;
		this.liveTop = solidConfig.topAsl;
		this.liveBottom = solidConfig.bottomAsl;
		this.edgeDrag = null;
		this.editing = false;
		this.hoverEdge = null;
		this.livePoints = null;
		this.liveRadius = null;
		this.suppressClick = false;
		solidConfig.stage = 'height';
		this.bind();
		this.viewer.canvas.style.cursor = HEIGHT_CURSOR;
		this.redraw();
	}

	destroy(): void {
		this.destroyHandler();
		this.stopWatch?.();
		this.stopWatch = null;
		this.stopHeightWatch?.();
		this.stopHeightWatch = null;
		if (this.heightFrame) {
			cancelAnimationFrame(this.heightFrame);
			this.heightFrame = 0;
		}
		this.edgeDrag = null;
		this.setCameraEnabled(true);
		this.viewer.canvas.style.cursor = 'default';
		void this.viewer.dataSources.remove(this.dataSource, true);
	}

	/** 清空几何体实体。调用前先把测区坐标清掉，避免 watch 又画回来。 */
	clearSurvey(): void {
		this.groundRequest++;
		this.edgeDrag = null;
		this.editing = false;
		this.hoverEdge = null;
		this.livePoints = null;
		this.liveRadius = null;
		this.setCameraEnabled(true);
		this.destroyHandler();
		this.previewPosition = null;
		if (this.heightFrame) {
			cancelAnimationFrame(this.heightFrame);
			this.heightFrame = 0;
		}
		this.viewer.canvas.style.cursor = 'default';
		this.redraw();
	}

	viewFinished(): void {
		this.editing = false;
		this.hoverEdge = null;
		this.livePoints = null;
		this.liveRadius = null;
		this.edgeDrag = null;
		this.previewPosition = null;
		this.viewer.canvas.style.cursor = 'default';
		this.bind();
		this.redraw();
	}

	private bind(): void {
		this.destroyHandler();
		const handler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);
		this.handler = handler;
		handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
			this.onLeftDown(click.position);
		}, Cesium.ScreenSpaceEventType.LEFT_DOWN);
		handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
			this.onLeftUp(click.position);
		}, Cesium.ScreenSpaceEventType.LEFT_UP);
		handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
			this.onLeftClick(click.position);
		}, Cesium.ScreenSpaceEventType.LEFT_CLICK);
		handler.setInputAction((click: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
			this.onDoubleClick(click.position);
		}, Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
		handler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
			this.onMouseMove(movement.endPosition);
		}, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
		handler.setInputAction(() => {
			if (solidConfig.mode === 'cylinder' && solidConfig.stage === 'base' && solidConfig.coordinates.length === 1 && this.currentRadius() > 0) {
				solidConfig.radius = this.currentRadius();
				this.beginHeight();
			}
		}, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
	}

	private destroyHandler(): void {
		if (this.handler && !this.handler.isDestroyed()) {
			this.handler.destroy();
		}
		this.handler = null;
	}

	private onLeftClick(position: Cesium.Cartesian2): void {
		if (solidConfig.stage === 'idle') {
			return;
		}
		if (solidConfig.stage === 'done') {
			this.onEditClick(position);
			return;
		}
		if (solidConfig.stage === 'height') {
			if (this.suppressClick) {
				this.suppressClick = false;
				return;
			}
			if (!this.heightMoved || performance.now() - this.heightStartedAt < 300) {
				return;
			}
			solidConfig.topAsl = this.liveTop;
			solidConfig.bottomAsl = this.liveBottom;
			solidConfig.stage = 'done';
			this.viewer.canvas.style.cursor = 'default';
			this.redraw();
			return;
		}
		const cartesian = this.pickGround(position);
		if (!cartesian) {
			return;
		}
		if (solidConfig.mode === 'cylinder') {
			this.onCylinderClick(cartesian, position);
			return;
		}
		if (solidConfig.coordinates.length >= 3 && this.isNearFirstPoint(position)) {
			this.beginHeight();
			return;
		}
		this.pushBasePoint(cartesian);
	}

	private onDoubleClick(position: Cesium.Cartesian2): void {
		if (solidConfig.mode !== 'prism' || solidConfig.stage !== 'base' || solidConfig.coordinates.length < 3) {
			return;
		}
		const last = solidConfig.coordinates[solidConfig.coordinates.length - 1];
		const previous = solidConfig.coordinates[solidConfig.coordinates.length - 2];
		if (last && previous && Math.abs(last.longitude - previous.longitude) < 1e-7 && Math.abs(last.latitude - previous.latitude) < 1e-7) {
			solidConfig.coordinates.pop();
		}
		this.beginHeight();
	}

	private onCylinderClick(cartesian: Cesium.Cartesian3, position: Cesium.Cartesian2): void {
		if (solidConfig.coordinates.length === 0) {
			this.pushBasePoint(cartesian);
		}
	}

	private onEditClick(position: Cesium.Cartesian2): void {
		if (this.suppressClick) {
			this.suppressClick = false;
			return;
		}
		const onBody = this.pickEdge(position) != null || this.containsSurvey(position);
		if (onBody) {
			if (!this.editing) {
				this.editing = true;
				this.redraw();
			}
			return;
		}
		if (this.editing) {
			this.editing = false;
			this.hoverEdge = null;
			this.viewer.canvas.style.cursor = 'default';
			this.redraw();
		}
	}

	private onLeftDown(position: Cesium.Cartesian2): void {
		if (solidConfig.stage !== 'done' || !this.editing) {
			return;
		}
		if (this.pickLift(position)) {
			this.edgeDrag = 'lift';
			this.ringDragged = false;
			this.heightAnchorSet = true;
			this.heightAnchorY = position.y;
			this.heightPointer = Cesium.Cartesian2.clone(position);
			this.liftBottom = this.currentBottom();
			this.liftTop = this.currentTop();
			this.viewer.canvas.style.cursor = 'ns-resize';
			this.setCameraEnabled(false);
			return;
		}
		const edge = this.pickEdge(position);
		if (!edge) {
			return;
		}
		this.edgeDrag = edge.role;
		this.dragIndex = edge.index;
		this.ringDragged = false;
		this.heightAnchorSet = false;
		this.dragPlaneTop = this.currentTop();
		this.dragPlaneBottom = this.currentBottom();
		this.dragAnchor = Cesium.Cartesian2.clone(position);
		const movesFootprint = edge.role === 'side' || (edge.role === 'bottom' && solidConfig.mode === 'prism');
		if (edge.role === 'top' || (edge.role === 'bottom' && solidConfig.mode === 'cylinder')) {
			this.captureRingAxis({ role: edge.role, index: edge.index });
		} else if (edge.role === 'side' && solidConfig.mode === 'cylinder') {
			this.captureRadiusAxis(edge.index);
		} else if (edge.role === 'side' || edge.role === 'bottom') {
			this.captureFootprintDrag({ role: edge.role, index: edge.index });
		}
		this.heightPointer = Cesium.Cartesian2.clone(position);
		if (movesFootprint) {
			this.livePoints = solidConfig.coordinates.map((point) => ({ longitude: point.longitude, latitude: point.latitude }));
			this.liveRadius = solidConfig.radius;
		}
		this.viewer.canvas.style.cursor = movesFootprint ? 'move' : 'ns-resize';
		this.setCameraEnabled(false);
	}

	private onLeftUp(_position: Cesium.Cartesian2): void {
		if (!this.edgeDrag) {
			return;
		}
		const dragged = this.ringDragged;
		const role = this.edgeDrag;
		const points = this.livePoints;
		const radius = this.liveRadius;
		this.edgeDrag = null;
		this.dragIndex = -1;
		this.ringDragged = false;
		this.heightAnchorSet = false;
		this.dragAnchor = null;
		this.dragPlane = null;
		this.dragPlanePoint = null;
		this.dragOriginPoints = null;
		this.livePoints = null;
		this.liveRadius = null;
		this.setCameraEnabled(true);
		this.viewer.canvas.style.cursor = 'default';
		if (!dragged) {
			return;
		}
		this.suppressClick = true;
		if (role === 'side' || (role === 'bottom' && solidConfig.mode === 'prism')) {
			if (solidConfig.mode === 'cylinder' && radius != null) {
				solidConfig.radius = Math.max(1, radius);
			}
			if (points && solidConfig.mode === 'prism') {
				const height = solidConfig.bottomAsl;
				solidConfig.coordinates = points.map((point) => ({ ...point, height }));
			}
			return;
		}
		const bottom = this.liveBottom;
		const top = Math.max(bottom + 0.5, this.liveTop);
		this.liveBottom = bottom;
		this.liveTop = top;
		solidConfig.bottomAsl = bottom;
		solidConfig.topAsl = top;
	}

	/** 拉高度时只改几何体，单击确认后再写高度并生成航线。 */
	private onMouseMove(position: Cesium.Cartesian2): void {
		if (this.edgeDrag === 'side' || (this.edgeDrag === 'bottom' && solidConfig.mode === 'prism')) {
			this.dragVertex(position);
			return;
		}
		if (this.edgeDrag === 'lift') {
			this.dragLift(position);
			return;
		}
		if (this.edgeDrag) {
			this.dragRing(position);
			return;
		}
		if (solidConfig.stage === 'height') {
			if (!this.heightPointer) {
				this.heightPointer = Cesium.Cartesian2.clone(position);
			} else if (Cesium.Cartesian2.distance(this.heightPointer, position) > 3) {
				this.heightMoved = true;
			}
			const cursorHeight = this.heightFromPointer(position);
			const nextTop = cursorHeight == null ? this.heightFromScreen(position) : cursorHeight;
			if (nextTop == null) {
				return;
			}
			this.liveTop = Cesium.Math.clamp(nextTop, solidConfig.bottomAsl + 0.5, solidConfig.bottomAsl + 1500);
			this.viewer.scene.requestRender();
			return;
		}
		if (solidConfig.stage !== 'base') {
			if (this.editing && solidConfig.stage === 'done') {
				this.updateHover(position);
			}
			return;
		}
		this.previewPosition = this.pickGround(position);
		if (solidConfig.mode === 'cylinder' && solidConfig.coordinates.length === 1 && this.previewPosition) {
			const center = this.toGround(solidConfig.coordinates[0]);
			const nextRadius = Math.max(1, Cesium.Cartesian3.distance(center, this.previewPosition));
			const firstRadius = this.currentRadius() <= 0;
			this.liveRadius = nextRadius;
			if (firstRadius) {
				this.redraw();
				return;
			}
			this.viewer.scene.requestRender();
			return;
		}
		this.redraw();
	}

	/**
	 * 用穿过几何体中心、朝向相机的竖直面求鼠标高度，顶面跟着光标。
	 * 正射时射线和竖直面平行，返回 null，改用屏幕位移。
	 */
	private heightFromPointer(position: Cesium.Cartesian2): number | null {
		const center = this.groundCenter();
		if (!center) {
			return null;
		}
		const cameraOffset = Cesium.Cartesian3.subtract(this.viewer.camera.position, center, new Cesium.Cartesian3());
		const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(center, new Cesium.Cartesian3());
		const vertical = Cesium.Cartesian3.multiplyByScalar(up, Cesium.Cartesian3.dot(cameraOffset, up), new Cesium.Cartesian3());
		const horizontal = Cesium.Cartesian3.subtract(cameraOffset, vertical, new Cesium.Cartesian3());
		if (Cesium.Cartesian3.magnitude(horizontal) < 1) {
			return null;
		}
		Cesium.Cartesian3.normalize(horizontal, horizontal);
		const ray = this.viewer.camera.getPickRay(position);
		if (!ray || Math.abs(Cesium.Cartesian3.dot(ray.direction, horizontal)) < 0.08) {
			return null;
		}
		const hit = Cesium.IntersectionTests.rayPlane(ray, Cesium.Plane.fromPointNormal(center, horizontal));
		if (!hit) {
			return null;
		}
		const toHit = Cesium.Cartesian3.subtract(hit, ray.origin, new Cesium.Cartesian3());
		if (Cesium.Cartesian3.dot(toHit, ray.direction) <= 0) {
			return null;
		}
		return Cesium.Cartographic.fromCartesian(hit).height;
	}

	private heightFromScreen(position: Cesium.Cartesian2): number | null {
		if (!this.heightAnchorSet) {
			this.heightAnchorY = position.y;
			this.heightAnchorMeters = solidBodyHeight();
			this.heightAnchorSet = true;
			return null;
		}
		const next = Math.max(0.5, this.heightAnchorMeters + (this.heightAnchorY - position.y) * this.metersPerPixel());
		return solidConfig.bottomAsl + next;
	}

	private metersPerPixel(): number {
		const center = this.groundCenter();
		const distance = center ? Cesium.Cartesian3.distance(this.viewer.camera.position, center) : 800;
		const frustum = this.viewer.camera.frustum as Cesium.PerspectiveFrustum;
		const fovy = frustum.fovy ?? Cesium.Math.toRadians(60);
		const canvasHeight = this.viewer.canvas.clientHeight || 900;
		return Math.max(0.05, (2 * distance * Math.tan(fovy / 2)) / canvasHeight);
	}

	private groundCenter(): Cesium.Cartesian3 | null {
		if (solidConfig.mode === 'cylinder') {
			const center = solidConfig.coordinates[0];
			return center && solidConfig.radius > 0 ? this.toGround(center) : null;
		}
		if (solidConfig.coordinates.length < 3) {
			return null;
		}
		return Cesium.BoundingSphere.fromPoints(solidConfig.coordinates.map((point) => this.toGround(point))).center;
	}

	private pushBasePoint(cartesian: Cesium.Cartesian3): void {
		const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
		const longitude = Cesium.Math.toDegrees(cartographic.longitude);
		const latitude = Cesium.Math.toDegrees(cartographic.latitude);
		if (solidConfig.coordinates.length === 0) {
			const loaded = highestLoadedGround(this.viewer, [{ longitude, latitude }]);
			const bottom = loaded ?? positiveHeight([cartographic.height]);
			const body = Math.max(0.5, solidBodyHeight());
			solidConfig.bottomAsl = bottom;
			solidConfig.topAsl = bottom + body;
			this.liveTop = solidConfig.topAsl;
			this.rememberGround([{ longitude, latitude }]);
		}
		solidConfig.coordinates.push({
			longitude,
			latitude,
			height: solidConfig.bottomAsl,
		});
		this.redraw();
	}

	/** 底面贴地形。已加载瓦片先用，精细采样返回后再校正，避免停在高度 0。 */
	rememberGround(points: Array<{ longitude: number; latitude: number }>): void {
		const request = ++this.groundRequest;
		const loaded = highestLoadedGround(this.viewer, points);
		if (loaded != null) {
			this.applyBottom(loaded);
		}
		void highestSampledGround(this.viewer, points).then((height) => {
			if (request !== this.groundRequest || height == null) {
				return;
			}
			this.applyBottom(height);
		});
	}

	private applyBottom(bottom: number): void {
		const body = Math.max(0.5, this.liveTop - solidConfig.bottomAsl);
		solidConfig.bottomAsl = bottom;
		solidConfig.topAsl = bottom + body;
		this.liveTop = solidConfig.topAsl;
		solidConfig.coordinates = solidConfig.coordinates.map((point) => ({ ...point, height: bottom }));
	}

	private isNearFirstPoint(position: Cesium.Cartesian2): boolean {
		const first = solidConfig.coordinates[0];
		if (!first) {
			return false;
		}
		const canvas = this.viewer.scene.cartesianToCanvasCoordinates(this.toGround(first));
		if (!canvas) {
			return false;
		}
		return Cesium.Cartesian2.distance(canvas, position) <= CLOSE_PIXELS;
	}

	private pickGround(position: Cesium.Cartesian2): Cesium.Cartesian3 | null {
		const ray = this.viewer.camera.getPickRay(position);
		if (!ray) {
			return null;
		}
		return this.viewer.scene.globe.pick(ray, this.viewer.scene) ?? null;
	}

	private toGround(point: { longitude: number; latitude: number }): Cesium.Cartesian3 {
		return Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude, this.currentBottom());
	}

	private toTop(point: { longitude: number; latitude: number }): Cesium.Cartesian3 {
		return Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude, this.currentTop());
	}

	private currentTop(): number {
		return this.liveTop > this.currentBottom() ? this.liveTop : solidConfig.topAsl;
	}

	private currentBottom(): number {
		return Number.isFinite(this.liveBottom) ? this.liveBottom : solidConfig.bottomAsl;
	}

	private footprint(): Array<{ longitude: number; latitude: number }> {
		return this.livePoints ?? solidConfig.coordinates;
	}

	private currentRadius(): number {
		return this.liveRadius ?? solidConfig.radius;
	}

	private redraw(): void {
		if (!this.edgeDrag) {
			this.liveTop = solidConfig.topAsl;
			this.liveBottom = solidConfig.bottomAsl;
		}
		this.volumeEntity = null;
		this.groundFill = null;
		this.groundOutline = null;
		this.dataSource.entities.removeAll();
		if (solidConfig.mode === 'cylinder') {
			this.drawCylinder();
		} else {
			this.drawPrism();
		}
		this.viewer.scene.requestRender();
	}

	private drawPrism(): void {
		if (solidConfig.stage === 'base') {
			return;
		}
		const ground = this.footprint().map((point) => this.toGround(point));
		if (ground.length < 3) {
			return;
		}
		this.volumeEntity = this.dataSource.entities.add({
			name: 'solid-survey',
			polygon: {
				hierarchy: new Cesium.CallbackProperty(() => new Cesium.PolygonHierarchy(this.footprint().map((point) => this.toGround(point))), false),
				height: new Cesium.CallbackProperty(() => this.currentBottom(), false),
				extrudedHeight: new Cesium.CallbackProperty(() => this.currentTop(), false),
				material: FILL,
			},
		});
		this.addLiveEdge(() => {
			const top = this.footprint().map((point) => this.toTop(point));
			return [...top, top[0]];
		}, 'top');
		this.addLiveEdge(() => {
			const bottom = this.footprint().map((point) => this.toGround(point));
			return [...bottom, bottom[0]];
		}, 'bottom');
		for (let index = 0; index < ground.length; index++) {
			const edgeIndex = index;
			this.addLiveEdge(() => {
				const point = this.footprint()[edgeIndex];
				return point ? [this.toGround(point), this.toTop(point)] : [];
			});
		}
		this.addLiveHeightLabel(() => {
			const point = this.footprint()[0];
			return point ? this.edgeMidpoint(point) : Cesium.Cartesian3.ZERO;
		});
		this.addLiftHandle();
		this.addHoverEdge();
		this.addGroundFootprint();
	}

	/** 贴地测区跟着底面坐标走。拖边时读 footprint()，所以地面多边形和边长一起变。 */
	private addGroundFootprint(): void {
		this.releasePlanarFootprint();
		const ring = () => {
			const positions = this.footprint().map((point) => Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude));
			return positions.length > 2 ? [...positions, positions[0]] : positions;
		};
		const positions = ring();
		this.groundFill = this.dataSource.entities.add({
			name: 'solid-survey',
			polygon: {
				hierarchy: new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(positions.slice(0, -1))),
				material: FILL,
				heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
			},
		});
		this.groundOutline = this.dataSource.entities.add({
			name: 'solid-survey',
			polyline: {
				positions: new Cesium.ConstantProperty(positions),
				width: 5,
				material: EDGE,
				clampToGround: true,
			},
		});
		const count = this.footprint().length;
		for (let index = 0; index < count; index++) {
			const edgeIndex = index;
			this.dataSource.entities.add({
				position: new Cesium.CallbackPositionProperty(() => {
					const point = this.footprint()[edgeIndex];
					return point ? Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude) : Cesium.Cartesian3.ZERO;
				}, false),
				point: {
					pixelSize: 8,
					color: Cesium.Color.WHITE,
					outlineWidth: 1,
					outlineColor: Cesium.Color.WHITE,
					heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
				},
			});
			this.dataSource.entities.add({
				position: new Cesium.CallbackPositionProperty(() => this.groundEdgeMiddle(edgeIndex), false),
				label: {
					text: new Cesium.CallbackProperty(() => this.groundEdgeText(edgeIndex), false),
					font: '16px sans-serif',
					fillColor: Cesium.Color.WHITE,
					outlineWidth: 2,
					showBackground: true,
					backgroundColor: Cesium.Color.BLACK.withAlpha(0.5),
					heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
					horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
					verticalOrigin: Cesium.VerticalOrigin.CENTER,
					pixelOffset: new Cesium.Cartesian2(0, -20),
				},
			});
		}
	}

	private groundEdgeMiddle(index: number): Cesium.Cartesian3 {
		const points = this.footprint();
		const start = points[index];
		const end = points[(index + 1) % points.length];
		if (!start || !end) {
			return Cesium.Cartesian3.ZERO;
		}
		return Cesium.Cartesian3.fromDegrees((start.longitude + end.longitude) / 2, (start.latitude + end.latitude) / 2);
	}

	private groundEdgeText(index: number): string {
		const points = this.footprint();
		const start = points[index];
		const end = points[(index + 1) % points.length];
		if (!start || !end) {
			return '';
		}
		const geodesic = new Cesium.EllipsoidGeodesic(
			Cesium.Cartographic.fromDegrees(start.longitude, start.latitude),
			Cesium.Cartographic.fromDegrees(end.longitude, end.latitude),
		);
		return `${geodesic.surfaceDistance.toFixed(2)}米`;
	}

	/** 底面多边形画在 drawDataSource 里。航线也在这个数据源，进出编辑时不能把它一起删掉。 */
	private releasePlanarFootprint(): void {
		this.viewer.dataSources.getByName('drawDataSource').forEach((source) => {
			const stale = source.entities.values.filter((entity) => {
				if (entity.name === '拍摄航段' || entity.name === '转场航段') {
					return false;
				}
				const id = typeof entity.id === 'string' ? entity.id : '';
				if (id.startsWith('planar_route_') || id.startsWith('air_')) {
					return false;
				}
				return Boolean(entity.polygon || entity.polyline || entity.point || entity.label);
			});
			stale.forEach((entity) => source.entities.remove(entity));
		});
	}

	private drawCylinder(): void {
		const center = solidConfig.coordinates[0];
		if (!center) {
			return;
		}
		const centerGround = this.toGround(center);
		if (solidConfig.stage === 'base' || this.editing) {
			this.addVertices([centerGround], solidConfig.stage === 'base');
		}
		if (this.currentRadius() <= 0) {
			return;
		}
		const ring = this.circlePositions(center, this.currentRadius(), this.currentBottom());
		if (solidConfig.stage === 'base') {
			this.addLiveEdge(() => {
				if (this.currentRadius() <= 0) {
					return [];
				}
				const preview = this.circlePositions(center, this.currentRadius(), this.currentBottom());
				return [...preview, preview[0]];
			});
			this.addLiveEdge(() => {
				if (this.currentRadius() <= 0) {
					return [];
				}
				const preview = this.circlePositions(center, this.currentRadius(), this.currentBottom());
				return [this.toGround(center), preview[0]];
			});
		}
		const extruded = solidConfig.stage !== 'base';
		const ellipseEntity = this.dataSource.entities.add({
			name: extruded ? 'solid-survey' : 'solid-center',
			position: extruded
				? new Cesium.CallbackPositionProperty(() => Cesium.Cartesian3.fromDegrees(center.longitude, center.latitude, this.currentBottom()), false)
				: Cesium.Cartesian3.fromDegrees(center.longitude, center.latitude, solidConfig.bottomAsl),
			ellipse: {
				semiMajorAxis: new Cesium.CallbackProperty(() => Math.max(this.currentRadius(), 1), false),
				semiMinorAxis: new Cesium.CallbackProperty(() => Math.max(this.currentRadius(), 1), false),
				height: extruded ? new Cesium.CallbackProperty(() => this.currentBottom(), false) : undefined,
				extrudedHeight: extruded ? new Cesium.CallbackProperty(() => this.currentTop(), false) : undefined,
				material: FILL,
				heightReference: extruded ? Cesium.HeightReference.NONE : Cesium.HeightReference.CLAMP_TO_GROUND,
			},
		});
		if (extruded) {
			this.volumeEntity = ellipseEntity;
		}
		if (!extruded) {
			return;
		}
		this.addLiveEdge(() => {
			const top = this.circlePositions(center, this.currentRadius(), this.currentTop());
			return [...top, top[0]];
		}, 'top');
		this.addLiveEdge(() => {
			const bottom = this.circlePositions(center, this.currentRadius(), this.currentBottom());
			return [...bottom, bottom[0]];
		}, 'bottom');
		for (let index = 0; index < ring.length; index += 8) {
			const edgeIndex = index;
			this.addLiveEdge(() => {
				const bottomRing = this.circlePositions(center, this.currentRadius(), this.currentBottom());
				const topRing = this.circlePositions(center, this.currentRadius(), this.currentTop());
				return [bottomRing[edgeIndex], topRing[edgeIndex]];
			});
		}
		this.addLiveHeightLabel(() => {
			const top = this.circlePositions(center, this.currentRadius(), this.currentTop())[0];
			const bottom = this.circlePositions(center, this.currentRadius(), this.currentBottom())[0];
			return Cesium.Cartesian3.midpoint(bottom, top, new Cesium.Cartesian3());
		});
		this.addLiftHandle();
		this.addHoverEdge();
	}

	private circlePositions(center: { longitude: number; latitude: number }, radius: number, height: number): Cesium.Cartesian3[] {
		const positions: Cesium.Cartesian3[] = [];
		for (let index = 0; index < 64; index++) {
			const angle = (index / 64) * Math.PI * 2;
			const east = radius * Math.cos(angle);
			const north = radius * Math.sin(angle);
			const latitude = center.latitude + north / 111320;
			const longitude = center.longitude + east / (111320 * Math.cos((center.latitude * Math.PI) / 180));
			positions.push(Cesium.Cartesian3.fromDegrees(longitude, latitude, height));
		}
		return positions;
	}

	private addHoverEdge(): void {
		this.dataSource.entities.add({
			polyline: {
				positions: new Cesium.CallbackProperty(() => this.hoverPositions(), false),
				width: 3,
				material: Cesium.Color.WHITE,
				show: new Cesium.CallbackProperty(() => this.editing && this.hoverEdge != null, false),
			},
		});
	}

	private hoverPositions(): Cesium.Cartesian3[] {
		const edge = this.hoverEdge;
		if (!edge) {
			return [Cesium.Cartesian3.ZERO, Cesium.Cartesian3.ZERO];
		}
		if (solidConfig.mode === 'cylinder') {
			const center = solidConfig.coordinates[0];
			if (!center) {
				return [Cesium.Cartesian3.ZERO, Cesium.Cartesian3.ZERO];
			}
			const ring = this.circlePositions(center, this.currentRadius(), edge.role === 'bottom' ? this.currentBottom() : this.currentTop());
			const other = this.circlePositions(center, this.currentRadius(), edge.role === 'bottom' ? this.currentTop() : this.currentBottom());
			if (edge.role === 'side') {
				const index = edge.index % ring.length;
				return [ring[index], other[index]];
			}
			const index = edge.index % ring.length;
			return [ring[index], ring[(index + 1) % ring.length]];
		}
		const points = this.footprint();
		const point = points[edge.index];
		if (!point) {
			return [Cesium.Cartesian3.ZERO, Cesium.Cartesian3.ZERO];
		}
		if (edge.role === 'side') {
			return [this.toGround(point), this.toTop(point)];
		}
		const next = points[(edge.index + 1) % points.length];
		if (!next) {
			return [Cesium.Cartesian3.ZERO, Cesium.Cartesian3.ZERO];
		}
		return edge.role === 'top' ? [this.toTop(point), this.toTop(next)] : [this.toGround(point), this.toGround(next)];
	}

	private addLiveEdge(getPositions: () => Cesium.Cartesian3[], role?: 'top' | 'bottom'): void {
		const entity = this.dataSource.entities.add({
			name: role === 'top' ? 'solid-ring-top' : role === 'bottom' ? 'solid-ring-bottom' : 'solid-survey',
			polyline: {
				positions: new Cesium.CallbackProperty(() => getPositions(), false),
				width: 2,
				material: CAGE,
			},
		});
		if (role) {
			(entity as Cesium.Entity & { ringRole?: 'top' | 'bottom' }).ringRole = role;
		}
	}

	private addLiftHandle(): void {
		if (solidConfig.stage !== 'done' || !this.editing) {
			return;
		}
		const pose = () => this.arrowPose();
		const orientation = new Cesium.CallbackProperty(() => pose()?.orientation ?? Cesium.Quaternion.IDENTITY, false);
		const addPart = (getPosition: () => Cesium.Cartesian3, length: () => number, topRadius: () => number, bottomRadius: () => number) => {
			this.dataSource.entities.add({
				name: 'solid-lift',
				position: new Cesium.CallbackPositionProperty(getPosition, false),
				orientation,
				cylinder: {
					length: new Cesium.CallbackProperty(length, false),
					topRadius: new Cesium.CallbackProperty(topRadius, false),
					bottomRadius: new Cesium.CallbackProperty(bottomRadius, false),
					material: LIFT_COLOR,
				},
			});
		};
		addPart(
			() => pose()?.center ?? Cesium.Cartesian3.ZERO,
			() => pose()?.shaft ?? 1,
			() => pose()?.radius ?? 0.4,
			() => pose()?.radius ?? 0.4,
		);
		addPart(
			() => pose()?.top ?? Cesium.Cartesian3.ZERO,
			() => pose()?.head ?? 1,
			() => 0,
			() => pose()?.headRadius ?? 1,
		);
		addPart(
			() => pose()?.bottom ?? Cesium.Cartesian3.ZERO,
			() => pose()?.head ?? 1,
			() => pose()?.headRadius ?? 1,
			() => 0,
		);
	}

	/** 箭头沿当地垂直方向，长度按柱高取米，透视和绕飞会改变它在屏幕上的方向和大小。 */
	private arrowPose(): {
		center: Cesium.Cartesian3;
		orientation: Cesium.Quaternion;
		shaft: number;
		head: number;
		radius: number;
		headRadius: number;
		top: Cesium.Cartesian3;
		bottom: Cesium.Cartesian3;
	} | null {
		const center = this.liftPosition();
		if (Cesium.Cartesian3.equalsEpsilon(center, Cesium.Cartesian3.ZERO, Cesium.Math.EPSILON6)) {
			return null;
		}
		const body = Math.max(this.currentTop() - this.currentBottom(), 1);
		const head = body * 0.1;
		const shaft = Math.max(body * 0.26, 0.5);
		const headRadius = Math.max(body * 0.028, 0.8);
		const radius = headRadius * 0.38;
		const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(center, new Cesium.Cartesian3());
		const rotation = Cesium.Matrix4.getMatrix3(Cesium.Transforms.eastNorthUpToFixedFrame(center), new Cesium.Matrix3());
		const orientation = Cesium.Quaternion.fromRotationMatrix(rotation);
		const offset = (shaft + head) / 2;
		return {
			center,
			orientation,
			shaft,
			head,
			radius,
			headRadius,
			top: Cesium.Cartesian3.add(center, Cesium.Cartesian3.multiplyByScalar(up, offset, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
			bottom: Cesium.Cartesian3.add(center, Cesium.Cartesian3.multiplyByScalar(up, -offset, new Cesium.Cartesian3()), new Cesium.Cartesian3()),
		};
	}

	private liftPosition(): Cesium.Cartesian3 {
		const height = (this.currentBottom() + this.currentTop()) / 2;
		if (solidConfig.mode === 'cylinder') {
			const center = solidConfig.coordinates[0];
			return center ? Cesium.Cartesian3.fromDegrees(center.longitude, center.latitude, height) : Cesium.Cartesian3.ZERO;
		}
		const points = this.footprint();
		if (points.length === 0) {
			return Cesium.Cartesian3.ZERO;
		}
		const longitude = points.reduce((sum, point) => sum + point.longitude, 0) / points.length;
		const latitude = points.reduce((sum, point) => sum + point.latitude, 0) / points.length;
		return Cesium.Cartesian3.fromDegrees(longitude, latitude, height);
	}

	private pickLift(position: Cesium.Cartesian2): boolean {
		const hits = this.viewer.scene.drillPick(position);
		return hits.some((hit) => (hit as { id?: Cesium.Entity }).id?.name === 'solid-lift');
	}

	private addLiveHeightLabel(getPosition: () => Cesium.Cartesian3): void {
		this.dataSource.entities.add({
			name: 'solid-survey',
			position: new Cesium.CallbackPositionProperty(() => getPosition(), false),
			label: {
				text: new Cesium.CallbackProperty(() => `${(this.currentTop() - this.currentBottom()).toFixed(1)} m`, false),
				show: new Cesium.CallbackProperty(() => solidConfig.stage === 'height' || this.editing, false),
				font: '16px sans-serif',
				fillColor: Cesium.Color.WHITE,
				outlineColor: Cesium.Color.BLACK,
				outlineWidth: 2,
				style: Cesium.LabelStyle.FILL_AND_OUTLINE,
				disableDepthTestDistance: Number.POSITIVE_INFINITY,
				horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
				pixelOffset: new Cesium.Cartesian2(8, 0),
			},
		});
	}

	containsSurvey(position: Cesium.Cartesian2): boolean {
		if (solidConfig.stage !== 'height' && solidConfig.stage !== 'done') {
			return false;
		}
		if (this.pickLift(position) || this.pickEdge(position)) {
			return true;
		}
		const hits = this.viewer.scene.drillPick(position);
		return hits.some((hit) => (hit as { id?: Cesium.Entity }).id?.name === 'solid-survey');
	}

	private dragVertex(position: Cesium.Cartesian2): void {
		if (this.heightPointer && Cesium.Cartesian2.distance(this.heightPointer, position) > 3) {
			this.ringDragged = true;
		}
		if (solidConfig.mode === 'cylinder') {
			if (!this.dragAnchor) {
				return;
			}
			const travel = Cesium.Cartesian2.subtract(position, this.dragAnchor, new Cesium.Cartesian2());
			this.liveRadius = Math.max(1, this.dragRadius + Cesium.Cartesian2.dot(travel, this.dragScreenUp) * this.dragAxisScale);
			this.viewer.scene.requestRender();
			return;
		}
		const offset = this.footprintOffset(position);
		if (!offset || !this.dragOriginPoints || !this.livePoints) {
			return;
		}
		const apply = (index: number) => {
			const source = this.dragOriginPoints?.[index];
			if (!source || !this.livePoints) {
				return;
			}
			const start = Cesium.Cartesian3.fromDegrees(source.longitude, source.latitude, this.currentBottom());
			const moved = Cesium.Cartesian3.add(start, offset, new Cesium.Cartesian3());
			const cartographic = Cesium.Cartographic.fromCartesian(moved);
			this.livePoints[index] = {
				longitude: Cesium.Math.toDegrees(cartographic.longitude),
				latitude: Cesium.Math.toDegrees(cartographic.latitude),
			};
		};
		if (this.edgeDrag === 'bottom') {
			const count = this.dragOriginPoints.length;
			apply(this.dragIndex % count);
			apply((this.dragIndex + 1) % count);
		} else {
			apply(this.dragIndex);
		}
		this.refreshGroundFootprint();
		this.viewer.scene.requestRender();
	}

	/** 贴地多边形是 GroundPrimitive，只改坐标不会重画，拖边时直接换一份新的轮廓。 */
	private refreshGroundFootprint(): void {
		const positions = this.footprint().map((point) => Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude));
		if (positions.length < 3) {
			return;
		}
		if (this.groundFill?.polygon) {
			this.groundFill.polygon.hierarchy = new Cesium.ConstantProperty(new Cesium.PolygonHierarchy(positions));
		}
		if (this.groundOutline?.polyline) {
			this.groundOutline.polyline.positions = new Cesium.ConstantProperty([...positions, positions[0]]);
		}
	}

	/** 圆柱竖边按半径方向的屏幕位移改半径，按下时半径不变。 */
	private captureRadiusAxis(index: number): void {
		const centerPoint = solidConfig.coordinates[0];
		if (!centerPoint) {
			return;
		}
		const height = (this.currentBottom() + this.currentTop()) / 2;
		const center = Cesium.Cartesian3.fromDegrees(centerPoint.longitude, centerPoint.latitude, height);
		const ring = this.circlePositions(centerPoint, Math.max(this.currentRadius(), 1), height);
		const point = ring[index % ring.length];
		this.dragRadius = this.currentRadius();
		const outward = Cesium.Cartesian3.subtract(point, center, new Cesium.Cartesian3());
		const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(point, new Cesium.Cartesian3());
		const vertical = Cesium.Cartesian3.multiplyByScalar(up, Cesium.Cartesian3.dot(outward, up), new Cesium.Cartesian3());
		Cesium.Cartesian3.subtract(outward, vertical, outward);
		if (Cesium.Cartesian3.magnitude(outward) < 0.1) {
			this.dragScreenUp = new Cesium.Cartesian2(1, 0);
			this.dragAxisScale = this.metersPerPixel();
			return;
		}
		Cesium.Cartesian3.normalize(outward, outward);
		const beyond = Cesium.Cartesian3.add(point, Cesium.Cartesian3.multiplyByScalar(outward, 30, new Cesium.Cartesian3()), new Cesium.Cartesian3());
		this.captureScreenAxis(point, beyond, 30);
	}

	/** 多边形的竖边移动对应顶点，底边平移两端点，顶面和地面测区用同一组坐标。 */
	private captureFootprintDrag(edge: { role: 'bottom' | 'side'; index: number }): void {
		const points = this.footprint();
		const point = points[edge.index];
		if (!point) {
			return;
		}
		const anchor = edge.role === 'bottom' ? this.ringPoint({ role: 'bottom', index: edge.index }) : this.edgeMidpoint(point);
		this.dragOriginPoints = points.map((item) => ({ longitude: item.longitude, latitude: item.latitude }));
		const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(anchor, new Cesium.Cartesian3());
		this.dragPlane = Cesium.Plane.fromPointNormal(anchor, up);
		const ray = this.dragAnchor ? this.viewer.camera.getPickRay(this.dragAnchor) : undefined;
		const hit = ray && Cesium.IntersectionTests.rayPlane(ray, this.dragPlane);
		this.dragPlanePoint = hit && ray && Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(hit, ray.origin, new Cesium.Cartesian3()), ray.direction) > 0 ? hit : Cesium.Cartesian3.clone(anchor);
	}

	private footprintOffset(position: Cesium.Cartesian2): Cesium.Cartesian3 | null {
		if (!this.dragPlane || !this.dragPlanePoint) {
			return null;
		}
		const ray = this.viewer.camera.getPickRay(position);
		if (!ray) {
			return null;
		}
		const hit = Cesium.IntersectionTests.rayPlane(ray, this.dragPlane);
		if (!hit || Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(hit, ray.origin, new Cesium.Cartesian3()), ray.direction) <= 0) {
			return null;
		}
		return Cesium.Cartesian3.subtract(hit, this.dragPlanePoint, new Cesium.Cartesian3());
	}

	private captureScreenAxis(origin: Cesium.Cartesian3, beyond: Cesium.Cartesian3, meters: number): void {
		const start = this.viewer.scene.cartesianToCanvasCoordinates(origin);
		const end = this.viewer.scene.cartesianToCanvasCoordinates(beyond);
		if (!start || !end) {
			this.dragScreenUp = new Cesium.Cartesian2(1, 0);
			this.dragAxisScale = this.metersPerPixel();
			return;
		}
		const screen = Cesium.Cartesian2.subtract(end, start, new Cesium.Cartesian2());
		const pixels = Cesium.Cartesian2.magnitude(screen);
		if (pixels < 4) {
			this.dragScreenUp = new Cesium.Cartesian2(1, 0);
			this.dragAxisScale = this.metersPerPixel();
			return;
		}
		this.dragScreenUp = Cesium.Cartesian2.divideByScalar(screen, pixels, screen);
		this.dragAxisScale = meters / pixels;
	}

	private updateHover(position: Cesium.Cartesian2): void {
		if (this.pickLift(position)) {
			if (this.hoverEdge) {
				this.hoverEdge = null;
				this.viewer.scene.requestRender();
			}
			this.viewer.canvas.style.cursor = 'ns-resize';
			return;
		}
		const edge = this.pickEdge(position);
		const changed = edge?.role !== this.hoverEdge?.role || edge?.index !== this.hoverEdge?.index;
		this.hoverEdge = edge;
		this.viewer.canvas.style.cursor = !edge ? 'default' : edge.role === 'side' ? 'move' : 'ns-resize';
		if (changed) {
			this.viewer.scene.requestRender();
		}
	}

	/** 中心箭头拖动时顶底一起平移，柱高不变，松手后再重算航线。 */
	private dragLift(position: Cesium.Cartesian2): void {
		if (this.heightPointer && Cesium.Cartesian2.distance(this.heightPointer, position) > 3) {
			this.ringDragged = true;
		}
		const height = Math.max(0.5, this.liftTop - this.liftBottom);
		const bottom = Cesium.Math.clamp(this.liftBottom + (this.heightAnchorY - position.y) * this.metersPerPixel(), -500, 8000);
		this.liveBottom = bottom;
		this.liveTop = bottom + height;
		this.viewer.scene.requestRender();
	}

	private dragRing(position: Cesium.Cartesian2): void {
		if (this.heightPointer && Cesium.Cartesian2.distance(this.heightPointer, position) > 3) {
			this.ringDragged = true;
			this.heightMoved = true;
		}
		const next = this.draggedRingHeight(position);
		if (next == null) {
			return;
		}
		if (this.edgeDrag === 'top') {
			this.liveTop = Cesium.Math.clamp(next, this.liveBottom + 0.5, this.liveBottom + 1500);
		} else {
			this.liveBottom = Cesium.Math.clamp(next, this.liveTop - 1500, this.liveTop - 0.5);
		}
		this.viewer.scene.requestRender();
	}

	/** 以上下方向在屏幕上的投影计量，边跟着光标走，按下的那一帧不改高度。 */
	private captureRingAxis(edge: { role: 'top' | 'bottom'; index: number }): void {
		const point = this.ringPoint(edge);
		const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(point, new Cesium.Cartesian3());
		const raised = Cesium.Cartesian3.add(point, Cesium.Cartesian3.multiplyByScalar(up, 30, new Cesium.Cartesian3()), new Cesium.Cartesian3());
		const origin = this.viewer.scene.cartesianToCanvasCoordinates(point);
		const above = this.viewer.scene.cartesianToCanvasCoordinates(raised);
		if (!origin || !above) {
			this.dragScreenUp = new Cesium.Cartesian2(0, -1);
			this.dragAxisScale = this.metersPerPixel();
			return;
		}
		const screenUp = Cesium.Cartesian2.subtract(above, origin, new Cesium.Cartesian2());
		const pixels = Cesium.Cartesian2.magnitude(screenUp);
		if (pixels < 4) {
			this.dragScreenUp = new Cesium.Cartesian2(0, -1);
			this.dragAxisScale = this.metersPerPixel();
			return;
		}
		this.dragScreenUp = Cesium.Cartesian2.divideByScalar(screenUp, pixels, screenUp);
		this.dragAxisScale = 30 / pixels;
	}

	private ringPoint(edge: { role: 'top' | 'bottom'; index: number }): Cesium.Cartesian3 {
		const height = edge.role === 'bottom' ? this.currentBottom() : this.currentTop();
		if (solidConfig.mode === 'cylinder') {
			const center = solidConfig.coordinates[0];
			const ring = this.circlePositions(center, this.currentRadius(), height);
			const next = ring[(edge.index + 1) % ring.length];
			return Cesium.Cartesian3.midpoint(ring[edge.index], next, new Cesium.Cartesian3());
		}
		const points = this.footprint();
		const current = points[edge.index];
		const next = points[(edge.index + 1) % points.length];
		const start = Cesium.Cartesian3.fromDegrees(current.longitude, current.latitude, height);
		const end = Cesium.Cartesian3.fromDegrees(next.longitude, next.latitude, height);
		return Cesium.Cartesian3.midpoint(start, end, new Cesium.Cartesian3());
	}

	private draggedRingHeight(position: Cesium.Cartesian2): number | null {
		if (!this.dragAnchor) {
			return this.absoluteHeightFromScreen(position);
		}
		const travel = Cesium.Cartesian2.subtract(position, this.dragAnchor, new Cesium.Cartesian2());
		const origin = this.edgeDrag === 'bottom' ? this.dragPlaneBottom : this.dragPlaneTop;
		return origin + Cesium.Cartesian2.dot(travel, this.dragScreenUp) * this.dragAxisScale;
	}

	private absoluteHeightFromScreen(position: Cesium.Cartesian2): number | null {
		if (!this.heightAnchorSet) {
			this.heightAnchorY = position.y;
			this.heightAnchorMeters = this.edgeDrag === 'bottom' ? this.liveBottom : this.liveTop;
			this.heightAnchorSet = true;
			return null;
		}
		return this.heightAnchorMeters + (this.heightAnchorY - position.y) * this.metersPerPixel();
	}

	private pickEdge(position: Cesium.Cartesian2): { role: 'top' | 'bottom' | 'side'; index: number } | null {
		if (solidConfig.stage !== 'height' && solidConfig.stage !== 'done') {
			return null;
		}
		let best: { role: 'top' | 'bottom' | 'side'; index: number; distance: number } | null = null;
		const consider = (role: 'top' | 'bottom' | 'side', index: number, positions: Cesium.Cartesian3[]) => {
			const distance = this.screenDistanceToPolyline(position, positions);
			if (distance == null || distance > 10) {
				return;
			}
			if (!best || distance < best.distance) {
				best = { role, index, distance };
			}
		};
		if (solidConfig.mode === 'cylinder') {
			const center = solidConfig.coordinates[0];
			if (!center || this.currentRadius() <= 0) {
				return null;
			}
			const top = this.circlePositions(center, this.currentRadius(), this.currentTop());
			const bottom = this.circlePositions(center, this.currentRadius(), this.currentBottom());
			for (let index = 0; index < top.length; index++) {
				consider('top', index, [top[index], top[(index + 1) % top.length]]);
				consider('bottom', index, [bottom[index], bottom[(index + 1) % bottom.length]]);
			}
			for (let index = 0; index < bottom.length; index += 8) {
				consider('side', index, [bottom[index], top[index]]);
			}
		} else {
			const points = this.footprint();
			if (points.length < 3) {
				return null;
			}
			for (let index = 0; index < points.length; index++) {
				const next = (index + 1) % points.length;
				consider('top', index, [this.toTop(points[index]), this.toTop(points[next])]);
				consider('bottom', index, [this.toGround(points[index]), this.toGround(points[next])]);
				consider('side', index, [this.toGround(points[index]), this.toTop(points[index])]);
			}
		}
		return best ? { role: best.role, index: best.index } : null;
	}

	private screenDistanceToPolyline(position: Cesium.Cartesian2, positions: Cesium.Cartesian3[]): number | null {
		let best: number | null = null;
		for (let index = 1; index < positions.length; index++) {
			const start = this.viewer.scene.cartesianToCanvasCoordinates(positions[index - 1]);
			const end = this.viewer.scene.cartesianToCanvasCoordinates(positions[index]);
			if (!start || !end) {
				continue;
			}
			const distance = distanceToSegment(position, start, end);
			if (best == null || distance < best) {
				best = distance;
			}
		}
		return best;
	}

	private setCameraEnabled(enabled: boolean): void {
		const controller = this.viewer.scene.screenSpaceCameraController;
		if (!enabled) {
			this.cameraInputEnabled = controller.enableInputs;
			controller.enableInputs = false;
			return;
		}
		controller.enableInputs = this.cameraInputEnabled;
	}

	private edgeMidpoint(point: { longitude: number; latitude: number }): Cesium.Cartesian3 {
		const bottom = this.toGround(point);
		const top = this.toTop(point);
		return Cesium.Cartesian3.midpoint(bottom, top, new Cesium.Cartesian3());
	}

	private addEdge(positions: Cesium.Cartesian3[], clampToGround: boolean): void {
		if (positions.length < 2) {
			return;
		}
		this.dataSource.entities.add({
			polyline: {
				positions,
				width: 5,
				material: EDGE,
				clampToGround,
			},
		});
	}

	private addVertices(positions: Cesium.Cartesian3[], clampToGround: boolean): void {
		for (let index = 0; index < positions.length; index++) {
			this.dataSource.entities.add({
				position: positions[index],
				point: {
					pixelSize: 8,
					color: Cesium.Color.WHITE.withAlpha(0.8),
					outlineWidth: 1,
					outlineColor: Cesium.Color.WHITE,
					heightReference: clampToGround ? Cesium.HeightReference.CLAMP_TO_GROUND : Cesium.HeightReference.NONE,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
				},
			});
		}
	}

	private addDistances(positions: Cesium.Cartesian3[]): void {
		for (let index = 1; index < positions.length; index++) {
			const start = Cesium.Cartographic.fromCartesian(positions[index - 1]);
			const end = Cesium.Cartographic.fromCartesian(positions[index]);
			const geodesic = new Cesium.EllipsoidGeodesic(start, end);
			const middle = Cesium.Cartographic.toCartesian(geodesic.interpolateUsingFraction(0.5));
			this.dataSource.entities.add({
				position: middle,
				label: {
					text: `${geodesic.surfaceDistance.toFixed(2)}米`,
					font: '14px sans-serif',
					fillColor: Cesium.Color.WHITE,
					showBackground: true,
					backgroundColor: Cesium.Color.BLACK.withAlpha(0.5),
					heightReference: solidConfig.stage === 'base' ? Cesium.HeightReference.CLAMP_TO_GROUND : Cesium.HeightReference.NONE,
					disableDepthTestDistance: Number.POSITIVE_INFINITY,
					horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
					verticalOrigin: Cesium.VerticalOrigin.CENTER,
					pixelOffset: new Cesium.Cartesian2(0, -20),
				},
			});
		}
	}

	private addHeightLabel(position: Cesium.Cartesian3): void {
		this.dataSource.entities.add({
			position,
			label: {
				text: `${solidBodyHeight().toFixed(1)} m`,
				font: '16px sans-serif',
				fillColor: Cesium.Color.WHITE,
				showBackground: true,
				backgroundColor: Cesium.Color.BLACK.withAlpha(0.5),
				disableDepthTestDistance: Number.POSITIVE_INFINITY,
				pixelOffset: new Cesium.Cartesian2(0, -24),
			},
		});
	}

	private shapeCenter(): Cesium.Cartesian3 | null {
		const points = this.volumePoints(solidBodyHeight());
		if (points.length === 0) {
			return null;
		}
		return Cesium.BoundingSphere.fromPoints(points).center;
	}

	private volumePoints(extraHeight: number): Cesium.Cartesian3[] {
		if (solidConfig.mode === 'cylinder') {
			const center = solidConfig.coordinates[0];
			if (!center || solidConfig.radius <= 0) {
				return [];
			}
			return [
				...this.circlePositions(center, solidConfig.radius, solidConfig.bottomAsl),
				...this.circlePositions(center, solidConfig.radius, solidConfig.bottomAsl + extraHeight),
			];
		}
		return solidConfig.coordinates.flatMap((point) => [
			this.toGround(point),
			Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude, solidConfig.bottomAsl + extraHeight),
		]);
	}
}

function distanceToSegment(point: Cesium.Cartesian2, start: Cesium.Cartesian2, end: Cesium.Cartesian2): number {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const lengthSquared = dx * dx + dy * dy;
	if (lengthSquared < 1) {
		return Cesium.Cartesian2.distance(point, start);
	}
	const ratio = Cesium.Math.clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1);
	return Math.hypot(point.x - (start.x + dx * ratio), point.y - (start.y + dy * ratio));
}

function positiveHeight(heights: number[]): number {
	const usable = heights.filter((height) => Number.isFinite(height) && height > 1);
	return usable.length > 0 ? Math.max(...usable) : 0;
}

/** 取已加载地形里最高的一点，让整个底面落在地面上，而不是钻进地形。 */
function highestLoadedGround(viewer: Cesium.Viewer, points: Array<{ longitude: number; latitude: number }>): number | null {
	const heights: number[] = [];
	for (const point of points) {
		const height = viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(point.longitude, point.latitude));
		if (height != null && Number.isFinite(height) && height > 1) {
			heights.push(height);
		}
	}
	return heights.length > 0 ? Math.max(...heights) : null;
}

async function highestSampledGround(viewer: Cesium.Viewer, points: Array<{ longitude: number; latitude: number }>): Promise<number | null> {
	const cartographics = points.map((point) => Cesium.Cartographic.fromDegrees(point.longitude, point.latitude));
	try {
		const sampled = await Cesium.sampleTerrainMostDetailed(viewer.terrainProvider, cartographics);
		const height = positiveHeight(sampled.map((item) => item.height));
		return height > 1 ? height : highestLoadedGround(viewer, points);
	} catch {
		return highestLoadedGround(viewer, points);
	}
}

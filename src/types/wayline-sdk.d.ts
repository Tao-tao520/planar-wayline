declare module '@wayline/cesiumRuntime.js' {
	export function configureCesium(namespace: unknown): void;
}

declare module '@wayline/useSlope.js' {
	export const inclinedDefaults: {
		distance: number;
		side: number;
		forward: number;
		speed: number;
		transitSpeed: number;
		clearance: number;
		vertical: boolean;
		flip: boolean;
		climb: string;
		shooting: string;
		finish: string;
		east: number;
		north: number;
		up: number;
		x: number;
		y: number;
		z: number;
	};
	export function inclinedGsdFactor(camera: {
		sensorWidthMm: number;
		sensorHeightMm: number;
		imageWidthPx: number;
		imageHeightPx: number;
		focalLengthMm: number;
	}): number;
	export function slopeCaptureSpacing(params: { cameras: Array<{ minShootIntervalSec: number }> }): { spacing: number; photo: number };
	export function planInclinedRoute(vertices: unknown[], home: unknown, params: Record<string, unknown>): {
		face: unknown[];
		frame: unknown;
		path: unknown[];
		strips: unknown[][];
		spacing: number;
		area: number;
		distance: number;
		duration: number;
		photos: number;
		mission: unknown;
	};
	export function inclinedRectangle(start: unknown, end: unknown, angle: number, width: number): unknown[];
	export function planSlopeRoute(route: unknown, vertices: unknown[], options?: Record<string, unknown>): { slopeMission: unknown };
}

declare module '@wayline/useRoute.js' {
	export function createRoute(type: string, options: Record<string, unknown>): Record<string, unknown>;
}

declare module '@wayline/aircraft.config.js' {
	export function slopeLenses(model: string, payload?: string): Array<{ id: string; minShootIntervalSec: number; sensorWidthMm: number; sensorHeightMm: number; imageWidthPx: number; imageHeightPx: number; focalLengthMm: number }>;
	export function getDroneProfile(model: string): { maxSpeed: number } | undefined;
	export function supportsSpatialSurvey(model: string): boolean;
}

declare module '@wayline/useGeometric.js' {
	export function planGeometricRoute(box: unknown, params?: Record<string, unknown>): {
		distanceM: number;
		durationSec: number;
		photos: number;
		entry: Array<{ lng: number; lat: number; ellipsoidHeightM: number }>;
		waypoints: Array<{ lng: number; lat: number; ellipsoidHeightM: number }>;
	};
}

declare module '@wayline/core/djiGeometricImport.js' {
	export function parseGeometricKmz(templateXml: string, executionXml: string, name?: string): {
		geometricImport: {
			base: Array<{ lng: number; lat: number; altitude: number }>;
			height: number;
			surfaceDistance: number;
			direction: 'horizontal' | 'vertical';
			includeTop: boolean;
			speed: number;
			startPosition: 'top' | 'bottom';
			finish: string;
			transitSpeed: number;
			side?: number;
			forward?: number;
			coverage: number;
			offset: number;
			shootType: 'time' | 'distance';
		};
		takeoffPoint?: { lng: number; lat: number; altitude: number };
	} | null;
}

declare module '@wayline/core/geometricRouteTube.js' {
	export function addGeometricRouteTube(scene: unknown, path: unknown[], radius: number, opacity?: number): () => void;
}

declare module '@wayline/core/inclinedAxes.js' {
	export function createInclinedAxes(viewer: unknown): {
		pick(pixel: { x: number; y: number }): { axis: 'east' | 'north' | 'up'; kind: 'rotate' | 'translate'; direction: { x: number; y: number } } | undefined;
		hover(handle?: { axis: 'east' | 'north' | 'up'; kind: 'rotate' | 'translate' }): void;
		setFrame(frame?: unknown): void;
		destroy(): void;
	};
}

declare module '@wayline/core/djiGeometricExport.js' {
	export function exportGeometricKmz(route: {
		waypointAircraftModel?: string;
		waypointPayload?: string;
		geometricImport?: unknown;
		geometricMission?: unknown;
	}): Promise<Blob>;
}

declare module '@wayline/core/djiSlopeExport.js' {
	export function exportSlopeKmz(route: unknown): Promise<Blob>;
}

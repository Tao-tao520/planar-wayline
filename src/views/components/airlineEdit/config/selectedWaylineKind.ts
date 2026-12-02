/**
 * 当前要绘制的航线类型。几何体和面状共用同一张地图。
 */
import { ref } from 'vue';
import { WAYLINE_KINDS, WaylineKindId } from './devices';

const STORAGE_KEY = 'planarWaylineKind';

export const selectedWaylineKind = ref<WaylineKindId>(readStoredKind());

export function selectWaylineKind(kindId: WaylineKindId): void {
	if (!WAYLINE_KINDS.some((item) => item.id === kindId)) {
		return;
	}
	selectedWaylineKind.value = kindId;
	sessionStorage.setItem(STORAGE_KEY, kindId);
}

function readStoredKind(): WaylineKindId {
	if (typeof sessionStorage === 'undefined') {
		return 'planar';
	}
	const stored = sessionStorage.getItem(STORAGE_KEY);
	if (stored && WAYLINE_KINDS.some((item) => item.id === stored)) {
		return stored as WaylineKindId;
	}
	return 'planar';
}

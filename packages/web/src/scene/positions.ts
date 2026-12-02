import * as THREE from "three";

/** Live world positions of characters (updated every frame), so links and labels can follow them. Key "em" is the EM. */
export const positions = new Map<string, THREE.Vector3>();

/** The character under the pointer, set by the characters' hit boxes (no React state, read every frame). */
export const hover: { key: string | null } = { key: null };

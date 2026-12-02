import * as THREE from "three";

/** Live world positions of characters (updated every frame), so links can follow them. Key "em" is the EM. */
export const positions = new Map<string, THREE.Vector3>();

import { createDefaultLayout, FURNITURE_TYPES, THEMES, type ThemeId } from "@claude-office/shared";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ambientOn, blinkScale, REDUCED_WALK_MS } from "../src/scene/ambientRules.ts";
import { animateKit, resetKit } from "../src/scene/kit.ts";
import { edgeSpots, roomFloor, roomWall, SCENE_ENV } from "../src/scene/sceneEnv.ts";
import { buildFurniture } from "../src/scene/themedFurniture.ts";
import { buildLook, themedShirt, vikingHair } from "../src/scene/themedLook.ts";
import { buildRoomDecor } from "../src/scene/themedRoom.ts";

const office = createDefaultLayout();
const em = office.rooms.find((r) => r.id === "em-office")!;

describe("room colours per theme", () => {
  it("a default room takes the theme's floor, unless the EM recoloured it", () => {
    expect(roomFloor(em, "modern")).toBe(em.floorColor);
    expect(roomFloor(em, "renaissance")).toBe("#e4ddd0");
    expect(roomFloor({ ...em, floorColor: "#123456" }, "renaissance")).toBe("#123456");
    expect(roomFloor({ id: "my-room", floorColor: "#222222" }, "fantasy")).toBe("#222222");
  });
  it("walls take the theme's colour unless the room has its own", () => {
    expect(roomWall(em, "vikings")).toBe(SCENE_ENV.vikings.wall);
    expect(roomWall({ id: "x", wallColor: "#abcdef" }, "vikings")).toBe("#abcdef");
  });
  it("every theme has a floor for every default room", () => {
    for (const t of THEMES.filter((t) => t !== "modern")) for (const r of office.rooms) expect(SCENE_ENV[t].floors?.[r.id], `${t} ${r.id}`).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("trees stay outside the office, whatever its size", () => {
    const inside = (x: number, z: number, w: number, d: number) => x >= 0 && x <= w && z >= 0 && z <= d;
    for (const [w, d] of [[31, 22], [12, 10], [60, 40]]) for (const [x, z] of edgeSpots({ width: w, depth: d })) expect(inside(x, z, w, d), `${w}x${d} ${x},${z}`).toBe(false);
  });
});

describe("motion", () => {
  it("ambient effects need the setting and no reduced motion", () => {
    expect(ambientOn(true, false)).toBe(true);
    expect(ambientOn(true, true)).toBe(false);
    expect(ambientOn(false, false)).toBe(false);
  });
  it("a reduced-motion move fades out and back in within 150 ms", () => {
    expect(blinkScale(0)).toBe(1);
    expect(blinkScale(REDUCED_WALK_MS / 2)).toBe(0);
    expect(blinkScale(REDUCED_WALK_MS / 4)).toBeCloseTo(0.5);
    expect(blinkScale(REDUCED_WALK_MS)).toBe(1);
  });
});

describe("themed pieces", () => {
  const themed = THEMES.filter((t): t is Exclude<ThemeId, "modern"> => t !== "modern");
  it("every theme builds every piece of furniture", () => {
    for (const t of themed)
      for (const type of FURNITURE_TYPES) {
        const { group } = buildFurniture(t, type);
        let meshes = 0;
        group.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes++));
        expect(meshes, `${t} ${type}`).toBeGreaterThan(0);
      }
  });
  it("braziers and candles flicker, holograms spin, and both rest when ambient is off", () => {
    const brazier = buildFurniture("vikings", "lamp");
    expect(brazier.kit.flames).toHaveLength(1);
    animateKit(brazier.kit, 1.3, 0.05);
    expect(brazier.kit.flames[0].pl.intensity).not.toBe(6);
    resetKit(brazier.kit);
    expect(brazier.kit.flames[0].pl.intensity).toBe(6);
    const holo = buildFurniture("futuristic", "meeting-table");
    expect(holo.kit.spinners).toHaveLength(1);
    animateKit(holo.kit, 1, 0.5);
    expect(holo.kit.spinners[0].o.rotation.y).toBeCloseTo(0.3);
    expect(buildFurniture("renaissance", "server-rack").kit.spinners).toHaveLength(3);
  });
  it("the editor's sofa and rug colour carries into the themes", () => {
    const colours = (g: THREE.Object3D) => {
      const out: string[] = [];
      g.traverse((o) => (o as THREE.Mesh).isMesh && out.push("#" + ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()));
      return out;
    };
    for (const t of themed) expect(colours(buildFurniture(t, "sofa", 0, "#123456").group), t).toContain("#123456");
  });
  it("rooms get their theme's details", () => {
    const count = (t: ThemeId) => buildRoomDecor(t, em, roomFloor(em, t)).children.length;
    expect(count("modern")).toBe(0);
    for (const t of themed) expect(count(t), t).toBeGreaterThan(4);
  });
  it("outfits change per theme", () => {
    expect(buildLook("modern", { accessory: "glasses", shirt: "#3b82f6", hair: "#1f2937", opacity: 1, isEm: false, reviewer: false })).toBeNull();
    const wizard = buildLook("fantasy", { accessory: "none", shirt: "#3b82f6", hair: "#1f2937", opacity: 1, isEm: false, reviewer: true })!;
    expect(wizard.head.children.some((o) => (o as THREE.Mesh).geometry?.type === "ConeGeometry")).toBe(true);
    expect(vikingHair("#1f2937")).toBe("#3a2a1c");
    expect(themedShirt("futuristic", "#ffffff")).not.toBe("#ffffff");
    expect(themedShirt("vikings", "#ffffff")).toBe("#ffffff");
  });
});

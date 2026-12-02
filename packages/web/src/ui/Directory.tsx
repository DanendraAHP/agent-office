// The Directory: Roster, Skills, Tools and MCP servers, split with a live view of the office.
import { roomForRole, scriptToolName } from "@claude-office/shared";
import { useEffect, useMemo, useState } from "react";
import { OfficeCanvas, type CameraFocus } from "../scene/Office.tsx";
import { closeDirectory, loadCatalog, useLayout, useStore, type DirectorySection } from "../store.ts";
import { ExportDialog, KNOWN_TOOLS, RosterSection, SyncDialog } from "./Roster.tsx";
import { SkillsSection } from "./Skills.tsx";
import { ToolsSection } from "./Tools.tsx";

const SECTIONS: Array<{ id: DirectorySection; label: string }> = [
  { id: "roster", label: "Roster" },
  { id: "skills", label: "Skills" },
  { id: "tools", label: "Tools" },
  { id: "mcp", label: "MCP servers" },
];

export function Directory() {
  const section = useStore((s) => s.directorySection);
  const roster = useStore((s) => s.roster);
  const catalog = useStore((s) => s.catalog);
  const project = useStore((s) => (s.floorId ? (s.office?.floors[s.floorId]?.cwd ?? null) : null));
  const set = useStore((s) => s.set);
  const [dialog, setDialog] = useState<"sync" | "export" | null>(null);

  // Skills and tools depend on the selected floor's project.
  useEffect(() => {
    void loadCatalog();
  }, [project]);

  const counts = useMemo(() => {
    const tools = new Set<string>([...KNOWN_TOOLS, ...(catalog?.scripts ?? []).map((t) => t.name)]);
    const mcp = new Set<string>();
    for (const t of roster?.templates ?? []) {
      (t.mcpServers ?? []).forEach((x) => mcp.add(x));
      (t.tools?.add ?? []).filter((x) => !scriptToolName(x) && !x.startsWith("mcp__plugin_claude-office")).forEach((x) => tools.add(x));
    }
    return { roster: roster?.templates.length ?? 0, skills: catalog?.skills.length ?? 0, tools: tools.size, mcp: mcp.size };
  }, [roster, catalog]);

  // The roster editor stays mounted while the EM visits other sections, so an unsaved agent survives.
  const go = (id: DirectorySection) => id !== section && set({ directorySection: id, directoryReturn: null });

  return (
    <div className={`directory${section === "tools" ? " wide" : ""}`}>
      <nav className="dir-rail" aria-label="Directory">
        <div className="dir-label">DIRECTORY</div>
        {SECTIONS.map((s) => (
          <button key={s.id} className={`dir-item${section === s.id ? " on" : ""}`} aria-current={section === s.id ? "page" : undefined} onClick={() => go(s.id)}>
            {s.label}
            <span className="n">{counts[s.id]}</span>
          </button>
        ))}
        <div className="dir-foot">
          <button className="dir-link" onClick={() => setDialog("sync")}>
            Sync to Claude Code
          </button>
          <button className="dir-link" onClick={() => setDialog("export")}>
            Export plugin
          </button>
          <button className="dir-link back" onClick={() => closeDirectory()}>
            ⇤ Back to office <kbd>Esc</kbd>
          </button>
        </div>
      </nav>
      <div className="dir-section" hidden={section !== "roster"}>
        <RosterSection onDialog={setDialog} />
      </div>
      {section === "skills" && (
        <div className="dir-section">
          <SkillsSection />
        </div>
      )}
      {section === "tools" && (
        <div className="dir-section">
          <ToolsSection />
        </div>
      )}
      {section === "mcp" && (
        <div className="dir-section">
          <ComingNext section={section} />
        </div>
      )}
      {section !== "tools" && <LiveOffice section={section} />}
      {dialog === "sync" && <SyncDialog onClose={() => setDialog(null)} />}
      {dialog === "export" && roster && <ExportDialog onClose={() => setDialog(null)} roster={roster} />}
    </div>
  );
}

function ComingNext({ section }: { section: DirectorySection }) {
  const label = SECTIONS.find((s) => s.id === section)!.label;
  return (
    <div className="dir-coming">
      <h3>{label}</h3>
      <p className="muted">
        {label} get their own page in the next update: add, test and choose which of their tools agents may use. Until then, attach them to an agent from its Capabilities in the Roster.
      </p>
    </div>
  );
}

/** The office, zoomed on the room of the agent being edited (the Library for skills). Still live: click characters, use A / D. */
function LiveOffice({ section }: { section: DirectorySection }) {
  const selected = useStore((s) => s.rosterFocus);
  const roster = useStore((s) => s.roster);
  const floor = useStore((s) => (s.floorId ? s.office?.floors[s.floorId] : undefined));
  const layout = useLayout();
  const library = section === "skills" ? layout?.rooms.find((r) => r.kind === "library") : undefined;
  const room = library ?? (layout && selected && roster ? roomForRole(layout, selected, roster.resolved) : undefined);
  const focus: CameraFocus | undefined = room ? { x: room.x + room.w / 2, z: room.z + room.d / 2, zoom: 3.2 } : undefined;
  const where = library ? `${library.name.replace(/\s+·\s+.*$/, "")} · home of Skills` : [floor?.name, room?.name.replace(/\s+·\s+.*$/, "")].filter(Boolean).join(" · ");
  return (
    <section className="live-office" aria-label="Live office">
      <OfficeCanvas focus={focus} />
      <div className="live-top">
        {where && <span className="live-pill">{where}</span>}
        <button className="live-pill push" onClick={() => closeDirectory()}>
          ⤢ Full office
        </button>
      </div>
      {section === "roster" && <div className="live-note">The preview follows the agent you're editing. Saving updates its look and seat here right away. You can still click characters and use A / D.</div>}
    </section>
  );
}

import { type ReactNode, useEffect, useRef, useState } from "react";

// One thing in the Trash: its name, where it came from, and a picture for images.
export type TrashItem = {
  id: string;
  name: string;
  // Which Timeline or Bloodline it was on, if any.
  where?: string;
  picture?: ReactNode;
  deletedAt: string;
};

// The things one module put in the Trash.
export type TrashGroup = {
  label: string;
  items: TrashItem[];
  open: (id: string) => void;
};

// The Trash page: everything in this Project's Trash, sorted by the module it
// was deleted from. Clicking a thing opens it, with Restore and Delete forever;
// its tick box picks it for Restore selected or Delete selected.
export default function Trash({
  groups,
  onEmpty,
  onDeleteSome,
  onRestoreSome,
  asking,
  back,
}: {
  // The Return button: back to the page the Trash was opened from.
  back: { label: string; go: () => void };
  // True while the box asking to confirm a delete is up.
  asking: boolean;
  groups: TrashGroup[];
  onEmpty: () => void;
  onDeleteSome: (ids: string[]) => void;
  onRestoreSome: (ids: string[]) => void;
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  // The ticks stay while the box asks, and go once it closes, either way.
  const wasAsking = useRef(false);
  useEffect(() => {
    if (wasAsking.current && !asking) setTicked(new Set());
    wasAsking.current = asking;
  }, [asking]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  // Only ticks on things still in the Trash count.
  const chosen = groups.flatMap((g) => g.items.map((i) => i.id)).filter((id) => ticked.has(id));
  const tick = (id: string) =>
    setTicked((set) => {
      const now = new Set(set);
      if (now.has(id)) now.delete(id);
      else now.add(id);
      return now;
    });
  return (
    <section className="trash-page" aria-label="Trash">
      <div className="trash-head">
        <button title="Go back to the page you came from" onClick={back.go}>Return to {back.label}</button>
        <h2>Trash</h2>
        {total > 0 && (
          <>
            <button title="Take the ticked things out of the Trash"
              disabled={!chosen.length}
              onClick={() => {
                onRestoreSome(chosen);
                setTicked(new Set());
              }}
            >
              Restore selected
            </button>
            <button title="Delete the ticked things for good (asks first)"
              disabled={!chosen.length}
              onClick={() => onDeleteSome(chosen)}
            >
              Delete selected
            </button>
            <button title="Delete everything in the Trash for good (asks first)" onClick={onEmpty}>Delete all</button>
          </>
        )}
      </div>
      {!total && <p>Trash is empty.</p>}
      {groups
        .filter((g) => g.items.length)
        .map((g) => {
          const all = g.items.every((i) => ticked.has(i.id));
          return (
            <div className="trash-group" key={g.label}>
              <h3>
                <input
                  type="checkbox"
                  aria-label={`Tick all ${g.label}`}
                  title={all ? "Untick all" : "Tick all"}
                  checked={all}
                  onChange={() =>
                    setTicked((set) => {
                      const now = new Set(set);
                      for (const i of g.items) {
                        if (all) now.delete(i.id);
                        else now.add(i.id);
                      }
                      return now;
                    })
                  }
                />
                {g.label} <span className="count">{g.items.length}</span>
              </h3>
              <ul>
                {g.items.map((item) => (
                  <li key={item.id} className={ticked.has(item.id) ? "ticked" : undefined}>
                    <input
                      type="checkbox"
                      aria-label={`Tick ${item.name}`}
                      checked={ticked.has(item.id)}
                      onChange={() => tick(item.id)}
                    />
                    <button className="item binned" onClick={() => g.open(item.id)}>
                      {item.picture}
                      <span className="label">{item.name}</span>
                      {item.where && <span className="trash-where">{item.where}</span>}
                      <span className="trash-when">
                        {new Date(item.deletedAt).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
    </section>
  );
}
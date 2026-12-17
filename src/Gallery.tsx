import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

// The Gallery page: every image in the Project, with ways to sort, find,
// size and tidy them.

export type GalleryPicture = {
  id: string;
  name: string;
  caption: string;
  tags: string;
};

type Sort = "newest" | "oldest" | "az" | "za";

// Remembered for each Project, with the category shown (null for All images,
// "" for Uncategorised) and the categories folded away.
export type GalleryPrefs = { sort: Sort; size: number; cat: string | null; closed: string[] };
export const GALLERY_DEFAULTS: GalleryPrefs = { sort: "newest", size: 120, cat: null, closed: [] };
const SORTS: [Sort, string][] = [
  ["newest", "Newest first"],
  ["oldest", "Oldest first"],
  ["az", "Name A to Z"],
  ["za", "Name Z to A"],
];
const SIZE_MIN = 80;
const SIZE_MAX = 240;

const nameOrder = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;
const byName = (a: GalleryPicture, b: GalleryPicture) =>
  nameOrder(a.name, b.name);

// Pictures (given oldest first) in the order the Gallery shows them.
export function sortPictures<P extends GalleryPicture>(pictures: P[], sort: Sort): P[] {
  if (sort === "newest") return [...pictures].reverse();
  if (sort === "az") return [...pictures].sort(byName);
  if (sort === "za") return [...pictures].sort((a, b) => byName(b, a));
  return pictures;
}

export default function Gallery<P extends GalleryPicture>({
  pictures,
  used,
  active,
  prefs,
  setPrefs,
  note,
  adding,
  addImages,
  view,
  trash,
  photo,
  category,
  file,
  picking,
  setPicking,
  onShown,
}: {
  // Oldest first, as they were added.
  pictures: P[];
  // Whether an image is in an article or on an Event Card.
  used: (id: string) => boolean;
  // The Gallery is on screen and free for keys (not under a dialog or the Desk).
  active: boolean;
  prefs: GalleryPrefs;
  setPrefs: (prefs: GalleryPrefs) => void;
  note: string;
  adding: boolean;
  addImages: () => void;
  view: (id: string) => void;
  // Moves images to the Trash, after a warning if any are in use; "done"
  // runs once they've gone.
  trash: (ids: string[], done: () => void) => void;
  photo: (picture: P) => ReactNode;
  // The category shown, if not All images: its name and what's in it.
  category: { name: string; has: (picture: P) => boolean } | null;
  // Puts a picture in a category ("" for Uncategorised), when it's dragged
  // onto one in the list.
  file: (id: string, category: string) => void;
  // While choosing images (to delete or drag): the ticked ones. Kept by the
  // page, whose list has the Delete button at the bottom.
  picking: string[] | null;
  setPicking: Dispatch<SetStateAction<string[] | null>>;
  // The pictures on show, in order, for Next and Previous in the large view.
  onShown: (ids: string[]) => void;
}) {
  const [finding, setFinding] = useState(false);
  const [findText, setFindText] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const findBox = useRef<HTMLInputElement>(null);
  // A picture being dragged to a category: its name and where the mouse is.
  const [dragging, setDragging] = useState<{ label: string; x: number; y: number } | null>(null);
  const dragEnded = useRef(false);

  const query = finding ? findText.trim().toLowerCase() : "";
  const inCategory = category ? pictures.filter(category.has) : pictures;
  let shown = inCategory.filter(
    (p) =>
      (!unusedOnly || !used(p.id)) &&
      (!query ||
        [p.name, p.caption, p.tags].some((t) => t.toLowerCase().includes(query)))
  );
  shown = sortPictures(shown, prefs.sort);
  const shownIds = shown.map((p) => p.id).join(" ");
  useEffect(() => {
    onShown(shownIds ? shownIds.split(" ") : []);
  }, [shownIds]);

  // Ctrl+F opens the find bar; Esc closes it, or stops choosing images.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (!active || document.querySelector("dialog[open]")) return;
    if (document.activeElement?.closest(".scratchpad")) return;
    if (event.altKey || event.metaKey) return;
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      setFinding(true);
      requestAnimationFrame(() => {
        findBox.current?.focus();
        findBox.current?.select();
      });
    } else if (event.key === "Escape" && finding) {
      // Only the find bar closes.
      event.preventDefault();
      closeFind();
    } else if (event.key === "Escape" && picking) {
      event.preventDefault();
      setPicking(null);
    } else if (
      event.key === "Delete" &&
      !event.ctrlKey &&
      !event.shiftKey &&
      picking?.length &&
      !(document.activeElement as HTMLElement | null)?.closest("input, textarea, select, [contenteditable=true]")
    ) {
      // Delete sends the ticked pictures to the Trash (asking first if used).
      event.preventDefault();
      const ids = picking.filter((id) => pictures.some((p) => p.id === id));
      if (ids.length) trash(ids, () => setPicking(null));
    }
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  // Leaving the Gallery stops choosing.
  useEffect(() => {
    if (!active) setPicking(null);
  }, [active]);

  function closeFind() {
    setFinding(false);
    setFindText("");
  }

  // Dragging a picture onto a category in the list files it there. It starts
  // once the mouse has moved a little, so a click still opens the picture.
  function startDrag(e: ReactPointerEvent, picture: P) {
    if (e.button !== 0 || e.shiftKey) return;
    // While choosing, a ticked picture takes the other ticked ones with it;
    // an unticked one can't be dragged.
    // Only the ones on show: hidden ones never move unseen.
    const group = picking
      ? picking.includes(picture.id)
        ? picking.filter((id) => shown.some((p) => p.id === id))
        : null
      : [picture.id];
    if (!group) return;
    const label = group.length > 1 ? `${group.length} images` : picture.name;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let on = false;
    let over: HTMLElement | null = null;
    const noSelect = (ev: Event) => ev.preventDefault();
    document.addEventListener("selectstart", noSelect);
    const mark = (el: HTMLElement | null) => {
      over?.querySelector(":scope > .category-head")?.classList.remove("drop-here");
      over = el;
      over?.querySelector(":scope > .category-head")?.classList.add("drop-here");
    };
    const moving = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        on = true;
      }
      mark(
        document
          .elementFromPoint(ev.clientX, ev.clientY)
          ?.closest<HTMLElement>("[data-gcat-drop]") ?? null
      );
      setDragging({ label, x: ev.clientX, y: ev.clientY });
    };
    const up = () => {
      window.removeEventListener("pointermove", moving);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("selectstart", noSelect);
      if (!on) return;
      dragEnded.current = true;
      setTimeout(() => (dragEnded.current = false), 0);
      const target = over?.dataset.gcatDrop;
      mark(null);
      setDragging(null);
      if (target === undefined) return;
      for (const id of group) file(id, target);
      // Filed: the choosing is done.
      if (picking) setPicking(null);
    };
    window.addEventListener("pointermove", moving);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function pick(id: string) {
    setPicking((list) =>
      list ? (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]) : list
    );
  }

  const ticked = picking?.filter((id) => pictures.some((p) => p.id === id)) ?? [];
  const allTicked = shown.length > 0 && shown.every((p) => ticked.includes(p.id));
  const filtered = !!query || unusedOnly;

  return (
    <section
      className="images gallery"
      aria-label="Gallery"
      // Shift-click is for ticking pictures, not highlighting the page.
      onMouseDown={(e) => {
        if (e.shiftKey && !(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
      }}
      style={{ "--thumb": `${prefs.size}px` } as CSSProperties}
    >
      <div className="gallery-head">
        <h2>{category ? `Gallery: ${category.name}` : "Gallery"}</h2>
        <div className="gallery-sort" role="group" aria-label="Sort by">
          <span>Sort by</span>
          {SORTS.map(([sort, label]) => (
            <button
              key={sort}
              className={prefs.sort === sort ? "on" : undefined}
              aria-pressed={prefs.sort === sort}
              onClick={() => setPrefs({ ...prefs, sort })}
            >
              {label}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={unusedOnly}
            onChange={(e) => setUnusedOnly(e.target.checked)}
          />{" "}
          Not used
        </label>
        <label title="Picture size">
          Size{" "}
          <input
            type="range"
            min={SIZE_MIN}
            max={SIZE_MAX}
            step={20}
            value={prefs.size}
            onChange={(e) => setPrefs({ ...prefs, size: Number(e.target.value) })}
          />
        </label>
        {picking ? (
          <>
            <button title={allTicked ? "Untick every image" : "Tick every image"}
              onClick={() =>
                setPicking(
                  allTicked
                    ? ticked.filter((id) => !shown.some((p) => p.id === id))
                    : [...new Set([...ticked, ...shown.map((p) => p.id)])]
                )
              }
              disabled={!shown.length}
            >
              {allTicked ? "Untick all" : "Tick all"}
            </button>
          </>
        ) : null}
        {finding && (
          <div className="find-row gallery-find">
            <input
              ref={findBox}
              aria-label="Find images"
              placeholder="Find: name, caption, tags" title="Find images by name, caption or tags (Ctrl+F)"
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
            />
            <span className="find-count">
              {query ? `${shown.length} of ${inCategory.length}` : ""}
            </span>
            <button title="Close (Esc)" aria-label="Close find" onClick={closeFind}>
              ✕
            </button>
          </div>
        )}
      </div>
      {note && <p>{note}</p>}
      {!pictures.length && <p>No images yet.</p>}
      {!!pictures.length && !inCategory.length && <p>No images in this category.</p>}
      {!!inCategory.length && !shown.length && filtered && <p>No images match.</p>}
      <ul className={picking ? "picking" : undefined}>
        {shown.map((picture) => {
          const on = ticked.includes(picture.id);
          return (
            <li key={picture.id} className={on ? "ticked" : undefined}>
              <div className="thumb">
                <button
                  className="view"
                  aria-label={picking ? `Tick ${picture.name}` : `View ${picture.name}`}
                  aria-pressed={picking ? on : undefined}
                  // The browser's own picture dragging would get in the way.
                  onDragStart={(e) => e.preventDefault()}
                  onPointerDown={(e) => startDrag(e, picture)}
                  onClick={(e) => {
                    if (dragEnded.current) return;
                    // Shift-click starts choosing, or adds to or takes from it.
                    if (e.shiftKey && !picking) setPicking([picture.id]);
                    else if (picking) pick(picture.id);
                    else view(picture.id);
                  }}
                >
                  {photo(picture)}
                </button>
                {picking && (
                  <input
                    type="checkbox"
                    className="pick-box"
                    tabIndex={-1}
                    aria-hidden="true"
                    checked={on}
                    readOnly
                  />
                )}
              </div>
              <div className="pic-name" title={picture.name}>
                {picture.name}
              </div>
            </li>
          );
        })}
      </ul>
      {dragging && (
        <div className="list-drag-ghost" style={{ left: dragging.x + 12, top: dragging.y + 8 }}>
          {dragging.label}
        </div>
      )}
      {/* Images can be dropped anywhere on the page; this shows where. */}
      <div className="gallery-drop">
        <span>Drag images here from your computer, or</span>
        <button title="Add image files from your computer" disabled={adding} onClick={addImages}>
          Add images
        </button>
      </div>
    </section>
  );
}
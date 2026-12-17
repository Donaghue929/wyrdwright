import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

// The Gallery's own categories, down the left like the Articles' ones: "All
// images", your categories A to Z (with subcategories), then Uncategorised.
// Click one to show its images. Drag a picture onto one to file it there;
// drag a category onto another to put it inside.

export type GalleryCategory = { id: string; project_id: string; name: string; parent: string };

const nameOrder = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }).compare;
const byName = (x: GalleryCategory, y: GalleryCategory) =>
  nameOrder(x.name, y.name);

// The categories a picture can be in, in list order, with how deep each sits.
export function categoryTree(cats: GalleryCategory[]) {
  const ids = new Set(cats.map((c) => c.id));
  const parentOf = (c: GalleryCategory) => (ids.has(c.parent) ? c.parent : "");
  const tree: { c: GalleryCategory; depth: number }[] = [];
  const add = (parent: string, depth: number, seen: Set<string>) => {
    for (const c of cats.filter((x) => parentOf(x) === parent).sort(byName)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      tree.push({ c, depth });
      add(c.id, depth + 1, seen);
    }
  };
  add("", 0, new Set());
  return tree;
}

// Category "id" and every category inside it.
export function withInside(cats: GalleryCategory[], id: string) {
  const all = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of cats) {
      if (all.has(c.parent) && !all.has(c.id)) {
        all.add(c.id);
        grew = true;
      }
    }
  }
  return all;
}

export default function GalleryCats({
  cats,
  pictures,
  selected,
  select,
  closed,
  setClosed,
  disabled,
  add,
  rename,
  remove,
  move,
}: {
  // This Project's categories.
  cats: GalleryCategory[];
  // The live pictures, and the category each is in.
  pictures: { id: string; category?: string | null }[];
  // The category shown: null for All images, "" for Uncategorised.
  selected: string | null;
  select: (id: string | null) => void;
  // Categories whose subcategories are folded away.
  closed: string[];
  setClosed: (closed: string[]) => void;
  disabled: boolean;
  // Makes a category named "New category" (inside "parent", if given);
  // gives its id.
  add: (parent?: string) => string;
  rename: (id: string, name: string) => void;
  // Its pictures become Uncategorised; categories inside it move up a level.
  remove: (id: string) => void;
  // Puts a category inside another ("" for the top level).
  move: (id: string, parent: string) => void;
}) {
  const [renaming, setRenaming] = useState<{ id: string; name: string; fresh?: boolean } | null>(null);
  // The right-click menu: on a category (id), or on the list (id "").
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [deleting, setDeleting] = useState<GalleryCategory | null>(null);
  const [drag, setDrag] = useState<{ id: string; label: string; x: number; y: number; over: string | null } | null>(null);
  const dragOver = useRef<string | null>(null);
  const dragEnded = useRef(false);
  const ask = useRef<HTMLDialogElement>(null);

  const ids = new Set(cats.map((c) => c.id));
  const parentOf = (c: GalleryCategory) => (ids.has(c.parent) ? c.parent : "");
  const children = (parent: string) => cats.filter((c) => parentOf(c) === parent).sort(byName);
  const catOf = (p: { category?: string | null }) => (p.category && ids.has(p.category) ? p.category : "");
  const count = (id: string): number =>
    pictures.filter((p) => catOf(p) === id).length +
    (id ? children(id).reduce((n, k) => n + count(k.id), 0) : 0);
  const isInside = (id: string, outer: string) => id !== outer && withInside(cats, outer).has(id);

  // The menu closes on a click elsewhere, Esc or scrolling.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
      }
    };
    const press = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".cat-menu")) close();
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  useEffect(() => {
    if (deleting && ask.current && !ask.current.open) ask.current.showModal();
  }, [deleting]);

  function newCategory(parent = "") {
    const id = add(parent);
    if (parent) setOpen(parent, true);
    setRenaming({ id, name: "", fresh: true });
  }

  // A blank name keeps the old one, except that a category just made and left
  // blank (or Esc) goes again.
  function finishRename(keep: boolean) {
    const r = renaming;
    if (!r) return;
    setRenaming(null);
    const name = r.name.trim();
    if (!keep || !name) {
      if (r.fresh) remove(r.id);
      return;
    }
    const c = cats.find((x) => x.id === r.id);
    if (c && c.name !== name) rename(r.id, name);
  }

  // Deleting asks first, unless nothing is in it.
  function askDelete(c: GalleryCategory) {
    setRenaming(null);
    const used = pictures.some((p) => p.category === c.id) || cats.some((x) => parentOf(x) === c.id);
    if (used) setDeleting(c);
    else drop(c.id);
  }
  function drop(id: string) {
    if (selected && (selected === id || isInside(selected, id))) select(null);
    remove(id);
  }

  function setOpen(id: string, open: boolean) {
    if (closed.includes(id) !== open) return;
    setClosed(open ? closed.filter((x) => x !== id) : [...closed, id]);
  }

  // Dragging a heading starts once the mouse has moved a little.
  function startDrag(e: ReactPointerEvent, c: GalleryCategory) {
    if (e.button !== 0 || renaming || disabled) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const list = (e.currentTarget as HTMLElement).closest("nav");
    let on = false;
    const noSelect = (ev: Event) => ev.preventDefault();
    document.addEventListener("selectstart", noSelect);
    const moving = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        on = true;
      }
      if (list) {
        const box = list.getBoundingClientRect();
        if (ev.clientY < box.top + 30) list.scrollTop -= 12;
        else if (ev.clientY > box.bottom - 30) list.scrollTop += 12;
      }
      const target = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>("[data-gcat-drop]");
      let over: string | null = target ? target.dataset.gcatDrop ?? null : null;
      if (over !== null && (over === c.id || (over && isInside(over, c.id)))) over = null;
      dragOver.current = over;
      setDrag({ id: c.id, label: c.name, x: ev.clientX, y: ev.clientY, over });
    };
    const up = () => {
      window.removeEventListener("pointermove", moving);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("selectstart", noSelect);
      if (!on) return;
      dragEnded.current = true;
      setTimeout(() => (dragEnded.current = false), 0);
      const over = dragOver.current;
      dragOver.current = null;
      setDrag(null);
      if (over === null || over === parentOf(c)) return;
      move(c.id, over);
      if (over) setOpen(over, true);
    };
    window.addEventListener("pointermove", moving);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  const head = (id: string | null, name: string, depth: number, c?: GalleryCategory) => {
    const kids = c ? children(c.id) : [];
    const open = !c || !closed.includes(c.id);
    const n = id === null ? pictures.length : count(id);
    return (
      <button
        className={
          "category-head" +
          (selected === id ? " on" : "") +
          (drag && drag.over === id ? " drop-here" : "")
        }
        aria-pressed={selected === id}
        title={c ? "Double-click to rename" : undefined}
        onPointerDown={c ? (e) => startDrag(e, c) : undefined}
        onClick={() => {
          if (!dragEnded.current) select(id);
        }}
        onDoubleClick={() => {
          if (c) setRenaming({ id: c.id, name: c.name });
        }}
        onContextMenu={(e) => {
          if (!c) return;
          e.preventDefault();
          e.stopPropagation();
          setMenu({ x: e.clientX, y: e.clientY, id: c.id });
        }}
        style={{ "--depth": depth } as CSSProperties}
      >
        <span
          className="caret"
          aria-label={kids.length ? (open ? "Fold away" : "Unfold") : undefined}
          onClick={(e) => {
            if (!kids.length || !c) return;
            e.stopPropagation();
            setOpen(c.id, !open);
          }}
        >
          {kids.length ? (open ? "▾" : "▸") : ""}
        </span>
        <span className="name">{name}</span>
        <span className="count">{n || ""}</span>
      </button>
    );
  };

  const block = (c: GalleryCategory, depth: number): ReactNode => {
    const open = !closed.includes(c.id);
    return (
      <div
        key={c.id}
        className="category"
        data-gcat-drop={c.id}
        style={{ "--depth": depth } as CSSProperties}
      >
        {renaming?.id === c.id ? (
          <div className="category-rename">
            <input
              autoFocus
              aria-label="Category name"
              placeholder="Category name"
              value={renaming.name}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") finishRename(true);
                else if (e.key === "Escape") {
                  e.stopPropagation();
                  finishRename(false);
                }
              }}
              onBlur={() => finishRename(true)}
            />
            <button
              className="category-delete"
              aria-label={`Delete category ${c.name}`}
              title="Delete category"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (renaming.fresh ? finishRename(false) : askDelete(c))}
            >
              ×
            </button>
          </div>
        ) : (
          head(c.id, c.name, depth, c)
        )}
        {open && children(c.id).map((k) => block(k, depth + 1))}
      </div>
    );
  };

  const menuCat = menu ? cats.find((c) => c.id === menu.id) : undefined;
  return (
    <>
      <button title="Add a category to the Gallery" className="new" disabled={disabled} onClick={() => newCategory()}>
        New category
      </button>
      <div
        className={"article-list gallery-cats" + (drag ? " dragging" : "")}
        onContextMenu={(e) => {
          if (disabled || renaming) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, id: "" });
        }}
      >
        <div className="category">{head(null, "All images", 0)}</div>
        {children("").map((c) => block(c, 0))}
        <div className="category" data-gcat-drop="">
          {head("", "Uncategorised", 0)}
        </div>
      </div>
      {menu && (menuCat || !menu.id) && (
        <div
          className="desk-menu cat-menu"
          role="menu"
          style={{
            left: Math.min(menu.x, window.innerWidth - 220),
            top: Math.min(menu.y, window.innerHeight - (menuCat ? 130 : 50)),
          }}
        >
          <button
            role="menuitem"
            onClick={() => {
              setMenu(null);
              newCategory();
            }}
          >
            Create category
          </button>
          {menuCat && (
            <>
          <button
            role="menuitem"
            onClick={() => {
              setMenu(null);
              newCategory(menuCat.id);
            }}
          >
            Create subcategory
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setMenu(null);
              setRenaming({ id: menuCat.id, name: menuCat.name });
            }}
          >
            Rename category
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setMenu(null);
              askDelete(menuCat);
            }}
          >
            Delete category
          </button>
            </>
          )}
        </div>
      )}
      {drag && (
        <div className="list-drag-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
          {drag.label}
        </div>
      )}
      {deleting && (
        <dialog ref={ask} onClose={() => setDeleting(null)}>
          <p>
            Delete the category <strong>{deleting.name}</strong>?{" "}
            {(() => {
              const n = pictures.filter((p) => p.category === deleting.id).length;
              const to = cats.find((x) => x.id === parentOf(deleting))?.name ?? "Uncategorised";
              return n === 1
                ? `Its 1 image will move to ${to}. `
                : n
                  ? `Its ${n} images will move to ${to}. `
                  : "";
            })()}
            {cats.some((x) => parentOf(x) === deleting.id) &&
              "The categories inside it will move up a level."}
          </p>
          <div className="choices">
            <button autoFocus onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              onClick={() => {
                const c = deleting;
                setDeleting(null);
                drop(c.id);
              }}
            >
              Delete
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
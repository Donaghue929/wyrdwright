import { useState } from "react";
import "./Settings.css";
import { openHelpAt } from "./Help";
import { type Mode, ACCENTS } from "./theme";
import { type SpellSettings, type DialectName, DIALECTS } from "./Spelling";

// The Settings page: options gathered from around WW, in four sections. It is a
// page of its own (like the Trash), so it never sits over the Writer's Desk.
export type SettingsSection = "appearance" | "writing" | "articles" | "backups";

const SECTIONS: { id: SettingsSection; name: string }[] = [
  { id: "appearance", name: "Appearance" },
  { id: "writing", name: "Writing" },
  { id: "articles", name: "Articles" },
  { id: "backups", name: "Backups" },
];

export type TemplateRow = { id: string; name: string };

// The choices offered in the drop-downs.
export const NUDGE_CHOICES = [0, 15, 30, 45, 60, 90, 120];
export const BACKUP_EVERY_CHOICES = [5, 10, 15, 30, 60];
export const KEEP_CHOICES = [5, 10, 20, 30, 50];
export const NUDGE_DEFAULT = 30;
export const BACKUP_EVERY_DEFAULT = 30;
export const KEEP_DEFAULT = 10;

// What each section's Reset does, said in its "are you sure?" box.
const RESET_WHAT: Record<SettingsSection, string> = {
  appearance:
    "Mode goes back to Windows and the accent colour to blue, and motivational quotes show at startup again.",
  writing:
    "This Project's spelling choices go back to their starting values (your word list is kept), and the Worldbuilding nudge goes back to 30 minutes.",
  articles: "New article goes back to making a Blank article. Your templates are kept.",
  backups:
    "Automatic backups go back to every 30 minutes, keeping the newest 10. This Project's backup folder is kept.",
};

export default function Settings({
  section,
  setSection,
  mode,
  onMode,
  accent,
  onAccent,
  quotesOn,
  onQuotes,
  spelling,
  onSpelling,
  wordCount,
  onWordList,
  nudgeMinutes,
  onNudge,
  templates,
  defaultTemplate,
  onDefaultTemplate,
  onRenameTemplate,
  onDeleteTemplate,
  backupEvery,
  onBackupEvery,
  keepBackups,
  onKeepBackups,
  backupFolder,
  onChangeFolder,
  onOpenFolder,
  onReset,
  showAsModal,
}: {
  section: SettingsSection;
  setSection: (s: SettingsSection) => void;
  mode: Mode;
  onMode: (m: Mode) => void;
  accent: string;
  onAccent: (a: string) => void;
  quotesOn: boolean;
  onQuotes: (on: boolean) => void;
  spelling: SpellSettings;
  onSpelling: (change: Partial<SpellSettings>) => void;
  wordCount: number;
  onWordList: () => void;
  nudgeMinutes: number;
  onNudge: (minutes: number) => void;
  templates: TemplateRow[];
  defaultTemplate: string;
  onDefaultTemplate: (id: string) => void;
  onRenameTemplate: (id: string) => void;
  onDeleteTemplate: (id: string) => void;
  backupEvery: number;
  onBackupEvery: (minutes: number) => void;
  keepBackups: number;
  onKeepBackups: (n: number) => void;
  // Where this Project's backups go, or null before its first backup.
  backupFolder: string | null;
  onChangeFolder: () => void;
  onOpenFolder: () => void;
  onReset: (s: SettingsSection) => void;
  showAsModal: (box: HTMLDialogElement | null) => void;
}) {
  // The section whose Reset is waiting on "are you sure?".
  const [resetting, setResetting] = useState<SettingsSection | null>(null);
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];
  const minutes = (n: number) => `${n} minute${n === 1 ? "" : "s"}`;

  return (
    <div className="settings-page">
      <nav className="settings-list" aria-label="Settings sections">
        <h2>Settings</h2>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            className={s.id === current.id ? "on" : undefined}
            aria-current={s.id === current.id ? "page" : undefined}
            onClick={() => setSection(s.id)}
          >
            {s.name}
          </button>
        ))}
        <button
          className="settings-contact"
          title="Report a problem, suggest an idea or ask a question (opens Help)"
          onClick={() => openHelpAt("contact")}
        >
          Contact and feedback
        </button>
      </nav>
      <section className="settings-body" aria-label={current.name}>
        <h3>{current.name}</h3>

        {current.id === "appearance" && (
          <>
            <p className="settings-scope">All Projects</p>
            <label className="settings-row">
              <span>Mode</span>
              <select value={mode} onChange={(e) => onMode(e.target.value as Mode)}>
                <option value="windows">Windows</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <div className="settings-row" role="radiogroup" aria-label="Accent colour">
              <span>Accent colour</span>
              <span className="settings-swatches">
                {ACCENTS.map((a) => (
                  <button
                    key={a.name}
                    role="radio"
                    aria-checked={accent === a.name}
                    className={accent === a.name ? "on" : ""}
                    title={a.name[0].toUpperCase() + a.name.slice(1)}
                    style={{ background: `light-dark(${a.light}, ${a.dark})` }}
                    onClick={() => onAccent(a.name)}
                  />
                ))}
              </span>
            </div>
            <label
              className="settings-tick"
              title="A random quote about writing each time Wyrdwright opens. Any click or key closes it."
            >
              <input type="checkbox" checked={quotesOn} onChange={(e) => onQuotes(e.target.checked)} />
              Show motivational quotes at startup
            </label>
          </>
        )}

        {current.id === "writing" && (
          <>
            <p className="settings-scope">This Project: spelling and grammar</p>
            <label className="settings-tick">
              <input
                type="checkbox"
                checked={spelling.underline}
                onChange={(e) => onSpelling({ underline: e.target.checked })}
              />
              Show underlines
            </label>
            <label className="settings-tick">
              <input
                type="checkbox"
                checked={spelling.grammar}
                disabled={!spelling.underline}
                onChange={(e) => onSpelling({ grammar: e.target.checked })}
              />
              Check grammar
            </label>
            <label className="settings-row">
              <span>English</span>
              <select
                value={spelling.dialect}
                onChange={(e) => onSpelling({ dialect: e.target.value as DialectName })}
              >
                {DIALECTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
            <label className="settings-tick">
              <input
                type="checkbox"
                checked={spelling.names}
                onChange={(e) => onSpelling({ names: e.target.checked })}
              />
              Accept article names
            </label>
            <label
              className="settings-tick"
              title="While you type, offers words from the word list that have special letters. Tab takes the word."
            >
              <input
                type="checkbox"
                checked={spelling.autocomplete}
                onChange={(e) => onSpelling({ autocomplete: e.target.checked })}
              />
              Autocomplete special words
            </label>
            <div className="settings-row">
              <button title="Words this Project never underlines" onClick={onWordList}>Word list ({wordCount})</button>
            </div>

            <p className="settings-scope">All Projects: Worldbuilding nudge</p>
            <label className="settings-row">
              <span>Nudge me back to the Desk after</span>
              <select value={nudgeMinutes} onChange={(e) => onNudge(Number(e.target.value))}>
                {NUDGE_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n ? minutes(n) : "Never (off)"}
                  </option>
                ))}
              </select>
            </label>
            <p className="settings-help">
              How much Worldbuilding time passes before the message along the bottom asks whether
              you'd like to go back to writing.
            </p>
          </>
        )}

        {current.id === "articles" && (
          <>
            <p className="settings-scope">All Projects: templates</p>
            <p className="settings-help">
              The starred one is used when you press New article. Save new templates with "Save as
              template" while Edit layout is on.
            </p>
            <ul className="settings-templates">
              <li>
                <span className="settings-tpl-name">Blank</span>
                <Star on={defaultTemplate === ""} name="Blank" onClick={() => onDefaultTemplate("")} />
              </li>
              {templates.map((t) => (
                <li key={t.id}>
                  <span className="settings-tpl-name">{t.name}</span>
                  <Star on={defaultTemplate === t.id} name={t.name} onClick={() => onDefaultTemplate(t.id)} />
                  <button
                    className="settings-tool"
                    title="Rename"
                    aria-label={`Rename ${t.name}`}
                    onClick={() => onRenameTemplate(t.id)}
                  >
                    {"\u270E"}
                  </button>
                  <button
                    className="settings-tool"
                    title="Delete"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => onDeleteTemplate(t.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            {templates.length === 0 && <p className="settings-help">No templates saved yet.</p>}
          </>
        )}

        {current.id === "backups" && (
          <>
            <p className="settings-scope">All Projects</p>
            <label className="settings-row">
              <span>Automatic backup every</span>
              <select value={backupEvery} onChange={(e) => onBackupEvery(Number(e.target.value))}>
                {BACKUP_EVERY_CHOICES.map((n) => (
                  <option key={n} value={n}>{minutes(n)}</option>
                ))}
              </select>
            </label>
            <p className="settings-help">Only if anything has changed. A backup is also made when you close Wyrdwright.</p>
            <label className="settings-row">
              <span>Backups to keep</span>
              <select value={keepBackups} onChange={(e) => onKeepBackups(Number(e.target.value))}>
                {KEEP_CHOICES.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <p className="settings-help">
              The newest ones are kept, automatic and manual together. Your newest manual backup is
              always kept.
            </p>
            <p className="settings-scope">This Project: backup folder</p>
            <p className="settings-folder">{backupFolder ?? "Not chosen yet. You'll be asked at the first backup."}</p>
            <div className="settings-row">
              <button title="Choose where this Project's backups go" onClick={onChangeFolder}>{backupFolder ? "Change folder" : "Choose folder"}</button>
              <button title="Show this Project's backups in File Explorer" onClick={onOpenFolder}>Open backup folder</button>
            </div>
          </>
        )}

        <div className="settings-reset">
          <button title="Put this section's settings back to how they started (asks first)" onClick={() => setResetting(current.id)}>Reset to defaults</button>
        </div>
      </section>

      {resetting && (
        <dialog ref={showAsModal} onClose={() => setResetting(null)}>
          <p>
            <strong>Reset {SECTIONS.find((s) => s.id === resetting)?.name} to defaults?</strong>
          </p>
          <p>{RESET_WHAT[resetting]}</p>
          <div className="choices">
            <button onClick={() => setResetting(null)}>Cancel</button>
            <button
              onClick={() => {
                onReset(resetting);
                setResetting(null);
              }}
            >
              Reset
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

function Star({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) {
  return (
    <button
      className={on ? "settings-tool settings-star on" : "settings-tool settings-star"}
      aria-pressed={on}
      aria-label={`Use ${name} when New article is pressed`}
      title={on ? "Used when New article is pressed" : "Use when New article is pressed"}
      onClick={onClick}
    >
      {on ? "\u2605" : "\u2606"}
    </button>
  );
}
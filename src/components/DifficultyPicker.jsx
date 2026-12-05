import { useApp } from "@/context/AppContext";

export const DIFFICULTY_OPTIONS = [
  { id: "easy", label: "Easy", hint: "More time, one wrong answer removed, ×0.75 points" },
  { id: "medium", label: "Medium", hint: "The standard round" },
  { id: "hard", label: "Hard", hint: "Less time, ×1.5 points" },
];

// The same setting is used in the lobby, the start dialog and Settings.
export default function DifficultyPicker() {
  const { prefs, setPref } = useApp();
  const current = DIFFICULTY_OPTIONS.find((o) => o.id === prefs.difficulty) ?? DIFFICULTY_OPTIONS[1];
  return (
    <div className="difficulty">
      <div className="seg" role="group" aria-label="Difficulty">
        {DIFFICULTY_OPTIONS.map((o) => (
          <button key={o.id} type="button" className={prefs.difficulty === o.id ? "active" : ""} aria-pressed={prefs.difficulty === o.id} onClick={() => setPref("difficulty", o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <small className="difficulty-hint">{current.hint}</small>
    </div>
  );
}

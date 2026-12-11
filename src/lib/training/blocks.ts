/** Building blocks of a training lesson: theory text and simple visuals, rendered by components/training/lesson-blocks. */

/** Icons a lesson may use (mapped to lucide icons in the player). */
export type LessonIcon =
  | "cash" | "globe" | "users" | "building" | "file" | "clock" | "shuffle" | "landmark" | "scale" | "alert"
  | "user-check" | "search" | "eye" | "lock" | "archive" | "home" | "car" | "gem" | "briefcase" | "receipt"
  | "ship" | "hand" | "split" | "ban" | "message" | "shield";

export type Tone = "green" | "amber" | "red" | "blue";

export type LessonBlock =
  /** A paragraph of theory. */
  | { type: "text"; body: string }
  /** A bullet list with an optional heading. */
  | { type: "list"; title?: string; items: string[] }
  /** Numbered steps shown as a flow with arrows. */
  | { type: "flow"; title?: string; steps: { title: string; text: string; icon?: LessonIcon; who?: string }[] }
  /** A grid of cards, e.g. warning signs. */
  | { type: "cards"; title?: string; items: { title: string; text: string; icon: LessonIcon }[] }
  /** Two columns: what to do and what not to do. */
  | { type: "dodont"; do: string[]; dont: string[] }
  /** A money scale with marks, e.g. cash limits. */
  | { type: "scale"; title: string; max: number; unit: string; marks: { value: number; label: string; tone: Tone }[] }
  /** Bars against a threshold line, e.g. who counts as an owner. */
  | { type: "bars"; title: string; threshold: number; thresholdLabel: string; items: { label: string; value: number; note?: string }[] }
  /** Three levels side by side, e.g. low / standard / high risk. */
  | { type: "levels"; title?: string; items: { label: string; tone: Tone; text: string }[] }
  /** A timeline of points in time. */
  | { type: "timeline"; title?: string; items: { when: string; text: string }[] }
  /** A short real-life story. */
  | { type: "example"; title: string; body: string; lesson?: string }
  /** Words to know. */
  | { type: "terms"; items: { term: string; meaning: string }[] }
  /** The one thing to remember. */
  | { type: "key"; body: string };


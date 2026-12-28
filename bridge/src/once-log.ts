// once-log.ts — a log line that says what is the case (which file a window has open, that a port is held) is written when
// that is news: the first time, and again only when what it says has changed. A line about something that happened (a
// window connected, a bridge was closed) is not one of these and goes to the log directly.

export interface OnceLog {
  /** Write `text` unless it is what was last said about `topic`. */
  say(topic: string, text: string): void;
  /** `topic` is no longer the case, so the next line about it is news. */
  over(topic: string): void;
}

export function onceLog(log: (line: string) => void): OnceLog {
  const last = new Map<string, string>();
  return {
    say(topic, text) {
      if (last.get(topic) === text) return;
      last.set(topic, text);
      log(text);
    },
    over(topic) { last.delete(topic); },
  };
}

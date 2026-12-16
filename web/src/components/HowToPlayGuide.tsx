import { CASE, CLUES, END, MODES, NEED, TALK, type Chapter } from "./guide/content";

/** The full rules as plain text, for the dialog a player opens at the table (under the dialog's own title). */
export function HowToPlayGuide() {
  const chapter = (c: Chapter) => (
    <section>
      <h3>{c.title}</h3>
      <p>
        {c.lead} {c.body}
      </p>
    </section>
  );
  return (
    <>
      {chapter(CASE)}
      {chapter(CLUES)}
      {chapter(TALK)}
      <section>
        <h3>Two ways to play</h3>
        {Object.values(MODES).map((m) => (
          <div key={m.name}>
            <h4>
              {m.name} ({m.time})
            </h4>
            <p>{m.lead}</p>
            <ul>
              {m.rules.map((r) => (
                <li key={r}>{r}</li>
              ))}
              {m.outcomes.map(([when, what]) => (
                <li key={when}>
                  <strong>{when}:</strong> {what}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      <section>
        <h3>{NEED.title}</h3>
        <ul>
          {NEED.items.map((i) => (
            <li key={i.title}>
              <strong>{i.title}.</strong> {i.text}
            </li>
          ))}
          <li>Nothing costs real money.</li>
        </ul>
      </section>
      <section>
        <h3>{END.title}</h3>
        <ul>
          {END.steps.map((s) => (
            <li key={s.title}>
              <strong>{s.when}:</strong> {s.text}
            </li>
          ))}
        </ul>
        <p>{END.fine}</p>
      </section>
    </>
  );
}

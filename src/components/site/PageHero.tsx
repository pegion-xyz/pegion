/** Opening block of every inner page. */
export function PageHero({ eyebrow, title, lede, children }: { eyebrow: string; title: string; lede?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="pg-pagehero">
      <p className="pg-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {lede ? <div className="pg-lead">{lede}</div> : null}
      {children ? <div className="mt-7">{children}</div> : null}
    </section>
  );
}

export function Section({ eyebrow, title, tone = "", id, children }: { eyebrow?: string; title?: string; tone?: "" | "mist" | "white"; id?: string; children: React.ReactNode }) {
  return (
    <section className={`pg-section ${tone}`} id={id}>
      {title ? (
        <div data-reveal>
          {eyebrow ? <p className="pg-eyebrow">{eyebrow}</p> : null}
          <h2>{title}</h2>
        </div>
      ) : null}
      <div className={title ? "pg-gap" : ""}>{children}</div>
    </section>
  );
}

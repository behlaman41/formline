/** "52 min", "60–90 min", "9 of 10" and "12 of 21 sets". */
const VALUE = /((?:\d+ of )?[\d–]*\d [a-z]+(?: \d+)?)/i;

/**
 * Text whose lines end between words, but never between a number and its unit
 * or its whole. What it says, and what is copied, stays the same.
 */
export const Whole = ({ children }: { children: string }) =>
  children.split(VALUE).map((part, i) =>
    i % 2 ? (
      <span className="ui-whole" key={i}>
        {part}
      </span>
    ) : (
      part
    ),
  );

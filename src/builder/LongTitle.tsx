import "./long-title.css";

/**
 * The title of a sheet that is named after a day, a lift or a whole change, once
 * more as the first thing in it. At ordinary text sizes only the heading shows.
 * With large text this one does, because it scrolls: a heading that is always
 * there would leave no room for the sheet and push its answers off the screen.
 */
export const LongTitle = ({ children }: { children: string }) => (
  <p className="be-long-title">{children}</p>
);

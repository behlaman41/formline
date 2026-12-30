/**
 * One finger that goes sideways through `stops` ([x, ms] pairs) and lets go.
 * Chrome gets real touches. Nothing can move a finger in WebKit, so there the
 * page gets the events that Safari would make of one.
 */
export async function finger(page, cdp, stops, y) {
  if (!cdp)
    return page.evaluate(
      ([stops, y]) =>
        new Promise((done) => {
          const target = document.elementFromPoint(stops[0][0], y);
          const send = (type, x) => {
            const touch = { identifier: 1, target, clientX: x, clientY: y };
            const lifted = type === "touchend";
            const event = new Event(type, { bubbles: true, cancelable: true });
            Object.assign(event, { touches: lifted ? [] : [touch], targetTouches: lifted ? [] : [touch], changedTouches: [touch] });
            target.dispatchEvent(event);
          };
          send("touchstart", stops[0][0]);
          const began = performance.now();
          const total = stops.at(-1)[1];
          const step = () => {
            const now = Math.min(total, performance.now() - began);
            const i = Math.max(1, stops.findIndex(([, ms]) => ms >= now));
            const [[x0, a], [x1, b]] = [stops[i - 1], stops[i]];
            const x = x0 + ((x1 - x0) * (now - a)) / (b - a);
            send("touchmove", x);
            if (now < total) return void setTimeout(step, 8);
            send("touchend", x);
            done();
          };
          setTimeout(step, 16);
        }),
      [stops, y],
    );
  const send = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] });
  await send("touchStart", stops[0][0]);
  const began = performance.now();
  const total = stops.at(-1)[1];
  for (;;) {
    const now = Math.min(total, performance.now() - began);
    const i = Math.max(1, stops.findIndex(([, ms]) => ms >= now));
    const [[x0, a], [x1, b]] = [stops[i - 1], stops[i]];
    await send("touchMove", x0 + ((x1 - x0) * (now - a)) / (b - a));
    if (now >= total) break;
    await new Promise((r) => setTimeout(r, 8));
  }
  await send("touchEnd");
}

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
  // Told when it happened, and never waiting for the page, as with a real one.
  // An answer that is awaited would hold the finger still while a frame is late.
  const sent = [];
  const origin = Date.now();
  const send = (type, ms, x) => sent.push(cdp.send("Input.dispatchTouchEvent", { type, timestamp: (origin + ms) / 1000, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] }));
  send("touchStart", 0, stops[0][0]);
  const total = stops.at(-1)[1];
  for (let ms = 8; ; ms = Math.min(total, ms + 8)) {
    await new Promise((r) => setTimeout(r, Math.max(0, origin + ms - Date.now())));
    const i = Math.max(1, stops.findIndex(([, at]) => at >= ms));
    const [[x0, a], [x1, b]] = [stops[i - 1], stops[i]];
    send("touchMove", ms, x0 + ((x1 - x0) * (ms - a)) / (b - a));
    if (ms >= total) break;
  }
  send("touchEnd", total);
  await Promise.all(sent);
}

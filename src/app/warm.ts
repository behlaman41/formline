/** Keep compound names such as "Lower + arms" together instead of dangling "+". */
export function summaryTitle(name: string): string {
  return `${name.replace(/ ([+&/]) /g, "\u00A0$1\u00A0")} finished`;
}

/** One line for each size of type at the top of the summary. */
const SPECIMEN = `
<p class="fl-eyebrow">Monday 29 December · Week 4 of 5</p>
<p class="fl-title"></p>
<p class="fl-facts-line"><span><b>0123456789</b> sets min</span></p>
<div class="fl-nextup-card"><div class="fl-nextup-copy">
<span class="fl-nextup-kicker">Next workout</span><strong>Lower</strong>
<span class="fl-nextup-meta">Wednesday · 7 exercises</span></div>
<span class="fl-figure">0123456789 <span class="fl-unit">min</span></span></div>
<div class="fl-section"><div class="fl-section-head"><h2>Best sets</h2></div>
<ul class="fl-best"><li><span class="fl-best-name">Barbell Press</span>
<span class="fl-figures"><span class="fl-figure">0123456789
<span class="fl-unit">kg</span> <span class="fl-times">×</span></span>
<small>Unchanged</small></span></li></ul></div>`;

/**
 * A browser prepares every size of a font when it is first laid out, and the
 * summary has many that the workout does not use. That is done while the sheet
 * before it is read, instead of between the tap and the summary. Once is
 * enough. Returns how to call it off.
 */
let warm = false;
export function warmSummary(title: string) {
  if (warm) return;
  // After the sheet has come in, so it takes no frame from that.
  const timer = setTimeout(() => {
    warm = true;
    const node = document.createElement("div");
    node.className = "fl-summary";
    node.setAttribute("aria-hidden", "true");
    node.style.cssText =
      "position:fixed;inset:0;visibility:hidden;contain:strict";
    node.innerHTML = SPECIMEN;
    node.querySelector(".fl-title")!.textContent = title;
    document.body.append(node);
    void node.offsetHeight;
    node.remove();
  }, 300);
  return () => clearTimeout(timer);
}

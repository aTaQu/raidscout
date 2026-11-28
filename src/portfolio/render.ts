/**
 * The sweep portfolio: one self-contained HTML file per run.
 *
 * Pure string building — no network, no filesystem. The page carries its own CSS and a few lines
 * of script so it works from `file://` with nothing installed, which is the whole point: the raid
 * leader opens it, marks people, and pastes the result back.
 *
 * The page holds other people's contact details, so it is written into `data/` and gitignored.
 */

import type { GuildConfig } from "../config/guild.js";
import { raidWindowLabel } from "../config/guild.js";
import type { StateChange } from "../ledger/ledger.js";
import type { Group, RankedCandidate } from "../rank/rank.js";
import { classColour, iconFileFor, parseBand } from "./wow.js";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const GROUP_TITLE: Record<Group, string> = {
  ready: "Ready to contact",
  "ask-availability": "Ask about availability first",
  "no-need": "Fills no gap you named",
  "wrong-schedule": "Cannot make the raid window",
};

const GROUP_BLURB: Record<Group, string> = {
  ready: "Needed role, and the venue already matched them against your raid times.",
  "ask-availability":
    "Right class and quality, but the source does not filter on schedule. One question settles each.",
  "no-need": "Worth knowing about; not what you said you were short of.",
  "wrong-schedule": "Stated availability does not cover the window. Listed for completeness.",
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function contactLine(candidate: RankedCandidate): string {
  if (candidate.facts.contacts.length === 0) return "<em>no contact details given</em>";
  return candidate.facts.contacts
    .map((c) => `${escapeHtml(c.kind)}: <code>${escapeHtml(c.value)}</code>`)
    .join(" &middot; ");
}

function parseChip(label: string, value: number | null): string {
  const band = parseBand(value);
  const colour = band === null ? "#9a9a9a" : band.colour;
  const shown = value === null ? "&mdash;" : String(value);
  return `<span class="parse" style="color:${colour}"><em>${label}</em>${shown}</span>`;
}

/**
 * How this person got to where they are: "shortlisted 28 Nov &middot; contacted 29 Nov".
 *
 * Only the destination of each move is shown. "none -> shortlisted -> contacted" is how the
 * ledger stores it, but a raid leader reading a card wants the story, not the diff.
 *
 * Shared with the pipeline page, which asks the same question of the same table.
 */
/**
 * A mark button's state, in both the attribute the script toggles and the one a screen reader
 * reads. Colour alone cannot carry it: the three buttons differ only by hue when pressed.
 */
function pressed(on: boolean): string {
  return on ? ' data-on="1" aria-pressed="true"' : ' aria-pressed="false"';
}

export function trailLine(trail: readonly StateChange[]): string {
  if (trail.length === 0) return "";

  const steps = trail.map((change) => {
    const what = change.field === "interest" && change.to === "none" ? "unmarked" : change.to;
    const day = new Date(change.at);
    const when = Number.isNaN(day.getTime())
      ? ""
      : ` ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
    return escapeHtml(`${what}${when}`);
  });

  return `<p class="trail">${steps.join(" &middot; ")}</p>`;
}

function card(candidate: RankedCandidate, icons: Record<string, string>): string {
  const f = candidate.facts;
  const colour = classColour(f.className);
  const file = iconFileFor(f.className, f.spec);
  const badge =
    file === null || icons[file] === undefined
      ? `<span class="swatch" style="background:${colour ?? "#555"}"></span>`
      : `<span class="swatch i-${file}"></span>`;

  const spec = [f.spec, f.className].filter((v) => v !== null).join(" ");
  const meta = [
    spec === "" ? null : spec,
    `${f.identity.realm} (${f.identity.region.toUpperCase()})`,
    f.itemLevel === null ? null : `${f.itemLevel} ilvl`,
    f.raidProgress,
    f.venue,
  ]
    .filter((v) => v !== null)
    .join(" &middot; ");

  const reasons = candidate.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("");

  // Both axes can be true at once, which is the point of splitting them: someone can be
  // shortlisted AND mid-conversation, and the card should say so rather than pick one.
  const tags: string[] = [];
  if (candidate.interest === "shortlisted") tags.push(`<span class="tag short">shortlisted</span>`);
  if (candidate.interest === "tentative") {
    tags.push(`<span class="tag tent">you marked this tentative</span>`);
  }
  if (candidate.contactedAt !== null) {
    const via = candidate.contactVia === null ? "" : ` via ${escapeHtml(candidate.contactVia)}`;
    const stage =
      candidate.stage !== null && candidate.stage !== "contacted"
        ? ` &middot; ${candidate.stage}`
        : "";
    tags.push(
      `<span class="warn">contacted${via} &middot; ${candidate.contactedAt.toISOString().slice(0, 10)}${stage}</span>`,
    );
  }
  const already = tags.join("");

  const trail = trailLine(candidate.trail);

  const nameStyle = colour === null ? "" : ` style="color:${colour}"`;

  // One card is one player, so their other characters belong on it — otherwise the same decision
  // comes up three times under three names.
  const alts =
    candidate.alsoPlays.length === 0
      ? ""
      : `<p class="alts">also plays ${candidate.alsoPlays.map((a) => escapeHtml(a)).join(", ")}</p>`;

  return `<article class="card" data-name="${escapeHtml(f.displayName)}">
<header>${badge}<h3${nameStyle}>${escapeHtml(f.displayName)}</h3>${already}
<span class="parses">${parseChip("M", f.mythicParse)}${parseChip("H", f.heroicParse)}</span></header>
<p class="meta">${meta}</p>
${alts}
<ul class="reasons">${reasons}</ul>
<p class="contact">${contactLine(candidate)}</p>
${trail}
${f.bio === null ? "" : `<blockquote>${escapeHtml(f.bio)}</blockquote>`}
<div class="actions">
<button class="mark ok" data-v="accept"${pressed(candidate.interest === "shortlisted")} aria-label="Accept ${escapeHtml(f.displayName)}">&#10003;</button>
<button class="mark maybe" data-v="tentative"${pressed(candidate.interest === "tentative")} aria-label="Mark ${escapeHtml(f.displayName)} tentative">?</button>
<button class="mark no" data-v="pass"${pressed(false)} aria-label="Pass on ${escapeHtml(f.displayName)}">&#10007;</button>
</div>
</article>`;
}

/**
 * The page stylesheet, shared with the pipeline page so the two look like one tool.
 *
 * Dark by design: these are WoW class colours and Warcraft Logs parse bands, which are drawn for
 * a dark background. Bright green and Priest white are invisible on white.
 */
export const PAGE_CSS = `:root{color-scheme:dark}
body{font:16px/1.6 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;
background:#131316;color:#e8e6e3}
h1{font-size:1.5rem;margin:0 0 .25rem;color:#fff}
h2{font-size:1.1rem;margin:2rem 0 .25rem;font-weight:500;color:#fff}
h3{font-size:1rem;margin:0;font-weight:500}
a{color:#6aa9ff}
.sub{color:#9a978f;margin:0 0 .5rem}
.blurb{color:#9a978f;font-size:.9rem;margin:0 0 1rem}
.count{color:#6e6b65;font-weight:400}
.card{border:1px solid #2a2a30;border-radius:8px;padding:.75rem 1rem;margin:.5rem 0;background:#1a1a1f}
.card header{display:flex;align-items:center;gap:.6rem}
.swatch{width:26px;height:26px;border-radius:4px;flex:none;display:inline-block;border:1px solid #33333a;background-size:cover}
.parses{margin-left:auto;display:flex;gap:4px}
.parse{font-family:ui-monospace,monospace;font-size:.8rem;background:#0e0e11;border:1px solid #2a2a30;border-radius:4px;padding:3px 7px}
.parse em{font-style:normal;color:#6e6b65;margin-right:4px}
.legend{display:flex;flex-wrap:wrap;gap:5px;margin:.25rem 0 1.5rem}
.legend span{font-family:ui-monospace,monospace;font-size:.72rem;background:#0e0e11;border:1px solid #2a2a30;border-radius:4px;padding:3px 7px}
.meta{color:#9a978f;font-size:.85rem;margin:.3rem 0}
.alts{color:#7d7a74;font-size:.8rem;margin:.2rem 0}
.trail{color:#7d7a74;font-size:.78rem;margin:.2rem 0}
.reasons{margin:.5rem 0;padding-left:1.1rem;font-size:.9rem;color:#c8c5bf}
.contact{font-size:.9rem;margin:.5rem 0 0}
code{background:#0e0e11;border:1px solid #2a2a30;border-radius:3px;padding:1px 5px;font-size:.85rem}
blockquote{margin:.5rem 0 0;padding-left:.75rem;border-left:3px solid #3a3a42;color:#9a978f;font-size:.9rem}
.actions{margin-top:.6rem;display:flex;gap:8px}
.mark{width:36px;height:30px;border-radius:6px;cursor:pointer;font-size:15px;line-height:1;
background:#0e0e11;border:1px solid #2a2a30;color:#6e6b65;transition:none}
.mark:hover{border-color:#4a4a54}
.mark[data-on="1"]{box-shadow:0 0 0 2px #0e0e11,0 0 0 4px currentColor;font-weight:700}
.mark.ok[data-on="1"]{background:#13331c;border-color:#2f7d46;color:#5ddc82}
.mark.maybe[data-on="1"]{background:#352610;border-color:#99661f;color:#f0a742}
.mark.no[data-on="1"]{background:#331518;border-color:#8c2f38;color:#f2707c}
.inert{background:#3a2a12;border:1px solid #5a4420;color:#e0b063;border-radius:6px;
padding:.6rem .9rem;margin:1rem 0;font-size:.9rem}
.tag{font-size:.8rem;padding:.1rem .5rem;border-radius:4px;border:1px solid}
.tag.tent{background:#352610;border-color:#99661f;color:#f0a742}
.tag.short{background:#13331c;border-color:#2f7d46;color:#5ddc82}
.warn{font-size:.8rem;padding:.1rem .5rem;border-radius:4px;background:#3a2a12;color:#e0b063;border:1px solid #5a4420}
textarea{width:100%;height:7rem;margin-top:.5rem;font-family:ui-monospace,monospace;font-size:.85rem;
background:#0e0e11;color:#e8e6e3;border:1px solid #2a2a30;border-radius:6px;padding:.5rem}
.caveats{font-size:.9rem;color:#9a978f}
`;

export interface PortfolioOptions {
  readonly guild: GuildConfig;
  readonly generatedAt: Date;
  /** Anything the sweep could not do, shown so the gaps are not invisible. */
  readonly caveats?: readonly string[];
  /** Class name to icon filename, as `collectClassIcons` returns it. Absent renders a swatch. */
  readonly icons?: Record<string, string>;
}

const BAND_LEGEND = [0, 25, 50, 75, 95, 99]
  .map((v) => {
    const band = parseBand(v);
    return `<span style="color:${band?.colour}">${band?.label}</span>`;
  })
  .join("");

export function renderPortfolio(
  ranked: readonly RankedCandidate[],
  options: PortfolioOptions,
): string {
  const { guild, generatedAt } = options;
  const icons = options.icons ?? {};
  const date = generatedAt.toISOString().slice(0, 10);

  // One rule per distinct icon rather than one data URI per card: eleven Arcane Mages share a
  // single embed, which keeps a page of eighty-five candidates from tripling in size.
  const used = new Set(
    ranked
      .map((r) => iconFileFor(r.facts.className, r.facts.spec))
      .filter((f): f is string => f !== null && icons[f] !== undefined),
  );
  const iconRules =
    used.size === 0
      ? ""
      : `<style>${[...used]
          .map((f) => `.i-${f}{background-image:url(${icons[f]})}`)
          .join("")}</style>`;

  const groups = (["ready", "ask-availability", "no-need", "wrong-schedule"] as Group[])
    .map((group) => {
      const members = ranked.filter((r) => r.group === group);
      if (members.length === 0) return "";
      return `<section><h2>${GROUP_TITLE[group]} <span class="count">${members.length}</span></h2>
<p class="blurb">${GROUP_BLURB[group]}</p>
${members.map((m) => card(m, icons)).join("\n")}</section>`;
    })
    .join("\n");

  const caveats =
    options.caveats === undefined || options.caveats.length === 0
      ? ""
      : `<section class="caveats"><h2>Gaps in this sweep</h2><ul>${options.caveats
          .map((c) => `<li>${escapeHtml(c)}</li>`)
          .join("")}</ul></section>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${escapeHtml(guild.name)} recruiting sweep — ${date}</title>
<style>${PAGE_CSS}</style></head><body>
<noscript><p class="inert">The tick, maybe and cross buttons need JavaScript, and whatever is
showing this page is not running it — your clicks will do nothing. Save the file and open it in a
browser.</p></noscript>
<h1>${escapeHtml(guild.name)} — recruiting sweep</h1>
<p class="sub">${date} &middot; ${escapeHtml(raidWindowLabel(guild.raid))} &middot; ${escapeHtml(guild.progression)} &middot; ${ranked.length} candidates</p>
<div class="legend">${BAND_LEGEND}<span style="color:#9a9a9a">no logs</span></div>
${iconRules}
${groups}
${caveats}
<section><h2>Your decisions</h2>
<p class="blurb">Mark above, then copy this back into the conversation.</p>
<textarea id="out" readonly></textarea></section>
<script>
function tally(){
  var a=[],m=[],p=[];
  document.querySelectorAll('.mark[data-on="1"]').forEach(function(b){
    var n=b.closest('.card').dataset.name;
    if(b.dataset.v==='accept')a.push(n);
    else if(b.dataset.v==='tentative')m.push(n);
    else p.push(n);
  });
  var t='';
  if(a.length)t+='accept '+a.join(', ')+'. ';
  if(m.length)t+='tentative '+m.join(', ')+'. ';
  if(p.length)t+='pass '+p.join(', ')+'.';
  document.getElementById('out').value=t.trim()||'Nothing marked yet.';
}
document.addEventListener('click',function(e){
  var b=e.target.closest('.mark');
  if(!b)return;
  var on=b.dataset.on==='1';
  b.closest('.actions').querySelectorAll('.mark').forEach(function(o){
    o.dataset.on='';o.setAttribute('aria-pressed','false');
  });
  b.dataset.on=on?'':'1';
  b.setAttribute('aria-pressed',on?'false':'true');
  tally();
});
tally();
</script></body></html>`;
}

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
import type { Group, RankedCandidate } from "../rank/rank.js";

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

function card(candidate: RankedCandidate): string {
  const f = candidate.facts;
  const spec = [f.spec, f.className].filter((v) => v !== null).join(" ");
  const meta = [
    spec === "" ? null : spec,
    `${f.identity.realm} (${f.identity.region.toUpperCase()})`,
    f.itemLevel === null ? null : `${f.itemLevel} ilvl`,
    f.venue,
  ]
    .filter((v) => v !== null)
    .join(" &middot; ");

  const reasons = candidate.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("");

  const already =
    candidate.contactedAt === null
      ? ""
      : `<span class="warn">already contacted ${candidate.contactedAt.toISOString().slice(0, 10)}</span>`;

  return `<article class="card" data-name="${escapeHtml(f.displayName)}">
<header><h3>${escapeHtml(f.displayName)}</h3>${already}</header>
<p class="meta">${meta}</p>
<ul class="reasons">${reasons}</ul>
<p class="contact">${contactLine(candidate)}</p>
${f.bio === null ? "" : `<blockquote>${escapeHtml(f.bio)}</blockquote>`}
<div class="actions">
<label><input type="radio" name="d-${escapeHtml(f.displayName)}" value="accept"> accept</label>
<label><input type="radio" name="d-${escapeHtml(f.displayName)}" value="pass"> pass</label>
</div>
</article>`;
}

export interface PortfolioOptions {
  readonly guild: GuildConfig;
  readonly generatedAt: Date;
  /** Anything the sweep could not do, shown so the gaps are not invisible. */
  readonly caveats?: readonly string[];
}

export function renderPortfolio(
  ranked: readonly RankedCandidate[],
  options: PortfolioOptions,
): string {
  const { guild, generatedAt } = options;
  const date = generatedAt.toISOString().slice(0, 10);

  const groups = (["ready", "ask-availability", "no-need", "wrong-schedule"] as Group[])
    .map((group) => {
      const members = ranked.filter((r) => r.group === group);
      if (members.length === 0) return "";
      return `<section><h2>${GROUP_TITLE[group]} <span class="count">${members.length}</span></h2>
<p class="blurb">${GROUP_BLURB[group]}</p>
${members.map(card).join("\n")}</section>`;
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
<style>
:root{color-scheme:light dark}
body{font:16px/1.6 system-ui,sans-serif;max-width:50rem;margin:2rem auto;padding:0 1rem}
h1{font-size:1.5rem;margin:0 0 .25rem}
h2{font-size:1.1rem;margin:2rem 0 .25rem;font-weight:500}
h3{font-size:1rem;margin:0;font-weight:500}
.sub{opacity:.7;margin:0 0 1.5rem}
.blurb{opacity:.7;font-size:.9rem;margin:0 0 1rem}
.count{opacity:.5;font-weight:400}
.card{border:1px solid color-mix(in srgb,currentColor 20%,transparent);border-radius:8px;padding:.75rem 1rem;margin:.5rem 0}
.card header{display:flex;align-items:center;gap:.75rem}
.meta{opacity:.7;font-size:.85rem;margin:.25rem 0}
.reasons{margin:.5rem 0;padding-left:1.1rem;font-size:.9rem}
.contact{font-size:.9rem;margin:.5rem 0 0}
blockquote{margin:.5rem 0 0;padding-left:.75rem;border-left:3px solid color-mix(in srgb,currentColor 25%,transparent);opacity:.8;font-size:.9rem}
.actions{margin-top:.5rem;display:flex;gap:1rem;font-size:.9rem}
.warn{font-size:.8rem;padding:.1rem .5rem;border-radius:4px;background:color-mix(in srgb,currentColor 12%,transparent)}
textarea{width:100%;height:7rem;margin-top:.5rem;font-family:ui-monospace,monospace;font-size:.85rem}
.caveats{font-size:.9rem;opacity:.8}
</style></head><body>
<h1>${escapeHtml(guild.name)} — recruiting sweep</h1>
<p class="sub">${date} &middot; ${escapeHtml(raidWindowLabel(guild.raid))} &middot; ${escapeHtml(guild.progression)} &middot; ${ranked.length} candidates</p>
${groups}
${caveats}
<section><h2>Your decisions</h2>
<p class="blurb">Mark above, then copy this back into the conversation.</p>
<textarea id="out" readonly></textarea></section>
<script>
document.addEventListener('change',function(){
  var a=[],p=[];
  document.querySelectorAll('input[type=radio]:checked').forEach(function(i){
    var n=i.closest('.card').dataset.name;
    (i.value==='accept'?a:p).push(n);
  });
  var t='';
  if(a.length)t+='accept '+a.join(', ')+'. ';
  if(p.length)t+='pass '+p.join(', ')+'.';
  document.getElementById('out').value=t||'Nothing marked yet.';
});
</script></body></html>`;
}

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  backfilledThread,
  backfillThreads,
  recruitmentThreadStubs,
  ThreadParseError,
} from "./threads.js";

const OURS = ["testofficer"];

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../../fixtures/raiderio/${name}.json`, import.meta.url), "utf8"),
  );
}

describe("recruitmentThreadStubs", () => {
  it("keeps recruitment threads and drops the rest", () => {
    const stubs = recruitmentThreadStubs(fixture("messages-list"));
    expect(stubs.map((s) => s.id)).toEqual([700001, 700002]);
  });

  it("picks the counterpart account, not our own group", () => {
    const [first] = recruitmentThreadStubs(fixture("messages-list"));
    expect(first).toMatchObject({ counterpartUserId: 51001, counterpartName: "Tinwright" });
  });

  it("rejects a payload that is not a thread index", () => {
    expect(() => recruitmentThreadStubs({ nope: true })).toThrow();
  });
});

describe("backfilledThread", () => {
  it("keys the thread to the counterpart's character", () => {
    const thread = backfilledThread(fixture("thread-no-reply"), OURS);
    expect(thread.key).toBe("eu/kazzak/tinwright");
    expect(thread.displayName).toBe("Tinwright");
  });

  it("records the Raider.IO account as an alias", () => {
    const thread = backfilledThread(fixture("thread-no-reply"), OURS);
    expect(thread.aliases).toEqual([{ kind: "raiderio", value: "51001" }]);
  });

  it("dates the contact from the thread's first post, not its refresh", () => {
    const thread = backfilledThread(fixture("thread-no-reply"), OURS);
    expect(thread.contactedAt.toISOString()).toBe("2026-11-22T21:23:48.000Z");
    expect(thread.initiatedByUs).toBe(true);
  });

  it("reports silence as no reply", () => {
    expect(backfilledThread(fixture("thread-no-reply"), OURS).theyReplied).toBe(false);
  });

  it("detects a reply even when posts arrive newest first", () => {
    const thread = backfilledThread(fixture("thread-replied"), OURS);
    expect(thread.theyReplied).toBe(true);
    // Our post is second in the payload but earliest in time.
    expect(thread.contactedAt.toISOString()).toBe("2026-11-22T21:25:30.000Z");
  });

  it("notes a closed thread", () => {
    expect(backfilledThread(fixture("thread-replied"), OURS).closed).toBe(true);
    expect(backfilledThread(fixture("thread-no-reply"), OURS).closed).toBe(false);
  });

  it("matches our author names case-insensitively", () => {
    expect(backfilledThread(fixture("thread-no-reply"), ["TestOfficer"]).theyReplied).toBe(false);
  });

  it("refuses a thread with no character profile rather than inventing a key", () => {
    expect(() => backfilledThread(fixture("thread-no-character"), OURS)).toThrow(ThreadParseError);
    expect(() => backfilledThread(fixture("thread-no-character"), OURS)).toThrow(/character/);
  });

  it("still records a thread whose only author we do not recognise", () => {
    // Real case: an officer posting under a Raider.IO vanity alias. Throwing here would drop the
    // candidate from the import and leave them eligible for a second offer.
    const thread = backfilledThread(fixture("thread-no-reply"), ["someone-else"]);

    expect(thread.key).toBe("eu/kazzak/tinwright");
    expect(thread.contactedAt.toISOString()).toBe("2026-11-22T21:23:48.000Z");
    expect(thread.initiatedByUs).toBe(false);
  });

  it("records a thread even with no author list at all", () => {
    const thread = backfilledThread(fixture("thread-no-reply"), []);
    expect(thread.key).toBe("eu/kazzak/tinwright");
    expect(thread.initiatedByUs).toBe(false);
  });
});

describe("backfillThreads", () => {
  it("separates keyable threads from the ones it cannot key", () => {
    const { threads, skipped } = backfillThreads(
      [fixture("thread-no-reply"), fixture("thread-no-character"), fixture("thread-replied")],
      OURS,
    );

    expect(threads.map((t) => t.key)).toEqual(["eu/kazzak/tinwright", "eu/tarren-mill/quillon"]);
    expect(skipped).toHaveLength(1);
  });

  it("names the person behind a skipped thread so they can be checked by hand", () => {
    const { skipped } = backfillThreads([fixture("thread-no-character")], OURS);

    expect(skipped[0]).toMatchObject({ threadId: 700004, counterpartName: "Grimwald" });
    expect(skipped[0]?.reason).toMatch(/character/);
  });

  it("lets a non-parse error through rather than silently skipping it", () => {
    expect(() => backfillThreads([{ garbage: true }], OURS)).toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { actionOf, addStep, changeAction, connect, disconnect, edgesOf, layout, MAIN, problemPlace, removeStep, renameStep, scopeOf, withScope, type Step } from "../flows/editor/model";

// Stage E4, part B: the flow editor reads the graph from the flow file and
// changes it with the mouse without losing what it does not know.
const steps = (): Record<string, Step> => ({
  ask: { ask: { until: ["from"] }, next: "approve" },
  approve: { decide: { by: "me.manager", options: ["approve", "reject"] }, on: { approve: "check", reject: "no" } },
  check: { if: "params.notify", then: "mail", else: "no", label: { de: "Prüfen" } },
  mail: { send: { to: "params.hr" }, next: "no", on_error: "ask", x_future: 1 },
  no: { end: "done" },
});

describe("flow editor model", () => {
  it("reads every kind of transition as an edge", () => {
    const e = edgesOf(steps());
    expect(e.map((x) => `${x.source}-${x.kind}${x.outcome ? `(${x.outcome})` : ""}->${x.target}`).sort()).toEqual(
      ["approve-on(approve)->check", "approve-on(reject)->no", "ask-next->approve", "check-else->no", "check-then->mail", "mail-next->no", "mail-on_error->ask"].sort(),
    );
    // A transition to a step that is not there is no edge (the check reports it).
    expect(edgesOf({ a: { end: "x" }, b: { set: {}, next: "gone" } })).toEqual([]);
  });

  it("lays the steps out from the start downwards", () => {
    const pos = layout(steps(), "ask");
    expect(pos.ask!.y).toBeLessThan(pos.approve!.y);
    expect(pos.approve!.y).toBeLessThan(pos.check!.y);
    expect(pos.check!.y).toBeLessThan(pos.mail!.y);
  });

  it("adds a step after another and an empty scope's first step becomes the start", () => {
    const r = addStep(steps(), "ask", "send", "ask");
    expect(r.id).toBe("send");
    expect(r.steps.ask!.next).toBe("send");
    expect(r.steps.send).toEqual({ send: { to: "" }, next: "approve" });
    const empty = addStep({}, "", "ask");
    expect(empty.start).toBe("ask");
    expect(addStep(r.steps, "ask", "send").id).toBe("send_2");
  });

  it("removes a step with every transition to it; the start moves on", () => {
    const r = removeStep(steps(), "ask", "no");
    expect(r.steps.no).toBeUndefined();
    expect(r.steps.approve!.on).toEqual({ approve: "check" });
    expect(r.steps.check!.else).toBeUndefined();
    expect(r.steps.mail!.next).toBeUndefined();
    expect(r.steps.mail!.x_future).toBe(1);
    expect(removeStep(steps(), "ask", "ask").start).toBe("approve");
  });

  it("renames a step everywhere; a taken or bad name is refused", () => {
    const r = renameStep(steps(), "ask", "no", "finish")!;
    expect(Object.keys(r.steps)).toEqual(["ask", "approve", "check", "mail", "finish"]);
    expect(r.steps.approve!.on).toEqual({ approve: "check", reject: "finish" });
    expect(r.steps.check!.else).toBe("finish");
    expect(renameStep(steps(), "ask", "ask", "intake")!.start).toBe("intake");
    expect(renameStep(steps(), "ask", "no", "mail")).toBeNull();
    expect(renameStep(steps(), "ask", "no", "1x")).toBeNull();
  });

  it("connects by the kind of step and disconnects one transition", () => {
    let s: Record<string, Step> = { c: { if: "x" }, d: { decide: { by: "p", options: ["a", "b"] }, on: { a: "e" } }, e: { set: {} }, f: { end: "ok" } };
    s = connect(s, "c", "e");
    s = connect(s, "c", "f");
    expect(s.c).toEqual({ if: "x", then: "e", else: "f" });
    s = connect(s, "d", "f");
    expect(s.d!.on).toEqual({ a: "e", b: "f" });
    s = connect(s, "e", "f");
    expect(s.e!.next).toBe("f");
    expect(connect(s, "f", "e")).toBe(s);
    s = disconnect(s, { source: "d", kind: "on", outcome: "a" });
    expect(s.d!.on).toEqual({ b: "f" });
    s = disconnect(s, { source: "c", kind: "then" });
    expect(s.c).toEqual({ if: "x", else: "f" });
  });

  it("changes the action of a step and keeps its transitions", () => {
    const s = changeAction({ check: undefined, if: "x", then: "a", else: "b", next: "c", label: "L" } as Step, "send");
    expect(actionOf(s)).toBe("send");
    expect(s).toEqual({ next: "c", label: "L", send: { to: "" } });
  });

  it("reads and writes the steps of a subflow", () => {
    const file = { flow: "f", start: "a", steps: { a: { end: "x" } }, subflows: { item: { card: { n: "number" }, start: "s", steps: { s: { end: "ok" } } } } };
    expect(scopeOf(file, "item").start).toBe("s");
    const out = withScope(file, "item", { t: { end: "ok" } }, "t");
    expect(scopeOf(out, "item")).toEqual({ steps: { t: { end: "ok" } }, start: "t" });
    expect((out.subflows as { item: { card: unknown } }).item.card).toEqual({ n: "number" });
    expect(scopeOf(out, MAIN).start).toBe("a");
  });

  it("finds where a problem of the check points", () => {
    expect(problemPlace("steps.ask.ask.until")).toEqual({ scope: MAIN, step: "ask", rest: "ask.until" });
    expect(problemPlace("subflows.item.steps.s.next")).toEqual({ scope: "item", step: "s", rest: "next" });
    expect(problemPlace("card.total")).toEqual({ section: "card" });
    expect(problemPlace("start")).toEqual({ section: "steps" });
  });
});

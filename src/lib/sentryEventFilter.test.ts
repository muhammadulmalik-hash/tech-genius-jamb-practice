import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { filterClarityTagEvents } from "./sentryEventFilter";

function eventWithFrames(filenames: Array<string | undefined>): ErrorEvent {
  return {
    exception: {
      values: [
        {
          type: "TypeError",
          value: "Cannot read properties of undefined (reading 'v')",
          stacktrace: {
            frames: filenames.map((filename) => ({ filename })),
          },
        },
      ],
    },
  } as ErrorEvent;
}

describe("filterClarityTagEvents", () => {
  it("drops an event whose frame is the Sentry-recorded Clarity form", () => {
    const event = eventWithFrames(["app:///tag/zois55csav"]);
    expect(filterClarityTagEvents(event)).toBeNull();
  });

  it("drops an event whose frame is the real Clarity script URL", () => {
    const event = eventWithFrames(["https://www.clarity.ms/tag/zois55csav"]);
    expect(filterClarityTagEvents(event)).toBeNull();
  });

  it("drops when the Clarity frame is in a later exception value", () => {
    const event = {
      exception: {
        values: [
          {
            type: "Error",
            value: "app error",
            stacktrace: {
              frames: [{ filename: "app:///_next/static/chunks/app/page.js" }],
            },
          },
          {
            type: "TypeError",
            value: "Cannot read properties of undefined (reading 'v')",
            stacktrace: {
              frames: [{ filename: "app:///tag/zois55csav" }],
            },
          },
        ],
      },
    } as ErrorEvent;
    expect(filterClarityTagEvents(event)).toBeNull();
  });

  it("passes through an event with only app frames, unchanged", () => {
    const event = eventWithFrames([
      "app:///_next/static/chunks/app/page.js",
      "app:///_next/static/chunks/webpack.js",
    ]);
    expect(filterClarityTagEvents(event)).toBe(event);
  });

  it("passes through an event with no exception or stacktrace", () => {
    const event = { message: "hello" } as ErrorEvent;
    expect(filterClarityTagEvents(event)).toBe(event);
  });

  it("passes through the same generic message when its frames are app code", () => {
    // The filter matches frames only, never the message text: this exact
    // message from real app code must still be reported.
    const event = eventWithFrames(["app:///_next/static/chunks/app/page.js"]);
    expect(filterClarityTagEvents(event)).toBe(event);
  });
});

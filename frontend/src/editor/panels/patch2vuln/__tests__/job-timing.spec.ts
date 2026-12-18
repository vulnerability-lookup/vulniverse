import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

import type { BackgroundJobEvent, EditorContext, EditorRepository } from "../../../contracts";
import { editorRepositoryKey, editorStateKey } from "../../../core/context";
import { useEditorState } from "../../../core/state";
import Patch2VulnPanel from "../Patch2VulnPanel.vue";
import { rememberJob } from "../job-storage";

const createdAt = "2026-11-27T10:00:00Z";
const finishedAt = "2026-11-27T10:00:24Z";

afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
});

it("restores a job's submission time from live updates and stops its elapsed timer at completion", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-27T10:00:10Z"));
  const editor = useEditorState();
  rememberJob(editor, "42", "job-1");

  let sendStatus: ((event: BackgroundJobEvent) => void) | undefined;
  const repository = {
    submitPatch2VulnJob: async () => ({ jobId: "job-1", status: "queued", createdAt }),
    getPatch2VulnJob: async () => ({
      jobId: "job-1",
      status: "completed",
    }),
    subscribeJobEvents: (_jobId: string, onStatus: (event: BackgroundJobEvent) => void) => {
      sendStatus = onStatus;
      return () => { sendStatus = undefined; };
    },
  } satisfies Partial<EditorRepository>;
  const panel = mount(Patch2VulnPanel, {
    props: {
      context: { profile: "cve-5.2.0", record: {}, identifier: "42" } as EditorContext,
    },
    global: {
      provide: {
        [editorRepositoryKey as symbol]: ref(repository),
        [editorStateKey as symbol]: editor,
      },
    },
  });

  try {
    expect(panel.find("time").exists()).toBe(false);
    sendStatus?.({ jobId: "job-1", status: "queued", createdAt });
    await nextTick();
    expect(panel.get("time").attributes("datetime")).toBe(createdAt);
    expect(panel.text()).toContain("Elapsed 00:00:10");

    sendStatus?.({ jobId: "job-1", status: "running", createdAt });
    vi.advanceTimersByTime(15_000);
    await nextTick();
    expect(panel.text()).toContain("Elapsed 00:00:25");

    sendStatus?.({ jobId: "job-1", status: "completed", createdAt, finishedAt });
    await flushPromises();
    vi.advanceTimersByTime(5000);
    await nextTick();
    expect(panel.text()).toContain("Elapsed 00:00:24");
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    panel.unmount();
  }
});

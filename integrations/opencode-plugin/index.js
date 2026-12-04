import { spawn } from "node:child_process";
import { Plugin } from "@opencode/plugin";

const COMPUTER_TOOL_PATTERN = /(^|[._-])(computer|desktop|mouse|keyboard|cursor|screenshot)(?=$|[._-])/i;
const HEARTBEAT_MS = 4 * 60 * 1000;

function isComputerControlTool(toolName) {
  return COMPUTER_TOOL_PATTERN.test(String(toolName || ""));
}

function runOverlayCommand(action) {
  if (process.platform !== "win32") return Promise.resolve(false);

  return new Promise((resolve) => {
    const child = spawn(
      "cmd.exe",
      ["/d", "/s", "/c", `sivagent computer ${action}`],
      {
        windowsHide: true,
        stdio: "ignore",
        env: { ...process.env, SIVAGENT_OWNER_PID: String(process.pid) }
      }
    );
    child.once("error", () => resolve(false));
    child.once("exit", (code) => resolve(code === 0));
  });
}

export default Plugin.define({
  id: "sivagent.computer-indicator",
  async setup(ctx) {
    if (process.platform !== "win32") return;

    let active = false;
    let heartbeatTimer = null;
    let transition = Promise.resolve();

    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    // The overlay holds a 15-minute lease, so a long session would otherwise
    // lose its indicator. Refresh the lease while active and restart lazily
    // when the overlay has gone away.
    const heartbeat = () => {
      transition = transition.then(async () => {
        if (!active) return;
        const healthy = await runOverlayCommand("heartbeat");
        if (!healthy) {
          active = false;
          clearHeartbeat();
        }
      }).catch(() => {});
      return transition;
    };

    const start = () => {
      transition = transition.then(async () => {
        if (active) return;
        active = await runOverlayCommand("start");
        if (!active) return;
        clearHeartbeat();
        heartbeatTimer = setInterval(() => { void heartbeat(); }, HEARTBEAT_MS);
        if (typeof heartbeatTimer.unref === "function") heartbeatTimer.unref();
      }).catch(() => {});
      return transition;
    };

    const stop = () => {
      clearHeartbeat();
      transition = transition.then(async () => {
        if (!active) return;
        await runOverlayCommand("stop");
        active = false;
      }).catch(() => {});
      return transition;
    };

    await ctx.tool.hook("execute.before", async (event) => {
      if (isComputerControlTool(event.tool)) await start();
    });

    const controller = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          if (event.type === "session.idle" || event.type === "session.deleted") {
            await stop();
          }
        }
      } catch {
        // Plugin shutdown aborts the subscription; cleanup below stops the overlay.
      }
    })();

    return async () => {
      controller.abort();
      await stop();
    };
  }
});

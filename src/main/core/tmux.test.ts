import { describe, expect, it } from "vitest";
import { attachArgs, isShellCommand, paneCommandArgs, detachedArgs, sendKeysArgs, vimCommandArgs, gitEnv, captureHistoryArgs, clientEnv, hasSessionArgs, historyReplay, TMUX_CONFIG, tmuxSocketName } from "./tmux";

describe("tmuxSocketName", () => {
  it("defaults to agentmob and only accepts agentmob* names", () => {
    expect(tmuxSocketName(undefined)).toBe("agentmob");
    expect(tmuxSocketName("agentmob-test")).toBe("agentmob-test");
    expect(tmuxSocketName("default")).toBe("agentmob");
    expect(tmuxSocketName("agentmob; rm -rf /")).toBe("agentmob");
  });
});

describe("attachArgs", () => {
  const base = { socket: "agentmob-test", configPath: "/u/tmux.conf", sessionName: "agentmob-abc-agent", cwd: "/w t" };

  it("always targets the given socket and creates-or-attaches", () => {
    const args = attachArgs({ ...base, env: { PORT: "3100", AGENTMOB_SESSION_ID: "abc" } });
    expect(args.slice(0, 2)).toEqual(["-L", "agentmob-test"]);
    expect(args).toEqual([
      "-L", "agentmob-test", "-f", "/u/tmux.conf", "new-session", "-A", "-s", "agentmob-abc-agent", "-c", "/w t",
      "-e", "PORT=3100", "-e", "AGENTMOB_SESSION_ID=abc",
    ]);
  });

  it("appends a pane command when given", () => {
    expect(attachArgs({ ...base, env: {}, command: ["/bin/bash", "--norc"] }).slice(-2)).toEqual(["/bin/bash", "--norc"]);
  });

  it("rejects bad env names", () => {
    expect(() => attachArgs({ ...base, env: { "A B": "x" } })).toThrow();
  });
});

describe("detachedArgs / sendKeysArgs", () => {
  it("create detached and type literally", () => {
    const d = detachedArgs({ socket: "agentmob", configPath: "/c", sessionName: "s", cwd: "/w", env: {} });
    expect(d).toEqual(["-L", "agentmob", "-f", "/c", "new-session", "-d", "-s", "s", "-c", "/w"]);
    expect(sendKeysArgs("agentmob", "s", "-x; claude")).toEqual([
      ["-L", "agentmob", "send-keys", "-t", "=s:", "-l", "--", "-x; claude"],
      ["-L", "agentmob", "send-keys", "-t", "=s:", "Enter"],
    ]);
  });
});

describe("other tmux args", () => {
  it("use exact-match targets on the given socket", () => {
    expect(hasSessionArgs("agentmob", "s")).toEqual(["-L", "agentmob", "has-session", "-t", "=s"]);
    expect(captureHistoryArgs("agentmob", "s")).toEqual(["-L", "agentmob", "capture-pane", "-p", "-e", "-J", "-S", "-", "-E", "-1", "-t", "=s:"]);
  });
});

describe("TMUX_CONFIG", () => {
  it("has no status bar and no prefix", () => {
    expect(TMUX_CONFIG).toContain("set -g status off");
    expect(TMUX_CONFIG).toContain("set -g prefix None");
  });
  it("doesn't let pane output pass raw escape sequences through to xterm.js", () => {
    expect(TMUX_CONFIG).toContain("set -g allow-passthrough off");
  });
  it("keeps tmux off the alternate screen so xterm.js keeps scrollback", () => {
    expect(TMUX_CONFIG).toContain("smcup@:rmcup@");
  });
});

describe("clientEnv", () => {
  it("drops nesting and Electron variables, sets TERM", () => {
    const env = clientEnv({ TMUX: "/tmp/x,1,0", TMUX_PANE: "%1", ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: "--x", HOME: "/h", UNDEF: undefined, TERM: "dumb" });
    expect(env).toEqual({ HOME: "/h", TERM: "xterm-256color", COLORTERM: "truecolor", LANG: "en_US.UTF-8" });
  });
});

describe("historyReplay", () => {
  it("is empty when there's no history", () => {
    expect(historyReplay("", 24)).toBe("");
    expect(historyReplay("\n  \n", 24)).toBe("");
  });
  it("uses CRLF and pushes everything into scrollback", () => {
    expect(historyReplay("a\nb\n\n", 3)).toBe("a\r\nb\r\n\r\n\r\n");
  });
});

describe("gitEnv", () => {
  it("drops inherited GIT_* variables and disables prompts", () => {
    expect(gitEnv({ GIT_DIR: "/x", GIT_WORK_TREE: "/y", GIT_EXEC_PATH: "/z", HOME: "/h", PATH: "/bin" })).toEqual({
      HOME: "/h",
      PATH: "/bin",
      GIT_TERMINAL_PROMPT: "0",
      GIT_OPTIONAL_LOCKS: "0",
    });
  });
});

describe("pane command", () => {
  it("asks tmux for the foreground command", () => {
    expect(paneCommandArgs("agentmob", "s")).toEqual(["-L", "agentmob", "display-message", "-p", "-t", "=s:", "#{pane_current_command}"]);
  });
  it("recognises shells, including login shells", () => {
    for (const sh of ["bash", "zsh", "-zsh", "/bin/sh", "fish\n"]) expect(isShellCommand(sh), sh).toBe(true);
    for (const other of ["node", "claude", "vim", "", "python3"]) expect(isShellCommand(other), other).toBe(false);
  });
});

describe("vimCommandArgs", () => {
  it("goes to Normal mode, types the line literally, then presses Enter", () => {
    expect(vimCommandArgs("agentmob", "s", ":e x")).toEqual([
      ["-L", "agentmob", "send-keys", "-t", "=s:", "C-\\", "C-n"],
      ["-L", "agentmob", "send-keys", "-t", "=s:", "-l", "--", ":e x"],
      ["-L", "agentmob", "send-keys", "-t", "=s:", "Enter"],
    ]);
  });
});

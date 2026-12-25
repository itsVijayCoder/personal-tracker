import { execFileSync, spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { outWith } from "../tests/helpers/out-folder"

const gate = resolve("scripts/gate.sh")
const address = "1+ravi@users.noreply.github.com"

let folder: string
let repository: string
let env: NodeJS.ProcessEnv

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repository, env, encoding: "utf8" }).trim()

const run = (args: string[] = [], more: Record<string, string> = {}) =>
  spawnSync("sh", [gate, ...args], { cwd: repository, env: { ...env, ...more }, encoding: "utf8" })

function commit(title: string, email = address) {
  writeFileSync(join(repository, "file.txt"), title)
  git("add", ".")
  git("-c", `user.email=${email}`, "commit", "--quiet", "-m", title)
  return git("rev-parse", "HEAD")
}

const receipt = (sha: string) => join(repository, ".build/receipts", sha)
/** What the made-up pnpm was asked to do. */
const asked = () => {
  const log = join(folder, "asked")
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []
}

beforeEach(() => {
  const node = readFileSync(".node-version", "utf8")
  folder = outWith({
    "bin/pnpm":
      '#!/bin/sh\necho "$1" >>"$ASKED"\necho "$PROPERTY_CASES" >"$ASKED-cases"\n[ "$1" != "$BREAKS" ]\n',
    "repository/.node-version": node,
    "repository/.gitignore": ".build/\n",
  })
  chmodSync(join(folder, "bin/pnpm"), 0o755)
  repository = join(folder, "repository")
  env = {
    ...process.env,
    ASKED: join(folder, "asked"),
    PATH: [join(folder, "bin"), process.env.PATH].join(delimiter),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Ravi",
    GIT_COMMITTER_NAME: "Ravi",
  }
  // The gate itself runs these tests, and holds a slot while it does.
  delete env.GATE_SLOTS
  execFileSync("git", ["init", "--quiet", "--bare", "-b", "main", join(folder, "origin")], { env })
  git("init", "--quiet", "-b", "main")
  git("remote", "add", "origin", join(folder, "origin"))
  commit("feat: begin")
  git("push", "--quiet", "origin", "main")
  git("switch", "--quiet", "-c", "feat/step")
})

describe("refuses, before it runs anything,", () => {
  it.each<[string, () => void, RegExp]>([
    [
      "a file that is not committed",
      () => {
        commit("feat: add a step")
        writeFileSync(join(repository, "new.txt"), "")
      },
      /not committed/,
    ],
    [
      "a branch without the newest main",
      () => {
        git("switch", "--quiet", "main")
        commit("fix: something else")
        git("push", "--quiet", "origin", "main")
        git("switch", "--quiet", "feat/step")
        git("update-ref", "-d", "refs/remotes/origin/main")
      },
      /origin\/main/,
    ],
    ["a wrong commit message", () => commit("Added a step"), /type\(scope\)/],
    [
      "a commit with a private address",
      () => commit("feat: add a step", "ravi@example.com"),
      /no-reply/,
    ],
  ])("%s", (_, prepare, why) => {
    prepare()
    const { status, stderr } = run()
    expect(stderr).toMatch(why)
    expect(status).toBe(1)
    expect(asked()).toEqual([])
  })
})

describe("on a good commit", () => {
  it("runs every step from a clean install and leaves a receipt that says READY", () => {
    const sha = commit("feat: add a step")
    expect(run().status).toBe(0)
    expect(asked()).toEqual(["install", "check", "audit", "build", "test:e2e"])
    expect(readFileSync(receipt(sha), "utf8")).toContain(
      `commit: ${sha}\ncontains: ${git("rev-parse", "origin/main")}\n`,
    )
    const verified = run(["--verify", sha])
    expect(verified.stdout).toContain("READY")
    expect(verified.status).toBe(0)
  })

  it("tries each rule about money with 60,000 cases", () => {
    commit("feat: add a step")
    run([], { PROPERTY_CASES: "" })
    expect(readFileSync(join(folder, "asked-cases"), "utf8")).toBe("60000\n")
  })

  it("leaves the receipt in the main checkout, also from another worktree", () => {
    git("worktree", "add", "--quiet", join(folder, "second"), "-b", "feat/second")
    const second = spawnSync("sh", [gate], { cwd: join(folder, "second"), env, encoding: "utf8" })
    expect(second.status).toBe(0)
    expect(existsSync(receipt(git("rev-parse", "feat/second")))).toBe(true)
  })

  it.each(["install", "check", "audit", "build", "test:e2e"])(
    "leaves no receipt when %s fails, not even an old one",
    (step) => {
      const sha = commit("feat: add a step")
      mkdirSync(join(repository, ".build/receipts"), { recursive: true })
      writeFileSync(receipt(sha), "old")
      const { status, stderr } = run([], { BREAKS: step })
      expect(status).toBe(1)
      expect(stderr).toContain(step)
      expect(existsSync(receipt(sha))).toBe(false)
      expect(run(["--verify", sha]).status).toBe(1)
    },
  )
})

describe("--verify", () => {
  it("says why a commit is not ready", () => {
    const sha = commit("feat: add a step")
    expect(run(["--verify", sha]).stderr).toMatch(/no receipt/)
    expect(run(["--verify", "nothing"]).stderr).toMatch(/not a commit/)
  })

  it("is not ready any more when main has moved", () => {
    const sha = commit("feat: add a step")
    expect(run().status).toBe(0)
    git("switch", "--quiet", "main")
    commit("fix: something else")
    git("push", "--quiet", "origin", "main")
    const { status, stderr } = run(["--verify", sha])
    expect(status).toBe(1)
    expect(stderr).toMatch(/origin\/main/)
  })
})

describe("slots", () => {
  const slotOf = (owner: number) => {
    const slots = join(folder, "slots")
    for (const slot of ["1", "2"]) {
      mkdirSync(join(slots, slot), { recursive: true })
      writeFileSync(join(slots, slot, "pid"), String(owner))
    }
    return slots
  }

  it("takes the place of a process that is gone, and frees it afterwards", () => {
    const { pid } = spawnSync("true")
    const slots = slotOf(pid)
    commit("feat: add a step")
    expect(run([], { GATE_SLOTS: slots }).status).toBe(0)
    expect(readdirSync(slots)).toEqual(["2"])
  })

  it("leaves a slot that another gate took over a moment ago", async () => {
    const { pid } = spawnSync("true")
    const slots = slotOf(pid)
    writeFileSync(join(slots, "2/pid"), String(process.pid))
    // The gate reads the id of a dead process. Before it can act, another gate takes the slot.
    writeFileSync(
      join(folder, "bin/cat"),
      `#!/bin/sh
/bin/cat "$@"
case $1 in */1/pid) [ -f "${slots}/taken" ] || { echo ${process.pid} >"$1"; : >"${slots}/taken"; } ;; esac
`,
    )
    chmodSync(join(folder, "bin/cat"), 0o755)
    commit("feat: add a step")
    const waiting = spawn("sh", [gate], { cwd: repository, env: { ...env, GATE_SLOTS: slots } })
    await Promise.race([once(waiting.stdout, "data"), once(waiting, "close")])
    waiting.kill()
    if (waiting.exitCode === null && waiting.signalCode === null) await once(waiting, "close")
    expect(asked()).toEqual([])
    expect(readFileSync(join(slots, "1/pid"), "utf8").trim()).toBe(String(process.pid))
  })

  it("waits for a process that is alive, and leaves its slot alone", async () => {
    const slots = slotOf(process.pid)
    commit("feat: add a step")
    const waiting = spawn("sh", [gate], { cwd: repository, env: { ...env, GATE_SLOTS: slots } })
    const [said] = (await once(waiting.stdout, "data")) as [Buffer]
    waiting.kill()
    await once(waiting, "close")
    expect(said.toString()).toContain("Waiting")
    expect(asked()).toEqual([])
    expect(readFileSync(join(slots, "1/pid"), "utf8")).toBe(String(process.pid))
  })
})
